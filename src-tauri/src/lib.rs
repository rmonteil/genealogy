//! Arbre de famille : application de bureau locale.
//! Les données restent sur l'ordinateur, dans le dossier de données de l'application :
//! - `genealogie.sqlite3` : la base ;
//! - `documents/` : photos et documents ;
//! - `vignettes/` : petites copies des images, refaites au besoin.

mod apk;
mod archive;
mod branch;
mod dates;
mod db;
mod doc_merge;
mod files;
mod gdrive;
#[cfg(target_os = "android")]
mod google_android;
mod gedcom;
mod highlights;
mod identity;
mod leads;
mod online;
mod reading;
mod research;
mod residences;
mod history;
mod placement;
mod places;
mod mentions;
mod merge;
mod personal_notes;
#[cfg(test)]
mod links_tests;
mod share;
mod sources;
mod sources_import;
mod site;
mod pdf;
mod storage;
mod sync;
mod thumbs;
mod update;
mod workspace;

use db::{err, Document, Person, Res, Tree, TreeData, TreeSummary, Union};
use percent_encoding::percent_decode_str;
use rusqlite::Connection;
use serde::Serialize;
use serde_json::{Map, Value};
use std::path::{Path, PathBuf};
use std::sync::{Mutex, MutexGuard};
use tauri::{ipc::Request, Emitter, Manager, State};
use tauri_plugin_opener::OpenerExt;

pub struct AppState {
    conn: Mutex<Connection>,
    data_dir: PathBuf,
    docs_dir: PathBuf,
    /// vignettes des images (cache, voir thumbs.rs)
    thumbs_dir: PathBuf,
    tiles_dir: PathBuf,
    /// une seule synchronisation Google Drive à la fois
    drive_lock: tokio::sync::Mutex<()>,
    /// pour arrêter le téléchargement d'un arbre qu'on rejoint
    join_stop: tokio::sync::Notify,
    /// recherches avec l'IA en cours
    research: research::Jobs,
}

impl AppState {
    fn db(&self) -> Res<MutexGuard<'_, Connection>> {
        self.conn.lock().map_err(|_| "Base de données indisponible.".to_string())
    }
}

type S<'a> = State<'a, AppState>;

/// Écriture gardée dans l'historique des modifications (annulable).
fn rec<T>(state: &AppState, label: &str, f: impl FnOnce(&Connection) -> Res<T>) -> Res<T> {
    Ok(history::record(&mut *state.db()?, label, "local", f)?.0)
}

/// « Jean Monteil », pour les libellés de l'historique.
fn person_name(conn: &Connection, id: &str) -> String {
    conn.query_row(
        "select trim(first_names || ' ' || coalesce(nullif(trim(birth_name), ''), last_name)) from persons where id = ?1",
        [id],
        |r| r.get::<_, String>(0),
    )
    .ok()
    .filter(|s| !s.is_empty())
    .unwrap_or_else(|| "une personne".into())
}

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
    rec(&state, "Nouveau nom de l’arbre", |c| db::rename_tree(c, &id, &name))
}

#[tauri::command(rename_all = "snake_case")]
fn set_root_person(state: S, tree_id: String, person_id: Option<String>) -> Res<()> {
    rec(&state, "Changement de la personne centrale", |c| db::set_root_person(c, &tree_id, person_id.as_deref()))
}

#[tauri::command(rename_all = "snake_case")]
fn delete_tree(state: S, id: String) -> Res<()> {
    {
        let conn = state.db()?;
        db::delete_tree(&conn, &id)?;
        history::forget_tree(&conn, &id)?;
    }
    // le dossier de l'arbre contient tous ses fichiers
    if let Some(dir) = storage::resolve(&state.docs_dir, &id) {
        let _ = std::fs::remove_dir_all(dir);
    }
    thumbs::forget_tree(&state.thumbs_dir, &id);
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

// ---------- Aide à la lecture (Claude Code de l'ordinateur) ----------
/// Claude Code est-il installé ? (sa version, sinon rien)
#[tauri::command(rename_all = "snake_case")]
async fn claude_status() -> Option<reading::ClaudeInfo> {
    reading::claude_info().await
}

/// Fait lire un document (image ou PDF) par Claude Code ; `zone` limite la lecture à une partie de l'image. La lecture est gardée avec le
/// document (historique, sauvegardes, synchronisation) pour ne pas avoir à la redemander.
#[tauri::command(rename_all = "snake_case")]
async fn read_document_with_claude(state: S<'_>, id: String, zone: Option<placement::Zone>) -> Res<reading::Reading> {
    let (doc, path) = document_file(&state, &id)?;
    if !(doc.mime_type.starts_with("image/") || doc.mime_type == "application/pdf") {
        return Err("Seuls les photos, images et PDF peuvent être lus.".into());
    }
    let ext = path.extension().and_then(|e| e.to_str()).map(storage::clean_ext).unwrap_or_default();
    let zone = zone.and_then(reading::clean_zone).unwrap_or(placement::WHOLE);
    let read = reading::read_document(&path, &ext, &doc.title, &doc.kind, &doc.description, zone).await?;
    let label = format!("Lecture par Claude de « {} »", if doc.title.is_empty() { "Sans titre" } else { &doc.title });
    Ok(history::record(&mut *state.db()?, &label, "ia", |c| reading::save(c, &doc.tree_id, &doc.id, "Claude", &read))?.0)
}

/// Traduit en français la transcription d'un document, sans revoir l'image. L'interface la montre, puis la garde
/// dans la fiche (par l'aperçu) ou dans la lecture.
#[tauri::command(rename_all = "snake_case")]
async fn translate_with_claude(title: String, text: String) -> Res<String> {
    reading::translate(&title, &text).await
}

/// Lectures déjà faites pour ce document, la plus récente d'abord.
#[tauri::command(rename_all = "snake_case")]
fn list_document_readings(state: S, document_id: String) -> Res<Vec<reading::Reading>> {
    reading::list(&*state.db()?, &document_id)
}

/// « Je l'ai relue sur l'original » (ou retour à « à vérifier »).
#[tauri::command(rename_all = "snake_case")]
fn set_reading_status(state: S, id: String, status: String) -> Res<()> {
    let label = if status == "verifiee" { "Lecture relue sur l’original" } else { "Lecture remise à vérifier" };
    rec(&state, label, |c| reading::set_status(c, &id, &status))
}

/// Un mot de la lecture confirmé ou corrigé face à l'image. `label` : « Ritier [?] » devient « Ritiez ».
#[tauri::command(rename_all = "snake_case")]
fn correct_reading(state: S, id: String, before: String, text: String, layout: String, label: String) -> Res<()> {
    rec(&state, &label, |c| reading::correct(c, &id, &before, &text, &layout))
}

// ---------- Recherches avec l'IA ----------
/// Ce qui partira vers l'IA pour cette recherche, sans rien lancer.
#[tauri::command(rename_all = "snake_case")]
fn preview_research(state: S, tree_id: String, person_id: String, goal: research::Goal) -> Res<research::Dossier> {
    let data = db::load_tree(&*state.db()?, &tree_id)?;
    research::dossier(&data, &person_id, goal, site::current_year())
}

/// Lance une recherche et rend la main aussitôt ; la suite arrive par l'événement `recherche-ia`.
/// `sent` : le texte que la personne a vu. S'il a changé depuis (fiche modifiée), rien ne part.
#[tauri::command(rename_all = "snake_case")]
#[allow(clippy::too_many_arguments)]
fn start_research(
    app: tauri::AppHandle,
    state: S,
    tree_id: String,
    person_id: String,
    goal: research::Goal,
    depth: research::Depth,
    sent: String,
    extra: String,
) -> Res<research::Run> {
    let engine = research::ENGINES[0];
    engine.check()?;
    let data = db::load_tree(&*state.db()?, &tree_id)?;
    let year = site::current_year();
    let dossier = research::dossier(&data, &person_id, goal, year)?;
    if dossier.text != sent {
        return Err("L’arbre a changé entre-temps. Relisez ce qui sera envoyé, puis relancez.".into());
    }
    let person = data.persons.into_iter().find(|p| p.id == person_id).ok_or("Cette personne n’existe plus.")?;
    let shown = if extra.trim().is_empty() { sent } else { format!("{sent}\nPrécisions : {}", extra.trim()) };
    let mut run = research::new_run(&tree_id, &person_id, goal, depth, &dossier.title, shown, engine);
    let job = state.research.add(&run.id)?;
    if let Err(e) = state.db().and_then(|c| research::save(&c, &run)) {
        state.research.remove(&run.id);
        return Err(e);
    }
    let started = run.clone();
    tauri::async_runtime::spawn(async move {
        let state = app.state::<AppState>();
        let mut watch = research::Watch::default();
        let publish = |run: &research::Run| {
            if let Ok(c) = state.db() {
                let _ = research::update(&c, run);
            }
            let _ = app.emit("recherche-ia", run);
        };
        let mut hits = Vec::new();
        if dossier.insee {
            let found = online::search_insee(&state.data_dir, &research::insee_query(&person)).await;
            watch.insee(&run.title, &found);
            hits = found.unwrap_or_default();
            run.steps = watch.steps.clone();
            publish(&run);
        }
        let prompt = research::prompt(goal, depth, &dossier.text, &extra, &hits, year);
        let end = research::run(engine, depth, &prompt, &job, &mut watch, |w| {
            run.steps = w.steps.clone();
            run.usage = w.usage.clone();
            publish(&run);
        })
        .await;
        run.steps = watch.steps.clone();
        run.usage = watch.usage.clone();
        run.ended_at = db::now();
        run.status = match end {
            research::End::Done => {
                run.findings = watch.findings(year, site::year_of(&person.birth_date));
                if run.findings.is_some() { "terminee" } else { "erreur" }
            }
            research::End::Stopped => "arretee",
            research::End::Failed(e) => {
                run.error = e;
                "erreur"
            }
        }
        .into();
        if run.status == "erreur" && run.error.is_empty() {
            run.error = "La réponse de l’IA est illisible. Relancez la recherche.".into();
        }
        state.research.remove(&run.id);
        publish(&run);
    });
    Ok(started)
}

#[tauri::command(rename_all = "snake_case")]
fn stop_research(state: S, id: String) {
    state.research.stop(&id)
}

#[tauri::command(rename_all = "snake_case")]
fn list_research(state: S, tree_id: String) -> Res<Vec<research::Run>> {
    research::list(&*state.db()?, &tree_id)
}

#[tauri::command(rename_all = "snake_case")]
fn delete_research(state: S, id: String) -> Res<()> {
    state.research.stop(&id);
    research::delete(&*state.db()?, &id)
}

/// Aperçu : la personne trouvée, gardée comme piste.
#[tauri::command(rename_all = "snake_case")]
fn preview_keep_research_person(state: S, id: String, index: usize) -> Res<Vec<history::RowChange>> {
    let run = research::get(&*state.db()?, &id)?;
    Ok(history::preview(&mut *state.db()?, |c| research::keep_person(c, &run, index))?.1)
}

#[tauri::command(rename_all = "snake_case")]
fn keep_research_person(state: S, id: String, index: usize) -> Res<()> {
    let run = research::get(&*state.db()?, &id)?;
    let label = format!("Piste trouvée par l’IA : {}", run.title);
    history::record(&mut *state.db()?, &label, "ia", |c| research::keep_person(c, &run, index))?;
    research::mark_kept(&*state.db()?, &id, &format!("p{index}")).map(|_| ())
}

/// Un renseignement vient d'être mis sur la fiche (`apply_ops`) : la recherche s'en souvient.
#[tauri::command(rename_all = "snake_case")]
fn mark_research_kept(state: S, id: String, key: String) -> Res<research::Run> {
    research::mark_kept(&*state.db()?, &id, &key)
}

// ---------- Personnes et liens ----------
#[tauri::command(rename_all = "snake_case")]
fn create_person(state: S, tree_id: String, input: Person) -> Res<Person> {
    let label = format!("Ajout de {} {}", input.first_names.trim(), input.family_name());
    rec(&state, label.trim(), |c| db::create_person(c, &tree_id, input))
}

#[tauri::command(rename_all = "snake_case")]
fn update_person(state: S, id: String, values: Map<String, Value>) -> Res<()> {
    let label = format!("Fiche de {}", person_name(&*state.db()?, &id));
    rec(&state, &label, |c| db::update_person(c, &id, &values))
}

#[tauri::command(rename_all = "snake_case")]
fn delete_person(state: S, id: String) -> Res<()> {
    let label = format!("Suppression de {}", person_name(&*state.db()?, &id));
    rec(&state, &label, |c| db::delete_person(c, &id))
}

#[tauri::command(rename_all = "snake_case")]
fn add_parent_link(state: S, tree_id: String, parent_id: String, child_id: String) -> Res<()> {
    rec(&state, "Ajout d’un lien parent-enfant", |c| db::add_parent_link(c, &tree_id, &parent_id, &child_id))
}

#[tauri::command(rename_all = "snake_case")]
fn remove_parent_link(state: S, parent_id: String, child_id: String) -> Res<()> {
    rec(&state, "Suppression d’un lien parent-enfant", |c| db::remove_parent_link(c, &parent_id, &child_id))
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
    rec(&state, "Ajout d’une union", |c| db::insert_union(c, &u))?;
    Ok(u)
}

#[tauri::command(rename_all = "snake_case")]
fn update_union(state: S, id: String, values: Map<String, Value>) -> Res<()> {
    rec(&state, "Modification d’une union", |c| db::update_union(c, &id, &values))
}

#[tauri::command(rename_all = "snake_case")]
fn remove_union(state: S, id: String) -> Res<()> {
    rec(&state, "Suppression d’une union", |c| db::remove_union(c, &id))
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
    let label = format!("Ajout du document « {} »", if meta.title.trim().is_empty() { &meta.file_name } else { meta.title.trim() });
    rec(&state, &label, |c| storage::add_document(c, &state.docs_dir, meta, bytes))
}

#[tauri::command(rename_all = "snake_case")]
fn update_document(state: S, id: String, values: Map<String, Value>) -> Res<()> {
    rec(&state, "Modification d’un document", |c| db::update_document(c, &id, &values))
}

#[tauri::command(rename_all = "snake_case")]
fn delete_document(state: S, id: String) -> Res<()> {
    // le fichier reste sur le disque : la suppression peut être annulée depuis l'historique
    rec(&state, "Suppression d’un document", |c| db::delete_document(c, &id).map(|_| ()))
}

#[tauri::command(rename_all = "snake_case")]
fn link_document(state: S, tree_id: String, document_id: String, person_id: String) -> Res<()> {
    rec(&state, "Document rattaché à une personne", |c| db::link_document(c, &tree_id, &document_id, &person_id))
}

#[tauri::command(rename_all = "snake_case")]
fn unlink_document(state: S, document_id: String, person_id: String) -> Res<()> {
    rec(&state, "Document détaché d’une personne", |c| db::unlink_document(c, &document_id, &person_id))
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
async fn save_document_copy(app: tauri::AppHandle, state: S<'_>, id: String, dest: String) -> Res<()> {
    let (_, path) = document_file(&state, &id)?;
    files::write_to(&app, &dest, |d| std::fs::copy(&path, d).map(|_| ()).map_err(err))
}

// ---------- Impression ----------
/// Enregistre des dessins SVG (arbre à imprimer…) en PDF vectoriel, une page par dessin, à l'endroit choisi.
#[tauri::command(rename_all = "snake_case")]
async fn save_svg_pdf(app: tauri::AppHandle, svgs: Vec<String>, dest: String) -> Res<()> {
    let bytes = pdf::svgs_to_pdf(&svgs)?;
    files::write_to(&app, &dest, |d| std::fs::write(d, bytes).map_err(err))
}

/// Sur téléphone : prépare le même PDF puis ouvre le menu « Partager » (imprimante, e-mail, Drive…).
#[tauri::command(rename_all = "snake_case")]
async fn share_svg_pdf(app: tauri::AppHandle, svgs: Vec<String>, file_name: String) -> Res<()> {
    let bytes = pdf::svgs_to_pdf(&svgs)?;
    let path = share::prepare_path(&app.path().app_cache_dir().map_err(err)?, &file_name)?;
    std::fs::write(&path, bytes).map_err(err)?;
    share::share_file(&app, &path, &file_name)
}

/// Ouvre un PDF qui vient d'être enregistré, avec le lecteur habituel de l'ordinateur.
#[tauri::command(rename_all = "snake_case")]
fn open_pdf(app: tauri::AppHandle, path: PathBuf) -> Res<()> {
    let is_pdf = path.extension().is_some_and(|e| e.eq_ignore_ascii_case("pdf"));
    if !is_pdf || !path.is_file() {
        return Err("Ce fichier n’est pas un PDF.".into());
    }
    app.opener().open_path(path.to_string_lossy(), None::<&str>).map_err(err)
}

// ---------- Espace de travail : trouvailles et hypothèses ----------
#[tauri::command(rename_all = "snake_case")]
fn load_workspace(state: S, tree_id: String) -> Res<workspace::Workspace> {
    workspace::load(&*state.db()?, &tree_id)
}

#[tauri::command(rename_all = "snake_case")]
fn create_find(state: S, tree_id: String, input: workspace::Find) -> Res<workspace::Find> {
    rec(&state, "Nouvelle trouvaille", |c| workspace::create_find(c, &tree_id, input))
}

#[tauri::command(rename_all = "snake_case")]
fn update_find(state: S, id: String, values: Map<String, Value>) -> Res<()> {
    rec(&state, "Modification d’une trouvaille", |c| workspace::update_find(c, &id, &values))
}

#[tauri::command(rename_all = "snake_case")]
fn delete_find(state: S, id: String) -> Res<()> {
    // comme pour les documents, le fichier reste pour pouvoir annuler
    rec(&state, "Suppression d’une trouvaille", |c| workspace::delete_find(c, &id).map(|_| ()))
}

#[tauri::command(rename_all = "snake_case")]
fn attach_find(state: S, id: String, person_id: String) -> Res<()> {
    let label = format!("Trouvaille rattachée à {}", person_name(&*state.db()?, &person_id));
    rec(&state, &label, |c| workspace::attach_find(c, &id, &person_id))
}

#[tauri::command(rename_all = "snake_case")]
fn create_hypothesis(state: S, tree_id: String, input: workspace::Hypothesis) -> Res<workspace::Hypothesis> {
    rec(&state, "Nouvelle hypothèse", |c| workspace::create_hypothesis(c, &tree_id, input))
}

#[tauri::command(rename_all = "snake_case")]
fn update_hypothesis(state: S, id: String, values: Map<String, Value>) -> Res<()> {
    rec(&state, "Modification d’une hypothèse", |c| workspace::update_hypothesis(c, &id, &values))
}

#[tauri::command(rename_all = "snake_case")]
fn delete_hypothesis(state: S, id: String) -> Res<()> {
    rec(&state, "Suppression d’une hypothèse", |c| workspace::delete_hypothesis(c, &id))
}

#[tauri::command(rename_all = "snake_case")]
fn add_candidate(state: S, hypothesis_id: String, input: workspace::Candidate) -> Res<workspace::Candidate> {
    rec(&state, "Nouvelle piste", |c| workspace::add_candidate(c, &hypothesis_id, input))
}

#[tauri::command(rename_all = "snake_case")]
fn update_candidate(state: S, id: String, values: Map<String, Value>) -> Res<()> {
    rec(&state, "Modification d’une piste", |c| workspace::update_candidate(c, &id, &values))
}

#[tauri::command(rename_all = "snake_case")]
fn delete_candidate(state: S, id: String) -> Res<()> {
    rec(&state, "Suppression d’une piste", |c| workspace::delete_candidate(c, &id))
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
fn validate_hypothesis(state: S, id: String, candidate_id: String, other_parent: Option<String>) -> Res<String> {
    let label = format!("Piste confirmée : {}", leads::name(&*state.db()?, &candidate_id)?);
    rec(&state, &label, |c| workspace::validate(c, &id, &candidate_id, other_parent.as_deref()))
}

/// Aperçu de la validation : ce qui entrera dans l'arbre, sans rien changer.
#[tauri::command(rename_all = "snake_case")]
fn preview_validate_hypothesis(state: S, id: String, candidate_id: String, other_parent: Option<String>) -> Res<Vec<history::RowChange>> {
    Ok(history::preview(&mut *state.db()?, |c| workspace::validate(c, &id, &candidate_id, other_parent.as_deref()))?.1)
}

/// Écarte une piste en gardant la raison (aperçu puis historique).
#[tauri::command(rename_all = "snake_case")]
fn dismiss_lead(state: S, id: String, reason: String) -> Res<()> {
    let label = format!("Piste écartée : {}", leads::name(&*state.db()?, &id)?);
    rec(&state, &label, |c| leads::dismiss(c, &id, &reason))
}

#[tauri::command(rename_all = "snake_case")]
fn preview_dismiss_lead(state: S, id: String, reason: String) -> Res<Vec<history::RowChange>> {
    Ok(history::preview(&mut *state.db()?, |c| leads::dismiss(c, &id, &reason))?.1)
}

#[tauri::command(rename_all = "snake_case")]
fn restore_lead(state: S, id: String) -> Res<()> {
    let label = format!("Piste reprise : {}", leads::name(&*state.db()?, &id)?);
    rec(&state, &label, |c| leads::restore(c, &id))
}

// ---------- Fusion de deux fiches (aperçu puis historique) ----------
#[tauri::command(rename_all = "snake_case")]
fn preview_merge_persons(state: S, keep: String, drop: String, values: Map<String, Value>) -> Res<Vec<history::RowChange>> {
    Ok(history::preview(&mut *state.db()?, |c| merge::merge_persons(c, &keep, &drop, &values))?.1)
}

#[tauri::command(rename_all = "snake_case")]
fn merge_persons(state: S, keep: String, drop: String, values: Map<String, Value>) -> Res<()> {
    let label = {
        let conn = state.db()?;
        format!("Fusion de deux fiches : {}", person_name(&conn, &keep))
    };
    rec(&state, &label, |c| merge::merge_persons(c, &keep, &drop, &values))
}

// ---------- Documents en double (aperçu puis historique) ----------
#[tauri::command(rename_all = "snake_case")]
async fn duplicate_documents(state: S<'_>, tree_id: String) -> Res<Vec<doc_merge::DuplicateDocument>> {
    let docs = db::load_tree(&*state.db()?, &tree_id)?.documents;
    Ok(doc_merge::find_among(&state.docs_dir, docs))
}

#[tauri::command(rename_all = "snake_case")]
async fn preview_merge_documents(state: S<'_>, tree_id: String) -> Res<Vec<history::RowChange>> {
    Ok(history::preview(&mut *state.db()?, |c| doc_merge::merge_all(c, &state.docs_dir, &tree_id))?.1)
}

#[tauri::command(rename_all = "snake_case")]
async fn merge_documents(state: S<'_>, tree_id: String) -> Res<usize> {
    rec(&state, "Documents en double réunis", |c| doc_merge::merge_all(c, &state.docs_dir, &tree_id))
}

// ---------- Notes personnelles (jamais dans load_tree : voir personal_notes.rs) ----------
#[tauri::command(rename_all = "snake_case")]
fn personal_note(state: S, person_id: String) -> Res<String> {
    personal_notes::get(&*state.db()?, &person_id)
}

// ---------- Sources structurées ----------
#[tauri::command(rename_all = "snake_case")]
fn load_sources(state: S, tree_id: String) -> Res<sources::Sources> {
    sources::load(&*state.db()?, &tree_id)
}

#[tauri::command(rename_all = "snake_case")]
fn preview_source_ops(state: S, tree_id: String, ops: Vec<sources::SourceOp>) -> Res<Vec<history::RowChange>> {
    Ok(history::preview(&mut *state.db()?, |c| sources::run_ops(c, &tree_id, &ops))?.1)
}

#[tauri::command(rename_all = "snake_case")]
fn apply_source_ops(state: S, tree_id: String, label: String, ops: Vec<sources::SourceOp>) -> Res<Vec<Value>> {
    rec(&state, &label, |c| sources::run_ops(c, &tree_id, &ops))
}

/// Sources repérées dans les notes et les actes, prêtes à être créées (rien n'est écrit).
/// Long sur un grand arbre (toutes les notes et tous les actes) : hors du fil principal, la fenêtre ne se fige pas.
#[tauri::command(async, rename_all = "snake_case")]
fn plan_source_import(state: S, tree_id: String) -> Res<sources_import::ImportPlan> {
    sources_import::plan(&*state.db()?, &tree_id)
}

#[tauri::command(rename_all = "snake_case")]
fn preview_source_import(state: S, plan: sources_import::ImportPlan) -> Res<Vec<history::RowChange>> {
    Ok(history::preview(&mut *state.db()?, |c| sources_import::apply(c, &plan))?.1)
}

#[tauri::command(rename_all = "snake_case")]
fn apply_source_import(state: S, plan: sources_import::ImportPlan) -> Res<()> {
    rec(&state, "Reprise des sources des notes et des actes", |c| sources_import::apply(c, &plan))
}

// ---------- Aperçu et historique des modifications (voir docs/HISTORIQUE.md) ----------
#[tauri::command(rename_all = "snake_case")]
fn preview_ops(state: S, tree_id: String, ops: Vec<history::Op>) -> Res<Vec<history::RowChange>> {
    history::preview_ops(&mut *state.db()?, &tree_id, &ops)
}

#[tauri::command(rename_all = "snake_case")]
fn apply_ops(state: S, tree_id: String, label: String, ops: Vec<history::Op>) -> Res<history::Applied> {
    history::apply_ops(&mut *state.db()?, &tree_id, &label, "local", &ops)
}

#[tauri::command(rename_all = "snake_case")]
fn list_history(state: S, tree_id: String, limit: Option<i64>, offset: Option<i64>) -> Res<Vec<history::ChangeSummary>> {
    history::list(&*state.db()?, &tree_id, limit.unwrap_or(100), offset.unwrap_or(0))
}

#[tauri::command(rename_all = "snake_case")]
fn history_change(state: S, id: i64) -> Res<history::ChangeDetail> {
    history::detail(&*state.db()?, id)
}

#[tauri::command(rename_all = "snake_case")]
fn preview_undo(state: S, tree_id: String, ids: Vec<i64>) -> Res<history::UndoPreview> {
    history::preview_undo(&mut *state.db()?, &tree_id, &ids)
}

#[tauri::command(rename_all = "snake_case")]
fn undo_changes(state: S, tree_id: String, ids: Vec<i64>, label: String) -> Res<history::ChangeSummary> {
    history::undo(&mut *state.db()?, &tree_id, &ids, &label)
}

#[tauri::command(rename_all = "snake_case")]
fn revert_targets(state: S, tree_id: String, id: i64) -> Res<Vec<i64>> {
    history::revert_targets(&*state.db()?, &tree_id, id)
}

// ---------- Carte des lieux ----------
/// Positions déjà connues (en cache) parmi les lieux demandés.
#[tauri::command(rename_all = "snake_case")]
fn list_places(state: S, names: Vec<String>) -> Res<Vec<places::Place>> {
    places::list(&*state.db()?, &names)
}

/// Cherche un lieu sur Internet, dans les pays donnés (« it », « fr,lu ») ou dans le monde entier.
#[tauri::command(rename_all = "snake_case")]
async fn search_place(query: String, countries: String) -> Res<Vec<places::Hit>> {
    places::search(&query, &countries).await
}

/// Garde le résultat de la recherche automatique ; sans position, le lieu est noté introuvable.
#[tauri::command(rename_all = "snake_case")]
fn save_found_place(state: S, name: String, found: Option<places::Suggestion>, precision: String, method: i64) -> Res<places::Place> {
    places::save_found(&*state.db()?, &name, found.as_ref(), &precision, method)
}

/// Position choisie à la main pour un lieu.
#[tauri::command(rename_all = "snake_case")]
fn set_place(state: S, name: String, lat: f64, lon: f64, label: String) -> Res<places::Place> {
    if !(-90.0..=90.0).contains(&lat) || !(-180.0..=180.0).contains(&lon) {
        return Err("Position invalide.".into());
    }
    places::set_manual(&*state.db()?, &name, &places::Suggestion { lat, lon, label })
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

/// Sur téléphone : la version publiée plus récente que celle-ci, avec l'adresse de son APK (voir apk.rs).
#[tauri::command(rename_all = "snake_case")]
async fn check_apk_update(app: tauri::AppHandle) -> Res<Option<apk::ApkUpdate>> {
    let found = apk::check(&app.package_info().version.to_string()).await?;
    if let (None, Ok(cache)) = (&found, app.path().app_cache_dir()) {
        apk::forget(&cache);
    }
    Ok(found)
}

/// Télécharge l'APK de la nouvelle version, en donnant le pourcentage, puis ouvre l'installation d'Android.
#[tauri::command(rename_all = "snake_case")]
async fn install_apk_update(app: tauri::AppHandle, update: apk::ApkUpdate, on_progress: tauri::ipc::Channel<u8>) -> Res<()> {
    apk::check_origin(&update.url)?;
    let cache = app.path().app_cache_dir().map_err(err)?;
    let path = apk::download(&cache, &update, |p| {
        let _ = on_progress.send(p);
    })
    .await?;
    share::install_apk(&app, &path)
}

/// En secours, quand l'application n'y arrive pas : le navigateur du téléphone télécharge l'APK.
#[tauri::command(rename_all = "snake_case")]
fn open_apk_update(app: tauri::AppHandle, url: String) -> Res<()> {
    apk::check_origin(&url)?;
    app.opener().open_url(url, None::<&str>).map_err(err)
}

#[tauri::command(rename_all = "snake_case")]
fn open_data_folder(app: tauri::AppHandle, state: S) -> Res<()> {
    app.opener().open_path(state.data_dir.to_string_lossy(), None::<&str>).map_err(err)
}

#[tauri::command(rename_all = "snake_case")]
async fn export_archive(app: tauri::AppHandle, state: S<'_>, tree_id: String, dest: String) -> Res<()> {
    files::write_to(&app, &dest, |d| archive::export_zip(&*state.db()?, &state.docs_dir, &tree_id, d))
}

/// Visionneuse du site familial, construite avec l'interface (npm run build) et embarquée avec elle.
fn site_viewer(app: &tauri::AppHandle) -> String {
    app.asset_resolver()
        .get("site-familial.txt".into())
        .map(|a| String::from_utf8_lossy(&a.bytes).into_owned())
        .unwrap_or_default()
}

// ---------- Exporter ou envoyer, tout l'arbre ou une branche (voir src-tauri/src/branch.rs) ----------
#[tauri::command(rename_all = "snake_case")]
async fn preview_branch(state: S<'_>, tree_id: String, options: branch::BranchOptions) -> Res<branch::BranchSummary> {
    branch::preview(&*state.db()?, &tree_id, &options)
}

/// Enregistre la branche à l'endroit choisi.
#[tauri::command(rename_all = "snake_case")]
async fn export_branch(
    app: tauri::AppHandle,
    state: S<'_>,
    tree_id: String,
    dest: String,
    options: branch::BranchOptions,
) -> Res<branch::BranchSummary> {
    let viewer = site_viewer(&app);
    files::write_to(&app, &dest, |d| branch::export(&*state.db()?, &state.docs_dir, &tree_id, d, &options, &viewer))
}

/// Sur téléphone : prépare la branche puis ouvre le menu « Partager » (e-mail, messages, Drive…).
#[tauri::command(rename_all = "snake_case")]
async fn share_branch(
    app: tauri::AppHandle,
    state: S<'_>,
    tree_id: String,
    file_name: String,
    options: branch::BranchOptions,
) -> Res<branch::BranchSummary> {
    let viewer = site_viewer(&app);
    let path = share::prepare_path(&app.path().app_cache_dir().map_err(err)?, &file_name)?;
    let summary = branch::export(&*state.db()?, &state.docs_dir, &tree_id, &path, &options, &viewer)?;
    share::share_file(&app, &path, &summary.name)?;
    Ok(summary)
}

/// Montre un fichier qui vient d'être enregistré, dans le gestionnaire de fichiers de l'ordinateur.
#[tauri::command(rename_all = "snake_case")]
fn show_in_folder(app: tauri::AppHandle, path: PathBuf) -> Res<()> {
    if !path.is_file() {
        return Err("Ce fichier a été déplacé ou supprimé.".into());
    }
    app.opener().reveal_item_in_dir(path).map_err(err)
}

#[tauri::command(rename_all = "snake_case")]
async fn import_file(app: tauri::AppHandle, state: S<'_>, path: String) -> Res<Tree> {
    files::read_import(&app, &path, |p| archive::import(&mut *state.db()?, &state.docs_dir, p))
}

// ---------- Mettre à jour un arbre depuis une sauvegarde (voir src-tauri/src/update.rs) ----------

#[derive(Serialize)]
struct UpdatePreview {
    summary: update::Summary,
    rows: Vec<history::RowChange>,
}

#[derive(Serialize)]
struct UpdateDone {
    summary: update::Summary,
    change: Option<history::ChangeSummary>,
}

#[tauri::command(rename_all = "snake_case")]
async fn preview_update_from_file(app: tauri::AppHandle, state: S<'_>, tree_id: String, path: String, replace: bool) -> Res<UpdatePreview> {
    files::read_import(&app, &path, |p| {
        let (summary, rows) = history::preview(&mut *state.db()?, |c| update::update_tree(c, &state.docs_dir, &tree_id, p, replace, false))?;
        Ok(UpdatePreview { summary, rows })
    })
}

#[tauri::command(rename_all = "snake_case")]
async fn update_from_file(app: tauri::AppHandle, state: S<'_>, tree_id: String, path: String, replace: bool) -> Res<UpdateDone> {
    files::read_import(&app, &path, |p| {
        let (summary, change) = history::record(&mut *state.db()?, "Mise à jour depuis une sauvegarde", "sauvegarde", |c| {
            update::update_tree(c, &state.docs_dir, &tree_id, p, replace, true)
        })?;
        Ok(UpdateDone { summary, change })
    })
}

// ---------- Synchronisation par dossier partagé (voir src-tauri/src/sync.rs) ----------
// Pour Google Drive (src-tauri/src/gdrive.rs), le dossier partagé est une copie locale du dossier
// Drive : on la met à jour (pull) avant de lire et on envoie (push) ce qui y a été écrit.

/// Met à jour la copie locale d'un arbre synchronisé par Google Drive (rien pour un dossier ordinaire).
async fn drive_mirror(state: &AppState, tree_id: &str, pull: bool, push: bool) -> Res<()> {
    drive_exchange(state, tree_id, pull, push, &|_, _| {}).await
}

async fn drive_exchange(state: &AppState, tree_id: &str, pull: bool, push: bool, progress: gdrive::OnProgress<'_>) -> Res<()> {
    let link = {
        let conn = state.db()?;
        sync::link(&conn, tree_id)?
    };
    let Some(l) = link else { return Ok(()) };
    let Some(folder_id) = l.drive_folder() else { return Ok(()) };
    let _one_at_a_time = state.drive_lock.lock().await;
    let drive = gdrive::Drive::open(&state.data_dir).await?;
    let m = gdrive::Mirror { tree_id, folder_id, cache: std::path::Path::new(&l.folder), own_device: &l.device_id, docs: &state.docs_dir, light: sync::LIGHT };
    if pull {
        drive.pull(&m, progress).await?;
    }
    if push {
        drive.push(&m, progress).await?;
    }
    Ok(())
}

/// Où en est l'échange du premier envoi ou du premier téléchargement, en octets.
#[derive(serde::Serialize, Clone)]
struct DriveProgress {
    done: u64,
    total: u64,
}

type ProgressChannel = tauri::ipc::Channel<DriveProgress>;

/// Pendant un long échange, l'écran du téléphone reste allumé : éteint, Android arrêterait l'application.
struct Awake;

impl Awake {
    fn new() -> Awake {
        #[cfg(target_os = "android")]
        google_android::keep_awake(true);
        Awake
    }
}

impl Drop for Awake {
    fn drop(&mut self) {
        #[cfg(target_os = "android")]
        google_android::keep_awake(false);
    }
}

#[tauri::command(rename_all = "snake_case")]
async fn sync_status(state: S<'_>, tree_id: String) -> Res<sync::Status> {
    // Google Drive : on en profite pour recevoir puis envoyer les fichiers en attente
    // (status écrit la liste des lieux corrigés à la main de cet ordinateur)
    let mut problem = drive_mirror(&state, &tree_id, true, false).await.err();
    let mut s = {
        let conn = state.db()?;
        sync::settle_documents(&conn, &state.docs_dir, &tree_id)?;
        sync::status(&conn, &tree_id)?
    };
    if problem.is_none() {
        problem = drive_mirror(&state, &tree_id, false, true).await.err();
    }
    if problem.is_some() {
        s.reachable = false;
        s.problem = problem;
    }
    Ok(s)
}

#[tauri::command(rename_all = "snake_case")]
async fn sync_default_device_name() -> String {
    #[cfg(target_os = "android")]
    return google_android::device_name().await;
    #[cfg(not(target_os = "android"))]
    sync::default_device_name()
}

#[tauri::command(rename_all = "snake_case")]
async fn sync_share(state: S<'_>, tree_id: String, folder: PathBuf, device_name: String) -> Res<sync::Link> {
    sync::share(&*state.db()?, &state.docs_dir, &tree_id, &folder, &device_name)
}

#[tauri::command(rename_all = "snake_case")]
async fn sync_join(state: S<'_>, folder: PathBuf, device_name: String) -> Res<Tree> {
    sync::join(&mut *state.db()?, &state.docs_dir, &folder, &device_name)
}

#[tauri::command(rename_all = "snake_case")]
async fn sync_send(state: S<'_>, tree_id: String) -> Res<usize> {
    let n = {
        let conn = state.db()?;
        sync::send(&conn, &state.docs_dir, &tree_id)?
    };
    drive_mirror(&state, &tree_id, false, true).await?;
    Ok(n)
}

#[tauri::command(rename_all = "snake_case")]
async fn sync_incoming(state: S<'_>, tree_id: String) -> Res<sync::Incoming> {
    drive_mirror(&state, &tree_id, true, false).await?;
    sync::incoming(&mut *state.db()?, &state.docs_dir, &tree_id)
}

#[tauri::command(rename_all = "snake_case")]
async fn sync_receive(state: S<'_>, tree_id: String, uids: Vec<String>) -> Res<Option<history::ChangeSummary>> {
    sync::receive(&mut *state.db()?, &state.docs_dir, &tree_id, &uids)
}

#[tauri::command(rename_all = "snake_case")]
async fn sync_rename_device(state: S<'_>, tree_id: String, name: String) -> Res<()> {
    {
        let conn = state.db()?;
        sync::rename_device(&conn, &tree_id, &name)?;
    }
    // le nouveau nom part tout de suite (s'il n'y a pas Internet, il partira plus tard)
    let _ = drive_mirror(&state, &tree_id, false, true).await;
    Ok(())
}

#[tauri::command(rename_all = "snake_case")]
fn sync_unlink(state: S, tree_id: String) -> Res<()> {
    let conn = state.db()?;
    let drive = sync::link(&conn, &tree_id)?.is_some_and(|l| l.drive_folder().is_some());
    sync::unlink(&conn, &tree_id)?;
    if drive {
        // la copie locale ne sert plus ; le dossier sur Google Drive reste
        let _ = std::fs::remove_dir_all(gdrive::cache_dir(&state.data_dir, &tree_id));
    }
    Ok(())
}

/// Arbres synchronisés ici (par Google Drive ou un dossier) : la liste des arbres le dit.
#[tauri::command(rename_all = "snake_case")]
fn synced_trees(state: S) -> Res<Vec<String>> {
    sync::linked_trees(&*state.db()?)
}

// ---------- Google Drive ----------
#[tauri::command(rename_all = "snake_case")]
fn google_drive_available() -> bool {
    gdrive::available()
}

#[tauri::command(rename_all = "snake_case")]
fn google_drive_account(state: S) -> Option<gdrive::AccountInfo> {
    gdrive::account(&state.data_dir)
}

/// Ouvre la page de connexion de Google dans le navigateur et attend la réponse.
#[tauri::command(rename_all = "snake_case")]
async fn google_drive_connect(app: tauri::AppHandle, state: S<'_>) -> Res<gdrive::AccountInfo> {
    #[cfg(target_os = "android")]
    {
        let _ = app;
        gdrive::connect(&state.data_dir).await
    }
    #[cfg(not(target_os = "android"))]
    gdrive::connect(&state.data_dir, |url| app.opener().open_url(url, None::<&str>).map_err(err)).await
}

#[tauri::command(rename_all = "snake_case")]
async fn google_drive_disconnect(state: S<'_>) -> Res<()> {
    gdrive::disconnect(&state.data_dir).await;
    Ok(())
}

/// Partage un arbre sur Google Drive.
#[tauri::command(rename_all = "snake_case")]
async fn sync_share_drive(state: S<'_>, tree_id: String, device_name: String, on_progress: ProgressChannel) -> Res<sync::Link> {
    let _awake = Awake::new();
    let drive = gdrive::Drive::open(&state.data_dir).await?;
    let name = {
        let conn = state.db()?;
        if sync::link(&conn, &tree_id)?.is_some() {
            return Err("Cet arbre est déjà synchronisé.".into());
        }
        sync::shared_folder_name(&db::load_tree(&conn, &tree_id)?.tree.name)
    };
    let folder_id = drive.create_tree_folder(&tree_id, &name).await?;
    let cache = gdrive::cache_dir(&state.data_dir, &tree_id);
    let _ = std::fs::remove_dir_all(&cache); // reste d'un ancien partage
    {
        let conn = state.db()?;
        sync::share_into(&conn, &state.docs_dir, &tree_id, &cache, &device_name, Some(&format!("gdrive:{folder_id}")))?;
    }
    // envoi de l'état de départ ; s'il est interrompu, il reprendra à la prochaine vérification
    drive_exchange(&state, &tree_id, false, true, &|done, total| {
        let _ = on_progress.send(DriveProgress { done, total });
    })
    .await?;
    let conn = state.db()?;
    sync::link(&conn, &tree_id)?.ok_or_else(|| "Cet arbre n’est pas synchronisé.".into())
}

/// Arbres partagés sur Google Drive (avec le même compte Google) que cet ordinateur peut rejoindre.
#[tauri::command(rename_all = "snake_case")]
async fn google_drive_trees(state: S<'_>) -> Res<Vec<gdrive::SharedTree>> {
    gdrive::Drive::open(&state.data_dir).await?.shared_trees().await
}

/// Arrête le téléchargement d'un arbre qu'on rejoint (rien si aucun n'est en cours).
#[tauri::command(rename_all = "snake_case")]
fn sync_join_stop(state: S) {
    state.join_stop.notify_waiters();
}

/// Rejoint un arbre partagé sur Google Drive : télécharge son dossier puis fait comme pour un dossier partagé.
#[tauri::command(rename_all = "snake_case")]
async fn sync_join_drive(state: S<'_>, folder_id: String, tree_id: String, device_name: String, on_progress: ProgressChannel) -> Res<Tree> {
    let _awake = Awake::new();
    {
        let conn = state.db()?;
        if let Some(l) = sync::link(&conn, &tree_id)? {
            if l.drive_folder() == Some(folder_id.as_str()) {
                return db::load_tree(&conn, &tree_id).map(|d| d.tree);
            }
            return Err("Cet arbre est déjà synchronisé autrement sur cet appareil.".into());
        }
    }
    let cache = gdrive::cache_dir(&state.data_dir, &tree_id);
    {
        let _one_at_a_time = state.drive_lock.lock().await;
        let drive = gdrive::Drive::open(&state.data_dir).await?;
        let m = gdrive::Mirror { tree_id: &tree_id, folder_id: &folder_id, cache: &cache, own_device: "", docs: &state.docs_dir, light: sync::LIGHT };
        let progress = |done, total| {
            let _ = on_progress.send(DriveProgress { done, total });
        };
        tokio::select! {
            pulled = drive.pull(&m, &progress) => { pulled?; }
            () = state.join_stop.notified() => {
                return Err("Téléchargement arrêté. Il reprendra où il en était si vous rejoignez de nouveau cet arbre.".into());
            }
        }
    }
    let tree = {
        let mut conn = state.db()?;
        let tree = sync::join(&mut conn, &state.docs_dir, &cache, &device_name)?;
        sync::set_remote(&conn, &tree_id, Some(&format!("gdrive:{folder_id}")))?;
        tree
    };
    // annonce cet ordinateur aux autres (s'il n'y a pas Internet, ce sera fait plus tard)
    let _ = drive_mirror(&state, &tree_id, false, true).await;
    Ok(tree)
}

// ---------- Fichiers servis à l'interface : doc://localhost/<chemin de stockage>[?mini=<taille>] ----------
fn serve_document(docs_dir: &Path, thumbs_dir: &Path, uri: &tauri::http::Uri) -> tauri::http::Response<Vec<u8>> {
    let not_found = || tauri::http::Response::builder().status(404).body(Vec::new()).unwrap();
    let Ok(rel) = percent_decode_str(uri.path().trim_start_matches('/')).decode_utf8() else {
        return not_found();
    };
    let Some(path) = storage::resolve(docs_dir, &rel) else {
        return not_found();
    };
    let found = |mime: &str, bytes: Vec<u8>| {
        tauri::http::Response::builder()
            .header("Content-Type", mime)
            .header("Cache-Control", "private, max-age=31536000, immutable")
            .body(bytes)
            .unwrap()
    };
    if let Some((bytes, mime)) = thumbs::size_from_query(uri.query()).and_then(|size| thumbs::thumbnail(thumbs_dir, &rel, &path, size)) {
        return found(mime, bytes);
    }
    match std::fs::read(&path) {
        Ok(bytes) => found(storage::mime_from_ext(&rel), bytes),
        Err(_) => not_found(),
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default();
    // Mises à jour : voir src/lib/updates.tsx et docs/MISES-A-JOUR.md (sur Android, c'est le magasin
    // d'applications ou un nouvel APK qui s'en charge)
    #[cfg(desktop)]
    let builder = builder
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init());
    #[cfg(target_os = "android")]
    let builder = builder.plugin(share::init()).plugin(google_android::init());
    builder
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_fs::init())
        // lecture (et vignettes) hors du fil de l'interface : une grande image ne fige plus la fenêtre
        .register_asynchronous_uri_scheme_protocol("doc", |ctx, request, responder| {
            let state = ctx.app_handle().state::<AppState>();
            let (docs_dir, thumbs_dir) = (state.docs_dir.clone(), state.thumbs_dir.clone());
            tauri::async_runtime::spawn_blocking(move || responder.respond(serve_document(&docs_dir, &thumbs_dir, request.uri())));
        })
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
                // fond OSM France (noms en français) ; l'ancien dossier « tuiles » (fond international) n'est plus lu
                tiles_dir: data_dir.join("tuiles-fr"),
                thumbs_dir: data_dir.join("vignettes"),
                data_dir,
                docs_dir,
                drive_lock: tokio::sync::Mutex::new(()),
                join_stop: tokio::sync::Notify::new(),
                research: research::Jobs::default(),
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            preview_merge_persons,
            merge_persons,
            duplicate_documents,
            preview_merge_documents,
            merge_documents,
            personal_note,
            load_sources,
            preview_source_ops,
            apply_source_ops,
            plan_source_import,
            preview_source_import,
            apply_source_import,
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
            save_svg_pdf,
            share_svg_pdf,
            open_pdf,
            app_info,
            check_apk_update,
            install_apk_update,
            open_apk_update,
            open_data_folder,
            export_archive,
            preview_branch,
            export_branch,
            share_branch,
            show_in_folder,
            sync_status,
            sync_default_device_name,
            sync_share,
            sync_join,
            sync_send,
            sync_incoming,
            sync_receive,
            sync_rename_device,
            sync_unlink,
            synced_trees,
            sync_join_stop,
            google_drive_available,
            google_drive_account,
            google_drive_connect,
            google_drive_disconnect,
            sync_share_drive,
            google_drive_trees,
            sync_join_drive,
            import_file,
            preview_update_from_file,
            update_from_file,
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
            preview_validate_hypothesis,
            dismiss_lead,
            preview_dismiss_lead,
            restore_lead,
            preview_ops,
            apply_ops,
            list_history,
            history_change,
            preview_undo,
            undo_changes,
            revert_targets,
            open_link,
            search_insee_deaths,
            claude_status,
            read_document_with_claude,
            translate_with_claude,
            list_document_readings,
            set_reading_status,
            correct_reading,
            preview_research,
            start_research,
            stop_research,
            list_research,
            delete_research,
            preview_keep_research_person,
            keep_research_person,
            mark_research_kept,
            insee_request_code,
            insee_confirm_code,
            insee_account,
            insee_forget_account,
            list_places,
            search_place,
            save_found_place,
            set_place,
            forget_place,
        ])
        .build(tauri::generate_context!())
        .expect("impossible de démarrer l’application")
        .run(|app, event| {
            // une recherche lancée ne continue pas à consommer l'abonnement une fois l'application fermée
            if let tauri::RunEvent::Exit = event {
                app.state::<AppState>().research.stop_all();
            }
        });
}
