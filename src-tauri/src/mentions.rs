//! Documents et sources qui parlent d'une personne vivante sans être rattachés à elle : la fiche de
//! famille jointe à l'arrière-grand-père cite aussi ses petits-enfants. `site::protect` ne les voit
//! pas, il ne suit que les liens. On lit ici les textes (titre, description, transcriptions).
//!
//! Un nom ne prouve rien : un aïeul porte souvent le même. Ce qui est trouvé est donc retiré de
//! l'export mais montré, avec l'extrait, et l'utilisateur peut laisser partir ce qu'il veut
//! (`BranchOptions::allowed`). Pour ne pas retirer les vieux actes, un nom qui s'explique par une
//! personne décédée ne compte pas dans un document plus ancien que la personne vivante.
//!
//! Limite : un nom visible seulement sur l'image, écrit nulle part, ne peut pas être trouvé.

use crate::db::{Document, Person, TreeData};
use crate::site::{year_of, SiteData, LIVING_MAX_AGE};
use crate::update::fold;
use serde::Serialize;
use std::collections::{BTreeSet, HashMap, HashSet};

#[derive(Serialize, Debug, Clone, Copy, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum Kind {
    Document,
    Source,
}

/// Un document ou une source à vérifier avant l'export.
#[derive(Serialize, Debug, Clone)]
pub struct Mention {
    pub id: String,
    pub kind: Kind,
    pub title: String,
    /// personnes vivantes de l'arbre dont le nom y figure
    pub names: Vec<String>,
    /// sinon : année de naissance, il y a moins de cent ans, d'une personne que l'arbre ne connaît pas
    pub born: Option<i64>,
    /// le passage en question
    pub excerpt: String,
}

/// Mots qui ne distinguent pas un nom de famille d'un autre.
const PARTICLES: &[&str] = &["de", "du", "des", "d", "la", "le", "les", "l", "di", "da", "del", "della", "von", "van", "et"];
/// « Saint Jacques » est un lieu, pas un prénom.
const SAINTS: &[&str] = &["saint", "sainte", "st", "ste"];
/// Écart, en mots, entre un prénom et un nom qui vont ensemble : « Jacques des Prés de Garnier ».
const NEAR: usize = 4;
/// Écart, en mots, entre « né » et l'année : « née à Cahors, rue du Lot, le 3 mars 1950 ».
const BIRTH_SPAN: usize = 14;

struct Word {
    text: String,
    start: usize,
    end: usize,
    /// commence par une majuscule, et ne suit pas « Saint »
    name: bool,
    /// relié au mot suivant par un trait d'union : « Jean-Pierre »
    joined: bool,
    /// séparé du mot suivant par une simple espace : « Jacques Martin », pas « Jacques, Martin »
    spaced: bool,
}

fn words(text: &str) -> Vec<Word> {
    let mut out: Vec<Word> = Vec::new();
    let mut start = None;
    for (i, c) in text.char_indices().chain([(text.len(), ' ')]) {
        match (c.is_alphanumeric(), start) {
            (true, None) => start = Some(i),
            (false, Some(s)) => {
                let raw = &text[s..i];
                let after_saint = out.last().is_some_and(|w| SAINTS.contains(&w.text.as_str()));
                let joined = c == '-' && text[i + 1..].starts_with(char::is_uppercase);
                out.push(Word { text: fold(raw), start: s, end: i, name: raw.starts_with(char::is_uppercase) && !after_saint, joined, spaced: c == ' ' && i < text.len() && text[i + 1..].starts_with(char::is_alphanumeric) });
                start = None;
            }
            _ => {}
        }
    }
    out
}

fn first_name_words(p: &Person) -> Vec<String> {
    words(&p.first_names).into_iter().map(|w| w.text).collect()
}

/// Mots distinctifs du nom de famille et du nom de naissance.
fn surname_words(p: &Person) -> HashSet<String> {
    let all = [&p.last_name, &p.birth_name].into_iter().flat_map(|s| words(s));
    all.filter(|w| w.name && w.text.len() > 1 && !PARTICLES.contains(&w.text.as_str()) && !SAINTS.contains(&w.text.as_str())).map(|w| w.text).collect()
}

/// Personne vivante, prête à être cherchée.
struct Wanted {
    label: String,
    /// « Anne », ou « Marie », « Jeanne » pour Marie-Jeanne
    first: Vec<String>,
    surnames: HashSet<String>,
    /// elle n'est pas née avant
    born: i64,
}

/// Comment le nom apparaît dans un texte.
#[derive(Clone, Copy, PartialEq, Eq)]
enum Found {
    /// prénom et nom, côte à côte ou non
    Full,
    FirstOnly,
}

struct Searcher<'a> {
    wanted: Vec<Wanted>,
    dead: HashMap<&'a str, HashSet<String>>,
    /// prénoms portés par des personnes décédées
    dead_first: HashSet<String>,
    /// (prénom, mot du nom) de personnes décédées : les homonymes
    dead_full: HashSet<(String, String)>,
    /// (prénom, année de naissance) de personnes décédées
    dead_born: HashSet<(String, i64)>,
    cutoff: i64,
    this_year: i64,
}

impl<'a> Searcher<'a> {
    fn new(data: &'a TreeData, living: &HashSet<String>, this_year: i64) -> Self {
        let cutoff = this_year - LIVING_MAX_AGE;
        let mut s = Searcher {
            wanted: vec![],
            dead: HashMap::new(),
            dead_first: HashSet::new(),
            dead_full: HashSet::new(),
            dead_born: HashSet::new(),
            cutoff,
            this_year,
        };
        for p in &data.persons {
            if living.contains(&p.id) {
                // seul le prénom usuel : « Anne », ou « Marie-Jeanne » en entier
                let all = words(&p.first_names);
                let len = all.iter().position(|w| !w.joined).map_or(all.len(), |i| i + 1);
                let first: Vec<String> = all.into_iter().take(len).map(|w| w.text).collect();
                if first.iter().any(|f| f.chars().count() > 1) {
                    let usual = p.first_names.split([' ', ',']).next().unwrap_or("");
                    let label = format!("{usual} {}", p.family_name()).trim().to_string();
                    s.wanted.push(Wanted { label, first, surnames: surname_words(p), born: year_of(&p.birth_date).unwrap_or(cutoff) });
                }
                continue;
            }
            let first = first_name_words(p);
            let born = year_of(&p.birth_date);
            for f in &first {
                s.dead_full.extend(surname_words(p).into_iter().map(|n| (f.clone(), n)));
                s.dead_born.extend(born.map(|y| (f.clone(), y)));
            }
            s.dead_first.extend(first.iter().cloned());
            s.dead.insert(&p.id, first.into_iter().collect());
        }
        s
    }

    /// Où et comment `w` est nommée : position du prénom, et s'il est accompagné du nom.
    fn find(&self, text: &[Word], w: &Wanted) -> Option<(usize, Found)> {
        let n = w.first.len();
        let firsts: Vec<usize> = (0..text.len().saturating_sub(n - 1))
            .filter(|&i| {
                text[i].name
                    && (0..n).all(|k| text[i + k].text == w.first[k])
                    // « Jean » n'est pas « Jean-Pierre », « Pierre » non plus
                    && !text[i + n - 1].joined
                    && !(i > 0 && text[i - 1].joined)
            })
            .collect();
        let names: Vec<usize> = (0..text.len()).filter(|&i| text[i].name && w.surnames.contains(&text[i].text)).collect();
        if let Some(&i) = firsts.iter().find(|&&i| names.iter().any(|&j| i.abs_diff(j) <= NEAR)) {
            return Some((i, Found::Full));
        }
        // « Jacques Martin » est quelqu'un d'autre, si ce prénom est aussi porté par des défunts
        let ambiguous = self.dead_first.contains(&w.first[0]);
        let someone_else = |i: usize| ambiguous && text[i + n - 1].spaced && text.get(i + n).is_some_and(|next| next.name);
        let first = firsts.into_iter().find(|&i| !someone_else(i))?;
        Some((first, if names.is_empty() { Found::FirstOnly } else { Found::Full }))
    }

    /// Ce que dit `text`, écrit en `year` (inconnu : `None`), à propos des personnes `linked`.
    fn look(&self, text: &str, year: Option<i64>, photo: bool, linked: &HashSet<&str>) -> Option<(Vec<String>, Option<i64>, String)> {
        let text_words = words(text);
        let recent = year.map_or(photo, |y| y >= self.cutoff);
        let linked_dead = |f: &str| linked.iter().any(|id| self.dead.get(id).is_some_and(|d| d.contains(f)));
        // le nom complet d'abord : c'est l'extrait le plus parlant
        let mut hits: Vec<(usize, &Wanted)> = vec![];
        let mut alone: Vec<(usize, &Wanted)> = vec![];
        let mut maybe: Vec<(usize, &Wanted)> = vec![];
        for w in &self.wanted {
            let Some((at, found)) = self.find(&text_words, w) else { continue };
            let first = w.first[0].as_str();
            let old = year.is_some_and(|y| y < w.born);
            match found {
                Found::Full => {
                    let namesake = w.surnames.iter().any(|n| self.dead_full.contains(&(first.to_string(), n.clone())));
                    if !(old && (namesake || linked_dead(first))) {
                        hits.push((at, w));
                    }
                }
                // un prénom seul ne dit quelque chose que dans un texte qui n'est pas ancien
                Found::FirstOnly if old || linked_dead(first) => {}
                Found::FirstOnly if recent || !self.dead_first.contains(first) => alone.push((at, w)),
                Found::FirstOnly => maybe.push((at, w)),
            }
        }
        // « Jacques et Hugo » : deux prénoms de vivants ensemble ne sont plus un hasard
        hits.append(&mut alone);
        if maybe.len() > 1 || !hits.is_empty() {
            hits.append(&mut maybe);
        }
        if let Some(&(at, _)) = hits.first() {
            let names: BTreeSet<String> = hits.iter().map(|(_, w)| w.label.clone()).collect();
            return Some((names.into_iter().collect(), None, excerpt(text, &text_words[at])));
        }
        // un acte ancien ne parle pas d'une naissance de moins de cent ans
        if year.is_some_and(|y| y < self.cutoff) {
            return None;
        }
        let (at, born) = self.recent_birth(&text_words, year)?;
        Some((vec![], Some(born), excerpt(text, &text_words[at])))
    }

    /// Naissance de moins de cent ans qui n'est pas celle d'une personne décédée de l'arbre.
    fn recent_birth(&self, text: &[Word], year: Option<i64>) -> Option<(usize, i64)> {
        text.iter().enumerate().find_map(|(i, w)| {
            let y: i64 = (w.text.len() == 4).then(|| w.text.parse().ok()).flatten()?;
            if y < self.cutoff || y > self.this_year {
                return None;
            }
            let before = &text[i.saturating_sub(BIRTH_SPAN)..i];
            let birth = before.iter().rposition(|w| matches!(w.text.as_str(), "ne" | "nee" | "nes" | "nees" | "naissance"));
            // « née en 1902, décédée en 1983 » : l'année est celle d'un autre événement
            let told = birth.is_some_and(|b| !before[b + 1..].iter().any(|w| (w.text.len() == 4 && w.text.parse::<i64>().is_ok()) || is_other_event(&w.text)));
            // dans un recensement de 1936, « 1931 » est une naissance
            let listed = year.is_some_and(|d| y < d && d >= self.cutoff) && before.last().is_some_and(|w| w.name) && !before.iter().any(|w| is_other_event(&w.text));
            let known = || text.iter().any(|w| w.name && self.dead_born.contains(&(w.text.clone(), y)));
            ((told || listed) && !known()).then_some((i, y))
        })
    }
}

/// L'année qui suit est celle d'autre chose qu'une naissance. « lu par Claude le… » : la date de lecture.
fn is_other_event(word: &str) -> bool {
    matches!(word, "lu" | "lue" | "lus" | "lues" | "relu" | "relue" | "envoye" | "envoyee") || ["dece", "mort", "mari", "epou", "divor", "inhum", "enterr", "sepult"].iter().any(|s| word.starts_with(s))
}

/// Une soixantaine de caractères de part et d'autre, sur une ligne, coupés entre deux mots.
fn excerpt(text: &str, w: &Word) -> String {
    const AROUND: usize = 60;
    let left: String = {
        let chars: Vec<char> = text[..w.start].chars().rev().take(AROUND).collect();
        chars.into_iter().rev().collect()
    };
    let cut_left = text[..w.start].chars().nth(AROUND).is_some();
    let left = if cut_left { format!("…{}", left.split_once(char::is_whitespace).map_or("", |(_, r)| r)) } else { left };
    let right: String = text[w.end..].chars().take(AROUND).collect();
    let right = if text[w.end..].chars().nth(AROUND).is_some() { format!("{}…", right.rsplit_once(char::is_whitespace).map_or("", |(l, _)| l)) } else { right };
    format!("{left}{}{right}", &text[w.start..w.end]).split_whitespace().collect::<Vec<_>>().join(" ")
}

/// Année d'un document : sa date, sinon la dernière année de son titre.
fn year_from(date: &str, title: &str, this_year: i64) -> Option<i64> {
    let last = |s: &str| words(s).iter().filter(|w| w.text.len() == 4).filter_map(|w| w.text.parse().ok()).filter(|y| (1000..=this_year).contains(y)).max();
    last(date).or_else(|| last(title))
}

/// Ce qui, dans `site` prêt à partir, parle d'une personne de `living`. `data` : l'arbre entier, non protégé.
pub fn find(site: &SiteData, data: &TreeData, living: &HashSet<String>, this_year: i64) -> Vec<Mention> {
    if living.is_empty() {
        return vec![];
    }
    let searcher = Searcher::new(data, living, this_year);
    let mut of_doc: HashMap<&str, HashSet<&str>> = HashMap::new();
    let mut of_source: HashMap<&str, HashSet<&str>> = HashMap::new();
    let mut cited: HashMap<&str, BTreeSet<&str>> = HashMap::new();
    for l in &data.document_persons {
        of_doc.entry(&l.document_id).or_default().insert(&l.person_id);
    }
    for c in &site.sources.citations {
        if let Some(d) = &c.document_id {
            of_doc.entry(d).or_default().insert(&c.person_id);
        }
        of_source.entry(&c.source_id).or_default().insert(&c.person_id);
        cited.entry(&c.source_id).or_default().extend([c.page.trim(), c.extract.trim()]);
    }
    let mut readings: HashMap<&str, Vec<&str>> = HashMap::new();
    for r in &site.readings {
        readings.entry(&r.document_id).or_default().push(&r.text);
    }
    let none = HashSet::new();
    let document = |d: &Document| {
        let mut parts = vec![d.title.as_str(), d.description.as_str()];
        parts.extend(readings.get(d.id.as_str()).into_iter().flatten());
        let year = year_from(&d.doc_date, &d.title, this_year);
        let (names, born, excerpt) = searcher.look(&parts.join("\n"), year, d.kind == "photo", of_doc.get(d.id.as_str()).unwrap_or(&none))?;
        Some(Mention { id: d.id.clone(), kind: Kind::Document, title: d.title.clone(), names, born, excerpt })
    };
    let source = |s: &crate::sources::Source| {
        let mut parts = vec![s.title.as_str(), s.repository.as_str(), s.cote.as_str()];
        parts.extend(cited.get(s.id.as_str()).into_iter().flatten().filter(|t| !t.is_empty()));
        let year = year_from("", &s.title, this_year);
        let (names, born, excerpt) = searcher.look(&parts.join("\n"), year, false, of_source.get(s.id.as_str()).unwrap_or(&none))?;
        Some(Mention { id: s.id.clone(), kind: Kind::Source, title: s.title.clone(), names, born, excerpt })
    };
    let mut found: Vec<Mention> = site.tree.documents.iter().filter_map(document).collect();
    found.extend(site.sources.sources.iter().filter_map(source));
    found
}

/// Retire ces documents et ces sources, avec tout ce qui en dépend.
pub fn remove(site: &mut SiteData, gone: &HashSet<String>) {
    let t = &mut site.tree;
    t.documents.retain(|d| !gone.contains(&d.id));
    t.document_persons.retain(|l| !gone.contains(&l.document_id));
    for p in &mut t.persons {
        p.photo_document_id = p.photo_document_id.take().filter(|d| !gone.contains(d));
    }
    site.readings.retain(|r| !gone.contains(&r.document_id));
    site.sources.sources.retain(|s| !gone.contains(&s.id));
    site.sources.citations.retain(|c| !gone.contains(&c.source_id));
    for c in &mut site.sources.citations {
        c.document_id = c.document_id.take().filter(|d| !gone.contains(d));
    }
    // le lieu de vie reste, sans sa source
    let left: HashSet<&str> = site.sources.citations.iter().map(|c| c.id.as_str()).collect();
    for r in &mut t.residences {
        r.citation_id = r.citation_id.take().filter(|c| left.contains(c.as_str()));
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const YEAR: i64 = 2026;

    fn person(id: &str, first: &str, last: &str, birth: &str, dead: bool) -> Person {
        Person { id: id.into(), first_names: first.into(), last_name: last.into(), birth_date: birth.into(), is_deceased: dead, ..Default::default() }
    }

    /// Vivants : Lucie, Jacques, Marie-Jeanne et Hugo. Défunts : Jacques l'ancien, Ugo, Hugo Petit.
    fn tree() -> TreeData {
        TreeData {
            tree: crate::db::Tree { id: "t".into(), name: "Famille".into(), root_person_id: None, created_at: String::new() },
            persons: vec![
                person("lucie", "Lucie Anne", "GARNIER", "1954", false),
                person("jacques", "Jacques", "DES PRÉS DE GARNIER", "", false),
                person("mj", "Marie-Jeanne", "ROUX", "1960", false),
                person("hugo", "Hugo", "ROUX SAINT-VICTOR", "1970", false),
                person("vieux", "Jacques", "GARNIER", "1802", true),
                person("ugo", "Ugo", "GARNIER", "1931", true),
                person("petit", "Hugo", "PETIT", "1810", true),
            ],
            parent_links: vec![],
            unions: vec![],
            documents: vec![],
            document_persons: vec![],
            highlights: vec![],
            residences: vec![],
        }
    }

    /// Noms trouvés (ou « né en … ») dans un texte de l'année donnée, rattaché à `linked`.
    fn look(text: &str, year: Option<i64>, photo: bool, linked: &[&str]) -> Vec<String> {
        let data = tree();
        let living = data.persons.iter().filter(|p| !p.is_deceased).map(|p| p.id.clone()).collect();
        let found = Searcher::new(&data, &living, YEAR).look(text, year, photo, &linked.iter().copied().collect());
        found.map_or(vec![], |(names, born, _)| if names.is_empty() { vec![format!("né en {}", born.unwrap())] } else { names })
    }

    #[test]
    fn noms_de_vivants() {
        assert_eq!(look("Enfants : Ugo 1931, Lucie 1954", None, false, &["ugo"]), ["Lucie GARNIER"]);
        assert_eq!(look("née GARNIER Lucie", Some(1990), false, &[]), ["Lucie GARNIER"]);
        // le nom et le prénom loin l'un de l'autre, comme dans une fiche de famille
        assert_eq!(look("Famille Garnier, de Cahors. Ils ont eu de nombreux enfants, dont l'aîné Jacques, né au pays", None, false, &[]), ["Jacques DES PRÉS DE GARNIER"]);
        assert_eq!(look("Marie-Jeanne au jardin", None, false, &[]), ["Marie-Jeanne ROUX"]);
        // sans majuscule ou en partie : ce n'est pas un prénom
        assert!(look("lucie ; Jean-Lucie ; Lucie-Anne ; Marie", None, false, &[]).is_empty());
    }

    #[test]
    fn homonymes_des_vieux_actes() {
        // un acte ancien ne nomme pas un vivant, mais un aïeul du même nom
        assert!(look("Jacques GARNIER, laboureur", Some(1830), false, &[]).is_empty());
        assert!(look("Lucie, fille de Jacques, laboureur", Some(1830), false, &[]).is_empty());
        // sauf si rien ne l'explique : « copie envoyée par Lucie Garnier »
        assert_eq!(look("Mariage, 1830. Copie envoyée par Lucie Garnier", Some(1830), false, &[]), ["Lucie GARNIER"]);
        // acte sans date : un prénom courant chez les aïeux ne suffit pas
        assert!(look("Jacques, témoin", None, false, &[]).is_empty());
        assert!(look("Hugo Petit, boucher", None, false, &[]).is_empty());
        assert!(look("place Saint Jacques, maison Garnier", None, false, &[]).is_empty());
        // deux ensemble, ou un document récent : si
        assert_eq!(look("Jacques et Hugo à la plage", None, false, &[]).len(), 2);
        assert_eq!(look("Jacques à la plage", None, true, &[]).len(), 1);
        assert_eq!(look("Jacques, témoin", Some(1990), false, &[]).len(), 1);
        // le défunt rattaché porte ce prénom : c'est lui
        assert!(look("Jacques à la plage", None, true, &["vieux"]).is_empty());
    }

    #[test]
    fn naissances_recentes() {
        assert_eq!(look("Sa fille Zoé, née à Cahors le 3 mars 1950, y habite", None, false, &[]), ["né en 1950"]);
        assert_eq!(look("Recensement : Zoé | 1931 | Cahors", Some(1936), false, &[]), ["né en 1931"]);
        // connu et décédé, trop ancien, autre événement, date de lecture
        assert!(look("Ugo, né en 1931", None, false, &[]).is_empty());
        assert!(look("née en 1902, décédée en 1983", None, false, &[]).is_empty());
        assert!(look("née à Cahors, mariée en 1950", None, false, &[]).is_empty());
        assert!(look("né à Cahors. Transcription (lue par Claude le 1er janvier 2026)", None, false, &[]).is_empty());
    }

    #[test]
    fn extrait_coupe_entre_deux_mots() {
        let text = format!("{} Lucie\nGarnier {}", "à côté ".repeat(20), "été ".repeat(40));
        let w = words(&text);
        let e = excerpt(&text, w.iter().find(|w| w.text == "lucie").unwrap());
        assert!(e.starts_with("…") && e.ends_with("été…") && e.contains("Lucie Garnier"), "{e}");
        assert_eq!(excerpt("Lucie", &words("Lucie")[0]), "Lucie");
    }

    #[test]
    fn annee_du_document() {
        assert_eq!(year_from("27 décembre 2025", "Mariages 1881", YEAR), Some(2025));
        assert_eq!(year_from("", "Registres de Cahors, 1682-1792", YEAR), Some(1792));
        assert_eq!(year_from("", "Cote 5 Mi 9999", YEAR), None);
    }
}
