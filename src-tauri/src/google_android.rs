//! Compte Google sur Android : les services Google du téléphone proposent les comptes, demandent l'accord
//! et gardent les jetons (GooglePlugin.kt). L'application y est reconnue par son nom et la signature de son
//! APK, enregistrés dans la console Google (client « Android », docs/GOOGLE-DRIVE.md).

use crate::db::Res;
use serde::Deserialize;
use serde_json::json;
use std::sync::OnceLock;
use tauri::plugin::mobile::PluginInvokeError;
use tauri::plugin::{Builder, PluginHandle, TauriPlugin};
use tauri::Wry;

static PLUGIN: OnceLock<PluginHandle<Wry>> = OnceLock::new();

pub fn init() -> TauriPlugin<Wry> {
    Builder::new("compte-google")
        .setup(|_app, api| {
            let handle = api.register_android_plugin("fr.robinmonteil.genealogie", "GooglePlugin")?;
            let _ = PLUGIN.set(handle);
            Ok(())
        })
        .build()
}

fn plugin() -> Res<&'static PluginHandle<Wry>> {
    PLUGIN.get().ok_or_else(|| "Google n’est pas disponible sur ce téléphone.".into())
}

#[derive(Deserialize)]
struct Answer {
    value: String,
}

/// Messages du plugin tels quels ; le code « reconnexion » veut dire qu'il faut redemander l'accord.
fn message(e: PluginInvokeError) -> String {
    match e {
        PluginInvokeError::InvokeRejected(r) if r.code.as_deref() == Some("reconnexion") => crate::gdrive::RECONNECT.into(),
        PluginInvokeError::InvokeRejected(r) => r.message.unwrap_or_else(|| "Google n’a pas répondu.".into()),
        e => format!("Google n’a pas répondu : {e}"),
    }
}

/// Jeton d'accès à Google Drive. `interactive` : montrer la fenêtre de Google (choix du compte, accord) ;
/// sinon échouer si elle est nécessaire. `expired` : jeton refusé, à oublier avant d'en demander un autre.
pub async fn authorize(email: Option<&str>, interactive: bool, expired: Option<&str>) -> Res<String> {
    let args = json!({ "email": email, "interactif": interactive, "perime": expired });
    let answer: Answer = plugin()?.run_mobile_plugin_async("autoriser", args).await.map_err(message)?;
    Ok(answer.value)
}

/// Nom donné au téléphone dans ses réglages, sinon son modèle.
pub async fn device_name() -> String {
    let answer = match plugin() {
        Ok(p) => p.run_mobile_plugin_async::<Answer>("nom", json!({})).await.ok(),
        Err(_) => None,
    };
    answer.map(|a| a.value).filter(|n| !n.trim().is_empty()).unwrap_or_else(|| "Téléphone".into())
}

/// Garde l'écran allumé (sans attendre la réponse).
pub fn keep_awake(on: bool) {
    tauri::async_runtime::spawn(async move {
        if let Ok(p) = plugin() {
            let _ = p.run_mobile_plugin_async::<()>("eveil", json!({ "actif": on })).await;
        }
    });
}
