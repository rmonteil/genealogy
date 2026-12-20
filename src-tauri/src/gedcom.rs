//! Export et import GEDCOM 5.5.1 (UTF-8), le format d'échange des logiciels de généalogie.
//! On garde l'essentiel : identité, naissance, décès, métier, notes, familles et unions.

use crate::dates;
use crate::db::{Document, ParentLink, Person, TreeData, Union};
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

pub fn export(data: &TreeData, with_files: bool) -> String {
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
    for u in &data.unions {
        let mut key = vec![u.person1_id.clone(), u.person2_id.clone()];
        key.sort();
        let f = fams.entry(key.clone()).or_default();
        f.spouses = key;
        f.union = Some(u.clone());
    }
    let mut parents_of: BTreeMap<&str, Vec<String>> = BTreeMap::new();
    for l in &data.parent_links {
        parents_of.entry(l.child_id.as_str()).or_default().push(l.parent_id.clone());
    }
    for (child, mut parents) in parents_of {
        parents.sort();
        // plus de deux parents enregistrés : on ne garde que les deux premiers
        parents.truncate(2);
        let f = fams.entry(parents.clone()).or_default();
        f.spouses = parents;
        f.children.push(child.to_string());
    }
    let fam_list: Vec<(String, Fam)> = fams.into_values().enumerate().map(|(i, f)| (format!("@F{}@", i + 1), f)).collect();

    let by_id: HashMap<&str, &Person> = data.persons.iter().map(|p| (p.id.as_str(), p)).collect();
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
        push_event(&mut out, "BIRT", &p.birth_date, &p.birth_place, false);
        push_event(&mut out, "DEAT", &p.death_date, &p.death_place, p.is_deceased);
        if !p.occupation.trim().is_empty() {
            out.push(format!("1 OCCU {}", clean(&p.occupation)));
        }
        if !p.notes.trim().is_empty() {
            push_text(&mut out, 1, "NOTE", p.notes.trim());
        }
        // page Wikipédia d'une personne connue (balise WWW, comme GEDCOM 5.5.1/7 pour les adresses web)
        if !p.wikipedia_url.trim().is_empty() {
            out.push(format!("1 WWW {}", clean(&p.wikipedia_url)));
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
    out.push("0 TRLR".into());
    let mut s = out.join("\r\n");
    s.push_str("\r\n");
    s
}

// ---------------------------------------------------------------------
// Import
// ---------------------------------------------------------------------

#[derive(Debug, Default)]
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
    for n in roots.iter().filter(|n| n.tag == "INDI") {
        let Some(id) = n.xref.clone() else { continue };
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
    let mut parent_links = Vec::new();
    let mut unions = Vec::new();
    for f in roots.iter().filter(|n| n.tag == "FAM") {
        let spouses: Vec<String> = ["HUSB", "WIFE"]
            .iter()
            .flat_map(|t| f.all(t))
            .map(|c| c.value.trim().to_string())
            .filter(|x| known.contains(x.as_str()))
            .collect();
        for c in f.all("CHIL") {
            let child = c.value.trim().to_string();
            if !known.contains(child.as_str()) {
                continue;
            }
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
    Ok(Imported {
        persons,
        parent_links,
        unions,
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
        }
    }

    #[test]
    fn aller_retour() {
        let ged = export(&sample(), false);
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
