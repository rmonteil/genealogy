//! Exporter ou envoyer : tout l'arbre, ou une partie choisie à partir d'une personne, dans l'un des
//! formats habituels (sauvegarde .zip, GEDCOM ou site familial). C'est le seul chemin vers un fichier
//! destiné à d'autres : la sauvegarde complète (archive.rs) est à part.
//!
//! Des données personnelles sont retirées, sauf demande contraire : détails des vivants, notes,
//! témoignages de la famille. Une option absente vaut « retirer ».
//!
//! Un document ou une source peut aussi nommer une personne vivante sans être rattaché à elle
//! (mentions.rs) : retiré de même, mais montré avant, et l'utilisateur peut le laisser partir.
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
use crate::mentions::{self, Mention};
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
    /// tout l'arbre
    Tout,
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
    /// personne de départ ; inutile pour tout l'arbre
    #[serde(default)]
    pub person_id: String,
    pub scope: Scope,
    pub format: Format,
    #[serde(default)]
    pub living: Living,
    pub include_documents: bool,
    /// retirer les notes des fiches et des sources, et les phrases des personnes remarquables
    #[serde(default = "yes")]
    pub remove_notes: bool,
    /// retirer les témoignages de la famille (sources de ce type et leurs citations)
    #[serde(default = "yes")]
    pub remove_testimony: bool,
    /// documents et sources qui semblent nommer une personne vivante, mais que l'on laisse partir
    #[serde(default)]
    pub allowed: Vec<String>,
}

fn yes() -> bool {
    true
}

/// Nombre de personnes selon le choix, pour aider à choisir.
#[derive(Serialize, Debug, PartialEq, Eq)]
pub struct Counts {
    pub tout: usize,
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
    /// fiches qui ont des notes, et témoignages cités : retirés ou non selon les options
    pub notes: usize,
    pub testimony: usize,
    /// documents et sources qui semblent nommer une personne vivante : retirés, sauf ceux de `allowed`
    pub mentions: Vec<Mention>,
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
        Scope::Tout => return data.persons.iter().map(|p| p.id.clone()).collect(),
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
        Scope::Tout | Scope::Ancetres => "Ancêtres",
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
    t.residences.retain(|r| ids.contains(&r.person_id));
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

const TESTIMONY: &str = "temoignage";

/// Retire ce qui a été écrit par la famille ou sur elle.
fn strip(site: &mut SiteData, opts: &BranchOptions) {
    if opts.remove_notes {
        site.tree.persons.iter_mut().for_each(|p| p.notes.clear());
        site.sources.sources.iter_mut().for_each(|s| s.notes.clear());
        // « ne pas montrer » ne contient aucun texte et reste utile
        site.tree.highlights.retain(|h| h.hidden);
    }
    if opts.remove_testimony {
        let gone: HashSet<String> = site.sources.sources.iter().filter(|s| s.kind == TESTIMONY).map(|s| s.id.clone()).collect();
        site.sources.sources.retain(|s| !gone.contains(&s.id));
        // un lieu de vie connu seulement par un témoignage part avec lui
        let told: HashSet<&str> = site.sources.citations.iter().filter(|c| gone.contains(&c.source_id)).map(|c| c.id.as_str()).collect();
        site.tree.residences.retain(|r| r.citation_id.as_deref().map_or(true, |c| !told.contains(c)));
        site.sources.citations.retain(|c| !gone.contains(&c.source_id));
    }
}

fn prepare(conn: &Connection, tree_id: &str, opts: &BranchOptions, this_year: i64) -> Res<(SiteData, BranchSummary)> {
    let data = db::load_tree(conn, tree_id)?;
    let person = data.persons.iter().find(|p| p.id == opts.person_id);
    if person.is_none() && opts.scope != Scope::Tout {
        return Err("Cette personne n’est plus dans l’arbre.".into());
    }
    let sources = sources::load(conn, tree_id)?;
    let readings = reading::load_all(conn, tree_id)?;
    // « Personne vivante » sans nom n'a pas de sens dans un arbre que l'on continue dans l'application :
    // ce seraient des fiches vides impossibles à reconnaître
    let living = match (opts.living, opts.format) {
        (Living::Anonyme, Format::Zip) => Living::Nom,
        (l, _) => l,
    };
    let include_documents = opts.include_documents && opts.format != Format::Gedcom;
    let mut site = site::protect(&data, &sources, &readings, SiteOptions { living, include_documents }, this_year);
    let ids = members(&data, &opts.person_id, opts.scope);
    let notes = site.tree.persons.iter().filter(|p| ids.contains(&p.id) && !p.notes.trim().is_empty()).count();
    let testimony = {
        let kinds: HashSet<&str> = site.sources.sources.iter().filter(|s| s.kind == TESTIMONY).map(|s| s.id.as_str()).collect();
        let cited = site.sources.citations.iter().filter(|c| ids.contains(&c.person_id) && kinds.contains(c.source_id.as_str()));
        cited.map(|c| c.source_id.as_str()).collect::<HashSet<_>>().len()
    };
    strip(&mut site, opts);
    // avant la coupe : une personne vivante hors de la branche compte aussi
    let hidden: HashSet<String> = site.private.iter().cloned().collect();
    if opts.scope != Scope::Tout {
        restrict(&mut site, &ids);
    }
    let mentions = mentions::find(&site, &data, &hidden, this_year);
    mentions::remove(&mut site, &mentions.iter().filter(|m| !opts.allowed.contains(&m.id)).map(|m| m.id.clone()).collect());
    let anonymous = living == Living::Anonyme && site.private.contains(&opts.person_id);
    // tout l'arbre garde son nom et sa personne centrale
    if let Some(p) = person.filter(|_| opts.scope != Scope::Tout) {
        site.tree.tree.name = branch_name(p, opts.scope, anonymous);
        site.tree.tree.root_person_id = Some(p.id.clone());
    }
    let count = |s: Scope| if s != Scope::Tout && person.is_none() { 0 } else if s == opts.scope { ids.len() } else { members(&data, &opts.person_id, s).len() };
    let summary = BranchSummary {
        name: site.tree.tree.name.clone(),
        persons: site.tree.persons.len(),
        hidden: site.private.len(),
        living: data.persons.iter().filter(|p| ids.contains(&p.id) && site::is_probably_living(p, &data, this_year)).count(),
        notes,
        testimony,
        mentions,
        documents: site.tree.documents.len(),
        bytes: site.tree.documents.iter().map(|d| d.size_bytes).sum(),
        counts: Counts { tout: data.persons.len(), ancetres: count(Scope::Ancetres), famille: count(Scope::Famille), descendants: count(Scope::Descendants) },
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
            BranchOptions { person_id: self.ids[person].clone(), scope, format, living: Living::Nom, include_documents: true, remove_notes: false, remove_testimony: false, allowed: vec![] }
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
        assert_eq!(s.counts, Counts { tout: 10, ancetres: 4, famille: 9, descendants: 3 });
        assert_eq!(site.tree.documents[0].id, acte);
        assert_eq!(site.readings.len(), 1);
        let mere = site.tree.persons.iter().find(|p| p.first_names == "Mère").unwrap();
        assert!(mere.birth_date.is_empty(), "vivante : seulement son nom");

        let tout = BranchOptions { living: Living::Tout, ..o.clone() };
        let (site, s) = prepare(&f.conn, &f.tree, &tout, 2026).unwrap();
        assert_eq!((s.hidden, s.living, s.documents), (0, 1, 2));
        assert!(site.tree.document_persons.iter().all(|l| l.person_id != f.ids["Cousin"]));
        assert!(site.tree.persons.iter().any(|p| p.birth_date == "3 mars 1955"));

        // anonyme : pas dans un arbre à continuer, et le nom de la branche ne trahit personne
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

    /// Ce qui est retiré par défaut, dans les trois formats, pour tout l'arbre comme pour une branche.
    #[test]
    fn donnees_personnelles_retirees_par_defaut() {
        let f = family();
        let set = |who: &str, field: &str, value: &str| {
            db::update_person(&f.conn, &f.ids[who], &Map::from_iter([(field.to_string(), value.into())])).unwrap();
        };
        set("Enzo", "notes", "NOTE-SECRETE");
        set("Enzo", "occupation", "Maçon");
        set("Mère", "notes", "NOTE-VIVANTE");
        for (id, kind, title) in [("s1", "temoignage", "TEMOIN-ODETTE"), ("s2", "etat-civil", "Registre de Turin")] {
            let src = sources::Source { id: id.into(), tree_id: f.tree.clone(), title: title.into(), kind: kind.into(), notes: "NOTE-SOURCE".into(), ..Default::default() };
            sources::insert_source(&f.conn, &src).unwrap();
            let c = sources::Citation { id: format!("c{id}"), tree_id: f.tree.clone(), source_id: id.into(), person_id: f.ids["Enzo"].clone(), event: "naissance".into(), quality: "original".into(), ..Default::default() };
            sources::insert_citation(&f.conn, &c).unwrap();
        }
        let phrase = crate::highlights::Highlight { tree_id: f.tree.clone(), person_id: f.ids["Enzo"].clone(), reason: "destin".into(), hidden: false, text: "PHRASE-SECRETE".into() };
        crate::highlights::set(&f.conn, &phrase).unwrap();

        let viewer = format!("<!-- {} -->", site::VIEWER_MARK);
        let read = |opts: &BranchOptions| -> String {
            let dest = f.dir.path().join("export");
            export(&f.conn, f.dir.path(), &f.tree, &dest, opts, &viewer).unwrap();
            if opts.format == Format::Gedcom {
                return std::fs::read_to_string(&dest).unwrap();
            }
            let mut zip = zip::ZipArchive::new(std::fs::File::open(&dest).unwrap()).unwrap();
            (0..zip.len()).map(|i| std::io::read_to_string(zip.by_index(i).unwrap()).unwrap()).collect()
        };
        let secrets = ["NOTE-SECRETE", "NOTE-VIVANTE", "NOTE-SOURCE", "TEMOIN-ODETTE", "PHRASE-SECRETE", "1955"];
        for format in ["zip", "gedcom", "site"] {
            for scope in ["tout", "famille"] {
                // rien de précisé : tout ce qui est personnel est retiré
                let json = serde_json::json!({ "person_id": f.ids["Enzo"], "scope": scope, "format": format, "include_documents": false });
                let opts: BranchOptions = serde_json::from_value(json).unwrap();
                let text = read(&opts);
                for s in secrets {
                    assert!(!text.contains(s), "{s} dans {format} {scope}");
                }
                assert!(text.contains("Maçon") && text.contains("Registre de Turin") && text.contains("1931"));

                let all = BranchOptions { living: Living::Tout, remove_notes: false, remove_testimony: false, ..opts };
                let text = read(&all);
                for s in secrets {
                    assert!(text.contains(s), "{s} absent de {format} {scope}");
                }
            }
        }

        // sans nom de personnes vivantes : GEDCOM et site
        let opts = BranchOptions { living: Living::Anonyme, person_id: String::new(), scope: Scope::Tout, ..f.opts("Enzo", Scope::Tout, Format::Gedcom) };
        let text = read(&opts);
        assert!(text.contains("Personne vivante") && !text.contains("Mère") && !text.contains("Cousin"));

        let s = preview(&f.conn, &f.tree, &opts).unwrap();
        assert_eq!((s.name.as_str(), s.persons, s.notes, s.testimony), ("Famille", 10, 1, 1));
        assert_eq!(s.counts, Counts { tout: 10, ancetres: 0, famille: 0, descendants: 0 });
        assert!(preview(&f.conn, &f.tree, &BranchOptions { scope: Scope::Ancetres, ..opts }).is_err());
    }

    /// Une fiche de famille rattachée à un défunt nomme aussi ses petits-enfants : ni l'image, ni le texte, ni la source ne partent.
    #[test]
    fn documents_qui_nomment_un_vivant() {
        let f = family();
        let fiche = f.doc("FICHE-FAMILLE", &["Pietro"]);
        let acte = f.doc("Mariage ROSSI, 1905", &["Pietro"]);
        let describe = |id: &str, text: &str| db::update_document(&f.conn, id, &Map::from_iter([("description".to_string(), text.into())])).unwrap();
        describe(&fiche, "Transcription : « Enzo 1931, marié à Odette. Enfants : Cousin ROSSI 1950, TEXTE-FICHE »");
        // l'acte nomme un aïeul, pas un vivant
        describe(&acte, "Pietro ROSSI, fils de feu Enzo ROSSI");
        db::update_person(&f.conn, &f.ids["Pietro"], &Map::from_iter([("photo_document_id".to_string(), fiche.as_str().into())])).unwrap();
        let src = sources::Source { id: "s1".into(), tree_id: f.tree.clone(), title: "SOURCE-FICHE de Cousin ROSSI".into(), kind: "autre".into(), ..Default::default() };
        sources::insert_source(&f.conn, &src).unwrap();
        let c = sources::Citation { id: "c1".into(), tree_id: f.tree.clone(), source_id: "s1".into(), person_id: f.ids["Pietro"].clone(), document_id: Some(fiche.clone()), event: "naissance".into(), quality: "original".into(), ..Default::default() };
        sources::insert_citation(&f.conn, &c).unwrap();

        let viewer = format!("<!-- {} -->", site::VIEWER_MARK);
        let dest = f.dir.path().join("export");
        let read = |opts: &BranchOptions| -> String {
            export(&f.conn, f.dir.path(), &f.tree, &dest, opts, &viewer).unwrap();
            if opts.format == Format::Gedcom {
                return std::fs::read_to_string(&dest).unwrap();
            }
            let mut zip = zip::ZipArchive::new(std::fs::File::open(&dest).unwrap()).unwrap();
            // le contenu de chaque faux document est son titre
            (0..zip.len()).map(|i| std::io::read_to_string(zip.by_index(i).unwrap()).unwrap()).collect()
        };
        for format in ["zip", "site", "gedcom"] {
            // la personne vivante est hors de la branche « ancetres » : elle compte quand même
            for scope in ["tout", "ancetres"] {
                let json = serde_json::json!({ "person_id": f.ids["Enzo"], "scope": scope, "format": format, "include_documents": true });
                let opts: BranchOptions = serde_json::from_value(json).unwrap();
                let text = read(&opts);
                for s in ["FICHE-FAMILLE", "TEXTE-FICHE", "SOURCE-FICHE", &fiche] {
                    assert!(!text.contains(s), "{s} dans {format} {scope}");
                }
                assert!(format == "gedcom" || text.contains("Mariage ROSSI, 1905"), "l'acte ancien part : {format} {scope}");

                let s = preview(&f.conn, &f.tree, &opts).unwrap();
                let ids: Vec<&str> = s.mentions.iter().map(|m| m.id.as_str()).collect();
                assert_eq!(ids, if format == "gedcom" { vec!["s1"] } else { vec![fiche.as_str(), "s1"] });
                assert_eq!(s.mentions[0].names, ["Cousin ROSSI"]);

                // laissés partir un par un
                let allowed = BranchOptions { allowed: vec![fiche.clone(), "s1".into()], ..opts.clone() };
                let text = read(&allowed);
                assert!(text.contains("SOURCE-FICHE") && (format == "gedcom" || text.contains("TEXTE-FICHE")));

                // les vivants ne sont pas protégés : rien à vérifier
                let all = BranchOptions { living: Living::Tout, ..opts };
                assert!(preview(&f.conn, &f.tree, &all).unwrap().mentions.is_empty());
            }
        }
        // la sauvegarde complète garde tout
        archive::export_zip(&f.conn, f.dir.path(), &f.tree, &dest).unwrap();
        let mut zip = zip::ZipArchive::new(std::fs::File::open(&dest).unwrap()).unwrap();
        assert!(std::io::read_to_string(zip.by_name("arbre.json").unwrap()).unwrap().contains("TEXTE-FICHE"));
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

    /// Ce qui serait retenu dans une vraie sauvegarde : `SAUVEGARDE=arbre.zip cargo test mentions_reelles -- --ignored --nocapture`.
    #[test]
    #[ignore]
    fn mentions_reelles() {
        let dir = tempfile::tempdir().unwrap();
        let docs = dir.path().join("documents");
        let mut c = Connection::open_in_memory().unwrap();
        db::init(&c).unwrap();
        let t = archive::import(&mut c, &docs, Path::new(&std::env::var("SAUVEGARDE").unwrap())).unwrap();
        for format in ["zip", "site", "gedcom"] {
            let o: BranchOptions = serde_json::from_value(serde_json::json!({ "scope": "tout", "format": format, "include_documents": true })).unwrap();
            let start = std::time::Instant::now();
            let (site, s) = prepare(&c, &t.id, &o, site::current_year()).unwrap();
            println!("{format} : {} documents, {} sources, {} retenus, {:?}", s.documents, site.sources.sources.len(), s.mentions.len(), start.elapsed());
            // `CHERCHE=mot,mot` : ces mots ne doivent pas être dans le fichier
            let dest = dir.path().join("export");
            export(&c, &docs, &t.id, &dest, &o, &format!("<!-- {} -->", site::VIEWER_MARK)).unwrap();
            let text = match zip::ZipArchive::new(std::fs::File::open(&dest).unwrap()) {
                Ok(mut z) => (0..z.len()).filter_map(|i| std::io::read_to_string(z.by_index(i).unwrap()).ok()).collect(),
                Err(_) => std::fs::read_to_string(&dest).unwrap(),
            };
            for word in std::env::var("CHERCHE").unwrap_or_default().split(',').filter(|w| !w.is_empty()) {
                println!("  « {word} » : {} fois", text.matches(word).count());
            }
            for m in s.mentions {
                println!("  {:?} {}\n      {:?} {:?} {}", m.kind, m.title, m.names, m.born, m.excerpt);
            }
        }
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
            let o = BranchOptions { person_id: p.id.clone(), scope, format: Format::Zip, living: Living::Nom, include_documents: true, remove_notes: false, remove_testimony: false, allowed: vec![] };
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
