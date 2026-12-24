//! Documents en double : reconnaître deux copies du même fichier, et n'en garder qu'une.
//!
//! Certains espaces de partage ajoutent aux JPEG une marque de provenance (segment APP11, sans
//! toucher à l'image) : deux copies du même acte n'ont alors plus les mêmes octets. On compare
//! donc les fichiers sans cette marque.
//!
//! Pas de transaction ici : l'appelant (aperçu ou historique) fournit l'atomicité.

use crate::db::{self, err, Document, Res};
use crate::{reading, storage};
use rusqlite::{params, Connection};
use serde::Serialize;
use serde_json::Map;
use sha2::{Digest, Sha256};
use std::collections::HashMap;
use std::path::Path;

/// Empreinte du contenu d'un fichier, sans la marque de provenance des JPEG.
pub type Print = [u8; 32];

pub fn print_of(bytes: &[u8]) -> Print {
    let mut h = Sha256::new();
    match jpeg_parts(bytes) {
        Some(parts) => parts.into_iter().for_each(|p| h.update(p)),
        None => h.update(bytes),
    }
    h.finalize().into()
}

/// Morceaux d'un JPEG sans ses segments APP11 ; None si ce n'est pas un JPEG bien formé.
fn jpeg_parts(b: &[u8]) -> Option<Vec<&[u8]>> {
    if !b.starts_with(&[0xff, 0xd8]) {
        return None;
    }
    let mut parts = vec![&b[..2]];
    let mut i = 2;
    loop {
        let (mark, kind) = (*b.get(i)?, *b.get(i + 1)?);
        if mark != 0xff {
            return None;
        }
        // début des pixels : le reste est gardé tel quel
        if kind == 0xda {
            parts.push(&b[i..]);
            return Some(parts);
        }
        let len = u16::from_be_bytes([*b.get(i + 2)?, *b.get(i + 3)?]) as usize;
        let segment = b.get(i..i + 2 + len).filter(|_| len >= 2)?;
        if kind != 0xeb {
            parts.push(segment);
        }
        i += 2 + len;
    }
}

/// Empreinte du fichier d'un document ; None s'il manque sur cet appareil.
pub fn print_of_document(docs_dir: &Path, d: &Document) -> Option<Print> {
    let bytes = std::fs::read(storage::resolve(docs_dir, &d.storage_path)?).ok()?;
    Some(print_of(&bytes))
}

/// Un document présent plusieurs fois.
#[derive(Serialize, Debug, Clone, PartialEq)]
pub struct DuplicateDocument {
    pub title: String,
    /// celui qu'on garde : le plus ancien
    pub keep: String,
    pub extra: Vec<String>,
}

/// Documents de même contenu et de même titre. Une même image avec deux titres n'est pas un
/// doublon : une page de registre porte souvent plusieurs actes.
pub fn find(conn: &Connection, docs_dir: &Path, tree_id: &str) -> Res<Vec<DuplicateDocument>> {
    Ok(find_among(docs_dir, db::load_tree(conn, tree_id)?.documents))
}

/// Comme [`find`], sans occuper la base pendant la lecture des fichiers.
pub fn find_among(docs_dir: &Path, mut docs: Vec<Document>) -> Vec<DuplicateDocument> {
    docs.sort_by(|a, b| (&a.created_at, &a.id).cmp(&(&b.created_at, &b.id)));
    let title = |d: &Document| d.title.trim().to_lowercase();
    let mut count: HashMap<String, usize> = HashMap::new();
    for d in &docs {
        *count.entry(title(d)).or_default() += 1;
    }
    let mut out: Vec<DuplicateDocument> = vec![];
    let mut seen: HashMap<(String, Print), usize> = HashMap::new();
    for d in docs.iter().filter(|d| count[&title(d)] > 1) {
        let Some(print) = print_of_document(docs_dir, d) else { continue };
        let at = *seen.entry((title(d), print)).or_insert_with(|| {
            out.push(DuplicateDocument { title: d.title.clone(), keep: d.id.clone(), extra: vec![] });
            out.len() - 1
        });
        if out[at].keep != d.id {
            out[at].extra.push(d.id.clone());
        }
    }
    out.retain(|g| !g.extra.is_empty());
    out.sort_by(|a, b| (&a.title, &a.keep).cmp(&(&b.title, &b.keep)));
    out
}

/// Ne garde qu'un exemplaire de chaque document en double. Tout ce qui pointait vers les autres
/// (personnes, photos de profil, citations, lectures, trouvailles) est rattaché à celui qu'on garde.
/// Les fichiers restent sur le disque, pour pouvoir annuler. Renvoie le nombre de copies retirées.
pub fn merge_all(conn: &Connection, docs_dir: &Path, tree_id: &str) -> Res<usize> {
    let mut removed = 0;
    for g in find(conn, docs_dir, tree_id)? {
        for extra in &g.extra {
            merge_documents(conn, &g.keep, extra)?;
            removed += 1;
        }
    }
    Ok(removed)
}

fn merge_documents(conn: &Connection, keep: &str, drop: &str) -> Res<()> {
    let texts = |id: &str| -> Res<(String, String)> {
        conn.query_row("select description, doc_date from documents where id = ?1", [id], |r| Ok((r.get(0)?, r.get(1)?))).map_err(err)
    };
    let ((desc, date), (other_desc, other_date)) = (texts(keep)?, texts(drop)?);
    let mut v = Map::new();
    if let Some(x) = join_texts(&desc, &other_desc) {
        v.insert("description".into(), x.into());
    }
    if date.trim().is_empty() && !other_date.trim().is_empty() {
        v.insert("doc_date".into(), other_date.into());
    }
    if !v.is_empty() {
        db::update_document(conn, keep, &v)?;
    }

    let exec = |sql: &str| conn.execute(sql, params![keep, drop]).map(|_| ()).map_err(err);
    exec(
        "insert or ignore into document_persons (tree_id, document_id, person_id)
         select tree_id, ?1, person_id from document_persons where document_id = ?2",
    )?;
    exec("update persons set photo_document_id = ?1 where photo_document_id = ?2")?;
    exec("update citations set document_id = ?1 where document_id = ?2")?;
    exec("update finds set document_id = ?1 where document_id = ?2")?;
    // lectures : le même texte n'est gardé qu'une fois
    let mut kept = reading::list(conn, keep)?;
    for r in reading::list(conn, drop)? {
        match kept.iter().find(|k| k.text.trim() == r.text.trim()) {
            Some(k) => {
                reading::take_layout(conn, k, &r)?;
                if k.status == r.status || r.status != "verifiee" {
                    continue;
                }
                conn.execute("update document_readings set status = ?2 where id = ?1", params![k.id, r.status]).map_err(err)?;
            }
            None => {
                conn.execute("update document_readings set document_id = ?2 where id = ?1", params![r.id, keep]).map_err(err)?;
                kept.push(r);
            }
        }
    }
    // les liens et les lectures restants partent avec le document (suppression en cascade)
    exec("delete from documents where id = ?2 and id <> ?1")
}

/// `here` complété des lignes de `other` qu'il n'a pas encore ; None s'il n'y a rien à ajouter.
/// Deux versions d'un même texte ne sont ainsi pas recopiées en entier l'une après l'autre.
pub fn join_texts(here: &str, other: &str) -> Option<String> {
    let flat = |s: &str| s.split_whitespace().collect::<Vec<_>>().join(" ").to_lowercase();
    let known = flat(here);
    let missing: Vec<&str> = other.lines().map(str::trim_end).filter(|l| !l.trim().is_empty() && !known.contains(&flat(l))).collect();
    if missing.is_empty() {
        return None;
    }
    if here.trim().is_empty() {
        return Some(other.trim().to_string());
    }
    Some(format!("{}\n\n{}", here.trim_end(), missing.join("\n")))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::{create_person, create_tree, init, load_tree, Person};
    use crate::history;
    use crate::sources::{self, Citation, Source};
    use crate::storage::{add_document, NewDocument};

    /// JPEG minimal : deux segments ordinaires puis des « pixels » ; `mark` ajoute un APP11.
    pub fn jpeg(pixels: &[u8], mark: Option<&[u8]>) -> Vec<u8> {
        let segment = |kind: u8, body: &[u8]| {
            let mut s = vec![0xff, kind];
            s.extend(((body.len() + 2) as u16).to_be_bytes());
            s.extend(body);
            s
        };
        let mut out = vec![0xff, 0xd8];
        out.extend(segment(0xe0, b"JFIF"));
        if let Some(m) = mark {
            out.extend(segment(0xeb, m));
        }
        out.extend(segment(0xdb, b"table"));
        out.extend(segment(0xda, b"scan"));
        out.extend(pixels);
        out
    }

    #[test]
    fn marque_de_provenance_ignoree() {
        assert_eq!(print_of(&jpeg(b"acte", None)), print_of(&jpeg(b"acte", Some(b"provenance"))));
        assert_eq!(print_of(&jpeg(b"acte", Some(b"a"))), print_of(&jpeg(b"acte", Some(b"b"))));
        assert_ne!(print_of(&jpeg(b"acte", None)), print_of(&jpeg(b"autre", None)));
        // tout autre segment compte
        let mut other = jpeg(b"acte", None);
        other[7] = b'X';
        assert_ne!(print_of(&jpeg(b"acte", None)), print_of(&other));
        // fichiers qui ne sont pas des JPEG, ou coupés : comparés tels quels, sans planter
        assert_ne!(print_of(b"texte"), print_of(b"Texte"));
        let full = jpeg(b"acte", Some(b"provenance"));
        for n in 0..full.len() {
            print_of(&full[..n]);
        }
        assert_eq!(print_of(&[0xff, 0xd8, 0xff, 0xeb, 0, 0]), print_of(&[0xff, 0xd8, 0xff, 0xeb, 0, 0]));
    }

    #[test]
    fn textes_reunis_sans_repeter() {
        assert_eq!(join_texts("Un\nDeux", "un\n\nTrois").as_deref(), Some("Un\nDeux\n\nTrois"));
        assert_eq!(join_texts("Un\nDeux", "Deux"), None);
        assert_eq!(join_texts("", "Un"), Some("Un".into()));
        assert_eq!(join_texts("Un", ""), None);
    }

    #[test]
    fn copies_reunies_sans_perdre_de_lien_puis_annulation() {
        let dir = tempfile::tempdir().unwrap();
        let mut c = Connection::open_in_memory().unwrap();
        init(&c).unwrap();
        let t = create_tree(&c, "Test").unwrap().id;
        let who = |n: &str| create_person(&c, &t, Person { first_names: n.into(), last_name: "Rossi".into(), ..Default::default() }).unwrap().id;
        let (anna, luca, elio) = (who("Anna"), who("Luca"), who("Elio"));
        let doc = |title: &str, bytes: &[u8], persons: &[&String]| {
            let new = NewDocument {
                tree_id: t.clone(),
                file_name: "acte.jpg".into(),
                mime_type: "image/jpeg".into(),
                title: title.into(),
                kind: "acte".into(),
                description: String::new(),
                doc_date: String::new(),
                person_ids: persons.iter().map(|p| p.to_string()).collect(),
            };
            add_document(&c, dir.path(), new, bytes).unwrap().id
        };
        let first = doc("Mariage", &jpeg(b"page 1", None), &[&anna, &luca]);
        let copy = doc("Mariage", &jpeg(b"page 1", Some(b"provenance")), &[&luca, &elio]);
        let baptism = doc("Baptême", &jpeg(b"page 1", None), &[&elio]);
        let other = doc("Mariage", &jpeg(b"page 2", None), &[]);
        c.execute("update documents set created_at = '2020' where id = ?1", [&first]).unwrap();
        c.execute("update documents set description = 'Lu', doc_date = '1808' where id = ?1", [&copy]).unwrap();
        c.execute("update persons set photo_document_id = ?1 where id = ?2", [&copy, &elio]).unwrap();
        let src = sources::create_source(&c, &t, Source { title: "Registre".into(), kind: "autre".into(), ..Default::default() }).unwrap();
        sources::create_citation(&c, Citation { source_id: src.id, person_id: elio.clone(), document_id: Some(copy.clone()), event: "general".into(), ..Default::default() }).unwrap();
        reading::save(&c, &t, &first, "Claude", &"L'an mil".into()).unwrap();
        reading::save(&c, &t, &copy, "Claude", &"L'an mil".into()).unwrap();
        reading::save(&c, &t, &copy, "Claude", &"L'an mille".into()).unwrap();

        let found = find(&c, dir.path(), &t).unwrap();
        assert_eq!(found, vec![DuplicateDocument { title: "Mariage".into(), keep: first.clone(), extra: vec![copy.clone()] }]);

        let (n, change) = history::record(&mut c, "Réunir", "local", |c| merge_all(c, dir.path(), &t)).unwrap();
        assert_eq!(n, 1);
        let data = load_tree(&c, &t).unwrap();
        let mut ids: Vec<&String> = data.documents.iter().map(|d| &d.id).collect();
        ids.sort();
        let mut want = vec![&first, &baptism, &other];
        want.sort();
        assert_eq!(ids, want);
        let mut linked: Vec<&String> = data.document_persons.iter().filter(|l| l.document_id == first).map(|l| &l.person_id).collect();
        linked.sort();
        let mut all = vec![&anna, &luca, &elio];
        all.sort();
        assert_eq!(linked, all);
        assert_eq!(data.persons.iter().find(|p| p.id == elio).unwrap().photo_document_id.as_ref(), Some(&first));
        assert_eq!(sources::load(&c, &t).unwrap().citations[0].document_id.as_ref(), Some(&first));
        assert_eq!(reading::list(&c, &first).unwrap().len(), 2);
        let kept = data.documents.iter().find(|d| d.id == first).unwrap();
        assert_eq!((kept.description.as_str(), kept.doc_date.as_str()), ("Lu", "1808"));
        assert!(find(&c, dir.path(), &t).unwrap().is_empty());

        history::undo(&mut c, &t, &[change.unwrap().id], "Annuler").unwrap();
        let data = load_tree(&c, &t).unwrap();
        assert_eq!((data.documents.len(), data.document_persons.len()), (4, 5));
        assert_eq!(data.persons.iter().find(|p| p.id == elio).unwrap().photo_document_id.as_ref(), Some(&copy));
        assert_eq!(reading::list(&c, &copy).unwrap().len(), 2);
    }
}
