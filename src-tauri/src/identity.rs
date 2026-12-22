//! Identifiants qui suivent une personne d'une sauvegarde à l'autre.
//!
//! À l'import, chaque fiche reçoit un nouvel identifiant : on ne pouvait donc reconnaître une
//! personne que par son nom, ses dates et ses proches. Cette table retient les identifiants que la
//! fiche portait dans les sauvegardes d'où elle vient. Ainsi, « Mettre à jour depuis une sauvegarde »
//! (update.rs) la reconnaît même si son nom ou sa date ont été corrigés entre-temps.
//!
//! Une fiche peut avoir plusieurs identifiants : deux fiches fusionnées (merge.rs) gardent les leurs,
//! et la personne en double ne revient pas à la mise à jour suivante.
//!
//! Une table à part plutôt qu'une colonne de `persons` : voir highlights.rs.

use crate::db::{err, Res};
use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};

const SCHEMA: &str = r#"
create table if not exists person_uids (
  tree_id   text not null references trees (id) on delete cascade,
  uid       text not null,
  person_id text not null references persons (id) on delete cascade,
  primary key (tree_id, uid)
);
create index if not exists person_uids_person_idx on person_uids (person_id);
"#;

pub fn init(conn: &Connection) -> Res<()> {
    conn.execute_batch(SCHEMA).map_err(err)
}

/// Ce qui était écrit sur la fiche avant une correction (« Aldo » devenu « Elio » d'après un acte).
#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq)]
#[serde(default)]
pub struct Former {
    pub first_names: String,
    pub last_name: String,
    pub birth_name: String,
    pub birth_date: String,
    pub birth_place: String,
    pub death_date: String,
    pub death_place: String,
    pub occupation: String,
}

/// Une personne dans une sauvegarde : ses autres identifiants et ses anciennes fiches.
#[derive(Serialize, Deserialize, Clone, Debug, Default)]
#[serde(default)]
pub struct Identity {
    pub person_id: String,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub uids: Vec<String>,
    /// écrit par les outils qui préparent une sauvegarde, jamais par l'application
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub former: Vec<Former>,
}

/// Seul un UUID désigne la même personne partout. Un identifiant écrit à la main (« p1 ») peut
/// désigner quelqu'un d'autre dans une autre sauvegarde.
pub fn is_stable(id: &str) -> bool {
    uuid::Uuid::parse_str(id).is_ok()
}

/// Identifiants connus des personnes d'un arbre.
pub fn load(conn: &Connection, tree_id: &str) -> Res<Vec<Identity>> {
    let mut st = conn.prepare("select person_id, uid from person_uids where tree_id = ?1 order by person_id, uid").map_err(err)?;
    let rows = st.query_map([tree_id], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?))).map_err(err)?;
    let mut out: Vec<Identity> = vec![];
    for r in rows {
        let (person_id, uid) = r.map_err(err)?;
        match out.last_mut().filter(|i| i.person_id == person_id) {
            Some(i) => i.uids.push(uid),
            None => out.push(Identity { person_id, uids: vec![uid], former: vec![] }),
        }
    }
    Ok(out)
}

/// Tous les identifiants de chaque personne, le sien compris.
pub fn by_person<'a>(persons: impl Iterator<Item = &'a str>, known: &'a [Identity]) -> HashMap<&'a str, HashSet<&'a str>> {
    let mut m: HashMap<&str, HashSet<&str>> = persons.map(|p| (p, [p].into_iter().filter(|p| is_stable(p)).collect())).collect();
    for i in known {
        if let Some(set) = m.get_mut(i.person_id.as_str()) {
            set.extend(i.uids.iter().map(String::as_str).filter(|u| is_stable(u)));
        }
    }
    m
}

/// Note qu'une fiche de l'arbre porte aussi l'identifiant `uid`. Sans effet s'il est déjà connu.
pub fn add(conn: &Connection, tree_id: &str, uid: &str, person_id: &str) -> Res<bool> {
    if uid == person_id || !is_stable(uid) {
        return Ok(false);
    }
    conn.prepare_cached("insert or ignore into person_uids (tree_id, uid, person_id) values (?1, ?2, ?3)")
        .and_then(|mut st| st.execute(params![tree_id, uid, person_id]))
        .map(|n| n > 0)
        .map_err(err)
}

/// Retient les identifiants de la sauvegarde pour les personnes correspondantes de l'arbre.
/// `pid` : identifiant dans la sauvegarde → identifiant dans l'arbre.
pub fn import_into(conn: &Connection, tree_id: &str, known: &[Identity], pid: &HashMap<String, String>) -> Res<usize> {
    let mut added = 0;
    let mut pairs: Vec<(&String, &String)> = pid.iter().collect();
    pairs.sort();
    for (from, to) in pairs {
        added += usize::from(add(conn, tree_id, from, to)?);
    }
    for i in known {
        let Some(to) = pid.get(&i.person_id) else { continue };
        for uid in &i.uids {
            added += usize::from(add(conn, tree_id, uid, to)?);
        }
    }
    Ok(added)
}
