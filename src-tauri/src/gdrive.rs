//! Synchronisation par Google Drive, sans serveur à nous.
//!
//! On garde exactement le principe de la synchronisation par dossier partagé (`sync.rs`) :
//! l'arbre synchronisé a un dossier sur l'ordinateur (`<données>/google-drive/<arbre>/`), et
//! ce module le tient à l'identique d'un dossier de Google Drive :
//!
//! - [`Drive::pull`] télécharge ce que les autres ordinateurs y ont déposé ;
//! - [`Drive::push`] envoie ce que cet ordinateur a écrit dans sa copie locale.
//!
//! Comme chaque ordinateur n'écrit que dans son propre sous-dossier et que les documents ne
//! changent jamais une fois déposés, il n'y a jamais deux versions d'un même fichier à concilier.
//!
//! Connexion : OAuth 2 de Google pour applications de bureau (navigateur du système, adresse de
//! retour `http://127.0.0.1:<port>`, PKCE), droit `drive.file` : l'application ne voit que les
//! fichiers qu'elle a créés elle-même dans le Drive de la personne, rien d'autre. Le jeton reste
//! sur l'ordinateur (`google-drive.json` dans le dossier de données). Voir docs/PARTAGE.md.

use crate::db::{err, Res};
use base64::Engine;
use reqwest::{StatusCode, Url};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::collections::{BTreeMap, HashMap};
use std::path::{Component, Path, PathBuf};
use std::time::Duration;
use tokio::io::{AsyncReadExt, AsyncWriteExt};

const AUTH_URL: &str = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN_URL: &str = "https://oauth2.googleapis.com/token";
const REVOKE_URL: &str = "https://oauth2.googleapis.com/revoke";
const API: &str = "https://www.googleapis.com/drive/v3";
const UPLOAD: &str = "https://www.googleapis.com/upload/drive/v3";
const SCOPE: &str = "https://www.googleapis.com/auth/drive.file";
const FOLDER_MIME: &str = "application/vnd.google-apps.folder";

const ACCOUNT_FILE: &str = "google-drive.json";
/// État de la copie locale (identifiants Drive des fichiers déjà échangés), dans le dossier de l'arbre.
pub const STATE_FILE: &str = ".google-drive.json";
/// Dossier de Google Drive qui contient les arbres partagés par l'application.
const ROOT_NAME: &str = "Arbre de famille";

const OFFLINE: &str = "Impossible de joindre Google Drive. Vérifiez la connexion à Internet.";
const RECONNECT: &str = "La connexion à Google Drive a expiré : reconnectez-vous (Réglages › Sauvegarde et partage).";

// ---------------------------------------------------------------------
// Identifiants de l'application auprès de Google
// ---------------------------------------------------------------------

/// Identifiant et « secret » du client OAuth « Application de bureau » créé dans la console
/// Google Cloud. Ils sont donnés à la compilation (secrets GitHub `GOOGLE_CLIENT_ID` et
/// `GOOGLE_CLIENT_SECRET`), ou au lancement pour essayer (`GENEALOGIE_GOOGLE_CLIENT_ID`,
/// `GENEALOGIE_GOOGLE_CLIENT_SECRET`). Pour une application de bureau, Google précise que ce
/// « secret » n'en est pas un : il est lisible dans tout programme installé.
fn client() -> Option<(String, String)> {
    let get = |run: &str, build: Option<&'static str>| {
        std::env::var(run).ok().or(build.map(str::to_string)).filter(|s| !s.trim().is_empty())
    };
    let id = get("GENEALOGIE_GOOGLE_CLIENT_ID", option_env!("GOOGLE_CLIENT_ID"))?;
    let secret = get("GENEALOGIE_GOOGLE_CLIENT_SECRET", option_env!("GOOGLE_CLIENT_SECRET")).unwrap_or_default();
    Some((id.trim().to_string(), secret.trim().to_string()))
}

/// Google Drive est-il proposé dans cette version de l'application ?
pub fn available() -> bool {
    client().is_some()
}

fn http() -> &'static reqwest::Client {
    crate::places::client()
}

// ---------------------------------------------------------------------
// Compte Google
// ---------------------------------------------------------------------

#[derive(Serialize, Deserialize, Debug, Clone)]
struct Account {
    email: String,
    name: String,
    refresh_token: String,
    #[serde(default)]
    access_token: String,
    /// secondes depuis 1970
    #[serde(default)]
    expires_at: i64,
}

/// Ce que l'interface a besoin de savoir (pas les jetons).
#[derive(Serialize, Debug, Clone)]
pub struct AccountInfo {
    pub email: String,
    pub name: String,
}

fn now_secs() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0)
}

fn load_account(dir: &Path) -> Option<Account> {
    serde_json::from_str(&std::fs::read_to_string(dir.join(ACCOUNT_FILE)).ok()?).ok()
}

fn save_account(dir: &Path, a: &Account) -> Res<()> {
    let path = dir.join(ACCOUNT_FILE);
    std::fs::write(&path, serde_json::to_vec_pretty(a).map_err(err)?)
        .map_err(|e| format!("Impossible d’enregistrer la connexion à Google Drive : {e}"))?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o600));
    }
    Ok(())
}

pub fn account(dir: &Path) -> Option<AccountInfo> {
    load_account(dir).map(|a| AccountInfo { email: a.email, name: a.name })
}

/// Se déconnecter : le jeton est révoqué chez Google (si Internet répond) et effacé ici.
pub async fn disconnect(dir: &Path) {
    if let Some(a) = load_account(dir) {
        let _ = http()
            .post(REVOKE_URL)
            .form(&[("token", a.refresh_token.as_str())])
            .send()
            .await;
    }
    let _ = std::fs::remove_file(dir.join(ACCOUNT_FILE));
}

fn b64url(bytes: &[u8]) -> String {
    base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(bytes)
}

/// Code aléatoire de 64 caractères [0-9a-f], assez long pour PKCE (43 à 128 caractères).
fn random_code() -> String {
    format!("{}{}", uuid::Uuid::new_v4().simple(), uuid::Uuid::new_v4().simple())
}

/// Adresse de la page de connexion Google.
fn auth_url(client_id: &str, redirect: &str, challenge: &str, state: &str) -> Res<Url> {
    Url::parse_with_params(
        AUTH_URL,
        &[
            ("client_id", client_id),
            ("redirect_uri", redirect),
            ("response_type", "code"),
            ("scope", SCOPE),
            ("code_challenge", challenge),
            ("code_challenge_method", "S256"),
            ("state", state),
            ("access_type", "offline"),
            ("prompt", "consent"),
        ],
    )
    .map_err(err)
}

const PAGE_OK: &str = "Connexion réussie. Vous pouvez fermer cette page et revenir dans l’application Arbre de famille.";
const PAGE_NO: &str = "La connexion n’a pas été faite. Vous pouvez fermer cette page et revenir dans l’application Arbre de famille.";

fn page(text: &str) -> String {
    let body = format!(
        "<!doctype html><html lang=\"fr\"><meta charset=\"utf-8\"><title>Arbre de famille</title>\
         <body style=\"font:20px/1.5 system-ui,sans-serif;max-width:36em;margin:4em auto;padding:0 1em\"><p>{text}</p></body></html>"
    );
    format!(
        "HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
        body.len()
    )
}

/// Lit `?code=…&state=…` (ou `?error=…`) dans la première ligne d'une requête HTTP.
fn parse_callback(request: &str) -> Option<HashMap<String, String>> {
    let target = request.lines().next()?.split_whitespace().nth(1)?;
    let url = Url::parse(&format!("http://127.0.0.1{target}")).ok()?;
    let q: HashMap<String, String> = url.query_pairs().into_owned().collect();
    (q.contains_key("code") || q.contains_key("error")).then_some(q)
}

/// Connexion : ouvre la page de Google dans le navigateur (`open`), attend le retour sur
/// `http://127.0.0.1:<port>` (5 minutes au plus), puis échange le code contre les jetons.
pub async fn connect(dir: &Path, open: impl FnOnce(&str) -> Res<()>) -> Res<AccountInfo> {
    let (client_id, secret) = client().ok_or("Google Drive n’est pas disponible dans cette version de l’application.")?;
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.map_err(err)?;
    let redirect = format!("http://127.0.0.1:{}", listener.local_addr().map_err(err)?.port());
    let verifier = random_code();
    let state = random_code();
    let challenge = b64url(&Sha256::digest(verifier.as_bytes()));
    open(auth_url(&client_id, &redirect, &challenge, &state)?.as_str())?;

    let wait = async {
        loop {
            let (mut sock, _) = listener.accept().await.map_err(err)?;
            let mut buf = vec![0u8; 8192];
            let n = tokio::time::timeout(Duration::from_secs(10), sock.read(&mut buf))
                .await
                .unwrap_or(Ok(0))
                .unwrap_or(0);
            let req = String::from_utf8_lossy(&buf[..n]).to_string();
            match parse_callback(&req) {
                // le navigateur demande aussi /favicon.ico… : on l'ignore
                None => {
                    let _ = sock.write_all(b"HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\nConnection: close\r\n\r\n").await;
                }
                Some(q) if q.get("state") != Some(&state) => {
                    let _ = sock.write_all(page(PAGE_NO).as_bytes()).await;
                }
                Some(q) => {
                    let ok = q.contains_key("code");
                    let _ = sock.write_all(page(if ok { PAGE_OK } else { PAGE_NO }).as_bytes()).await;
                    let _ = sock.shutdown().await;
                    return match q.get("code") {
                        Some(code) => Ok::<String, String>(code.clone()),
                        None => Err("Connexion à Google annulée.".into()),
                    };
                }
            }
        }
    };
    let code = tokio::time::timeout(Duration::from_secs(300), wait)
        .await
        .map_err(|_| "Pas de réponse de Google après 5 minutes : recommencez la connexion.".to_string())??;

    let resp = http()
        .post(TOKEN_URL)
        .form(&[
            ("code", code.as_str()),
            ("client_id", &client_id),
            ("client_secret", &secret),
            ("redirect_uri", &redirect),
            ("grant_type", "authorization_code"),
            ("code_verifier", &verifier),
        ])
        .send()
        .await
        .map_err(|_| OFFLINE.to_string())?;
    let body: Value = resp.json().await.map_err(|_| OFFLINE.to_string())?;
    let access = body.get("access_token").and_then(Value::as_str).ok_or("Google a refusé la connexion.")?;
    let refresh = body
        .get("refresh_token")
        .and_then(Value::as_str)
        .ok_or("Google n’a pas donné d’accès durable : recommencez la connexion.")?;
    let expires = body.get("expires_in").and_then(Value::as_i64).unwrap_or(3600);
    let mut account = Account {
        email: String::new(),
        name: String::new(),
        refresh_token: refresh.into(),
        access_token: access.into(),
        expires_at: now_secs() + expires - 60,
    };
    let about: Value = Drive::new(account.access_token.clone())
        .get_json(&format!("{API}/about"), &[("fields", "user(displayName,emailAddress)")])
        .await?;
    account.email = about["user"]["emailAddress"].as_str().unwrap_or_default().into();
    account.name = about["user"]["displayName"].as_str().unwrap_or_default().into();
    save_account(dir, &account)?;
    Ok(AccountInfo { email: account.email, name: account.name })
}

// ---------------------------------------------------------------------
// Accès à Drive
// ---------------------------------------------------------------------

pub struct Drive {
    token: String,
    /// adresses de l'API (remplacées par un faux Drive dans les tests)
    api: String,
    upload: String,
}

#[derive(Deserialize, Debug, Clone)]
#[serde(rename_all = "camelCase")]
struct RemoteFile {
    id: String,
    name: String,
    #[serde(default)]
    mime_type: String,
    #[serde(default)]
    md5_checksum: Option<String>,
    #[serde(default)]
    parents: Vec<String>,
    #[serde(default)]
    app_properties: HashMap<String, String>,
}

impl RemoteFile {
    fn is_folder(&self) -> bool {
        self.mime_type == FOLDER_MIME
    }
}

/// Arbre partagé sur Google Drive, que cet ordinateur peut rejoindre.
#[derive(Serialize, Debug, Clone)]
pub struct SharedTree {
    pub folder_id: String,
    pub tree_id: String,
    pub name: String,
}

/// Échappe une valeur dans une requête de recherche Drive (`'…'`).
fn q(s: &str) -> String {
    s.replace('\\', "\\\\").replace('\'', "\\'")
}

impl Drive {
    fn new(token: String) -> Drive {
        Drive { token, api: API.into(), upload: UPLOAD.into() }
    }

    /// Ouvre l'accès avec le compte enregistré, en renouvelant le jeton s'il a expiré.
    pub async fn open(dir: &Path) -> Res<Drive> {
        let (client_id, secret) = client().ok_or("Google Drive n’est pas disponible dans cette version de l’application.")?;
        let mut a = load_account(dir).ok_or("Connectez-vous d’abord à Google Drive.")?;
        if a.access_token.is_empty() || a.expires_at <= now_secs() {
            let resp = http()
                .post(TOKEN_URL)
                .form(&[
                    ("client_id", client_id.as_str()),
                    ("client_secret", &secret),
                    ("refresh_token", &a.refresh_token),
                    ("grant_type", "refresh_token"),
                ])
                .send()
                .await
                .map_err(|_| OFFLINE.to_string())?;
            let status = resp.status();
            let body: Value = resp.json().await.unwrap_or(Value::Null);
            if status == StatusCode::BAD_REQUEST || status == StatusCode::UNAUTHORIZED {
                return Err(RECONNECT.into());
            }
            let token = body.get("access_token").and_then(Value::as_str).ok_or(OFFLINE)?;
            a.access_token = token.into();
            a.expires_at = now_secs() + body.get("expires_in").and_then(Value::as_i64).unwrap_or(3600) - 60;
            save_account(dir, &a)?;
        }
        Ok(Drive::new(a.access_token))
    }

    async fn check(resp: reqwest::Response) -> Res<reqwest::Response> {
        let s = resp.status();
        if s.is_success() {
            return Ok(resp);
        }
        if s == StatusCode::UNAUTHORIZED {
            return Err(RECONNECT.into());
        }
        let body = resp.text().await.unwrap_or_default();
        if s == StatusCode::FORBIDDEN && body.contains("storageQuotaExceeded") {
            return Err("Votre Google Drive est plein : libérez de la place pour continuer la synchronisation.".into());
        }
        Err(format!("Google Drive a répondu {s}. Réessayez plus tard."))
    }

    async fn get_json(&self, url: &str, query: &[(&str, &str)]) -> Res<Value> {
        let resp = http().get(url).bearer_auth(&self.token).query(query).send().await.map_err(|_| OFFLINE.to_string())?;
        Self::check(resp).await?.json().await.map_err(|_| OFFLINE.to_string())
    }

    /// Tous les fichiers qui répondent à la recherche `query` (pages de 1000).
    async fn list(&self, query: &str) -> Res<Vec<RemoteFile>> {
        let mut out = Vec::new();
        let mut page_token = String::new();
        loop {
            let mut params = vec![
                ("q", query),
                ("pageSize", "1000"),
                ("spaces", "drive"),
                ("fields", "nextPageToken,files(id,name,mimeType,md5Checksum,parents,appProperties)"),
            ];
            if !page_token.is_empty() {
                params.push(("pageToken", &page_token));
            }
            let v = self.get_json(&format!("{}/files", self.api), &params).await?;
            let files: Vec<RemoteFile> = serde_json::from_value(v["files"].clone()).unwrap_or_default();
            out.extend(files);
            match v.get("nextPageToken").and_then(Value::as_str) {
                Some(t) => page_token = t.to_string(),
                None => return Ok(out),
            }
        }
    }

    async fn download(&self, id: &str) -> Res<Vec<u8>> {
        let resp = http()
            .get(format!("{}/files/{id}", self.api))
            .query(&[("alt", "media")])
            .bearer_auth(&self.token)
            .timeout(Duration::from_secs(600))
            .send()
            .await
            .map_err(|_| OFFLINE.to_string())?;
        Ok(Self::check(resp).await?.bytes().await.map_err(|_| OFFLINE.to_string())?.to_vec())
    }

    async fn create_folder(&self, name: &str, parent: Option<&str>, props: Value) -> Res<String> {
        let mut meta = json!({ "name": name, "mimeType": FOLDER_MIME, "appProperties": props });
        if let Some(p) = parent {
            meta["parents"] = json!([p]);
        }
        let resp = http()
            .post(format!("{}/files", self.api))
            .query(&[("fields", "id")])
            .bearer_auth(&self.token)
            .json(&meta)
            .send()
            .await
            .map_err(|_| OFFLINE.to_string())?;
        let v: Value = Self::check(resp).await?.json().await.map_err(|_| OFFLINE.to_string())?;
        v["id"].as_str().map(str::to_string).ok_or_else(|| OFFLINE.to_string())
    }

    /// Envoi « reprenable » : création (`existing` = None) ou remplacement du contenu.
    async fn upload(&self, existing: Option<&str>, meta: Value, bytes: Vec<u8>) -> Res<RemoteFile> {
        let start = match existing {
            Some(id) => http().patch(format!("{}/files/{id}", self.upload)),
            None => http().post(format!("{}/files", self.upload)),
        };
        let resp = start
            .query(&[("uploadType", "resumable"), ("fields", "id,name,md5Checksum")])
            .bearer_auth(&self.token)
            .header("X-Upload-Content-Type", "application/octet-stream")
            .header("X-Upload-Content-Length", bytes.len().to_string())
            .json(&meta)
            .send()
            .await
            .map_err(|_| OFFLINE.to_string())?;
        let resp = Self::check(resp).await?;
        let session = resp
            .headers()
            .get("location")
            .and_then(|v| v.to_str().ok())
            .ok_or_else(|| OFFLINE.to_string())?
            .to_string();
        let resp = http()
            .put(session)
            .timeout(Duration::from_secs(1800))
            .header("Content-Type", "application/octet-stream")
            .body(bytes)
            .send()
            .await
            .map_err(|_| OFFLINE.to_string())?;
        Self::check(resp).await?.json().await.map_err(|_| OFFLINE.to_string())
    }

    /// Dossier « Arbre de famille » à la racine du Drive (créé au premier partage).
    async fn root_folder(&self) -> Res<String> {
        let found = self
            .list(&format!(
                "appProperties has {{ key='role' and value='racine' }} and mimeType='{FOLDER_MIME}' and trashed=false"
            ))
            .await?;
        if let Some(f) = found.first() {
            return Ok(f.id.clone());
        }
        self.create_folder(ROOT_NAME, None, json!({ "role": "racine" })).await
    }

    /// Crée le dossier Drive d'un arbre partagé. Renvoie son identifiant.
    pub async fn create_tree_folder(&self, tree_id: &str, name: &str) -> Res<String> {
        let root = self.root_folder().await?;
        self.create_folder(name, Some(&root), json!({ "role": "arbre", "arbre": tree_id, "chemin": "" }))
            .await
    }

    /// Arbres partagés sur ce compte Google par l'application (depuis n'importe quel ordinateur).
    pub async fn shared_trees(&self) -> Res<Vec<SharedTree>> {
        let found = self
            .list(&format!(
                "appProperties has {{ key='role' and value='arbre' }} and mimeType='{FOLDER_MIME}' and trashed=false"
            ))
            .await?;
        let mut out: Vec<SharedTree> = found
            .into_iter()
            .filter_map(|f| {
                Some(SharedTree {
                    tree_id: f.app_properties.get("arbre")?.clone(),
                    folder_id: f.id,
                    name: f.name,
                })
            })
            .collect();
        out.sort_by_key(|t| t.name.to_lowercase());
        Ok(out)
    }

    /// Fichiers et dossiers d'un arbre, avec leur chemin relatif au dossier de l'arbre.
    async fn tree_files(&self, m: &Mirror<'_>) -> Res<(BTreeMap<String, String>, Vec<(String, RemoteFile)>)> {
        let all = self
            .list(&format!("appProperties has {{ key='arbre' and value='{}' }} and trashed=false", q(m.tree_id)))
            .await?;
        // chemin des dossiers : donné par leur propriété « chemin » (le dossier de l'arbre : "")
        let mut folders: BTreeMap<String, String> = BTreeMap::new(); // chemin → id
        let mut by_id: HashMap<String, String> = HashMap::new(); // id → chemin
        folders.insert(String::new(), m.folder_id.to_string());
        by_id.insert(m.folder_id.to_string(), String::new());
        for f in all.iter().filter(|f| f.is_folder() && f.id != m.folder_id) {
            // un autre dossier racine (l'arbre partagé deux fois) n'a pas de chemin : ignoré
            let Some(path) = f.app_properties.get("chemin").filter(|p| safe_rel(p).is_some()) else { continue };
            folders.entry(path.clone()).or_insert_with(|| f.id.clone());
            by_id.insert(f.id.clone(), path.clone());
        }
        let mut files = Vec::new();
        for f in all.into_iter().filter(|f| !f.is_folder()) {
            let Some(dir) = f.parents.iter().find_map(|p| by_id.get(p)) else { continue };
            let path = if dir.is_empty() { f.name.clone() } else { format!("{dir}/{}", f.name) };
            if safe_rel(&path).is_some() && !f.name.ends_with(".partiel") && f.name != STATE_FILE {
                files.push((path, f));
            }
        }
        Ok((folders, files))
    }

    /// Télécharge dans la copie locale ce que les autres ordinateurs ont déposé.
    pub async fn pull(&self, m: &Mirror<'_>) -> Res<usize> {
        let mut st = MirrorState::load(m.cache);
        let (folders, files) = self.tree_files(m).await?;
        st.folders.extend(folders);
        let own = format!("appareils/{}/", m.own_device);
        let mut n = 0;
        for (path, f) in files {
            let local = m.cache.join(&path);
            let known = st.files.get(&path);
            let mine = !m.own_device.is_empty() && (path.starts_with(&own) || path == format!("lieux/{}.json", m.own_device));
            let need = if mine || path.starts_with("documents/") {
                // nos fichiers font foi ; les documents ne changent jamais
                !local.exists()
            } else {
                !local.exists() || known.map_or(true, |k| k.md5 != f.md5_checksum || k.id != f.id)
            };
            if !need {
                if known.is_none() {
                    st.files.insert(path, Known { id: f.id, md5: f.md5_checksum, stamp: stamp(&local) });
                }
                continue;
            }
            let bytes = self.download(&f.id).await?;
            write_atomic(&local, &bytes)?;
            st.files.insert(path, Known { id: f.id, md5: f.md5_checksum, stamp: stamp(&local) });
            st.save(m.cache)?;
            n += 1;
        }
        st.save(m.cache)?;
        Ok(n)
    }

    /// Envoie ce que cet ordinateur a écrit dans la copie locale depuis le dernier envoi.
    pub async fn push(&self, m: &Mirror<'_>) -> Res<usize> {
        let mut st = MirrorState::load(m.cache);
        st.folders.insert(String::new(), m.folder_id.to_string());
        let mut n = 0;
        for path in local_files(m.cache) {
            let local = m.cache.join(&path);
            let now = stamp(&local);
            let known = st.files.get(&path).cloned();
            if known.as_ref().is_some_and(|k| k.stamp == now) {
                continue;
            }
            let (dir, name) = match path.rsplit_once('/') {
                Some((d, n)) => (d.to_string(), n.to_string()),
                None => (String::new(), path.clone()),
            };
            let parent = self.ensure_folder(m, &mut st, &dir).await?;
            let bytes = std::fs::read(&local).map_err(err)?;
            let meta = match &known {
                Some(_) => json!({}),
                None => json!({ "name": name, "parents": [parent], "appProperties": { "arbre": m.tree_id } }),
            };
            let up = self.upload(known.as_ref().map(|k| k.id.as_str()), meta, bytes).await?;
            st.files.insert(path, Known { id: up.id, md5: up.md5_checksum, stamp: now });
            st.save(m.cache)?;
            n += 1;
        }
        Ok(n)
    }

    async fn ensure_folder(&self, m: &Mirror<'_>, st: &mut MirrorState, dir: &str) -> Res<String> {
        if let Some(id) = st.folders.get(dir) {
            return Ok(id.clone());
        }
        let (parent_dir, name) = dir.rsplit_once('/').unwrap_or(("", dir));
        let parent = Box::pin(self.ensure_folder(m, st, parent_dir)).await?;
        let id = self
            .create_folder(name, Some(&parent), json!({ "arbre": m.tree_id, "chemin": dir }))
            .await?;
        st.folders.insert(dir.to_string(), id.clone());
        st.save(m.cache)?;
        Ok(id)
    }
}

/// Un arbre synchronisé par Google Drive : son dossier Drive et sa copie locale.
pub struct Mirror<'a> {
    pub tree_id: &'a str,
    pub folder_id: &'a str,
    pub cache: &'a Path,
    /// identifiant de cet ordinateur dans `appareils/` (vide avant de rejoindre)
    pub own_device: &'a str,
}

/// Dossier local d'un arbre synchronisé par Google Drive.
pub fn cache_dir(data_dir: &Path, tree_id: &str) -> PathBuf {
    data_dir.join("google-drive").join(tree_id)
}

#[derive(Serialize, Deserialize, Debug, Clone, PartialEq)]
struct Known {
    id: String,
    md5: Option<String>,
    /// taille et date de modification du fichier local quand il a été échangé
    stamp: (u64, u128),
}

#[derive(Serialize, Deserialize, Debug, Default)]
struct MirrorState {
    /// chemin → identifiant Drive
    folders: BTreeMap<String, String>,
    files: BTreeMap<String, Known>,
}

impl MirrorState {
    fn load(cache: &Path) -> MirrorState {
        std::fs::read_to_string(cache.join(STATE_FILE))
            .ok()
            .and_then(|s| serde_json::from_str(&s).ok())
            .unwrap_or_default()
    }

    fn save(&self, cache: &Path) -> Res<()> {
        write_atomic(&cache.join(STATE_FILE), &serde_json::to_vec(self).map_err(err)?)
    }
}

fn stamp(path: &Path) -> (u64, u128) {
    std::fs::metadata(path)
        .map(|m| {
            let t = m
                .modified()
                .ok()
                .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
                .map(|d| d.as_nanos())
                .unwrap_or(0);
            (m.len(), t)
        })
        .unwrap_or((0, 0))
}

fn write_atomic(path: &Path, bytes: &[u8]) -> Res<()> {
    if let Some(dir) = path.parent() {
        std::fs::create_dir_all(dir).map_err(err)?;
    }
    let tmp = path.with_file_name(format!(
        "{}.partiel",
        path.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_default()
    ));
    std::fs::write(&tmp, bytes).map_err(err)?;
    std::fs::rename(&tmp, path).map_err(err)
}

/// Chemin relatif sûr (pas de `..`, pas de chemin absolu), avec des `/`.
fn safe_rel(path: &str) -> Option<PathBuf> {
    let p = Path::new(path);
    if path.is_empty() || path.contains('\\') || !p.components().all(|c| matches!(c, Component::Normal(_))) {
        return None;
    }
    Some(p.to_path_buf())
}

/// Fichiers de la copie locale à envoyer (chemins relatifs avec des `/`).
fn local_files(cache: &Path) -> Vec<String> {
    let mut out = Vec::new();
    let mut stack = vec![(cache.to_path_buf(), String::new())];
    while let Some((dir, rel)) = stack.pop() {
        let Ok(entries) = std::fs::read_dir(&dir) else { continue };
        for e in entries.flatten() {
            let name = e.file_name().to_string_lossy().to_string();
            let path = if rel.is_empty() { name.clone() } else { format!("{rel}/{name}") };
            let Ok(ft) = e.file_type() else { continue };
            if ft.is_dir() {
                stack.push((e.path(), path));
            } else if ft.is_file() && name != STATE_FILE && !name.ends_with(".partiel") {
                out.push(path);
            }
        }
    }
    // synchro.json en dernier : un arbre n'apparaît aux autres qu'une fois complet
    out.sort_by_key(|p| (p == "synchro.json", p.clone()));
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn callback() {
        let q = parse_callback("GET /?state=abc&code=4%2F0Ab HTTP/1.1\r\nHost: x\r\n\r\n").unwrap();
        assert_eq!(q["code"], "4/0Ab");
        assert_eq!(q["state"], "abc");
        assert!(parse_callback("GET /favicon.ico HTTP/1.1\r\n").is_none());
        assert_eq!(parse_callback("GET /?error=access_denied&state=s HTTP/1.1").unwrap()["error"], "access_denied");
    }

    #[test]
    fn pkce_and_url() {
        // exemple de la RFC 7636, annexe B
        let c = b64url(&Sha256::digest(b"dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk"));
        assert_eq!(c, "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM");
        assert_eq!(random_code().len(), 64);
        let u = auth_url("id.apps.googleusercontent.com", "http://127.0.0.1:5000", "ch", "st").unwrap();
        let s = u.as_str();
        assert!(s.contains("scope=https%3A%2F%2Fwww.googleapis.com%2Fauth%2Fdrive.file"));
        assert!(s.contains("redirect_uri=http%3A%2F%2F127.0.0.1%3A5000"));
        assert!(s.contains("code_challenge_method=S256"));
    }

    #[test]
    fn paths() {
        assert!(safe_rel("appareils/a/b.json").is_some());
        assert!(safe_rel("../x").is_none());
        assert!(safe_rel("/etc/passwd").is_none());
        assert!(safe_rel("a\\..\\b").is_none());
        assert!(safe_rel("").is_none());
        assert_eq!(q("l'arbre"), "l\\'arbre");
    }

    #[test]
    fn local_listing() {
        let d = tempfile::tempdir().unwrap();
        write_atomic(&d.path().join("synchro.json"), b"{}").unwrap();
        write_atomic(&d.path().join("base.json"), b"{}").unwrap();
        write_atomic(&d.path().join("appareils/x/appareil.json"), b"{}").unwrap();
        std::fs::write(d.path().join("appareils/x/e.json.partiel"), b"").unwrap();
        MirrorState::default().save(d.path()).unwrap();
        assert_eq!(local_files(d.path()), ["appareils/x/appareil.json", "base.json", "synchro.json"]);
    }

    // ---------- Faux Google Drive (juste ce que le module utilise) ----------

    #[derive(Clone, Default)]
    struct FakeFile {
        name: String,
        mime: String,
        parents: Vec<String>,
        props: HashMap<String, String>,
        content: Vec<u8>,
    }

    type Store = std::sync::Arc<std::sync::Mutex<(HashMap<String, FakeFile>, u32)>>;

    fn fake_json(f: &FakeFile, id: &str) -> Value {
        json!({ "id": id, "name": f.name, "mimeType": f.mime, "parents": f.parents,
                "appProperties": f.props, "md5Checksum": format!("{}-{}", f.content.len(), f.content.iter().map(|b| *b as u32).sum::<u32>()) })
    }

    fn fake_handle(store: &Store, method: &str, target: &str, body: &[u8], port: u16) -> (u16, Vec<(String, String)>, Vec<u8>) {
        let url = Url::parse(&format!("http://x{target}")).unwrap();
        let path = url.path().to_string();
        let query: HashMap<String, String> = url.query_pairs().into_owned().collect();
        let mut g = store.lock().unwrap();
        let ok = |v: Value| (200, vec![], serde_json::to_vec(&v).unwrap());
        match (method, path.as_str()) {
            ("GET", "/api/files") => {
                let re = regex::Regex::new(r"appProperties has \{ key='(\w+)' and value='([^']*)' \}").unwrap();
                let c = re.captures(&query["q"]).unwrap();
                let (k, v) = (c[1].to_string(), c[2].to_string());
                let folders_only = query["q"].contains("mimeType=");
                let files: Vec<Value> = g
                    .0
                    .iter()
                    .filter(|(_, f)| f.props.get(&k) == Some(&v) && (!folders_only || f.mime == FOLDER_MIME))
                    .map(|(id, f)| fake_json(f, id))
                    .collect();
                ok(json!({ "files": files }))
            }
            ("POST", "/api/files") => {
                let m: Value = serde_json::from_slice(body).unwrap();
                g.1 += 1;
                let id = format!("f{}", g.1);
                let f = FakeFile {
                    name: m["name"].as_str().unwrap().into(),
                    mime: m["mimeType"].as_str().unwrap_or("").into(),
                    parents: serde_json::from_value(m["parents"].clone()).unwrap_or_default(),
                    props: serde_json::from_value(m["appProperties"].clone()).unwrap_or_default(),
                    content: vec![],
                };
                g.0.insert(id.clone(), f);
                ok(json!({ "id": id }))
            }
            ("GET", p) if p.starts_with("/api/files/") => (200, vec![], g.0[&p[11..]].content.clone()),
            ("POST", "/upload/files") | ("PATCH", _) => {
                let id = if method == "POST" {
                    let m: Value = serde_json::from_slice(body).unwrap();
                    g.1 += 1;
                    let id = format!("f{}", g.1);
                    g.0.insert(
                        id.clone(),
                        FakeFile {
                            name: m["name"].as_str().unwrap().into(),
                            parents: serde_json::from_value(m["parents"].clone()).unwrap(),
                            props: serde_json::from_value(m["appProperties"].clone()).unwrap(),
                            ..Default::default()
                        },
                    );
                    id
                } else {
                    path["/upload/files/".len()..].to_string()
                };
                (200, vec![("Location".into(), format!("http://127.0.0.1:{port}/session/{id}"))], vec![])
            }
            ("PUT", p) if p.starts_with("/session/") => {
                let id = &p[9..];
                let f = g.0.get_mut(id).unwrap();
                f.content = body.to_vec();
                let v = fake_json(f, id);
                ok(v)
            }
            _ => (404, vec![], vec![]),
        }
    }

    async fn fake_drive() -> (Store, u16) {
        let store: Store = Default::default();
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let port = listener.local_addr().unwrap().port();
        let st = store.clone();
        tokio::spawn(async move {
            loop {
                let (mut sock, _) = listener.accept().await.unwrap();
                let st = st.clone();
                tokio::spawn(async move {
                    let mut buf = Vec::new();
                    let mut chunk = [0u8; 65536];
                    let (head_end, len) = loop {
                        let n = sock.read(&mut chunk).await.unwrap();
                        if n == 0 {
                            return;
                        }
                        buf.extend_from_slice(&chunk[..n]);
                        if let Some(i) = buf.windows(4).position(|w| w == b"\r\n\r\n") {
                            let head = String::from_utf8_lossy(&buf[..i]).to_lowercase();
                            let len = head
                                .lines()
                                .find_map(|l| l.strip_prefix("content-length:").map(|v| v.trim().parse::<usize>().unwrap()))
                                .unwrap_or(0);
                            break (i + 4, len);
                        }
                    };
                    while buf.len() < head_end + len {
                        let n = sock.read(&mut chunk).await.unwrap();
                        buf.extend_from_slice(&chunk[..n]);
                    }
                    let head = String::from_utf8_lossy(&buf[..head_end]).to_string();
                    let mut first = head.lines().next().unwrap().split_whitespace();
                    let (method, target) = (first.next().unwrap().to_string(), first.next().unwrap().to_string());
                    let (code, headers, body) = fake_handle(&st, &method, &target, &buf[head_end..head_end + len], port);
                    let mut out = format!("HTTP/1.1 {code} X\r\nContent-Length: {}\r\nConnection: close\r\n", body.len());
                    for (k, v) in headers {
                        out.push_str(&format!("{k}: {v}\r\n"));
                    }
                    out.push_str("\r\n");
                    sock.write_all(out.as_bytes()).await.unwrap();
                    sock.write_all(&body).await.unwrap();
                    let _ = sock.shutdown().await;
                });
            }
        });
        (store, port)
    }

    /// Deux ordinateurs synchronisés par (un faux) Google Drive : partage, rejoindre, envoyer, recevoir.
    #[tokio::test(flavor = "multi_thread")]
    async fn two_computers_through_drive() {
        use crate::{db, history, sync};
        let (store, port) = fake_drive().await;
        let drive = Drive {
            token: "t".into(),
            api: format!("http://127.0.0.1:{port}/api"),
            upload: format!("http://127.0.0.1:{port}/upload"),
        };
        let (data_a, data_b) = (tempfile::tempdir().unwrap(), tempfile::tempdir().unwrap());
        let (docs_a, docs_b) = (data_a.path().join("documents"), data_b.path().join("documents"));
        let mut a = rusqlite::Connection::open_in_memory().unwrap();
        let mut b = rusqlite::Connection::open_in_memory().unwrap();
        db::init(&a).unwrap();
        db::init(&b).unwrap();

        // A partage un arbre qui a un document
        let tree = db::create_tree(&a, "L'arbre de Jean").unwrap();
        let p = db::create_person(&a, &tree.id, db::Person { first_names: "Jean".into(), ..Default::default() }).unwrap();
        let sp = format!("{}/acte.jpg", tree.id);
        std::fs::create_dir_all(docs_a.join(&tree.id)).unwrap();
        std::fs::write(docs_a.join(&sp), b"jpg").unwrap();
        a.execute(
            "insert into documents (id, tree_id, title, storage_path, created_at) values ('d1', ?1, 'Acte', ?2, '')",
            rusqlite::params![tree.id, sp],
        )
        .unwrap();
        let folder_id = drive.create_tree_folder(&tree.id, "L'arbre de Jean").await.unwrap();
        let cache_a = cache_dir(data_a.path(), &tree.id);
        let la = sync::share_into(&a, &docs_a, &tree.id, &cache_a, "Salon").unwrap();
        sync::set_remote(&a, &tree.id, Some(&format!("gdrive:{folder_id}"))).unwrap();
        assert_eq!(sync::link(&a, &tree.id).unwrap().unwrap().drive_folder(), Some(folder_id.as_str()));
        let ma = Mirror { tree_id: &tree.id, folder_id: &folder_id, cache: &cache_a, own_device: &la.device_id };
        assert_eq!(drive.push(&ma).await.unwrap(), 4); // synchro, base, appareil, document
        assert_eq!(drive.push(&ma).await.unwrap(), 0); // rien de nouveau
        assert_eq!(drive.pull(&ma).await.unwrap(), 0); // ce sont nos fichiers
        {
            let g = store.lock().unwrap();
            assert!(g.0.values().any(|f| f.name == "Arbre de famille" && f.mime == FOLDER_MIME));
            assert!(g.0.values().any(|f| f.name == "acte.jpg" && f.content == b"jpg"));
        }

        // B (même compte Google) voit l'arbre et le rejoint
        let trees = drive.shared_trees().await.unwrap();
        assert_eq!(trees.len(), 1);
        assert_eq!((trees[0].tree_id.as_str(), trees[0].name.as_str()), (tree.id.as_str(), "L'arbre de Jean"));
        let cache_b = cache_dir(data_b.path(), &tree.id);
        let mb0 = Mirror { tree_id: &tree.id, folder_id: &folder_id, cache: &cache_b, own_device: "" };
        assert_eq!(drive.pull(&mb0).await.unwrap(), 4);
        let tb = sync::join(&mut b, &docs_b, &cache_b, "Bureau").unwrap();
        assert_eq!(tb.id, tree.id);
        assert!(docs_b.join(&sp).exists());
        let lb = sync::link(&b, &tree.id).unwrap().unwrap();
        let mb = Mirror { tree_id: &tree.id, folder_id: &folder_id, cache: &cache_b, own_device: &lb.device_id };
        assert_eq!(drive.push(&mb).await.unwrap(), 1); // appareil.json de B

        // A modifie : envoi dans la copie locale puis sur Drive ; B reçoit (aperçu d'abord)
        // (la date d'appareil.json est à la seconde près : sans cette attente, il serait réécrit à l'identique)
        tokio::time::sleep(std::time::Duration::from_millis(1100)).await;
        history::record(&mut a, "Fiche", "local", |c| {
            db::update_person(c, &p.id, json!({ "first_names": "Jean-Pierre" }).as_object().unwrap())
        })
        .unwrap();
        assert_eq!(sync::send(&a, &docs_a, &tree.id).unwrap(), 1);
        assert_eq!(drive.push(&ma).await.unwrap(), 2); // la modification et appareil.json (date mise à jour)
        assert_eq!(drive.pull(&ma).await.unwrap(), 1); // A découvre l'ordinateur de B
        assert_eq!(sync::status(&a, &tree.id).unwrap().devices, ["Bureau"]);
        assert_eq!(drive.pull(&mb).await.unwrap(), 2); // la modification, et appareil.json de A réécrit
        let inc = sync::incoming(&mut b, &tree.id).unwrap();
        assert_eq!(inc.entries.len(), 1);
        let uids: Vec<String> = inc.entries.iter().map(|e| e.uid.clone()).collect();
        sync::receive(&mut b, &docs_b, &tree.id, &uids).unwrap().unwrap();
        let name: String = b.query_row("select first_names from persons where id = ?1", [&p.id], |r| r.get(0)).unwrap();
        assert_eq!(name, "Jean-Pierre");
    }
}
