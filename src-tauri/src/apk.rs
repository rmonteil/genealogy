//! Nouvelle version sur Android : le module de mises à jour de Tauri ne fonctionne que sur ordinateur.
//! Sur téléphone, on lit la dernière version publiée sur GitHub (les brouillons n'y apparaissent pas)
//! et, si elle est plus récente, on télécharge son APK dans le cache de l'application, on vérifie qu'il est
//! entier, puis on ouvre l'installation d'Android (PartagePlugin.kt). Android refuse lui-même un APK signé par
//! une autre clé.
//! Voir docs/MISES-A-JOUR.md.

use crate::db::{err, Res};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::path::{Path, PathBuf};
use std::time::Duration;
use tokio::io::AsyncWriteExt;

const LATEST: &str = "https://api.github.com/repos/rmonteil/genealogy/releases/latest";
/// Seuls les fichiers des versions de ce dépôt peuvent être téléchargés.
const DOWNLOAD_PREFIX: &str = "https://github.com/rmonteil/genealogy/releases/download/";

pub fn check_origin(url: &str) -> Res<()> {
    if url.starts_with(DOWNLOAD_PREFIX) && url.ends_with(".apk") {
        return Ok(());
    }
    Err("Ce fichier ne vient pas des versions de l’application.".into())
}

#[derive(Deserialize)]
struct Release {
    tag_name: String,
    #[serde(default)]
    assets: Vec<Asset>,
}

#[derive(Deserialize)]
struct Asset {
    name: String,
    browser_download_url: String,
    #[serde(default)]
    size: u64,
    /// « sha256:… », calculé par GitHub
    #[serde(default)]
    digest: Option<String>,
}

#[derive(Serialize, Deserialize, Debug, PartialEq)]
pub struct ApkUpdate {
    pub version: String,
    pub url: String,
    pub size: u64,
    pub sha256: Option<String>,
}

/// « v0.4.0 » ou « 0.4.0 » → [0, 4, 0]. None si ce n'est pas un numéro de version.
fn parse(version: &str) -> Option<Vec<u64>> {
    let v = version.trim().trim_start_matches('v');
    let v = v.split(['-', '+']).next()?;
    v.split('.').map(|n| n.parse().ok()).collect()
}

/// Vrai si `candidate` est plus récente que `current`.
fn newer(candidate: &str, current: &str) -> bool {
    match (parse(candidate), parse(current)) {
        (Some(a), Some(b)) => a > b,
        _ => false,
    }
}

/// La mise à jour à proposer, d'après la réponse de GitHub : None si l'application est à jour
/// ou si la version publiée n'a pas d'APK.
fn pick(release: Release, current: &str) -> Option<ApkUpdate> {
    if !newer(&release.tag_name, current) {
        return None;
    }
    let apk = release
        .assets
        .into_iter()
        .find(|a| a.name.ends_with(".apk") && a.browser_download_url.starts_with(DOWNLOAD_PREFIX))?;
    Some(ApkUpdate {
        version: release.tag_name.trim_start_matches('v').to_string(),
        url: apk.browser_download_url,
        size: apk.size,
        sha256: apk.digest.and_then(|d| d.strip_prefix("sha256:").map(str::to_lowercase)),
    })
}

pub async fn check(current: &str) -> Result<Option<ApkUpdate>, String> {
    let offline = || "Impossible de vérifier les mises à jour. Vérifiez la connexion à Internet.".to_string();
    let resp = crate::places::client()
        .get(LATEST)
        .header("Accept", "application/vnd.github+json")
        .send()
        .await
        .map_err(|_| offline())?;
    if resp.status() == reqwest::StatusCode::NOT_FOUND {
        return Ok(None); // aucune version publiée
    }
    if matches!(resp.status().as_u16(), 403 | 429) {
        // GitHub compte les demandes par adresse Internet, souvent partagée sur le réseau mobile
        return Err("GitHub reçoit trop de demandes en ce moment. Réessayez dans une heure, ou en Wi-Fi.".into());
    }
    if !resp.status().is_success() {
        return Err(offline());
    }
    let release: Release = resp.json().await.map_err(|_| offline())?;
    Ok(pick(release, current))
}

/// Dossier des mises à jour téléchargées, dans le cache de l'application.
fn folder(cache_dir: &Path) -> PathBuf {
    cache_dir.join("mise-a-jour")
}

/// Une fois l'application à jour, l'APK téléchargé (près de 80 Mo) ne sert plus.
pub fn forget(cache_dir: &Path) {
    let _ = std::fs::remove_dir_all(folder(cache_dir));
}

/// Vrai si le fichier est entier : bonne taille et, quand GitHub la donne, bonne empreinte.
fn complete(path: &Path, update: &ApkUpdate) -> bool {
    let Ok(mut file) = std::fs::File::open(path) else { return false };
    if update.size > 0 && file.metadata().map_or(true, |m| m.len() != update.size) {
        return false;
    }
    let Some(expected) = &update.sha256 else { return update.size > 0 };
    let mut hash = Sha256::new();
    let mut buffer = vec![0; 1 << 16];
    loop {
        match std::io::Read::read(&mut file, &mut buffer) {
            Ok(0) => break,
            Ok(n) => hash.update(&buffer[..n]),
            Err(_) => return false,
        }
    }
    hash.finalize().iter().map(|b| format!("{b:02x}")).collect::<String>() == *expected
}

/// Sans rien recevoir pendant ce délai, le téléchargement est abandonné.
const SILENCE: Duration = Duration::from_secs(30);

/// Télécharge l'APK et rend son chemin. S'il est déjà là, entier (installation remise à plus tard, ou
/// application relancée après l'autorisation d'installer), il n'est pas téléchargé une seconde fois.
/// `progress` reçoit le pourcentage, à chaque changement.
pub async fn download(cache_dir: &Path, update: &ApkUpdate, progress: impl Fn(u8)) -> Res<PathBuf> {
    let interrupted = || "Le téléchargement s’est interrompu. Vérifiez la connexion à Internet.".to_string();
    let dir = folder(cache_dir);
    let path = dir.join("Arbre-de-famille.apk");
    if complete(&path, update) {
        return Ok(path);
    }
    forget(cache_dir);
    tokio::fs::create_dir_all(&dir).await.map_err(err)?;

    let request = crate::places::client().get(&update.url).timeout(Duration::from_secs(3600)).send();
    let mut resp = tokio::time::timeout(SILENCE, request).await.map_err(|_| interrupted())?.map_err(|_| interrupted())?;
    if !resp.status().is_success() {
        return Err(interrupted());
    }
    let total = resp.content_length().unwrap_or(update.size);
    let mut file = tokio::fs::File::create(&path).await.map_err(err)?;
    let (mut done, mut shown) = (0u64, None);
    while let Some(chunk) = tokio::time::timeout(SILENCE, resp.chunk()).await.map_err(|_| interrupted())?.map_err(|_| interrupted())? {
        file.write_all(&chunk).await.map_err(|e| format!("Le fichier n’a pas pu être enregistré. Reste-t-il de la place sur le téléphone ? ({e})"))?;
        done += chunk.len() as u64;
        let percent = (done * 100).checked_div(total).map(|p| p.min(100) as u8);
        if let Some(p) = percent.filter(|_| percent != shown) {
            progress(p);
            shown = percent;
        }
    }
    file.flush().await.map_err(err)?;
    drop(file);
    if !complete(&path, update) {
        forget(cache_dir);
        return Err("Le fichier téléchargé est incomplet ou abîmé. Réessayez.".into());
    }
    Ok(path)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn release(tag: &str, assets: &[(&str, &str)]) -> Release {
        Release {
            tag_name: tag.into(),
            assets: assets
                .iter()
                .map(|(n, u)| Asset { name: (*n).into(), browser_download_url: (*u).into(), size: 3, digest: Some("sha256:AB".into()) })
                .collect(),
        }
    }

    #[test]
    fn compare_les_versions() {
        assert!(newer("v0.4.0", "0.3.0"));
        assert!(newer("0.10.0", "0.9.9"));
        assert!(newer("1.0.0", "0.99.0"));
        assert!(!newer("v0.3.0", "0.3.0"));
        assert!(!newer("v0.2.5", "0.3.0"));
        assert!(!newer("pas-une-version", "0.3.0"));
        assert!(newer("v0.4.0-beta", "0.3.0"));
    }

    #[test]
    fn propose_l_apk_d_une_version_plus_recente() {
        let url = format!("{DOWNLOAD_PREFIX}v0.4.0/Arbre-de-famille-0.4.0.apk");
        let r = release("v0.4.0", &[("latest.json", "x"), ("Arbre-de-famille-0.4.0.apk", &url)]);
        assert_eq!(pick(r, "0.3.0"), Some(ApkUpdate { version: "0.4.0".into(), url, size: 3, sha256: Some("ab".into()) }));
    }

    #[test]
    fn rien_si_a_jour_ou_sans_apk() {
        let url = format!("{DOWNLOAD_PREFIX}v0.4.0/Arbre-de-famille-0.4.0.apk");
        assert_eq!(pick(release("v0.4.0", &[("a.apk", &url)]), "0.4.0"), None);
        assert_eq!(pick(release("v0.4.0", &[("a.AppImage", "x")]), "0.3.0"), None);
        // un fichier hors des versions du dépôt n'est jamais proposé
        assert_eq!(pick(release("v0.4.0", &[("a.apk", "https://exemple.com/a.apk")]), "0.3.0"), None);
    }

    /// Sert `body` une fois, en annonçant `announced` octets, et rend l'adresse.
    fn serve(body: &'static [u8], announced: usize) -> String {
        use std::io::{Read, Write};
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let url = format!("http://{}/a.apk", listener.local_addr().unwrap());
        std::thread::spawn(move || {
            let (mut s, _) = listener.accept().unwrap();
            let _ = s.read(&mut [0; 2048]);
            let _ = write!(s, "HTTP/1.1 200 OK\r\nContent-Length: {announced}\r\nConnection: close\r\n\r\n");
            let _ = s.write_all(body);
        });
        url
    }

    /// Empreinte de « bonjour ».
    const HASH: &str = "2cb4b1431b84ec15d35ed83bb927e27e8967d75f4bcd9cc4b25c8d879ae23e18";

    fn update(url: String) -> ApkUpdate {
        ApkUpdate { version: "9.0.0".into(), url, size: 7, sha256: Some(HASH.into()) }
    }

    #[tokio::test]
    async fn telecharge_une_seule_fois_puis_oublie() {
        let cache = tempfile::tempdir().unwrap();
        let last = std::sync::atomic::AtomicU8::new(0);
        let up = update(serve(b"bonjour", 7));
        let path = download(cache.path(), &up, |p| last.store(p, std::sync::atomic::Ordering::Relaxed)).await.unwrap();
        assert_eq!(std::fs::read(&path).unwrap(), b"bonjour");
        assert_eq!(last.into_inner(), 100);
        // le serveur ne répond qu'une fois : la seconde demande se sert du fichier gardé
        assert_eq!(download(cache.path(), &up, |_| panic!("déjà téléchargé")).await.unwrap(), path);
        forget(cache.path());
        assert!(!path.exists());
    }

    #[tokio::test]
    async fn refuse_un_fichier_abime_ou_coupe() {
        let cache = tempfile::tempdir().unwrap();
        for url in [serve(b"bonsoir", 7), serve(b"bon", 7)] {
            assert!(download(cache.path(), &update(url), |_| {}).await.is_err());
            assert!(!complete(&folder(cache.path()).join("Arbre-de-famille.apk"), &update(String::new())));
        }
    }
}
