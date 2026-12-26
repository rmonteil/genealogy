//! Carte des lieux : géocodage des lieux (texte libre) et tuiles de carte, gardés en cache
//! sur l'ordinateur pour que la carte reste utilisable sans Internet.
//!
//! - Géocodage : Nominatim d'OpenStreetMap, une requête par seconde au plus (règle d'usage).
//!   Ce qu'on cherche et la vérification du résultat (bon pays, bonne région) sont dans src/lib/geocode.ts ;
//!   ici, le réseau et les résultats gardés dans la table `places` (trouvés, introuvables ou placés à la main).
//! - Tuiles : fond « OSM France » (noms de lieux en français, tile.openstreetmap.fr/osmfr),
//!   enregistrées dans `<données>/tuiles-fr/z/x/y.png`
//!   et servies à l'interface par le protocole `tuile://`.

use crate::db::{err, now, Res};
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::sync::OnceLock;
use std::time::{Duration, Instant};
use tokio::sync::Mutex as AsyncMutex;

const SCHEMA: &str = r#"
create table if not exists places (
  key        text primary key,
  name       text not null,
  status     text not null check (status in ('trouve', 'introuvable', 'manuel')),
  lat        real,
  lon        real,
  label      text not null default '',
  updated_at text not null,
  precision  text not null default '',
  method     integer not null default 0
);
"#;

pub fn init(conn: &Connection) -> Res<()> {
    conn.execute_batch(SCHEMA).map_err(err)?;
    // colonnes ajoutées après la 0.8.0 aux cartes déjà créées
    for (column, definition) in [("precision", "text not null default ''"), ("method", "integer not null default 0")] {
        let known: i64 = conn
            .query_row("select count(*) from pragma_table_info('places') where name = ?1", [column], |r| r.get(0))
            .map_err(err)?;
        if known == 0 {
            conn.execute_batch(&format!("alter table places add column {column} {definition}")).map_err(err)?;
        }
    }
    rekey(conn)
}

/// Recalcule les clés du cache quand la façon de les calculer change :
/// deux lieux qui tombent sur la même clé n'en font plus qu'un (la position corrigée à la main,
/// sinon la plus récente, est gardée).
fn rekey(conn: &Connection) -> Res<()> {
    let rows: Vec<(String, String, String, String)> = {
        let mut st = conn.prepare("select key, name, status, updated_at from places").map_err(err)?;
        let it = st
            .query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get::<_, Option<String>>(3)?.unwrap_or_default())))
            .map_err(err)?;
        it.collect::<rusqlite::Result<_>>().map_err(err)?
    };
    if rows.iter().all(|(k, n, ..)| *k == key(n)) {
        return Ok(());
    }
    let mut best: std::collections::HashMap<String, (bool, String, String)> = std::collections::HashMap::new();
    for (k, n, status, at) in &rows {
        let cand = (status == "manuel", at.clone(), k.clone());
        let e = best.entry(key(n)).or_insert(cand.clone());
        if (cand.0, &cand.1) > (e.0, &e.1) {
            *e = cand;
        }
    }
    let tx = conn.unchecked_transaction().map_err(err)?;
    for (k, ..) in &rows {
        if !best.values().any(|(_, _, kept)| kept == k) {
            tx.execute("delete from places where key = ?1", [k]).map_err(err)?;
        }
    }
    for (new_key, (_, _, old_key)) in &best {
        if new_key != old_key {
            tx.execute("update places set key = ?1 where key = ?2", [new_key, old_key]).map_err(err)?;
        }
    }
    tx.commit().map_err(err)
}

/// Un lieu tel qu'il est écrit dans l'arbre, et sa position s'il a été trouvé.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct Place {
    pub name: String,
    /// « trouve », « introuvable » ou « manuel »
    pub status: String,
    pub lat: Option<f64>,
    pub lon: Option<f64>,
    /// nom complet renvoyé par la recherche (« Cardaillac, Figeac, Lot, Occitanie, France »)
    pub label: String,
    /// vide : le lieu lui-même ; « commune » : hameau introuvable, placé sur sa commune ;
    /// « a-verifier » : nom ou région un peu différents
    #[serde(default)]
    pub precision: String,
    /// version de la recherche automatique qui a trouvé cette position (src/lib/geocode.ts) ; 0 : version 0.8.0 ou plus ancienne
    #[serde(default)]
    pub method: i64,
}

/// Une proposition de position pour un lieu.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct Suggestion {
    pub lat: f64,
    pub lon: f64,
    pub label: String,
}

/// Un résultat de recherche, avec de quoi vérifier qu'il s'agit du bon lieu (fait par src/lib/geocode.ts).
#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct Hit {
    pub lat: f64,
    pub lon: f64,
    pub label: String,
    pub name: String,
    /// famille d'objet OpenStreetMap : « boundary » et « place » pour les communes et les lieux-dits
    pub category: String,
    /// « village », « town », « hamlet », « county »…
    pub kind: String,
    /// code du pays (« it »)
    pub country: String,
}

/// Clé de cache : le lieu sans majuscules ni espaces en trop, les tirets comptant pour des espaces
/// et les apostrophes typographiques pour des droites (« Meurthe-et-Moselle » = « meurthe et moselle »).
/// Même calcul que `placeKey` dans src/lib/places.ts.
pub fn key(name: &str) -> String {
    name.to_lowercase()
        .chars()
        .map(|c| match c {
            '-' | '_' | '\u{2010}'..='\u{2015}' => ' ',
            '\u{2018}' | '\u{2019}' | '\u{02bc}' | '`' | '\u{00b4}' => '\'',
            c => c,
        })
        .collect::<String>()
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
}

fn row_to_place(r: &rusqlite::Row) -> rusqlite::Result<Place> {
    Ok(Place {
        name: r.get("name")?,
        status: r.get("status")?,
        lat: r.get("lat")?,
        lon: r.get("lon")?,
        label: r.get("label")?,
        precision: r.get("precision")?,
        method: r.get("method")?,
    })
}

pub fn get(conn: &Connection, name: &str) -> Res<Option<Place>> {
    conn.query_row("select * from places where key = ?1", [key(name)], row_to_place)
        .optional()
        .map_err(err)
}

/// Les lieux déjà connus parmi ceux demandés.
pub fn list(conn: &Connection, names: &[String]) -> Res<Vec<Place>> {
    let mut out = Vec::new();
    for n in names {
        if let Some(mut p) = get(conn, n)? {
            p.name = n.clone();
            out.push(p);
        }
    }
    Ok(out)
}

/// Garde la position choisie à la main pour un lieu.
pub fn set_manual(conn: &Connection, name: &str, at: &Suggestion) -> Res<Place> {
    save(conn, name, "manuel", Some(at), "", 0)
}

/// Garde le résultat de la recherche automatique (`None` : introuvable), sans jamais remplacer
/// une position choisie à la main entre-temps.
pub fn save_found(conn: &Connection, name: &str, found: Option<&Suggestion>, precision: &str, method: i64) -> Res<Place> {
    if let Some(p) = get(conn, name)?.filter(|p| p.status == "manuel") {
        return Ok(p);
    }
    save(conn, name, if found.is_some() { "trouve" } else { "introuvable" }, found, precision, method)
}

fn save(conn: &Connection, name: &str, status: &str, found: Option<&Suggestion>, precision: &str, method: i64) -> Res<Place> {
    conn.execute(
        "insert into places (key, name, status, lat, lon, label, updated_at, precision, method)
         values (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)
         on conflict (key) do update set name = ?2, status = ?3, lat = ?4, lon = ?5, label = ?6, updated_at = ?7,
           precision = ?8, method = ?9",
        params![
            key(name),
            name.trim(),
            status,
            found.map(|s| s.lat),
            found.map(|s| s.lon),
            found.map(|s| s.label.as_str()).unwrap_or(""),
            now(),
            precision,
            method
        ],
    )
    .map_err(err)?;
    get(conn, name)?.ok_or_else(|| "Ce lieu n’a pas pu être enregistré.".into())
}

/// Lieu placé à la main sur la carte, échangé par la synchronisation entre ordinateurs.
#[derive(Serialize, Deserialize, Debug, Clone, PartialEq)]
pub struct ManualPlace {
    pub name: String,
    pub lat: f64,
    pub lon: f64,
    #[serde(default)]
    pub label: String,
    pub updated_at: String,
}

/// Les lieux corrigés à la main sur cet ordinateur, triés par nom.
pub fn manual(conn: &Connection) -> Res<Vec<ManualPlace>> {
    let mut st = conn
        .prepare(
            "select name, lat, lon, label, updated_at from places
             where status = 'manuel' and lat is not null and lon is not null order by key",
        )
        .map_err(err)?;
    let rows = st
        .query_map([], |r| {
            Ok(ManualPlace { name: r.get(0)?, lat: r.get(1)?, lon: r.get(2)?, label: r.get(3)?, updated_at: r.get(4)? })
        })
        .map_err(err)?;
    rows.collect::<rusqlite::Result<_>>().map_err(err)
}

/// Reprend les lieux corrigés sur un autre ordinateur, sauf si celui d'ici a été corrigé plus récemment.
/// Renvoie le nombre de lieux changés.
pub fn merge_manual(conn: &Connection, places: &[ManualPlace]) -> Res<usize> {
    let mut n = 0;
    for p in places {
        if !(p.lat.is_finite() && p.lon.is_finite()) || p.name.trim().is_empty() {
            continue;
        }
        let here: Option<(String, String)> = conn
            .query_row("select status, updated_at from places where key = ?1", [key(&p.name)], |r| Ok((r.get(0)?, r.get(1)?)))
            .optional()
            .map_err(err)?;
        if here.is_some_and(|(status, at)| status == "manuel" && at >= p.updated_at) {
            continue;
        }
        conn.execute(
            "insert into places (key, name, status, lat, lon, label, updated_at) values (?1, ?2, 'manuel', ?3, ?4, ?5, ?6)
             on conflict (key) do update set name = ?2, status = 'manuel', lat = ?3, lon = ?4, label = ?5, updated_at = ?6, precision = ''",
            params![key(&p.name), p.name.trim(), p.lat, p.lon, p.label, p.updated_at],
        )
        .map_err(err)?;
        n += 1;
    }
    Ok(n)
}

pub fn forget(conn: &Connection, name: &str) -> Res<()> {
    conn.execute("delete from places where key = ?1", [key(name)]).map(|_| ()).map_err(err)
}

// ---------- Accès réseau ----------

fn user_agent() -> String {
    format!(
        "ArbreDeFamille/{} (application de genealogie de bureau; https://github.com/rmonteil/genealogy)",
        env!("CARGO_PKG_VERSION")
    )
}

pub(crate) fn client() -> &'static reqwest::Client {
    static CLIENT: OnceLock<reqwest::Client> = OnceLock::new();
    CLIENT.get_or_init(|| {
        // même fournisseur de chiffrement que le module de mises à jour (tauri-plugin-updater)
        if rustls::crypto::CryptoProvider::get_default().is_none() {
            #[allow(deprecated)]
            let _ = rustls::crypto::ring::default_provider().install_default();
        }
        let builder = reqwest::Client::builder().user_agent(user_agent()).timeout(Duration::from_secs(15));
        #[cfg(target_os = "android")]
        let builder = builder.tls_certs_only(embedded_certs());
        builder.build().expect("client HTTP")
    })
}

/// Autorités de certification de Mozilla, embarquées dans l'application Android.
/// Sans elles, reqwest passe par le vérificateur d'Android, qui a besoin d'un composant Kotlin et d'une
/// initialisation que Tauri ne fait pas : la première requête panique et la commande ne répond jamais.
#[cfg(any(target_os = "android", test))]
fn embedded_certs() -> Vec<reqwest::Certificate> {
    webpki_root_certs::TLS_SERVER_ROOT_CERTS.iter().filter_map(|c| reqwest::Certificate::from_der(c).ok()).collect()
}

const OFFLINE: &str = "Pas de connexion à Internet : la carte localisera ce lieu plus tard.";

#[derive(Deserialize)]
struct NominatimHit {
    lat: String,
    lon: String,
    display_name: String,
    #[serde(default)]
    name: Option<String>,
    #[serde(default)]
    category: String,
    #[serde(default)]
    addresstype: Option<String>,
    #[serde(default)]
    address: std::collections::HashMap<String, serde_json::Value>,
}

/// Codes de pays séparés par des virgules (« fr,lu »), seule forme acceptée par Nominatim.
fn valid_countries(codes: &str) -> bool {
    codes.is_empty() || codes.split(',').all(|c| c.len() == 2 && c.bytes().all(|b| b.is_ascii_lowercase()))
}

/// Recherche Nominatim, au plus une requête par seconde pour toute l'application.
/// `countries` : codes des pays où chercher (« it », « fr,lu »), vide pour le monde entier.
pub async fn search(query: &str, countries: &str) -> Res<Vec<Hit>> {
    if !valid_countries(countries) {
        return Err("Pays inconnu.".into());
    }
    let mut params = vec![
        ("q", query),
        ("format", "jsonv2"),
        ("limit", "8"),
        ("addressdetails", "1"),
        ("accept-language", "fr"),
    ];
    if !countries.is_empty() {
        params.push(("countrycodes", countries));
    }
    static LAST: OnceLock<AsyncMutex<Option<Instant>>> = OnceLock::new();
    let mut last = LAST.get_or_init(|| AsyncMutex::new(None)).lock().await;
    if let Some(t) = *last {
        let wait = Duration::from_millis(1100).saturating_sub(t.elapsed());
        tokio::time::sleep(wait).await;
    }
    let ask = || client().get("https://nominatim.openstreetmap.org/search").query(&params).send();
    let mut res = ask().await;
    // service momentanément débordé : une seconde chance, sans insister
    if res.as_ref().is_ok_and(|r| r.status().as_u16() == 429 || r.status().as_u16() >= 500) {
        tokio::time::sleep(Duration::from_secs(5)).await;
        res = ask().await;
    }
    *last = Some(Instant::now());
    let res = res.map_err(|_| OFFLINE.to_string())?;
    if !res.status().is_success() {
        return Err("Le service de cartes ne répond pas pour le moment. Réessayez dans quelques minutes.".into());
    }
    let hits: Vec<NominatimHit> = res.json().await.map_err(err)?;
    Ok(hits
        .into_iter()
        .filter_map(|h| {
            Some(Hit {
                lat: h.lat.parse().ok()?,
                lon: h.lon.parse().ok()?,
                label: h.display_name,
                name: h.name.unwrap_or_default(),
                category: h.category,
                kind: h.addresstype.unwrap_or_default(),
                country: h.address.get("country_code").and_then(|c| c.as_str()).unwrap_or_default().to_string(),
            })
        })
        .collect())
}

// ---------- Tuiles ----------

/// `z/x/y.png` → chemin du fichier en cache, si l'adresse est bien celle d'une tuile.
pub fn tile_path(tiles_dir: &Path, uri_path: &str) -> Option<(PathBuf, String)> {
    let rel = uri_path.trim_start_matches('/');
    let mut it = rel.split('/');
    let z: u32 = it.next()?.parse().ok()?;
    let x: u32 = it.next()?.parse().ok()?;
    let y: u32 = it.next()?.strip_suffix(".png")?.parse().ok()?;
    if it.next().is_some() || z > 19 || x >= (1 << z) || y >= (1 << z) {
        return None;
    }
    Some((tiles_dir.join(z.to_string()).join(x.to_string()).join(format!("{y}.png")), format!("{z}/{x}/{y}.png")))
}

/// Les tuiles déjà téléchargées sont gardées 60 jours avant d'être rafraîchies (si Internet est là).
const TILE_MAX_AGE: Duration = Duration::from_secs(60 * 24 * 3600);

pub async fn tile(tiles_dir: &Path, uri_path: &str) -> Option<Vec<u8>> {
    let (path, rel) = tile_path(tiles_dir, uri_path)?;
    let cached = tokio::fs::read(&path).await.ok();
    let fresh = std::fs::metadata(&path)
        .and_then(|m| m.modified())
        .ok()
        .and_then(|t| t.elapsed().ok())
        .is_some_and(|age| age < TILE_MAX_AGE);
    if cached.is_some() && fresh {
        return cached;
    }
    let fetched = async {
        let res = client()
            .get(format!("https://a.tile.openstreetmap.fr/osmfr/{rel}"))
            .send()
            .await
            .ok()?;
        if !res.status().is_success() {
            return None;
        }
        res.bytes().await.ok().map(|b| b.to_vec())
    }
    .await;
    match fetched {
        Some(bytes) => {
            if let Some(dir) = path.parent() {
                let _ = tokio::fs::create_dir_all(dir).await;
            }
            let _ = tokio::fs::write(&path, &bytes).await;
            Some(bytes)
        }
        None => cached,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Android : le client n'utilise que ces certificats ; un seul illisible ferait échouer sa création.
    #[test]
    fn le_client_android_se_construit_avec_les_certificats_embarques() {
        client(); // installe le fournisseur de chiffrement
        let certs = embedded_certs();
        assert_eq!(certs.len(), webpki_root_certs::TLS_SERVER_ROOT_CERTS.len());
        assert!(reqwest::Client::builder().tls_certs_only(certs).build().is_ok());
    }

    #[test]
    fn cle_sans_majuscules_ni_espaces() {
        assert_eq!(key("  Saint-Céré   (Lot) "), "saint céré (lot)");
        assert_eq!(key("Bettainvillers (Meurthe-et-Moselle)"), key("Bettainvillers (Meurthe et Moselle)"));
        assert_eq!(key("L\u{2019}Isle-Jourdain"), "l'isle jourdain");
    }

    #[test]
    fn anciennes_cles_recalculees() {
        let conn = Connection::open_in_memory().unwrap();
        // table créée avant ces colonnes, sans « precision » ni « method »
        conn.execute_batch(
            "create table places (key text primary key, name text not null, status text not null, lat real, lon real,
             label text not null default '', updated_at text not null);",
        )
        .unwrap();
        // deux orthographes du même lieu, gardées sous les anciennes clés ; la position corrigée à la main l'emporte
        conn.execute_batch(
            "insert into places values ('bettainvillers (meurthe-et-moselle)', 'Bettainvillers (Meurthe-et-Moselle)', 'manuel', 49.3, 5.9, 'ici', '2026-12-01');
             insert into places values ('bettainvillers (meurthe et moselle)', 'Bettainvillers (Meurthe et Moselle)', 'trouve', 1.0, 2.0, 'ailleurs', '2026-12-20');
             insert into places values ('saint-céré (lot)', 'Saint-Céré (Lot)', 'trouve', 44.8, 1.9, 'Saint-Céré', '2026-12-20');",
        )
        .unwrap();
        init(&conn).unwrap();
        let n: i64 = conn.query_row("select count(*) from places", [], |r| r.get(0)).unwrap();
        assert_eq!(n, 2);
        let b = get(&conn, "Bettainvillers (Meurthe et Moselle)").unwrap().unwrap();
        assert_eq!((b.status.as_str(), b.lat), ("manuel", Some(49.3)));
        assert_eq!(get(&conn, "Saint-Céré (Lot)").unwrap().unwrap().lat, Some(44.8));
        // une seconde ouverture ne change plus rien
        init(&conn).unwrap();
        assert_eq!(get(&conn, "saint cere (lot)").unwrap(), None);
    }

    #[test]
    fn cache_des_lieux() {
        let conn = Connection::open_in_memory().unwrap();
        init(&conn).unwrap();
        let s = Suggestion { lat: 44.68, lon: 1.99, label: "Cardaillac, Lot, France".into() };
        save_found(&conn, "Cardaillac", Some(&s), "commune", 1).unwrap();
        save_found(&conn, "Nulle Part", None, "", 1).unwrap();
        let got = list(&conn, &["cardaillac ".into(), "Nulle part".into(), "Figeac".into()]).unwrap();
        assert_eq!(got.len(), 2);
        assert_eq!(got[0].lat, Some(44.68));
        assert_eq!((got[0].name.as_str(), got[0].precision.as_str(), got[0].method), ("cardaillac ", "commune", 1));
        assert_eq!(got[1].status, "introuvable");
        // une correction à la main remplace la position
        let m = Suggestion { lat: 1.0, lon: 2.0, label: "ici".into() };
        set_manual(&conn, "Cardaillac", &m).unwrap();
        // … et une recherche automatique terminée après coup ne l'écrase pas
        assert_eq!(save_found(&conn, "Cardaillac", Some(&s), "", 1).unwrap().status, "manuel");
        let p = get(&conn, "CARDAILLAC").unwrap().unwrap();
        assert_eq!((p.status.as_str(), p.lat, p.precision.as_str()), ("manuel", Some(1.0), ""));
        forget(&conn, "Cardaillac").unwrap();
        assert!(get(&conn, "Cardaillac").unwrap().is_none());
    }

    #[test]
    fn codes_de_pays() {
        assert!(valid_countries("") && valid_countries("it") && valid_countries("fr,lu"));
        assert!(!valid_countries("it&limit=50") && !valid_countries("IT") && !valid_countries("fr,"));
    }

    #[test]
    fn adresses_de_tuiles() {
        let d = Path::new("/t");
        assert_eq!(tile_path(d, "/5/16/11.png").unwrap().1, "5/16/11.png");
        assert!(tile_path(d, "/5/40/11.png").is_none());
        assert!(tile_path(d, "/../../etc/passwd").is_none());
        assert!(tile_path(d, "/5/16/11.png/x").is_none());
    }
}

/// Essais réels sur Internet (non lancés par défaut) : `cargo test -- --ignored reseau`
#[cfg(test)]
mod reseau {
    use super::*;

    #[tokio::test]
    #[ignore]
    async fn reseau_geocodage_et_tuile() {
        let i = search("ingria, turin", "it").await.unwrap().remove(0);
        assert!((i.lat - 45.47).abs() < 0.3 && i.country == "it" && i.name == "Ingria", "{i:?}");
        let dir = tempfile::tempdir().unwrap();
        let t = tile(dir.path(), "/5/16/11.png").await.unwrap();
        assert!(t.starts_with(b"\x89PNG"));
        assert!(dir.path().join("5/16/11.png").exists());
    }
}
