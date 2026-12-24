//! Notes personnelles : ce que l'utilisateur écrit pour lui seul sur une personne.
//!
//! Elles ne sortent de l'application que par la sauvegarde complète (`arbre.json` du .zip) :
//! ni GEDCOM, ni site familial, ni impression, ni branche envoyée, ni synchronisation.
//!
//! Pour que ce soit vrai sans avoir à y penser, elles ne sont pas dans [`crate::db::TreeData`] :
//! tout ce qui produit un fichier, un rapport ou un texte à partir de l'arbre ne les voit pas.
//! Ne pas les y ajouter. Les tests ci-dessous vérifient chaque sortie.

use crate::db::{err, Res};
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;

/// Nom de la table, que la synchronisation laisse de côté (sync.rs).
pub const TABLE: &str = "personal_notes";

const SCHEMA: &str = r#"
create table if not exists personal_notes (
  tree_id   text not null references trees (id) on delete cascade,
  person_id text primary key not null references persons (id) on delete cascade,
  text      text not null check (length(trim(text)) > 0)
);
create index if not exists personal_notes_tree_idx on personal_notes (tree_id);
"#;

pub fn init(conn: &Connection) -> Res<()> {
    conn.execute_batch(SCHEMA).map_err(err)
}

#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq)]
#[serde(default)]
pub struct PersonalNote {
    pub person_id: String,
    pub text: String,
}

/// Notes personnelles sur quelqu'un ; vide s'il n'y en a pas.
pub fn get(conn: &Connection, person_id: &str) -> Res<String> {
    conn.query_row("select text from personal_notes where person_id = ?1", [person_id], |r| r.get(0))
        .optional()
        .map(Option::unwrap_or_default)
        .map_err(err)
}

/// Toutes celles d'un arbre : pour la sauvegarde complète, et rien d'autre.
pub fn load_all(conn: &Connection, tree_id: &str) -> Res<Vec<PersonalNote>> {
    let mut st = conn.prepare("select person_id, text from personal_notes where tree_id = ?1 order by person_id").map_err(err)?;
    let rows = st.query_map([tree_id], |r| Ok(PersonalNote { person_id: r.get(0)?, text: r.get(1)? })).map_err(err)?;
    rows.collect::<rusqlite::Result<_>>().map_err(err)
}

/// Remplace les notes ; un texte vide les efface.
pub fn set(conn: &Connection, tree_id: &str, person_id: &str, text: &str) -> Res<()> {
    let text = text.trim();
    if text.is_empty() {
        conn.execute("delete from personal_notes where person_id = ?1", [person_id]).map_err(err)?;
    } else {
        conn.execute(
            "insert into personal_notes (tree_id, person_id, text) values (?1, ?2, ?3)
             on conflict (person_id) do update set text = excluded.text",
            params![tree_id, person_id, text],
        )
        .map_err(err)?;
    }
    Ok(())
}

/// Complète les notes avec les lignes de `more` qui n'y sont pas encore ; rien n'est effacé.
/// Renvoie vrai si quelque chose a changé.
pub fn complete(conn: &Connection, tree_id: &str, person_id: &str, more: &str) -> Res<bool> {
    let here = get(conn, person_id)?;
    let known: Vec<&str> = here.lines().map(str::trim).collect();
    // les lignes vides ne comptent pas comme une nouveauté, mais celles entre deux ajouts restent
    let missing: Vec<&str> = more.trim().lines().filter(|l| l.trim().is_empty() || !known.contains(&l.trim())).collect();
    let missing = missing.join("\n");
    if missing.trim().is_empty() {
        return Ok(false);
    }
    set(conn, tree_id, person_id, &format!("{here}\n{}", missing.trim()))?;
    Ok(true)
}

/// Fait entrer les notes d'une sauvegarde. `pid` : identifiant dans la sauvegarde → dans l'arbre.
/// Renvoie le nombre de personnes dont les notes ont changé.
pub fn import_into(conn: &Connection, tree_id: &str, list: &[PersonalNote], pid: &HashMap<String, String>) -> Res<usize> {
    let mut changed = 0;
    for n in list {
        let Some(person) = pid.get(&n.person_id) else { continue };
        changed += usize::from(complete(conn, tree_id, person, &n.text)?);
    }
    Ok(changed)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::archive;
    use crate::branch::{self, BranchOptions, Format, Scope};
    use crate::db::{self, Person};
    use crate::history::{self, Op};
    use crate::site::{self, Living, SiteOptions};
    use crate::{sync, update};
    use std::io::Read;
    use std::path::Path;

    const SECRET: &str = "Secret-de-famille-42";

    fn open() -> Connection {
        let c = Connection::open_in_memory().unwrap();
        db::init(&c).unwrap();
        c
    }

    fn write(c: &mut Connection, tree: &str, person: &str, text: &str) -> i64 {
        let op = Op::SetPersonalNote { person_id: person.into(), text: text.into() };
        history::apply_ops(c, tree, "Notes personnelles", "local", &[op]).unwrap().change.unwrap().id
    }

    /// Une personne décédée, avec une histoire (qui, elle, sort) et une note personnelle.
    fn tree() -> (Connection, String, String) {
        let mut c = open();
        let t = db::create_tree(&c, "Test").unwrap().id;
        let jean = Person { first_names: "Jean".into(), last_name: "Rossi".into(), birth_date: "1850".into(), is_deceased: true, notes: "Histoire publique".into(), ..Default::default() };
        let p = db::create_person(&c, &t, jean).unwrap().id;
        write(&mut c, &t, &p, SECRET);
        (c, t, p)
    }

    /// Contenu de chaque fichier d'une archive.
    fn unzip(path: &Path) -> Vec<(String, String)> {
        let mut zip = zip::ZipArchive::new(std::fs::File::open(path).unwrap()).unwrap();
        (0..zip.len())
            .map(|i| {
                let mut f = zip.by_index(i).unwrap();
                let mut bytes = Vec::new();
                f.read_to_end(&mut bytes).unwrap();
                (f.name().unwrap().to_string(), String::from_utf8_lossy(&bytes).into_owned())
            })
            .collect()
    }

    /// Fichiers d'un dossier, sous-dossiers compris.
    fn files(dir: &Path) -> Vec<String> {
        let mut out = vec![];
        for e in std::fs::read_dir(dir).unwrap().flatten() {
            if e.path().is_dir() {
                out.extend(files(&e.path()));
            } else {
                out.push(String::from_utf8_lossy(&std::fs::read(e.path()).unwrap()).into_owned());
            }
        }
        out
    }

    #[test]
    fn ecrire_modifier_effacer_annuler() {
        let (mut c, t, p) = tree();
        let op = Op::SetPersonalNote { person_id: p.clone(), text: "Autre".into() };
        let rows = history::preview_ops(&mut c, &t, &[op]).unwrap();
        assert_eq!((rows.len(), rows[0].tbl.as_str(), rows[0].op.as_str()), (1, TABLE, "update"));
        assert_eq!(get(&c, &p).unwrap(), SECRET, "l'aperçu ne change rien");

        let gone = write(&mut c, &t, &p, "  \n ");
        assert_eq!(get(&c, &p).unwrap(), "");
        history::undo(&mut c, &t, &[gone], "Annuler").unwrap();
        assert_eq!(get(&c, &p).unwrap(), SECRET);

        let gone = history::apply_ops(&mut c, &t, "Suppression", "local", &[Op::DeletePerson { id: p.clone() }]).unwrap();
        assert!(load_all(&c, &t).unwrap().is_empty());
        history::undo(&mut c, &t, &[gone.change.unwrap().id], "Annuler").unwrap();
        assert_eq!(get(&c, &p).unwrap(), SECRET);
    }

    /// L'arbre chargé sert aux impressions, rapports, récits, recherches et textes pour l'IA.
    #[test]
    fn absentes_de_l_arbre_charge() {
        let (c, t, _) = tree();
        let json = serde_json::to_string(&db::load_tree(&c, &t).unwrap()).unwrap();
        assert!(json.contains("Histoire publique") && !json.contains(SECRET));
    }

    #[test]
    fn absentes_du_gedcom() {
        let (c, t, _) = tree();
        let dir = tempfile::tempdir().unwrap();
        let ged = dir.path().join("a.ged");
        archive::export_gedcom(&c, &t, &ged).unwrap();
        let text = std::fs::read_to_string(&ged).unwrap();
        assert!(text.contains("Histoire publique") && !text.contains(SECRET));
    }

    #[test]
    fn absentes_du_site_familial() {
        let (c, t, _) = tree();
        let dir = tempfile::tempdir().unwrap();
        let zip = dir.path().join("site.zip");
        let viewer = format!("<!-- {} -->", site::VIEWER_MARK);
        let opts = SiteOptions { living: Living::Tout, include_documents: true };
        site::export_site(&c, dir.path(), &t, &zip, opts, &viewer).unwrap();
        let all = unzip(&zip);
        assert!(all.iter().any(|(_, s)| s.contains("Histoire publique")));
        assert!(all.iter().all(|(_, s)| !s.contains(SECRET)));
    }

    #[test]
    fn absentes_d_une_branche_envoyee() {
        let (c, t, p) = tree();
        let dir = tempfile::tempdir().unwrap();
        let viewer = format!("<!-- {} -->", site::VIEWER_MARK);
        for format in [Format::Zip, Format::Gedcom, Format::Site] {
            let dest = dir.path().join("branche");
            let opts = BranchOptions { person_id: p.clone(), scope: Scope::Famille, format, living: Living::Tout, include_documents: true, remove_notes: false, remove_testimony: false };
            branch::export(&c, dir.path(), &t, &dest, &opts, &viewer).unwrap();
            let all = if format == Format::Gedcom { vec![(String::new(), std::fs::read_to_string(&dest).unwrap())] } else { unzip(&dest) };
            assert!(all.iter().any(|(_, s)| s.contains("Histoire publique")), "{format:?}");
            assert!(all.iter().all(|(_, s)| !s.contains(SECRET) && !s.contains(TABLE)), "{format:?}");
        }
    }

    #[test]
    fn absentes_de_la_synchronisation() {
        let (mut a, t, p) = tree();
        let (dir, docs) = (tempfile::tempdir().unwrap(), tempfile::tempdir().unwrap());
        let link = sync::share(&a, docs.path(), &t, dir.path(), "Salon").unwrap();
        let mut b = open();
        sync::join(&mut b, docs.path(), Path::new(&link.folder), "Bureau").unwrap();
        write(&mut b, &t, &p, "Note du bureau");

        // une entrée qui ne contient que des notes ne part pas, même son libellé
        write(&mut a, &t, &p, &format!("{SECRET}, suite"));
        assert_eq!(sync::send(&a, docs.path(), &t).unwrap(), 0);
        assert_eq!(sync::status(&a, &t).unwrap().pending_out, 0);
        assert!(sync::incoming(&mut b, &t).unwrap().entries.is_empty());

        // une entrée mixte part sans elles
        let values = serde_json::json!({ "occupation": "Maçon" }).as_object().unwrap().clone();
        let ops = [Op::UpdatePerson { id: p.clone(), values }, Op::SetPersonalNote { person_id: p.clone(), text: SECRET.into() }];
        history::apply_ops(&mut a, &t, "Les deux", "local", &ops).unwrap();
        assert_eq!(sync::send(&a, docs.path(), &t).unwrap(), 1);
        let inc = sync::incoming(&mut b, &t).unwrap();
        let uids: Vec<String> = inc.entries.iter().map(|e| e.uid.clone()).collect();
        sync::receive(&mut b, docs.path(), &t, &uids).unwrap();
        assert_eq!(db::load_tree(&b, &t).unwrap().persons[0].occupation, "Maçon");
        assert_eq!(get(&b, &p).unwrap(), "Note du bureau", "chaque ordinateur garde les siennes");

        let all = files(dir.path());
        assert!(all.iter().any(|s| s.contains("Histoire publique")));
        assert!(all.iter().all(|s| !s.contains(SECRET) && !s.contains(TABLE)));
    }

    #[test]
    fn gardees_par_la_sauvegarde_complete() {
        let (mut c, t, _) = tree();
        let dir = tempfile::tempdir().unwrap();
        let docs = dir.path().join("documents");
        let zip = dir.path().join("a.zip");
        archive::export_zip(&c, &docs, &t, &zip).unwrap();
        for (name, text) in unzip(&zip) {
            assert_eq!(text.contains(SECRET), name == "arbre.json", "{name}");
        }
        let back = archive::import(&mut c, &docs, &zip).unwrap();
        let notes = load_all(&c, &back.id).unwrap();
        assert_eq!(notes.iter().map(|n| n.text.as_str()).collect::<Vec<_>>(), [SECRET]);
    }

    #[test]
    fn mise_a_jour_sans_rien_effacer() {
        let (mut c, t, p) = tree();
        let dir = tempfile::tempdir().unwrap();
        let docs = dir.path().join("documents");
        let (with, without) = (dir.path().join("avec.zip"), dir.path().join("sans.zip"));
        write(&mut c, &t, &p, "Première ligne\nDeuxième ligne");
        archive::export_zip(&c, &docs, &t, &with).unwrap();
        c.execute("delete from personal_notes", []).unwrap();
        // une sauvegarde construite ailleurs ne connaît pas ces notes
        archive::export_zip(&c, &docs, &t, &without).unwrap();
        write(&mut c, &t, &p, "Écrit depuis\nPremière ligne");

        for replace in [false, true] {
            let s = update::update_tree(&c, &docs, &t, &without, replace, false).unwrap();
            assert_eq!((s.personal_notes, get(&c, &p).unwrap().as_str()), (0, "Écrit depuis\nPremière ligne"));
        }
        // même en demandant les valeurs de la sauvegarde : on complète, on ne remplace pas
        let s = update::update_tree(&c, &docs, &t, &with, true, false).unwrap();
        assert_eq!((s.personal_notes, get(&c, &p).unwrap().as_str()), (1, "Écrit depuis\nPremière ligne\nDeuxième ligne"));
        let s = update::update_tree(&c, &docs, &t, &with, false, false).unwrap();
        assert_eq!(s.personal_notes, 0, "une seconde fois : rien de nouveau");
    }

    #[test]
    fn la_fusion_garde_les_deux() {
        let (mut c, t, keep) = tree();
        let drop = db::create_person(&c, &t, Person { first_names: "Jean".into(), ..Default::default() }).unwrap().id;
        write(&mut c, &t, &drop, "De l'autre fiche");
        crate::merge::merge_persons(&c, &keep, &drop, &Default::default()).unwrap();
        assert_eq!(get(&c, &keep).unwrap(), format!("{SECRET}\nDe l'autre fiche"));
        assert_eq!(load_all(&c, &t).unwrap().len(), 1);
    }
}
