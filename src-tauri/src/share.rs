//! Menu « Partager » d'Android : envoie un fichier par e-mail, messages, Drive…
//! Le côté Android est dans gen/android/…/PartagePlugin.kt. Sur ordinateur, ce menu n'existe pas :
//! on enregistre le fichier et on montre son dossier.

use crate::db::{err, Res};
use std::path::{Path, PathBuf};
use tauri::AppHandle;

/// Chemin du fichier à partager, dans le cache. Le dossier est vidé à chaque partage : l'autre
/// application a besoin du fichier après notre réponse, on ne peut pas l'effacer tout de suite.
pub fn prepare_path(cache_dir: &Path, file_name: &str) -> Res<PathBuf> {
    let name = Path::new(file_name)
        .file_name()
        .filter(|n| *n == file_name)
        .ok_or("Nom de fichier invalide.")?;
    let dir = cache_dir.join("partage");
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).map_err(err)?;
    Ok(dir.join(name))
}

#[cfg(target_os = "android")]
mod android {
    use super::*;
    use tauri::plugin::{Builder, PluginHandle, TauriPlugin};
    use tauri::{Manager, Wry};

    struct Sheet(PluginHandle<Wry>);

    pub fn init() -> TauriPlugin<Wry> {
        Builder::new("partage")
            .setup(|app, api| {
                let handle = api.register_android_plugin("fr.robinmonteil.genealogie", "PartagePlugin")?;
                app.manage(Sheet(handle));
                Ok(())
            })
            .build()
    }

    pub fn share_file(app: &AppHandle, path: &Path, title: &str) -> Res<()> {
        let mime = match path.extension().and_then(|e| e.to_str()) {
            Some("zip") => "application/zip",
            Some("pdf") => "application/pdf",
            _ => "application/octet-stream",
        };
        let args = serde_json::json!({
            "path": path.to_string_lossy(),
            "mime": mime,
            "title": title,
        });
        app.state::<Sheet>().0.run_mobile_plugin::<()>("partager", args).map_err(err)
    }

    /// Ouvre l'installation d'Android sur un APK du cache (voir apk.rs).
    pub fn install_apk(app: &AppHandle, path: &Path) -> Res<()> {
        let args = serde_json::json!({ "path": path.to_string_lossy() });
        app.state::<Sheet>().0.run_mobile_plugin::<()>("installer", args).map_err(err)
    }
}

#[cfg(target_os = "android")]
pub use android::{init, install_apk, share_file};

#[cfg(not(target_os = "android"))]
pub fn share_file(_app: &AppHandle, _path: &Path, _title: &str) -> Res<()> {
    Err("Le menu « Partager » n’existe que sur téléphone.".into())
}

#[cfg(not(target_os = "android"))]
pub fn install_apk(_app: &AppHandle, _path: &Path) -> Res<()> {
    Err("Cette installation n’existe que sur téléphone.".into())
}

#[cfg(test)]
mod tests {
    use super::prepare_path;

    #[test]
    fn dossier_vide_a_chaque_partage() {
        let cache = tempfile::tempdir().unwrap();
        let a = prepare_path(cache.path(), "a.zip").unwrap();
        std::fs::write(&a, b"x").unwrap();
        let b = prepare_path(cache.path(), "Ancêtres d’Enzo.ged").unwrap();
        assert!(!a.exists() && b.parent().unwrap().is_dir());
        assert!(prepare_path(cache.path(), "../base.sqlite3").is_err());
        assert!(prepare_path(cache.path(), "").is_err());
    }
}
