//! Fichiers des documents, rangés dans `<dossier de données>/documents/<id de l'arbre>/<uuid>.<ext>`.

use crate::db::{self, err, new_id, now, Document, Res};
use rusqlite::Connection;
use serde::Deserialize;
use std::path::{Component, Path, PathBuf};

/// Chemin absolu d'un document, en refusant tout chemin qui sortirait du dossier.
pub fn resolve(docs_dir: &Path, storage_path: &str) -> Option<PathBuf> {
    let rel = Path::new(storage_path);
    if storage_path.is_empty() || !rel.components().all(|c| matches!(c, Component::Normal(_))) {
        return None;
    }
    Some(docs_dir.join(rel))
}

pub fn clean_ext(ext: &str) -> String {
    let e: String = ext
        .chars()
        .filter(|c| c.is_ascii_alphanumeric())
        .take(8)
        .collect::<String>()
        .to_lowercase();
    if e.is_empty() {
        "bin".into()
    } else {
        e
    }
}

pub fn mime_from_ext(path: &str) -> &'static str {
    match path.rsplit('.').next().unwrap_or("").to_lowercase().as_str() {
        "jpg" | "jpeg" => "image/jpeg",
        "png" => "image/png",
        "gif" => "image/gif",
        "webp" => "image/webp",
        "avif" => "image/avif",
        "bmp" => "image/bmp",
        "svg" => "image/svg+xml",
        "tif" | "tiff" => "image/tiff",
        "pdf" => "application/pdf",
        "txt" => "text/plain; charset=utf-8",
        "md" => "text/markdown; charset=utf-8",
        "mp3" => "audio/mpeg",
        "mp4" => "video/mp4",
        _ => "application/octet-stream",
    }
}

#[derive(Deserialize, Debug)]
pub struct NewDocument {
    pub tree_id: String,
    pub file_name: String,
    pub mime_type: String,
    pub title: String,
    pub kind: String,
    #[serde(default)]
    pub description: String,
    #[serde(default)]
    pub doc_date: String,
    #[serde(default)]
    pub person_ids: Vec<String>,
}

pub const MAX_SIZE: usize = 200 * 1024 * 1024;

pub fn add_document(conn: &Connection, docs_dir: &Path, meta: NewDocument, bytes: &[u8]) -> Res<Document> {
    if bytes.len() > MAX_SIZE {
        return Err("Ce fichier est trop gros (200 Mo au maximum).".into());
    }
    let id = new_id();
    let ext = meta
        .file_name
        .rsplit_once('.')
        .map(|(_, e)| clean_ext(e))
        .unwrap_or_else(|| "bin".into());
    let storage_path = format!("{}/{id}.{ext}", meta.tree_id);
    let target = resolve(docs_dir, &storage_path).ok_or("Arbre invalide.")?;
    std::fs::create_dir_all(target.parent().unwrap()).map_err(err)?;
    std::fs::write(&target, bytes).map_err(err)?;

    let title = if meta.title.trim().is_empty() {
        meta.file_name
            .rsplit_once('.')
            .map(|(n, _)| n)
            .unwrap_or(&meta.file_name)
            .to_string()
    } else {
        meta.title.trim().to_string()
    };
    let doc = Document {
        id,
        tree_id: meta.tree_id.clone(),
        title,
        kind: meta.kind,
        description: meta.description,
        doc_date: meta.doc_date,
        mime_type: if meta.mime_type.is_empty() {
            mime_from_ext(&storage_path).into()
        } else {
            meta.mime_type
        },
        storage_path,
        size_bytes: bytes.len() as i64,
        created_at: now(),
    };
    let saved = (|| {
        db::insert_document(conn, &doc)?;
        for p in &meta.person_ids {
            db::link_document(conn, &meta.tree_id, &doc.id, p)?;
        }
        Ok::<_, String>(())
    })();
    if let Err(e) = saved {
        let _ = std::fs::remove_file(&target);
        let _ = conn.execute("delete from documents where id = ?1", [&doc.id]);
        return Err(e);
    }
    Ok(doc)
}

pub fn remove_file(docs_dir: &Path, storage_path: &str) {
    if let Some(p) = resolve(docs_dir, storage_path) {
        let _ = std::fs::remove_file(p);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn chemins_surs() {
        let d = Path::new("/donnees");
        assert!(resolve(d, "arbre/a.jpg").is_some());
        assert!(resolve(d, "../secret").is_none());
        assert!(resolve(d, "/etc/passwd").is_none());
        assert!(resolve(d, "").is_none());
        assert_eq!(clean_ext("JPG"), "jpg");
        assert_eq!(clean_ext("../x"), "x");
    }
}
