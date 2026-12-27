//! Export et import GEDCOM 5.5.1 (UTF-8), le format d'échange des logiciels de généalogie.
//! On garde l'essentiel : identité, naissance, décès, métier, notes, familles et unions,
//! ainsi que les sources (`0 @S1@ SOUR`) et leurs citations (`SOUR @S1@` + `PAGE`, `QUAY`…).

use crate::dates;
use crate::db::{Document, ParentLink, Person, TreeData, Union};
use crate::highlights::Highlight;
use crate::residences::Residence;
use crate::sources::{Citation, Source, Sources};
use std::collections::{BTreeMap, HashMap};

// ---------------------------------------------------------------------
// Export
// ---------------------------------------------------------------------

fn clean(s: &str) -> String {
    s.replace(['\r', '\n'], " ").trim().to_string()
}

/// Écrit un texte long en lignes CONT (sauts de ligne) et CONC (lignes trop longues).
fn push_text(out: &mut Vec<String>, level: usize, tag: &str, text: &str) {
    let mut first = true;
    for line in text.replace("\r\n", "\n").split('\n') {
        let chars: Vec<char> = line.chars().collect();
        let mut chunks: Vec<String> = chars.chunks(200).map(|c| c.iter().collect()).collect();
        if chunks.is_empty() {
            chunks.push(String::new());
        }
        for (i, chunk) in chunks.iter().enumerate() {
            let (lvl, t) = if first {
                (level, tag)
            } else if i == 0 {
                (level + 1, "CONT")
            } else {
                (level + 1, "CONC")
            };
            first = false;
            out.push(if chunk.is_empty() {
                format!("{lvl} {t}")
            } else {
                format!("{lvl} {t} {chunk}")
            });
        }
    }
}

fn push_event(out: &mut Vec<String>, tag: &str, date: &str, place: &str, force: bool) {
    let (date, place) = (dates::to_gedcom(date), clean(place));
    if date.is_empty() && place.is_empty() {
        if force {
            out.push(format!("1 {tag} Y"));
        }
        return;
    }
    out.push(format!("1 {tag}"));
    if !date.is_empty() {
        out.push(format!("2 DATE {date}"));
    }
    if !place.is_empty() {
        out.push(format!("2 PLAC {place}"));
    }
}

/// Famille GEDCOM : un couple (ou un parent seul) et ses enfants.
#[derive(Default)]
struct Fam {
    spouses: Vec<String>,
    union: Option<Union>,
    children: Vec<String>,
}

/// Familles où écrire un enfant selon ses parents (triés) : une seule en général. Une famille GEDCOM n'a
/// que deux parents ; s'il y en a davantage (doublon pas encore fusionné, adoption), l'enfant est écrit
/// dans plusieurs familles, d'abord celle d'un couple connu, pour qu'aucun lien ne se perde.
fn parent_families(mut parents: Vec<String>, couples: &BTreeMap<Vec<String>, Fam>) -> Vec<Vec<String>> {
    if parents.len() <= 2 {
        return vec![parents];
    }
    let mut out = Vec::new();
    let known = |a: &String, b: &String| couples.get(&vec![a.clone(), b.clone()]).is_some_and(|f| f.union.is_some());
    'couples: loop {
        for i in 0..parents.len() {
            for j in i + 1..parents.len() {
                if known(&parents[i], &parents[j]) {
                    let b = parents.remove(j);
                    let a = parents.remove(i);
                    out.push(vec![a, b]);
                    continue 'couples;
                }
            }
        }
        break;
    }
    out.extend(parents.into_iter().map(|p| vec![p]));
    out
}

/// Qualité de la preuve ↔ QUAY de GEDCOM (3 = preuve directe … 0 = peu fiable).
fn quay_of(quality: &str) -> &'static str {
    match quality {
        "original" => "3",
        "copie" => "2",
        "indirect" => "1",
        _ => "0",
    }
}

fn quality_of(quay: &str) -> &'static str {
    match quay.trim() {
        "3" => "original",
        "2" => "copie",
        "1" => "indirect",
        "0" => "supposition",
        _ => "copie",
    }
}

/// Événement d'une citation ↔ balise GEDCOM.
const EVENT_TAGS: &[(&str, &str)] = &[
    ("naissance", "BIRT"),
    ("bapteme", "BAPM"),
    ("mariage", "MARR"),
    ("deces", "DEAT"),
    ("inhumation", "BURI"),
    ("recensement", "CENS"),
];

fn event_tag(event: &str) -> Option<&'static str> {
    EVENT_TAGS.iter().find(|(e, _)| *e == event).map(|(_, t)| *t)
}

fn event_of_tag(tag: &str) -> &'static str {
    match tag {
        "CHR" => "bapteme",
        t => EVENT_TAGS.iter().find(|(_, x)| *x == t).map(|(e, _)| *e).unwrap_or("general"),
    }
}

/// Citation sous un individu (niveau 1) ou sous un événement (niveau 2).
fn push_citation(out: &mut Vec<String>, level: usize, c: &Citation, sref: &str, with_event: bool, doc_path: Option<&str>) {
    out.push(format!("{level} SOUR {sref}"));
    let l = level + 1;
    if !c.page.trim().is_empty() {
        out.push(format!("{l} PAGE {}", clean(&c.page)));
    }
    if with_event {
        if let Some(t) = event_tag(&c.event) {
            out.push(format!("{l} EVEN {t}"));
        }
    }
    if !c.extract.trim().is_empty() {
        out.push(format!("{l} DATA"));
        push_text(out, l + 1, "TEXT", c.extract.trim());
    }
    out.push(format!("{l} QUAY {}", quay_of(&c.quality)));
    if let Some(path) = doc_path {
        out.push(format!("{l} OBJE"));
        out.push(format!("{} FILE documents/{path}", l + 1));
    }
}

pub fn export(data: &TreeData, sources: &Sources, with_files: bool) -> String {
    let mut out: Vec<String> = vec![
        "0 HEAD".into(),
        "1 SOUR ARBRE_DE_FAMILLE".into(),
        "2 NAME Arbre de famille".into(),
        "1 GEDC".into(),
        "2 VERS 5.5.1".into(),
        "2 FORM LINEAGE-LINKED".into(),
        "1 CHAR UTF-8".into(),
        "1 LANG French".into(),
    ];

    let xref: HashMap<&str, String> = data
        .persons
        .iter()
        .enumerate()
        .map(|(i, p)| (p.id.as_str(), format!("@I{}@", i + 1)))
        .collect();

    // Familles : clé = conjoints triés. Une union crée une famille ; les parents d'un enfant aussi.
    let mut fams: BTreeMap<Vec<String>, Fam> = BTreeMap::new();
    let mut remarried: Vec<Fam> = Vec::new();
    for u in &data.unions {
        let mut key = vec![u.person1_id.clone(), u.person2_id.clone()];
        key.sort();
        let f = fams.entry(key.clone()).or_default();
        f.spouses = key.clone();
        if f.union.is_none() {
            f.union = Some(u.clone());
        } else {
            // le même couple une deuxième fois (divorce puis remariage) : une famille de plus, sans enfants
            remarried.push(Fam { spouses: key, union: Some(u.clone()), children: vec![] });
        }
    }
    let mut parents_of: BTreeMap<&str, Vec<String>> = BTreeMap::new();
    for l in &data.parent_links {
        parents_of.entry(l.child_id.as_str()).or_default().push(l.parent_id.clone());
    }
    for (child, mut parents) in parents_of {
        parents.sort();
        for couple in parent_families(parents, &fams) {
            let f = fams.entry(couple.clone()).or_default();
            f.spouses = couple;
            f.children.push(child.to_string());
        }
    }
    let fam_list: Vec<(String, Fam)> = fams.into_values().chain(remarried).enumerate().map(|(i, f)| (format!("@F{}@", i + 1), f)).collect();

    let by_id: HashMap<&str, &Person> = data.persons.iter().map(|p| (p.id.as_str(), p)).collect();
    let sref: HashMap<&str, String> = sources.sources.iter().enumerate().map(|(i, s)| (s.id.as_str(), format!("@S{}@", i + 1))).collect();
    let mut cites_of: HashMap<&str, Vec<&Citation>> = HashMap::new();
    for c in &sources.citations {
        if sref.contains_key(c.source_id.as_str()) {
            cites_of.entry(c.person_id.as_str()).or_default().push(c);
        }
    }
    let doc_path: HashMap<&str, &str> = data.documents.iter().map(|d| (d.id.as_str(), d.storage_path.as_str())).collect();
    let cite_doc = |c: &Citation| if with_files { c.document_id.as_deref().and_then(|d| doc_path.get(d).copied()) } else { None };
    let docs_of: HashMap<&str, Vec<&Document>> = {
        let docs: HashMap<&str, &Document> = data.documents.iter().map(|d| (d.id.as_str(), d)).collect();
        let mut m: HashMap<&str, Vec<&Document>> = HashMap::new();
        for dp in &data.document_persons {
            if let Some(d) = docs.get(dp.document_id.as_str()) {
                m.entry(dp.person_id.as_str()).or_default().push(d);
            }
        }
        m
    };

    for p in &data.persons {
        out.push(format!("0 {} INDI", xref[p.id.as_str()]));
        let (given, surname) = (
            clean(&p.first_names),
            clean(if p.birth_name.trim().is_empty() {
                &p.last_name
            } else {
                &p.birth_name
            }),
        );
        out.push(format!("1 NAME {given} /{surname}/").replace("  ", " ").trim().to_string());
        if !given.is_empty() {
            out.push(format!("2 GIVN {given}"));
        }
        if !surname.is_empty() {
            out.push(format!("2 SURN {surname}"));
        }
        if !p.birth_name.trim().is_empty() && !p.last_name.trim().is_empty() && p.birth_name.trim() != p.last_name.trim() {
            out.push(format!("1 NAME {given} /{}/", clean(&p.last_name)));
            out.push("2 TYPE married".into());
        }
        out.push(format!("1 SEX {}", if p.sex == "M" || p.sex == "F" { &p.sex } else { "U" }));
        let cites = cites_of.get(p.id.as_str()).cloned().unwrap_or_default();
        let mut placed: Vec<&str> = Vec::new();
        for (tag, event, date, place, force) in [
            ("BIRT", "naissance", &p.birth_date, &p.birth_place, false),
            ("DEAT", "deces", &p.death_date, &p.death_place, p.is_deceased),
        ] {
            let before = out.len();
            let has_cites = cites.iter().any(|c| c.event == event);
            push_event(&mut out, tag, date, place, force || has_cites);
            if out.len() > before {
                // « 1 BIRT Y » n'accepte pas de sous-niveaux : on l'écrit sans valeur
                if out[before] == format!("1 {tag} Y") && has_cites && !force {
                    out[before] = format!("1 {tag}");
                }
                for c in cites.iter().filter(|c| c.event == event) {
                    push_citation(&mut out, 2, c, &sref[c.source_id.as_str()], false, cite_doc(c));
                    placed.push(c.id.as_str());
                }
            }
        }
        if !p.occupation.trim().is_empty() {
            out.push(format!("1 OCCU {}", clean(&p.occupation)));
        }
        if !p.notes.trim().is_empty() {
            push_text(&mut out, 1, "NOTE", p.notes.trim());
        }
        for r in data.residences.iter().filter(|r| r.person_id == p.id) {
            out.push("1 RESI".into());
            let date = dates::to_gedcom(&r.date);
            if !date.is_empty() {
                out.push(format!("2 DATE {date}"));
            }
            if !r.place.trim().is_empty() {
                out.push(format!("2 PLAC {}", clean(&r.place)));
            }
            if !r.address.trim().is_empty() {
                out.push(format!("2 ADDR {}", clean(&r.address)));
            }
            if let Some(c) = cites.iter().find(|c| Some(&c.id) == r.citation_id.as_ref()) {
                push_citation(&mut out, 2, c, &sref[c.source_id.as_str()], true, cite_doc(c));
                placed.push(c.id.as_str());
            }
        }
        // sources citées pour toute la fiche ou un autre événement
        for c in cites.iter().filter(|c| !placed.contains(&c.id.as_str())) {
            push_citation(&mut out, 1, c, &sref[c.source_id.as_str()], true, cite_doc(c));
        }
        // page Wikipédia d'une personne connue (balise WWW, comme GEDCOM 5.5.1/7 pour les adresses web)
        if !p.wikipedia_url.trim().is_empty() {
            out.push(format!("1 WWW {}", clean(&p.wikipedia_url)));
        }
        for h in data.highlights.iter().filter(|h| h.person_id == p.id && !h.hidden) {
            push_text(&mut out, 1, "FACT", h.text.trim());
            out.push(format!("2 TYPE {REMARKABLE}{}", clean(&h.reason)));
        }
        for (x, f) in &fam_list {
            if f.spouses.iter().any(|s| s == &p.id) && (f.spouses.len() == 2 || !f.children.is_empty()) {
                out.push(format!("1 FAMS {x}"));
            }
            if f.children.iter().any(|c| c == &p.id) {
                out.push(format!("1 FAMC {x}"));
            }
        }
        if with_files {
            let mut docs = docs_of.get(p.id.as_str()).cloned().unwrap_or_default();
            // la photo de profil en premier
            docs.sort_by_key(|d| Some(&d.id) != p.photo_document_id.as_ref());
            for d in docs {
                out.push("1 OBJE".into());
                out.push(format!("2 FILE documents/{}", d.storage_path));
                let ext = d.storage_path.rsplit('.').next().unwrap_or("").to_lowercase();
                out.push(format!("3 FORM {}", if ext == "jpg" { "jpeg".into() } else { ext }));
                if !d.title.trim().is_empty() {
                    out.push(format!("3 TITL {}", clean(&d.title)));
                }
            }
        }
    }

    for (x, f) in &fam_list {
        out.push(format!("0 {x} FAM"));
        // HUSB/WIFE selon le sexe connu, sinon dans l'ordre
        let mut spouses: Vec<&str> = f.spouses.iter().map(String::as_str).collect();
        spouses.sort_by_key(|id| match by_id.get(id).map(|p| p.sex.as_str()) {
            Some("M") => 0,
            Some("F") => 2,
            _ => 1,
        });
        let tags: &[&str] = if spouses.len() == 1 {
            if by_id.get(spouses[0]).map(|p| p.sex.as_str()) == Some("F") {
                &["WIFE"]
            } else {
                &["HUSB"]
            }
        } else {
            &["HUSB", "WIFE"]
        };
        for (id, tag) in spouses.iter().zip(tags) {
            if let Some(r) = xref.get(id) {
                out.push(format!("1 {tag} {r}"));
            }
        }
        for c in &f.children {
            if let Some(r) = xref.get(c.as_str()) {
                out.push(format!("1 CHIL {r}"));
            }
        }
        if let Some(u) = &f.union {
            match u.kind.as_str() {
                "mariage" => push_event(&mut out, "MARR", &u.date, &u.place, true),
                other => {
                    out.push("1 EVEN".into());
                    out.push(format!("2 TYPE {}", if other == "pacs" { "PACS" } else { "Union" }));
                    let d = dates::to_gedcom(&u.date);
                    if !d.is_empty() {
                        out.push(format!("2 DATE {d}"));
                    }
                    if !u.place.trim().is_empty() {
                        out.push(format!("2 PLAC {}", clean(&u.place)));
                    }
                }
            }
            if u.ended {
                out.push("1 DIV Y".into());
            }
        }
    }
    // dépôts (lieux de conservation) puis sources
    let mut repos: Vec<&str> = Vec::new();
    for src in &sources.sources {
        let r = src.repository.trim();
        if !r.is_empty() && !repos.contains(&r) {
            repos.push(r);
        }
    }
    for src in &sources.sources {
        out.push(format!("0 {} SOUR", sref[src.id.as_str()]));
        out.push(format!("1 TITL {}", clean(&src.title)));
        if let Some(i) = repos.iter().position(|r| *r == src.repository.trim()) {
            out.push(format!("1 REPO @R{}@", i + 1));
            if !src.cote.trim().is_empty() {
                out.push(format!("2 CALN {}", clean(&src.cote)));
            }
        } else if !src.cote.trim().is_empty() {
            out.push("1 REPO".into());
            out.push(format!("2 CALN {}", clean(&src.cote)));
        }
        if !src.url.trim().is_empty() {
            out.push(format!("1 WWW {}", clean(&src.url)));
        }
        out.push(format!("1 _TYPE {}", src.kind));
        if !src.notes.trim().is_empty() {
            push_text(&mut out, 1, "NOTE", src.notes.trim());
        }
    }
    for (i, r) in repos.iter().enumerate() {
        out.push(format!("0 @R{}@ REPO", i + 1));
        out.push(format!("1 NAME {}", clean(r)));
    }
    out.push("0 TRLR".into());
    let mut s = out.join("\r\n");
    s.push_str("\r\n");
    s
}

// ---------------------------------------------------------------------
// Import
// ---------------------------------------------------------------------

#[derive(Debug, Default, Clone)]
struct Node {
    tag: String,
    xref: Option<String>,
    value: String,
    children: Vec<Node>,
}

impl Node {
    fn child(&self, tag: &str) -> Option<&Node> {
        self.children.iter().find(|c| c.tag == tag)
    }
    fn all<'a>(&'a self, tag: &'a str) -> impl Iterator<Item = &'a Node> {
        self.children.iter().filter(move |c| c.tag == tag)
    }
    fn val(&self, tag: &str) -> String {
        self.child(tag).map(|c| c.value.trim().to_string()).unwrap_or_default()
    }
    /// Valeur avec ses lignes de continuation (CONT = saut de ligne, CONC = suite).
    fn text(&self) -> String {
        let mut s = self.value.clone();
        for c in &self.children {
            match c.tag.as_str() {
                "CONT" => {
                    s.push('\n');
                    s.push_str(&c.value);
                }
                "CONC" => s.push_str(&c.value),
                _ => {}
            }
        }
        s
    }
}

fn parse(text: &str) -> Vec<Node> {
    let mut roots: Vec<Node> = Vec::new();
    let mut stack: Vec<(usize, Node)> = Vec::new();
    fn attach(stack: &mut [(usize, Node)], roots: &mut Vec<Node>, (_, node): (usize, Node)) {
        match stack.last_mut() {
            Some((_, parent)) => parent.children.push(node),
            None => roots.push(node),
        }
    }
    for raw in text.trim_start_matches('\u{feff}').lines() {
        let line = raw.trim_start();
        if line.is_empty() {
            continue;
        }
        let (lvl, rest) = line.split_once(' ').unwrap_or((line, ""));
        let Ok(level) = lvl.parse::<usize>() else { continue };
        let mut node = Node::default();
        let rest = rest.trim_start();
        let rest = if rest.starts_with('@') {
            let (x, r) = rest.split_once(' ').unwrap_or((rest, ""));
            node.xref = Some(x.to_string());
            r
        } else {
            rest
        };
        let (tag, value) = rest.split_once(' ').unwrap_or((rest, ""));
        node.tag = tag.trim().to_ascii_uppercase();
        node.value = value.trim_end_matches('\r').to_string();
        while stack.last().is_some_and(|(l, _)| *l >= level) {
            let n = stack.pop().unwrap();
            attach(&mut stack, &mut roots, n);
        }
        stack.push((level, node));
    }
    while let Some(n) = stack.pop() {
        attach(&mut stack, &mut roots, n);
    }
    roots
}

/// Premier lien Wikipédia d'un individu : balises WWW, _WWW ou _URL, ou objet multimédia
/// dont le fichier est une page de wikipedia.org (selon les logiciels).
fn wikipedia_of(n: &Node) -> String {
    let direct = n
        .children
        .iter()
        .filter(|c| matches!(c.tag.as_str(), "WWW" | "_WWW" | "_URL" | "URL"))
        .map(|c| c.value.trim().to_string());
    let media = n.all("OBJE").filter_map(|o| o.child("FILE")).map(|f| f.value.trim().to_string());
    direct
        .chain(media)
        .filter(|v| v.to_ascii_lowercase().contains("wikipedia.org"))
        .find_map(|v| crate::db::normalize_wikipedia_url(&v).ok())
        .unwrap_or_default()
}

/// Contenu lu dans un fichier GEDCOM ; les identifiants sont les références GEDCOM (@I1@…).
pub struct Imported {
    pub persons: Vec<Person>,
    pub parent_links: Vec<ParentLink>,
    pub unions: Vec<Union>,
    /// sources (id = référence GEDCOM, ou référence inventée pour une source sans fiche)
    pub sources: Vec<Source>,
    /// citations (source_id et person_id = références GEDCOM)
    pub citations: Vec<Citation>,
    /// personnes remarquables (person_id = référence GEDCOM)
    pub highlights: Vec<Highlight>,
    /// lieux de vie (person_id = référence GEDCOM, citation_id = id d'une des citations)
    pub residences: Vec<Residence>,
}

/// `2 TYPE` d'un `FACT` qui dit pourquoi une personne est remarquable, suivi de la raison.
const REMARKABLE: &str = "Remarquable: ";

const SOURCE_KINDS: &[&str] = &["etat-civil", "paroisse", "recensement", "militaire", "notaire", "base", "livre", "temoignage", "autre"];

/// Lieu de vie d'un événement `RESI` : la commune dans `PLAC` (ou `CITY`), la rue dans `ADDR`.
fn residence_of(ev: &Node) -> Option<Residence> {
    let addr = ev.child("ADDR");
    let part = |t: &str| addr.map(|a| a.val(t)).unwrap_or_default();
    let mut place = ev.val("PLAC");
    let mut lines: Vec<String> = addr.map(|a| a.text()).unwrap_or_default().lines().map(|l| l.trim().to_string()).filter(|l| !l.is_empty()).collect();
    if lines.is_empty() {
        lines = ["ADR1", "ADR2", "ADR3"].iter().map(|t| part(t)).filter(|l| !l.is_empty()).collect();
    }
    if place.is_empty() {
        place = [part("CITY"), part("CTRY")].into_iter().filter(|x| !x.is_empty()).collect::<Vec<_>>().join(", ");
    }
    let mut address = lines.join(", ");
    // certains logiciels écrivent tout sur la ligne RESI
    if place.is_empty() && address.is_empty() && !ev.value.trim().eq_ignore_ascii_case("Y") {
        address = ev.text().split_whitespace().collect::<Vec<_>>().join(" ");
    }
    (!place.is_empty() || !address.is_empty()).then(|| Residence { place, address, date: dates::from_gedcom(&ev.val("DATE")), ..Default::default() })
}

/// Citations d'un individu ou d'une famille : `SOUR` directs et sous les événements.
fn citations_in(node: &Node, people: &[String], inline: &mut Vec<Source>, out: &mut Vec<Citation>) {
    let mut cite = |s: &Node, event: &'static str| {
        let value = s.value.trim();
        let source_id = if value.starts_with('@') {
            value.to_string()
        } else {
            // source écrite directement dans la citation : on en fait une source
            let title = s.text().trim().to_string();
            if title.is_empty() {
                return;
            }
            match inline.iter().find(|x| x.title == title) {
                Some(x) => x.id.clone(),
                None => {
                    let id = format!("@_S{}@", inline.len() + 1);
                    inline.push(Source { id: id.clone(), title, kind: "autre".into(), ..Default::default() });
                    id
                }
            }
        };
        let event = match s.val("EVEN").to_ascii_uppercase().as_str() {
            "" => event,
            t => event_of_tag(t),
        };
        let extract = s.child("DATA").and_then(|d| d.child("TEXT")).map(|t| t.text()).unwrap_or_default();
        for p in people {
            out.push(Citation {
                source_id: source_id.clone(),
                person_id: p.clone(),
                event: event.into(),
                page: s.val("PAGE"),
                quality: quality_of(&s.val("QUAY")).into(),
                extract: extract.trim().to_string(),
                ..Default::default()
            });
        }
    };
    for s in node.all("SOUR") {
        cite(s, "general");
    }
    for ev in &node.children {
        if matches!(ev.tag.as_str(), "BIRT" | "CHR" | "BAPM" | "DEAT" | "BURI" | "MARR" | "CENS") {
            for s in ev.all("SOUR") {
                cite(s, event_of_tag(&ev.tag));
            }
        }
    }
}

pub fn import(text: &str) -> Result<Imported, String> {
    let roots = parse(text);
    if !roots.iter().any(|n| n.tag == "HEAD") {
        return Err("Ce fichier ne semble pas être un fichier GEDCOM.".into());
    }
    let notes: HashMap<&str, String> = roots
        .iter()
        .filter(|n| n.tag == "NOTE")
        .filter_map(|n| n.xref.as_deref().map(|x| (x, n.text())))
        .collect();

    let mut persons = Vec::new();
    let mut highlights = Vec::new();
    for n in roots.iter().filter(|n| n.tag == "INDI") {
        let Some(id) = n.xref.clone() else { continue };
        for f in n.all("FACT") {
            if let Some(reason) = f.val("TYPE").strip_prefix(REMARKABLE) {
                highlights.push(Highlight { person_id: id.clone(), reason: reason.trim().into(), text: f.text(), ..Default::default() });
            }
        }
        let mut p = Person {
            id,
            sex: "U".into(),
            ..Default::default()
        };
        // Nom de naissance : premier NAME ; nom d'usage : NAME de TYPE married
        for (i, name) in n.all("NAME").enumerate() {
            let raw = name.value.trim();
            let (given, surname) = match raw.split_once('/') {
                Some((g, rest)) => (g.trim().to_string(), rest.split('/').next().unwrap_or("").trim().to_string()),
                None => (raw.to_string(), String::new()),
            };
            let given = if name.val("GIVN").is_empty() { given } else { name.val("GIVN") };
            let surname = if name.val("SURN").is_empty() { surname } else { name.val("SURN") };
            if i == 0 {
                p.first_names = given;
                p.last_name = surname;
            } else if name.val("TYPE").eq_ignore_ascii_case("married") && !surname.is_empty() {
                p.birth_name = std::mem::replace(&mut p.last_name, surname);
            }
        }
        p.sex = match n.val("SEX").to_ascii_uppercase().as_str() {
            "M" => "M".into(),
            "F" => "F".into(),
            _ => "U".into(),
        };
        if let Some(b) = n.child("BIRT").or_else(|| n.child("BAPM")).or_else(|| n.child("CHR")) {
            p.birth_date = dates::from_gedcom(&b.val("DATE"));
            p.birth_place = b.val("PLAC");
        }
        if let Some(d) = n.child("DEAT").or_else(|| n.child("BURI")) {
            p.is_deceased = true;
            p.death_date = dates::from_gedcom(&d.val("DATE"));
            p.death_place = d.val("PLAC");
        }
        p.occupation = n
            .all("OCCU")
            .map(|o| o.value.trim().to_string())
            .filter(|s| !s.is_empty())
            .collect::<Vec<_>>()
            .join(", ");
        let note_texts: Vec<String> = n
            .all("NOTE")
            .map(|nt| match notes.get(nt.value.trim()) {
                Some(t) => t.clone(),
                None => nt.text(),
            })
            .filter(|t| !t.trim().is_empty())
            .collect();
        p.notes = note_texts.join("\n\n");
        p.wikipedia_url = wikipedia_of(n);
        persons.push(p);
    }

    let known: std::collections::HashSet<&str> = persons.iter().map(|p| p.id.as_str()).collect();

    // sources et dépôts
    let repos: HashMap<&str, String> = roots
        .iter()
        .filter(|n| n.tag == "REPO")
        .filter_map(|n| n.xref.as_deref().map(|x| (x, n.val("NAME"))))
        .collect();
    let mut sources: Vec<Source> = Vec::new();
    for n in roots.iter().filter(|n| n.tag == "SOUR") {
        let Some(id) = n.xref.clone() else { continue };
        let title = [n.child("TITL").map(|t| t.text()), n.child("ABBR").map(|t| t.text()), Some(n.text())]
            .into_iter()
            .flatten()
            .map(|t| t.trim().to_string())
            .find(|t| !t.is_empty())
            .unwrap_or_else(|| "Source sans titre".into());
        let repo = n.child("REPO");
        let repository = repo
            .map(|r| repos.get(r.value.trim()).cloned().unwrap_or_else(|| if r.value.trim().starts_with('@') { String::new() } else { r.value.trim().to_string() }))
            .unwrap_or_default();
        let kind = n.val("_TYPE");
        sources.push(Source {
            id,
            title,
            kind: if SOURCE_KINDS.contains(&kind.as_str()) { kind } else { "autre".into() },
            repository,
            cote: repo.map(|r| r.val("CALN")).unwrap_or_default(),
            url: ["WWW", "_URL", "URL", "_WWW"].iter().map(|t| n.val(t)).find(|v| !v.is_empty()).unwrap_or_default(),
            notes: n.all("NOTE").map(|x| x.text()).collect::<Vec<_>>().join("\n\n"),
            ..Default::default()
        });
    }
    let mut inline: Vec<Source> = Vec::new();
    let mut citations: Vec<Citation> = Vec::new();
    let mut residences: Vec<Residence> = Vec::new();
    for n in roots.iter().filter(|n| n.tag == "INDI") {
        let Some(id) = n.xref.as_ref().filter(|id| known.contains(id.as_str())) else { continue };
        let mut mine = Vec::new();
        citations_in(n, std::slice::from_ref(id), &mut inline, &mut mine);
        for ev in n.all("RESI") {
            let mut cites = Vec::new();
            let lone = Node { tag: "INDI".into(), children: ev.children.iter().filter(|c| c.tag == "SOUR").cloned().collect(), ..Default::default() };
            citations_in(&lone, std::slice::from_ref(id), &mut inline, &mut cites);
            // la même source est peut-être déjà citée, pour la naissance ou pour un autre lieu de vie
            let mut first = None;
            for c in cites {
                let at = mine.iter().position(|m| *m == c).unwrap_or_else(|| {
                    mine.push(c);
                    mine.len() - 1
                });
                first.get_or_insert(at);
            }
            if let Some(r) = residence_of(ev) {
                residences.push(Residence { person_id: id.clone(), citation_id: first.map(|i| format!("{id}/{i}")), ..r });
            }
        }
        citations.extend(mine.into_iter().enumerate().map(|(i, c)| Citation { id: format!("{id}/{i}"), ..c }));
    }

    let mut parent_links = Vec::new();
    let mut unions = Vec::new();
    // Un lien est normalement écrit deux fois : dans la famille (HUSB, WIFE, CHIL) et sur la personne
    // (FAMS, FAMC). Certains fichiers n'ont que l'un des deux : on lit les deux.
    let mut own: HashMap<(&str, &str), Vec<String>> = HashMap::new();
    for n in roots.iter().filter(|n| n.tag == "INDI") {
        let Some(id) = &n.xref else { continue };
        for c in n.children.iter().filter(|c| c.tag == "FAMS" || c.tag == "FAMC") {
            own.entry((c.tag.as_str(), c.value.trim())).or_default().push(id.clone());
        }
    }
    let on_persons = |tag: &str, fam: &Node| fam.xref.as_deref().and_then(|x| own.get(&(tag, x))).cloned().unwrap_or_default();
    for f in roots.iter().filter(|n| n.tag == "FAM") {
        let mut spouses: Vec<String> = ["HUSB", "WIFE"]
            .iter()
            .flat_map(|t| f.all(t))
            .map(|c| c.value.trim().to_string())
            .filter(|x| known.contains(x.as_str()))
            .collect();
        for p in on_persons("FAMS", f) {
            if spouses.len() < 2 && !spouses.contains(&p) {
                spouses.push(p);
            }
        }
        let mut children: Vec<String> = f.all("CHIL").map(|c| c.value.trim().to_string()).filter(|c| known.contains(c.as_str())).collect();
        for c in on_persons("FAMC", f) {
            if !children.contains(&c) {
                children.push(c);
            }
        }
        for child in children {
            for s in &spouses {
                if *s != child {
                    parent_links.push(ParentLink {
                        tree_id: String::new(),
                        parent_id: s.clone(),
                        child_id: child.clone(),
                    });
                }
            }
        }
        // sources du mariage : citées pour les deux conjoints
        let mut fam_cites = Vec::new();
        citations_in(f, &spouses, &mut inline, &mut fam_cites);
        citations.extend(fam_cites.into_iter().map(|c| Citation { event: if c.event == "general" { "mariage".into() } else { c.event }, ..c }));
        if spouses.len() == 2 && spouses[0] != spouses[1] {
            let marr = f.child("MARR");
            let even = f.all("EVEN").next();
            let (kind, ev) = match (marr, even) {
                (Some(m), _) => ("mariage", Some(m)),
                (None, Some(e)) if e.val("TYPE").to_lowercase().contains("pacs") => ("pacs", Some(e)),
                (None, Some(e)) => ("union", Some(e)),
                _ => ("union", None),
            };
            unions.push(Union {
                id: String::new(),
                tree_id: String::new(),
                person1_id: spouses[0].clone(),
                person2_id: spouses[1].clone(),
                kind: kind.into(),
                date: ev.map(|e| dates::from_gedcom(&e.val("DATE"))).unwrap_or_default(),
                place: ev.map(|e| e.val("PLAC")).unwrap_or_default(),
                ended: f.child("DIV").is_some(),
            });
        }
    }
    sources.extend(inline);
    let known_sources: std::collections::HashSet<String> = sources.iter().map(|s| s.id.clone()).collect();
    citations.retain(|c| known_sources.contains(&c.source_id));
    Ok(Imported {
        persons,
        parent_links,
        unions,
        sources,
        citations,
        highlights,
        residences,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::Tree;

    fn sample() -> TreeData {
        let p = |id: &str, first: &str, last: &str, sex: &str| Person {
            id: id.into(),
            tree_id: "t".into(),
            first_names: first.into(),
            last_name: last.into(),
            sex: sex.into(),
            ..Default::default()
        };
        let mut jean = p("a", "Jean", "Dupont", "M");
        jean.birth_date = "vers 1850".into();
        jean.birth_place = "Lyon".into();
        jean.is_deceased = true;
        jean.notes = "Première ligne\nDeuxième ligne".into();
        jean.wikipedia_url = "https://fr.wikipedia.org/wiki/Jean_Dupont".into();
        let mut marie = p("b", "Marie", "Dupont", "F");
        marie.birth_name = "Martin".into();
        TreeData {
            tree: Tree {
                id: "t".into(),
                name: "Test".into(),
                root_person_id: None,
                created_at: String::new(),
            },
            persons: vec![jean, marie, p("c", "Paul", "Dupont", "M"), p("d", "Lise", "Dupont", "F")],
            parent_links: vec![
                ParentLink {
                    tree_id: "t".into(),
                    parent_id: "a".into(),
                    child_id: "c".into(),
                },
                ParentLink {
                    tree_id: "t".into(),
                    parent_id: "b".into(),
                    child_id: "c".into(),
                },
                ParentLink {
                    tree_id: "t".into(),
                    parent_id: "a".into(),
                    child_id: "d".into(),
                },
            ],
            unions: vec![Union {
                id: "u".into(),
                tree_id: "t".into(),
                person1_id: "b".into(),
                person2_id: "a".into(),
                kind: "mariage".into(),
                date: "12/05/1875".into(),
                place: "Paris".into(),
                ended: false,
            }],
            documents: vec![],
            document_persons: vec![],
            highlights: vec![],
            residences: vec![],
        }
    }

    #[test]
    fn aller_retour() {
        let ged = export(&sample(), &Sources::default(), false);
        assert!(ged.contains("2 DATE ABT 1850"));
        assert!(ged.contains("1 NAME Marie /Martin/"));
        assert!(ged.contains("1 DEAT Y"));
        let back = import(&ged).unwrap();
        assert_eq!(back.persons.len(), 4);
        let jean = back.persons.iter().find(|p| p.first_names == "Jean").unwrap();
        assert_eq!(jean.birth_date, "vers 1850");
        assert_eq!(jean.birth_place, "Lyon");
        assert!(jean.is_deceased);
        assert_eq!(jean.notes, "Première ligne\nDeuxième ligne");
        assert!(ged.contains("1 WWW https://fr.wikipedia.org/wiki/Jean_Dupont"));
        assert_eq!(jean.wikipedia_url, "https://fr.wikipedia.org/wiki/Jean_Dupont");
        let marie = back.persons.iter().find(|p| p.first_names == "Marie").unwrap();
        assert_eq!((marie.last_name.as_str(), marie.birth_name.as_str()), ("Dupont", "Martin"));
        assert_eq!(back.parent_links.len(), 3);
        assert_eq!(back.unions.len(), 1);
        assert_eq!(back.unions[0].date, "12/05/1875");
        assert_eq!(back.unions[0].place, "Paris");
    }

    #[test]
    fn sources_aller_retour() {
        let data = sample();
        let src = Sources {
            sources: vec![
                Source { id: "s1".into(), title: "État civil de Lyon, naissances 1850".into(), kind: "etat-civil".into(), repository: "Archives municipales de Lyon".into(), cote: "2 E 450".into(), url: "https://archives.lyon.fr".into(), ..Default::default() },
                Source { id: "s2".into(), title: "Souvenirs de tante Lise".into(), kind: "temoignage".into(), ..Default::default() },
            ],
            citations: vec![
                Citation { id: "c1".into(), source_id: "s1".into(), person_id: "a".into(), event: "naissance".into(), page: "acte n° 12".into(), quality: "original".into(), extract: "Né le 3 mars\nfils de Pierre".into(), ..Default::default() },
                Citation { id: "c2".into(), source_id: "s2".into(), person_id: "c".into(), event: "general".into(), quality: "indirect".into(), ..Default::default() },
                Citation { id: "c3".into(), source_id: "s1".into(), person_id: "c".into(), event: "recensement".into(), quality: "copie".into(), ..Default::default() },
            ],
        };
        let ged = export(&data, &src, false);
        assert!(ged.contains("1 BIRT\r\n2 DATE ABT 1850\r\n2 PLAC Lyon\r\n2 SOUR @S1@\r\n3 PAGE acte n° 12"));
        assert!(ged.contains("0 @S1@ SOUR\r\n1 TITL État civil de Lyon, naissances 1850\r\n1 REPO @R1@\r\n2 CALN 2 E 450"));
        assert!(ged.contains("0 @R1@ REPO\r\n1 NAME Archives municipales de Lyon"));
        let back = import(&ged).unwrap();
        assert_eq!(back.sources.len(), 2);
        let s1 = back.sources.iter().find(|s| s.cote == "2 E 450").unwrap();
        assert_eq!((s1.repository.as_str(), s1.url.as_str(), s1.kind.as_str()), ("Archives municipales de Lyon", "https://archives.lyon.fr", "etat-civil"));
        assert_eq!(back.citations.len(), 3);
        let jean = back.citations.iter().find(|c| c.page == "acte n° 12").unwrap();
        assert_eq!((jean.event.as_str(), jean.quality.as_str(), jean.extract.as_str()), ("naissance", "original", "Né le 3 mars\nfils de Pierre"));
        assert!(back.citations.iter().any(|c| c.event == "recensement" && c.quality == "copie"));
        assert!(back.citations.iter().any(|c| c.event == "general" && c.quality == "indirect"));
    }

    #[test]
    fn sources_d_autres_logiciels() {
        let ged = "0 HEAD\n0 @I1@ INDI\n1 NAME Jean /Mas/\n1 SOUR Registre paroissial de Figeac\n2 PAGE f° 12\n\
                   0 @I2@ INDI\n1 NAME Marie /Roux/\n0 @F1@ FAM\n1 HUSB @I1@\n1 WIFE @I2@\n1 MARR\n2 DATE 1750\n2 SOUR @S9@\n3 QUAY 3\n\
                   0 @S9@ SOUR\n1 ABBR Mariages Figeac\n1 REPO\n2 CALN 3 E 12\n0 TRLR\n";
        let back = import(ged).unwrap();
        assert_eq!(back.sources.len(), 2);
        assert!(back.sources.iter().any(|s| s.title == "Registre paroissial de Figeac"));
        let marr: Vec<_> = back.citations.iter().filter(|c| c.event == "mariage").collect();
        assert_eq!(marr.len(), 2);
        assert_eq!(marr[0].quality, "original");
        assert_eq!(back.sources.iter().find(|s| s.id == "@S9@").unwrap().cote, "3 E 12");
    }

    #[test]
    fn wikipedia_venant_d_autres_logiciels() {
        let ged = "0 HEAD\n0 @I1@ INDI\n1 NAME Victor /Hugo/\n1 OBJE\n2 FILE https://fr.wikipedia.org/wiki/Victor_Hugo\n3 FORM URL\n\
                   0 @I2@ INDI\n1 NAME Jean /Jaurès/\n1 _URL https://exemple.com\n1 _WWW fr.wikipedia.org/wiki/Jean_Jaurès\n\
                   0 @I3@ INDI\n1 NAME Paul /Inconnu/\n1 WWW https://exemple.com\n0 TRLR\n";
        let back = import(ged).unwrap();
        let url = |i: usize| back.persons[i].wikipedia_url.as_str();
        assert_eq!(url(0), "https://fr.wikipedia.org/wiki/Victor_Hugo");
        assert_eq!(url(1), "https://fr.wikipedia.org/wiki/Jean_Jaurès");
        assert_eq!(url(2), "");
    }

    #[test]
    fn refuse_un_fichier_quelconque() {
        assert!(import("bonjour").is_err());
    }
}
