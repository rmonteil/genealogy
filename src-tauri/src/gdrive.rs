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
//!
//! Sur Android, Google n'accepte pas ce retour par `127.0.0.1` : ce sont les services Google du
//! téléphone qui demandent l'accord et donnent les jetons (`google_android.rs`). Rien d'autre ne change.

use crate::db::{err, Res};
#[cfg(any(not(target_os = "android"), test))]
use base64::Engine;
use reqwest::StatusCode;
#[cfg(any(not(target_os = "android"), test))]
use reqwest::Url;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
#[cfg(any(not(target_os = "android"), test))]
use sha2::{Digest, Sha256};
use std::collections::{BTreeMap, HashMap};
use std::path::{Component, Path, PathBuf};
use futures_util::stream::{self, StreamExt};
use std::time::Duration;
#[cfg(any(not(target_os = "android"), test))]
use tokio::io::{AsyncReadExt, AsyncWriteExt};

#[cfg(not(target_os = "android"))]
const AUTH_URL: &str = "https://accounts.google.com/o/oauth2/v2/auth";
#[cfg(not(target_os = "android"))]
const TOKEN_URL: &str = "https://oauth2.googleapis.com/token";
#[cfg(not(target_os = "android"))]
const REVOKE_URL: &str = "https://oauth2.googleapis.com/revoke";
const API: &str = "https://www.googleapis.com/drive/v3";
const UPLOAD: &str = "https://www.googleapis.com/upload/drive/v3";
#[cfg(not(target_os = "android"))]
const SCOPE: &str = "https://www.googleapis.com/auth/drive.file";
const FOLDER_MIME: &str = "application/vnd.google-apps.folder";

const ACCOUNT_FILE: &str = "google-drive.json";
/// État de la copie locale (identifiants Drive des fichiers déjà échangés), dans le dossier de l'arbre.
pub const STATE_FILE: &str = ".google-drive.json";
/// Dossier de Google Drive qui contient les arbres partagés par l'application.
const ROOT_NAME: &str = "Arbre de famille";

const OFFLINE: &str = "Impossible de joindre Google Drive. Vérifiez la connexion à Internet.";
const NOT_READY: &str = "L’envoi de cet arbre depuis l’autre appareil n’est pas terminé. Laissez l’application ouverte là-bas, puis réessayez.";
const NOT_CONNECTED: &str = "Connectez-vous d’abord à Google Drive.";
pub(crate) const RECONNECT: &str = "La connexion à Google Drive a expiré : reconnectez-vous (Réglages › Synchronisation).";

// ---------------------------------------------------------------------
// Identifiants de l'application auprès de Google
// ---------------------------------------------------------------------

/// Identifiant et « secret » du client OAuth « Application de bureau » créé dans la console
/// Google Cloud. Ils sont donnés à la compilation (secrets GitHub `GOOGLE_CLIENT_ID` et
/// `GOOGLE_CLIENT_SECRET`), ou au lancement pour essayer (`GENEALOGIE_GOOGLE_CLIENT_ID`,
/// `GENEALOGIE_GOOGLE_CLIENT_SECRET`). Pour une application de bureau, Google précise que ce
/// « secret » n'en est pas un : il est lisible dans tout programme installé.
#[cfg(not(target_os = "android"))]
fn client() -> Option<(String, String)> {
    let get = |run: &str, build: Option<&'static str>| {
        std::env::var(run).ok().or(build.map(str::to_string)).filter(|s| !s.trim().is_empty())
    };
    let id = get("GENEALOGIE_GOOGLE_CLIENT_ID", option_env!("GOOGLE_CLIENT_ID"))?;
    let secret = get("GENEALOGIE_GOOGLE_CLIENT_SECRET", option_env!("GOOGLE_CLIENT_SECRET")).unwrap_or_default();
    Some((id.trim().to_string(), secret.trim().to_string()))
}

/// Google Drive est-il proposé dans cette version de l'application ?
#[cfg(not(target_os = "android"))]
pub fn available() -> bool {
    client().is_some()
}

/// Sur Android, l'application est reconnue par son nom et sa signature : pas d'identifiant à fournir.
#[cfg(target_os = "android")]
pub fn available() -> bool {
    true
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

#[cfg(not(target_os = "android"))]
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
#[cfg(not(target_os = "android"))]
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

/// Sur Android, oublier le compte suffit (le prochain « Se connecter » redemande lequel). Révoquer
/// l'accord couperait aussi l'ordinateur : Google le donne à l'application entière.
#[cfg(target_os = "android")]
pub async fn disconnect(dir: &Path) {
    let _ = std::fs::remove_file(dir.join(ACCOUNT_FILE));
}

#[cfg(any(not(target_os = "android"), test))]
fn b64url(bytes: &[u8]) -> String {
    base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(bytes)
}

#[cfg(not(target_os = "android"))]
/// Code aléatoire de 64 caractères [0-9a-f], assez long pour PKCE (43 à 128 caractères).
fn random_code() -> String {
    format!("{}{}", uuid::Uuid::new_v4().simple(), uuid::Uuid::new_v4().simple())
}

#[cfg(not(target_os = "android"))]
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

#[cfg(not(target_os = "android"))]
const PAGE_OK: &str = "Connexion réussie. Vous pouvez fermer cette page et revenir dans l’application Arbre de famille.";
#[cfg(not(target_os = "android"))]
const PAGE_NO: &str = "La connexion n’a pas été faite. Vous pouvez fermer cette page et revenir dans l’application Arbre de famille.";

#[cfg(not(target_os = "android"))]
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

#[cfg(not(target_os = "android"))]
/// Lit `?code=…&state=…` (ou `?error=…`) dans la première ligne d'une requête HTTP.
fn parse_callback(request: &str) -> Option<HashMap<String, String>> {
    let target = request.lines().next()?.split_whitespace().nth(1)?;
    let url = Url::parse(&format!("http://127.0.0.1{target}")).ok()?;
    let q: HashMap<String, String> = url.query_pairs().into_owned().collect();
    (q.contains_key("code") || q.contains_key("error")).then_some(q)
}

#[cfg(not(target_os = "android"))]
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
    let account = Account {
        email: String::new(),
        name: String::new(),
        refresh_token: refresh.into(),
        access_token: access.into(),
        expires_at: now_secs() + expires - 60,
    };
    remember(dir, account).await
}

/// Connexion sur Android : la fenêtre de Google propose les comptes du téléphone et demande l'accord.
#[cfg(target_os = "android")]
pub async fn connect(dir: &Path) -> Res<AccountInfo> {
    let token = crate::google_android::authorize(None, true, None).await?;
    let account = Account { email: String::new(), name: String::new(), refresh_token: String::new(), access_token: token, expires_at: 0 };
    remember(dir, account).await
}

/// Demande à Google de quel compte il s'agit, puis l'enregistre.
async fn remember(dir: &Path, mut account: Account) -> Res<AccountInfo> {
    let about: Value = Drive::new(account.access_token.clone(), None)
        .get_json(&format!("{API}/about"), &[("fields", "user(displayName,emailAddress)")])
        .await?;
    account.email = about["user"]["emailAddress"].as_str().unwrap_or_default().into();
    account.name = about["user"]["displayName"].as_str().unwrap_or_default().into();
    if cfg!(target_os = "android") {
        account.access_token.clear(); // les services Google le gardent et le renouvellent eux-mêmes
    }
    save_account(dir, &account)?;
    Ok(AccountInfo { email: account.email, name: account.name })
}

/// Jeton d'accès du compte enregistré. `expired` : le jeton que Google vient de refuser.
#[cfg(target_os = "android")]
async fn access_token(dir: &Path, expired: Option<&str>) -> Res<String> {
    let a = load_account(dir).ok_or(NOT_CONNECTED)?;
    crate::google_android::authorize(Some(&a.email), false, expired).await
}

/// Jeton d'accès du compte enregistré, renouvelé s'il a expiré ou si Google vient de le refuser (`expired`).
#[cfg(not(target_os = "android"))]
async fn access_token(dir: &Path, expired: Option<&str>) -> Res<String> {
    let (client_id, secret) = client().ok_or("Google Drive n’est pas disponible dans cette version de l’application.")?;
    let mut a = load_account(dir).ok_or(NOT_CONNECTED)?;
    if a.access_token.is_empty() || a.expires_at <= now_secs() || expired == Some(a.access_token.as_str()) {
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
    Ok(a.access_token)
}

// ---------------------------------------------------------------------
// Accès à Drive
// ---------------------------------------------------------------------

pub struct Drive {
    token: tokio::sync::RwLock<String>,
    /// dossier de données, pour renouveler le jeton pendant un long échange
    dir: Option<PathBuf>,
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
    /// en octets (Google l'écrit en texte)
    #[serde(default)]
    size: Option<String>,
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

/// Première attente quand Google demande de ralentir ; doublée à chaque fois.
const PAUSE: Duration = Duration::from_secs(1);
/// Fichiers échangés en même temps : un arbre peut avoir des centaines de documents.
const AT_ONCE: usize = 4;

/// Où en est un échange : octets faits, octets en tout.
pub type OnProgress<'a> = &'a (dyn Fn(u64, u64) + Send + Sync);

/// Ce que l'on dit quand Google refuse une demande.
fn refusal(status: StatusCode, body: &str) -> String {
    if status == StatusCode::UNAUTHORIZED {
        return RECONNECT.into();
    }
    if status == StatusCode::FORBIDDEN && body.contains("storageQuotaExceeded") {
        return "Votre Google Drive est plein : libérez de la place pour continuer la synchronisation.".into();
    }
    format!("Google Drive a répondu {status}. Réessayez plus tard.")
}

impl Drive {
    fn new(token: String, dir: Option<PathBuf>) -> Drive {
        Drive { token: token.into(), dir, api: API.into(), upload: UPLOAD.into() }
    }

    /// Ouvre l'accès avec le compte enregistré, en renouvelant le jeton s'il a expiré.
    pub async fn open(dir: &Path) -> Res<Drive> {
        Ok(Drive::new(access_token(dir, None).await?, Some(dir.to_path_buf())))
    }

    /// Envoie une demande à Google. Le premier échange d'un gros arbre peut dépasser l'heure de validité du
    /// jeton : refusé, il est renouvelé une fois. Quand Google demande de ralentir, on attend un peu.
    /// `again` : la demande peut être refaite sans risque après une panne de Google.
    async fn send(&self, again: bool, build: impl Fn() -> reqwest::RequestBuilder) -> Res<reqwest::Response> {
        let mut renewed = false;
        let mut wait = PAUSE;
        loop {
            let token = self.token.read().await.clone();
            let resp = build().bearer_auth(&token).send().await.map_err(|_| OFFLINE.to_string())?;
            let status = resp.status();
            if status.is_success() {
                return Ok(resp);
            }
            if let (StatusCode::UNAUTHORIZED, false, Some(dir)) = (status, renewed, &self.dir) {
                renewed = true;
                let mut current = self.token.write().await;
                if *current == token {
                    *current = access_token(dir, Some(&token)).await?;
                }
                continue;
            }
            let body = resp.text().await.unwrap_or_default();
            let slow_down = status == StatusCode::TOO_MANY_REQUESTS || (status == StatusCode::FORBIDDEN && body.contains("ateLimitExceeded"));
            if (slow_down || (again && status.is_server_error())) && wait < PAUSE * 16 {
                tokio::time::sleep(wait).await;
                wait *= 2;
                continue;
            }
            return Err(refusal(status, &body));
        }
    }

    async fn get_json(&self, url: &str, query: &[(&str, &str)]) -> Res<Value> {
        self.send(true, || http().get(url).query(query)).await?.json().await.map_err(|_| OFFLINE.to_string())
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
                ("fields", "nextPageToken,files(id,name,mimeType,md5Checksum,parents,size,appProperties)"),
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
        let url = format!("{}/files/{id}", self.api);
        let mut tries = 0;
        loop {
            let resp = self.send(true, || http().get(&url).query(&[("alt", "media")]).timeout(Duration::from_secs(600))).await;
            let bytes = match resp {
                Ok(r) => r.bytes().await.map_err(|_| OFFLINE.to_string()),
                Err(e) => Err(e),
            };
            tries += 1;
            match bytes {
                Ok(b) => return Ok(b.to_vec()),
                // réseau mobile qui saute un instant : on insiste un peu
                Err(e) if e == OFFLINE && tries < 3 => tokio::time::sleep(PAUSE * tries).await,
                Err(e) => return Err(e),
            }
        }
    }

    async fn create_folder(&self, name: &str, parent: Option<&str>, props: Value) -> Res<String> {
        let mut meta = json!({ "name": name, "mimeType": FOLDER_MIME, "appProperties": props });
        if let Some(p) = parent {
            meta["parents"] = json!([p]);
        }
        let url = format!("{}/files", self.api);
        let resp = self.send(false, || http().post(&url).query(&[("fields", "id")]).json(&meta)).await?;
        let v: Value = resp.json().await.map_err(|_| OFFLINE.to_string())?;
        v["id"].as_str().map(str::to_string).ok_or_else(|| OFFLINE.to_string())
    }

    /// Envoi « reprenable » : création (`existing` = None) ou remplacement du contenu.
    async fn upload(&self, existing: Option<&str>, meta: Value, bytes: Vec<u8>) -> Res<RemoteFile> {
        let resp = self
            .send(false, || {
                match existing {
                    Some(id) => http().patch(format!("{}/files/{id}", self.upload)),
                    None => http().post(format!("{}/files", self.upload)),
                }
                .query(&[("uploadType", "resumable"), ("fields", "id,name,md5Checksum")])
                .header("X-Upload-Content-Type", "application/octet-stream")
                .header("X-Upload-Content-Length", bytes.len().to_string())
                .json(&meta)
            })
            .await?;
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
        let status = resp.status();
        if !status.is_success() {
            return Err(refusal(status, &resp.text().await.unwrap_or_default()));
        }
        resp.json().await.map_err(|_| OFFLINE.to_string())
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

    /// Télécharge dans la copie locale ce que les autres ordinateurs ont déposé. Interrompu, il reprend
    /// où il en était : chaque fichier reçu est noté.
    pub async fn pull(&self, m: &Mirror<'_>, progress: OnProgress<'_>) -> Res<usize> {
        let mut st = MirrorState::load(m.cache);
        let (folders, files) = self.tree_files(m).await?;
        if m.own_device.is_empty() && !files.iter().any(|(path, _)| path == "synchro.json") {
            return Err(NOT_READY.into()); // synchro.json part en dernier
        }
        st.folders.extend(folders);
        let own = format!("appareils/{}/", m.own_device);
        let mut todo = Vec::new();
        for (path, f) in files {
            let local = m.cache.join(&path);
            let known = st.files.get(&path);
            let mine = !m.own_device.is_empty() && (path.starts_with(&own) || path == format!("lieux/{}.json", m.own_device));
            let need = if m.has_document(&path) {
                false
            } else if mine || path.starts_with("documents/") {
                // nos fichiers font foi ; les documents ne changent jamais
                !local.exists()
            } else {
                !local.exists() || known.map_or(true, |k| k.md5 != f.md5_checksum || k.id != f.id)
            };
            if need {
                todo.push((path, f));
            } else if known.is_none() {
                st.files.insert(path, Known { id: f.id, md5: f.md5_checksum, stamp: stamp(&local) });
            }
        }
        let size = |f: &RemoteFile| f.size.as_ref().and_then(|s| s.parse::<u64>().ok()).unwrap_or(0);
        let total: u64 = todo.iter().map(|(_, f)| size(f)).sum();
        let mut done = 0;
        let mut n = 0;
        if total > 0 {
            progress(0, total);
        }
        let mut arriving = stream::iter(todo)
            .map(|(path, f)| async move {
                let bytes = self.download(&f.id).await?;
                write_atomic(&m.cache.join(&path), &bytes).map_err(|e| format!("Un fichier n’a pas pu être enregistré. Reste-t-il de la place ? ({e})"))?;
                Ok::<_, String>((path, f))
            })
            .buffer_unordered(AT_ONCE);
        while let Some(arrived) = arriving.next().await {
            let (path, f) = arrived?;
            done += size(&f);
            let known = Known { id: f.id, md5: f.md5_checksum, stamp: stamp(&m.cache.join(&path)) };
            st.files.insert(path, known);
            st.save(m.cache)?;
            n += 1;
            progress(done, total);
        }
        st.save(m.cache)?;
        Ok(n)
    }

    /// Envoie ce que cet ordinateur a écrit dans la copie locale depuis le dernier envoi. Les documents
    /// d'abord : une modification n'arrive jamais ailleurs avant la photo qu'elle ajoute.
    pub async fn push(&self, m: &Mirror<'_>, progress: OnProgress<'_>) -> Res<usize> {
        let mut st = MirrorState::load(m.cache);
        st.folders.insert(String::new(), m.folder_id.to_string());
        let (mut documents, mut others) = (Vec::new(), Vec::new());
        let mut total = 0;
        for path in local_files(m.cache) {
            let now = stamp(&m.cache.join(&path));
            let known = st.files.get(&path);
            let document = path.starts_with("documents/");
            // un document déjà envoyé ne change jamais, même si sa copie a été refaite
            if known.is_some_and(|k| document || k.stamp == now) {
                continue;
            }
            total += now.0;
            let known = known.map(|k| k.id.clone());
            if document {
                let parent = self.ensure_folder(m, &mut st, dir_of(&path)).await?;
                documents.push((path, now, known, parent));
            } else {
                others.push((path, now, known));
            }
        }
        if total > 0 {
            progress(0, total);
        }
        let mut done = 0;
        let mut n = 0;
        let mut leaving = stream::iter(documents)
            .map(|(path, now, known, parent)| async move {
                let up = self.upload_file(m, &path, known.as_deref(), &parent).await?;
                Ok::<_, String>((path, now, up))
            })
            .buffer_unordered(AT_ONCE);
        while let Some(sent) = leaving.next().await {
            let (path, now, up) = sent?;
            st.files.insert(path.clone(), Known { id: up.id, md5: up.md5_checksum, stamp: now });
            st.save(m.cache)?;
            if m.light && m.has_document(&path) {
                let _ = std::fs::remove_file(m.cache.join(&path));
            }
            done += now.0;
            n += 1;
            progress(done, total);
        }
        drop(leaving);
        for (path, now, known) in others {
            let parent = self.ensure_folder(m, &mut st, dir_of(&path)).await?;
            let up = self.upload_file(m, &path, known.as_deref(), &parent).await?;
            st.files.insert(path, Known { id: up.id, md5: up.md5_checksum, stamp: now });
            st.save(m.cache)?;
            done += now.0;
            n += 1;
            progress(done, total);
        }
        Ok(n)
    }

    async fn upload_file(&self, m: &Mirror<'_>, path: &str, existing: Option<&str>, parent: &str) -> Res<RemoteFile> {
        let bytes = std::fs::read(m.cache.join(path)).map_err(err)?;
        let name = path.rsplit('/').next().unwrap_or(path);
        let meta = match existing {
            Some(_) => json!({}),
            None => json!({ "name": name, "parents": [parent], "appProperties": { "arbre": m.tree_id } }),
        };
        self.upload(existing, meta, bytes).await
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
    /// documents de l'application : ceux qui y sont déjà ne sont pas téléchargés de nouveau
    pub docs: &'a Path,
    /// téléphone : ne pas garder en double, dans la copie locale, les documents déjà rangés
    pub light: bool,
}

impl Mirror<'_> {
    /// `documents/<arbre>/<fichier>` déjà rangé dans les documents de l'application.
    fn has_document(&self, path: &str) -> bool {
        path.strip_prefix("documents/").is_some_and(|p| self.docs.join(p).is_file())
    }
}

/// Dossier d'un chemin relatif (« » pour un fichier à la racine).
fn dir_of(path: &str) -> &str {
    path.rsplit_once('/').map_or("", |(d, _)| d)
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

    // une vraie empreinte : avec une simple somme d'octets, deux dates différentes se confondaient parfois
    fn fake_json(f: &FakeFile, id: &str) -> Value {
        json!({ "id": id, "name": f.name, "mimeType": f.mime, "parents": f.parents,
                "appProperties": f.props, "size": f.content.len().to_string(), "md5Checksum": b64url(&Sha256::digest(&f.content)) })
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
        let quiet = |_, _| {};
        let (store, port) = fake_drive().await;
        let drive = Drive {
            token: "t".to_string().into(),
            dir: None,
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
        let la = sync::share_into(&a, &docs_a, &tree.id, &cache_a, "Salon", Some(&format!("gdrive:{folder_id}"))).unwrap();
        assert_eq!(sync::link(&a, &tree.id).unwrap().unwrap().drive_folder(), Some(folder_id.as_str()));
        let ma = Mirror { tree_id: &tree.id, folder_id: &folder_id, cache: &cache_a, own_device: &la.device_id, docs: &docs_a, light: false };
        assert_eq!(drive.push(&ma, &quiet).await.unwrap(), 4); // synchro, base, appareil, document
        assert_eq!(drive.push(&ma, &quiet).await.unwrap(), 0); // rien de nouveau
        assert_eq!(drive.pull(&ma, &quiet).await.unwrap(), 0); // ce sont nos fichiers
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
        let mb0 = Mirror { tree_id: &tree.id, folder_id: &folder_id, cache: &cache_b, own_device: "", docs: &docs_b, light: true };
        assert_eq!(drive.pull(&mb0, &quiet).await.unwrap(), 4);
        let tb = sync::join(&mut b, &docs_b, &cache_b, "Bureau").unwrap();
        assert_eq!(tb.id, tree.id);
        assert!(docs_b.join(&sp).exists());
        let lb = sync::link(&b, &tree.id).unwrap().unwrap();
        let mb = Mirror { tree_id: &tree.id, folder_id: &folder_id, cache: &cache_b, own_device: &lb.device_id, docs: &docs_b, light: true };
        assert_eq!(drive.push(&mb, &quiet).await.unwrap(), 1); // appareil.json de B

        // A modifie : envoi dans la copie locale puis sur Drive ; B reçoit (aperçu d'abord)
        history::record(&mut a, "Fiche", "local", |c| {
            db::update_person(c, &p.id, json!({ "first_names": "Jean-Pierre" }).as_object().unwrap())
        })
        .unwrap();
        assert_eq!(sync::send(&a, &docs_a, &tree.id).unwrap(), 1);
        assert_eq!(drive.push(&ma, &quiet).await.unwrap(), 2); // la modification et appareil.json (date mise à jour)
        assert_eq!(drive.pull(&ma, &quiet).await.unwrap(), 1); // A découvre l'ordinateur de B
        assert_eq!(sync::status(&a, &tree.id).unwrap().devices, ["Bureau"]);
        assert_eq!(drive.pull(&mb, &quiet).await.unwrap(), 2); // la modification, et appareil.json de A réécrit
        let inc = sync::incoming(&mut b, &docs_b, &tree.id).unwrap();
        assert_eq!(inc.entries.len(), 1);
        let uids: Vec<String> = inc.entries.iter().map(|e| e.uid.clone()).collect();
        sync::receive(&mut b, &docs_b, &tree.id, &uids).unwrap().unwrap();
        let name: String = b.query_row("select first_names from persons where id = ?1", [&p.id], |r| r.get(0)).unwrap();
        assert_eq!(name, "Jean-Pierre");
    }

    /// Un tout petit service qui répond aux demandes selon `answers`, dans l'ordre.
    async fn scripted(answers: Vec<(u16, &'static str)>) -> u16 {
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let port = listener.local_addr().unwrap().port();
        tokio::spawn(async move {
            for (code, body) in answers {
                let (mut sock, _) = listener.accept().await.unwrap();
                let _ = sock.read(&mut [0u8; 4096]).await.unwrap();
                let out = format!("HTTP/1.1 {code} X\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}", body.len());
                sock.write_all(out.as_bytes()).await.unwrap();
                let _ = sock.shutdown().await;
            }
        });
        port
    }

    fn drive_at(port: u16) -> Drive {
        let url = format!("http://127.0.0.1:{port}");
        Drive { token: "t".to_string().into(), dir: None, api: url.clone(), upload: url }
    }

    #[tokio::test]
    async fn ralentit_quand_google_le_demande() {
        let d = drive_at(scripted(vec![(403, "userRateLimitExceeded"), (200, "jpg")]).await);
        assert_eq!(d.download("x").await.unwrap(), b"jpg");
        let d = drive_at(scripted(vec![(403, "storageQuotaExceeded")]).await);
        assert!(d.download("x").await.unwrap_err().contains("plein"));
        let d = drive_at(scripted(vec![(401, "")]).await);
        assert_eq!(d.download("x").await.unwrap_err(), RECONNECT);
    }

    /// Téléphone : on attend la fin de l'envoi, on suit la progression, on ne garde pas les documents en
    /// double et on ne les télécharge pas deux fois ; un document arrivé en retard est rangé quand même.
    #[tokio::test(flavor = "multi_thread")]
    async fn telephone_rejoint_un_arbre() {
        use crate::{db, sync};
        let (_, port) = fake_drive().await;
        let drive = Drive { api: format!("http://127.0.0.1:{port}/api"), upload: format!("http://127.0.0.1:{port}/upload"), ..drive_at(port) };
        let (pc, tel) = (tempfile::tempdir().unwrap(), tempfile::tempdir().unwrap());
        let (docs_pc, docs_tel) = (pc.path().join("documents"), tel.path().join("documents"));
        let folder = drive.create_tree_folder("arbre", "Famille").await.unwrap();
        let cache_pc = cache_dir(pc.path(), "arbre");
        for i in 0..9 {
            write_atomic(&cache_pc.join(format!("documents/arbre/{i}.jpg")), b"0123456789").unwrap();
        }
        let quiet = |_, _| {};
        let mp = Mirror { tree_id: "arbre", folder_id: &folder, cache: &cache_pc, own_device: "pc", docs: &docs_pc, light: false };
        assert_eq!(drive.push(&mp, &quiet).await.unwrap(), 9);

        let cache = cache_dir(tel.path(), "arbre");
        let mt = Mirror { tree_id: "arbre", folder_id: &folder, cache: &cache, own_device: "", docs: &docs_tel, light: true };
        assert_eq!(drive.pull(&mt, &quiet).await.unwrap_err(), NOT_READY);
        write_atomic(&cache_pc.join("synchro.json"), b"{}").unwrap();
        // copie refaite sur l'ordinateur : le document n'est pas envoyé de nouveau
        write_atomic(&cache_pc.join("documents/arbre/0.jpg"), b"0123456789").unwrap();
        assert_eq!(drive.push(&mp, &quiet).await.unwrap(), 1);

        write_atomic(&docs_tel.join("arbre/0.jpg"), b"0123456789").unwrap(); // déjà rangé
        let seen = std::sync::Mutex::new(Vec::new());
        assert_eq!(drive.pull(&mt, &|d, t| seen.lock().unwrap().push((d, t))).await.unwrap(), 9);
        let seen = seen.into_inner().unwrap();
        assert_eq!((seen[0], *seen.last().unwrap()), ((0, 82), (82, 82)));
        assert_eq!(drive.pull(&mt, &quiet).await.unwrap(), 0);

        // rangement tardif : la fiche du document est là, son fichier vient d'arriver
        let conn = rusqlite::Connection::open_in_memory().unwrap();
        db::init(&conn).unwrap();
        conn.execute_batch(
            "insert into trees (id, name, created_at) values ('arbre', 'Famille', '');
             insert into documents (id, tree_id, title, storage_path, created_at) values ('d', 'arbre', 'Acte', 'arbre/1.jpg', '');",
        )
        .unwrap();
        conn.execute(
            "insert into sync_links (tree_id, folder, device_id, device_name, linked_at, remote) values ('arbre', ?1, 'tel', 'Tel', '', 'gdrive:x')",
            [cache.to_string_lossy()],
        )
        .unwrap();
        sync::settle_documents(&conn, &docs_tel, "arbre").unwrap();
        assert!(docs_tel.join("arbre/1.jpg").exists());
    }

    /// Une vraie sauvegarde, de l'ordinateur au téléphone par le faux Google Drive :
    /// `SAUVEGARDE=arbre.zip cargo test vraie_sauvegarde_au_telephone -- --ignored --nocapture`.
    #[tokio::test(flavor = "multi_thread")]
    #[ignore]
    async fn vraie_sauvegarde_au_telephone() {
        use crate::{archive, db, sync};
        let (_, port) = fake_drive().await;
        let drive = Drive { api: format!("http://127.0.0.1:{port}/api"), upload: format!("http://127.0.0.1:{port}/upload"), ..drive_at(port) };
        let (pc, tel) = (tempfile::tempdir().unwrap(), tempfile::tempdir().unwrap());
        let (docs_pc, docs_tel) = (pc.path().join("documents"), tel.path().join("documents"));
        let mut a = rusqlite::Connection::open_in_memory().unwrap();
        let mut b = rusqlite::Connection::open_in_memory().unwrap();
        db::init(&a).unwrap();
        db::init(&b).unwrap();
        let tree = archive::import(&mut a, &docs_pc, Path::new(&std::env::var("SAUVEGARDE").unwrap())).unwrap();
        let folder = drive.create_tree_folder(&tree.id, &tree.name).await.unwrap();
        let cache_pc = cache_dir(pc.path(), &tree.id);
        let l = sync::share_into(&a, &docs_pc, &tree.id, &cache_pc, "PC", Some(&format!("gdrive:{folder}"))).unwrap();
        let mp = Mirror { tree_id: &tree.id, folder_id: &folder, cache: &cache_pc, own_device: &l.device_id, docs: &docs_pc, light: false };
        let show = |d: u64, t: u64| {
            if d == 0 || d == t {
                println!("{d} / {t}");
            }
        };
        println!("envoyés : {}", drive.push(&mp, &show).await.unwrap());
        let cache = cache_dir(tel.path(), &tree.id);
        let mt = Mirror { tree_id: &tree.id, folder_id: &folder, cache: &cache, own_device: "", docs: &docs_tel, light: true };
        println!("reçus : {}", drive.pull(&mt, &show).await.unwrap());
        sync::join(&mut b, &docs_tel, &cache, "Tel").unwrap();
        let (da, db_) = (db::load_tree(&a, &tree.id).unwrap(), db::load_tree(&b, &tree.id).unwrap());
        assert_eq!(serde_json::to_value(&da).unwrap(), serde_json::to_value(&db_).unwrap());
        assert!(!db_.documents.is_empty());
        for d in &db_.documents {
            let read = |docs: &Path| std::fs::read(docs.join(&d.storage_path)).ok();
            assert!(read(&docs_tel).is_some() && read(&docs_tel) == read(&docs_pc));
        }
        println!("{} personnes, {} documents, identiques", db_.persons.len(), db_.documents.len());
    }
}
