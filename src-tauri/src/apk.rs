//! Nouvelle version sur Android : le module de mises à jour de Tauri ne fonctionne que sur ordinateur.
//! Sur téléphone, on lit la dernière version publiée sur GitHub (les brouillons n'y apparaissent pas)
//! et, si elle est plus récente, on propose de télécharger son APK dans le navigateur du téléphone.
//! Voir docs/MISES-A-JOUR.md.

use serde::{Deserialize, Serialize};

const LATEST: &str = "https://api.github.com/repos/rmonteil/genealogy/releases/latest";
/// Seuls les fichiers des versions de ce dépôt peuvent être ouverts.
pub const DOWNLOAD_PREFIX: &str = "https://github.com/rmonteil/genealogy/releases/download/";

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
}

#[derive(Serialize, Debug, PartialEq)]
pub struct ApkUpdate {
    pub version: String,
    pub url: String,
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

#[cfg(test)]
mod tests {
    use super::*;

    fn release(tag: &str, assets: &[(&str, &str)]) -> Release {
        Release {
            tag_name: tag.into(),
            assets: assets
                .iter()
                .map(|(n, u)| Asset { name: (*n).into(), browser_download_url: (*u).into() })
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
        assert_eq!(pick(r, "0.3.0"), Some(ApkUpdate { version: "0.4.0".into(), url }));
    }

    #[test]
    fn rien_si_a_jour_ou_sans_apk() {
        let url = format!("{DOWNLOAD_PREFIX}v0.4.0/Arbre-de-famille-0.4.0.apk");
        assert_eq!(pick(release("v0.4.0", &[("a.apk", &url)]), "0.4.0"), None);
        assert_eq!(pick(release("v0.4.0", &[("a.AppImage", "x")]), "0.3.0"), None);
        // un fichier hors des versions du dépôt n'est jamais proposé
        assert_eq!(pick(release("v0.4.0", &[("a.apk", "https://exemple.com/a.apk")]), "0.3.0"), None);
    }
}
