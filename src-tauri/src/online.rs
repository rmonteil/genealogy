//! Recherche dans les bases en ligne.
//!
//! Fichier des personnes décédées de l'INSEE (depuis 1970), interrogé par l'API publique de
//! matchID (https://deces.matchid.io). Données ouvertes (Licence Ouverte), pas de compte ni de
//! clé ; l'API demande au plus une requête par seconde, ce qui convient à une recherche lancée
//! à la main depuis une fiche.
//!
//! Rien n'est écrit dans l'arbre ici : l'interface montre les résultats, puis un aperçu des
//! changements que la personne valide.

use crate::db::Res;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::time::Duration;

const INSEE_API: &str = "https://deces.matchid.io/deces/api/v1/search";
const INSEE_FICHE: &str = "https://deces.matchid.io/id/";

/// Ce que l'on connaît de la personne cherchée.
#[derive(Deserialize, Debug, Default, Clone)]
pub struct InseeQuery {
    pub last_name: String,
    #[serde(default)]
    pub first_names: String,
    /// « H », « F » ou vide
    #[serde(default)]
    pub sex: String,
    /// année de naissance connue (recherche à ± 2 ans), sinon rien
    #[serde(default)]
    pub birth_year: Option<i32>,
    #[serde(default)]
    pub birth_place: String,
    /// recherche floue (orthographes voisines) : oui par défaut
    #[serde(default = "yes")]
    pub fuzzy: bool,
}

fn yes() -> bool {
    true
}

/// Un acte de décès trouvé, avec des dates au format de l'application (JJ/MM/AAAA).
#[derive(Serialize, Debug, PartialEq, Clone)]
pub struct InseeDeath {
    pub id: String,
    pub first_names: String,
    pub last_name: String,
    pub sex: String,
    pub birth_date: String,
    pub birth_place: String,
    pub death_date: String,
    pub death_place: String,
    pub age: Option<i64>,
    /// fiche publique sur deces.matchid.io (lien de source)
    pub url: String,
    /// pertinence calculée par matchID, entre 0 et 1 quand elle est fournie
    pub score: Option<f64>,
}

/// Paramètres de la requête matchID.
pub fn query_params(q: &InseeQuery) -> Res<Vec<(&'static str, String)>> {
    let last = q.last_name.trim();
    if last.is_empty() {
        return Err("Indiquez au moins le nom de famille.".into());
    }
    let mut p = vec![("lastName", last.to_string())];
    let first = q.first_names.split_whitespace().next().unwrap_or("");
    if !first.is_empty() {
        p.push(("firstName", first.to_string()));
    }
    match q.sex.as_str() {
        "M" | "H" => p.push(("sex", "M".into())),
        "F" => p.push(("sex", "F".into())),
        _ => {}
    }
    if let Some(y) = q.birth_year {
        p.push(("birthDate", format!("01/01/{} - 31/12/{}", y - 2, y + 2)));
    }
    let place = q.birth_place.split(',').next().unwrap_or("").trim();
    if !place.is_empty() {
        p.push(("birthCity", place.to_string()));
    }
    p.push(("fuzzy", q.fuzzy.to_string()));
    p.push(("size", "20".into()));
    Ok(p)
}

/// « 19100225 » → « 25/02/1910 » ; les parties inconnues (00, 0000) sont omises.
fn insee_date(raw: &str) -> String {
    if raw.len() != 8 || !raw.chars().all(|c| c.is_ascii_digit()) {
        return String::new();
    }
    let (y, m, d) = (&raw[0..4], &raw[4..6], &raw[6..8]);
    match (y != "0000", m != "00", d != "00") {
        (true, true, true) => format!("{d}/{m}/{y}"),
        (true, true, false) => format!("{m}/{y}"),
        (true, false, _) => y.to_string(),
        _ => String::new(),
    }
}

/// Texte d'un champ qui peut être une chaîne ou une liste de chaînes.
fn text(v: &Value) -> String {
    match v {
        Value::String(s) => s.clone(),
        Value::Array(a) => a.iter().filter_map(|x| x.as_str()).collect::<Vec<_>>().join(" "),
        _ => String::new(),
    }
}

/// Mot à mot en capitales initiales, petits mots en minuscules :
/// « LES ANGLES-SUR-CORRÈZE » → « Les Angles-sur-Corrèze ».
fn title_case(s: &str) -> String {
    const SMALL: [&str; 11] = ["de", "du", "des", "la", "le", "les", "sur", "sous", "en", "et", "lès"];
    let mut out = String::with_capacity(s.len());
    let mut word = String::new();
    let mut first = true;
    let flush = |word: &mut String, out: &mut String, first: &mut bool| {
        if word.is_empty() {
            return;
        }
        let low = word.to_lowercase();
        if !*first && SMALL.contains(&low.as_str()) {
            out.push_str(&low);
        } else {
            let mut cs = low.chars();
            if let Some(c) = cs.next() {
                out.extend(c.to_uppercase());
                out.push_str(cs.as_str());
            }
        }
        *first = false;
        word.clear();
    };
    for c in s.chars() {
        if c.is_alphabetic() {
            word.push(c);
        } else {
            flush(&mut word, &mut out, &mut first);
            out.push(c);
        }
    }
    flush(&mut word, &mut out, &mut first);
    out
}

/// « Cardaillac, Lot (46) » ou « Alger, Algérie ». Pour Paris, Lyon, Marseille, la ville plutôt
/// que l'arrondissement.
fn place(loc: &Value) -> String {
    let city = match loc.get("city") {
        Some(Value::Array(a)) => a.first().and_then(|x| x.as_str()).unwrap_or("").to_string(),
        Some(v) => text(v),
        None => String::new(),
    };
    let country = loc.get("country").map(text).unwrap_or_default();
    let dept = loc.get("departmentCode").map(text).unwrap_or_default();
    let city = title_case(city.trim());
    if !country.is_empty() && country != "France" {
        return [city, country].into_iter().filter(|s| !s.is_empty()).collect::<Vec<_>>().join(", ");
    }
    match (city.is_empty(), dept.is_empty()) {
        (false, false) => format!("{city} ({dept})"),
        (false, true) => city,
        (true, false) => format!("département {dept}"),
        _ => String::new(),
    }
}

/// Lit la réponse JSON de matchID.
pub fn parse_response(body: &Value) -> Vec<InseeDeath> {
    let persons = body
        .pointer("/response/persons")
        .and_then(|v| v.as_array())
        .cloned()
        .unwrap_or_default();
    persons
        .iter()
        .filter_map(|p| {
            let id = p.get("id")?.as_str()?.to_string();
            let name = p.get("name").cloned().unwrap_or(Value::Null);
            let birth = p.get("birth").cloned().unwrap_or(Value::Null);
            let death = p.get("death").cloned().unwrap_or(Value::Null);
            let sex = match p.get("sex").and_then(|s| s.as_str()) {
                Some("M") => "M",
                Some("F") => "F",
                _ => "",
            };
            Some(InseeDeath {
                first_names: title_case(&name.get("first").map(text).unwrap_or_default()),
                last_name: name.get("last").map(text).unwrap_or_default().to_uppercase(),
                sex: sex.into(),
                birth_date: insee_date(&birth.get("date").map(text).unwrap_or_default()),
                birth_place: birth.get("location").map(place).unwrap_or_default(),
                death_date: insee_date(&death.get("date").map(text).unwrap_or_default()),
                death_place: death.get("location").map(place).unwrap_or_default(),
                age: death.get("age").and_then(|a| a.as_i64()),
                url: format!("{INSEE_FICHE}{id}"),
                score: p.pointer("/scores/score").and_then(|s| s.as_f64()),
                id,
            })
        })
        .collect()
}

pub async fn search_insee(q: &InseeQuery) -> Res<Vec<InseeDeath>> {
    let params = query_params(q)?;
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(20))
        .user_agent(concat!("ArbreDeFamille/", env!("CARGO_PKG_VERSION")))
        .build()
        .map_err(|e| e.to_string())?;
    let resp = client
        .get(INSEE_API)
        .query(&params)
        .send()
        .await
        .map_err(|_| "Impossible de joindre le fichier des décès. Vérifiez la connexion à Internet.".to_string())?;
    match resp.status().as_u16() {
        200 => {}
        429 => return Err("Trop de recherches d’un coup. Attendez quelques secondes et réessayez.".into()),
        s => return Err(format!("Le fichier des décès ne répond pas pour le moment (erreur {s}).")),
    }
    let body: Value = resp.json().await.map_err(|_| "Réponse illisible du fichier des décès.".to_string())?;
    Ok(parse_response(&body))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn params() {
        let q = InseeQuery {
            last_name: " Monteil ".into(),
            first_names: "Jean David".into(),
            sex: "M".into(),
            birth_year: Some(1888),
            birth_place: "Cardaillac, Lot".into(),
            fuzzy: true,
        };
        let p = query_params(&q).unwrap();
        assert!(p.contains(&("lastName", "Monteil".into())));
        assert!(p.contains(&("firstName", "Jean".into())));
        assert!(p.contains(&("sex", "M".into())));
        assert!(p.contains(&("birthDate", "01/01/1886 - 31/12/1890".into())));
        assert!(p.contains(&("birthCity", "Cardaillac".into())));
        assert!(query_params(&InseeQuery::default()).is_err());
    }

    #[test]
    fn dates() {
        assert_eq!(insee_date("19100225"), "25/02/1910");
        assert_eq!(insee_date("19100200"), "02/1910");
        assert_eq!(insee_date("19100000"), "1910");
        assert_eq!(insee_date("00000000"), "");
        assert_eq!(insee_date(""), "");
    }

    #[test]
    fn parse() {
        let body = json!({"response": {"persons": [{
            "id": "7breTD1tyOEw",
            "scores": {"score": 0.82},
            "name": {"first": ["Jean", "Gaston"], "last": "MONTEIL"},
            "sex": "M",
            "birth": {"date": "19100225", "location": {"city": "LES ANGLES-SUR-CORRÈZE", "departmentCode": "19", "country": "France"}},
            "death": {"date": "19710717", "age": 61, "location": {"city": ["Paris", "Paris 14e Arrondissement"], "departmentCode": "75", "country": "France"}}
        }, {
            "id": "x",
            "name": {"first": "Ali", "last": "Ben"},
            "birth": {"date": "19200000", "location": {"city": "Alger", "country": "Algérie"}},
            "death": {"date": "19900101", "location": {}}
        }]}});
        let r = parse_response(&body);
        assert_eq!(r.len(), 2);
        assert_eq!(r[0].first_names, "Jean Gaston");
        assert_eq!(r[0].last_name, "MONTEIL");
        assert_eq!(r[0].birth_date, "25/02/1910");
        assert_eq!(r[0].birth_place, "Les Angles-sur-Corrèze (19)");
        assert_eq!(r[0].death_place, "Paris (75)");
        assert_eq!(r[0].age, Some(61));
        assert_eq!(r[0].score, Some(0.82));
        assert_eq!(r[0].url, "https://deces.matchid.io/id/7breTD1tyOEw");
        assert_eq!(r[1].birth_date, "1920");
        assert_eq!(r[1].birth_place, "Alger, Algérie");
        assert_eq!(r[1].death_place, "");
        assert!(parse_response(&json!({})).is_empty());
    }
}

/// Interroge le vrai service : `cargo test -- --ignored insee_en_ligne`.
#[cfg(test)]
#[test]
#[ignore]
fn insee_en_ligne() {
    let q = InseeQuery { last_name: "Monteil".into(), first_names: "Jean".into(), birth_year: Some(1910), fuzzy: false, ..Default::default() };
    let r = tauri::async_runtime::block_on(search_insee(&q)).unwrap();
    assert!(!r.is_empty());
    println!("{r:#?}");
}
