//! Aperçu et historique des modifications.
//!
//! Toute écriture dans l'arbre passe par l'une de ces deux fonctions :
//! - [`preview`] exécute l'écriture dans un savepoint, note chaque ligne touchée,
//!   puis annule tout : on obtient la liste « avant / après » à montrer à l'utilisateur ;
//! - [`record`] exécute la même écriture pour de vrai et en garde une entrée
//!   d'historique, que l'on peut ensuite annuler ([`undo`]).
//!
//! Les lignes touchées sont notées par des déclencheurs SQLite temporaires (propres à la
//! connexion) posés sur chaque table de [`TRACKED`] : rien à écrire de plus dans les
//! fonctions d'écriture, et les suppressions en cascade sont notées elles aussi.
//! Voir docs/HISTORIQUE.md.

use crate::db::{self, err, new_id, now, Person, Res, Union};
use crate::highlights;
use crate::residences::{self, Residence};
use rusqlite::{params, types::Value as SqlValue, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use std::collections::HashMap;

/// Tables suivies par l'historique. Chacune doit avoir une clé primaire et une colonne
/// `tree_id` (sauf `trees`, dont la clé est l'arbre lui-même), et exister avant [`init`].
/// Pour suivre une nouvelle table : ajouter son nom ici, c'est tout.
pub const TRACKED: &[&str] = &[
    "trees",
    "persons",
    "parent_links",
    "unions",
    "documents",
    "document_persons",
    "hypotheses",
    "hypothesis_candidates",
    "dismissed_leads",
    "finds",
    "sources",
    "citations",
    "document_readings",
    "highlights",
    "residences",
    "person_uids",
    crate::personal_notes::TABLE,
];

const SCHEMA: &str = r#"
create table if not exists history_changes (
  id         integer primary key autoincrement,
  uid        text not null unique,
  tree_id    text not null,
  label      text not null,
  source     text not null default 'local',
  created_at text not null,
  undone_by  integer
);
create index if not exists history_changes_tree_idx on history_changes (tree_id, id);

create table if not exists history_rows (
  change_id integer not null references history_changes (id) on delete cascade,
  seq       integer not null,
  tbl       text not null,
  op        text not null check (op in ('insert', 'update', 'delete')),
  key       text not null,
  before    text,
  after     text,
  primary key (change_id, seq)
);

-- une annulation (ou un retour en arrière) annule une ou plusieurs entrées
create table if not exists history_undo (
  change_id integer not null references history_changes (id) on delete cascade,
  target_id integer not null references history_changes (id) on delete cascade,
  primary key (change_id, target_id)
);
"#;

// ---------------------------------------------------------------------
// Types échangés (mêmes noms que src/lib/history.ts)
// ---------------------------------------------------------------------

/// Une ligne de la base modifiée : `before` absent pour un ajout, `after` absent pour une suppression.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct RowChange {
    pub tbl: String,
    pub op: String,
    /// clé primaire, ex. {"id": "…"} ou {"parent_id": "…", "child_id": "…"}
    pub key: Value,
    pub before: Option<Value>,
    pub after: Option<Value>,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct ChangeSummary {
    pub id: i64,
    /// identifiant stable (le même sur tous les ordinateurs)
    pub uid: String,
    pub tree_id: String,
    pub label: String,
    /// "local", ou l'origine d'un lot (import, synchronisation…)
    pub source: String,
    pub created_at: String,
    /// entrée qui a annulé celle-ci (null si elle est toujours en vigueur)
    pub undone_by: Option<i64>,
    /// entrées que celle-ci annule (vide pour une modification ordinaire)
    pub undoes: Vec<i64>,
    pub row_count: i64,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct ChangeDetail {
    pub change: ChangeSummary,
    pub rows: Vec<RowChange>,
}

/// Aperçu d'une annulation : les lignes qui changeraient, et celles qui ont été retouchées
/// depuis (dans ce cas il faut revenir en arrière jusqu'à cette entrée, voir [`revert_targets`]).
#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct UndoPreview {
    pub rows: Vec<RowChange>,
    pub conflicts: Vec<RowChange>,
}

// ---------------------------------------------------------------------
// Mise en place : tables et déclencheurs temporaires
// ---------------------------------------------------------------------

struct TableInfo {
    cols: Vec<String>,
    pk: Vec<String>,
}

fn table_info(conn: &Connection, tbl: &str) -> Res<TableInfo> {
    let mut st = conn.prepare(&format!("pragma main.table_info({tbl})")).map_err(err)?;
    let mut cols = Vec::new();
    let mut pk: Vec<(i64, String)> = Vec::new();
    let rows = st
        .query_map([], |r| Ok((r.get::<_, String>(1)?, r.get::<_, i64>(5)?)))
        .map_err(err)?;
    for row in rows {
        let (name, k) = row.map_err(err)?;
        if k > 0 {
            pk.push((k, name.clone()));
        }
        cols.push(name);
    }
    if cols.is_empty() {
        return Err(format!("Table inconnue : {tbl}"));
    }
    pk.sort();
    Ok(TableInfo {
        cols,
        pk: pk.into_iter().map(|(_, n)| n).collect(),
    })
}

fn json_expr(prefix: &str, cols: &[String]) -> String {
    let parts: Vec<String> = cols.iter().map(|c| format!("'{c}', {prefix}{c}")).collect();
    format!("json_object({})", parts.join(", "))
}

pub fn init(conn: &Connection) -> Res<()> {
    conn.execute_batch(SCHEMA).map_err(err)?;
    // journal de la connexion : actif seulement pendant preview() / record()
    conn.execute_batch(
        "create temp table if not exists h_on (x integer);
         create temp table if not exists h_rows (seq integer primary key autoincrement, tbl text, op text, key text, before text, after text);",
    )
    .map_err(err)?;
    for tbl in TRACKED {
        let info = table_info(conn, tbl)?;
        let (o, n) = (json_expr("old.", &info.cols), json_expr("new.", &info.cols));
        let (ko, kn) = (json_expr("old.", &info.pk), json_expr("new.", &info.pk));
        conn.execute_batch(&format!(
            "create temp trigger if not exists h_{tbl}_i after insert on main.{tbl} when exists (select 1 from temp.h_on)
             begin insert into temp.h_rows (tbl, op, key, before, after) values ('{tbl}', 'insert', {kn}, null, {n}); end;
             create temp trigger if not exists h_{tbl}_u after update on main.{tbl} when exists (select 1 from temp.h_on) and {o} is not {n}
             begin insert into temp.h_rows (tbl, op, key, before, after) values ('{tbl}', 'update', {ko}, {o}, {n}); end;
             create temp trigger if not exists h_{tbl}_d after delete on main.{tbl} when exists (select 1 from temp.h_on)
             begin insert into temp.h_rows (tbl, op, key, before, after) values ('{tbl}', 'delete', {ko}, {o}, null); end;"
        ))
        .map_err(err)?;
    }
    Ok(())
}

// ---------------------------------------------------------------------
// Capture
// ---------------------------------------------------------------------

fn parse(s: Option<String>) -> Res<Option<Value>> {
    s.map(|s| serde_json::from_str(&s).map_err(err)).transpose()
}

fn start_capture(conn: &Connection) -> Res<()> {
    conn.execute_batch("delete from temp.h_rows; delete from temp.h_on; insert into temp.h_on values (1);")
        .map_err(err)
}

fn stop_capture(conn: &Connection) -> Res<Vec<RowChange>> {
    conn.execute_batch("delete from temp.h_on;").map_err(err)?;
    let mut st = conn
        .prepare("select tbl, op, key, before, after from temp.h_rows order by seq")
        .map_err(err)?;
    let rows = st
        .query_map([], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, String>(2)?,
                r.get::<_, Option<String>>(3)?,
                r.get::<_, Option<String>>(4)?,
            ))
        })
        .map_err(err)?;
    let mut out = Vec::new();
    for row in rows {
        let (tbl, op, key, before, after) = row.map_err(err)?;
        out.push(RowChange {
            tbl,
            op,
            key: serde_json::from_str(&key).map_err(err)?,
            before: parse(before)?,
            after: parse(after)?,
        });
    }
    drop(st);
    conn.execute_batch("delete from temp.h_rows;").map_err(err)?;
    Ok(out)
}

/// Regroupe les lignes touchées plusieurs fois (ajoutée puis modifiée…) : un seul
/// « avant / après » par ligne, dans l'ordre de la première modification.
/// Les lignes revenues à leur état de départ disparaissent.
pub fn summarize(rows: &[RowChange]) -> Vec<RowChange> {
    let mut order: Vec<(String, String)> = Vec::new();
    let mut map: HashMap<(String, String), RowChange> = HashMap::new();
    for r in rows {
        let k = (r.tbl.clone(), r.key.to_string());
        match map.get_mut(&k) {
            Some(m) => m.after = r.after.clone(),
            None => {
                order.push(k.clone());
                map.insert(k, r.clone());
            }
        }
    }
    order
        .into_iter()
        .filter_map(|k| {
            let mut r = map.remove(&k)?;
            r.op = match (&r.before, &r.after) {
                (None, None) => return None,
                (None, Some(_)) => "insert".into(),
                (Some(_), None) => "delete".into(),
                (Some(b), Some(a)) if a == b => return None,
                _ => "update".into(),
            };
            Some(r)
        })
        .collect()
}

fn tree_of(rows: &[RowChange]) -> Option<String> {
    rows.iter().find_map(|r| {
        let v = r.after.as_ref().or(r.before.as_ref())?;
        let k = if r.tbl == "trees" { "id" } else { "tree_id" };
        v.get(k)?.as_str().map(String::from)
    })
}

/// Exécute `f` sans rien garder : renvoie son résultat et l'aperçu des lignes touchées.
pub fn preview<T>(conn: &mut Connection, f: impl FnOnce(&Connection) -> Res<T>) -> Res<(T, Vec<RowChange>)> {
    let sp = conn.savepoint().map_err(err)?;
    start_capture(&sp)?;
    let out = f(&sp);
    let rows = stop_capture(&sp);
    drop(sp); // annule tout
    Ok((out?, summarize(&rows?)))
}

/// Exécute `f` pour de vrai et garde une entrée d'historique annulable.
/// Si `f` échoue, rien n'est écrit. Renvoie le résultat de `f` et l'entrée créée
/// (None si rien n'a changé).
pub fn record<T>(
    conn: &mut Connection,
    label: &str,
    source: &str,
    f: impl FnOnce(&Connection) -> Res<T>,
) -> Res<(T, Option<ChangeSummary>)> {
    let sp = conn.savepoint().map_err(err)?;
    start_capture(&sp)?;
    let value = f(&sp)?;
    let rows = stop_capture(&sp)?;
    let change = save_change(&sp, label, source, &rows, &[])?;
    sp.commit().map_err(err)?;
    Ok((value, change))
}

fn save_change(conn: &Connection, label: &str, source: &str, rows: &[RowChange], undoes: &[i64]) -> Res<Option<ChangeSummary>> {
    let Some(tree_id) = tree_of(rows) else {
        return Ok(None);
    };
    conn.execute(
        "insert into history_changes (uid, tree_id, label, source, created_at) values (?1, ?2, ?3, ?4, ?5)",
        params![new_id(), tree_id, label, source, now()],
    )
    .map_err(err)?;
    let id = conn.last_insert_rowid();
    let mut st = conn
        .prepare("insert into history_rows (change_id, seq, tbl, op, key, before, after) values (?1, ?2, ?3, ?4, ?5, ?6, ?7)")
        .map_err(err)?;
    for (i, r) in rows.iter().enumerate() {
        st.execute(params![
            id,
            i as i64,
            r.tbl,
            r.op,
            r.key.to_string(),
            r.before.as_ref().map(Value::to_string),
            r.after.as_ref().map(Value::to_string)
        ])
        .map_err(err)?;
    }
    for t in undoes {
        conn.execute("insert into history_undo (change_id, target_id) values (?1, ?2)", params![id, t])
            .map_err(err)?;
        conn.execute("update history_changes set undone_by = ?1 where id = ?2", params![id, t])
            .map_err(err)?;
        // annuler une annulation : les entrées qu'elle annulait sont de nouveau en vigueur
        conn.execute(
            "update history_changes set undone_by = null where undone_by = ?1 and id in (select target_id from history_undo where change_id = ?1)",
            params![t],
        )
        .map_err(err)?;
    }
    get_change(conn, id).map(Some)
}

// ---------------------------------------------------------------------
// Lecture du journal
// ---------------------------------------------------------------------

fn summary_from(conn: &Connection, r: &rusqlite::Row) -> rusqlite::Result<ChangeSummary> {
    let id: i64 = r.get("id")?;
    let mut st = conn.prepare_cached("select target_id from history_undo where change_id = ?1 order by target_id")?;
    let undoes = st.query_map([id], |r| r.get(0))?.collect::<rusqlite::Result<Vec<i64>>>()?;
    Ok(ChangeSummary {
        id,
        uid: r.get("uid")?,
        tree_id: r.get("tree_id")?,
        label: r.get("label")?,
        source: r.get("source")?,
        created_at: r.get("created_at")?,
        undone_by: r.get("undone_by")?,
        undoes,
        row_count: r.get("row_count")?,
    })
}

const SUMMARY_SQL: &str =
    "select c.*, (select count(*) from history_rows r where r.change_id = c.id) as row_count from history_changes c";

pub fn get_change(conn: &Connection, id: i64) -> Res<ChangeSummary> {
    conn.query_row(&format!("{SUMMARY_SQL} where c.id = ?1"), [id], |r| summary_from(conn, r))
        .optional()
        .map_err(err)?
        .ok_or_else(|| "Cette modification n’existe plus dans l’historique.".into())
}

/// Les entrées d'un arbre, de la plus récente à la plus ancienne.
pub fn list(conn: &Connection, tree_id: &str, limit: i64, offset: i64) -> Res<Vec<ChangeSummary>> {
    let mut st = conn
        .prepare(&format!("{SUMMARY_SQL} where c.tree_id = ?1 order by c.id desc limit ?2 offset ?3"))
        .map_err(err)?;
    let rows = st
        .query_map(params![tree_id, limit, offset], |r| summary_from(conn, r))
        .map_err(err)?;
    rows.collect::<rusqlite::Result<_>>().map_err(err)
}

/// Lignes brutes d'une entrée, dans l'ordre où elles ont été écrites.
pub fn raw_rows(conn: &Connection, id: i64) -> Res<Vec<RowChange>> {
    let mut st = conn
        .prepare("select tbl, op, key, before, after from history_rows where change_id = ?1 order by seq")
        .map_err(err)?;
    let rows = st
        .query_map([id], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, String>(2)?,
                r.get::<_, Option<String>>(3)?,
                r.get::<_, Option<String>>(4)?,
            ))
        })
        .map_err(err)?;
    let mut out = Vec::new();
    for row in rows {
        let (tbl, op, key, before, after) = row.map_err(err)?;
        out.push(RowChange {
            tbl,
            op,
            key: serde_json::from_str(&key).map_err(err)?,
            before: parse(before)?,
            after: parse(after)?,
        });
    }
    Ok(out)
}

pub fn detail(conn: &Connection, id: i64) -> Res<ChangeDetail> {
    Ok(ChangeDetail {
        change: get_change(conn, id)?,
        rows: summarize(&raw_rows(conn, id)?),
    })
}

/// Efface l'historique d'un arbre (quand l'arbre lui-même est supprimé).
pub fn forget_tree(conn: &Connection, tree_id: &str) -> Res<()> {
    conn.execute("delete from history_changes where tree_id = ?1", [tree_id])
        .map_err(err)?;
    Ok(())
}

// ---------------------------------------------------------------------
// Rejouer des lignes (annulation, synchronisation)
// ---------------------------------------------------------------------

fn check_table(tbl: &str) -> Res<()> {
    if TRACKED.contains(&tbl) {
        Ok(())
    } else {
        // arrive en recevant les modifications d'un ordinateur plus à jour : rien n'est pris ni perdu,
        // tout arrivera après la mise à jour
        Err(format!("Ces modifications viennent d’une version plus récente de l’application : mettez-la à jour sur cet ordinateur pour les recevoir ({tbl})."))
    }
}

fn to_sql(v: &Value) -> SqlValue {
    match v {
        Value::Null => SqlValue::Null,
        Value::Bool(b) => SqlValue::Integer(*b as i64),
        Value::Number(n) => n
            .as_i64()
            .map(SqlValue::Integer)
            .or_else(|| n.as_f64().map(SqlValue::Real))
            .unwrap_or(SqlValue::Null),
        Value::String(s) => SqlValue::Text(s.clone()),
        other => SqlValue::Text(other.to_string()),
    }
}

fn key_where(info: &TableInfo, key: &Value, start: usize) -> (String, Vec<SqlValue>) {
    let mut conds = Vec::new();
    let mut args = Vec::new();
    for (i, c) in info.pk.iter().enumerate() {
        conds.push(format!("{c} = ?{}", start + i));
        args.push(to_sql(key.get(c).unwrap_or(&Value::Null)));
    }
    (conds.join(" and "), args)
}

/// État actuel d'une ligne (même forme JSON que dans le journal), ou None si elle n'existe pas.
fn current(conn: &Connection, tbl: &str, key: &Value) -> Res<Option<Value>> {
    check_table(tbl)?;
    let info = table_info(conn, tbl)?;
    let (w, args) = key_where(&info, key, 1);
    let sql = format!("select {} from main.{tbl} where {w}", json_expr("", &info.cols));
    let s: Option<String> = conn
        .query_row(&sql, rusqlite::params_from_iter(args), |r| r.get(0))
        .optional()
        .map_err(err)?;
    parse(s)
}

/// État actuel d'une ligne (None si elle n'existe pas). Sert à la synchronisation.
pub fn current_row(conn: &Connection, tbl: &str, key: &Value) -> Res<Option<Value>> {
    current(conn, tbl, key)
}

/// Toutes les lignes d'un arbre, sous forme d'ajouts rejouables avec [`apply_rows`]
/// (tables dans l'ordre de [`TRACKED`], l'arbre d'abord). Sert à la synchronisation.
pub fn snapshot(conn: &Connection, tree_id: &str) -> Res<Vec<RowChange>> {
    let mut out = Vec::new();
    for tbl in TRACKED {
        let info = table_info(conn, tbl)?;
        let col = if *tbl == "trees" { "id" } else { "tree_id" };
        let mut st = conn
            .prepare(&format!("select {} from main.{tbl} where {col} = ?1", json_expr("", &info.cols)))
            .map_err(err)?;
        let rows = st.query_map([tree_id], |r| r.get::<_, String>(0)).map_err(err)?;
        for row in rows {
            let v: Value = serde_json::from_str(&row.map_err(err)?).map_err(err)?;
            let key: serde_json::Map<String, Value> = info.pk.iter().map(|k| (k.clone(), v[k.as_str()].clone())).collect();
            out.push(RowChange {
                tbl: tbl.to_string(),
                op: "insert".into(),
                key: Value::Object(key),
                before: None,
                after: Some(v),
            });
        }
    }
    Ok(out)
}

/// Écrit l'état voulu d'une ligne : la crée, la remplace ou la supprime (`state` = None).
fn put(conn: &Connection, tbl: &str, key: &Value, state: Option<&Value>) -> Res<()> {
    check_table(tbl)?;
    let info = table_info(conn, tbl)?;
    let (w, args) = key_where(&info, key, 1);
    match state {
        None => {
            conn.execute(&format!("delete from main.{tbl} where {w}"), rusqlite::params_from_iter(args))
                .map_err(err)?;
        }
        Some(v) => {
            let obj = v.as_object().ok_or("Ligne invalide.")?;
            let cols: Vec<&String> = info.cols.iter().filter(|c| obj.contains_key(c.as_str())).collect();
            let vals: Vec<SqlValue> = cols.iter().map(|c| to_sql(&obj[c.as_str()])).collect();
            let exists = current(conn, tbl, key)?.is_some();
            if exists {
                let sets: Vec<String> = cols.iter().enumerate().map(|(i, c)| format!("{c} = ?{}", i + 1)).collect();
                let (w, kargs) = key_where(&info, key, cols.len() + 1);
                let mut all = vals;
                all.extend(kargs);
                conn.execute(
                    &format!("update main.{tbl} set {} where {w}", sets.join(", ")),
                    rusqlite::params_from_iter(all),
                )
                .map_err(err)?;
            } else {
                let names: Vec<&str> = cols.iter().map(|c| c.as_str()).collect();
                let marks: Vec<String> = (1..=cols.len()).map(|i| format!("?{i}")).collect();
                conn.execute(
                    &format!("insert into main.{tbl} ({}) values ({})", names.join(", "), marks.join(", ")),
                    rusqlite::params_from_iter(vals),
                )
                .map_err(err)?;
            }
        }
    }
    Ok(())
}

/// Rejoue des lignes du journal dans l'ordre (état « after » de chacune).
/// Sert à la synchronisation : à appeler dans [`preview`] ou [`record`].
pub fn apply_rows(conn: &Connection, rows: &[RowChange]) -> Res<()> {
    conn.execute_batch("pragma defer_foreign_keys = on;").map_err(err)?;
    for r in rows {
        put(conn, &r.tbl, &r.key, r.after.as_ref())?;
    }
    Ok(())
}

/// Lignes inverses des entrées données (de la plus récente à la plus ancienne).
fn inverse_rows(conn: &Connection, ids: &[i64]) -> Res<Vec<RowChange>> {
    let mut ids = ids.to_vec();
    ids.sort_unstable_by(|a, b| b.cmp(a));
    ids.dedup();
    let mut out = Vec::new();
    for id in ids {
        let mut rows = raw_rows(conn, id)?;
        rows.reverse();
        out.extend(rows.into_iter().map(|r| RowChange {
            op: match r.op.as_str() {
                "insert" => "delete".into(),
                "delete" => "insert".into(),
                o => o.into(),
            },
            tbl: r.tbl,
            key: r.key,
            before: r.after,
            after: r.before,
        }));
    }
    Ok(out)
}

/// Lignes retouchées depuis : leur état actuel n'est plus celui laissé par ces entrées.
fn conflicts(conn: &Connection, ids: &[i64]) -> Res<Vec<RowChange>> {
    // état attendu = dernier « after » de chaque ligne, toutes entrées confondues
    let mut ids = ids.to_vec();
    ids.sort_unstable();
    let mut expected: Vec<((String, String), RowChange)> = Vec::new();
    for id in ids {
        for r in raw_rows(conn, id)? {
            let k = (r.tbl.clone(), r.key.to_string());
            match expected.iter_mut().find(|(kk, _)| *kk == k) {
                Some((_, e)) => e.after = r.after,
                None => expected.push((k, r)),
            }
        }
    }
    let mut out = Vec::new();
    for (_, e) in expected {
        let now = current(conn, &e.tbl, &e.key)?;
        if now != e.after {
            out.push(RowChange {
                op: "update".into(),
                before: e.after,
                after: now,
                ..e
            });
        }
    }
    Ok(out)
}

fn check_undoable(conn: &Connection, tree_id: &str, ids: &[i64]) -> Res<()> {
    if ids.is_empty() {
        return Err("Aucune modification à annuler.".into());
    }
    for id in ids {
        let c = get_change(conn, *id)?;
        if c.tree_id != tree_id {
            return Err("Cette modification concerne un autre arbre.".into());
        }
        if c.undone_by.is_some() {
            return Err(format!("« {} » est déjà annulée.", c.label));
        }
    }
    Ok(())
}

/// Aperçu de l'annulation des entrées données, sans rien changer.
pub fn preview_undo(conn: &mut Connection, tree_id: &str, ids: &[i64]) -> Res<UndoPreview> {
    check_undoable(conn, tree_id, ids)?;
    let conflicts = conflicts(conn, ids)?;
    let inv = inverse_rows(conn, ids)?;
    let ((), rows) = preview(conn, |c| apply_rows(c, &inv))?;
    Ok(UndoPreview { rows, conflicts })
}

/// Annule les entrées données en une nouvelle entrée d'historique (elle-même annulable,
/// ce qui sert de « rétablir »). Refuse si des lignes ont été retouchées depuis.
pub fn undo(conn: &mut Connection, tree_id: &str, ids: &[i64], label: &str) -> Res<ChangeSummary> {
    check_undoable(conn, tree_id, ids)?;
    if !conflicts(conn, ids)?.is_empty() {
        return Err("Des modifications plus récentes touchent les mêmes fiches : revenez plutôt à l’état d’avant cette modification.".into());
    }
    let inv = inverse_rows(conn, ids)?;
    let sp = conn.savepoint().map_err(err)?;
    start_capture(&sp)?;
    apply_rows(&sp, &inv)?;
    let rows = stop_capture(&sp)?;
    let change = match save_change(&sp, label, "local", &rows, ids)? {
        Some(c) => c,
        None => {
            // rien à rejouer (lignes déjà dans l'état voulu) : on garde quand même la trace
            sp.execute(
                "insert into history_changes (uid, tree_id, label, source, created_at) values (?1, ?2, ?3, 'local', ?4)",
                params![new_id(), tree_id, label, now()],
            )
            .map_err(err)?;
            let id = sp.last_insert_rowid();
            for t in ids {
                sp.execute("insert into history_undo (change_id, target_id) values (?1, ?2)", params![id, t])
                    .map_err(err)?;
                sp.execute("update history_changes set undone_by = ?1 where id = ?2", params![id, t])
                    .map_err(err)?;
            }
            get_change(&sp, id)?
        }
    };
    sp.commit().map_err(err)?;
    Ok(change)
}

/// Entrées à annuler pour revenir à l'état d'avant l'entrée `id` : celle-ci et toutes les
/// suivantes encore en vigueur (une annulation dont toutes les cibles sont aussi
/// postérieures s'efface avec elles).
pub fn revert_targets(conn: &Connection, tree_id: &str, id: i64) -> Res<Vec<i64>> {
    let mut st = conn
        .prepare(
            "select c.id from history_changes c
             where c.tree_id = ?1 and c.id >= ?2 and c.undone_by is null
               and not (exists (select 1 from history_undo u where u.change_id = c.id)
                        and not exists (select 1 from history_undo u where u.change_id = c.id and u.target_id < ?2))
             order by c.id desc",
        )
        .map_err(err)?;
    let rows = st.query_map(params![tree_id, id], |r| r.get(0)).map_err(err)?;
    rows.collect::<rusqlite::Result<_>>().map_err(err)
}

// ---------------------------------------------------------------------
// Opérations simples, décrites en JSON par l'interface (ou un import, une synchro…)
// ---------------------------------------------------------------------

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(tag = "op", rename_all = "snake_case")]
pub enum Op {
    /// `person.id` peut être fourni (pour y faire référence dans les opérations suivantes)
    CreatePerson { person: Person },
    UpdatePerson { id: String, values: Map<String, Value> },
    DeletePerson { id: String },
    AddParentLink { parent_id: String, child_id: String },
    RemoveParentLink { parent_id: String, child_id: String },
    AddUnion {
        #[serde(default)]
        id: Option<String>,
        person1_id: String,
        person2_id: String,
        #[serde(default = "default_kind")]
        kind: String,
        #[serde(default)]
        date: String,
        #[serde(default)]
        place: String,
    },
    UpdateUnion { id: String, values: Map<String, Value> },
    RemoveUnion { id: String },
    UpdateDocument { id: String, values: Map<String, Value> },
    LinkDocument { document_id: String, person_id: String },
    UnlinkDocument { document_id: String, person_id: String },
    /// la fiche disparaît ; le fichier reste sur le disque pour pouvoir annuler
    DeleteDocument { id: String },
    SetRootPerson { person_id: Option<String> },
    RenameTree { name: String },
    /// montrer (ou ne pas montrer) quelqu'un parmi les personnes remarquables
    SetHighlight {
        person_id: String,
        reason: String,
        #[serde(default)]
        hidden: bool,
        #[serde(default)]
        text: String,
    },
    RemoveHighlight { person_id: String, reason: String },
    /// un endroit où la personne a habité (`residence.id` peut être fourni)
    AddResidence { residence: Residence },
    UpdateResidence { id: String, values: Map<String, Value> },
    RemoveResidence { id: String },
    /// notes personnelles sur quelqu'un ; un texte vide les efface
    SetPersonalNote { person_id: String, text: String },
}

fn default_kind() -> String {
    "mariage".into()
}

/// Exécute une opération ; renvoie l'identifiant créé le cas échéant.
pub fn run_op(conn: &Connection, tree_id: &str, op: &Op) -> Res<Value> {
    match op {
        Op::CreatePerson { person } => {
            let mut p = person.clone();
            p.tree_id = tree_id.into();
            if p.id.is_empty() {
                p.id = new_id();
            }
            p.wikipedia_url = db::normalize_wikipedia_url(&p.wikipedia_url)?;
            db::insert_person(conn, &p)?;
            return Ok(Value::String(p.id));
        }
        Op::UpdatePerson { id, values } => db::update_person(conn, id, values)?,
        Op::DeletePerson { id } => db::delete_person(conn, id)?,
        Op::AddParentLink { parent_id, child_id } => db::add_parent_link(conn, tree_id, parent_id, child_id)?,
        Op::RemoveParentLink { parent_id, child_id } => db::remove_parent_link(conn, parent_id, child_id)?,
        Op::AddUnion {
            id,
            person1_id,
            person2_id,
            kind,
            date,
            place,
        } => {
            let u = Union {
                id: id.clone().filter(|s| !s.is_empty()).unwrap_or_else(new_id),
                tree_id: tree_id.into(),
                person1_id: person1_id.clone(),
                person2_id: person2_id.clone(),
                kind: kind.clone(),
                date: date.clone(),
                place: place.clone(),
                ended: false,
            };
            db::insert_union(conn, &u)?;
            return Ok(Value::String(u.id));
        }
        Op::UpdateUnion { id, values } => db::update_union(conn, id, values)?,
        Op::RemoveUnion { id } => db::remove_union(conn, id)?,
        Op::UpdateDocument { id, values } => db::update_document(conn, id, values)?,
        Op::LinkDocument { document_id, person_id } => db::link_document(conn, tree_id, document_id, person_id)?,
        Op::UnlinkDocument { document_id, person_id } => db::unlink_document(conn, document_id, person_id)?,
        Op::DeleteDocument { id } => {
            db::delete_document(conn, id)?;
        }
        Op::SetRootPerson { person_id } => db::set_root_person(conn, tree_id, person_id.as_deref())?,
        Op::RenameTree { name } => db::rename_tree(conn, tree_id, name)?,
        Op::SetHighlight { person_id, reason, hidden, text } => highlights::set(
            conn,
            &highlights::Highlight {
                tree_id: tree_id.into(),
                person_id: person_id.clone(),
                reason: reason.clone(),
                hidden: *hidden,
                text: text.clone(),
            },
        )?,
        Op::RemoveHighlight { person_id, reason } => highlights::remove(conn, person_id, reason)?,
        Op::AddResidence { residence } => {
            let id = if residence.id.is_empty() { new_id() } else { residence.id.clone() };
            residences::insert(conn, &Residence { id: id.clone(), tree_id: tree_id.into(), ..residence.clone() })?;
            return Ok(Value::String(id));
        }
        Op::UpdateResidence { id, values } => residences::update(conn, id, values)?,
        Op::RemoveResidence { id } => residences::remove(conn, id)?,
        Op::SetPersonalNote { person_id, text } => crate::personal_notes::set(conn, tree_id, person_id, text)?,
    }
    Ok(Value::Null)
}

fn run_ops(conn: &Connection, tree_id: &str, ops: &[Op]) -> Res<Vec<Value>> {
    ops.iter().map(|op| run_op(conn, tree_id, op)).collect()
}

pub fn preview_ops(conn: &mut Connection, tree_id: &str, ops: &[Op]) -> Res<Vec<RowChange>> {
    Ok(preview(conn, |c| run_ops(c, tree_id, ops))?.1)
}

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct Applied {
    pub change: Option<ChangeSummary>,
    /// un résultat par opération (identifiant créé, ou null)
    pub results: Vec<Value>,
}

pub fn apply_ops(conn: &mut Connection, tree_id: &str, label: &str, source: &str, ops: &[Op]) -> Res<Applied> {
    let (results, change) = record(conn, label, source, |c| run_ops(c, tree_id, ops))?;
    Ok(Applied { change, results })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn mem() -> Connection {
        let c = Connection::open_in_memory().unwrap();
        db::init(&c).unwrap();
        c
    }

    fn person(first: &str) -> Person {
        Person {
            first_names: first.into(),
            last_name: "Monteil".into(),
            sex: "M".into(),
            ..Default::default()
        }
    }

    fn count(c: &Connection, sql: &str) -> i64 {
        c.query_row(sql, [], |r| r.get(0)).unwrap()
    }

    #[test]
    fn apercu_sans_effet() {
        let mut c = mem();
        let t = db::create_tree(&c, "Test").unwrap();
        let rows = preview_ops(&mut c, &t.id, &[Op::CreatePerson { person: person("Jean") }]).unwrap();
        assert_eq!(rows.len(), 1);
        assert_eq!(rows[0].op, "insert");
        assert_eq!(rows[0].after.as_ref().unwrap()["first_names"], "Jean");
        assert_eq!(count(&c, "select count(*) from persons"), 0);
        assert_eq!(count(&c, "select count(*) from history_changes"), 0);
        // le journal temporaire est bien coupé après l'aperçu
        db::create_person(&c, &t.id, person("Paul")).unwrap();
        assert_eq!(count(&c, "select count(*) from temp.h_rows"), 0);
    }

    #[test]
    fn annuler_et_retablir() {
        let mut c = mem();
        let t = db::create_tree(&c, "Test").unwrap();
        let pid = new_id();
        let a = apply_ops(
            &mut c,
            &t.id,
            "Ajout de Jean",
            "local",
            &[Op::CreatePerson {
                person: Person { id: pid.clone(), ..person("Jean") },
            }],
        )
        .unwrap();
        assert_eq!(a.results[0], Value::String(pid.clone()));
        let first = a.change.unwrap();
        let mut values = Map::new();
        values.insert("birth_date".into(), "1888".into());
        let second = apply_ops(&mut c, &t.id, "Naissance", "local", &[Op::UpdatePerson { id: pid.clone(), values }])
            .unwrap()
            .change
            .unwrap();

        // annuler la création alors que la fiche a été retouchée : conflit
        let p = preview_undo(&mut c, &t.id, &[first.id]).unwrap();
        assert_eq!(p.conflicts.len(), 1);
        assert!(undo(&mut c, &t.id, &[first.id], "x").is_err());

        // annuler la dernière : possible
        let u = undo(&mut c, &t.id, &[second.id], "Annulation : Naissance").unwrap();
        assert_eq!(u.undoes, vec![second.id]);
        assert_eq!(count(&c, "select count(*) from persons where birth_date = ''"), 1);
        assert_eq!(get_change(&c, second.id).unwrap().undone_by, Some(u.id));

        // rétablir = annuler l'annulation
        let r = undo(&mut c, &t.id, &[u.id], "Rétablir").unwrap();
        assert_eq!(count(&c, "select count(*) from persons where birth_date = '1888'"), 1);
        assert_eq!(get_change(&c, second.id).unwrap().undone_by, None);

        // revenir à l'état d'avant la création : tout disparaît
        let ids = revert_targets(&c, &t.id, first.id).unwrap();
        // r annule u, qui annulait second : les deux s'effacent, il reste second et first
        let _ = r;
        assert_eq!(ids, vec![second.id, first.id]);
        undo(&mut c, &t.id, &ids, "Retour").unwrap();
        assert_eq!(count(&c, "select count(*) from persons"), 0);
    }

    #[test]
    fn suppression_en_cascade_annulable() {
        let mut c = mem();
        let t = db::create_tree(&c, "Test").unwrap();
        let a = db::create_person(&c, &t.id, person("Pierre")).unwrap();
        let b = db::create_person(&c, &t.id, person("Jean")).unwrap();
        let w = db::create_person(&c, &t.id, Person { sex: "F".into(), ..person("Marie") }).unwrap();
        db::add_parent_link(&c, &t.id, &a.id, &b.id).unwrap();
        db::set_root_person(&c, &t.id, Some(&a.id)).unwrap();
        record(&mut c, "union", "local", |c| run_op(c, &t.id, &Op::AddUnion {
            id: None,
            person1_id: a.id.clone(),
            person2_id: w.id.clone(),
            kind: "mariage".into(),
            date: String::new(),
            place: String::new(),
        }))
        .unwrap();

        let rows = preview_ops(&mut c, &t.id, &[Op::DeletePerson { id: a.id.clone() }]).unwrap();
        let tables: Vec<&str> = rows.iter().map(|r| r.tbl.as_str()).collect();
        assert!(tables.contains(&"parent_links") && tables.contains(&"unions") && tables.contains(&"trees"), "{tables:?}");

        let d = apply_ops(&mut c, &t.id, "Suppression", "local", &[Op::DeletePerson { id: a.id.clone() }])
            .unwrap()
            .change
            .unwrap();
        assert_eq!(count(&c, "select count(*) from parent_links"), 0);
        undo(&mut c, &t.id, &[d.id], "Annulation").unwrap();
        assert_eq!(count(&c, "select count(*) from parent_links"), 1);
        assert_eq!(count(&c, "select count(*) from unions"), 1);
        assert_eq!(count(&c, "select count(*) from persons"), 3);
        let root: Option<String> = c.query_row("select root_person_id from trees", [], |r| r.get(0)).unwrap();
        assert_eq!(root, Some(a.id));
    }

    #[test]
    fn echec_sans_trace() {
        let mut c = mem();
        let t = db::create_tree(&c, "Test").unwrap();
        let r = apply_ops(
            &mut c,
            &t.id,
            "x",
            "local",
            &[
                Op::CreatePerson { person: person("Jean") },
                Op::AddParentLink {
                    parent_id: "inconnu".into(),
                    child_id: "inconnu2".into(),
                },
            ],
        );
        assert!(r.is_err());
        assert_eq!(count(&c, "select count(*) from persons"), 0);
        assert_eq!(count(&c, "select count(*) from history_changes"), 0);
    }

    #[test]
    fn journal_et_synchro() {
        let mut c = mem();
        let t = db::create_tree(&c, "Test").unwrap();
        let ch = apply_ops(&mut c, &t.id, "Ajout", "local", &[Op::CreatePerson { person: person("Jean") }])
            .unwrap()
            .change
            .unwrap();
        assert_eq!(list(&c, &t.id, 50, 0).unwrap().len(), 1);
        let rows = raw_rows(&c, ch.id).unwrap();
        // rejouer les lignes sur une autre base (même arbre)
        let mut other = mem();
        other
            .execute("insert into trees (id, name, created_at) values (?1, 'Test', ?2)", params![t.id, t.created_at])
            .unwrap();
        record(&mut other, "Reçu", "sync:test", |c| apply_rows(c, &rows)).unwrap();
        assert_eq!(count(&other, "select count(*) from persons where first_names = 'Jean'"), 1);
    }
}
