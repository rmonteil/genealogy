//! Pistes : les candidats d'une hypothèse (workspace.rs) que l'arbre peut montrer à part.
//!
//! Une piste n'entre dans l'arbre que si on la confirme (`workspace::validate`). Celle qui ne
//! tient pas est écartée avec sa raison, gardée pour ne pas refaire la même recherche.
//!
//! Une table à part plutôt qu'une colonne de `hypothesis_candidates` : voir highlights.rs.

use crate::db::{self, err, new_id, now, Res};
use crate::identity::is_stable;
use crate::update::{fold, merge_text, Difference, Merge};
use crate::workspace::{self, Candidate, Hypothesis, Workspace};
use crate::doc_merge;
use rusqlite::{params, Connection, OptionalExtension, Row};
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use std::collections::{HashMap, HashSet};

const SCHEMA: &str = r#"
create table if not exists dismissed_leads (
  candidate_id text primary key references hypothesis_candidates (id) on delete cascade,
  tree_id      text not null references trees (id) on delete cascade,
  reason       text not null default '',
  created_at   text not null
);
create index if not exists dismissed_leads_tree_idx on dismissed_leads (tree_id);
"#;

pub fn init(conn: &Connection) -> Res<()> {
    conn.execute_batch(SCHEMA).map_err(err)
}

/// Une piste écartée, et pourquoi.
#[derive(Serialize, Deserialize, Clone, Debug, Default)]
#[serde(default)]
pub struct Dismissal {
    pub candidate_id: String,
    pub tree_id: String,
    pub reason: String,
    pub created_at: String,
}

pub fn from_row(r: &Row) -> rusqlite::Result<Dismissal> {
    Ok(Dismissal {
        candidate_id: r.get("candidate_id")?,
        tree_id: r.get("tree_id")?,
        reason: r.get("reason")?,
        created_at: r.get("created_at")?,
    })
}

pub fn insert(conn: &Connection, d: &Dismissal) -> Res<()> {
    conn.execute(
        "insert or ignore into dismissed_leads (candidate_id, tree_id, reason, created_at) values (?1, ?2, ?3, ?4)",
        params![d.candidate_id, d.tree_id, d.reason.trim(), if d.created_at.is_empty() { now() } else { d.created_at.clone() }],
    )
    .map_err(err)?;
    Ok(())
}

/// Nom de la piste, pour l'historique.
pub fn name(conn: &Connection, candidate_id: &str) -> Res<String> {
    let name: Option<String> = conn
        .query_row(
            "select trim(coalesce(p.first_names, c.first_names) || ' ' || coalesce(nullif(trim(p.birth_name), ''), p.last_name, c.last_name))
             from hypothesis_candidates c left join persons p on p.id = c.person_id where c.id = ?1",
            [candidate_id],
            |r| r.get(0),
        )
        .optional()
        .map_err(err)?;
    name.ok_or_else(|| "Cette piste n’existe plus.".into())
}

/// Écarte une piste. « Untel est-il un enfant de X ? » a alors sa réponse : s'il ne reste
/// aucune piste, la question est close. « Qui est le père de X ? » reste posée.
pub fn dismiss(conn: &Connection, candidate_id: &str, reason: &str) -> Res<()> {
    if reason.trim().is_empty() {
        return Err("Écrivez pourquoi cette piste ne tient pas.".into());
    }
    let (tree_id, hypothesis_id): (String, String) = conn
        .query_row("select tree_id, hypothesis_id from hypothesis_candidates where id = ?1", [candidate_id], |r| Ok((r.get(0)?, r.get(1)?)))
        .optional()
        .map_err(err)?
        .ok_or("Cette piste n’existe plus.")?;
    conn.execute("delete from dismissed_leads where candidate_id = ?1", [candidate_id]).map_err(err)?;
    insert(conn, &Dismissal { candidate_id: candidate_id.into(), tree_id, reason: reason.into(), created_at: now() })?;
    conn.execute(
        "update hypotheses set status = 'abandonnee', updated_at = ?2
         where id = ?1 and relation = 'enfant' and status = 'ouverte'
           and not exists (select 1 from hypothesis_candidates c where c.hypothesis_id = ?1
                           and c.id not in (select candidate_id from dismissed_leads))",
        params![hypothesis_id, now()],
    )
    .map_err(err)?;
    Ok(())
}

/// Reprend une piste écartée ; la question est rouverte si elle avait été close.
pub fn restore(conn: &Connection, candidate_id: &str) -> Res<()> {
    conn.execute("delete from dismissed_leads where candidate_id = ?1", [candidate_id]).map_err(err)?;
    conn.execute(
        "update hypotheses set status = 'ouverte', updated_at = ?2
         where status = 'abandonnee' and id = (select hypothesis_id from hypothesis_candidates where id = ?1)",
        params![candidate_id, now()],
    )
    .map_err(err)?;
    Ok(())
}

/// Identifiant à donner à une ligne venue d'une sauvegarde : le sien s'il est libre, pour la
/// reconnaître à la prochaine mise à jour même si son texte a changé.
pub(crate) fn own_id(conn: &Connection, table: &str, id: &str) -> Res<String> {
    let taken: bool = conn.query_row(&format!("select exists(select 1 from {table} where id = ?1)"), [id], |r| r.get(0)).map_err(err)?;
    Ok(if taken || !is_stable(id) { new_id() } else { id.into() })
}

fn same_question(here: &Hypothesis, h: &Hypothesis, subject: Option<&String>) -> bool {
    here.person_id.as_ref() == subject
        && here.relation == h.relation
        // une personne n'a qu'un père et qu'une mère : la question est la même, quel que soit son titre
        && ((subject.is_some() && ["pere", "mere"].contains(&h.relation.as_str())) || fold(&here.title) == fold(&h.title))
}

/// Valeur à écrire pour un champ court : une différence est gardée et signalée, sauf avec `replace`.
fn short(v: &mut Map<String, Value>, f: &str, here: &str, backup: &str, replace: bool) -> bool {
    match merge_text(here, backup) {
        Merge::Same => false,
        Merge::Take(x) => {
            v.insert(f.into(), x.into());
            false
        }
        Merge::Differ => {
            if replace {
                v.insert(f.into(), backup.trim().into());
            }
            true
        }
    }
}

/// Texte long : rien ne se perd, les lignes qui manquent sont ajoutées.
fn long(v: &mut Map<String, Value>, f: &str, here: &str, backup: &str, replace: bool) {
    match merge_text(here, backup) {
        Merge::Same => {}
        Merge::Take(x) => {
            v.insert(f.into(), x.into());
        }
        Merge::Differ if replace => {
            v.insert(f.into(), backup.trim().into());
        }
        Merge::Differ => {
            if let Some(x) = doc_merge::join_texts(here, backup) {
                v.insert(f.into(), x.into());
            }
        }
    }
}

/// « Mettre à jour cet arbre » : ajoute les hypothèses et les pistes de la sauvegarde qui manquent,
/// complète les autres. Ce qui a été confirmé, abandonné ou écarté ici n'est pas remis en question.
/// Les trouvailles ne sont pas reprises : une fois rangées sur une fiche, elles reviendraient.
/// Renvoie le nombre de pistes nouvelles, encore à vérifier.
pub fn update_into(conn: &Connection, tree_id: &str, ws: &Workspace, pid: &HashMap<String, String>, replace: bool, diffs: &mut Vec<Difference>) -> Res<usize> {
    let local = workspace::load(conn, tree_id)?;
    let gone: HashMap<&str, &Dismissal> = ws.dismissals.iter().map(|d| (d.candidate_id.as_str(), d)).collect();
    let gone_here: HashSet<&str> = local.dismissals.iter().map(|d| d.candidate_id.as_str()).collect();
    let mut taken: HashSet<&str> = HashSet::new();
    let mut added = 0;
    for h in &ws.hypotheses {
        let subject = match &h.person_id {
            None => None,
            Some(p) => match pid.get(p) {
                Some(q) => Some(q),
                None => continue,
            },
        };
        let free = || local.hypotheses.iter().filter(|l| !taken.contains(l.id.as_str()));
        let here = free().find(|l| l.id == h.id).or_else(|| free().find(|l| same_question(l, h, subject)));
        let hid = match here {
            Some(l) => {
                taken.insert(&l.id);
                if l.status != "ouverte" {
                    continue;
                }
                let mut v = Map::new();
                long(&mut v, "notes", &l.notes, &h.notes, replace);
                if h.status != "ouverte" {
                    v.insert("status".into(), h.status.clone().into());
                }
                if !v.is_empty() {
                    workspace::update_hypothesis(conn, &l.id, &v)?;
                }
                l.id.clone()
            }
            None => {
                let id = own_id(conn, "hypotheses", &h.id)?;
                workspace::insert_hypothesis(
                    conn,
                    &Hypothesis { id: id.clone(), tree_id: tree_id.into(), person_id: subject.cloned(), chosen_candidate_id: None, ..h.clone() },
                )?;
                id
            }
        };

        for c in ws.candidates.iter().filter(|c| c.hypothesis_id == h.id) {
            let person_id = c.person_id.as_ref().and_then(|p| pid.get(p)).cloned();
            if person_id.is_some() && person_id.as_ref() == subject {
                continue;
            }
            let label = format!("{} {}", c.first_names, c.last_name);
            let mine = || local.candidates.iter().filter(|l| l.hypothesis_id == hid);
            let known = mine().find(|l| l.id == c.id).or_else(|| {
                mine().find(|l| match (&l.person_id, &person_id) {
                    (Some(a), Some(b)) => a == b,
                    _ => !label.trim().is_empty() && fold(&format!("{} {}", l.first_names, l.last_name)) == fold(&label),
                })
            });
            let cid = match known {
                Some(l) => {
                    let mut v = Map::new();
                    for (f, title, a, b) in [
                        ("first_names", "Prénoms", &l.first_names, &c.first_names),
                        ("last_name", "Nom", &l.last_name, &c.last_name),
                        ("birth_date", "Date de naissance", &l.birth_date, &c.birth_date),
                        ("birth_place", "Lieu de naissance", &l.birth_place, &c.birth_place),
                        ("death_date", "Date de décès", &l.death_date, &c.death_date),
                        ("death_place", "Lieu de décès", &l.death_place, &c.death_place),
                    ] {
                        if short(&mut v, f, a, b, replace) {
                            diffs.push(Difference { person: format!("{} (piste)", label.trim()), field: title.into(), here: a.trim().into(), backup: b.trim().into() });
                        }
                    }
                    long(&mut v, "arguments", &l.arguments, &c.arguments, replace);
                    if !v.is_empty() {
                        workspace::update_candidate(conn, &l.id, &v)?;
                    }
                    if l.person_id.is_none() && person_id.is_some() {
                        conn.execute("update hypothesis_candidates set person_id = ?2 where id = ?1", params![l.id, person_id]).map_err(err)?;
                    }
                    l.id.clone()
                }
                None => {
                    let id = own_id(conn, "hypothesis_candidates", &c.id)?;
                    workspace::insert_candidate(
                        conn,
                        &Candidate { id: id.clone(), tree_id: tree_id.into(), hypothesis_id: hid.clone(), person_id, ..c.clone() },
                    )?;
                    if h.status == "ouverte" && !gone.contains_key(c.id.as_str()) {
                        added += 1;
                    }
                    id
                }
            };
            if h.chosen_candidate_id.as_ref() == Some(&c.id) {
                conn.execute("update hypotheses set chosen_candidate_id = ?2 where id = ?1", params![hid, cid]).map_err(err)?;
            }
            if let Some(d) = gone.get(c.id.as_str()).filter(|_| !gone_here.contains(cid.as_str())) {
                insert(conn, &Dismissal { candidate_id: cid, tree_id: tree_id.into(), ..(*d).clone() })?;
            }
        }
    }
    Ok(added)
}

/// Relie aussi l'enfant confirmé à son autre parent, choisi dans l'arbre.
pub(crate) fn link_other_parent(conn: &Connection, tree_id: &str, other: &str, child: &str) -> Res<()> {
    let here: bool = conn
        .query_row("select exists(select 1 from persons where id = ?1 and tree_id = ?2)", [other, tree_id], |r| r.get(0))
        .map_err(err)?;
    if !here || other == child {
        return Err("L’autre parent choisi n’est pas dans cet arbre.".into());
    }
    if workspace::is_descendant(conn, child, other)? {
        return Err("L’autre parent choisi est un descendant de cette personne.".into());
    }
    workspace::check_room(conn, child, other)?;
    db::add_parent_link(conn, tree_id, other, child)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::Person;
    use crate::{archive, history, update};

    fn person(c: &Connection, t: &str, first: &str, sex: &str) -> String {
        let p = Person { first_names: first.into(), last_name: "Rossi".into(), sex: sex.into(), ..Default::default() };
        db::create_person(c, t, p).unwrap().id
    }

    /// Une question sur `subject` et sa piste. Renvoie leurs identifiants.
    fn lead(c: &Connection, t: &str, subject: &str, relation: &str, first: &str) -> (String, String) {
        let h = Hypothesis {
            title: format!("{first} ?"),
            person_id: Some(subject.into()),
            relation: relation.into(),
            notes: "Lire l’acte de 1850.".into(),
            ..Default::default()
        };
        let h = workspace::create_hypothesis(c, t, h).unwrap();
        let k = Candidate { first_names: first.into(), last_name: "Rossi".into(), arguments: "Même village.".into(), ..Default::default() };
        let k = workspace::add_candidate(c, &h.id, k).unwrap();
        (h.id, k.id)
    }

    fn setup() -> (Connection, tempfile::TempDir, String, String, String) {
        let c = Connection::open_in_memory().unwrap();
        db::init(&c).unwrap();
        let t = db::create_tree(&c, "Famille").unwrap().id;
        let jean = person(&c, &t, "Jean", "M");
        let anne = person(&c, &t, "Anne", "F");
        (c, tempfile::tempdir().unwrap(), t, jean, anne)
    }

    #[test]
    fn ecarter_reprendre_annuler() {
        let (mut c, _dir, t, jean, _) = setup();
        let (_, k) = lead(&c, &t, &jean, "enfant", "Luc");
        assert!(dismiss(&c, &k, "  ").is_err());
        let change = history::record(&mut c, "Piste écartée", "local", |c| dismiss(c, &k, "Mort en 1840.")).unwrap().1.unwrap();
        let ws = workspace::load(&c, &t).unwrap();
        assert_eq!(ws.dismissals[0].reason, "Mort en 1840.");
        assert_eq!(ws.hypotheses[0].status, "abandonnee", "plus aucune piste : la question a sa réponse");
        assert_eq!(name(&c, &k).unwrap(), "Luc Rossi");

        history::undo(&mut c, &t, &[change.id], "Annuler").unwrap();
        let ws = workspace::load(&c, &t).unwrap();
        assert!(ws.dismissals.is_empty());
        assert_eq!(ws.hypotheses[0].status, "ouverte");

        dismiss(&c, &k, "Mort en 1840.").unwrap();
        restore(&c, &k).unwrap();
        let ws = workspace::load(&c, &t).unwrap();
        assert!(ws.dismissals.is_empty() && ws.hypotheses[0].status == "ouverte");

        // « qui est le père ? » reste une question, même sans piste
        let (_, k) = lead(&c, &t, &jean, "pere", "Marc");
        dismiss(&c, &k, "Trop jeune.").unwrap();
        assert!(workspace::load(&c, &t).unwrap().hypotheses.iter().all(|h| h.status == "ouverte"));
    }

    #[test]
    fn confirmer_un_enfant_avec_ses_deux_parents() {
        let (mut c, _dir, t, jean, anne) = setup();
        let (h, k) = lead(&c, &t, &jean, "enfant", "Luc");
        // aperçu : l'arbre ne bouge pas
        let (_, rows) = history::preview(&mut c, |c| workspace::validate(c, &h, &k, Some(&anne))).unwrap();
        assert_eq!(rows.iter().filter(|r| r.tbl == "parent_links").count(), 2);
        assert_eq!(db::load_tree(&c, &t).unwrap().persons.len(), 2);

        let luc = workspace::validate(&c, &h, &k, Some(&anne)).unwrap();
        let links = db::load_tree(&c, &t).unwrap().parent_links;
        assert!(links.iter().all(|l| l.child_id == luc) && links.len() == 2);
        assert!(workspace::validate(&c, &h, &k, Some("inconnu")).is_err());

        // un seul père : le lien déjà là n'est pas remplacé en silence
        let (h, k) = lead(&c, &t, &luc, "pere", "Marc");
        let e = history::preview(&mut c, |c| workspace::validate(c, &h, &k, None)).unwrap_err();
        assert!(e.starts_with("Luc Rossi a déjà un père dans l’arbre (Jean Rossi)."), "{e}");
    }

    /// Sans décès connu, une personne née il y a moins de 100 ans reste vivante : le site familial la protège.
    #[test]
    fn confirmer_ne_fait_pas_passer_un_ancien_pour_vivant() {
        let (c, _dir, t, jean, _anne) = setup();
        for (born, dead) in [("4 septembre 1791", true), ("2001", false)] {
            let (h, k) = lead(&c, &t, &jean, "enfant", "Luc");
            c.execute("update hypothesis_candidates set birth_date = ?2 where id = ?1", [&k, &born.to_string()]).unwrap();
            let luc = workspace::validate(&c, &h, &k, None).unwrap();
            let tree = db::load_tree(&c, &t).unwrap();
            assert_eq!(tree.persons.iter().find(|p| p.id == luc).unwrap().is_deceased, dead, "{born}");
        }
        for (subject, dead) in [("1748", true), ("1990", false)] {
            c.execute("update persons set birth_date = ?2 where id = ?1", [&jean, &subject.to_string()]).unwrap();
            let (h, k) = lead(&c, &t, &jean, "conjoint", "Marie");
            let marie = workspace::validate(&c, &h, &k, None).unwrap();
            let tree = db::load_tree(&c, &t).unwrap();
            assert_eq!(tree.persons.iter().find(|p| p.id == marie).unwrap().is_deceased, dead, "conjoint de {subject}");
        }
    }

    /// Sauvegarde préparée ailleurs, puis « Mettre à jour cet arbre », plusieurs fois.
    #[test]
    fn les_pistes_arrivent_par_la_mise_a_jour() {
        let (mut c, dir, t, jean, _) = setup();
        let docs = dir.path().join("documents");
        let (first, second) = (dir.path().join("a.zip"), dir.path().join("b.zip"));
        // l'arbre de départ, sans piste, tel qu'il est chez la personne
        archive::export_zip(&c, &docs, &t, &first).unwrap();
        let home = archive::import(&mut c, &docs, &first).unwrap().id;

        let (_, k) = lead(&c, &t, &jean, "enfant", "Luc");
        let (_, k2) = lead(&c, &t, &jean, "enfant", "Paul");
        let (_, k3) = lead(&c, &t, &jean, "pere", "Marc");
        dismiss(&c, &k2, "Autre village.").unwrap();
        archive::export_zip(&c, &docs, &t, &second).unwrap();

        let apply = |c: &mut Connection, path: &std::path::Path| {
            history::record(c, "Mise à jour", "sauvegarde", |c| update::update_tree(c, &docs, &home, path, false, true)).unwrap()
        };
        let (sum, change) = apply(&mut c, &second);
        assert_eq!((sum.matched, sum.leads), (2, 2), "la piste écartée n’est pas à vérifier");
        assert!(change.is_some());
        let ws = workspace::load(&c, &home).unwrap();
        assert_eq!((ws.hypotheses.len(), ws.candidates.len(), ws.dismissals.len()), (3, 3, 1));
        let here = db::load_tree(&c, &home).unwrap();
        assert!(ws.hypotheses.iter().all(|h| here.persons.iter().any(|p| Some(&p.id) == h.person_id.as_ref())));

        // une deuxième fois : plus rien à faire
        let (sum, change) = apply(&mut c, &second);
        assert!(sum.leads == 0 && change.is_none());

        // écartée ici, corrigée là-bas : elle ne revient pas ; l'autre est complétée
        let of = |c: &Connection, name: &str| workspace::load(c, &home).unwrap().candidates.into_iter().find(|x| x.first_names == name).unwrap();
        let luc = of(&c, "Luc");
        dismiss(&c, &luc.id, "Mort en 1840.").unwrap();
        for id in [&k, &k3] {
            c.execute("update hypothesis_candidates set birth_date = '1801', arguments = 'Parrain en 1830.' where id = ?1", [id]).unwrap();
        }
        archive::export_zip(&c, &docs, &t, &second).unwrap();
        let (sum, _) = apply(&mut c, &second);
        assert_eq!(sum.leads, 0);
        assert_eq!(of(&c, "Luc").birth_date, "", "question close : on n’y touche plus");
        let marc = of(&c, "Marc");
        assert_eq!(marc.birth_date, "1801");
        assert!(marc.arguments.contains("Même village.") && marc.arguments.contains("Parrain en 1830."));
        let ws = workspace::load(&c, &home).unwrap();
        assert_eq!((ws.hypotheses.len(), ws.candidates.len(), ws.dismissals.len()), (3, 3, 2));
    }

    #[test]
    fn la_sauvegarde_garde_les_pistes_ecartees() {
        let (mut c, dir, t, jean, _) = setup();
        let docs = dir.path().join("documents");
        let (_, k) = lead(&c, &t, &jean, "pere", "Marc");
        dismiss(&c, &k, "Trop jeune.").unwrap();
        let zip = dir.path().join("a.zip");
        archive::export_zip(&c, &docs, &t, &zip).unwrap();
        let t2 = archive::import(&mut c, &docs, &zip).unwrap().id;
        let ws = workspace::load(&c, &t2).unwrap();
        assert_eq!(ws.dismissals[0].reason, "Trop jeune.");
        assert_eq!(ws.dismissals[0].candidate_id, ws.candidates[0].id);
        assert_ne!(ws.candidates[0].id, k);
    }
}
