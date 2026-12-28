//! Synchronisation entre ordinateurs, sans serveur : par un dossier partagé que
//! l'utilisateur choisit (Dropbox, Google Drive, OneDrive, clé USB, dossier réseau…).
//!
//! Chaque ordinateur n'écrit que dans son propre sous-dossier, pour éviter les conflits
//! de fichiers du service de partage. Contenu du dossier partagé :
//!
//! ```text
//! synchro.json                     identité de l'arbre partagé
//! base.json                        état de l'arbre au moment du partage
//! appareils/<id>/appareil.json     nom de l'ordinateur
//! appareils/<id>/<date>-<uid>.json une modification (lignes avant/après de l'historique)
//! lieux/<id>.json                  lieux placés à la main sur la carte par cet ordinateur
//! documents/<arbre>/<fichier>      photos et documents
//! ```
//!
//! Envoyer : chaque entrée de l'historique faite sur cet ordinateur devient un fichier.
//! Recevoir : les fichiers des autres ordinateurs sont rejoués avec `history::apply_rows`,
//! d'abord en aperçu, puis, une fois validés, en une entrée d'historique annulable
//! (« Reçu de … »). Quand une même ligne a été modifiée des deux côtés, la modification
//! la plus récente l'emporte, sur tous les ordinateurs. Voir docs/PARTAGE.md.
//!
//! Notes personnelles : elles suivent par Google Drive (le compte de l'utilisateur), jamais par
//! un dossier partagé, qui peut servir avec quelqu'un d'autre. Modifiées des deux côtés, elles
//! sont réunies ligne à ligne : aucun texte n'est perdu. À chaque réception, elles sont recalculées
//! depuis l'état de départ en rejouant toutes les modifications, dans le même ordre partout
//! ([`replay_notes`]) : les ordinateurs qui ont reçu les mêmes fichiers ont les mêmes notes.

use crate::db::{self, err, new_id, now, Res, Tree};
use crate::history::{self, RowChange};
use crate::personal_notes;
use crate::storage;
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};

const FORMAT: &str = "arbre-de-famille-synchro";
const VERSION: u32 = 1;

const SCHEMA: &str = r#"
create table if not exists sync_links (
  tree_id     text primary key references trees (id) on delete cascade,
  folder      text not null,
  device_id   text not null,
  device_name text not null,
  -- dernière entrée de l'historique local déjà envoyée
  sent_upto   integer not null default 0,
  linked_at   text not null
);
create table if not exists sync_seen (
  tree_id text not null references trees (id) on delete cascade,
  uid     text not null,
  primary key (tree_id, uid)
);
-- date de la dernière modification connue de chaque ligne (envoyée ou reçue),
-- pour départager deux ordinateurs qui ont modifié la même ligne
create table if not exists sync_row_times (
  tree_id    text not null references trees (id) on delete cascade,
  tbl        text not null,
  key        text not null,
  changed_at text not null,
  primary key (tree_id, tbl, key)
);
"#;

pub fn init(conn: &Connection) -> Res<()> {
    conn.execute_batch(SCHEMA).map_err(err)?;
    // ajouté pour Google Drive : « gdrive:<id du dossier> » ; le dossier `folder` est alors
    // une copie locale du dossier Drive, tenue à jour par src-tauri/src/gdrive.rs
    let has_remote: bool = conn
        .query_row("select exists(select 1 from pragma_table_info('sync_links') where name = 'remote')", [], |r| r.get(0))
        .map_err(err)?;
    if !has_remote {
        conn.execute_batch("alter table sync_links add column remote text").map_err(err)?;
    }
    // Google Drive : les notes personnelles écrites avant qu'elles soient synchronisées sont parties
    let has_notes_sent: bool = conn
        .query_row("select exists(select 1 from pragma_table_info('sync_links') where name = 'notes_sent')", [], |r| r.get(0))
        .map_err(err)?;
    if !has_notes_sent {
        conn.execute_batch("alter table sync_links add column notes_sent integer not null default 0").map_err(err)?;
    }
    Ok(())
}

// ---------------------------------------------------------------------
// Fichiers du dossier partagé
// ---------------------------------------------------------------------

#[derive(Serialize, Deserialize, Debug, Clone)]
struct Manifest {
    format: String,
    version: u32,
    tree_id: String,
    name: String,
    created_at: String,
}

#[derive(Serialize, Deserialize, Debug, Clone)]
struct Base {
    created_at: String,
    rows: Vec<RowChange>,
}

#[derive(Serialize, Deserialize, Debug, Clone)]
struct DeviceFile {
    id: String,
    name: String,
    updated_at: String,
}

#[derive(Serialize, Deserialize, Debug, Clone)]
struct Entry {
    uid: String,
    label: String,
    created_at: String,
    device_id: String,
    device_name: String,
    /// place parmi toutes les modifications (voir [`Entry::rank`]) ; absente avant la 0.17.0
    #[serde(default, skip_serializing_if = "Option::is_none")]
    order: Option<(String, u32)>,
    rows: Vec<RowChange>,
}

impl Entry {
    /// Ordre commun à tous les ordinateurs. Une modification vient après toutes celles que son
    /// ordinateur connaissait en l'envoyant, même à la même milliseconde ou si une horloge est décalée.
    fn rank(&self) -> (&str, u32, &str) {
        let (at, n) = self.order.as_ref().map_or((self.created_at.as_str(), 0), |(at, n)| (at.as_str(), *n));
        (at, n, &self.uid)
    }
}

/// Place d'une modification faite à `created_at`, après `last`.
fn next_order(last: &Option<(String, u32)>, created_at: &str) -> Option<(String, u32)> {
    match last {
        Some((at, n)) if created_at <= at.as_str() => Some((at.clone(), n + 1)),
        _ => Some((created_at.to_string(), 0)),
    }
}

fn read_json<T: for<'de> Deserialize<'de>>(path: &Path) -> Res<T> {
    let s = std::fs::read_to_string(path).map_err(|e| format!("Lecture de {} impossible : {e}", path.display()))?;
    serde_json::from_str(&s).map_err(|e| format!("Fichier illisible {} : {e}", path.display()))
}

/// Écrit d'abord un fichier temporaire puis le renomme : le service de partage ne voit
/// jamais un fichier à moitié écrit.
fn write_json<T: Serialize>(path: &Path, value: &T) -> Res<()> {
    if let Some(dir) = path.parent() {
        std::fs::create_dir_all(dir).map_err(err)?;
    }
    let tmp = path.with_extension("json.partiel");
    std::fs::write(&tmp, serde_json::to_vec_pretty(value).map_err(err)?).map_err(err)?;
    std::fs::rename(&tmp, path).map_err(err)
}

fn read_manifest(folder: &Path) -> Res<Manifest> {
    let path = folder.join("synchro.json");
    if !path.exists() {
        return Err("Ce dossier ne contient pas d’arbre partagé (fichier synchro.json absent). Choisissez le dossier créé par « Partager dans un dossier ».".into());
    }
    let m: Manifest = read_json(&path)?;
    if m.format != FORMAT {
        return Err("Ce dossier ne contient pas d’arbre partagé.".into());
    }
    if m.version > VERSION {
        return Err("Cet arbre a été partagé par une version plus récente de l’application : mettez-la à jour.".into());
    }
    Ok(m)
}

/// Nom de dossier sans caractère gênant pour Windows, macOS ou Linux.
fn folder_name(name: &str) -> String {
    let s: String = name
        .chars()
        .map(|c| if c.is_control() || "<>:\"/\\|?*".contains(c) { ' ' } else { c })
        .collect();
    let s = s.split_whitespace().collect::<Vec<_>>().join(" ");
    let s = s.trim_matches('.').trim().to_string();
    if s.is_empty() {
        "Arbre de famille".into()
    } else {
        s
    }
}

/// Nom de l'ordinateur, pour « Reçu de l'ordinateur de … ».
pub fn default_device_name() -> String {
    let from_env = ["COMPUTERNAME", "HOSTNAME"].iter().find_map(|k| std::env::var(k).ok());
    let from_file = || std::fs::read_to_string("/etc/hostname").ok();
    from_env
        .or_else(from_file)
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "Cet ordinateur".into())
}

// ---------------------------------------------------------------------
// Lien entre un arbre local et un dossier partagé
// ---------------------------------------------------------------------

#[derive(Serialize, Debug, Clone)]
pub struct Link {
    pub tree_id: String,
    pub folder: String,
    pub device_id: String,
    pub device_name: String,
    pub sent_upto: i64,
    pub linked_at: String,
    /// « gdrive:<id du dossier> » pour Google Drive, sinon rien (dossier partagé ordinaire)
    pub remote: Option<String>,
    /// Google Drive : les notes personnelles déjà écrites sont parties (voir `notes_to_catch_up`)
    #[serde(skip)]
    pub notes_sent: bool,
}

impl Link {
    /// Identifiant du dossier Google Drive de l'arbre, si l'arbre est synchronisé par Google Drive.
    pub fn drive_folder(&self) -> Option<&str> {
        self.remote.as_deref()?.strip_prefix("gdrive:")
    }
}

pub fn link(conn: &Connection, tree_id: &str) -> Res<Option<Link>> {
    conn.query_row("select * from sync_links where tree_id = ?1", [tree_id], |r| {
        Ok(Link {
            tree_id: r.get("tree_id")?,
            folder: r.get("folder")?,
            device_id: r.get("device_id")?,
            device_name: r.get("device_name")?,
            sent_upto: r.get("sent_upto")?,
            linked_at: r.get("linked_at")?,
            remote: r.get("remote")?,
            notes_sent: r.get("notes_sent")?,
        })
    })
    .optional()
    .map_err(err)
}

fn require_link(conn: &Connection, tree_id: &str) -> Res<Link> {
    link(conn, tree_id)?.ok_or_else(|| "Cet arbre n’est pas synchronisé.".into())
}

fn last_history_id(conn: &Connection, tree_id: &str) -> Res<i64> {
    conn.query_row("select coalesce(max(id), 0) from history_changes where tree_id = ?1", [tree_id], |r| r.get(0))
        .map_err(err)
}

fn insert_link(conn: &Connection, tree_id: &str, folder: &Path, device_name: &str) -> Res<Link> {
    let name = device_name.trim();
    let name = if name.is_empty() { default_device_name() } else { name.to_string() };
    conn.execute(
        "insert or replace into sync_links (tree_id, folder, device_id, device_name, sent_upto, linked_at) values (?1, ?2, ?3, ?4, ?5, ?6)",
        params![tree_id, folder.to_string_lossy(), new_id(), name, last_history_id(conn, tree_id)?, now()],
    )
    .map_err(err)?;
    let l = require_link(conn, tree_id)?;
    write_device_file(&l)?;
    Ok(l)
}

fn device_dir(l: &Link) -> PathBuf {
    Path::new(&l.folder).join("appareils").join(&l.device_id)
}

fn write_device_file(l: &Link) -> Res<()> {
    write_json(
        &device_dir(l).join("appareil.json"),
        &DeviceFile {
            id: l.device_id.clone(),
            name: l.device_name.clone(),
            updated_at: now(),
        },
    )
}

pub fn rename_device(conn: &Connection, tree_id: &str, name: &str) -> Res<()> {
    let name = name.trim();
    if name.is_empty() {
        return Err("Donnez un nom à cet ordinateur.".into());
    }
    conn.execute("update sync_links set device_name = ?2 where tree_id = ?1", params![tree_id, name])
        .map_err(err)?;
    write_device_file(&require_link(conn, tree_id)?)
}

/// Arrête la synchronisation sur cet ordinateur (l'arbre et le dossier partagé restent).
pub fn unlink(conn: &Connection, tree_id: &str) -> Res<()> {
    conn.execute("delete from sync_links where tree_id = ?1", [tree_id]).map_err(err)?;
    conn.execute("delete from sync_seen where tree_id = ?1", [tree_id]).map_err(err)?;
    conn.execute("delete from sync_row_times where tree_id = ?1", [tree_id]).map_err(err)?;
    Ok(())
}

/// Copie les fichiers des documents de `rows` de `from` vers `to` (s'ils n'y sont pas déjà).
fn copy_documents(rows: &[RowChange], from: &Path, to: &Path) -> Res<()> {
    put_documents(rows, from, to, false)
}

/// Range dans l'application les documents reçus. Par Google Drive sur téléphone, ils sont déplacés : la
/// copie locale ne sert à personne d'autre et un gros arbre prendrait deux fois sa place.
fn take_documents(rows: &[RowChange], l: Option<&Link>, folder: &Path, docs_dir: &Path) -> Res<()> {
    let light = LIGHT && l.map_or(true, |l| l.drive_folder().is_some());
    put_documents(rows, &folder.join("documents"), docs_dir, light)
}

/// Téléphone : le dossier d'un arbre y est toujours la copie locale de Google Drive.
pub const LIGHT: bool = cfg!(target_os = "android");

fn put_documents(rows: &[RowChange], from: &Path, to: &Path, take: bool) -> Res<()> {
    for r in rows.iter().filter(|r| r.tbl == "documents") {
        let Some(sp) = r.after.as_ref().and_then(|a| a.get("storage_path")).and_then(Value::as_str) else {
            continue;
        };
        let (Some(src), Some(dest)) = (storage::resolve(from, sp), storage::resolve(to, sp)) else {
            continue;
        };
        if dest.exists() || !src.exists() {
            continue; // fichier pas encore arrivé par le service de partage : il sera copié plus tard
        }
        std::fs::create_dir_all(dest.parent().unwrap_or(to)).map_err(err)?;
        if take {
            std::fs::rename(&src, &dest).map_err(err)?;
            continue;
        }
        let tmp = dest.with_extension("partiel");
        std::fs::copy(&src, &tmp).map_err(err)?;
        std::fs::rename(&tmp, &dest).map_err(err)?;
    }
    Ok(())
}

/// Les notes personnelles ne vont pas dans un dossier partagé, qui peut servir avec d'autres personnes.
fn without_notes(mut rows: Vec<RowChange>) -> Vec<RowChange> {
    rows.retain(|r| r.tbl != personal_notes::TABLE);
    rows
}

/// Notes personnelles à envoyer une fois : celles écrites sur cet ordinateur avant que Google Drive
/// ne les synchronise. Vide pour un dossier partagé, ou si c'est déjà fait.
fn notes_to_catch_up(conn: &Connection, l: &Link) -> Res<Vec<RowChange>> {
    if l.drive_folder().is_none() || l.notes_sent {
        return Ok(Vec::new());
    }
    let mut rows = history::snapshot(conn, &l.tree_id)?;
    rows.retain(|r| r.tbl == personal_notes::TABLE);
    Ok(rows)
}

fn mark_notes_sent(conn: &Connection, tree_id: &str) -> Res<()> {
    conn.execute("update sync_links set notes_sent = 1 where tree_id = ?1", [tree_id]).map_err(err)?;
    Ok(())
}

/// Partage un arbre : crée `<parent>/<nom de l'arbre>/` avec l'état actuel de l'arbre.
pub fn share(conn: &Connection, docs_dir: &Path, tree_id: &str, parent: &Path, device_name: &str) -> Res<Link> {
    if link(conn, tree_id)?.is_some() {
        return Err("Cet arbre est déjà synchronisé.".into());
    }
    let data = db::load_tree(conn, tree_id)?;
    if !parent.is_dir() {
        return Err("Ce dossier est introuvable.".into());
    }
    let mut folder = parent.join(folder_name(&data.tree.name));
    let mut n = 2;
    while folder.exists() {
        folder = parent.join(format!("{} ({n})", folder_name(&data.tree.name)));
        n += 1;
    }
    share_into(conn, docs_dir, tree_id, &folder, device_name, None)
}

/// Partage un arbre dans `folder` exactement (créé s'il n'existe pas). `remote` : voir [`Link::remote`].
pub fn share_into(conn: &Connection, docs_dir: &Path, tree_id: &str, folder: &Path, device_name: &str, remote: Option<&str>) -> Res<Link> {
    if link(conn, tree_id)?.is_some() {
        return Err("Cet arbre est déjà synchronisé.".into());
    }
    let data = db::load_tree(conn, tree_id)?;
    let rows = history::snapshot(conn, tree_id)?;
    let rows = if remote.is_some() { rows } else { without_notes(rows) };
    let shared_docs = folder.join("documents");
    std::fs::create_dir_all(&shared_docs).map_err(err)?;
    copy_documents(&rows, docs_dir, &shared_docs)?;
    let at = now();
    write_json(&folder.join("base.json"), &Base { created_at: at.clone(), rows })?;
    write_json(
        &folder.join("synchro.json"),
        &Manifest {
            format: FORMAT.into(),
            version: VERSION,
            tree_id: tree_id.into(),
            name: data.tree.name,
            created_at: at,
        },
    )?;
    insert_link(conn, tree_id, folder, device_name)?;
    if remote.is_some() {
        set_remote(conn, tree_id, remote)?;
        mark_notes_sent(conn, tree_id)?; // elles sont dans base.json
    }
    require_link(conn, tree_id)
}

/// Note que le dossier de l'arbre est la copie locale d'un dossier distant (Google Drive).
pub fn set_remote(conn: &Connection, tree_id: &str, remote: Option<&str>) -> Res<()> {
    conn.execute("update sync_links set remote = ?2 where tree_id = ?1", params![tree_id, remote])
        .map_err(err)?;
    Ok(())
}

/// Nom du dossier d'un arbre partagé (sans caractère gênant).
pub fn shared_folder_name(name: &str) -> String {
    folder_name(name)
}

/// Rejoint un arbre partagé : le crée sur cet ordinateur à partir de son état de départ.
/// Les modifications faites depuis par les autres ordinateurs arrivent ensuite par
/// [`incoming`] et [`receive`], avec l'aperçu habituel.
pub fn join(conn: &mut Connection, docs_dir: &Path, folder: &Path, device_name: &str) -> Res<Tree> {
    let m = read_manifest(folder)?;
    let exists: bool = conn
        .query_row("select exists(select 1 from trees where id = ?1)", [&m.tree_id], |r| r.get(0))
        .map_err(err)?;
    if exists {
        if let Some(l) = link(conn, &m.tree_id)? {
            if Path::new(&l.folder) != folder {
                return Err("Cet arbre est déjà synchronisé avec un autre dossier.".into());
            }
        } else {
            // l'arbre d'origine, dont on avait arrêté la synchronisation
            insert_link(conn, &m.tree_id, folder, device_name)?;
        }
        return db::load_tree(conn, &m.tree_id).map(|d| d.tree);
    }
    let base: Base = read_json(&folder.join("base.json"))?;
    if base.rows.iter().any(|r| r.tbl == "trees" && r.key.get("id").and_then(Value::as_str) != Some(&m.tree_id)) {
        return Err("Dossier partagé incohérent (base.json).".into());
    }
    take_documents(&base.rows, None, folder, docs_dir)?;
    let tx = conn.transaction().map_err(err)?;
    history::apply_rows(&tx, &base.rows)?;
    remember_times(&tx, &m.tree_id, &base.rows, &base.created_at)?;
    insert_link(&tx, &m.tree_id, folder, device_name)?;
    mark_notes_sent(&tx, &m.tree_id)?; // arbre tout neuf ici : aucune note plus ancienne à envoyer
    tx.commit().map_err(err)?;
    db::load_tree(conn, &m.tree_id).map(|d| d.tree)
}

fn remember_times(conn: &Connection, tree_id: &str, rows: &[RowChange], at: &str) -> Res<()> {
    let mut st = conn
        .prepare(
            "insert into sync_row_times (tree_id, tbl, key, changed_at) values (?1, ?2, ?3, ?4)
             on conflict (tree_id, tbl, key) do update set changed_at = max(changed_at, excluded.changed_at)",
        )
        .map_err(err)?;
    for r in rows {
        st.execute(params![tree_id, r.tbl, r.key.to_string(), at]).map_err(err)?;
    }
    Ok(())
}

// ---------------------------------------------------------------------
// Envoyer
// ---------------------------------------------------------------------

/// Nombre de modifications locales pas encore envoyées.
fn pending_out(conn: &Connection, l: &Link) -> Res<i64> {
    let changes: i64 = conn.query_row(
        "select count(*) from history_changes where tree_id = ?1 and id > ?2 and source not like 'sync:%'",
        params![l.tree_id, l.sent_upto],
        |r| r.get(0),
    )
    .map_err(err)?;
    Ok(changes + i64::from(!notes_to_catch_up(conn, l)?.is_empty()))
}

/// Dépose dans le dossier partagé les modifications faites sur cet ordinateur. Renvoie leur nombre.
pub fn send(conn: &Connection, docs_dir: &Path, tree_id: &str) -> Res<usize> {
    let l = require_link(conn, tree_id)?;
    if !Path::new(&l.folder).is_dir() {
        return Err(format!("Le dossier partagé est introuvable : {}", l.folder));
    }
    let mut st = conn
        .prepare(
            "select id, uid, label, created_at from history_changes
             where tree_id = ?1 and id > ?2 and source not like 'sync:%' order by id",
        )
        .map_err(err)?;
    let changes: Vec<(i64, String, String, String)> = st
        .query_map(params![tree_id, l.sent_upto], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)))
        .map_err(err)?
        .collect::<rusqlite::Result<_>>()
        .map_err(err)?;
    let dir = device_dir(&l);
    let shared_docs = Path::new(&l.folder).join("documents");
    let mut last = l.sent_upto;
    let mut sent = 0;
    // au rattrapage, les notes partent toutes ensemble, dans leur état actuel, après la boucle
    let send_notes = l.drive_folder().is_some() && l.notes_sent;
    let mut order = None;
    if l.drive_folder().is_some() && (!changes.is_empty() || !l.notes_sent) {
        order = read_entries(&l, |_| true)?.iter().map(|e| (e.rank().0.to_string(), e.rank().1)).max();
    }
    for (id, uid, label, created_at) in &changes {
        let all = history::raw_rows(conn, *id)?;
        let private_only = !send_notes && !all.is_empty() && all.iter().all(|r| r.tbl == personal_notes::TABLE);
        last = *id;
        if private_only {
            conn.execute("update sync_links set sent_upto = ?2 where tree_id = ?1", params![tree_id, last])
                .map_err(err)?;
            continue;
        }
        let rows = if send_notes { all } else { without_notes(all) };
        sent += 1;
        copy_documents(&rows, docs_dir, &shared_docs)?;
        order = next_order(&order, created_at);
        let stamp: String = created_at.chars().filter(char::is_ascii_alphanumeric).collect();
        write_json(
            &dir.join(format!("{stamp}-{uid}.json")),
            &Entry {
                uid: uid.clone(),
                label: label.clone(),
                created_at: created_at.clone(),
                device_id: l.device_id.clone(),
                device_name: l.device_name.clone(),
                order: order.clone(),
                rows: rows.clone(),
            },
        )?;
        remember_times(conn, tree_id, &rows, created_at)?;
        conn.execute("insert or ignore into sync_seen (tree_id, uid) values (?1, ?2)", params![tree_id, uid])
            .map_err(err)?;
        conn.execute("update sync_links set sent_upto = ?2 where tree_id = ?1", params![tree_id, last])
            .map_err(err)?;
    }
    if l.drive_folder().is_some() && !l.notes_sent {
        let rows = notes_to_catch_up(conn, &l)?;
        if !rows.is_empty() {
            let (uid, created_at) = (new_id(), now());
            let stamp: String = created_at.chars().filter(char::is_ascii_alphanumeric).collect();
            write_json(
                &dir.join(format!("{stamp}-{uid}.json")),
                &Entry {
                    uid: uid.clone(),
                    label: "Notes personnelles déjà écrites".into(),
                    order: next_order(&order, &created_at),
                    created_at,
                    device_id: l.device_id.clone(),
                    device_name: l.device_name.clone(),
                    rows,
                },
            )?;
            conn.execute("insert or ignore into sync_seen (tree_id, uid) values (?1, ?2)", params![tree_id, uid])
                .map_err(err)?;
            sent += 1;
        }
        mark_notes_sent(conn, tree_id)?;
    }
    if last != l.sent_upto || sent > 0 || !dir.join("appareil.json").exists() {
        write_device_file(&l)?;
    }
    Ok(sent)
}

// ---------------------------------------------------------------------
// Recevoir
// ---------------------------------------------------------------------

fn seen_uids(conn: &Connection, tree_id: &str) -> Res<HashSet<String>> {
    let mut st = conn.prepare("select uid from sync_seen where tree_id = ?1").map_err(err)?;
    let rows = st.query_map([tree_id], |r| r.get(0)).map_err(err)?;
    rows.collect::<rusqlite::Result<_>>().map_err(err)
}

/// Les modifications déposées dans le dossier par les ordinateurs, celui-ci compris, dont
/// l'identifiant est retenu par `keep`.
fn read_entries(l: &Link, keep: impl Fn(&str) -> bool) -> Res<Vec<Entry>> {
    let mut out = Vec::new();
    let Ok(devices) = std::fs::read_dir(Path::new(&l.folder).join("appareils")) else { return Ok(out) };
    for dev in devices.flatten() {
        if !dev.path().is_dir() {
            continue;
        }
        let Ok(files) = std::fs::read_dir(dev.path()) else { continue };
        for f in files.flatten() {
            let name = f.file_name().to_string_lossy().to_string();
            if name == "appareil.json" || !name.ends_with(".json") {
                continue;
            }
            // l'uid est à la fin du nom : inutile de lire les fichiers dont on ne veut pas
            let stem = &name[..name.len() - ".json".len()];
            if stem.len() >= 36 && stem.is_char_boundary(stem.len() - 36) && !keep(&stem[stem.len() - 36..]) {
                continue;
            }
            let e: Entry = read_json(&f.path())?;
            if keep(&e.uid) {
                out.push(e);
            }
        }
    }
    Ok(out)
}

/// Les modifications des autres ordinateurs pas encore reçues, de la plus ancienne à la plus récente.
fn new_entries(conn: &Connection, l: &Link) -> Res<Vec<Entry>> {
    let seen = seen_uids(conn, &l.tree_id)?;
    let mut out = read_entries(l, |uid| !seen.contains(uid))?;
    out.retain(|e| e.device_id != l.device_id);
    out.sort_by(|a, b| (&a.created_at, a.rank()).cmp(&(&b.created_at, b.rank())));
    Ok(out)
}

/// Notes personnelles voulues ici une fois `entries` reçues : l'état de départ (base.json), puis
/// toutes les modifications connues, d'ici et d'ailleurs, dans l'ordre commun. Ce que cet ordinateur
/// a écrit doit déjà être envoyé.
fn replay_notes(conn: &Connection, l: &Link, entries: &[Entry]) -> Res<Vec<RowChange>> {
    let mut known = seen_uids(conn, &l.tree_id)?;
    known.extend(entries.iter().map(|e| e.uid.clone()));
    let mut all = read_entries(l, |uid| known.contains(uid))?;
    all.sort_by(|a, b| a.rank().cmp(&b.rank()));
    let base: Base = read_json(&Path::new(&l.folder).join("base.json"))?;
    let mut notes: Vec<RowChange> = Vec::new();
    let mut index: HashMap<String, usize> = HashMap::new();
    for r in base.rows.iter().chain(all.iter().flat_map(|e| &e.rows)).filter(|r| r.tbl == personal_notes::TABLE) {
        let i = *index.entry(r.key.to_string()).or_insert_with(|| {
            notes.push(RowChange { op: "update".into(), before: None, after: None, ..r.clone() });
            notes.len() - 1
        });
        notes[i].after = merge_note(r, notes[i].after.take());
    }
    for n in &mut notes {
        n.before = history::current_row(conn, &n.tbl, &n.key)?;
    }
    notes.retain(|n| n.before != n.after);
    Ok(notes)
}

#[derive(Serialize, Debug, Clone)]
pub struct EntryInfo {
    pub uid: String,
    pub label: String,
    pub created_at: String,
    pub device_name: String,
}

/// Lignes à rejouer, après arbitrage des lignes modifiées des deux côtés.
struct Plan {
    rows: Vec<RowChange>,
    /// lignes modifiées ici et là-bas : état d'ici (before) et état gardé (after)
    conflicts: Vec<RowChange>,
}

fn plan(conn: &Connection, l: &Link, entries: &[Entry]) -> Res<Plan> {
    let tree_id = l.tree_id.as_str();
    let times: HashMap<(String, String), String> = {
        let mut st = conn
            .prepare("select tbl, key, changed_at from sync_row_times where tree_id = ?1")
            .map_err(err)?;
        let rows = st
            .query_map([tree_id], |r| Ok(((r.get(0)?, r.get(1)?), r.get(2)?)))
            .map_err(err)?;
        rows.collect::<rusqlite::Result<_>>().map_err(err)?
    };
    let mut rows = Vec::new();
    let mut conflicts = Vec::new();
    // première fois qu'on voit une ligne : on compare l'état local à l'état attendu par l'envoyeur
    let mut checked: HashMap<(String, String), bool> = HashMap::new();
    for e in entries {
        for r in &e.rows {
            if r.tbl == personal_notes::TABLE {
                continue; // à part, ci-dessous
            }
            let k = (r.tbl.clone(), r.key.to_string());
            let keep_local = match checked.get(&k) {
                Some(v) => *v,
                None => {
                    let local = history::current_row(conn, &r.tbl, &r.key)?;
                    let diverged = local != r.before && local != r.after;
                    let local_newer = diverged && times.get(&k).is_some_and(|t| t.as_str() > e.created_at.as_str());
                    if diverged {
                        conflicts.push(RowChange {
                            tbl: r.tbl.clone(),
                            op: "update".into(),
                            key: r.key.clone(),
                            before: local.clone(),
                            after: if local_newer { local } else { last_state(entries, &k) },
                        });
                    }
                    checked.insert(k.clone(), local_newer);
                    local_newer
                }
            };
            if !keep_local {
                rows.push(r.clone());
            }
        }
    }
    let notes = if l.drive_folder().is_some() && !entries.is_empty() { replay_notes(conn, l, entries)? } else { Vec::new() };
    for n in notes {
        // personne supprimée ici entre-temps : ses notes n'ont plus de fiche où aller
        let person = n.key.get("person_id").and_then(Value::as_str).unwrap_or_default();
        let known = match rows.iter().rfind(|r| r.tbl == "persons" && r.key.get("id").and_then(Value::as_str) == Some(person)) {
            Some(r) => r.after.is_some(),
            None => conn
                .query_row("select exists(select 1 from persons where id = ?1)", [person], |r| r.get(0))
                .map_err(err)?,
        };
        if n.after.is_none() || known {
            rows.push(n);
        }
    }
    Ok(Plan { rows, conflicts })
}

/// Notes d'une personne après une modification reçue. Si elles ont aussi changé ici, on garde les
/// lignes des deux côtés (voir [`personal_notes::merge_lines`]).
fn merge_note(r: &RowChange, here: Option<Value>) -> Option<Value> {
    if here == r.before || here == r.after {
        return r.after.clone();
    }
    let text = |v: &Option<Value>| v.as_ref().and_then(|v| v["text"].as_str()).unwrap_or_default().to_string();
    let merged = personal_notes::merge_lines(&text(&r.before), &text(&here), &text(&r.after));
    if merged.is_empty() {
        return None;
    }
    let mut row = here.or_else(|| r.after.clone())?;
    row["text"] = merged.into();
    Some(row)
}

/// État final d'une ligne après toutes les entrées reçues.
fn last_state(entries: &[Entry], k: &(String, String)) -> Option<Value> {
    entries
        .iter()
        .flat_map(|e| e.rows.iter())
        .rfind(|r| r.tbl == k.0 && *r.key.to_string() == *k.1)
        .and_then(|r| r.after.clone())
}

#[derive(Serialize, Debug, Clone)]
pub struct Incoming {
    pub entries: Vec<EntryInfo>,
    /// aperçu des lignes qui changeraient ici
    pub rows: Vec<RowChange>,
    /// lignes modifiées des deux côtés (avant : ici ; après : ce qui sera gardé)
    pub conflicts: Vec<RowChange>,
}

/// Avant de recevoir par Google Drive : dépose ce qui a été fait ici, pour que [`replay_notes`] le voie.
fn send_before_receiving(conn: &Connection, docs_dir: &Path, tree_id: &str) -> Res<Link> {
    if require_link(conn, tree_id)?.drive_folder().is_some() {
        send(conn, docs_dir, tree_id)?;
    }
    require_link(conn, tree_id)
}

/// Aperçu des modifications reçues, sans rien changer à l'arbre.
pub fn incoming(conn: &mut Connection, docs_dir: &Path, tree_id: &str) -> Res<Incoming> {
    let l = send_before_receiving(conn, docs_dir, tree_id)?;
    let entries = new_entries(conn, &l)?;
    let p = plan(conn, &l, &entries)?;
    let (_, rows) = history::preview(conn, |c| history::apply_rows(c, &p.rows))?;
    Ok(Incoming {
        entries: entries
            .into_iter()
            .map(|e| EntryInfo {
                uid: e.uid,
                label: e.label,
                created_at: e.created_at,
                device_name: e.device_name,
            })
            .collect(),
        rows,
        conflicts: p.conflicts,
    })
}

/// Libellé de l'entrée d'historique : « Reçu de PC-salon (3 modifications) ».
fn receive_label(entries: &[Entry]) -> String {
    let mut names: Vec<&str> = Vec::new();
    for e in entries {
        if !names.contains(&e.device_name.as_str()) {
            names.push(&e.device_name);
        }
    }
    let n = entries.len();
    match (n, names.as_slice()) {
        (1, _) => format!("Reçu de {} : {}", names[0], entries[0].label),
        (_, [one]) => format!("Reçu de {one} ({n} modifications)"),
        _ => format!("Reçu de {} ({n} modifications)", names.join(", ")),
    }
}

/// Enregistre les modifications reçues (celles de l'aperçu : `uids`) en une entrée
/// d'historique annulable. Renvoie l'entrée créée, ou None si rien n'a changé ici.
pub fn receive(conn: &mut Connection, docs_dir: &Path, tree_id: &str, uids: &[String]) -> Res<Option<history::ChangeSummary>> {
    let l = send_before_receiving(conn, docs_dir, tree_id)?;
    let wanted: HashSet<&str> = uids.iter().map(String::as_str).collect();
    let entries: Vec<Entry> = new_entries(conn, &l)?.into_iter().filter(|e| wanted.contains(e.uid.as_str())).collect();
    if entries.is_empty() {
        return Ok(None);
    }
    let p = plan(conn, &l, &entries)?;
    take_documents(&p.rows, Some(&l), Path::new(&l.folder), docs_dir)?;
    let devices: Vec<&str> = entries.iter().map(|e| e.device_id.as_str()).collect::<HashSet<_>>().into_iter().collect();
    let source = format!("sync:{}", devices.join(","));
    let label = receive_label(&entries);
    // l'entrée créée est marquée « sync: » : send ne la renverra pas
    let (_, change) = history::record(conn, &label, &source, |c| {
        history::apply_rows(c, &p.rows)?;
        for e in &entries {
            remember_times(c, tree_id, &e.rows, &e.created_at)?;
            c.execute("insert or ignore into sync_seen (tree_id, uid) values (?1, ?2)", params![tree_id, e.uid])
                .map_err(err)?;
        }
        Ok(())
    })?;
    Ok(change)
}

#[derive(Serialize, Debug, Clone)]
pub struct Status {
    pub link: Option<Link>,
    /// le dossier partagé est accessible
    pub reachable: bool,
    pub pending_out: i64,
    pub pending_in: usize,
    pub devices: Vec<String>,
    /// pourquoi le dossier n'est pas accessible, quand on le sait (Google Drive)
    pub problem: Option<String>,
}

/// Lieux corrigés à la main sur la carte (hors de l'arbre, donc hors de l'historique) :
/// chaque ordinateur dépose les siens dans `lieux/<id de l'ordinateur>.json` et reprend ceux des
/// autres ; pour un même lieu, la correction la plus récente l'emporte. (Pas dans `appareils/<id>/`,
/// où toute autre version de l'application prendrait le fichier pour une modification.)
fn exchange_places(conn: &Connection, l: &Link) -> Res<()> {
    let mine = crate::places::manual(conn)?;
    let dir = Path::new(&l.folder).join("lieux");
    let path = dir.join(format!("{}.json", l.device_id));
    let unchanged = read_json::<Vec<crate::places::ManualPlace>>(&path).is_ok_and(|old| old == mine);
    if !unchanged && (path.exists() || !mine.is_empty()) {
        write_json(&path, &mine)?;
    }
    let Ok(files) = std::fs::read_dir(&dir) else { return Ok(()) };
    for f in files.flatten() {
        let name = f.file_name().to_string_lossy().to_string();
        if name == format!("{}.json", l.device_id) || !name.ends_with(".json") {
            continue;
        }
        if let Ok(theirs) = read_json::<Vec<crate::places::ManualPlace>>(&f.path()) {
            crate::places::merge_manual(conn, &theirs)?;
        }
    }
    Ok(())
}

/// Documents de l'arbre dont le fichier est arrivé après la modification qui les ajoute : on les range.
pub fn settle_documents(conn: &Connection, docs_dir: &Path, tree_id: &str) -> Res<()> {
    let Some(l) = link(conn, tree_id)? else { return Ok(()) };
    let mut st = conn.prepare("select storage_path from documents where tree_id = ?1").map_err(err)?;
    let paths: Vec<String> = st.query_map([tree_id], |r| r.get(0)).map_err(err)?.collect::<rusqlite::Result<_>>().map_err(err)?;
    let shared = Path::new(&l.folder).join("documents");
    let late: Vec<RowChange> = paths
        .into_iter()
        .filter(|p| storage::resolve(docs_dir, p).is_some_and(|d| !d.exists()) && storage::resolve(&shared, p).is_some_and(|d| d.exists()))
        .map(|p| RowChange {
            tbl: "documents".into(),
            op: "update".into(),
            key: Value::Null,
            before: None,
            after: Some(serde_json::json!({ "storage_path": p })),
        })
        .collect();
    take_documents(&late, Some(&l), Path::new(&l.folder), docs_dir)
}

/// Arbres synchronisés sur cet appareil.
pub fn linked_trees(conn: &Connection) -> Res<Vec<String>> {
    let mut st = conn.prepare("select tree_id from sync_links").map_err(err)?;
    let rows = st.query_map([], |r| r.get(0)).map_err(err)?;
    rows.collect::<rusqlite::Result<_>>().map_err(err)
}

pub fn status(conn: &Connection, tree_id: &str) -> Res<Status> {
    let Some(l) = link(conn, tree_id)? else {
        return Ok(Status {
            link: None,
            reachable: false,
            pending_out: 0,
            pending_in: 0,
            devices: Vec::new(),
            problem: None,
        });
    };
    let reachable = Path::new(&l.folder).join("synchro.json").exists();
    if reachable {
        exchange_places(conn, &l)?;
    }
    let pending_in = if reachable { new_entries(conn, &l)?.len() } else { 0 };
    let mut devices = Vec::new();
    if let Ok(dirs) = std::fs::read_dir(Path::new(&l.folder).join("appareils")) {
        for d in dirs.flatten() {
            if d.file_name().to_string_lossy() == l.device_id.as_str() {
                continue;
            }
            if let Ok(f) = read_json::<DeviceFile>(&d.path().join("appareil.json")) {
                devices.push(f.name);
            }
        }
    }
    devices.sort();
    Ok(Status {
        pending_out: pending_out(conn, &l)?,
        link: Some(l),
        reachable,
        pending_in,
        devices,
        problem: None,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::Person;
    use serde_json::json;

    fn open() -> Connection {
        let c = Connection::open_in_memory().unwrap();
        db::init(&c).unwrap();
        c
    }

    fn set(conn: &mut Connection, id: &str, field: &str, value: &str) {
        let values = json!({ field: value }).as_object().unwrap().clone();
        history::record(conn, "Fiche", "local", |c| db::update_person(c, id, &values)).unwrap();
        std::thread::sleep(std::time::Duration::from_millis(5)); // horodatages distincts
    }

    fn field(conn: &Connection, id: &str, field: &str) -> String {
        conn.query_row(&format!("select {field} from persons where id = ?1"), [id], |r| r.get(0)).unwrap()
    }

    #[test]
    fn two_computers() {
        let shared = tempfile::tempdir().unwrap();
        let (docs_a, docs_b) = (tempfile::tempdir().unwrap(), tempfile::tempdir().unwrap());
        let mut a = open();
        let mut b = open();

        // A crée l'arbre et le partage, avec un document
        let tree = db::create_tree(&a, "Famille Monteil").unwrap();
        let p = db::create_person(&a, &tree.id, Person { first_names: "Jean".into(), ..Default::default() }).unwrap();
        let sp = format!("{}/acte.jpg", tree.id);
        std::fs::create_dir_all(docs_a.path().join(&tree.id)).unwrap();
        std::fs::write(docs_a.path().join(&sp), b"jpg").unwrap();
        a.execute(
            "insert into documents (id, tree_id, title, storage_path, created_at) values ('d1', ?1, 'Acte', ?2, '')",
            params![tree.id, sp],
        )
        .unwrap();
        let la = share(&a, docs_a.path(), &tree.id, shared.path(), "Salon").unwrap();
        assert!(Path::new(&la.folder).join("synchro.json").exists());
        assert!(share(&a, docs_a.path(), &tree.id, shared.path(), "Salon").is_err());

        // B rejoint : même arbre, mêmes identifiants, document copié
        let tb = join(&mut b, docs_b.path(), Path::new(&la.folder), "Bureau").unwrap();
        assert_eq!(tb.id, tree.id);
        assert_eq!(field(&b, &p.id, "first_names"), "Jean");
        assert!(docs_b.path().join(&sp).exists());
        assert_eq!(incoming(&mut b, docs_b.path(), &tree.id).unwrap().entries.len(), 0);

        // A modifie, envoie ; B voit l'aperçu puis enregistre
        set(&mut a, &p.id, "first_names", "Jean-Pierre");
        assert_eq!(status(&a, &tree.id).unwrap().pending_out, 1);
        assert_eq!(send(&a, docs_a.path(), &tree.id).unwrap(), 1);
        assert_eq!(status(&a, &tree.id).unwrap().pending_out, 0);
        let inc = incoming(&mut b, docs_b.path(), &tree.id).unwrap();
        assert_eq!(inc.entries.len(), 1);
        assert_eq!(inc.rows.len(), 1);
        assert!(inc.conflicts.is_empty());
        assert_eq!(field(&b, &p.id, "first_names"), "Jean"); // l'aperçu ne change rien
        let uids: Vec<String> = inc.entries.iter().map(|e| e.uid.clone()).collect();
        let change = receive(&mut b, docs_b.path(), &tree.id, &uids).unwrap().unwrap();
        assert!(change.label.starts_with("Reçu de Salon"));
        assert!(change.source.starts_with("sync:"));
        assert_eq!(field(&b, &p.id, "first_names"), "Jean-Pierre");
        assert_eq!(status(&b, &tree.id).unwrap().pending_in, 0);
        assert_eq!(send(&b, docs_b.path(), &tree.id).unwrap(), 0); // une réception ne repart pas

        // la réception s'annule comme toute modification
        history::undo(&mut b, &tree.id, &[change.id], "Annuler").unwrap();
        assert_eq!(field(&b, &p.id, "first_names"), "Jean");
        // et l'annulation, faite sur B, repart vers A
        assert_eq!(send(&b, docs_b.path(), &tree.id).unwrap(), 1);
        let inc = incoming(&mut a, docs_a.path(), &tree.id).unwrap();
        receive(&mut a, docs_a.path(), &tree.id, &inc.entries.iter().map(|e| e.uid.clone()).collect::<Vec<_>>()).unwrap();
        assert_eq!(field(&a, &p.id, "first_names"), "Jean");

        // même champ modifié des deux côtés : le plus récent gagne partout
        set(&mut a, &p.id, "occupation", "Meunier");
        set(&mut b, &p.id, "occupation", "Boulanger");
        send(&a, docs_a.path(), &tree.id).unwrap();
        send(&b, docs_b.path(), &tree.id).unwrap();
        let inc_a = incoming(&mut a, docs_a.path(), &tree.id).unwrap();
        assert_eq!(inc_a.conflicts.len(), 1);
        receive(&mut a, docs_a.path(), &tree.id, &inc_a.entries.iter().map(|e| e.uid.clone()).collect::<Vec<_>>()).unwrap();
        let inc_b = incoming(&mut b, docs_b.path(), &tree.id).unwrap();
        assert_eq!(inc_b.conflicts.len(), 1);
        assert!(inc_b.rows.is_empty()); // la version de B, plus récente, est gardée
        receive(&mut b, docs_b.path(), &tree.id, &inc_b.entries.iter().map(|e| e.uid.clone()).collect::<Vec<_>>()).unwrap();
        assert_eq!(field(&a, &p.id, "occupation"), "Boulanger");
        assert_eq!(field(&b, &p.id, "occupation"), "Boulanger");
        assert_eq!(status(&b, &tree.id).unwrap().pending_in, 0);
        assert_eq!(status(&b, &tree.id).unwrap().devices, ["Salon"]);

        // un lieu placé à la main sur A arrive sur B ; la correction la plus récente l'emporte
        let spot = |lat| crate::places::Suggestion { lat, lon: 1.9, label: "ici".into() };
        crate::places::set_manual(&a, "Cardaillac", &spot(44.6)).unwrap();
        status(&a, &tree.id).unwrap();
        status(&b, &tree.id).unwrap();
        let lat = |c: &Connection| crate::places::manual(c).unwrap().first().map(|p| p.lat);
        assert_eq!(lat(&b), Some(44.6));
        std::thread::sleep(std::time::Duration::from_millis(1100)); // dates à la seconde
        crate::places::set_manual(&b, "Cardaillac", &spot(44.7)).unwrap();
        status(&b, &tree.id).unwrap();
        status(&a, &tree.id).unwrap();
        assert_eq!(lat(&a), Some(44.7));
        status(&b, &tree.id).unwrap();
        assert_eq!(lat(&b), Some(44.7));
    }

    #[test]
    fn join_requires_shared_folder() {
        let dir = tempfile::tempdir().unwrap();
        let mut c = open();
        assert!(join(&mut c, dir.path(), dir.path(), "x").unwrap_err().contains("synchro.json"));
    }
}
