//! Reprise des sources déjà saisies en texte libre : lignes « Source : … » des notes et
//! descriptions des actes. Rien n'est effacé : les notes et les documents restent tels quels,
//! on ajoute des sources structurées et des citations à côté.
//!
//! `plan` calcule ce qui serait créé (pour l'aperçu), `apply` l'écrit.

use crate::db::{err, new_id, now, Res};
use crate::sources::{insert_citation, insert_source, Citation, Source};
use regex::Regex;
use rusqlite::Connection;
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::sync::LazyLock;

/// Une source à créer (ou déjà là, `existing`) et les citations à lui ajouter.
#[derive(Serialize, Deserialize, Clone, Debug, Default)]
pub struct PlannedSource {
    pub source: Source,
    pub existing: bool,
    pub citations: Vec<Citation>,
}

#[derive(Serialize, Deserialize, Clone, Debug, Default)]
pub struct ImportPlan {
    pub sources: Vec<PlannedSource>,
}

/// Ce qu'on comprend d'une mention de source.
#[derive(Debug, Default, PartialEq)]
struct Parsed {
    title: String,
    kind: &'static str,
    repository: String,
    cote: String,
    url: String,
    page: String,
    quality: &'static str,
    event: &'static str,
    extract: String,
    /// « lu par Claude », « lu par l'IA » : lecture à vérifier sur l'image
    ai_reading: &'static str,
}

macro_rules! re {
    ($name:ident, $re:expr) => {
        static $name: LazyLock<Regex> = LazyLock::new(|| Regex::new($re).unwrap());
    };
}
re!(URL, r"https?://[^\s)»,]+[^\s)»,.]");
re!(GENEANET, r"https?://gw\.geneanet\.org/([A-Za-z0-9_-]+)");
re!(ARCHIVES, r"Archives (?:départementales )?(?:du |de la |de l’|de l'|des |de )[A-ZÉ][\p{L}-]*(?:[- ][A-ZÉ]?[\p{L}-]+)*?(?:-et-[\p{L}-]+)?\b");
re!(COTE, r"(?:cote |registre |\(|, )(\d+ ?(?:E|M|Mi-EC|Mi|J|R|W|Q)\b(?:[ /-]?[A-Za-z/]*\d[A-Za-z0-9/]*)+)");
re!(PAGE, r"(?i)\b(acte (?:de \p{L}+ )?n ?° ?\s?\d+|(?:vue|image|page|folio|f°) ?\d+(?: sur \d+)?|ménages? [\d et]+)");
re!(SOURCES_BLOCK, r"(?m)^Sources? ?:[ \t]*(.*)$((?:\n- .*)*)");
re!(PARENS, r"\s*\([^()]*\)");
re!(PARENS_TAIL, r"\s*\([^()]*\)\s*$");
re!(AI_READ, r"(?i)\b(?:lu|lue|transcrit|transcrite|transcription|lecture)\s+(?:faite\s+)?(?:par|avec)\s+(?:l[’']\s?)?(?:ia|claude|intelligence artificielle)\b");
re!(AI_CHECKED, r"(?i)\b(?:vérifiée?|relue?)\s+(?:sur l[’']\s?(?:acte|image|original)|mot à mot)");

/// Lecture par l'IA mentionnée dans le texte : à vérifier, sauf si une relecture est notée.
fn ai_reading_of(text: &str) -> &'static str {
    if !AI_READ.is_match(text) {
        ""
    } else if AI_CHECKED.is_match(text) {
        "verifiee"
    } else {
        "a-verifier"
    }
}

fn event_of(text: &str) -> &'static str {
    let t = text.to_lowercase();
    if t.contains("recensement") {
        "recensement"
    } else if t.contains("baptême") || t.contains("bapteme") {
        "bapteme"
    } else if t.contains("inhumation") || t.contains("sépulture") {
        "inhumation"
    } else if t.contains("mariage") {
        "mariage"
    } else if t.contains("décès") || t.contains("deces") || t.contains("sépulture") {
        "deces"
    } else if t.contains("naissance") {
        "naissance"
    } else {
        "general"
    }
}

/// Coupe « titre : détail » au premier « : » qui n'est pas celui d'une adresse web.
fn split_detail(line: &str) -> (&str, &str) {
    let mut from = 0;
    while let Some(i) = line[from..].find(" : ") {
        let at = from + i;
        // « … sur Geneanet : https://… » : l'adresse fait partie de la référence
        let after = line[at + 3..].trim_start();
        if after.starts_with("http") {
            let end = URL.find(after).map(|m| m.end()).unwrap_or(0);
            let rest_at = at + 3 + (line[at + 3..].len() - after.len()) + end;
            let rest = line[rest_at..].trim_start_matches(['.', ' ']);
            return (&line[..rest_at], rest);
        }
        if !line[..at].ends_with("http") {
            return (&line[..at], line[at + 3..].trim());
        }
        from = at + 3;
    }
    (line, "")
}

fn clean_title(s: &str) -> String {
    let s = URL.replace_all(s, "");
    let s = s.trim().trim_end_matches([':', ',', '.', ';', ' ']);
    let s = s.trim_end_matches(", consultable sur").trim_end_matches(" consultable sur").trim_end_matches(" sur");
    s.trim().trim_end_matches([',', ' ']).to_string()
}

fn capitalize(s: &str) -> String {
    let mut c = s.chars();
    match c.next() {
        Some(f) => f.to_uppercase().collect::<String>() + c.as_str(),
        None => String::new(),
    }
}

fn parse(line: &str) -> Option<Parsed> {
    let line = line.trim().trim_start_matches("- ").trim();
    if line.len() < 3 {
        return None;
    }
    let (head, detail) = split_detail(line);
    let mut p = Parsed { quality: "copie", event: event_of(head), extract: detail.to_string(), ai_reading: ai_reading_of(line), ..Default::default() };
    let lower = line.to_lowercase();
    // sans les adresses web : « registres-paroissiaux » dans une URL ne dit rien de la source
    let lower_text = URL.replace_all(head, "").to_lowercase();

    if let Some(m) = GENEANET.captures(line) {
        let name = m[1].to_string();
        p.title = format!("Arbre en ligne « {name} » sur Geneanet");
        p.kind = "base";
        p.url = format!("https://gw.geneanet.org/{name}");
        p.quality = "indirect";
        p.page = URL.find(line).map(|u| u.as_str().to_string()).filter(|u| u.contains('?')).unwrap_or_default();
        // « (dépouillements des registres…) » après l'adresse : précision utile
        p.extract = detail.trim_matches(['(', ')', '.', ' ']).to_string();
        p.event = "general";
        return Some(p);
    }
    if lower.contains("matchid") || lower.contains("fichier des personnes décédées") {
        p.title = "Fichier des personnes décédées de l’INSEE".into();
        p.kind = "base";
        p.url = "https://deces.matchid.io".into();
        p.repository = "INSEE".into();
        p.event = "deces";
        return Some(p);
    }

    p.url = URL.find(line).map(|u| u.as_str().to_string()).unwrap_or_default();
    p.repository = ARCHIVES.find(line).map(|m| m.as_str().trim().to_string()).unwrap_or_default();
    p.cote = COTE.captures(line).map(|c| c[1].trim().to_string()).unwrap_or_default();
    p.page = PAGE.find_iter(head).map(|m| m.as_str().to_string()).collect::<Vec<_>>().join(", ");

    let is_record = !p.cote.is_empty() || !p.repository.is_empty() || lower.starts_with("acte ") || lower.starts_with("registre");
    if is_record {
        p.quality = "original";
        let lead = head.to_lowercase();
        p.kind = if lead.starts_with("recensement") || (lower_text.contains("recensement") && !lead.contains("état civil") && !lead.starts_with("acte")) {
            "recensement"
        } else if lower_text.contains("matricule") || lower_text.contains("militaire") {
            "militaire"
        } else if lower_text.contains("paroiss") || lower_text.contains("baptême") {
            "paroisse"
        } else if lower_text.contains("notari") || lower_text.contains("notaire") {
            "notaire"
        } else {
            "etat-civil"
        };
        if lower.contains("relevé") {
            p.quality = "copie";
        }
        // titre : la référence sans le dépôt, la cote ni la page
        let no_parens = PARENS.replace_all(&URL.replace_all(head, ""), "").to_string();
        let first = no_parens
            .split(". ")
            .map(str::trim)
            .find(|s| !s.is_empty() && (p.repository.is_empty() || s.trim_end_matches('.') != p.repository))
            .unwrap_or("")
            .to_string();
        let parts: Vec<&str> = first
            .split(", ")
            .map(str::trim)
            .filter(|seg| {
                !seg.is_empty()
                    && (p.repository.is_empty() || !seg.starts_with(p.repository.as_str()))
                    && !PAGE.find(seg).is_some_and(|m| m.start() == 0 && m.end() >= seg.trim_end_matches(['.', ':', ' ']).len())
            })
            .collect();
        let t = clean_title(&parts.join(", "));
        p.title = capitalize(if t.is_empty() { p.cote.as_str() } else { t.as_str() });
        if p.title.is_empty() {
            p.title = p.repository.clone();
        }
        return Some(p);
    }

    // témoignage : « Robin : … », « Alain Monteil (père de Robin), décembre 2026 : … »
    let who = PARENS_TAIL.replace(head.split(',').next().unwrap_or(head), "").trim().to_string();
    let words = who.split_whitespace().count();
    if !detail.is_empty() && (1..=4).contains(&words) && who.chars().next().is_some_and(char::is_uppercase) && !who.chars().any(|c| c.is_ascii_digit()) {
        let elided = head.trim().starts_with(['A', 'E', 'I', 'O', 'U', 'Y', 'É', 'È', 'Â', 'Î', 'H']);
        p.title = format!("Témoignage {}{}", if elided { "d’" } else { "de " }, head.trim());
        p.kind = "temoignage";
        p.quality = "indirect";
        p.event = "general";
        return Some(p);
    }

    p.kind = if lower.contains("arbre") || lower.contains("geneanet") || lower.contains("familysearch") { "base" } else { "autre" };
    if p.kind == "base" {
        p.quality = "indirect";
    }
    p.title = clean_title(head);
    if p.title.chars().count() > 160 {
        p.title = p.title.chars().take(157).collect::<String>() + "…";
    }
    (!p.title.is_empty()).then_some(p)
}

/// Mentions de source trouvées dans les notes d'une fiche.
fn mentions_in_notes(notes: &str) -> Vec<String> {
    let mut out = Vec::new();
    for c in SOURCES_BLOCK.captures_iter(notes) {
        let inline = c[1].trim();
        if !inline.is_empty() {
            out.push(inline.to_string());
        }
        for l in c[2].lines() {
            let l = l.trim().trim_start_matches("- ").trim();
            if !l.is_empty() {
                out.push(l.to_string());
            }
        }
    }
    out
}

/// Clé de rapprochement : deux mentions de la même source donnent une seule source.
fn source_key(p: &Parsed) -> String {
    // un registre (cote) regroupe ses actes, sauf quand le titre décrit un acte précis
    if !p.cote.is_empty() && !p.title.to_lowercase().starts_with("acte ") {
        return format!("cote:{}", p.cote.to_lowercase().replace(' ', ""));
    }
    format!("titre:{}", p.title.to_lowercase())
}

pub fn plan(conn: &Connection, tree_id: &str) -> Res<ImportPlan> {
    let existing = crate::sources::load(conn, tree_id)?;
    let mut by_key: HashMap<String, usize> = HashMap::new();
    let mut planned: Vec<PlannedSource> = Vec::new();
    for s in &existing.sources {
        let key = if s.cote.is_empty() || s.title.to_lowercase().starts_with("acte ") {
            format!("titre:{}", s.title.to_lowercase())
        } else {
            format!("cote:{}", s.cote.to_lowercase().replace(' ', ""))
        };
        by_key.entry(key).or_insert_with(|| {
            planned.push(PlannedSource { source: s.clone(), existing: true, citations: vec![] });
            planned.len() - 1
        });
    }
    // citations déjà présentes : (source, personne, page)
    let mut cited: HashSet<(String, String, String)> =
        existing.citations.iter().map(|c| (c.source_id.clone(), c.person_id.clone(), c.page.clone())).collect();
    let ts = now();
    // premier prénom de chaque personne : un acte « de naissance de Firmin » cité sur la fiche
    // de son père ne prouve pas la naissance du père
    let first_names: HashMap<String, String> = {
        let mut stmt = conn.prepare("select id, first_names from persons where tree_id = ?1").map_err(err)?;
        let rows = stmt
            .query_map([tree_id], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))
            .map_err(err)?
            .collect::<rusqlite::Result<Vec<_>>>()
            .map_err(err)?;
        rows.into_iter().map(|(id, f)| (id, f.split_whitespace().next().unwrap_or("").to_lowercase())).collect()
    };
    let about_someone_else = |title: &str, person: &str| -> bool {
        let t = title.to_lowercase();
        let named = t.contains(" de ") && (t.starts_with("acte") || t.starts_with("naissance") || t.starts_with("décès") || t.starts_with("baptême"));
        let first = first_names.get(person).map(String::as_str).unwrap_or("");
        named && !first.is_empty() && !t.contains(first)
    };

    let mut add = |p: Parsed, person: &str, document: Option<String>, event: Option<&'static str>| {
        let event = if about_someone_else(&p.title, person) { Some("general") } else { event };
        let key = source_key(&p);
        let i = *by_key.entry(key).or_insert_with(|| {
            planned.push(PlannedSource {
                source: Source {
                    id: new_id(),
                    tree_id: tree_id.into(),
                    title: p.title.clone(),
                    kind: p.kind.into(),
                    repository: p.repository.clone(),
                    cote: p.cote.clone(),
                    url: p.url.clone(),
                    notes: String::new(),
                    created_at: ts.clone(),
                    updated_at: ts.clone(),
                },
                existing: false,
                citations: vec![],
            });
            planned.len() - 1
        });
        let ps = &mut planned[i];
        let sid = ps.source.id.clone();
        if !cited.insert((sid.clone(), person.to_string(), p.page.clone())) {
            // déjà citée : on complète seulement le document s'il manquait
            if let (Some(d), Some(c)) = (document, ps.citations.iter_mut().find(|c| c.person_id == person && c.page == p.page)) {
                c.document_id.get_or_insert(d);
            }
            return;
        }
        ps.citations.push(Citation {
            id: new_id(),
            tree_id: tree_id.into(),
            source_id: sid,
            person_id: person.into(),
            document_id: document,
            event: event.unwrap_or(p.event).into(),
            page: p.page,
            quality: p.quality.into(),
            extract: p.extract,
            created_at: ts.clone(),
            ai_reading: p.ai_reading.into(),
        });
    };

    // 1. actes rattachés à des personnes
    let mut stmt = conn
        .prepare(
            "select d.id, d.title, d.description, dp.person_id from documents d
             join document_persons dp on dp.document_id = d.id
             where d.tree_id = ?1 and d.kind = 'acte' order by d.created_at, dp.person_id",
        )
        .map_err(err)?;
    let actes = stmt
        .query_map([tree_id], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?, r.get::<_, String>(2)?, r.get::<_, String>(3)?)))
        .map_err(err)?
        .collect::<rusqlite::Result<Vec<_>>>()
        .map_err(err)?;
    for (doc, title, description, person) in actes {
        let text = if description.trim().is_empty() { title.clone() } else { description.clone() };
        if let Some(mut p) = parse(&text) {
            if p.cote.is_empty() && p.repository.is_empty() {
                // pas de référence d'archives : l'acte est sa propre source
                p.title = title.clone();
                p.kind = if title.to_lowercase().contains("recensement") { "recensement" } else { "etat-civil" };
                p.quality = "original";
            }
            p.ai_reading = ai_reading_of(&format!("{title} {description}"));
            p.extract.clear();
            let event = if about_someone_else(&title, &person) { "general" } else { event_of(&title) };
            add(p, &person, Some(doc.clone()), Some(event));
        }
    }

    // 2. lignes « Source : » des notes
    let mut stmt = conn.prepare("select id, notes from persons where tree_id = ?1 order by created_at").map_err(err)?;
    let notes = stmt
        .query_map([tree_id], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))
        .map_err(err)?
        .collect::<rusqlite::Result<Vec<_>>>()
        .map_err(err)?;
    for (person, text) in notes {
        for m in mentions_in_notes(&text) {
            if let Some(p) = parse(&m) {
                add(p, &person, None, None);
            }
        }
    }

    planned.retain(|p| !p.citations.is_empty());
    planned.sort_by(|a, b| b.citations.len().cmp(&a.citations.len()).then(a.source.title.cmp(&b.source.title)));
    Ok(ImportPlan { sources: planned })
}

pub fn apply(conn: &Connection, plan: &ImportPlan) -> Res<()> {
    for ps in &plan.sources {
        if !ps.existing {
            insert_source(conn, &ps.source)?;
        }
        for c in &ps.citations {
            insert_citation(conn, c)?;
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reconnait_les_lectures_par_l_ia() {
        let p = parse("Archives départementales du Lot, naissances 1861 (4 E 2386), acte n°13, vue 2. Lu par Claude, à vérifier.").unwrap();
        assert_eq!(p.quality, "original");
        assert_eq!(p.ai_reading, "a-verifier");
        assert_eq!(ai_reading_of("Transcription par l’IA, relue sur l’acte par Robin le 22/12/2026"), "verifiee");
        assert_eq!(ai_reading_of("Lecture avec Claude, vérifiée mot à mot"), "verifiee");
        assert_eq!(ai_reading_of("Acte n° 13, lu par Robin"), "");
        assert_eq!(ai_reading_of("Claude Monteil, cultivateur"), "");
    }

    #[test]
    fn comprend_les_mentions_courantes() {
        let p = parse("Arbre en ligne « lathune » (Christophe Sansou) sur Geneanet : https://gw.geneanet.org/lathune?lang=fr&n=cayrel&p=maria+julie+ida.").unwrap();
        assert_eq!(p.title, "Arbre en ligne « lathune » sur Geneanet");
        assert_eq!(p.url, "https://gw.geneanet.org/lathune");
        assert_eq!(p.page, "https://gw.geneanet.org/lathune?lang=fr&n=cayrel&p=maria+julie+ida");
        assert_eq!(p.quality, "indirect");

        let p = parse("Fichier des personnes décédées de l'INSEE, consultable sur https://deces.matchid.io : MONTEIL Paul, né le 01/04/1927 à Toulouse").unwrap();
        assert_eq!(p.title, "Fichier des personnes décédées de l’INSEE");
        assert_eq!(p.extract, "MONTEIL Paul, né le 01/04/1927 à Toulouse");

        let p = parse("Archives départementales du Lot, état civil de Saint-Hilaire (Saint-Hilaire-Bessonies), naissances 1861 (4 E 2386), acte n°13, vue 2 : https://archives.lot.fr/x Âgé de 34 ans").unwrap();
        assert_eq!(p.repository, "Archives départementales du Lot");
        assert_eq!(p.cote, "4 E 2386");
        assert_eq!(p.page, "acte n°13, vue 2");
        assert_eq!(p.title, "État civil de Saint-Hilaire, naissances 1861");
        assert_eq!(p.kind, "etat-civil");
        assert_eq!(p.quality, "original");
        assert_eq!(p.event, "naissance");
        assert_eq!(p.extract, "Âgé de 34 ans");

        let p = parse("Acte de naissance n° 11 de Firmin Lapergue, Cardaillac, 12 avril 1910 (registre 4 E 3549, année 1910, image 6 sur 17). Archives départementales du Lot, registres d'état civil en ligne").unwrap();
        assert_eq!(p.cote, "4 E 3549");
        assert_eq!(p.repository, "Archives départementales du Lot");
        assert_eq!(p.page, "Acte de naissance n° 11, image 6 sur 17");
        assert_eq!(p.title, "Acte de naissance n° 11 de Firmin Lapergue, Cardaillac, 12 avril 1910");
        assert_eq!(p.kind, "etat-civil");

        let p = parse("Recensement de 1936 à Bettainvillers (Archives de Meurthe-et-Moselle, 6 M 33/65, image 4 sur 7, ménages 42 et 43)").unwrap();
        assert_eq!(p.kind, "recensement");
        assert_eq!(p.repository, "Archives de Meurthe-et-Moselle");
        assert_eq!(p.cote, "6 M 33/65");
        assert_eq!(parse("Mariage (cote 2 Mi-EC 98/R 2, image 494)").unwrap().cote, "2 Mi-EC 98/R 2");
        assert_eq!(p.title, "Recensement de 1936 à Bettainvillers");

        let p = parse("Alain Monteil (père de Robin), décembre 2026 : noms des parents de Paul et de Denise.").unwrap();
        assert_eq!(p.kind, "temoignage");
        assert_eq!(p.title, "Témoignage d’Alain Monteil (père de Robin), décembre 2026");
        let p = parse("Robin : grand-père paternel").unwrap();
        assert_eq!(p.title, "Témoignage de Robin");
    }

    #[test]
    fn trouve_les_blocs_sources() {
        let notes = "Statut : prouvé.\nSources :\n- Robin : grand-père.\n- Fichier X : y\n\nAutre\nSource : Arbre en ligne « a » sur Geneanet : https://gw.geneanet.org/a.";
        assert_eq!(
            mentions_in_notes(notes),
            vec!["Robin : grand-père.", "Fichier X : y", "Arbre en ligne « a » sur Geneanet : https://gw.geneanet.org/a."]
        );
    }
}
