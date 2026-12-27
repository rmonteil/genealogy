//! Site familial en lecture seule : un .zip à décompresser puis ouvrir (index.html) dans
//! n'importe quel navigateur, sans installer l'application ni serveur, même sans Internet.
//!
//! Contenu de l'archive (dans un dossier `<nom de l'arbre>/`) :
//! - `index.html` : l'interface de l'application en lecture seule, en un seul fichier
//!   (construite par `npm run build` dans `dist/site-familial.txt`, voir vite.config.ts) ;
//! - `donnees.js` : les données de l'arbre (`window.ARBRE = {…}`, format 2, lu par src/lib/site.ts),
//!   en script plutôt qu'en JSON pour que le navigateur l'accepte aussi depuis un fichier local ;
//! - `documents/…` : les photos et documents partagés.
//!
//! Par défaut, les personnes vivantes n'apparaissent que par leur nom : leurs dates,
//! lieux, notes, sources, photos et documents restent sur l'ordinateur.

use crate::db::{self, err, Person, Res, TreeData};
use crate::places::{self, Place};
use crate::reading::Reading;
use crate::residences::Residence;
use crate::sources::{self, Sources};
use crate::storage;
use rusqlite::Connection;
use serde::{Deserialize, Serialize};
use std::collections::{BTreeSet, HashSet};
use std::fs::File;
use std::io::Write;
use std::path::Path;
use zip::write::SimpleFileOptions;

/// Repère présent dans la visionneuse construite (site-familial.html), pour ne pas exporter autre chose.
pub const VIEWER_MARK: &str = "visionneuse du site familial";

/// Au-delà de cet âge sans date de décès, on considère la personne comme décédée.
pub(crate) const LIVING_MAX_AGE: i64 = 100;

/// Ce que le site montre des personnes vivantes.
#[derive(Deserialize, Serialize, Debug, Clone, Copy, PartialEq, Eq, Default)]
#[serde(rename_all = "lowercase")]
pub enum Living {
    /// nom, prénoms et sexe seulement (conseillé)
    #[default]
    Nom,
    /// ni nom ni rien : « Personne vivante »
    Anonyme,
    /// tout, comme dans l'application
    Tout,
}

#[derive(Deserialize, Debug, Clone, Copy)]
pub struct SiteOptions {
    #[serde(default)]
    pub living: Living,
    /// Joindre les photos et documents (sinon seules les fiches sont partagées).
    pub include_documents: bool,
}

impl Default for SiteOptions {
    fn default() -> Self {
        Self {
            living: Living::Nom,
            include_documents: true,
        }
    }
}

/// Contenu de `donnees.js`.
#[derive(Serialize, Debug)]
pub(crate) struct SiteData {
    format: u32,
    generated_at: String,
    living: Living,
    pub tree: TreeData,
    pub sources: Sources,
    pub readings: Vec<Reading>,
    places: Vec<Place>,
    /// personnes vivantes dont les détails ont été retirés
    pub private: Vec<String>,
}

/// Première année (4 chiffres) trouvée dans une date libre : « vers 1850 » → 1850.
pub(crate) fn year_of(date: &str) -> Option<i64> {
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

/// Dernière année écrite : « de 1904 à 1910 » → 1910. « depuis 1904 » n'a pas de fin : aucune.
fn last_year_of(date: &str) -> Option<i64> {
    if date.trim().to_lowercase().starts_with("depuis") || date.trim().to_lowercase().starts_with("après") {
        return None;
    }
    date.split(|c: char| !c.is_ascii_digit()).filter(|w| w.len() == 4).filter_map(|w| w.parse().ok()).max()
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

pub fn current_year() -> i64 {
    db::now()[..4].parse().unwrap_or(2026)
}

/// Lieu de vie d'une personne décédée. Un proche y habite peut-être encore : si l'adresse a moins de
/// cent ans, ou si rien ne dit de quand elle date, on ne garde que la commune.
fn shown_residence(r: &Residence, data: &TreeData, opts: SiteOptions, this_year: i64) -> Option<Residence> {
    let mut r = r.clone();
    let death = || data.persons.iter().find(|p| p.id == r.person_id).and_then(|p| year_of(&p.death_date));
    let old = last_year_of(&r.date).or_else(death).is_some_and(|y| this_year - y >= LIVING_MAX_AGE);
    if opts.living != Living::Tout && !old {
        r.address.clear();
    }
    (!r.place.is_empty() || !r.address.is_empty()).then_some(r)
}

/// Ne garde que ce qui peut sortir de l'ordinateur (site familial, branche envoyée).
pub(crate) fn protect(data: &TreeData, all_sources: &Sources, all_readings: &[Reading], opts: SiteOptions, this_year: i64) -> SiteData {
    let private: HashSet<&str> = if opts.living == Living::Tout {
        HashSet::new()
    } else {
        data.persons
            .iter()
            .filter(|p| is_probably_living(p, data, this_year))
            .map(|p| p.id.as_str())
            .collect()
    };

    // documents partagés : ceux qui ne concernent aucune personne masquée
    let documents: Vec<db::Document> = if opts.include_documents {
        data.documents
            .iter()
            .filter(|d| {
                !data
                    .document_persons
                    .iter()
                    .any(|l| l.document_id == d.id && private.contains(l.person_id.as_str()))
            })
            .cloned()
            .collect()
    } else {
        Vec::new()
    };
    let shared: HashSet<String> = documents.iter().map(|d| d.id.clone()).collect();

    let persons = data
        .persons
        .iter()
        .map(|p| {
            let mut p = p.clone();
            if private.contains(p.id.as_str()) {
                let anonymous = opts.living == Living::Anonyme;
                p = Person {
                    id: p.id,
                    tree_id: p.tree_id,
                    first_names: if anonymous { "Personne vivante".into() } else { p.first_names },
                    last_name: if anonymous { String::new() } else { p.last_name },
                    birth_name: if anonymous { String::new() } else { p.birth_name },
                    sex: p.sex,
                    wikipedia_url: if anonymous { String::new() } else { p.wikipedia_url },
                    ..Default::default()
                };
            }
            p.photo_document_id = p.photo_document_id.filter(|d| shared.contains(d));
            p
        })
        .collect();

    let unions = data
        .unions
        .iter()
        .map(|u| {
            let mut u = u.clone();
            if private.contains(u.person1_id.as_str()) || private.contains(u.person2_id.as_str()) {
                // ni date, ni lieu, ni forme de l'union (mariage, PACS…), ni séparation
                u.date.clear();
                u.place.clear();
                u.kind = "autre".into();
                u.ended = false;
            }
            u
        })
        .collect();

    // sources : rien sur les personnes masquées, et seulement les sources encore citées
    let citations: Vec<sources::Citation> = all_sources
        .citations
        .iter()
        .filter(|c| !private.contains(c.person_id.as_str()))
        .cloned()
        .map(|mut c| {
            c.document_id = c.document_id.filter(|d| shared.contains(d));
            c
        })
        .collect();
    let cited: HashSet<&str> = citations.iter().map(|c| c.source_id.as_str()).collect();
    let kept_sources = all_sources
        .sources
        .iter()
        .filter(|s| cited.contains(s.id.as_str()))
        .cloned()
        .collect();

    let mut private_ids: Vec<String> = private.iter().map(|s| s.to_string()).collect();
    private_ids.sort();

    SiteData {
        format: 2,
        generated_at: db::now()[..10].to_string(),
        living: opts.living,
        tree: TreeData {
            tree: data.tree.clone(),
            persons,
            parent_links: data.parent_links.clone(),
            unions,
            document_persons: data
                .document_persons
                .iter()
                .filter(|l| shared.contains(&l.document_id))
                .cloned()
                .collect(),
            documents,
            // une phrase sur une personne vivante ne sort pas de l'ordinateur
            highlights: data.highlights.iter().filter(|h| !private.contains(h.person_id.as_str())).cloned().collect(),
            residences: data.residences.iter().filter(|r| !private.contains(r.person_id.as_str())).filter_map(|r| shown_residence(r, data, opts, this_year)).collect(),
        },
        sources: Sources {
            sources: kept_sources,
            citations,
        },
        readings: all_readings
            .iter()
            .filter(|r| shared.contains(&r.document_id))
            .cloned()
            .collect(),
        places: Vec::new(),
        private: private_ids,
    }
}

/// Lieux cités dans le site (naissances, décès, unions, lieux de vie), pour la carte.
fn place_names(site: &SiteData) -> Vec<String> {
    let t = &site.tree;
    let names: BTreeSet<&str> = t
        .persons
        .iter()
        .flat_map(|p| [p.birth_place.as_str(), p.death_place.as_str()])
        .chain(t.unions.iter().map(|u| u.place.as_str()))
        .chain(t.residences.iter().map(|r| r.place.as_str()))
        .map(str::trim)
        .filter(|n| !n.is_empty())
        .collect();
    names.into_iter().map(String::from).collect()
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

/// Pour les tests : l'application passe par branch.rs.
/// Écrit le site dans `dest` (.zip). `viewer` : la visionneuse construite (dist/site-familial.txt).
#[cfg(test)]
pub fn export_site(
    conn: &Connection,
    docs_dir: &Path,
    tree_id: &str,
    dest: &Path,
    opts: SiteOptions,
    viewer: &str,
) -> Res<SiteSummary> {
    let data = db::load_tree(conn, tree_id)?;
    let all_sources = sources::load(conn, tree_id)?;
    let readings = crate::reading::load_all(conn, tree_id)?;
    let site = protect(&data, &all_sources, &readings, opts, current_year());
    write_site(conn, docs_dir, site, dest, viewer)
}

/// Écrit dans `dest` (.zip) des données déjà protégées.
pub(crate) fn write_site(conn: &Connection, docs_dir: &Path, mut site: SiteData, dest: &Path, viewer: &str) -> Res<SiteSummary> {
    if !viewer.contains(VIEWER_MARK) {
        return Err("La visionneuse du site familial manque dans cette version de l’application.".into());
    }
    site.places = places::list(conn, &place_names(&site))?
        .into_iter()
        .filter(|p| p.lat.is_some() && p.lon.is_some())
        .collect();
    let dir = folder_name(&site.tree.tree.name);
    let tmp = dest.with_extension("zip.partiel");
    let result = (|| -> Res<SiteSummary> {
        let mut zip = zip::ZipWriter::new(File::create(&tmp).map_err(err)?);
        let opts = SimpleFileOptions::default()
            .compression_method(zip::CompressionMethod::Deflated)
            .large_file(true);
        zip.start_file(format!("{dir}/index.html"), opts).map_err(err)?;
        zip.write_all(viewer.as_bytes()).map_err(err)?;
        zip.start_file(format!("{dir}/donnees.js"), opts).map_err(err)?;
        zip.write_all(data_script(&site)?.as_bytes()).map_err(err)?;
        let mut copied = 0;
        for d in &site.tree.documents {
            let Some(src) = storage::resolve(docs_dir, &d.storage_path) else {
                continue;
            };
            let Ok(mut f) = File::open(&src) else { continue }; // fichier disparu : on continue
            zip.start_file(format!("{dir}/documents/{}", d.storage_path), opts).map_err(err)?;
            std::io::copy(&mut f, &mut zip).map_err(err)?;
            copied += 1;
        }
        zip.finish().map_err(err)?;
        Ok(SiteSummary {
            persons: site.tree.persons.len(),
            hidden: site.private.len(),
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
            highlights: vec![],
            residences: vec![],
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

    fn sources_of() -> Sources {
        let source = |id: &str| sources::Source {
            id: id.into(),
            tree_id: "t".into(),
            title: format!("Registre {id}"),
            ..Default::default()
        };
        let cite = |id: &str, source: &str, person: &str, doc: Option<&str>| sources::Citation {
            id: id.into(),
            tree_id: "t".into(),
            source_id: source.into(),
            person_id: person.into(),
            document_id: doc.map(Into::into),
            quality: "original".into(),
            ..Default::default()
        };
        Sources {
            sources: vec![source("s1"), source("s2")],
            citations: vec![cite("c1", "s1", "defunt", Some("d1")), cite("c2", "s2", "enfant", Some("d2"))],
        }
    }

    fn readings() -> Vec<Reading> {
        ["d1", "d2"]
            .iter()
            .map(|d| Reading {
                id: format!("r{d}"),
                tree_id: "t".into(),
                document_id: (*d).into(),
                tool: "Claude".into(),
                text: "Lu".into(),
                status: "a-verifier".into(),
                created_at: String::new(),
                layout: String::new(),
            })
            .collect()
    }

    #[test]
    fn hides_living_details_and_documents() {
        let d = sample();
        let s = protect(&d, &sources_of(), &readings(), SiteOptions::default(), 2026);
        let get = |id: &str| s.tree.persons.iter().find(|p| p.id == id).unwrap();
        let enfant = get("enfant");
        assert!(s.private.contains(&"enfant".to_string()));
        assert_eq!(enfant.first_names, "Prénom enfant");
        assert!(enfant.birth_date.is_empty() && enfant.notes.is_empty() && enfant.birth_place.is_empty());
        let aieul = get("aieul");
        assert!(!s.private.contains(&"aieul".to_string()) && aieul.birth_place == "Figeac");
        assert_eq!(s.tree.documents.iter().map(|d| d.id.as_str()).collect::<Vec<_>>(), ["d1"]);
        assert_eq!(s.tree.document_persons.len(), 1);
        assert!(s.tree.unions[0].date.is_empty() && s.tree.unions[0].kind == "autre"); // « parent » est vivant
        // sources et lectures : rien qui touche une personne vivante
        assert_eq!(s.sources.citations.iter().map(|c| c.id.as_str()).collect::<Vec<_>>(), ["c1"]);
        assert_eq!(s.sources.sources.iter().map(|c| c.id.as_str()).collect::<Vec<_>>(), ["s1"]);
        assert_eq!(s.readings.iter().map(|r| r.document_id.as_str()).collect::<Vec<_>>(), ["d1"]);

        let anon = protect(
            &d,
            &sources_of(),
            &readings(),
            SiteOptions {
                living: Living::Anonyme,
                include_documents: true,
            },
            2026,
        );
        let enfant = anon.tree.persons.iter().find(|p| p.id == "enfant").unwrap();
        assert_eq!((enfant.first_names.as_str(), enfant.last_name.as_str()), ("Personne vivante", ""));

        let all = protect(
            &d,
            &sources_of(),
            &readings(),
            SiteOptions {
                living: Living::Tout,
                include_documents: false,
            },
            2026,
        );
        assert!(all.private.is_empty());
        assert!(all.tree.documents.is_empty() && all.readings.is_empty());
        assert_eq!(all.tree.unions[0].place, "Cahors");
        assert_eq!(all.sources.citations.len(), 2);
        assert!(all.sources.citations.iter().all(|c| c.document_id.is_none()));
    }

    #[test]
    fn options_from_interface() {
        let o: SiteOptions = serde_json::from_str(r#"{"living":"anonyme","include_documents":false}"#).unwrap();
        assert_eq!(o.living, Living::Anonyme);
        let o: SiteOptions = serde_json::from_str(r#"{"include_documents":true}"#).unwrap();
        assert_eq!(o.living, Living::Nom);
    }

    #[test]
    fn script_cannot_close_tag() {
        let d = sample();
        let s = protect(&d, &sources_of(), &[], SiteOptions::default(), 2026);
        let js = data_script(&s).unwrap();
        assert!(!js.contains("</"));
        assert!(js.contains("Famille \\u003cMonteil>"));
        assert!(js.starts_with("window.ARBRE = {\"format\":2,"));
    }

    #[test]
    fn folder_names() {
        assert_eq!(folder_name("Famille: Monteil / Lot"), "Famille Monteil Lot");
        assert_eq!(folder_name(" ... "), "Arbre de famille");
    }

    const VIEWER: &str = "<!doctype html><!-- visionneuse du site familial --><div id=root></div>";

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
                birth_place: "Cardaillac".into(),
                is_deceased: true,
                ..Default::default()
            },
        )
        .unwrap();
        places::save_found(
            &conn,
            "cardaillac ",
            Some(&places::Suggestion {
                lat: 44.68,
                lon: 2.0,
                label: "Cardaillac, Lot".into(),
            }),
            "",
            1,
        )
        .unwrap();
        let dest = dir.path().join("site.zip");
        let summary = export_site(&conn, dir.path(), &tree.id, &dest, SiteOptions::default(), VIEWER).unwrap();
        assert_eq!(summary.persons, 1);
        let mut z = zip::ZipArchive::new(File::open(&dest).unwrap()).unwrap();
        let names: Vec<String> = (0..z.len()).map(|i| z.by_index(i).unwrap().name().unwrap().to_string()).collect();
        assert_eq!(names, ["Famille Monteil/index.html", "Famille Monteil/donnees.js"]);
        let mut js = String::new();
        std::io::Read::read_to_string(&mut z.by_name("Famille Monteil/donnees.js").unwrap(), &mut js).unwrap();
        assert!(js.contains("\"label\":\"Cardaillac, Lot\""), "{js}");

        // pas de visionneuse (version construite sans l'interface) : rien n'est écrit
        assert!(export_site(&conn, dir.path(), &tree.id, &dir.path().join("x.zip"), SiteOptions::default(), "<html>").is_err());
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
        let viewer = std::fs::read_to_string(concat!(env!("CARGO_MANIFEST_DIR"), "/../dist/site-familial.txt")).unwrap();
        super::export_site(
            &conn,
            dir.path(),
            &tree.id,
            std::path::Path::new(&dest),
            super::SiteOptions::default(),
            &viewer,
        )
        .unwrap();
    }
}
