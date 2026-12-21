//! Arbre de famille : application de bureau locale.
//! Les données restent sur l'ordinateur, dans le dossier de données de l'application :
//! - `genealogie.sqlite3` : la base ;
//! - `documents/` : photos et documents.

mod archive;
mod dates;
mod db;
mod gedcom;
mod online;
mod places;
mod storage;
mod workspace;

use db::{err, Document, Person, Res, Tree, TreeData, TreeSummary, Union};
use percent_encoding::percent_decode_str;
use rusqlite::Connection;
use serde::Serialize;
use serde_json::{Map, Value};
use std::path::PathBuf;
use std::sync::{Mutex, MutexGuard};
use tauri::{ipc::Request, Manager, State};
use tauri_plugin_opener::OpenerExt;

pub struct AppState {
    conn: Mutex<Connection>,
    data_dir: PathBuf,
    docs_dir: PathBuf,
    tiles_dir: PathBuf,
}

impl AppState {
    fn db(&self) -> Res<MutexGuard<'_, Connection>> {
        self.conn.lock().map_err(|_| "Base de données indisponible.".to_string())
    }
}

type S<'a> = State<'a, AppState>;

// ---------- Arbres ----------
#[tauri::command(rename_all = "snake_case")]
fn list_trees(state: S) -> Res<Vec<TreeSummary>> {
    db::list_trees(&*state.db()?)
}

#[tauri::command(rename_all = "snake_case")]
fn create_tree(state: S, name: String) -> Res<Tree> {
    db::create_tree(&*state.db()?, &name)
}

#[tauri::command(rename_all = "snake_case")]
fn rename_tree(state: S, id: String, name: String) -> Res<()> {
    db::rename_tree(&*state.db()?, &id, &name)
}

#[tauri::command(rename_all = "snake_case")]
fn set_root_person(state: S, tree_id: String, person_id: Option<String>) -> Res<()> {
    db::set_root_person(&*state.db()?, &tree_id, person_id.as_deref())
}

#[tauri::command(rename_all = "snake_case")]
fn delete_tree(state: S, id: String) -> Res<()> {
    db::delete_tree(&*state.db()?, &id)?;
    // le dossier de l'arbre contient tous ses fichiers
    if let Some(dir) = storage::resolve(&state.docs_dir, &id) {
        let _ = std::fs::remove_dir_all(dir);
    }
    Ok(())
}

#[tauri::command(rename_all = "snake_case")]
fn load_tree(state: S, tree_id: String) -> Res<TreeData> {
    db::load_tree(&*state.db()?, &tree_id)
}

// ---------- Bases en ligne ----------
/// Cherche une personne dans le fichier des décès de l'INSEE (rien n'est écrit dans l'arbre).
#[tauri::command(rename_all = "snake_case")]
async fn search_insee_deaths(state: S<'_>, query: online::InseeQuery) -> Res<Vec<online::InseeDeath>> {
    online::search_insee(&state.data_dir, &query).await
}

/// Inscription facultative au fichier des décès : envoi d'un code par e-mail…
#[tauri::command(rename_all = "snake_case")]
async fn insee_request_code(email: String) -> Res<String> {
    online::request_code(&email).await
}

/// … puis échange du code contre un accès gardé sur l'ordinateur.
#[tauri::command(rename_all = "snake_case")]
async fn insee_confirm_code(state: S<'_>, email: String, code: String) -> Res<online::InseeAccountInfo> {
    online::confirm_code(&state.data_dir, &email, &code).await
}

#[tauri::command(rename_all = "snake_case")]
fn insee_account(state: S) -> Option<online::InseeAccountInfo> {
    online::load_account(&state.data_dir).as_ref().map(Into::into)
}

#[tauri::command(rename_all = "snake_case")]
fn insee_forget_account(state: S) {
    online::forget_account(&state.data_dir)
}

// ---------- Personnes et liens ----------
#[tauri::command(rename_all = "snake_case")]
fn create_person(state: S, tree_id: String, input: Person) -> Res<Person> {
    db::create_person(&*state.db()?, &tree_id, input)
}

#[tauri::command(rename_all = "snake_case")]
fn update_person(state: S, id: String, values: Map<String, Value>) -> Res<()> {
    db::update_person(&*state.db()?, &id, &values)
}

#[tauri::command(rename_all = "snake_case")]
fn delete_person(state: S, id: String) -> Res<()> {
    db::delete_person(&*state.db()?, &id)
}

#[tauri::command(rename_all = "snake_case")]
fn add_parent_link(state: S, tree_id: String, parent_id: String, child_id: String) -> Res<()> {
    db::add_parent_link(&*state.db()?, &tree_id, &parent_id, &child_id)
}

#[tauri::command(rename_all = "snake_case")]
fn remove_parent_link(state: S, parent_id: String, child_id: String) -> Res<()> {
    db::remove_parent_link(&*state.db()?, &parent_id, &child_id)
}

#[tauri::command(rename_all = "snake_case")]
fn add_union(state: S, tree_id: String, person1_id: String, person2_id: String, kind: String, date: String, place: String) -> Res<Union> {
    let u = Union {
        id: db::new_id(),
        tree_id,
        person1_id,
        person2_id,
        kind,
        date,
        place,
        ended: false,
    };
    db::insert_union(&*state.db()?, &u)?;
    Ok(u)
}

#[tauri::command(rename_all = "snake_case")]
fn update_union(state: S, id: String, values: Map<String, Value>) -> Res<()> {
    db::update_union(&*state.db()?, &id, &values)
}

#[tauri::command(rename_all = "snake_case")]
fn remove_union(state: S, id: String) -> Res<()> {
    db::remove_union(&*state.db()?, &id)
}

// ---------- Documents ----------

/// Le fichier arrive brut dans le corps de la requête ; ses informations dans l'en-tête `x-meta` (JSON encodé en URL).
#[tauri::command]
async fn add_document(state: S<'_>, request: Request<'_>) -> Res<Document> {
    let tauri::ipc::InvokeBody::Raw(bytes) = request.body() else {
        return Err("Fichier manquant.".into());
    };
    let meta = request
        .headers()
        .get("x-meta")
        .and_then(|v| v.to_str().ok())
        .ok_or("Informations du document manquantes.")?;
    let meta = percent_decode_str(meta).decode_utf8().map_err(err)?;
    let meta: storage::NewDocument = serde_json::from_str(&meta).map_err(err)?;
    storage::add_document(&*state.db()?, &state.docs_dir, meta, bytes)
}

#[tauri::command(rename_all = "snake_case")]
fn update_document(state: S, id: String, values: Map<String, Value>) -> Res<()> {
    db::update_document(&*state.db()?, &id, &values)
}

#[tauri::command(rename_all = "snake_case")]
fn delete_document(state: S, id: String) -> Res<()> {
    let path = db::delete_document(&*state.db()?, &id)?;
    storage::remove_file(&state.docs_dir, &path);
    Ok(())
}

#[tauri::command(rename_all = "snake_case")]
fn link_document(state: S, tree_id: String, document_id: String, person_id: String) -> Res<()> {
    db::link_document(&*state.db()?, &tree_id, &document_id, &person_id)
}

#[tauri::command(rename_all = "snake_case")]
fn unlink_document(state: S, document_id: String, person_id: String) -> Res<()> {
    db::unlink_document(&*state.db()?, &document_id, &person_id)
}

fn document_file(state: &AppState, id: &str) -> Res<(Document, PathBuf)> {
    let d = db::get_document(&*state.db()?, id)?;
    let p = storage::resolve(&state.docs_dir, &d.storage_path).ok_or("Chemin invalide.")?;
    if !p.exists() {
        return Err("Le fichier de ce document est introuvable.".into());
    }
    Ok((d, p))
}

/// Ouvre le document avec le logiciel habituel de l'ordinateur (visionneuse photo, lecteur PDF…).
#[tauri::command(rename_all = "snake_case")]
fn open_document(app: tauri::AppHandle, state: S, id: String) -> Res<()> {
    let (_, path) = document_file(&state, &id)?;
    app.opener().open_path(path.to_string_lossy(), None::<&str>).map_err(err)
}

/// Ouvre la page Wikipédia d'une personne connue dans le navigateur habituel.
/// Seules les adresses de wikipedia.org sont acceptées.
#[tauri::command(rename_all = "snake_case")]
fn open_wikipedia(app: tauri::AppHandle, url: String) -> Res<()> {
    let url = db::normalize_wikipedia_url(&url)?;
    if url.is_empty() {
        return Err("Aucune page Wikipédia pour cette personne.".into());
    }
    app.opener().open_url(url, None::<&str>).map_err(err)
}

#[tauri::command(rename_all = "snake_case")]
async fn save_document_copy(state: S<'_>, id: String, dest: PathBuf) -> Res<()> {
    let (_, path) = document_file(&state, &id)?;
    std::fs::copy(path, dest).map(|_| ()).map_err(err)
}

// ---------- Espace de travail : trouvailles et hypothèses ----------
#[tauri::command(rename_all = "snake_case")]
fn load_workspace(state: S, tree_id: String) -> Res<workspace::Workspace> {
    workspace::load(&*state.db()?, &tree_id)
}

#[tauri::command(rename_all = "snake_case")]
fn create_find(state: S, tree_id: String, input: workspace::Find) -> Res<workspace::Find> {
    workspace::create_find(&*state.db()?, &tree_id, input)
}

#[tauri::command(rename_all = "snake_case")]
fn update_find(state: S, id: String, values: Map<String, Value>) -> Res<()> {
    workspace::update_find(&*state.db()?, &id, &values)
}

#[tauri::command(rename_all = "snake_case")]
fn delete_find(state: S, id: String) -> Res<()> {
    if let Some(path) = workspace::delete_find(&*state.db()?, &id)? {
        storage::remove_file(&state.docs_dir, &path);
    }
    Ok(())
}

#[tauri::command(rename_all = "snake_case")]
fn attach_find(state: S, id: String, person_id: String) -> Res<()> {
    workspace::attach_find(&*state.db()?, &id, &person_id)
}

#[tauri::command(rename_all = "snake_case")]
fn create_hypothesis(state: S, tree_id: String, input: workspace::Hypothesis) -> Res<workspace::Hypothesis> {
    workspace::create_hypothesis(&*state.db()?, &tree_id, input)
}

#[tauri::command(rename_all = "snake_case")]
fn update_hypothesis(state: S, id: String, values: Map<String, Value>) -> Res<()> {
    workspace::update_hypothesis(&*state.db()?, &id, &values)
}

#[tauri::command(rename_all = "snake_case")]
fn delete_hypothesis(state: S, id: String) -> Res<()> {
    workspace::delete_hypothesis(&*state.db()?, &id)
}

#[tauri::command(rename_all = "snake_case")]
fn add_candidate(state: S, hypothesis_id: String, input: workspace::Candidate) -> Res<workspace::Candidate> {
    workspace::add_candidate(&*state.db()?, &hypothesis_id, input)
}

#[tauri::command(rename_all = "snake_case")]
fn update_candidate(state: S, id: String, values: Map<String, Value>) -> Res<()> {
    workspace::update_candidate(&*state.db()?, &id, &values)
}

#[tauri::command(rename_all = "snake_case")]
fn delete_candidate(state: S, id: String) -> Res<()> {
    workspace::delete_candidate(&*state.db()?, &id)
}

/// Ouvre un lien de trouvaille dans le navigateur de l'ordinateur (http et https seulement).
#[tauri::command(rename_all = "snake_case")]
fn open_link(app: tauri::AppHandle, url: String) -> Res<()> {
    let url = url.trim();
    if !(url.starts_with("https://") || url.starts_with("http://")) {
        return Err("Ce lien ne commence pas par https://".into());
    }
    app.opener().open_url(url, None::<&str>).map_err(err)
}

#[tauri::command(rename_all = "snake_case")]
fn validate_hypothesis(state: S, id: String, candidate_id: String) -> Res<String> {
    workspace::validate(&mut *state.db()?, &id, &candidate_id)
}

// ---------- Carte des lieux ----------
/// Positions déjà connues (en cache) parmi les lieux demandés.
#[tauri::command(rename_all = "snake_case")]
fn list_places(state: S, names: Vec<String>) -> Res<Vec<places::Place>> {
    places::list(&*state.db()?, &names)
}

/// Cherche la position d'un lieu sur Internet et la garde en cache.
#[tauri::command(rename_all = "snake_case")]
async fn locate_place(state: S<'_>, name: String) -> Res<places::Place> {
    if let Some(p) = places::get(&*state.db()?, &name)? {
        return Ok(p);
    }
    let found = places::locate(&name).await?;
    let status = if found.is_some() { "trouve" } else { "introuvable" };
    places::save(&*state.db()?, &name, status, found.as_ref())
}

/// Propositions pour corriger la position d'un lieu.
#[tauri::command(rename_all = "snake_case")]
async fn search_place(query: String) -> Res<Vec<places::Suggestion>> {
    places::search(&query, 6).await
}

/// Position choisie à la main pour un lieu.
#[tauri::command(rename_all = "snake_case")]
fn set_place(state: S, name: String, lat: f64, lon: f64, label: String) -> Res<places::Place> {
    if !(-90.0..=90.0).contains(&lat) || !(-180.0..=180.0).contains(&lon) {
        return Err("Position invalide.".into());
    }
    places::save(&*state.db()?, &name, "manuel", Some(&places::Suggestion { lat, lon, label }))
}

/// Oublie la position d'un lieu (elle sera cherchée de nouveau).
#[tauri::command(rename_all = "snake_case")]
fn forget_place(state: S, name: String) -> Res<()> {
    places::forget(&*state.db()?, &name)
}

// ---------- Sauvegarde, export et import ----------
#[derive(Serialize)]
struct AppInfo {
    data_dir: String,
    version: String,
}

#[tauri::command(rename_all = "snake_case")]
fn app_info(app: tauri::AppHandle, state: S) -> AppInfo {
    AppInfo {
        data_dir: state.data_dir.to_string_lossy().into(),
        version: app.package_info().version.to_string(),
    }
}

#[tauri::command(rename_all = "snake_case")]
fn open_data_folder(app: tauri::AppHandle, state: S) -> Res<()> {
    app.opener().open_path(state.data_dir.to_string_lossy(), None::<&str>).map_err(err)
}

#[tauri::command(rename_all = "snake_case")]
async fn export_archive(state: S<'_>, tree_id: String, dest: PathBuf) -> Res<()> {
    archive::export_zip(&*state.db()?, &state.docs_dir, &tree_id, &dest)
}

#[tauri::command(rename_all = "snake_case")]
async fn export_gedcom(state: S<'_>, tree_id: String, dest: PathBuf) -> Res<()> {
    archive::export_gedcom(&*state.db()?, &tree_id, &dest)
}

#[tauri::command(rename_all = "snake_case")]
async fn import_file(state: S<'_>, path: PathBuf) -> Res<Tree> {
    archive::import(&mut *state.db()?, &state.docs_dir, &path)
}

// ---------- Fichiers servis à l'interface : doc://localhost/<chemin de stockage> ----------
fn serve_document(app: &tauri::AppHandle, uri_path: &str) -> tauri::http::Response<Vec<u8>> {
    let not_found = || tauri::http::Response::builder().status(404).body(Vec::new()).unwrap();
    let state = app.state::<AppState>();
    let Ok(rel) = percent_decode_str(uri_path.trim_start_matches('/')).decode_utf8() else {
        return not_found();
    };
    let Some(path) = storage::resolve(&state.docs_dir, &rel) else {
        return not_found();
    };
    match std::fs::read(&path) {
        Ok(bytes) => tauri::http::Response::builder()
            .header("Content-Type", storage::mime_from_ext(&rel))
            .header("Cache-Control", "private, max-age=31536000, immutable")
            .body(bytes)
            .unwrap(),
        Err(_) => not_found(),
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        // Mises à jour : voir src/lib/updates.tsx et docs/MISES-A-JOUR.md
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .register_uri_scheme_protocol("doc", |ctx, request| serve_document(ctx.app_handle(), request.uri().path()))
        // tuiles de la carte : tuile://localhost/<z>/<x>/<y>.png, gardées en cache sur l'ordinateur
        .register_asynchronous_uri_scheme_protocol("tuile", |ctx, request, responder| {
            let tiles_dir = ctx.app_handle().state::<AppState>().tiles_dir.clone();
            let path = request.uri().path().to_string();
            tauri::async_runtime::spawn(async move {
                let res = match places::tile(&tiles_dir, &path).await {
                    Some(bytes) => tauri::http::Response::builder()
                        .header("Content-Type", "image/png")
                        .header("Cache-Control", "private, max-age=86400")
                        .body(bytes),
                    None => tauri::http::Response::builder().status(404).body(Vec::new()),
                };
                responder.respond(res.unwrap());
            });
        })
        .setup(|app| {
            let data_dir = app.path().app_data_dir()?;
            let docs_dir = data_dir.join("documents");
            std::fs::create_dir_all(&docs_dir)?;
            let conn = db::open(&data_dir.join("genealogie.sqlite3"))?;
            app.manage(AppState {
                conn: Mutex::new(conn),
                tiles_dir: data_dir.join("tuiles"),
                data_dir,
                docs_dir,
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            list_trees,
            create_tree,
            rename_tree,
            set_root_person,
            delete_tree,
            load_tree,
            create_person,
            update_person,
            delete_person,
            add_parent_link,
            remove_parent_link,
            add_union,
            update_union,
            remove_union,
            add_document,
            update_document,
            delete_document,
            link_document,
            unlink_document,
            open_document,
            open_wikipedia,
            save_document_copy,
            app_info,
            open_data_folder,
            export_archive,
            export_gedcom,
            import_file,
            load_workspace,
            create_find,
            update_find,
            delete_find,
            attach_find,
            create_hypothesis,
            update_hypothesis,
            delete_hypothesis,
            add_candidate,
            update_candidate,
            delete_candidate,
            validate_hypothesis,
            open_link,
            search_insee_deaths,
            insee_request_code,
            insee_confirm_code,
            insee_account,
            insee_forget_account,
            list_places,
            locate_place,
            search_place,
            set_place,
            forget_place,
        ])
        .run(tauri::generate_context!())
        .expect("impossible de démarrer l’application");
}
