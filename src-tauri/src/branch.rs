//! Envoyer une branche : une partie de l'arbre, choisie à partir d'une personne, dans l'un des
//! formats habituels (sauvegarde .zip, GEDCOM ou site familial).
//!
//! L'ordre compte : les personnes vivantes sont protégées sur l'arbre entier (site::protect), puis
//! on ne garde que la branche. Un document qui concerne aussi une personne vivante restée hors de
//! la branche ne part donc pas non plus.
//!
//! L'espace de travail (trouvailles, hypothèses) et les notes personnelles ne partent jamais avec
//! une branche.

use crate::archive;
use crate::db::{self, Person, Res, TreeData};
use crate::identity;
use crate::reading;
use crate::site::{self, Living, SiteData, SiteOptions};
use crate::sources;
use crate::workspace::Workspace;
use rusqlite::Connection;
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::path::Path;

/// Qui fait partie de la branche.
#[derive(Deserialize, Serialize, Debug, Clone, Copy, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum Scope {
    /// la personne, ses parents, grands-parents, etc.
    Ancetres,
    /// ses ancêtres et tous leurs descendants (oncles, cousins…), avec les conjoints
    Famille,
    /// la personne et ses descendants, avec les conjoints
    Descendants,
}

#[derive(Deserialize, Serialize, Debug, Clone, Copy, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum Format {
    /// sauvegarde complète, à importer dans l'application
    Zip,
    Gedcom,
    Site,
}

#[derive(Deserialize, Debug, Clone)]
pub struct BranchOptions {
    pub person_id: String,
    pub scope: Scope,
    pub format: Format,
    #[serde(default)]
    pub living: Living,
    pub include_documents: bool,
}

/// Nombre de personnes selon le choix, pour aider à choisir.
#[derive(Serialize, Debug, PartialEq, Eq)]
pub struct Counts {
    pub ancetres: usize,
    pub famille: usize,
    pub descendants: usize,
}

/// Ce qui partira, montré avant d'enregistrer.
#[derive(Serialize, Debug)]
pub struct BranchSummary {
    /// nom de l'arbre envoyé, aussi proposé comme nom de fichier
    pub name: String,
    pub persons: usize,
    /// personnes vivantes dont les détails sont retirés
    pub hidden: usize,
    /// personnes vivantes de la branche, protégées ou non
    pub living: usize,
    pub documents: usize,
    /// taille totale des documents, en octets
    pub bytes: i64,
    pub counts: Counts,
}

/// Tous les identifiants atteints depuis `start` (compris) en suivant `next`. Une boucle ne bloque pas.
fn reach<'a>(start: impl IntoIterator<Item = &'a str>, next: &HashMap<&'a str, Vec<&'a str>>) -> HashSet<&'a str> {
    let mut seen: HashSet<&str> = HashSet::new();
    let mut stack: Vec<&str> = start.into_iter().collect();
    while let Some(id) = stack.pop() {
        if seen.insert(id) {
            stack.extend(next.get(id).into_iter().flatten());
        }
    }
    seen
}

/// Personnes de la branche de `person_id`.
fn members(data: &TreeData, person_id: &str, scope: Scope) -> HashSet<String> {
    let mut parents: HashMap<&str, Vec<&str>> = HashMap::new();
    let mut children: HashMap<&str, Vec<&str>> = HashMap::new();
    for l in &data.parent_links {
        parents.entry(&l.child_id).or_default().push(&l.parent_id);
        children.entry(&l.parent_id).or_default().push(&l.child_id);
    }
    let mut ids = match scope {
        Scope::Ancetres => reach([person_id], &parents),
        Scope::Descendants => reach([person_id], &children),
        Scope::Famille => reach(reach([person_id], &parents), &children),
    };
    if scope != Scope::Ancetres {
        // conjoints : unions, et autre parent d'un enfant de la branche
        let mut partners: HashSet<&str> = HashSet::new();
        for u in &data.unions {
            if ids.contains(u.person1_id.as_str()) {
                partners.insert(&u.person2_id);
            }
            if ids.contains(u.person2_id.as_str()) {
                partners.insert(&u.person1_id);
            }
        }
        for id in &ids {
            for child in children.get(id).into_iter().flatten() {
                partners.extend(parents.get(child).into_iter().flatten());
            }
        }
        ids.extend(partners);
    }
    ids.into_iter().map(String::from).collect()
}

/// « Ancêtres d’Enzo ROSSI », « Branche de Marie ROSSI »… Rien du nom si la personne est anonyme.
fn branch_name(p: &Person, scope: Scope, anonymous: bool) -> String {
    let kind = match scope {
        Scope::Ancetres => "Ancêtres",
        Scope::Famille => "Branche",
        Scope::Descendants => "Descendants",
    };
    let first = p.first_names.split_whitespace().next().unwrap_or("").trim_end_matches(',');
    let who = format!("{first} {}", p.family_name()).trim().to_string();
    if anonymous || who.is_empty() {
        return format!("{kind} (partie de l’arbre)");
    }
    let vowel = who.to_lowercase().starts_with(|c| "aeiouhàâäéèêëîïôöûüœ".contains(c));
    format!("{kind} {}{who}", if vowel { "d’" } else { "de " })
}

/// Ne garde que les personnes de la branche et ce qui s'y rapporte.
fn restrict(site: &mut SiteData, ids: &HashSet<String>) {
    let t = &mut site.tree;
    t.persons.retain(|p| ids.contains(&p.id));
    t.parent_links.retain(|l| ids.contains(&l.parent_id) && ids.contains(&l.child_id));
    t.unions.retain(|u| ids.contains(&u.person1_id) && ids.contains(&u.person2_id));
    t.document_persons.retain(|l| ids.contains(&l.person_id));
    t.highlights.retain(|h| ids.contains(&h.person_id));
    site.sources.citations.retain(|c| ids.contains(&c.person_id));
    let cited: HashSet<&str> = site.sources.citations.iter().map(|c| c.source_id.as_str()).collect();
    site.sources.sources.retain(|s| cited.contains(s.id.as_str()));
    // documents d'une personne de la branche : rattachés, cités sur sa fiche, ou sa photo
    let docs: HashSet<&str> = (t.document_persons.iter().map(|l| l.document_id.as_str()))
        .chain(site.sources.citations.iter().filter_map(|c| c.document_id.as_deref()))
        .chain(t.persons.iter().filter_map(|p| p.photo_document_id.as_deref()))
        .collect();
    t.documents.retain(|d| docs.contains(d.id.as_str()));
    site.readings.retain(|r| docs.contains(r.document_id.as_str()));
    site.private.retain(|id| ids.contains(id));
}

fn prepare(conn: &Connection, tree_id: &str, opts: &BranchOptions, this_year: i64) -> Res<(SiteData, BranchSummary)> {
    let data = db::load_tree(conn, tree_id)?;
    let person = data.persons.iter().find(|p| p.id == opts.person_id).ok_or("Cette personne n’est plus dans l’arbre.")?;
    let sources = sources::load(conn, tree_id)?;
    let readings = reading::load_all(conn, tree_id)?;
    // « Personne vivante » sans nom n'a de sens que dans un site qu'on consulte : dans un arbre
    // qu'on importe, ce seraient des fiches vides impossibles à reconnaître
    let living = match (opts.living, opts.format) {
        (Living::Anonyme, Format::Zip | Format::Gedcom) => Living::Nom,
        (l, _) => l,
    };
    let include_documents = opts.include_documents && opts.format != Format::Gedcom;
    let mut site = site::protect(&data, &sources, &readings, SiteOptions { living, include_documents }, this_year);
    let ids = members(&data, &opts.person_id, opts.scope);
    restrict(&mut site, &ids);
    let anonymous = living == Living::Anonyme && site.private.contains(&opts.person_id);
    site.tree.tree.name = branch_name(person, opts.scope, anonymous);
    site.tree.tree.root_person_id = Some(opts.person_id.clone());
    let count = |s: Scope| if s == opts.scope { ids.len() } else { members(&data, &opts.person_id, s).len() };
    let summary = BranchSummary {
        name: site.tree.tree.name.clone(),
        persons: site.tree.persons.len(),
        hidden: site.private.len(),
        living: data.persons.iter().filter(|p| ids.contains(&p.id) && site::is_probably_living(p, &data, this_year)).count(),
        documents: site.tree.documents.len(),
        bytes: site.tree.documents.iter().map(|d| d.size_bytes).sum(),
        counts: Counts { ancetres: count(Scope::Ancetres), famille: count(Scope::Famille), descendants: count(Scope::Descendants) },
    };
    Ok((site, summary))
}

/// Ce que contiendra la branche, sans rien écrire.
pub fn preview(conn: &Connection, tree_id: &str, opts: &BranchOptions) -> Res<BranchSummary> {
    prepare(conn, tree_id, opts, site::current_year()).map(|(_, s)| s)
}

/// Écrit la branche dans `dest`. `viewer` : la visionneuse du site familial (format Site seulement).
pub fn export(conn: &Connection, docs_dir: &Path, tree_id: &str, dest: &Path, opts: &BranchOptions, viewer: &str) -> Res<BranchSummary> {
    let (site, summary) = prepare(conn, tree_id, opts, site::current_year())?;
    match opts.format {
        Format::Site => site::write_site(conn, docs_dir, site, dest, viewer).map(|_| ())?,
        Format::Zip => {
            let kept: HashSet<&str> = site.tree.persons.iter().map(|p| p.id.as_str()).collect();
            let known = identity::load(conn, tree_id)?.into_iter().filter(|i| kept.contains(i.person_id.as_str())).collect();
            archive::write_zip(docs_dir, site.tree, Workspace::default(), site.sources, site.readings, known, vec![], dest)?
        }
        Format::Gedcom => archive::write_gedcom(&site.tree, &site.sources, dest)?,
    }
    Ok(summary)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::storage::{self, NewDocument};
    use crate::update;
    use serde_json::Map;

    struct Fam {
        conn: Connection,
        dir: tempfile::TempDir,
        tree: String,
        ids: HashMap<&'static str, String>,
    }

    impl Fam {
        fn doc(&self, title: &str, persons: &[&str]) -> String {
            let new = NewDocument {
                tree_id: self.tree.clone(),
                file_name: format!("{title}.jpg"),
                mime_type: "image/jpeg".into(),
                title: title.into(),
                kind: "acte".into(),
                description: String::new(),
                doc_date: String::new(),
                person_ids: persons.iter().map(|p| self.ids[p].clone()).collect(),
            };
            storage::add_document(&self.conn, self.dir.path(), new, title.as_bytes()).unwrap().id
        }

        fn opts(&self, person: &str, scope: Scope, format: Format) -> BranchOptions {
            BranchOptions { person_id: self.ids[person].clone(), scope, format, living: Living::Nom, include_documents: true }
        }

        fn names(&self, person: &str, scope: Scope) -> Vec<&'static str> {
            let data = db::load_tree(&self.conn, &self.tree).unwrap();
            let set = members(&data, &self.ids[person], scope);
            let mut v: Vec<&str> = self.ids.iter().filter(|(_, id)| set.contains(*id)).map(|(n, _)| *n).collect();
            v.sort();
            v
        }
    }

    /// Pietro → Enzo et Clara ; Enzo × Odette → Mère ; Mère × Père → Enfant ; Clara × Luigi → Cousin.
    fn family() -> Fam {
        let conn = Connection::open_in_memory().unwrap();
        db::init(&conn).unwrap();
        let tree = db::create_tree(&conn, "Famille").unwrap().id;
        let mut ids = HashMap::new();
        for (name, sex, birth, dead) in [
            ("Pietro", "M", "1880", true),
            ("Enzo", "M", "1931", true),
            ("Clara", "F", "1925", true),
            ("Luigi", "M", "1920", true),
            ("Cousin", "M", "1950", false),
            ("Odette", "F", "1934", true),
            ("Mère", "F", "3 mars 1955", false),
            ("Père", "M", "1952", false),
            ("Aïeul", "M", "1900", true),
            ("Enfant", "M", "1990", false),
        ] {
            let p = Person { first_names: name.into(), last_name: "ROSSI".into(), sex: sex.into(), birth_date: birth.into(), is_deceased: dead, ..Default::default() };
            ids.insert(name, db::create_person(&conn, &tree, p).unwrap().id);
        }
        for (p, c) in [
            ("Pietro", "Enzo"),
            ("Pietro", "Clara"),
            ("Enzo", "Mère"),
            ("Odette", "Mère"),
            ("Mère", "Enfant"),
            ("Père", "Enfant"),
            ("Aïeul", "Père"),
            ("Clara", "Cousin"),
        ] {
            db::add_parent_link(&conn, &tree, &ids[p], &ids[c]).unwrap();
        }
        let union = db::Union {
            id: db::new_id(),
            tree_id: tree.clone(),
            person1_id: ids["Clara"].clone(),
            person2_id: ids["Luigi"].clone(),
            kind: "mariage".into(),
            date: "1948".into(),
            place: "Turin".into(),
            ended: false,
        };
        db::insert_union(&conn, &union).unwrap();
        Fam { conn, dir: tempfile::tempdir().unwrap(), tree, ids }
    }

    #[test]
    fn qui_est_dans_la_branche() {
        let f = family();
        assert_eq!(f.names("Mère", Scope::Ancetres), ["Enzo", "Mère", "Odette", "Pietro"]);
        assert_eq!(f.names("Enzo", Scope::Descendants), ["Enfant", "Enzo", "Mère", "Odette", "Père"]);
        // toute la famille : cousins et conjoints, mais pas les ancêtres des conjoints
        assert_eq!(
            f.names("Enzo", Scope::Famille),
            ["Clara", "Cousin", "Enfant", "Enzo", "Luigi", "Mère", "Odette", "Pietro", "Père"]
        );
    }

    #[test]
    fn une_boucle_ne_bloque_pas() {
        let next = HashMap::from([("a", vec!["b"]), ("b", vec!["a"])]);
        assert_eq!(reach(["a"], &next).len(), 2);
    }

    #[test]
    fn noms() {
        let p = |f: &str| Person { first_names: f.into(), last_name: "ROSSI".into(), ..Default::default() };
        assert_eq!(branch_name(&p("Enzo Jean"), Scope::Ancetres, false), "Ancêtres d’Enzo ROSSI");
        assert_eq!(branch_name(&p("Marie"), Scope::Famille, false), "Branche de Marie ROSSI");
        assert_eq!(branch_name(&p("Marie"), Scope::Descendants, true), "Descendants (partie de l’arbre)");
    }

    #[test]
    fn documents_et_vivants() {
        let f = family();
        let acte = f.doc("acte Enzo", &["Enzo"]);
        f.doc("photo hors branche", &["Aïeul"]);
        f.doc("photo avec cousin vivant", &["Pietro", "Cousin"]);
        reading::save(&f.conn, &f.tree, &acte, "Claude", &"lu".into()).unwrap();

        let o = f.opts("Mère", Scope::Ancetres, Format::Zip);
        let (site, s) = prepare(&f.conn, &f.tree, &o, 2026).unwrap();
        assert_eq!((s.persons, s.hidden, s.living, s.documents), (4, 1, 1, 1));
        assert_eq!(s.counts, Counts { ancetres: 4, famille: 9, descendants: 3 });
        assert_eq!(site.tree.documents[0].id, acte);
        assert_eq!(site.readings.len(), 1);
        let mere = site.tree.persons.iter().find(|p| p.first_names == "Mère").unwrap();
        assert!(mere.birth_date.is_empty(), "vivante : seulement son nom");

        let tout = BranchOptions { living: Living::Tout, ..o.clone() };
        let (site, s) = prepare(&f.conn, &f.tree, &tout, 2026).unwrap();
        assert_eq!((s.hidden, s.living, s.documents), (0, 1, 2));
        assert!(site.tree.document_persons.iter().all(|l| l.person_id != f.ids["Cousin"]));
        assert!(site.tree.persons.iter().any(|p| p.birth_date == "3 mars 1955"));

        // anonyme : seulement dans le site, et le nom de la branche ne trahit personne
        let anon = BranchOptions { living: Living::Anonyme, ..o.clone() };
        assert!(prepare(&f.conn, &f.tree, &anon, 2026).unwrap().1.name.contains("Mère"));
        let anon = BranchOptions { format: Format::Site, ..anon };
        assert!(!prepare(&f.conn, &f.tree, &anon, 2026).unwrap().1.name.contains("Mère"));

        let sans = BranchOptions { include_documents: false, ..o };
        assert_eq!(prepare(&f.conn, &f.tree, &sans, 2026).unwrap().1.documents, 0);
    }

    /// Le parcours complet : la branche s'importe, et elle met à jour un arbre existant sans doublon.
    #[test]
    fn envoyee_puis_recue() {
        let mut f = family();
        f.doc("acte Enzo", &["Enzo"]);
        let docs = f.dir.path().to_path_buf();
        let o = f.opts("Enzo", Scope::Famille, Format::Zip);
        let dest = docs.join("branche.zip");
        export(&f.conn, &docs, &f.tree, &dest, &o, "").unwrap();

        let recu = archive::import(&mut f.conn, &docs, &dest).unwrap();
        assert_eq!(recu.name, "Branche d’Enzo ROSSI");
        let d = db::load_tree(&f.conn, &recu.id).unwrap();
        assert_eq!((d.persons.len(), d.unions.len(), d.documents.len()), (9, 1, 1));
        let root = d.persons.iter().find(|p| Some(&p.id) == d.tree.root_person_id.as_ref()).unwrap();
        assert_eq!(root.first_names, "Enzo");

        // l'arbre d'origine reçoit sa propre branche : rien de nouveau
        let s = update::update_tree(&f.conn, &docs, &f.tree, &dest, true, true).unwrap();
        assert_eq!((s.added, s.links, s.unions, s.documents, s.differences.len()), (0, 0, 0, 0, 0));

        // l'arbre du destinataire est complété
        let v = Map::from_iter([("birth_place".to_string(), "Turin".into())]);
        db::update_person(&f.conn, &f.ids["Pietro"], &v).unwrap();
        export(&f.conn, &docs, &f.tree, &dest, &o, "").unwrap();
        let s = update::update_tree(&f.conn, &docs, &recu.id, &dest, false, true).unwrap();
        assert_eq!((s.added, s.completed), (0, 1));
    }

    #[test]
    fn gedcom_et_site() {
        let f = family();
        let ged = f.dir.path().join("b.ged");
        export(&f.conn, f.dir.path(), &f.tree, &ged, &f.opts("Mère", Scope::Ancetres, Format::Gedcom), "").unwrap();
        let text = std::fs::read_to_string(&ged).unwrap();
        assert_eq!(text.matches(" INDI").count(), 4);
        assert!(!text.contains("1955") && !text.contains("Cousin"));

        let zip = f.dir.path().join("site.zip");
        let viewer = format!("<!-- {} -->", site::VIEWER_MARK);
        export(&f.conn, f.dir.path(), &f.tree, &zip, &f.opts("Mère", Scope::Ancetres, Format::Site), &viewer).unwrap();
        let z = zip::ZipArchive::new(std::fs::File::open(&zip).unwrap()).unwrap();
        assert!(z.len() >= 2);
    }

    /// Essai sur une vraie sauvegarde : `SAUVEGARDE=arbre.zip PERSONNE=Prénom cargo test branche_reelle -- --ignored --nocapture`.
    #[test]
    #[ignore]
    fn branche_reelle() {
        let dir = tempfile::tempdir().unwrap();
        let docs = dir.path().join("documents");
        let mut c = Connection::open_in_memory().unwrap();
        db::init(&c).unwrap();
        let t = archive::import(&mut c, &docs, Path::new(&std::env::var("SAUVEGARDE").unwrap())).unwrap();
        let wanted = std::env::var("PERSONNE").unwrap();
        let data = db::load_tree(&c, &t.id).unwrap();
        let p = data.persons.iter().find(|p| p.first_names.starts_with(&wanted)).unwrap();
        for scope in [Scope::Ancetres, Scope::Famille, Scope::Descendants] {
            let o = BranchOptions { person_id: p.id.clone(), scope, format: Format::Zip, living: Living::Nom, include_documents: true };
            let dest = dir.path().join("b.zip");
            println!("{:?}", export(&c, &docs, &t.id, &dest, &o, "").unwrap());
            let r = archive::import(&mut c, &docs, &dest).unwrap();
            let d = db::load_tree(&c, &r.id).unwrap();
            println!("  importée : {} personnes, {} documents", d.persons.len(), d.documents.len());
            let site = prepare(&c, &t.id, &o, site::current_year()).unwrap().0;
            for p in site.tree.persons.iter().filter(|p| site.private.contains(&p.id)).take(40) {
                println!("  protégée : {} {}", p.first_names, p.last_name);
            }
            let s = update::update_tree(&c, &docs, &t.id, &dest, false, true).unwrap();
            println!("  dans l'arbre d'origine : {} ajoutées {:?}, {} complétées, {} liens, {} différences", s.added, s.uncertain, s.completed, s.links, s.differences.len());
        }
    }
}
