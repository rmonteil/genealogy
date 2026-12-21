//! Fichiers choisis par l'utilisateur dans les fenêtres « Enregistrer » et « Ouvrir ».
//!
//! Sur ordinateur, ce sont des chemins ordinaires. Sur Android, ce sont des adresses
//! `content://…` qu'on ne peut ni ouvrir ni écrire avec `std::fs` : on passe alors par un
//! fichier temporaire, recopié vers (ou depuis) l'adresse par le module fs de Tauri.

use crate::db::{err, new_id, Res};
use std::path::{Path, PathBuf};
use tauri::{AppHandle, Manager};
use tauri_plugin_fs::{FilePath, FsExt, OpenOptions};

/// Vrai pour une adresse (content://, file://…) plutôt qu'un chemin de fichier.
/// Une lettre de lecteur Windows (« C:\… ») n'est pas une adresse.
pub fn is_uri(s: &str) -> bool {
    match s.split_once("://") {
        Some((scheme, _)) => scheme.len() > 1 && scheme.chars().all(|c| c.is_ascii_alphanumeric() || "+.-".contains(c)),
        None => false,
    }
}

fn temp_path(app: &AppHandle, ext: &str) -> Res<PathBuf> {
    let dir = app.path().app_cache_dir().map_err(err)?.join("transferts");
    std::fs::create_dir_all(&dir).map_err(err)?;
    Ok(dir.join(format!("{}.{ext}", new_id())))
}

fn open_uri(app: &AppHandle, uri: &str, write: bool) -> Res<std::fs::File> {
    let path: FilePath = uri.parse().map_err(|_| "Adresse de fichier invalide.".to_string())?;
    let mut opts = OpenOptions::new();
    if write {
        opts.read(false).write(true).create(true).truncate(true);
    }
    app.fs().open(path, opts).map_err(err)
}

/// Écrit le fichier choisi `dest` : `write` reçoit un chemin ordinaire où écrire.
pub fn write_to<T>(app: &AppHandle, dest: &str, write: impl FnOnce(&Path) -> Res<T>) -> Res<T> {
    if !is_uri(dest) {
        return write(Path::new(dest));
    }
    let tmp = temp_path(app, "tmp")?;
    let result = write(&tmp).and_then(|value| {
        let mut src = std::fs::File::open(&tmp).map_err(err)?;
        let mut out = open_uri(app, dest, true)?;
        std::io::copy(&mut src, &mut out).map_err(err)?;
        out.sync_all().ok();
        Ok(value)
    });
    let _ = std::fs::remove_file(&tmp);
    result
}

/// Lit le fichier à importer `src` : `read` reçoit un chemin ordinaire, avec la bonne extension.
/// Une adresse Android ne dit ni le nom ni le type du fichier : on les déduit du contenu
/// (une archive .zip commence par « PK »), et l'arbre GEDCOM s'appellera « Arbre importé ».
pub fn read_import<T>(app: &AppHandle, src: &str, read: impl FnOnce(&Path) -> Res<T>) -> Res<T> {
    if !is_uri(src) {
        return read(Path::new(src));
    }
    let dir = app.path().app_cache_dir().map_err(err)?.join("transferts").join(new_id());
    std::fs::create_dir_all(&dir).map_err(err)?;
    let result = (|| {
        let raw = dir.join("fichier");
        let mut input = open_uri(app, src, false)?;
        let mut out = std::fs::File::create(&raw).map_err(err)?;
        std::io::copy(&mut input, &mut out).map_err(err)?;
        drop(out);
        let mut head = [0u8; 4];
        let n = std::io::Read::read(&mut std::fs::File::open(&raw).map_err(err)?, &mut head).map_err(err)?;
        let name = if head[..n].starts_with(b"PK") { "Sauvegarde.zip" } else { "Arbre importé.ged" };
        let named = dir.join(name);
        std::fs::rename(&raw, &named).map_err(err)?;
        read(&named)
    })();
    let _ = std::fs::remove_dir_all(&dir);
    result
}

#[cfg(test)]
mod tests {
    use super::is_uri;

    #[test]
    fn uris() {
        assert!(is_uri("content://com.android.providers.downloads.documents/document/12"));
        assert!(is_uri("file:///tmp/a.zip"));
        assert!(!is_uri("/home/robin/sauvegarde.zip"));
        assert!(!is_uri(r"C:\Users\robin\sauvegarde.zip"));
        assert!(!is_uri("C://Users/robin"));
    }
}
