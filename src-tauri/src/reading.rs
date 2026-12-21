//! Aide à la lecture des actes anciens, par Claude Code installé sur l'ordinateur.
//!
//! L'application ne se connecte jamais elle-même à Claude : elle lance le programme
//! `claude` (Claude Code, tel que publié par Anthropic) que la personne a installé et
//! connecté à son propre abonnement. Aucun identifiant ne passe par l'application, et
//! rien n'est facturé ailleurs que sur cet abonnement.
//!
//! Le document est copié dans un dossier temporaire ; Claude Code n'a que l'outil de
//! lecture de fichiers (pas de commandes, pas d'écriture, pas de web) et ne voit que ce dossier.

use crate::db::{err, new_id, now, Res};
use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use serde_json::Value;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::time::Duration;
use tokio::io::AsyncWriteExt;

const TIMEOUT: Duration = Duration::from_secs(300);

#[derive(Serialize, Debug)]
pub struct ClaudeInfo {
    pub path: String,
    pub version: String,
}

fn exe_names() -> &'static [&'static str] {
    if cfg!(windows) {
        &["claude.exe", "claude.cmd"]
    } else {
        &["claude"]
    }
}

/// Dossiers où Claude Code s'installe d'habitude. Une application lancée depuis le Dock
/// ou le menu Démarrer n'hérite pas toujours du PATH du terminal : on les essaie aussi.
fn usual_dirs() -> Vec<PathBuf> {
    let mut dirs: Vec<PathBuf> = std::env::var_os("PATH").map(|p| std::env::split_paths(&p).collect()).unwrap_or_default();
    let home = std::env::var_os(if cfg!(windows) { "USERPROFILE" } else { "HOME" }).map(PathBuf::from);
    if let Some(h) = &home {
        dirs.push(h.join(".local").join("bin"));
        dirs.push(h.join(".claude").join("local"));
        dirs.push(h.join(".npm-global").join("bin"));
        dirs.push(h.join(".bun").join("bin"));
    }
    if cfg!(windows) {
        if let Some(a) = std::env::var_os("APPDATA") {
            dirs.push(PathBuf::from(a).join("npm"));
        }
    } else {
        dirs.push("/opt/homebrew/bin".into());
        dirs.push("/usr/local/bin".into());
        dirs.push("/usr/bin".into());
    }
    dirs
}

pub fn find_claude() -> Option<PathBuf> {
    usual_dirs()
        .into_iter()
        .flat_map(|d| exe_names().iter().map(move |n| d.join(n)))
        .find(|p| p.is_file())
}

/// PATH donné à Claude Code : celui de l'application plus les dossiers habituels
/// (une installation par npm a besoin de trouver `node`).
fn child_path(claude: &Path) -> std::ffi::OsString {
    let mut dirs = vec![claude.parent().map(Path::to_path_buf).unwrap_or_default()];
    dirs.extend(usual_dirs());
    std::env::join_paths(dirs).unwrap_or_default()
}

fn command(claude: &Path) -> tokio::process::Command {
    let mut c = tokio::process::Command::new(claude);
    c.env("PATH", child_path(claude)).kill_on_drop(true);
    #[cfg(windows)]
    {
        // pas de fenêtre noire
        c.creation_flags(0x0800_0000);
    }
    c
}

pub async fn claude_info() -> Option<ClaudeInfo> {
    let path = find_claude()?;
    let out = tokio::time::timeout(Duration::from_secs(15), command(&path).arg("--version").stdin(Stdio::null()).output())
        .await
        .ok()?
        .ok()?;
    if !out.status.success() {
        return None;
    }
    Some(ClaudeInfo {
        path: path.to_string_lossy().into(),
        version: String::from_utf8_lossy(&out.stdout).trim().to_string(),
    })
}

/// Consigne envoyée à Claude Code (par l'entrée standard, pour éviter tout souci de guillemets).
pub fn prompt(file_name: &str, title: &str, kind: &str) -> String {
    format!(
        "Tu aides une personne, souvent âgée, à lire un document de généalogie ancien \
(acte d'état civil, registre paroissial, recensement, lettre…).\n\
Le document est le fichier ./{file_name} du dossier courant (titre donné : « {title} », type : {kind}). \
Ouvre-le avec l'outil Read, puis réponds en français, en texte simple sans Markdown, avec exactement deux parties :\n\
TRANSCRIPTION\n\
Le texte tel qu'il est écrit, ligne à ligne, avec l'orthographe d'origine. Écris [illisible] pour ce que tu ne peux pas lire \
et ajoute [?] après un mot incertain.\n\
EN CLAIR\n\
Quelques phrases simples : le type d'acte, la date, le lieu, chaque personne avec son âge, son métier, son domicile \
et son lien avec les autres. Mets les dates au format 12 mars 1852.\n\
N'invente rien : si une information n'est pas lisible, dis-le. N'utilise aucun autre outil que Read."
    )
}

/// Lit la sortie `--output-format json` de Claude Code.
pub fn parse_output(stdout: &str) -> Res<String> {
    let v: Value = serde_json::from_str(stdout.trim()).map_err(|_| "Réponse illisible de Claude Code.".to_string())?;
    let text = v.get("result").and_then(|r| r.as_str()).unwrap_or("").trim().to_string();
    if v.get("is_error").and_then(|e| e.as_bool()) == Some(true) || text.is_empty() {
        let lower = text.to_lowercase();
        if lower.contains("log in") || lower.contains("login") || lower.contains("/login") {
            return Err("Claude Code n’est pas connecté. Ouvrez un terminal, tapez « claude » et connectez-vous avec votre compte Claude.".into());
        }
        if lower.contains("limit") {
            return Err("La limite d’utilisation de votre abonnement Claude est atteinte pour le moment. Réessayez plus tard.".into());
        }
        return Err(if text.is_empty() { "Claude Code n’a rien répondu.".into() } else { format!("Claude Code n’a pas pu lire le document : {text}") });
    }
    Ok(text)
}

/// Fait lire le document par Claude Code et renvoie la transcription.
pub async fn read_document(file: &Path, ext: &str, title: &str, kind: &str) -> Res<String> {
    let claude = find_claude().ok_or("Claude Code n’est pas installé sur cet ordinateur.")?;
    let dir = std::env::temp_dir().join(format!("arbre-lecture-{}", uuid::Uuid::new_v4()));
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let name = format!("acte.{ext}");
    let result = async {
        std::fs::copy(file, dir.join(&name)).map_err(|e| format!("Copie du document impossible : {e}"))?;
        let mut child = command(&claude)
            .current_dir(&dir)
            .args([
                "-p",
                "--output-format",
                "json",
                "--tools",
                "Read",
                "--allowedTools",
                "Read",
                "--max-turns",
                "6",
                "--no-session-persistence",
                "--strict-mcp-config",
                "--disable-slash-commands",
            ])
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .spawn()
            .map_err(|e| format!("Impossible de lancer Claude Code : {e}"))?;
        if let Some(mut stdin) = child.stdin.take() {
            stdin.write_all(prompt(&name, title, kind).as_bytes()).await.map_err(|e| e.to_string())?;
        }
        let out = tokio::time::timeout(TIMEOUT, child.wait_with_output())
            .await
            .map_err(|_| "Claude Code met trop de temps à répondre. Réessayez.".to_string())?
            .map_err(|e| e.to_string())?;
        let stdout = String::from_utf8_lossy(&out.stdout);
        if stdout.trim().is_empty() {
            let err = String::from_utf8_lossy(&out.stderr);
            return parse_output(&serde_json::json!({ "is_error": true, "result": err.trim() }).to_string());
        }
        parse_output(&stdout)
    }
    .await;
    let _ = std::fs::remove_dir_all(&dir);
    result
}

// ---------- Lectures gardées ----------
// Chaque lecture faite par un outil d'IA est enregistrée avec son document, pour ne pas
// avoir à la redemander. Elle reste « à vérifier » tant qu'on ne l'a pas relue sur l'original.
// La table est suivie par l'historique (donc annulable et synchronisée) et fait partie
// des sauvegardes .zip.

const SCHEMA: &str = r#"
create table if not exists document_readings (
  id          text primary key,
  tree_id     text not null references trees(id) on delete cascade,
  document_id text not null references documents(id) on delete cascade,
  tool        text not null,
  text        text not null,
  status      text not null default 'a-verifier' check (status in ('a-verifier', 'verifiee')),
  created_at  text not null
);
create index if not exists document_readings_doc on document_readings(document_id);
"#;

pub fn init(conn: &Connection) -> Res<()> {
    conn.execute_batch(SCHEMA).map_err(err)
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Default)]
#[serde(default)]
pub struct Reading {
    pub id: String,
    pub tree_id: String,
    pub document_id: String,
    /// outil qui a lu : « Claude » (par Claude Code)
    pub tool: String,
    pub text: String,
    /// « a-verifier » ou « verifiee »
    pub status: String,
    pub created_at: String,
}

fn from_row(r: &rusqlite::Row) -> rusqlite::Result<Reading> {
    Ok(Reading {
        id: r.get("id")?,
        tree_id: r.get("tree_id")?,
        document_id: r.get("document_id")?,
        tool: r.get("tool")?,
        text: r.get("text")?,
        status: r.get("status")?,
        created_at: r.get("created_at")?,
    })
}

pub fn insert(conn: &Connection, r: &Reading) -> Res<()> {
    let status = if r.status == "verifiee" { "verifiee" } else { "a-verifier" };
    conn.execute(
        "insert into document_readings (id, tree_id, document_id, tool, text, status, created_at)
         values (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
        params![r.id, r.tree_id, r.document_id, r.tool, r.text, status, r.created_at],
    )
    .map_err(err)?;
    Ok(())
}

/// Garde une nouvelle lecture d'un document (la plus récente est montrée en premier).
pub fn save(conn: &Connection, tree_id: &str, document_id: &str, tool: &str, text: &str) -> Res<Reading> {
    let r = Reading {
        id: new_id(),
        tree_id: tree_id.into(),
        document_id: document_id.into(),
        tool: tool.into(),
        text: text.trim().into(),
        status: "a-verifier".into(),
        created_at: now(),
    };
    insert(conn, &r)?;
    Ok(r)
}

fn query(conn: &Connection, sql: &str, arg: &str) -> Res<Vec<Reading>> {
    let mut st = conn.prepare(sql).map_err(err)?;
    let rows = st.query_map([arg], from_row).map_err(err)?;
    rows.collect::<Result<_, _>>().map_err(err)
}

/// Lectures d'un document, la plus récente d'abord.
pub fn list(conn: &Connection, document_id: &str) -> Res<Vec<Reading>> {
    query(conn, "select * from document_readings where document_id = ?1 order by created_at desc, rowid desc", document_id)
}

/// Toutes les lectures d'un arbre (sauvegarde .zip).
pub fn load_all(conn: &Connection, tree_id: &str) -> Res<Vec<Reading>> {
    query(conn, "select * from document_readings where tree_id = ?1 order by created_at, rowid", tree_id)
}

pub fn set_status(conn: &Connection, id: &str, status: &str) -> Res<()> {
    if !["a-verifier", "verifiee"].contains(&status) {
        return Err(format!("État inconnu : {status}"));
    }
    let n = conn.execute("update document_readings set status = ?2 where id = ?1", params![id, status]).map_err(err)?;
    if n == 0 {
        return Err("Cette lecture n’existe plus.".into());
    }
    Ok(())
}

/// Reprend les lectures d'une sauvegarde, avec les nouveaux identifiants des documents.
pub fn import_into(conn: &Connection, tree_id: &str, readings: &[Reading], did: &HashMap<String, String>) -> Res<()> {
    for r in readings {
        let Some(doc) = did.get(&r.document_id) else { continue };
        insert(conn, &Reading { id: new_id(), tree_id: tree_id.into(), document_id: doc.clone(), ..r.clone() })?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn consigne() {
        let p = prompt("acte.jpg", "Naissance de Julie", "acte");
        assert!(p.contains("./acte.jpg"));
        assert!(p.contains("TRANSCRIPTION") && p.contains("EN CLAIR"));
    }

    #[test]
    fn sortie() {
        assert_eq!(parse_output(r#"{"type":"result","is_error":false,"result":" TRANSCRIPTION\nL'an mil… "}"#).unwrap(), "TRANSCRIPTION\nL'an mil…");
        assert!(parse_output(r#"{"is_error":true,"result":"Invalid API key · Please run /login"}"#).unwrap_err().contains("pas connecté"));
        assert!(parse_output(r#"{"is_error":true,"result":"Claude usage limit reached"}"#).unwrap_err().contains("limite"));
        assert!(parse_output("pas du json").is_err());
    }

    #[test]
    fn cherche_claude() {
        // ne plante pas, qu'il soit installé ou non
        let _ = find_claude();
    }

    /// Faux `claude` : vérifie l'aller-retour (consigne par l'entrée standard, fichier copié, JSON lu).
    #[cfg(unix)]
    #[test]
    fn lance_claude_code() {
        use std::os::unix::fs::PermissionsExt;
        let bin = tempfile::tempdir().unwrap();
        let fake = bin.path().join("claude");
        std::fs::write(
            &fake,
            "#!/bin/sh\nprompt=$(cat)\ncase \"$prompt\" in *acte.jpg*) ;; *) exit 1;; esac\n\
test -f acte.jpg || exit 2\n\
printf '%s' '{\"is_error\":false,\"result\":\"TRANSCRIPTION ok\"}'\n",
        )
        .unwrap();
        std::fs::set_permissions(&fake, std::fs::Permissions::from_mode(0o755)).unwrap();
        let doc = bin.path().join("doc.jpg");
        std::fs::write(&doc, b"image").unwrap();
        let old = std::env::var_os("PATH").unwrap_or_default();
        std::env::set_var("PATH", std::env::join_paths([bin.path().to_path_buf()].into_iter().chain(std::env::split_paths(&old))).unwrap());
        let r = tauri::async_runtime::block_on(read_document(&doc, "jpg", "Naissance", "acte"));
        std::env::set_var("PATH", old);
        assert_eq!(r.unwrap(), "TRANSCRIPTION ok");
    }

    #[test]
    fn lectures_gardees() {
        let mut conn = Connection::open_in_memory().unwrap();
        crate::db::init(&conn).unwrap();
        let tree = crate::db::create_tree(&conn, "Famille").unwrap();
        conn.execute(
            "insert into documents (id, tree_id, title, kind, description, doc_date, storage_path, mime_type, size_bytes, created_at)
             values ('d1', ?1, 'Acte', 'acte', '', '', 'x.jpg', 'image/jpeg', 1, '')",
            [&tree.id],
        )
        .unwrap();
        let (first, change) = crate::history::record(&mut conn, "Lecture", "ia", |c| save(c, &tree.id, "d1", "Claude", " premier ")).unwrap();
        assert!(change.is_some(), "la lecture figure dans l'historique");
        assert_eq!(first.text, "premier");
        assert_eq!(first.status, "a-verifier");
        save(&conn, &tree.id, "d1", "Claude", "second").unwrap();
        let l = list(&conn, "d1").unwrap();
        assert_eq!(l.len(), 2);
        assert_eq!(l[0].text, "second");
        set_status(&conn, &first.id, "verifiee").unwrap();
        assert!(set_status(&conn, &first.id, "autre").is_err());
        assert_eq!(load_all(&conn, &tree.id).unwrap().len(), 2);
        // le document supprimé emporte ses lectures
        conn.execute("delete from documents where id = 'd1'", []).unwrap();
        assert!(list(&conn, "d1").unwrap().is_empty());
    }
}
