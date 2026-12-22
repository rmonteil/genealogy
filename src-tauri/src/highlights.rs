//! Personnes remarquables : ce que l'utilisateur a choisi à la main.
//!
//! L'interface repère d'elle-même des personnes à mettre en avant (guerres, charges, métiers…,
//! voir src/lib/highlights.ts) sans rien enregistrer. Cette table ne garde que les décisions :
//! montrer quelqu'un pour une raison, avec une phrase, ou ne pas le montrer (`hidden`).
//!
//! Une table à part plutôt qu'une colonne de `persons` : ajouter une colonne à `persons`
//! empêcherait d'annuler les modifications de fiches déjà dans l'historique, dont les lignes
//! ne correspondraient plus à l'état actuel.

use crate::db::{err, Res};
use rusqlite::{params, Connection, Row};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;

const SCHEMA: &str = r#"
create table if not exists highlights (
  tree_id   text not null references trees (id) on delete cascade,
  person_id text not null references persons (id) on delete cascade,
  reason    text not null check (length(trim(reason)) > 0),
  hidden    integer not null default 0,
  text      text not null default '',
  primary key (person_id, reason)
);
create index if not exists highlights_tree_idx on highlights (tree_id);
"#;

pub fn init(conn: &Connection) -> Res<()> {
    conn.execute_batch(SCHEMA).map_err(err)
}

#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq)]
#[serde(default)]
pub struct Highlight {
    pub tree_id: String,
    pub person_id: String,
    /// `combat`, `charge`, `metier`, `connu`, `longevite`, `destin`. Pas de liste fermée ici :
    /// une raison ajoutée par une version plus récente est gardée telle quelle.
    pub reason: String,
    /// vrai : ne pas montrer cette personne pour cette raison, même si l'application la repère
    pub hidden: bool,
    /// la phrase affichée ; vide : celle que l'application trouve dans la fiche
    pub text: String,
}

pub fn from_row(r: &Row) -> rusqlite::Result<Highlight> {
    Ok(Highlight {
        tree_id: r.get("tree_id")?,
        person_id: r.get("person_id")?,
        reason: r.get("reason")?,
        hidden: r.get("hidden")?,
        text: r.get("text")?,
    })
}

/// Enregistre une décision (remplace la précédente pour la même personne et la même raison).
pub fn set(conn: &Connection, h: &Highlight) -> Res<()> {
    let reason = h.reason.trim();
    if reason.is_empty() {
        return Err("Choisissez une raison.".into());
    }
    // un seul paragraphe : la phrase s'affiche sur une carte
    let text = h.text.split_whitespace().collect::<Vec<_>>().join(" ");
    conn.execute(
        "insert into highlights (tree_id, person_id, reason, hidden, text) values (?1, ?2, ?3, ?4, ?5)
         on conflict (person_id, reason) do update set hidden = excluded.hidden, text = excluded.text",
        params![h.tree_id, h.person_id, reason, h.hidden, text],
    )
    .map_err(err)?;
    Ok(())
}

/// Oublie une décision : l'application décide de nouveau seule.
pub fn remove(conn: &Connection, person_id: &str, reason: &str) -> Res<()> {
    conn.execute("delete from highlights where person_id = ?1 and reason = ?2", [person_id, reason]).map_err(err)?;
    Ok(())
}

/// Ajoute les choix d'une sauvegarde aux personnes correspondantes. Un choix déjà fait dans
/// l'arbre est gardé. Renvoie le nombre d'ajouts.
pub fn import_into(conn: &Connection, tree_id: &str, list: &[Highlight], pid: &HashMap<String, String>) -> Res<usize> {
    let mut added = 0;
    for h in list {
        let Some(person) = pid.get(&h.person_id) else { continue };
        let known: bool = conn
            .query_row("select exists(select 1 from highlights where person_id = ?1 and reason = ?2)", [person.as_str(), h.reason.trim()], |r| r.get(0))
            .map_err(err)?;
        if known || h.reason.trim().is_empty() {
            continue;
        }
        set(conn, &Highlight { tree_id: tree_id.into(), person_id: person.clone(), ..h.clone() })?;
        added += 1;
    }
    Ok(added)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::{self, Person};
    use crate::history::{self, Op};
    use crate::merge::merge_persons;

    fn tree() -> (Connection, String, String) {
        let c = Connection::open_in_memory().unwrap();
        db::init(&c).unwrap();
        let t = db::create_tree(&c, "Test").unwrap().id;
        let p = db::create_person(&c, &t, Person { first_names: "Jean".into(), last_name: "Rossi".into(), ..Default::default() }).unwrap().id;
        (c, t, p)
    }

    fn pick(person: &str, reason: &str, hidden: bool, text: &str) -> Op {
        Op::SetHighlight { person_id: person.into(), reason: reason.into(), hidden, text: text.into() }
    }

    fn list(c: &Connection, t: &str) -> Vec<Highlight> {
        db::load_tree(c, t).unwrap().highlights
    }

    #[test]
    fn choix_annulable() {
        let (mut c, t, p) = tree();
        let rows = history::preview_ops(&mut c, &t, &[pick(&p, "charge", false, "Maire")]).unwrap();
        assert_eq!((rows.len(), rows[0].tbl.as_str()), (1, "highlights"));
        assert!(list(&c, &t).is_empty());

        history::apply_ops(&mut c, &t, "Ajout", "local", &[pick(&p, "charge", false, " Maire \n du village ")]).unwrap();
        assert_eq!(list(&c, &t)[0].text, "Maire du village");
        let done = history::apply_ops(&mut c, &t, "Retrait", "local", &[pick(&p, "charge", true, "")]).unwrap();
        assert!(list(&c, &t)[0].hidden);
        history::undo(&mut c, &t, &[done.change.unwrap().id], "Annuler").unwrap();
        assert_eq!((list(&c, &t).len(), list(&c, &t)[0].hidden), (1, false));

        let op = Op::RemoveHighlight { person_id: p.clone(), reason: "charge".into() };
        history::apply_ops(&mut c, &t, "Oubli", "local", &[op]).unwrap();
        assert!(list(&c, &t).is_empty());
        assert!(history::apply_ops(&mut c, &t, "Vide", "local", &[pick(&p, " ", false, "")]).is_err());
    }

    #[test]
    fn supprimer_la_personne_puis_annuler() {
        let (mut c, t, p) = tree();
        history::apply_ops(&mut c, &t, "Ajout", "local", &[pick(&p, "destin", false, "Parti à pied")]).unwrap();
        let gone = history::apply_ops(&mut c, &t, "Suppression", "local", &[Op::DeletePerson { id: p.clone() }]).unwrap();
        assert!(list(&c, &t).is_empty());
        history::undo(&mut c, &t, &[gone.change.unwrap().id], "Annuler").unwrap();
        assert_eq!(list(&c, &t)[0].text, "Parti à pied");
    }

    #[test]
    fn la_fusion_garde_les_choix() {
        let (mut c, t, keep) = tree();
        let drop = db::create_person(&c, &t, Person { first_names: "Jean".into(), ..Default::default() }).unwrap().id;
        let ops = [pick(&keep, "charge", false, "Maire"), pick(&drop, "charge", false, "Adjoint"), pick(&drop, "combat", false, "Soldat")];
        history::apply_ops(&mut c, &t, "Ajout", "local", &ops).unwrap();
        merge_persons(&c, &keep, &drop, &Default::default()).unwrap();
        let mut texts: Vec<String> = list(&c, &t).into_iter().map(|h| h.text).collect();
        texts.sort();
        assert_eq!(texts, ["Maire", "Soldat"]);
    }

    #[test]
    fn rien_sur_les_vivants_dans_le_site() {
        let (mut c, t, p) = tree();
        let dead = db::create_person(&c, &t, Person { first_names: "Anne".into(), is_deceased: true, ..Default::default() }).unwrap().id;
        db::update_person(&c, &p, serde_json::json!({ "birth_date": "1990" }).as_object().unwrap()).unwrap();
        history::apply_ops(&mut c, &t, "Ajout", "local", &[pick(&p, "destin", false, "Secret"), pick(&dead, "charge", false, "Maire")]).unwrap();
        let data = db::load_tree(&c, &t).unwrap();
        let opts = crate::site::SiteOptions { living: crate::site::Living::Nom, include_documents: false };
        let site = crate::site::protect(&data, &Default::default(), &[], opts, 2026);
        assert_eq!(site.tree.highlights.iter().map(|h| h.text.as_str()).collect::<Vec<_>>(), ["Maire"]);
    }

    #[test]
    fn sauvegarde_gedcom_et_mise_a_jour() {
        let (mut c, t, p) = tree();
        let paul = db::create_person(&c, &t, Person { first_names: "Paul".into(), last_name: "Rossi".into(), ..Default::default() }).unwrap().id;
        history::apply_ops(&mut c, &t, "Ajout", "local", &[pick(&p, "charge", false, "Maire du village"), pick(&paul, "metier", true, "")]).unwrap();
        let dir = tempfile::tempdir().unwrap();
        let docs = dir.path().join("documents");
        let (zip, ged) = (dir.path().join("a.zip"), dir.path().join("a.ged"));
        crate::archive::export_zip(&c, &docs, &t, &zip).unwrap();
        crate::archive::export_gedcom(&c, &t, &ged).unwrap();

        let back = crate::archive::import(&mut c, &docs, &zip).unwrap();
        let got = list(&c, &back.id);
        assert_eq!(got.len(), 2);
        assert!(got.iter().any(|h| h.text == "Maire du village" && !h.hidden));
        assert!(got.iter().any(|h| h.reason == "metier" && h.hidden));

        // GEDCOM : seulement ce qui est montré
        assert!(std::fs::read_to_string(&ged).unwrap().contains("1 FACT Maire du village\r\n2 TYPE Remarquable: charge"));
        let back = crate::archive::import(&mut c, &docs, &ged).unwrap();
        let got = list(&c, &back.id);
        assert_eq!((got.len(), got[0].reason.as_str(), got[0].text.as_str()), (1, "charge", "Maire du village"));

        // mise à jour : le choix fait ici l'emporte, celui qui manque est ajouté
        history::apply_ops(&mut c, &t, "Autre avis", "local", &[pick(&p, "charge", true, ""), Op::RemoveHighlight { person_id: paul, reason: "metier".into() }]).unwrap();
        let s = crate::update::update_tree(&c, &docs, &t, &zip, false, false).unwrap();
        assert_eq!(s.highlights, 1);
        let got = list(&c, &t);
        assert_eq!(got.len(), 2);
        assert!(got.iter().all(|h| h.hidden));
    }
}
