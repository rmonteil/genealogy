//! Sauvegarde complète d'un arbre dans une archive .zip, et import (archive ou GEDCOM).
//!
//! Contenu de l'archive :
//! - `arbre.json` : toutes les données, lisibles par l'application ;
//! - `arbre.ged`  : les mêmes personnes au format GEDCOM, pour les autres logiciels ;
//! - `documents/…` : les photos et documents, sous leur nom de stockage.

use crate::db::{self, err, new_id, now, Document, DocumentPerson, ParentLink, Person, Res, Tree, TreeData, Union};
use crate::gedcom;
use crate::identity::{self, Identity};
use crate::personal_notes::{self, PersonalNote};
use crate::storage;
use crate::sources::{self, Sources};
use crate::workspace::{self, Workspace};
use rusqlite::Connection;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fs::File;
use std::io::{Read, Write};
use std::path::Path;
use zip::write::SimpleFileOptions;

const FORMAT: &str = "arbre-de-famille";

#[derive(Serialize, Deserialize)]
pub(crate) struct Manifest {
    format: String,
    version: u32,
    exported_at: String,
    pub data: TreeData,
    /// espace de travail (trouvailles et hypothèses) ; absent des anciennes sauvegardes
    #[serde(default)]
    pub workspace: Workspace,
    /// sources structurées et citations ; absentes des anciennes sauvegardes
    #[serde(default)]
    pub sources: Sources,
    /// lectures d'actes faites par un outil d'IA ; absentes des anciennes sauvegardes
    #[serde(default)]
    pub readings: Vec<crate::reading::Reading>,
    /// identifiants des sauvegardes précédentes et anciennes fiches ; absents des anciennes sauvegardes
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub identities: Vec<Identity>,
    /// notes personnelles : seulement dans la sauvegarde complète, jamais dans une branche envoyée
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub personal_notes: Vec<PersonalNote>,
    /// textes corrigés depuis les sauvegardes précédentes (voir TextCorrection)
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub text_corrections: Vec<TextCorrection>,
}

/// Un passage réécrit (une transcription relue sur l'image, par exemple), partout où il est recopié : notes,
/// descriptions, sources. Écrit par les outils qui préparent une sauvegarde, jamais par l'application.
#[derive(Serialize, Deserialize, Clone, Debug, Default)]
#[serde(default)]
pub struct TextCorrection {
    pub before: String,
    /// vide : le passage est retiré
    pub after: String,
}

/// Version 2 : la sauvegarde a des `text_corrections`. Une application qui ne les connaît pas garderait le
/// texte faux à côté du bon ; elle refuse donc ces sauvegardes. L'application elle-même écrit la version 1.
const LAST_VERSION: u32 = 2;

/// Lit `arbre.json` dans une archive ouverte ; None si l'archive n'en contient pas.
pub(crate) fn read_manifest(zip: &mut zip::ZipArchive<File>) -> Res<Option<Manifest>> {
    let Ok(mut f) = zip.by_name("arbre.json") else { return Ok(None) };
    let mut s = String::new();
    f.read_to_string(&mut s).map_err(err)?;
    let m: Manifest = serde_json::from_str(&s).map_err(|e| format!("Sauvegarde illisible : {e}"))?;
    if m.format != FORMAT || m.version > LAST_VERSION {
        return Err("Cette sauvegarde vient d’une version plus récente de l’application.".into());
    }
    Ok(Some(m))
}

pub fn export_zip(conn: &Connection, docs_dir: &Path, tree_id: &str, dest: &Path) -> Res<()> {
    let data = db::load_tree(conn, tree_id)?;
    let ws = workspace::load(conn, tree_id)?;
    let src = sources::load(conn, tree_id)?;
    let readings = crate::reading::load_all(conn, tree_id)?;
    write_zip(docs_dir, data, ws, src, readings, identity::load(conn, tree_id)?, personal_notes::load_all(conn, tree_id)?, dest)
}

/// Écrit une sauvegarde à partir de données déjà chargées (arbre entier ou branche).
#[allow(clippy::too_many_arguments)]
pub(crate) fn write_zip(
    docs_dir: &Path,
    data: TreeData,
    ws: Workspace,
    src: Sources,
    readings: Vec<crate::reading::Reading>,
    identities: Vec<Identity>,
    personal_notes: Vec<PersonalNote>,
    dest: &Path,
) -> Res<()> {
    let tmp = dest.with_extension("zip.partiel");
    let result = (|| -> Res<()> {
        let mut zip = zip::ZipWriter::new(File::create(&tmp).map_err(err)?);
        let opts = SimpleFileOptions::default()
            .compression_method(zip::CompressionMethod::Deflated)
            .large_file(true);
        zip.start_file("arbre.ged", opts).map_err(err)?;
        zip.write_all(gedcom::export(&data, &src, true).as_bytes()).map_err(err)?;
        for d in &data.documents {
            let Some(src) = storage::resolve(docs_dir, &d.storage_path) else {
                continue;
            };
            let Ok(mut f) = File::open(&src) else { continue }; // fichier disparu : on continue
            zip.start_file(format!("documents/{}", d.storage_path), opts).map_err(err)?;
            std::io::copy(&mut f, &mut zip).map_err(err)?;
        }
        let manifest = Manifest {
            format: FORMAT.into(),
            version: 1,
            exported_at: now(),
            data,
            workspace: ws,
            sources: src,
            readings,
            identities,
            personal_notes,
            text_corrections: vec![],
        };
        zip.start_file("arbre.json", opts).map_err(err)?;
        zip.write_all(serde_json::to_string_pretty(&manifest).map_err(err)?.as_bytes())
            .map_err(err)?;
        zip.finish().map_err(err)?;
        Ok(())
    })();
    match result {
        Ok(()) => std::fs::rename(&tmp, dest).map_err(err),
        Err(e) => {
            let _ = std::fs::remove_file(&tmp);
            Err(e)
        }
    }
}

/// Sans rien retirer : l'application passe par branch.rs, ceci sert aux tests du format.
#[cfg(test)]
pub fn export_gedcom(conn: &Connection, tree_id: &str, dest: &Path) -> Res<()> {
    let data = db::load_tree(conn, tree_id)?;
    let src = sources::load(conn, tree_id)?;
    write_gedcom(&data, &src, dest)
}

pub(crate) fn write_gedcom(data: &TreeData, src: &Sources, dest: &Path) -> Res<()> {
    std::fs::write(dest, gedcom::export(data, src, false)).map_err(err)
}

/// Nom libre pour l'arbre importé (« Famille X (2) » si « Famille X » existe déjà).
fn unique_name(conn: &Connection, wanted: &str) -> Res<String> {
    let names: Vec<String> = db::list_trees(conn)?.into_iter().map(|t| t.tree.name).collect();
    let base = if wanted.trim().is_empty() {
        "Arbre importé"
    } else {
        wanted.trim()
    };
    if !names.iter().any(|n| n == base) {
        return Ok(base.into());
    }
    let mut i = 2;
    loop {
        let n = format!("{base} ({i})");
        if !names.contains(&n) {
            return Ok(n);
        }
        i += 1;
    }
}

/// Importe un fichier .zip (sauvegarde de l'application) ou .ged ; crée toujours un nouvel arbre.
pub fn import(conn: &mut Connection, docs_dir: &Path, path: &Path) -> Res<Tree> {
    let ext = path.extension().and_then(|e| e.to_str()).unwrap_or("").to_lowercase();
    let stem = path.file_stem().and_then(|s| s.to_str()).unwrap_or("").to_string();
    match ext.as_str() {
        "ged" | "gedcom" => {
            let bytes = std::fs::read(path).map_err(err)?;
            import_gedcom(conn, &String::from_utf8_lossy(&bytes), &stem)
        }
        "zip" => import_zip(conn, docs_dir, path),
        _ => Err("Choisissez une sauvegarde (.zip) ou un fichier GEDCOM (.ged).".into()),
    }
}

pub fn import_gedcom(conn: &mut Connection, text: &str, name: &str) -> Res<Tree> {
    let g = gedcom::import(text)?;
    let tx = conn.transaction().map_err(err)?;
    let tree = db::create_tree(&tx, &unique_name(&tx, name)?)?;
    let ids: HashMap<String, String> = g.persons.iter().map(|p| (p.id.clone(), new_id())).collect();
    for p in g.persons {
        db::insert_person(
            &tx,
            &Person {
                id: ids[&p.id].clone(),
                tree_id: tree.id.clone(),
                ..p
            },
        )?;
    }
    for l in g.parent_links {
        db::add_parent_link(&tx, &tree.id, &ids[&l.parent_id], &ids[&l.child_id])?;
    }
    crate::highlights::import_into(&tx, &tree.id, &g.highlights, &ids)?;
    let sids: HashMap<String, String> = g.sources.iter().map(|s| (s.id.clone(), new_id())).collect();
    for u in g.unions {
        db::insert_union(
            &tx,
            &Union {
                id: new_id(),
                tree_id: tree.id.clone(),
                person1_id: ids[&u.person1_id].clone(),
                person2_id: ids[&u.person2_id].clone(),
                ..u
            },
        )?;
    }
    for src in g.sources {
        sources::insert_source(&tx, &sources::Source { id: sids[&src.id].clone(), tree_id: tree.id.clone(), created_at: now(), updated_at: now(), ..src })?;
    }
    let mut cids = HashMap::new();
    for c in g.citations {
        let (Some(sid), Some(pid)) = (sids.get(&c.source_id), ids.get(&c.person_id)) else { continue };
        let id = new_id();
        cids.insert(c.id.clone(), id.clone());
        sources::insert_citation(&tx, &sources::Citation { id, tree_id: tree.id.clone(), source_id: sid.clone(), person_id: pid.clone(), created_at: now(), ..c })?;
    }
    crate::residences::import_into(&tx, &tree.id, &g.residences, &ids, &cids, false, &mut vec![])?;
    tx.commit().map_err(err)?;
    Ok(tree)
}

fn import_zip(conn: &mut Connection, docs_dir: &Path, path: &Path) -> Res<Tree> {
    let mut zip =
        zip::ZipArchive::new(File::open(path).map_err(err)?).map_err(|_| "Ce fichier n’est pas une archive .zip lisible.".to_string())?;
    let Some(manifest) = read_manifest(&mut zip)? else {
        // archive d'un autre logiciel : on prend le premier GEDCOM trouvé
        let names: Vec<String> = zip.file_names().filter_map(|n| n.ok()).map(|n| n.to_string()).collect();
        let ged = names
            .iter()
            .find(|n| n.to_lowercase().ends_with(".ged"))
            .ok_or("Cette archive ne contient pas d’arbre.")?;
        let mut s = Vec::new();
        zip.by_name(ged).map_err(err)?.read_to_end(&mut s).map_err(err)?;
        let stem = path.file_stem().and_then(|s| s.to_str()).unwrap_or("");
        return import_gedcom(conn, &String::from_utf8_lossy(&s), stem);
    };
    let data = manifest.data;
    let ws = manifest.workspace;
    let src = manifest.sources;
    let readings = manifest.readings;
    let identities = manifest.identities;
    let notes = manifest.personal_notes;

    // Nouveaux identifiants partout : on peut importer deux fois la même sauvegarde.
    let tx = conn.transaction().map_err(err)?;
    let tree = db::create_tree(&tx, &unique_name(&tx, &data.tree.name)?)?;
    let pid: HashMap<String, String> = data.persons.iter().map(|p| (p.id.clone(), new_id())).collect();
    let did: HashMap<String, String> = data.documents.iter().map(|d| (d.id.clone(), new_id())).collect();
    let mut written: Vec<std::path::PathBuf> = Vec::new();

    let result = (|| -> Res<()> {
        for d in &data.documents {
            let ext = d.storage_path.rsplit_once('.').map(|(_, e)| e).unwrap_or("bin");
            let new_path = format!("{}/{}.{}", tree.id, did[&d.id], storage::clean_ext(ext));
            let Ok(mut entry) = zip.by_name(&format!("documents/{}", d.storage_path)) else {
                continue;
            };
            let target = storage::resolve(docs_dir, &new_path).ok_or("chemin invalide")?;
            std::fs::create_dir_all(target.parent().unwrap()).map_err(err)?;
            let mut out = File::create(&target).map_err(err)?;
            written.push(target);
            std::io::copy(&mut entry, &mut out).map_err(err)?;
            db::insert_document(
                &tx,
                &Document {
                    id: did[&d.id].clone(),
                    tree_id: tree.id.clone(),
                    storage_path: new_path,
                    ..d.clone()
                },
            )?;
        }
        for p in &data.persons {
            db::insert_person(
                &tx,
                &Person {
                    id: pid[&p.id].clone(),
                    tree_id: tree.id.clone(),
                    photo_document_id: p.photo_document_id.as_ref().and_then(|d| did.get(d).cloned()),
                    ..p.clone()
                },
            )?;
        }
        for ParentLink { parent_id, child_id, .. } in &data.parent_links {
            if let (Some(a), Some(b)) = (pid.get(parent_id), pid.get(child_id)) {
                db::add_parent_link(&tx, &tree.id, a, b)?;
            }
        }
        for u in &data.unions {
            if let (Some(a), Some(b)) = (pid.get(&u.person1_id), pid.get(&u.person2_id)) {
                db::insert_union(
                    &tx,
                    &Union {
                        id: new_id(),
                        tree_id: tree.id.clone(),
                        person1_id: a.clone(),
                        person2_id: b.clone(),
                        ..u.clone()
                    },
                )?;
            }
        }
        for DocumentPerson {
            document_id, person_id, ..
        } in &data.document_persons
        {
            // documents absents de l'archive : le lien est ignoré
            let exists: bool = tx
                .query_row(
                    "select count(*) > 0 from documents where id = ?1",
                    [did.get(document_id).map(String::as_str).unwrap_or("")],
                    |r| r.get(0),
                )
                .map_err(err)?;
            if let (true, Some(d), Some(p)) = (exists, did.get(document_id), pid.get(person_id)) {
                db::link_document(&tx, &tree.id, d, p)?;
            }
        }
        // photo de profil d'un document absent : on l'oublie
        tx.execute(
            "update persons set photo_document_id = null where tree_id = ?1 and photo_document_id not in (select id from documents)",
            [&tree.id],
        )
        .map_err(err)?;
        if let Some(root) = data.tree.root_person_id.as_ref().and_then(|r| pid.get(r)) {
            db::set_root_person(&tx, &tree.id, Some(root))?;
        }
        crate::highlights::import_into(&tx, &tree.id, &data.highlights, &pid)?;
        identity::import_into(&tx, &tree.id, &identities, &pid)?;
        personal_notes::import_into(&tx, &tree.id, &notes, &pid)?;
        workspace::import_into(&tx, &tree.id, &ws, &pid, &did)?;
        let cid = sources::import_into(&tx, &tree.id, &src, &pid, &did)?;
        crate::residences::import_into(&tx, &tree.id, &data.residences, &pid, &cid, false, &mut vec![])?;
        crate::reading::import_into(&tx, &tree.id, &readings, &did)?;
        Ok(())
    })();

    match result {
        Ok(()) => {
            tx.commit().map_err(err)?;
            Ok(Tree {
                root_person_id: data.tree.root_person_id.as_ref().and_then(|r| pid.get(r).cloned()),
                ..tree
            })
        }
        Err(e) => {
            for f in written {
                let _ = std::fs::remove_file(f);
            }
            Err(e)
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sauvegarde_puis_restauration() {
        let dir = tempfile::tempdir().unwrap();
        let docs = dir.path().join("documents");
        let mut c = Connection::open_in_memory().unwrap();
        db::init(&c).unwrap();
        let t = db::create_tree(&c, "Famille").unwrap();
        let a = db::create_person(
            &c,
            &t.id,
            Person {
                first_names: "Jean".into(),
                wikipedia_url: "https://fr.wikipedia.org/wiki/Jean_Jaur%C3%A8s".into(),
                ..Default::default()
            },
        )
        .unwrap();
        let b = db::create_person(
            &c,
            &t.id,
            Person {
                first_names: "Paul".into(),
                ..Default::default()
            },
        )
        .unwrap();
        db::add_parent_link(&c, &t.id, &a.id, &b.id).unwrap();
        db::set_root_person(&c, &t.id, Some(&b.id)).unwrap();
        let d = storage::add_document(
            &c,
            &docs,
            storage::NewDocument {
                tree_id: t.id.clone(),
                file_name: "photo.JPG".into(),
                mime_type: "image/jpeg".into(),
                title: "".into(),
                kind: "photo".into(),
                description: "".into(),
                doc_date: "".into(),
                person_ids: vec![a.id.clone()],
            },
            b"contenu de la photo",
        )
        .unwrap();
        assert_eq!(d.title, "photo");
        let mut m = serde_json::Map::new();
        m.insert("photo_document_id".into(), d.id.clone().into());
        db::update_person(&c, &a.id, &m).unwrap();
        crate::reading::save(&c, &t.id, &d.id, "Claude", &"TRANSCRIPTION\nL'an mil…".into()).unwrap();

        let zip_path = dir.path().join("sauvegarde.zip");
        export_zip(&c, &docs, &t.id, &zip_path).unwrap();
        let t2 = import(&mut c, &docs, &zip_path).unwrap();
        assert_eq!(t2.name, "Famille (2)");
        let data = db::load_tree(&c, &t2.id).unwrap();
        assert_eq!(data.persons.len(), 2);
        assert_eq!(data.parent_links.len(), 1);
        assert_eq!(data.documents.len(), 1);
        assert_eq!(data.document_persons.len(), 1);
        let jean = data.persons.iter().find(|p| p.first_names == "Jean").unwrap();
        assert_eq!(jean.photo_document_id.as_ref(), Some(&data.documents[0].id));
        assert_eq!(jean.wikipedia_url, "https://fr.wikipedia.org/wiki/Jean_Jaur%C3%A8s");
        assert!(data.tree.root_person_id.is_some());
        let copy = std::fs::read(storage::resolve(&docs, &data.documents[0].storage_path).unwrap()).unwrap();
        assert_eq!(copy, b"contenu de la photo");
        let lus = crate::reading::list(&c, &data.documents[0].id).unwrap();
        assert_eq!(lus.len(), 1, "la lecture suit le document dans la sauvegarde");
        assert_eq!(lus[0].tree_id, t2.id);

        // GEDCOM seul
        let ged = dir.path().join("Dupont.ged");
        export_gedcom(&c, &t.id, &ged).unwrap();
        let t3 = import(&mut c, &docs, &ged).unwrap();
        assert_eq!(t3.name, "Dupont");
        let data3 = db::load_tree(&c, &t3.id).unwrap();
        assert_eq!(data3.parent_links.len(), 1);
        let jean3 = data3.persons.iter().find(|p| p.first_names == "Jean").unwrap();
        assert_eq!(jean3.wikipedia_url, "https://fr.wikipedia.org/wiki/Jean_Jaur%C3%A8s");
    }
}
