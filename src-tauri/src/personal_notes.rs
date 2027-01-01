//! Notes personnelles : ce que l'utilisateur écrit pour lui seul sur une personne.
//!
//! Elles ne sortent de l'application que par la sauvegarde complète (`arbre.json` du .zip) et par
//! la synchronisation Google Drive (le compte de l'utilisateur, demandé par lui) : ni GEDCOM, ni
//! site familial, ni impression, ni branche envoyée, ni dossier partagé.
//!
//! Pour que ce soit vrai sans avoir à y penser, elles ne sont pas dans [`crate::db::TreeData`] :
//! tout ce qui produit un fichier, un rapport ou un texte à partir de l'arbre ne les voit pas.
//! Ne pas les y ajouter. Les tests ci-dessous vérifient chaque sortie.

use crate::db::{err, Res};
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};

/// Nom de la table, traitée à part par la synchronisation (sync.rs).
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

/// Toutes celles d'un arbre, pour la sauvegarde complète.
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

/// Notes modifiées ici (`here`) et sur un autre ordinateur (`before` → `after`) : les lignes que
/// l'autre a retirées partent, celles qu'il a ajoutées arrivent, tout ce qui a été écrit ici reste.
/// Le résultat dépend de l'ordre des modifications : la synchronisation les rejoue dans un ordre commun.
pub fn merge_lines(before: &str, here: &str, after: &str) -> String {
    let set = |s: &str| s.lines().map(|l| l.trim().to_string()).filter(|l| !l.is_empty()).collect::<HashSet<_>>();
    let (b, h, a) = (set(before), set(here), set(after));
    let kept: Vec<&str> = here.lines().filter(|l| !b.contains(l.trim()) || a.contains(l.trim())).collect();
    let block = |lines: Vec<&str>| lines.join("\n").trim().to_string();
    let added = block(after.lines().filter(|l| l.trim().is_empty() || !(b.contains(l.trim()) || h.contains(l.trim()))).collect());
    if added.is_empty() {
        return block(kept);
    }
    // une ligne corrigée là-bas garde sa place ; sinon, les ajouts d'ici et de là-bas se suivent dans
    // l'ordre alphabétique, le même quel que soit l'ordinateur qui réunit
    let replaced = here.lines().position(|l| b.contains(l.trim()) && !a.contains(l.trim()));
    let own = |l: &str| !l.trim().is_empty() && !b.contains(l.trim()) && !a.contains(l.trim());
    let first = kept.iter().position(|l| own(l));
    let at = replaced.or(first.filter(|i| added.as_str() < kept[*i].trim())).unwrap_or(kept.len());
    let mut out = kept;
    out.insert(at, &added);
    block(out)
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
            let opts = BranchOptions { person_id: p.clone(), scope: Scope::Famille, format, living: Living::Tout, include_documents: true, remove_notes: false, remove_testimony: false, allowed: vec![] };
            branch::export(&c, dir.path(), &t, &dest, &opts, &viewer).unwrap();
            let all = if format == Format::Gedcom { vec![(String::new(), std::fs::read_to_string(&dest).unwrap())] } else { unzip(&dest) };
            assert!(all.iter().any(|(_, s)| s.contains("Histoire publique")), "{format:?}");
            assert!(all.iter().all(|(_, s)| !s.contains(SECRET) && !s.contains(TABLE)), "{format:?}");
        }
    }

    #[test]
    fn absentes_d_un_dossier_partage() {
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
        assert!(sync::incoming(&mut b, docs.path(), &t).unwrap().entries.is_empty());

        // une entrée mixte part sans elles
        let values = serde_json::json!({ "occupation": "Maçon" }).as_object().unwrap().clone();
        let ops = [Op::UpdatePerson { id: p.clone(), values }, Op::SetPersonalNote { person_id: p.clone(), text: SECRET.into() }];
        history::apply_ops(&mut a, &t, "Les deux", "local", &ops).unwrap();
        assert_eq!(sync::send(&a, docs.path(), &t).unwrap(), 1);
        let inc = sync::incoming(&mut b, docs.path(), &t).unwrap();
        let uids: Vec<String> = inc.entries.iter().map(|e| e.uid.clone()).collect();
        sync::receive(&mut b, docs.path(), &t, &uids).unwrap();
        assert_eq!(db::load_tree(&b, &t).unwrap().persons[0].occupation, "Maçon");
        assert_eq!(get(&b, &p).unwrap(), "Note du bureau", "chaque ordinateur garde les siennes");

        let all = files(dir.path());
        assert!(all.iter().any(|s| s.contains("Histoire publique")));
        assert!(all.iter().all(|s| !s.contains(SECRET) && !s.contains(TABLE)));
    }

    const DRIVE: Option<&str> = Some("gdrive:dossier");

    /// Deux ordinateurs reliés par Google Drive ; le dossier local commun tient lieu de Drive.
    fn drive(a: &Connection, t: &str, docs: &Path, dir: &Path) -> Connection {
        let folder = dir.join("copie");
        sync::share_into(a, docs, t, &folder, "Salon", DRIVE).unwrap();
        let mut b = open();
        sync::join(&mut b, docs, &folder, "Bureau").unwrap();
        sync::set_remote(&b, t, DRIVE).unwrap();
        b
    }

    fn receive(c: &mut Connection, docs: &Path, t: &str) -> usize {
        let uids: Vec<String> = sync::incoming(c, docs, t).unwrap().entries.into_iter().map(|e| e.uid).collect();
        sync::receive(c, docs, t, &uids).unwrap();
        uids.len()
    }

    #[test]
    fn suivent_par_google_drive() {
        let (mut a, t, p) = tree();
        let (dir, docs) = (tempfile::tempdir().unwrap(), tempfile::tempdir().unwrap());
        let docs = docs.path();
        let mut b = drive(&a, &t, docs, dir.path());
        assert_eq!(get(&b, &p).unwrap(), SECRET, "elles sont dans l'état de départ");
        assert_eq!(sync::status(&a, &t).unwrap().pending_out + sync::status(&b, &t).unwrap().pending_out, 0);

        // modifiées, puis effacées, dans les deux sens
        write(&mut a, &t, &p, "Du salon");
        assert_eq!((sync::send(&a, docs, &t).unwrap(), receive(&mut b, docs, &t)), (1, 1));
        assert_eq!(get(&b, &p).unwrap(), "Du salon");
        write(&mut b, &t, &p, "");
        assert_eq!((sync::send(&b, docs, &t).unwrap(), receive(&mut a, docs, &t)), (1, 1));
        assert_eq!(get(&a, &p).unwrap(), "");
        // recevoir s'annule comme le reste
        let last = history::list(&a, &t, 1, 0).unwrap()[0].id;
        history::undo(&mut a, &t, &[last], "Annuler").unwrap();
        assert_eq!(get(&a, &p).unwrap(), "Du salon");
    }

    #[test]
    fn celles_deja_ecrites_partent_une_fois_et_rien_ne_se_perd() {
        let (mut a, t, p) = tree();
        let (dir, docs) = (tempfile::tempdir().unwrap(), tempfile::tempdir().unwrap());
        let docs = docs.path();
        let mut b = drive(&a, &t, docs, dir.path());
        // reliés par une version qui laissait les notes de côté : chacun a les siennes, base.json n'en a pas
        let path = dir.path().join("copie/base.json");
        let mut base: serde_json::Value = serde_json::from_str(&std::fs::read_to_string(&path).unwrap()).unwrap();
        base["rows"].as_array_mut().unwrap().retain(|r| r["tbl"] != TABLE);
        std::fs::write(&path, base.to_string()).unwrap();
        for (c, text) in [(&mut a, "Du salon"), (&mut b, "Du bureau\n\nSuite du bureau")] {
            c.execute("delete from personal_notes", []).unwrap();
            write(c, &t, &p, text);
            c.execute("update sync_links set notes_sent = 0, sent_upto = (select max(id) from history_changes)", []).unwrap();
            assert_eq!(sync::status(c, &t).unwrap().pending_out, 1);
        }
        assert_eq!(sync::send(&a, docs, &t).unwrap(), 1);
        assert_eq!((sync::status(&a, &t).unwrap().pending_out, sync::send(&a, docs, &t).unwrap()), (0, 0), "une seule fois");
        assert_eq!(sync::send(&b, docs, &t).unwrap(), 1);
        // le bureau continue d'écrire avant de recevoir celles du salon
        write(&mut b, &t, &p, "Du bureau\n\nSuite corrigée");
        sync::send(&b, docs, &t).unwrap();
        receive(&mut a, docs, &t);
        receive(&mut b, docs, &t);
        let both = "Du bureau\n\nSuite corrigée\nDu salon";
        assert_eq!((get(&a, &p).unwrap().as_str(), get(&b, &p).unwrap().as_str()), (both, both));

        // la suite repart de ce texte commun
        write(&mut a, &t, &p, "Tout repris");
        sync::send(&a, docs, &t).unwrap();
        receive(&mut b, docs, &t);
        assert_eq!(get(&b, &p).unwrap(), "Tout repris");
    }

    /// Trois ordinateurs écrivent, effacent, annulent, envoient et reçoivent dans n'importe quel ordre :
    /// une fois tout échangé, ils ont les mêmes notes, même avec des horloges décalées et arrêtées.
    #[test]
    fn memes_notes_partout_quel_que_soit_l_ordre() {
        for seed in 1..=40u64 {
            let mut x = seed.wrapping_mul(0x9E37_79B9_7F4A_7C15);
            let mut pick = |n: usize| {
                x ^= x << 13;
                x ^= x >> 7;
                x ^= x << 17;
                (x % n as u64) as usize
            };
            let (a, t, p) = tree();
            let (dir, docs) = (tempfile::tempdir().unwrap(), tempfile::tempdir().unwrap());
            let docs = docs.path();
            let b = drive(&a, &t, docs, dir.path());
            let mut c = open();
            sync::join(&mut c, docs, &dir.path().join("copie"), "Portable").unwrap();
            sync::set_remote(&c, &t, DRIVE).unwrap();
            let mut all = [a, b, c];
            for _ in 0..30 {
                let who = pick(3);
                let d = &mut all[who];
                match pick(6) {
                    0 | 1 => {
                        let mut lines: Vec<String> = get(d, &p).unwrap().lines().map(str::to_string).collect();
                        let new = ["un", "deux", "trois", "quatre", "cinq"][pick(5)].to_string();
                        match pick(4) {
                            0 if !lines.is_empty() => drop(lines.remove(pick(lines.len()))),
                            1 if !lines.is_empty() => {
                                let i = pick(lines.len());
                                lines[i] = new;
                            }
                            2 => lines.insert(0, new),
                            _ => lines.push(new),
                        }
                        let op = Op::SetPersonalNote { person_id: p.clone(), text: lines.join("\n") };
                        history::apply_ops(d, &t, "Notes", "local", &[op]).unwrap();
                    }
                    2 => {
                        if let Some(last) = history::list(d, &t, 1, 0).unwrap().first().map(|h| h.id) {
                            history::undo(d, &t, &[last], "Annuler").unwrap();
                        }
                    }
                    3 => drop(sync::send(d, docs, &t).unwrap()),
                    _ => drop(receive(d, docs, &t)),
                }
                let clock = ["2026-01-01T00:00:00.000Z", "2025-01-01T00:00:00.000Z", "2027-01-01T00:00:00.000Z"][who];
                d.execute("update history_changes set created_at = ?1", [clock]).unwrap();
            }
            for d in &all {
                sync::send(d, docs, &t).unwrap();
            }
            for d in &mut all {
                receive(d, docs, &t);
            }
            let texts: Vec<String> = all.iter().map(|d| get(d, &p).unwrap()).collect();
            assert!(texts[0] == texts[1] && texts[1] == texts[2], "tirage {seed} : {texts:?}");
        }
    }

    /// Des notes devenues différentes (0.16.0) se réalignent dès que chacun reçoit quelque chose.
    #[test]
    fn des_notes_deja_differentes_se_realignent() {
        let (mut a, t, p) = tree();
        let (dir, docs) = (tempfile::tempdir().unwrap(), tempfile::tempdir().unwrap());
        let docs = docs.path();
        let mut b = drive(&a, &t, docs, dir.path());
        write(&mut a, &t, &p, "Suite corrigée");
        sync::send(&a, docs, &t).unwrap();
        receive(&mut b, docs, &t);
        b.execute("update personal_notes set text = 'Suite du bureau\nSuite corrigée'", []).unwrap();
        let values = serde_json::json!({ "occupation": "Maçon" }).as_object().unwrap().clone();
        history::apply_ops(&mut a, &t, "Métier", "local", &[Op::UpdatePerson { id: p.clone(), values }]).unwrap();
        sync::send(&a, docs, &t).unwrap();
        receive(&mut b, docs, &t);
        assert_eq!((get(&a, &p).unwrap().as_str(), get(&b, &p).unwrap().as_str()), ("Suite corrigée", "Suite corrigée"));
    }

    /// Des notes reçues sur une personne supprimée ici n'empêchent pas de recevoir le reste.
    #[test]
    fn notes_recues_sur_une_personne_supprimee() {
        let (mut a, t, p) = tree();
        let (dir, docs) = (tempfile::tempdir().unwrap(), tempfile::tempdir().unwrap());
        let docs = docs.path();
        let mut b = drive(&a, &t, docs, dir.path());
        history::apply_ops(&mut a, &t, "Suppression", "local", &[Op::DeletePerson { id: p.clone() }]).unwrap();
        write(&mut b, &t, &p, "Écrit entre-temps");
        sync::send(&a, docs, &t).unwrap();
        sync::send(&b, docs, &t).unwrap();
        receive(&mut a, docs, &t);
        receive(&mut b, docs, &t);
        for c in [&a, &b] {
            assert!(db::load_tree(c, &t).unwrap().persons.is_empty() && load_all(c, &t).unwrap().is_empty());
        }
    }

    /// Passer de Google Drive à un dossier partagé : elles n'y vont pas.
    #[test]
    fn de_google_drive_a_un_dossier_partage() {
        let (mut a, t, p) = tree();
        let (dir, docs) = (tempfile::tempdir().unwrap(), tempfile::tempdir().unwrap());
        drive(&a, &t, docs.path(), dir.path());
        sync::unlink(&a, &t).unwrap();
        let shared = tempfile::tempdir().unwrap();
        sync::share(&a, docs.path(), &t, shared.path(), "Salon").unwrap();
        write(&mut a, &t, &p, &format!("{SECRET}, suite"));
        assert_eq!(sync::send(&a, docs.path(), &t).unwrap(), 0);
        assert!(files(shared.path()).iter().all(|s| !s.contains(SECRET) && !s.contains(TABLE)));
    }

    #[test]
    fn reunir_ligne_a_ligne() {
        // écrites chacun de son côté : même résultat des deux côtés
        assert_eq!(merge_lines("", "b", "a"), "a\nb");
        assert_eq!(merge_lines("", "a", "b"), "a\nb");
        // la même ligne corrigée des deux côtés : les deux versions restent
        assert_eq!(merge_lines("x\ny\nz", "x\ny1\nz", "x\ny2\nz"), "x\ny1\nz\ny2");
        // retiré là-bas, ajouté ici
        assert_eq!(merge_lines("x\ny", "x\ny\nici", "x"), "x\nici");
        assert_eq!(merge_lines("x", "x\nici", ""), "ici");
        assert_eq!(merge_lines("x", "", "x\nlà"), "là");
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
