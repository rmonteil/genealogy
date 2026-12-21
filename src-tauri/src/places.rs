//! Carte des lieux : géocodage des lieux (texte libre) et tuiles de carte, gardés en cache
//! sur l'ordinateur pour que la carte reste utilisable sans Internet.
//!
//! - Géocodage : Nominatim d'OpenStreetMap, une requête par seconde au plus (règle d'usage),
//!   résultats gardés dans la table `places` (trouvés, introuvables ou placés à la main).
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
  updated_at text not null
);
"#;

pub fn init(conn: &Connection) -> Res<()> {
    conn.execute_batch(SCHEMA).map_err(err)?;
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
}

/// Une proposition de position pour un lieu.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct Suggestion {
    pub lat: f64,
    pub lon: f64,
    pub label: String,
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

/// Recherches à essayer, de la plus précise à la plus large :
/// « Moulin de Prat, Saint-Hilaire (Lot) » → « Moulin de Prat, Saint-Hilaire, Lot », puis « Saint-Hilaire, Lot » ;
/// « Figeac (Lot), paroisse Saint-Thomas » → …, puis « Figeac, Lot », puis « Figeac ».
pub fn queries(name: &str) -> Vec<String> {
    let cleaned: String = name.replace(['(', ')', '[', ']'], ",").replace(['?', ';', '«', '»', '"'], " ");
    let parts: Vec<String> = cleaned
        .split(',')
        .map(|p| p.split_whitespace().collect::<Vec<_>>().join(" "))
        .filter(|p| !p.is_empty())
        .collect();
    let n = parts.len();
    let mut out: Vec<String> = Vec::new();
    let mut push = |q: String| {
        if !out.contains(&q) {
            out.push(q);
        }
    };
    if n > 0 {
        push(parts.join(", "));
    }
    // sans le hameau ou lieu-dit du début (jamais la région ou le pays seul)…
    if n >= 3 {
        push(parts[1..].join(", "));
    }
    // … puis celles de la fin (paroisse, quartier)
    for j in (1..n).rev() {
        push(parts[..j].join(", "));
    }
    out
}

fn row_to_place(r: &rusqlite::Row) -> rusqlite::Result<Place> {
    Ok(Place {
        name: r.get("name")?,
        status: r.get("status")?,
        lat: r.get("lat")?,
        lon: r.get("lon")?,
        label: r.get("label")?,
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

pub fn save(conn: &Connection, name: &str, status: &str, found: Option<&Suggestion>) -> Res<Place> {
    conn.execute(
        "insert into places (key, name, status, lat, lon, label, updated_at) values (?1, ?2, ?3, ?4, ?5, ?6, ?7)
         on conflict (key) do update set name = ?2, status = ?3, lat = ?4, lon = ?5, label = ?6, updated_at = ?7",
        params![
            key(name),
            name.trim(),
            status,
            found.map(|s| s.lat),
            found.map(|s| s.lon),
            found.map(|s| s.label.as_str()).unwrap_or(""),
            now()
        ],
    )
    .map_err(err)?;
    Ok(Place {
        name: name.trim().into(),
        status: status.into(),
        lat: found.map(|s| s.lat),
        lon: found.map(|s| s.lon),
        label: found.map(|s| s.label.clone()).unwrap_or_default(),
    })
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
             on conflict (key) do update set name = ?2, status = 'manuel', lat = ?3, lon = ?4, label = ?5, updated_at = ?6",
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
        reqwest::Client::builder()
            .user_agent(user_agent())
            .timeout(Duration::from_secs(15))
            .build()
            .expect("client HTTP")
    })
}

const OFFLINE: &str = "Pas de connexion à Internet : la carte localisera ce lieu plus tard.";

#[derive(Deserialize)]
struct NominatimHit {
    lat: String,
    lon: String,
    display_name: String,
}

/// Recherche Nominatim, au plus une requête par seconde pour toute l'application.
pub async fn search(query: &str, limit: u8) -> Res<Vec<Suggestion>> {
    static LAST: OnceLock<AsyncMutex<Option<Instant>>> = OnceLock::new();
    let mut last = LAST.get_or_init(|| AsyncMutex::new(None)).lock().await;
    if let Some(t) = *last {
        let wait = Duration::from_millis(1100).saturating_sub(t.elapsed());
        tokio::time::sleep(wait).await;
    }
    let res = client()
        .get("https://nominatim.openstreetmap.org/search")
        .query(&[
            ("q", query),
            ("format", "jsonv2"),
            ("limit", &limit.to_string()),
            ("accept-language", "fr"),
        ])
        .send()
        .await;
    *last = Some(Instant::now());
    let res = res.map_err(|_| OFFLINE.to_string())?;
    if !res.status().is_success() {
        return Err(format!("Le service de cartes a répondu « {} ». Réessayez plus tard.", res.status()));
    }
    let hits: Vec<NominatimHit> = res.json().await.map_err(err)?;
    Ok(hits
        .into_iter()
        .filter_map(|h| {
            Some(Suggestion {
                lat: h.lat.parse().ok()?,
                lon: h.lon.parse().ok()?,
                label: h.display_name,
            })
        })
        .collect())
}

/// Trouve la position d'un lieu en essayant des recherches de plus en plus larges.
/// `Ok(None)` : introuvable ; `Err` : pas de réseau (rien n'est retenu, on réessaiera).
pub async fn locate(name: &str) -> Res<Option<Suggestion>> {
    for q in queries(name) {
        if let Some(first) = search(&q, 1).await?.into_iter().next() {
            return Ok(Some(first));
        }
    }
    Ok(None)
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

    #[test]
    fn requetes_du_plus_precis_au_plus_large() {
        assert_eq!(queries("Cardaillac"), vec!["Cardaillac"]);
        assert_eq!(queries("Ingria (Piémont)"), vec!["Ingria, Piémont", "Ingria"]);
        assert_eq!(
            queries("Moulin de Prat, Saint-Hilaire-Bessonies (Lot)"),
            vec![
                "Moulin de Prat, Saint-Hilaire-Bessonies, Lot",
                "Saint-Hilaire-Bessonies, Lot",
                "Moulin de Prat, Saint-Hilaire-Bessonies",
                "Moulin de Prat"
            ]
        );
        assert_eq!(
            queries("Figeac (Lot), paroisse Saint-Thomas (« Ceint dau »)"),
            vec![
                "Figeac, Lot, paroisse Saint-Thomas, Ceint dau",
                "Lot, paroisse Saint-Thomas, Ceint dau",
                "Figeac, Lot, paroisse Saint-Thomas",
                "Figeac, Lot",
                "Figeac"
            ]
        );
        assert_eq!(queries("  "), Vec::<String>::new());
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
        conn.execute_batch(SCHEMA).unwrap();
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
        save(&conn, "Cardaillac", "trouve", Some(&s)).unwrap();
        save(&conn, "Nulle Part", "introuvable", None).unwrap();
        let got = list(&conn, &["cardaillac ".into(), "Nulle part".into(), "Figeac".into()]).unwrap();
        assert_eq!(got.len(), 2);
        assert_eq!(got[0].lat, Some(44.68));
        assert_eq!(got[0].name, "cardaillac ");
        assert_eq!(got[1].status, "introuvable");
        // une correction à la main remplace la position
        let m = Suggestion { lat: 1.0, lon: 2.0, label: "ici".into() };
        save(&conn, "Cardaillac", "manuel", Some(&m)).unwrap();
        assert_eq!(get(&conn, "CARDAILLAC").unwrap().unwrap().status, "manuel");
        forget(&conn, "Cardaillac").unwrap();
        assert!(get(&conn, "Cardaillac").unwrap().is_none());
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
        let c = locate("Cardaillac").await.unwrap().unwrap();
        assert!((c.lat - 44.68).abs() < 0.2 && (c.lon - 1.99).abs() < 0.2, "{c:?}");
        let i = locate("Ingria (Piémont)").await.unwrap().unwrap();
        assert!((i.lat - 45.47).abs() < 0.3, "{i:?}");
        let m = locate("Moulin de Prat, Saint-Hilaire-Bessonies (Lot)").await.unwrap().unwrap();
        assert!((m.lat - 44.7).abs() < 0.3, "{m:?}");
        let dir = tempfile::tempdir().unwrap();
        let t = tile(dir.path(), "/5/16/11.png").await.unwrap();
        assert!(t.starts_with(b"\x89PNG"));
        assert!(dir.path().join("5/16/11.png").exists());
    }
}
