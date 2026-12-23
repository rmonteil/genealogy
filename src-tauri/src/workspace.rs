//! Espace de travail : les trouvailles pas encore classées (notes, liens, documents)
//! et les hypothèses (« le père de Jean est-il Pierre ou Paul ? »).
//!
//! Une trouvaille peut ensuite être rattachée à une personne de l'arbre ; une hypothèse
//! se valide en choisissant l'une de ses pistes, qui entre alors dans l'arbre.

use crate::db::{self, err, new_id, now, Person, Res};
use crate::leads::{self, Dismissal};
use crate::site;
use rusqlite::{params, Connection, OptionalExtension, Row};
use serde::{Deserialize, Serialize};
use serde_json::Map;
use std::collections::HashMap;

/// Tables créées à part des versions de la base (`if not exists`) : l'espace de travail
/// s'ajoute aux bases existantes sans toucher à leur numéro de version.
const SCHEMA: &str = r#"
create table if not exists hypotheses (
  id             text primary key,
  tree_id        text not null references trees (id) on delete cascade,
  title          text not null default '',
  notes          text not null default '',
  person_id      text references persons (id) on delete set null,
  relation       text not null default 'autre' check (relation in ('pere', 'mere', 'conjoint', 'enfant', 'autre')),
  status         text not null default 'ouverte' check (status in ('ouverte', 'validee', 'abandonnee')),
  chosen_candidate_id text,
  created_at     text not null,
  updated_at     text not null
);
create index if not exists hypotheses_tree_idx on hypotheses (tree_id);

create table if not exists hypothesis_candidates (
  id            text primary key,
  tree_id       text not null references trees (id) on delete cascade,
  hypothesis_id text not null references hypotheses (id) on delete cascade,
  person_id     text references persons (id) on delete set null,
  first_names   text not null default '',
  last_name     text not null default '',
  sex           text not null default 'U' check (sex in ('F', 'M', 'U')),
  birth_date    text not null default '',
  birth_place   text not null default '',
  death_date    text not null default '',
  death_place   text not null default '',
  arguments     text not null default '',
  created_at    text not null
);
create index if not exists hypothesis_candidates_tree_idx on hypothesis_candidates (tree_id);

create table if not exists finds (
  id            text primary key,
  tree_id       text not null references trees (id) on delete cascade,
  kind          text not null default 'note' check (kind in ('note', 'lien', 'document')),
  title         text not null default '',
  content       text not null default '',
  url           text not null default '',
  source        text not null default '',
  document_id   text references documents (id) on delete cascade,
  hypothesis_id text references hypotheses (id) on delete set null,
  created_at    text not null,
  updated_at    text not null
);
create index if not exists finds_tree_idx on finds (tree_id);
"#;

pub fn init(conn: &Connection) -> Res<()> {
    conn.execute_batch(SCHEMA).map_err(err)
}

#[derive(Serialize, Deserialize, Clone, Debug, Default)]
#[serde(default)]
pub struct Find {
    pub id: String,
    pub tree_id: String,
    pub kind: String,
    pub title: String,
    pub content: String,
    pub url: String,
    /// où on l'a trouvée (archives, site, cousin…)
    pub source: String,
    pub document_id: Option<String>,
    pub hypothesis_id: Option<String>,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Serialize, Deserialize, Clone, Debug, Default)]
#[serde(default)]
pub struct Hypothesis {
    pub id: String,
    pub tree_id: String,
    pub title: String,
    pub notes: String,
    /// personne de l'arbre dont on cherche le parent, le conjoint…
    pub person_id: Option<String>,
    pub relation: String,
    pub status: String,
    pub chosen_candidate_id: Option<String>,
    pub created_at: String,
    pub updated_at: String,
}

/// Une piste : une personne déjà dans l'arbre, ou quelqu'un qu'on n'y a pas encore mis.
#[derive(Serialize, Deserialize, Clone, Debug, Default)]
#[serde(default)]
pub struct Candidate {
    pub id: String,
    pub tree_id: String,
    pub hypothesis_id: String,
    pub person_id: Option<String>,
    pub first_names: String,
    pub last_name: String,
    pub sex: String,
    pub birth_date: String,
    pub birth_place: String,
    pub death_date: String,
    pub death_place: String,
    pub arguments: String,
    pub created_at: String,
}

#[derive(Serialize, Deserialize, Clone, Debug, Default)]
#[serde(default)]
pub struct Workspace {
    pub finds: Vec<Find>,
    pub hypotheses: Vec<Hypothesis>,
    pub candidates: Vec<Candidate>,
    /// pistes écartées, avec leur raison (leads.rs) ; absentes des anciennes sauvegardes
    pub dismissals: Vec<Dismissal>,
}

fn find_from(r: &Row) -> rusqlite::Result<Find> {
    Ok(Find {
        id: r.get("id")?,
        tree_id: r.get("tree_id")?,
        kind: r.get("kind")?,
        title: r.get("title")?,
        content: r.get("content")?,
        url: r.get("url")?,
        source: r.get("source")?,
        document_id: r.get("document_id")?,
        hypothesis_id: r.get("hypothesis_id")?,
        created_at: r.get("created_at")?,
        updated_at: r.get("updated_at")?,
    })
}

fn hypothesis_from(r: &Row) -> rusqlite::Result<Hypothesis> {
    Ok(Hypothesis {
        id: r.get("id")?,
        tree_id: r.get("tree_id")?,
        title: r.get("title")?,
        notes: r.get("notes")?,
        person_id: r.get("person_id")?,
        relation: r.get("relation")?,
        status: r.get("status")?,
        chosen_candidate_id: r.get("chosen_candidate_id")?,
        created_at: r.get("created_at")?,
        updated_at: r.get("updated_at")?,
    })
}

fn candidate_from(r: &Row) -> rusqlite::Result<Candidate> {
    Ok(Candidate {
        id: r.get("id")?,
        tree_id: r.get("tree_id")?,
        hypothesis_id: r.get("hypothesis_id")?,
        person_id: r.get("person_id")?,
        first_names: r.get("first_names")?,
        last_name: r.get("last_name")?,
        sex: r.get("sex")?,
        birth_date: r.get("birth_date")?,
        birth_place: r.get("birth_place")?,
        death_date: r.get("death_date")?,
        death_place: r.get("death_place")?,
        arguments: r.get("arguments")?,
        created_at: r.get("created_at")?,
    })
}

fn rows<T>(conn: &Connection, sql: &str, tree_id: &str, f: fn(&Row) -> rusqlite::Result<T>) -> Res<Vec<T>> {
    let mut stmt = conn.prepare(sql).map_err(err)?;
    let it = stmt.query_map([tree_id], f).map_err(err)?;
    it.collect::<rusqlite::Result<Vec<T>>>().map_err(err)
}

pub fn load(conn: &Connection, tree_id: &str) -> Res<Workspace> {
    Ok(Workspace {
        finds: rows(
            conn,
            "select * from finds where tree_id = ?1 order by created_at desc",
            tree_id,
            find_from,
        )?,
        hypotheses: rows(
            conn,
            "select * from hypotheses where tree_id = ?1 order by created_at desc",
            tree_id,
            hypothesis_from,
        )?,
        candidates: rows(
            conn,
            "select * from hypothesis_candidates where tree_id = ?1 order by created_at",
            tree_id,
            candidate_from,
        )?,
        dismissals: rows(
            conn,
            "select * from dismissed_leads where tree_id = ?1 order by created_at",
            tree_id,
            leads::from_row,
        )?,
    })
}

fn check_in(value: &str, allowed: &[&str], what: &str) -> Res<()> {
    if allowed.contains(&value) {
        Ok(())
    } else {
        Err(format!("{what} inconnu : {value}"))
    }
}

const FIND_KINDS: &[&str] = &["note", "lien", "document"];
const RELATIONS: &[&str] = &["pere", "mere", "conjoint", "enfant", "autre"];
const STATUSES: &[&str] = &["ouverte", "validee", "abandonnee"];

// ---------------------------------------------------------------------
// Trouvailles
// ---------------------------------------------------------------------

pub fn insert_find(conn: &Connection, f: &Find) -> Res<()> {
    check_in(&f.kind, FIND_KINDS, "Type de trouvaille")?;
    conn.execute(
        "insert into finds (id, tree_id, kind, title, content, url, source, document_id, hypothesis_id, created_at, updated_at)
         values (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)",
        params![
            f.id,
            f.tree_id,
            f.kind,
            f.title,
            f.content,
            f.url,
            f.source,
            f.document_id,
            f.hypothesis_id,
            f.created_at,
            f.updated_at
        ],
    )
    .map_err(err)?;
    Ok(())
}

pub fn create_find(conn: &Connection, tree_id: &str, input: Find) -> Res<Find> {
    let ts = now();
    let f = Find {
        id: new_id(),
        tree_id: tree_id.into(),
        kind: if input.kind.is_empty() { "note".into() } else { input.kind.clone() },
        title: input.title.trim().into(),
        created_at: ts.clone(),
        updated_at: ts,
        ..input
    };
    if f.title.is_empty() && f.content.trim().is_empty() && f.url.trim().is_empty() && f.document_id.is_none() {
        return Err("La trouvaille est vide.".into());
    }
    insert_find(conn, &f)?;
    Ok(f)
}

pub fn update_find(conn: &Connection, id: &str, values: &Map<String, serde_json::Value>) -> Res<()> {
    db::update_row(
        conn,
        "finds",
        id,
        values,
        &["title", "content", "url", "source", "hypothesis_id"],
        true,
    )
}

fn get_find(conn: &Connection, id: &str) -> Res<Find> {
    conn.query_row("select * from finds where id = ?1", [id], find_from)
        .optional()
        .map_err(err)?
        .ok_or_else(|| "Cette trouvaille n’existe plus.".into())
}

/// Supprime la trouvaille. Si c'était un document que personne d'autre n'utilise,
/// le document part aussi : renvoie alors le chemin du fichier à effacer.
pub fn delete_find(conn: &Connection, id: &str) -> Res<Option<String>> {
    let f = get_find(conn, id)?;
    conn.execute("delete from finds where id = ?1", [id]).map_err(err)?;
    let Some(doc) = f.document_id else { return Ok(None) };
    let used: bool = conn
        .query_row(
            "select exists(select 1 from document_persons where document_id = ?1)
                 or exists(select 1 from finds where document_id = ?1)
                 or exists(select 1 from persons where photo_document_id = ?1)",
            [&doc],
            |r| r.get(0),
        )
        .map_err(err)?;
    if used {
        return Ok(None);
    }
    db::delete_document(conn, &doc).map(Some)
}

/// Range la trouvaille sur la fiche d'une personne, puis la retire de l'espace de travail :
/// un document est relié à la personne, une note ou un lien s'ajoute à ses notes.
pub fn attach_find(conn: &Connection, id: &str, person_id: &str) -> Res<()> {
    let f = get_find(conn, id)?;
    let person_tree: String = conn
        .query_row("select tree_id from persons where id = ?1", [person_id], |r| r.get(0))
        .optional()
        .map_err(err)?
        .ok_or("Cette personne n’existe plus.")?;
    if person_tree != f.tree_id {
        return Err("Cette personne appartient à un autre arbre.".into());
    }
    if let Some(doc) = &f.document_id {
        db::link_document(conn, &f.tree_id, doc, person_id)?;
    }
    let text = find_as_note(&f);
    if !text.is_empty() {
        let notes: String = conn
            .query_row("select notes from persons where id = ?1", [person_id], |r| r.get(0))
            .map_err(err)?;
        let notes = if notes.trim().is_empty() {
            text
        } else {
            format!("{}\n\n{text}", notes.trim_end())
        };
        let mut m = Map::new();
        m.insert("notes".into(), notes.into());
        db::update_person(conn, person_id, &m)?;
    }
    conn.execute("delete from finds where id = ?1", [id]).map_err(err)?;
    Ok(())
}

/// Texte ajouté aux notes de la personne. Pour un document, le titre et la description
/// suivent déjà le document : on ne recopie que le texte de la trouvaille.
fn find_as_note(f: &Find) -> String {
    let mut lines: Vec<String> = Vec::new();
    if f.document_id.is_none() && !f.title.trim().is_empty() {
        lines.push(f.title.trim().into());
    }
    if !f.content.trim().is_empty() {
        lines.push(f.content.trim().into());
    }
    if !f.url.trim().is_empty() {
        lines.push(f.url.trim().into());
    }
    if !f.source.trim().is_empty() {
        lines.push(format!("Source : {}", f.source.trim()));
    }
    lines.join("\n")
}

// ---------------------------------------------------------------------
// Hypothèses et pistes
// ---------------------------------------------------------------------

pub fn insert_hypothesis(conn: &Connection, h: &Hypothesis) -> Res<()> {
    check_in(&h.relation, RELATIONS, "Lien")?;
    check_in(&h.status, STATUSES, "État")?;
    conn.execute(
        "insert into hypotheses (id, tree_id, title, notes, person_id, relation, status, chosen_candidate_id, created_at, updated_at)
         values (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)",
        params![
            h.id,
            h.tree_id,
            h.title,
            h.notes,
            h.person_id,
            h.relation,
            h.status,
            h.chosen_candidate_id,
            h.created_at,
            h.updated_at
        ],
    )
    .map_err(err)?;
    Ok(())
}

pub fn create_hypothesis(conn: &Connection, tree_id: &str, input: Hypothesis) -> Res<Hypothesis> {
    if input.title.trim().is_empty() {
        return Err("Écrivez la question que vous vous posez.".into());
    }
    let ts = now();
    let h = Hypothesis {
        id: new_id(),
        tree_id: tree_id.into(),
        title: input.title.trim().into(),
        relation: if input.relation.is_empty() {
            "autre".into()
        } else {
            input.relation.clone()
        },
        status: "ouverte".into(),
        chosen_candidate_id: None,
        created_at: ts.clone(),
        updated_at: ts,
        ..input
    };
    insert_hypothesis(conn, &h)?;
    Ok(h)
}

pub fn update_hypothesis(conn: &Connection, id: &str, values: &Map<String, serde_json::Value>) -> Res<()> {
    if let Some(r) = values.get("relation").and_then(|v| v.as_str()) {
        check_in(r, RELATIONS, "Lien")?;
    }
    if let Some(s) = values.get("status").and_then(|v| v.as_str()) {
        check_in(s, STATUSES, "État")?;
    }
    db::update_row(
        conn,
        "hypotheses",
        id,
        values,
        &["title", "notes", "person_id", "relation", "status"],
        true,
    )
}

pub fn delete_hypothesis(conn: &Connection, id: &str) -> Res<()> {
    conn.execute("delete from hypotheses where id = ?1", [id]).map_err(err)?;
    Ok(())
}

fn get_hypothesis(conn: &Connection, id: &str) -> Res<Hypothesis> {
    conn.query_row("select * from hypotheses where id = ?1", [id], hypothesis_from)
        .optional()
        .map_err(err)?
        .ok_or_else(|| "Cette hypothèse n’existe plus.".into())
}

pub fn insert_candidate(conn: &Connection, c: &Candidate) -> Res<()> {
    conn.execute(
        "insert into hypothesis_candidates (id, tree_id, hypothesis_id, person_id, first_names, last_name, sex,
           birth_date, birth_place, death_date, death_place, arguments, created_at)
         values (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13)",
        params![
            c.id,
            c.tree_id,
            c.hypothesis_id,
            c.person_id,
            c.first_names,
            c.last_name,
            if c.sex.is_empty() { "U" } else { &c.sex },
            c.birth_date,
            c.birth_place,
            c.death_date,
            c.death_place,
            c.arguments,
            c.created_at
        ],
    )
    .map_err(err)?;
    Ok(())
}

pub fn add_candidate(conn: &Connection, hypothesis_id: &str, input: Candidate) -> Res<Candidate> {
    let h = get_hypothesis(conn, hypothesis_id)?;
    if input.person_id.is_none() && input.first_names.trim().is_empty() && input.last_name.trim().is_empty() {
        return Err("Indiquez au moins un prénom ou un nom.".into());
    }
    let c = Candidate {
        id: new_id(),
        tree_id: h.tree_id,
        hypothesis_id: hypothesis_id.into(),
        created_at: now(),
        ..input
    };
    insert_candidate(conn, &c)?;
    Ok(c)
}

pub fn update_candidate(conn: &Connection, id: &str, values: &Map<String, serde_json::Value>) -> Res<()> {
    db::update_row(
        conn,
        "hypothesis_candidates",
        id,
        values,
        &[
            "first_names",
            "last_name",
            "sex",
            "birth_date",
            "birth_place",
            "death_date",
            "death_place",
            "arguments",
        ],
        false,
    )
}

pub fn delete_candidate(conn: &Connection, id: &str) -> Res<()> {
    conn.execute("delete from hypothesis_candidates where id = ?1", [id]).map_err(err)?;
    conn.execute(
        "update hypotheses set chosen_candidate_id = null where chosen_candidate_id = ?1",
        [id],
    )
    .map_err(err)?;
    Ok(())
}

/// `candidate` est-il un descendant de `id` ? (pour ne pas créer de boucle dans l'arbre)
pub(crate) fn is_descendant(conn: &Connection, id: &str, candidate: &str) -> Res<bool> {
    conn.query_row(
        "with recursive d(x) as (select child_id from parent_links where parent_id = ?1
           union select p.child_id from parent_links p join d on p.parent_id = d.x)
         select exists(select 1 from d where x = ?2)",
        params![id, candidate],
        |r| r.get(0),
    )
    .map_err(err)
}

/// Valide l'hypothèse avec la piste choisie : la personne entre dans l'arbre (si elle n'y
/// est pas encore), reçoit le lien prévu et les documents des trouvailles liées.
/// `other_parent` : pour un enfant, son autre parent (déjà dans l'arbre), relié en même temps.
/// Renvoie l'identifiant de la personne.
/// Pas de transaction ici : l'appel passe par history::record, qui annule tout en cas d'erreur.
pub fn validate(tx: &Connection, hypothesis_id: &str, candidate_id: &str, other_parent: Option<&str>) -> Res<String> {
    let h = get_hypothesis(tx, hypothesis_id)?;
    let c = tx
        .query_row(
            "select * from hypothesis_candidates where id = ?1 and hypothesis_id = ?2",
            params![candidate_id, hypothesis_id],
            candidate_from,
        )
        .optional()
        .map_err(err)?
        .ok_or("Cette piste n’existe plus.")?;

    let person_id = match &c.person_id {
        Some(p) => p.clone(),
        None => {
            let mut notes = format!("Ajouté(e) en validant l’hypothèse « {} ».", h.title);
            if !c.arguments.trim().is_empty() {
                notes.push_str(&format!("\n{}", c.arguments.trim()));
            }
            let p = db::create_person(
                tx,
                &h.tree_id,
                Person {
                    first_names: c.first_names.trim().into(),
                    last_name: c.last_name.trim().into(),
                    sex: match (c.sex.as_str(), h.relation.as_str()) {
                        ("M" | "F", _) => c.sex.clone(),
                        (_, "pere") => "M".into(),
                        (_, "mere") => "F".into(),
                        _ => c.sex.clone(),
                    },
                    birth_date: c.birth_date.trim().into(),
                    birth_place: c.birth_place.trim().into(),
                    death_date: c.death_date.trim().into(),
                    death_place: c.death_place.trim().into(),
                    is_deceased: surely_deceased(tx, &h, &c)?,
                    notes,
                    ..Default::default()
                },
            )?;
            tx.execute("update hypothesis_candidates set person_id = ?2 where id = ?1", params![c.id, p.id])
                .map_err(err)?;
            p.id
        }
    };

    if let Some(subject) = h.person_id.as_deref() {
        if subject == person_id {
            return Err("La personne choisie est celle de la question.".into());
        }
        match h.relation.as_str() {
            "pere" | "mere" => {
                if is_descendant(tx, subject, &person_id)? {
                    return Err("Cette personne est déjà un descendant : elle ne peut pas être aussi son parent.".into());
                }
                // l'autre parent déjà connu : on crée l'union, comme quand on ajoute un parent à la main
                let others: Vec<String> = {
                    let mut st = tx
                        .prepare("select parent_id from parent_links where child_id = ?1 and parent_id <> ?2")
                        .map_err(err)?;
                    let it = st.query_map(params![subject, person_id], |r| r.get(0)).map_err(err)?;
                    it.collect::<rusqlite::Result<_>>().map_err(err)?
                };
                check_room(tx, subject, &person_id)?;
                db::add_parent_link(tx, &h.tree_id, &person_id, subject)?;
                if let [other] = others.as_slice() {
                    add_union_if_missing(tx, &h.tree_id, other, &person_id)?;
                }
            }
            "enfant" => {
                if is_descendant(tx, &person_id, subject)? {
                    return Err("Cette personne est déjà un ancêtre : elle ne peut pas être aussi son enfant.".into());
                }
                check_room(tx, &person_id, subject)?;
                db::add_parent_link(tx, &h.tree_id, subject, &person_id)?;
                if let Some(other) = other_parent {
                    leads::link_other_parent(tx, &h.tree_id, other, &person_id)?;
                }
            }
            "conjoint" => add_union_if_missing(tx, &h.tree_id, subject, &person_id)?,
            _ => {}
        }
    }

    // les documents des trouvailles liées rejoignent la fiche de la personne
    tx.execute(
        "insert or ignore into document_persons (tree_id, document_id, person_id)
         select tree_id, document_id, ?2 from finds where hypothesis_id = ?1 and document_id is not null",
        params![hypothesis_id, person_id],
    )
    .map_err(err)?;
    tx.execute("delete from dismissed_leads where candidate_id = ?1", [candidate_id]).map_err(err)?;
    tx.execute(
        "update hypotheses set status = 'validee', chosen_candidate_id = ?2, updated_at = ?3 where id = ?1",
        params![hypothesis_id, candidate_id, now()],
    )
    .map_err(err)?;
    Ok(person_id)
}

/// Une personne ajoutée depuis une piste est-elle morte ? Décès écrit, naissance il y a plus de 100 ans
/// ou, sans date de naissance, proche de quelqu'un qui est déjà né ou mort depuis plus de 100 ans.
fn surely_deceased(conn: &Connection, h: &Hypothesis, c: &Candidate) -> Res<bool> {
    if !c.death_date.trim().is_empty() || !c.death_place.trim().is_empty() {
        return Ok(true);
    }
    let old = |year: i64, margin: i64| site::current_year() - year >= site::LIVING_MAX_AGE + margin;
    if let Some(y) = site::year_of(&c.birth_date) {
        return Ok(old(y, 0));
    }
    let Some(subject) = h.person_id.as_deref() else { return Ok(false) };
    let (birth, death): (String, String) = conn
        .query_row("select birth_date, death_date from persons where id = ?1", [subject], |r| Ok((r.get(0)?, r.get(1)?)))
        .map_err(err)?;
    // un enfant ou un conjoint peut être plus jeune : on garde de la marge
    let margin = if matches!(h.relation.as_str(), "pere" | "mere") { 0 } else { 60 };
    Ok([birth, death].iter().filter_map(|d| site::year_of(d)).any(|y| old(y, margin)))
}

/// Refuse un second père, une seconde mère ou un troisième parent : le lien déjà là, même
/// probable, doit d'abord être retiré, à la main.
pub(crate) fn check_room(conn: &Connection, child: &str, parent: &str) -> Res<()> {
    let sex_of = |id: &str| -> Res<String> { conn.query_row("select sex from persons where id = ?1", [id], |r| r.get(0)).map_err(err) };
    let others: Vec<String> = {
        let mut st = conn.prepare("select parent_id from parent_links where child_id = ?1 and parent_id <> ?2").map_err(err)?;
        let it = st.query_map([child, parent], |r| r.get(0)).map_err(err)?;
        it.collect::<rusqlite::Result<_>>().map_err(err)?
    };
    let sex = sex_of(parent)?;
    let mut same = None;
    for o in &others {
        if sex != "U" && sex_of(o)? == sex {
            same = Some(o);
        }
    }
    let Some(rival) = same.or(others.first().filter(|_| others.len() >= 2)) else { return Ok(()) };
    let name = |id: &str| -> Res<String> {
        conn.query_row("select trim(first_names || ' ' || coalesce(nullif(trim(birth_name), ''), last_name)) from persons where id = ?1", [id], |r| r.get(0))
            .map_err(err)
    };
    let what = match (same.is_some(), sex.as_str()) {
        (true, "M") => "un père",
        (true, _) => "une mère",
        _ => "deux parents",
    };
    Err(format!(
        "{} a déjà {what} dans l’arbre ({}). Retirez d’abord ce lien depuis sa fiche si cette piste est la bonne.",
        name(child)?,
        name(rival)?
    ))
}

fn add_union_if_missing(conn: &Connection, tree_id: &str, a: &str, b: &str) -> Res<()> {
    let exists: bool = conn
        .query_row(
            "select exists(select 1 from unions where (person1_id = ?1 and person2_id = ?2) or (person1_id = ?2 and person2_id = ?1))",
            params![a, b],
            |r| r.get(0),
        )
        .map_err(err)?;
    if !exists {
        db::insert_union(
            conn,
            &db::Union {
                id: new_id(),
                tree_id: tree_id.into(),
                person1_id: a.into(),
                person2_id: b.into(),
                kind: "mariage".into(),
                date: String::new(),
                place: String::new(),
                ended: false,
            },
        )?;
    }
    Ok(())
}

// ---------------------------------------------------------------------
// Import d'une sauvegarde : nouveaux identifiants, comme pour le reste de l'arbre
// ---------------------------------------------------------------------

pub fn import_into(
    conn: &Connection,
    tree_id: &str,
    ws: &Workspace,
    pid: &HashMap<String, String>,
    did: &HashMap<String, String>,
) -> Res<()> {
    let doc_exists = |id: &str| -> Res<bool> {
        conn.query_row("select exists(select 1 from documents where id = ?1)", [id], |r| r.get(0))
            .map_err(err)
    };
    let mut hid: HashMap<String, String> = HashMap::new();
    for h in &ws.hypotheses {
        hid.insert(h.id.clone(), leads::own_id(conn, "hypotheses", &h.id)?);
    }
    let mut cid: HashMap<String, String> = HashMap::new();
    for c in &ws.candidates {
        cid.insert(c.id.clone(), leads::own_id(conn, "hypothesis_candidates", &c.id)?);
    }
    let person = |p: &Option<String>| p.as_ref().and_then(|p| pid.get(p).cloned());

    for h in &ws.hypotheses {
        insert_hypothesis(
            conn,
            &Hypothesis {
                id: hid[&h.id].clone(),
                tree_id: tree_id.into(),
                person_id: person(&h.person_id),
                chosen_candidate_id: h.chosen_candidate_id.as_ref().and_then(|c| cid.get(c).cloned()),
                ..h.clone()
            },
        )?;
    }
    for c in &ws.candidates {
        let Some(h) = hid.get(&c.hypothesis_id) else { continue };
        insert_candidate(
            conn,
            &Candidate {
                id: cid[&c.id].clone(),
                tree_id: tree_id.into(),
                hypothesis_id: h.clone(),
                person_id: person(&c.person_id),
                ..c.clone()
            },
        )?;
    }
    for d in &ws.dismissals {
        // seulement une piste reprise ci-dessus
        let Some(c) = ws.candidates.iter().find(|c| c.id == d.candidate_id && hid.contains_key(&c.hypothesis_id)) else { continue };
        leads::insert(conn, &Dismissal { candidate_id: cid[&c.id].clone(), tree_id: tree_id.into(), ..d.clone() })?;
    }
    for f in &ws.finds {
        let document_id = match &f.document_id {
            None => None,
            Some(d) => match did.get(d) {
                Some(n) if doc_exists(n)? => Some(n.clone()),
                _ => continue, // fichier absent de l'archive
            },
        };
        insert_find(
            conn,
            &Find {
                id: new_id(),
                tree_id: tree_id.into(),
                document_id,
                hypothesis_id: f.hypothesis_id.as_ref().and_then(|h| hid.get(h).cloned()),
                ..f.clone()
            },
        )?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn setup() -> (Connection, String, Person) {
        let c = Connection::open_in_memory().unwrap();
        db::init(&c).unwrap();
        let t = db::create_tree(&c, "Famille").unwrap();
        let jean = db::create_person(
            &c,
            &t.id,
            Person {
                first_names: "Jean".into(),
                last_name: "Martin".into(),
                ..Default::default()
            },
        )
        .unwrap();
        (c, t.id, jean)
    }

    #[test]
    fn rattacher_une_note() {
        let (c, t, jean) = setup();
        let f = create_find(
            &c,
            &t,
            Find {
                title: "Recensement 1906".into(),
                content: "Jean habite rue Haute avec sa mère.".into(),
                source: "Archives du Cantal".into(),
                ..Default::default()
            },
        )
        .unwrap();
        assert_eq!(f.kind, "note");
        assert!(create_find(&c, &t, Find::default()).is_err());
        attach_find(&c, &f.id, &jean.id).unwrap();
        assert!(load(&c, &t).unwrap().finds.is_empty());
        let p = db::load_tree(&c, &t).unwrap().persons.remove(0);
        assert_eq!(
            p.notes,
            "Recensement 1906\nJean habite rue Haute avec sa mère.\nSource : Archives du Cantal"
        );
    }

    #[test]
    fn valider_une_hypothese() {
        let (c, t, jean) = setup();
        let mere = db::create_person(
            &c,
            &t,
            Person {
                first_names: "Anne".into(),
                sex: "F".into(),
                ..Default::default()
            },
        )
        .unwrap();
        db::add_parent_link(&c, &t, &mere.id, &jean.id).unwrap();
        let h = create_hypothesis(
            &c,
            &t,
            Hypothesis {
                title: "Qui est le père de Jean ?".into(),
                person_id: Some(jean.id.clone()),
                relation: "pere".into(),
                ..Default::default()
            },
        )
        .unwrap();
        let pierre = add_candidate(
            &c,
            &h.id,
            Candidate {
                first_names: "Pierre".into(),
                last_name: "Martin".into(),
                sex: "M".into(),
                death_date: "1915".into(),
                arguments: "Témoin au mariage.".into(),
                ..Default::default()
            },
        )
        .unwrap();
        add_candidate(
            &c,
            &h.id,
            Candidate {
                first_names: "Paul".into(),
                ..Default::default()
            },
        )
        .unwrap();
        // un document lié à l'hypothèse
        let dir = tempfile::tempdir().unwrap();
        let doc = crate::storage::add_document(
            &c,
            dir.path(),
            crate::storage::NewDocument {
                tree_id: t.clone(),
                file_name: "acte.pdf".into(),
                mime_type: "application/pdf".into(),
                title: "".into(),
                kind: "acte".into(),
                description: "".into(),
                doc_date: "".into(),
                person_ids: vec![],
            },
            b"%PDF",
        )
        .unwrap();
        create_find(
            &c,
            &t,
            Find {
                kind: "document".into(),
                document_id: Some(doc.id.clone()),
                hypothesis_id: Some(h.id.clone()),
                ..Default::default()
            },
        )
        .unwrap();

        let pid = validate(&c, &h.id, &pierre.id, None).unwrap();
        let data = db::load_tree(&c, &t).unwrap();
        let p = data.persons.iter().find(|p| p.id == pid).unwrap();
        assert_eq!(p.first_names, "Pierre");
        assert!(p.is_deceased);
        assert!(p.notes.contains("Témoin au mariage."));
        assert!(data.parent_links.iter().any(|l| l.parent_id == pid && l.child_id == jean.id));
        assert_eq!(data.unions.len(), 1); // union avec la mère déjà connue
        assert!(data
            .document_persons
            .iter()
            .any(|dp| dp.person_id == pid && dp.document_id == doc.id));
        let ws = load(&c, &t).unwrap();
        assert_eq!(ws.hypotheses[0].status, "validee");
        assert_eq!(ws.hypotheses[0].chosen_candidate_id.as_ref(), Some(&pierre.id));
        assert_eq!(
            ws.candidates.iter().find(|x| x.id == pierre.id).unwrap().person_id.as_ref(),
            Some(&pid)
        );

        // Jean ne peut pas devenir l'enfant de son propre fils
        let h2 = create_hypothesis(
            &c,
            &t,
            Hypothesis {
                title: "Boucle".into(),
                person_id: Some(pid.clone()),
                relation: "pere".into(),
                ..Default::default()
            },
        )
        .unwrap();
        let k = add_candidate(
            &c,
            &h2.id,
            Candidate {
                person_id: Some(jean.id.clone()),
                ..Default::default()
            },
        )
        .unwrap();
        assert!(validate(&c, &h2.id, &k.id, None).is_err());
        assert_eq!(db::load_tree(&c, &t).unwrap().parent_links.len(), 2);

        // supprimer une trouvaille document inutilisée efface aussi le document
        let f = load(&c, &t).unwrap().finds.remove(0);
        assert_eq!(delete_find(&c, &f.id).unwrap(), None); // relié à Pierre : on le garde
    }
}

#[cfg(test)]
mod sauvegarde {
    use super::*;

    #[test]
    fn l_espace_de_travail_suit_la_sauvegarde() {
        let dir = tempfile::tempdir().unwrap();
        let docs = dir.path().join("documents");
        let mut c = Connection::open_in_memory().unwrap();
        db::init(&c).unwrap();
        let t = db::create_tree(&c, "Famille").unwrap();
        let jean = db::create_person(
            &c,
            &t.id,
            Person {
                first_names: "Jean".into(),
                ..Default::default()
            },
        )
        .unwrap();
        let doc = crate::storage::add_document(
            &c,
            &docs,
            crate::storage::NewDocument {
                tree_id: t.id.clone(),
                file_name: "registre.jpg".into(),
                mime_type: "image/jpeg".into(),
                title: "Registre".into(),
                kind: "acte".into(),
                description: "".into(),
                doc_date: "".into(),
                person_ids: vec![],
            },
            b"image",
        )
        .unwrap();
        let h = create_hypothesis(
            &c,
            &t.id,
            Hypothesis {
                title: "Qui est la mère de Jean ?".into(),
                person_id: Some(jean.id.clone()),
                relation: "mere".into(),
                ..Default::default()
            },
        )
        .unwrap();
        add_candidate(
            &c,
            &h.id,
            Candidate {
                first_names: "Marie".into(),
                arguments: "Même village.".into(),
                ..Default::default()
            },
        )
        .unwrap();
        create_find(
            &c,
            &t.id,
            Find {
                kind: "document".into(),
                document_id: Some(doc.id.clone()),
                hypothesis_id: Some(h.id.clone()),
                ..Default::default()
            },
        )
        .unwrap();
        create_find(
            &c,
            &t.id,
            Find {
                kind: "lien".into(),
                title: "Geneanet".into(),
                url: "https://example.org/fiche".into(),
                ..Default::default()
            },
        )
        .unwrap();

        let zip = dir.path().join("s.zip");
        crate::archive::export_zip(&c, &docs, &t.id, &zip).unwrap();
        let t2 = crate::archive::import(&mut c, &docs, &zip).unwrap();
        let ws = load(&c, &t2.id).unwrap();
        let data = db::load_tree(&c, &t2.id).unwrap();
        assert_eq!(ws.finds.len(), 2);
        assert_eq!(ws.hypotheses.len(), 1);
        assert_eq!(ws.candidates.len(), 1);
        let h2 = &ws.hypotheses[0];
        assert_ne!(h2.id, h.id);
        assert_eq!(h2.person_id.as_ref(), Some(&data.persons[0].id));
        assert_eq!(ws.candidates[0].hypothesis_id, h2.id);
        let f = ws.finds.iter().find(|f| f.kind == "document").unwrap();
        assert_eq!(f.document_id.as_ref(), Some(&data.documents[0].id));
        assert_eq!(f.hypothesis_id.as_ref(), Some(&h2.id));
        // l'original n'a pas bougé
        assert_eq!(load(&c, &t.id).unwrap().finds.len(), 2);
    }
}
