//! Site familial en lecture seule : un .zip à décompresser puis ouvrir (index.html) dans
//! n'importe quel navigateur, sans installer l'application ni serveur.
//!
//! Contenu de l'archive (dans un dossier `<nom de l'arbre>/`) :
//! - `index.html` : la visionneuse (HTML, CSS et JavaScript, sans dépendance) ;
//! - `donnees.js` : les données de l'arbre (`window.ARBRE = {…}`), en script plutôt
//!   qu'en JSON pour que le navigateur l'accepte aussi depuis un fichier local ;
//! - `documents/…` : les photos et documents partagés.
//!
//! Par défaut, les personnes vivantes n'apparaissent que par leur nom : leurs dates,
//! lieux, notes, photos et documents restent sur l'ordinateur.

use crate::db::{self, err, Person, Res, TreeData};
use crate::storage;
use rusqlite::Connection;
use serde::{Deserialize, Serialize};
use std::collections::HashSet;
use std::fs::File;
use std::io::Write;
use std::path::Path;
use zip::write::SimpleFileOptions;

const VIEWER: &str = include_str!("site/index.html");

/// Au-delà de cet âge sans date de décès, on considère la personne comme décédée.
const LIVING_MAX_AGE: i64 = 100;

#[derive(Deserialize, Debug, Clone, Copy)]
pub struct SiteOptions {
    /// Ne montrer que le nom des personnes vivantes.
    pub hide_living: bool,
    /// Joindre les photos et documents (sinon seules les fiches sont partagées).
    pub include_documents: bool,
}

impl Default for SiteOptions {
    fn default() -> Self {
        Self {
            hide_living: true,
            include_documents: true,
        }
    }
}

#[derive(Serialize, Debug)]
struct SitePerson {
    id: String,
    first_names: String,
    last_name: String,
    birth_name: String,
    sex: String,
    birth_date: String,
    birth_place: String,
    death_date: String,
    death_place: String,
    is_deceased: bool,
    occupation: String,
    notes: String,
    photo: Option<String>,
    wikipedia_url: String,
    /// vrai quand les détails ont été retirés (personne vivante)
    private: bool,
}

#[derive(Serialize, Debug)]
struct SiteUnion {
    a: String,
    b: String,
    kind: String,
    date: String,
    place: String,
    ended: bool,
}

#[derive(Serialize, Debug)]
struct SiteDocument {
    id: String,
    title: String,
    kind: String,
    description: String,
    date: String,
    file: String,
    mime: String,
    persons: Vec<String>,
}

#[derive(Serialize, Debug)]
struct SiteData {
    name: String,
    root: Option<String>,
    generated_at: String,
    persons: Vec<SitePerson>,
    /// paires [parent, enfant]
    links: Vec<(String, String)>,
    unions: Vec<SiteUnion>,
    documents: Vec<SiteDocument>,
}

/// Première année (4 chiffres) trouvée dans une date libre : « vers 1850 » → 1850.
fn year_of(date: &str) -> Option<i64> {
    let b = date.as_bytes();
    (0..b.len().saturating_sub(3)).find_map(|i| {
        let w = &b[i..i + 4];
        let before_ok = i == 0 || !b[i - 1].is_ascii_digit();
        let after_ok = b.get(i + 4).map_or(true, |c| !c.is_ascii_digit());
        (w.iter().all(u8::is_ascii_digit) && before_ok && after_ok)
            .then(|| std::str::from_utf8(w).ok()?.parse().ok())
            .flatten()
    })
}

/// Personne probablement vivante : pas décédée, et née il y a moins de 100 ans ou date inconnue.
/// Sans date de naissance, on se fie aux enfants (un enfant né il y a plus de 100 ans → décédée).
pub fn is_probably_living(p: &Person, data: &TreeData, this_year: i64) -> bool {
    if p.is_deceased || !p.death_date.trim().is_empty() {
        return false;
    }
    if let Some(y) = year_of(&p.birth_date) {
        return this_year - y < LIVING_MAX_AGE;
    }
    let child_years = data
        .parent_links
        .iter()
        .filter(|l| l.parent_id == p.id)
        .filter_map(|l| data.persons.iter().find(|c| c.id == l.child_id))
        .filter_map(|c| year_of(&c.birth_date));
    !child_years.into_iter().any(|y| this_year - y >= LIVING_MAX_AGE - 15)
}

fn current_year() -> i64 {
    db::now()[..4].parse().unwrap_or(2026)
}

fn build(data: &TreeData, opts: SiteOptions, this_year: i64) -> SiteData {
    let private: HashSet<&str> = if opts.hide_living {
        data.persons
            .iter()
            .filter(|p| is_probably_living(p, data, this_year))
            .map(|p| p.id.as_str())
            .collect()
    } else {
        HashSet::new()
    };

    // documents partagés : ceux qui ne concernent aucune personne masquée
    let mut shared_docs = Vec::new();
    if opts.include_documents {
        for d in &data.documents {
            let persons: Vec<String> = data
                .document_persons
                .iter()
                .filter(|l| l.document_id == d.id)
                .map(|l| l.person_id.clone())
                .collect();
            if persons.iter().any(|p| private.contains(p.as_str())) {
                continue;
            }
            shared_docs.push(SiteDocument {
                id: d.id.clone(),
                title: d.title.clone(),
                kind: d.kind.clone(),
                description: d.description.clone(),
                date: d.doc_date.clone(),
                file: format!("documents/{}", d.storage_path),
                mime: d.mime_type.clone(),
                persons,
            });
        }
    }
    let shared_ids: HashSet<&str> = shared_docs.iter().map(|d| d.id.as_str()).collect();

    let persons = data
        .persons
        .iter()
        .map(|p| {
            let hide = private.contains(p.id.as_str());
            let keep = |s: &String| if hide { String::new() } else { s.clone() };
            SitePerson {
                id: p.id.clone(),
                first_names: p.first_names.clone(),
                last_name: p.last_name.clone(),
                birth_name: p.birth_name.clone(),
                sex: p.sex.clone(),
                birth_date: keep(&p.birth_date),
                birth_place: keep(&p.birth_place),
                death_date: keep(&p.death_date),
                death_place: keep(&p.death_place),
                is_deceased: p.is_deceased,
                occupation: keep(&p.occupation),
                notes: keep(&p.notes),
                photo: p.photo_document_id.clone().filter(|d| !hide && shared_ids.contains(d.as_str())),
                wikipedia_url: p.wikipedia_url.clone(),
                private: hide,
            }
        })
        .collect();

    let unions = data
        .unions
        .iter()
        .map(|u| {
            let hide = private.contains(u.person1_id.as_str()) || private.contains(u.person2_id.as_str());
            SiteUnion {
                a: u.person1_id.clone(),
                b: u.person2_id.clone(),
                kind: u.kind.clone(),
                date: if hide { String::new() } else { u.date.clone() },
                place: if hide { String::new() } else { u.place.clone() },
                ended: u.ended,
            }
        })
        .collect();

    SiteData {
        name: data.tree.name.clone(),
        root: data.tree.root_person_id.clone(),
        generated_at: db::now()[..10].to_string(),
        persons,
        links: data
            .parent_links
            .iter()
            .map(|l| (l.parent_id.clone(), l.child_id.clone()))
            .collect(),
        unions,
        documents: shared_docs,
    }
}

/// `window.ARBRE = {…};` sans risque de fermer une balise <script> par le contenu.
fn data_script(site: &SiteData) -> Res<String> {
    let json = serde_json::to_string(site).map_err(err)?;
    let json = json
        .replace('<', "\\u003c")
        .replace('\u{2028}', "\\u2028")
        .replace('\u{2029}', "\\u2029");
    Ok(format!("window.ARBRE = {json};\n"))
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

#[derive(Serialize, Debug)]
pub struct SiteSummary {
    pub persons: usize,
    pub hidden: usize,
    pub documents: usize,
}

pub fn export_site(conn: &Connection, docs_dir: &Path, tree_id: &str, dest: &Path, opts: SiteOptions) -> Res<SiteSummary> {
    let data = db::load_tree(conn, tree_id)?;
    let site = build(&data, opts, current_year());
    let dir = folder_name(&site.name);
    let tmp = dest.with_extension("zip.partiel");
    let result = (|| -> Res<SiteSummary> {
        let mut zip = zip::ZipWriter::new(File::create(&tmp).map_err(err)?);
        let opts = SimpleFileOptions::default()
            .compression_method(zip::CompressionMethod::Deflated)
            .large_file(true);
        zip.start_file(format!("{dir}/index.html"), opts).map_err(err)?;
        zip.write_all(VIEWER.as_bytes()).map_err(err)?;
        zip.start_file(format!("{dir}/donnees.js"), opts).map_err(err)?;
        zip.write_all(data_script(&site)?.as_bytes()).map_err(err)?;
        let mut copied = 0;
        for d in &site.documents {
            let storage_path = &d.file["documents/".len()..];
            let Some(src) = storage::resolve(docs_dir, storage_path) else {
                continue;
            };
            let Ok(mut f) = File::open(&src) else { continue }; // fichier disparu : on continue
            zip.start_file(format!("{dir}/{}", d.file), opts).map_err(err)?;
            std::io::copy(&mut f, &mut zip).map_err(err)?;
            copied += 1;
        }
        zip.finish().map_err(err)?;
        Ok(SiteSummary {
            persons: site.persons.len(),
            hidden: site.persons.iter().filter(|p| p.private).count(),
            documents: copied,
        })
    })();
    match result {
        Ok(s) => std::fs::rename(&tmp, dest).map_err(err).map(|_| s),
        Err(e) => {
            let _ = std::fs::remove_file(&tmp);
            Err(e)
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::{DocumentPerson, ParentLink, Tree, Union};

    fn person(id: &str, birth: &str, deceased: bool) -> Person {
        Person {
            id: id.into(),
            tree_id: "t".into(),
            first_names: format!("Prénom {id}"),
            last_name: "Monteil".into(),
            birth_date: birth.into(),
            birth_place: "Figeac".into(),
            notes: "note".into(),
            is_deceased: deceased,
            ..Default::default()
        }
    }

    fn sample() -> TreeData {
        TreeData {
            tree: Tree {
                id: "t".into(),
                name: "Famille <Monteil>".into(),
                root_person_id: Some("enfant".into()),
                created_at: String::new(),
            },
            persons: vec![
                person("aieul", "vers 1850", false),
                person("parent", "", false),
                person("enfant", "12/03/1990", false),
                person("defunt", "1960", true),
            ],
            parent_links: vec![
                ParentLink {
                    tree_id: "t".into(),
                    parent_id: "parent".into(),
                    child_id: "enfant".into(),
                },
                ParentLink {
                    tree_id: "t".into(),
                    parent_id: "aieul".into(),
                    child_id: "parent".into(),
                },
            ],
            unions: vec![Union {
                id: "u".into(),
                tree_id: "t".into(),
                person1_id: "parent".into(),
                person2_id: "defunt".into(),
                kind: "mariage".into(),
                date: "1985".into(),
                place: "Cahors".into(),
                ended: false,
            }],
            documents: vec![
                db::Document {
                    id: "d1".into(),
                    tree_id: "t".into(),
                    title: "Acte".into(),
                    kind: "acte".into(),
                    description: String::new(),
                    doc_date: String::new(),
                    storage_path: "t/d1.jpg".into(),
                    mime_type: "image/jpeg".into(),
                    size_bytes: 3,
                    created_at: String::new(),
                },
                db::Document {
                    id: "d2".into(),
                    tree_id: "t".into(),
                    title: "Photo".into(),
                    kind: "photo".into(),
                    description: String::new(),
                    doc_date: String::new(),
                    storage_path: "t/d2.jpg".into(),
                    mime_type: "image/jpeg".into(),
                    size_bytes: 3,
                    created_at: String::new(),
                },
            ],
            document_persons: vec![
                DocumentPerson {
                    tree_id: "t".into(),
                    document_id: "d1".into(),
                    person_id: "defunt".into(),
                },
                DocumentPerson {
                    tree_id: "t".into(),
                    document_id: "d2".into(),
                    person_id: "enfant".into(),
                },
            ],
        }
    }

    #[test]
    fn years() {
        assert_eq!(year_of("vers 1850"), Some(1850));
        assert_eq!(year_of("12/03/1921"), Some(1921));
        assert_eq!(year_of("123456"), None);
        assert_eq!(year_of(""), None);
    }

    #[test]
    fn living_detection() {
        let d = sample();
        let get = |id: &str| d.persons.iter().find(|p| p.id == id).unwrap().clone();
        assert!(!is_probably_living(&get("aieul"), &d, 2026));
        assert!(is_probably_living(&get("parent"), &d, 2026)); // enfant né en 1990
        assert!(is_probably_living(&get("enfant"), &d, 2026));
        assert!(!is_probably_living(&get("defunt"), &d, 2026));
    }

    #[test]
    fn hides_living_details_and_documents() {
        let d = sample();
        let s = build(&d, SiteOptions::default(), 2026);
        let enfant = s.persons.iter().find(|p| p.id == "enfant").unwrap();
        assert!(enfant.private);
        assert_eq!(enfant.first_names, "Prénom enfant");
        assert!(enfant.birth_date.is_empty() && enfant.notes.is_empty() && enfant.birth_place.is_empty());
        let aieul = s.persons.iter().find(|p| p.id == "aieul").unwrap();
        assert!(!aieul.private && aieul.birth_place == "Figeac");
        assert_eq!(s.documents.iter().map(|d| d.id.as_str()).collect::<Vec<_>>(), ["d1"]);
        assert!(s.unions[0].date.is_empty()); // « parent » est vivant

        let all = build(
            &d,
            SiteOptions {
                hide_living: false,
                include_documents: false,
            },
            2026,
        );
        assert!(all.persons.iter().all(|p| !p.private));
        assert!(all.documents.is_empty());
        assert_eq!(all.unions[0].place, "Cahors");
    }

    #[test]
    fn script_cannot_close_tag() {
        let s = build(&sample(), SiteOptions::default(), 2026);
        let js = data_script(&s).unwrap();
        assert!(!js.contains("</"));
        assert!(js.contains("Famille \\u003cMonteil>"));
    }

    #[test]
    fn folder_names() {
        assert_eq!(folder_name("Famille: Monteil / Lot"), "Famille Monteil Lot");
        assert_eq!(folder_name(" ... "), "Arbre de famille");
    }

    #[test]
    fn writes_zip() {
        let dir = tempfile::tempdir().unwrap();
        let conn = Connection::open_in_memory().unwrap();
        db::init(&conn).unwrap();
        let tree = db::create_tree(&conn, "Famille Monteil").unwrap();
        db::create_person(
            &conn,
            &tree.id,
            Person {
                first_names: "Jean".into(),
                is_deceased: true,
                ..Default::default()
            },
        )
        .unwrap();
        let dest = dir.path().join("site.zip");
        let summary = export_site(&conn, dir.path(), &tree.id, &dest, SiteOptions::default()).unwrap();
        assert_eq!(summary.persons, 1);
        let mut z = zip::ZipArchive::new(File::open(&dest).unwrap()).unwrap();
        let names: Vec<String> = (0..z.len()).map(|i| z.by_index(i).unwrap().name().unwrap().to_string()).collect();
        assert_eq!(names, ["Famille Monteil/index.html", "Famille Monteil/donnees.js"]);
    }
}

#[cfg(test)]
mod apercu {
    /// Génère un site depuis une sauvegarde réelle : SITE_DEPUIS=<zip> SITE_VERS=<zip> cargo test apercu -- --ignored
    #[test]
    #[ignore]
    fn depuis_sauvegarde() {
        let (Ok(src), Ok(dest)) = (std::env::var("SITE_DEPUIS"), std::env::var("SITE_VERS")) else {
            return;
        };
        let dir = tempfile::tempdir().unwrap();
        let mut conn = rusqlite::Connection::open_in_memory().unwrap();
        crate::db::init(&conn).unwrap();
        let tree = crate::archive::import(&mut conn, dir.path(), std::path::Path::new(&src)).unwrap();
        super::export_site(
            &conn,
            dir.path(),
            &tree.id,
            std::path::Path::new(&dest),
            super::SiteOptions::default(),
        )
        .unwrap();
    }
}
