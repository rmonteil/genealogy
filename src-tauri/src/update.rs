//! « Mettre à jour depuis une sauvegarde » : fait entrer le contenu d'une sauvegarde .zip
//! (ou d'un fichier GEDCOM) dans un arbre qui existe déjà, au lieu d'en créer un nouveau.
//!
//! On reconnaît d'abord les personnes déjà venues d'une sauvegarde par les identifiants retenus
//! (identity.rs), quoi qu'on ait corrigé depuis sur leur fiche. Les autres le sont par leur nom,
//! leurs prénoms, leurs dates, puis par leurs proches déjà reconnus. La sauvegarde peut aussi dire
//! ce qui était écrit avant une correction (`former`) : il faut alors les anciens nom et prénoms
//! exacts et un proche commun, car réunir deux personnes différentes est pire qu'un doublon.
//! Ensuite :
//! - une personne inconnue est ajoutée ;
//! - une personne reconnue est complétée : un champ vide est rempli, une valeur plus complète
//!   (« 1888 » → « 12/03/1888 ») remplace l'ancienne ; une valeur différente est gardée telle
//!   quelle et signalée, sauf si l'on a demandé de prendre celle de la sauvegarde, ou si
//!   l'arbre a encore la valeur que la sauvegarde dit avoir corrigée. Les lignes de notes qui
//!   manquent sont ajoutées à la suite (rien n'est perdu) ;
//! - liens de parenté, unions, documents, sources, citations, lectures d'actes et pistes
//!   (leads.rs) manquants sont ajoutés.
//!
//! Rien n'est jamais supprimé. Pas de transaction ici : l'appelant passe par
//! `history::preview` (aperçu) puis `history::record` (entrée annulable, synchronisée).

use crate::archive::TextCorrection;
use crate::db::{self, err, new_id, now, Document, Person, Res, TreeData, Union};
use crate::doc_merge::{self, Print};
use crate::identity::{self, Former, Identity};
use crate::personal_notes::{self, PersonalNote};
use crate::reading::{self, Reading};
use crate::sources::{self, Citation, Source, Sources};
use crate::workspace::Workspace;
use crate::{archive, gedcom, storage};
use rusqlite::{params, Connection};
use serde::Serialize;
use serde_json::{Map, Value};
use std::collections::{HashMap, HashSet};
use std::fs::File;
use std::io::Read;
use std::path::{Path, PathBuf};

/// Ce que contient le fichier choisi.
struct Incoming {
    data: TreeData,
    sources: Sources,
    readings: Vec<Reading>,
    identities: Vec<Identity>,
    personal_notes: Vec<PersonalNote>,
    workspace: Workspace,
    text_corrections: Vec<TextCorrection>,
    /// archive d'où lire les fichiers des documents (None pour un GEDCOM)
    zip: Option<zip::ZipArchive<File>>,
}

/// Une information différente entre l'arbre et la sauvegarde.
#[derive(Serialize, Debug, Clone)]
pub struct Difference {
    pub person: String,
    pub field: String,
    pub here: String,
    pub backup: String,
}

/// Une personne ajoutée qui est peut-être déjà dans l'arbre sous un autre nom.
#[derive(Serialize, Debug, Clone, PartialEq)]
pub struct Lookalike {
    pub id: String,
    pub name: String,
    /// la fiche qui était déjà là
    pub other_id: String,
    pub other_name: String,
}

/// Bilan de la mise à jour, montré avant de valider.
#[derive(Serialize, Debug, Default)]
pub struct Summary {
    /// personnes de la sauvegarde
    pub persons: usize,
    /// reconnues dans l'arbre
    pub matched: usize,
    /// reconnues et complétées
    pub completed: usize,
    /// nouvelles personnes ajoutées
    pub added: usize,
    pub links: usize,
    pub unions: usize,
    pub documents: usize,
    pub sources: usize,
    pub citations: usize,
    pub readings: usize,
    /// personnes remarquables choisies à la main
    pub highlights: usize,
    /// lieux de vie ajoutés
    pub residences: usize,
    /// personnes dont les notes personnelles sont complétées
    pub personal_notes: usize,
    /// pistes à vérifier (leads.rs)
    pub leads: usize,
    /// textes dont un passage a été relu et corrigé (TextCorrection)
    pub corrected_texts: usize,
    /// informations qui diffèrent (gardées ou remplacées selon `replace`)
    pub differences: Vec<Difference>,
    /// vrai si les informations différentes ont été remplacées par celles de la sauvegarde
    pub replaced: bool,
    /// ajoutées alors qu'une fiche proche existe déjà (à comparer, puis à fusionner si c'est la même personne)
    pub uncertain: Vec<Lookalike>,
    /// documents présents plusieurs fois dans l'arbre (à réunir dans Vérifier)
    pub duplicate_documents: usize,
    /// liens de parenté laissés de côté (l'enfant a déjà deux parents, un autre parent du même sexe, ou serait son propre ancêtre)
    pub skipped_links: Vec<String>,
}

fn read_incoming(path: &Path) -> Res<Incoming> {
    let ext = path.extension().and_then(|e| e.to_str()).unwrap_or("").to_lowercase();
    let from_gedcom = |text: &str| -> Res<Incoming> {
        let g = gedcom::import(text)?;
        Ok(Incoming {
            data: TreeData {
                tree: db::Tree { id: String::new(), name: String::new(), root_person_id: None, created_at: String::new() },
                persons: g.persons,
                parent_links: g.parent_links,
                unions: g.unions,
                documents: vec![],
                document_persons: vec![],
                highlights: g.highlights,
                residences: g.residences,
            },
            sources: Sources { sources: g.sources, citations: g.citations },
            readings: vec![],
            identities: vec![],
            personal_notes: vec![],
            workspace: Workspace::default(),
            text_corrections: vec![],
            zip: None,
        })
    };
    match ext.as_str() {
        "ged" | "gedcom" => {
            let bytes = std::fs::read(path).map_err(err)?;
            from_gedcom(&String::from_utf8_lossy(&bytes))
        }
        "zip" => {
            let mut zip = zip::ZipArchive::new(File::open(path).map_err(err)?)
                .map_err(|_| "Ce fichier n’est pas une archive .zip lisible.".to_string())?;
            match archive::read_manifest(&mut zip)? {
                Some(m) => Ok(Incoming { data: m.data, sources: m.sources, readings: m.readings, identities: m.identities, personal_notes: m.personal_notes, workspace: m.workspace, text_corrections: m.text_corrections, zip: Some(zip) }),
                None => {
                    let names: Vec<String> = zip.file_names().filter_map(|n| n.ok()).map(|n| n.to_string()).collect();
                    let ged = names.iter().find(|n| n.to_lowercase().ends_with(".ged")).ok_or("Cette archive ne contient pas d’arbre.")?;
                    let mut s = Vec::new();
                    zip.by_name(ged).map_err(err)?.read_to_end(&mut s).map_err(err)?;
                    from_gedcom(&String::from_utf8_lossy(&s))
                }
            }
        }
        _ => Err("Choisissez une sauvegarde (.zip) ou un fichier GEDCOM (.ged).".into()),
    }
}

// ---------------------------------------------------------------------
// Comparaison de textes, noms et dates
// ---------------------------------------------------------------------

/// Minuscules sans accents, espaces réduits : pour comparer deux textes.
pub(crate) fn fold(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    for c in s.to_lowercase().chars() {
        let r = match c {
            'à' | 'â' | 'ä' | 'á' | 'ã' | 'å' => "a",
            'ç' => "c",
            'é' | 'è' | 'ê' | 'ë' => "e",
            'î' | 'ï' | 'í' | 'ì' => "i",
            'ô' | 'ö' | 'ó' | 'ò' | 'õ' => "o",
            'û' | 'ü' | 'ú' | 'ù' => "u",
            'ÿ' => "y",
            'œ' => "oe",
            'æ' => "ae",
            '’' | '‘' => "'",
            _ => {
                out.push(c);
                continue;
            }
        };
        out.push_str(r);
    }
    out.split_whitespace().collect::<Vec<_>>().join(" ")
}

/// Forme simplifiée d'un nom (comme `simplifyName` de src/lib/duplicates.ts, en plus court) :
/// lettres seules, lettres doublées réduites, y = i.
fn simplify(s: &str) -> String {
    let mut out = String::new();
    for c in fold(s).chars().filter(|c| c.is_ascii_lowercase()) {
        let c = if c == 'y' { 'i' } else { c };
        if !out.ends_with(c) {
            out.push(c);
        }
    }
    out
}

fn given_names(p: &Person) -> Vec<String> {
    p.first_names.split(|c: char| c.is_whitespace() || c == ',' || c == '-').map(simplify).filter(|x| x.len() > 1).collect()
}

fn surnames(p: &Person) -> HashSet<String> {
    [&p.last_name, &p.birth_name].iter().map(|s| simplify(s)).filter(|s| !s.is_empty()).collect()
}

/// Nom sans particule, simplifié : « de Sanoit » → « sanoit ».
fn bare_surname(s: &str) -> String {
    const PARTICLES: [&str; 8] = ["de", "du", "des", "d", "le", "la", "les", "l"];
    let f = fold(s);
    let words: Vec<&str> = f.split(|c: char| !c.is_alphanumeric()).filter(|w| !w.is_empty()).collect();
    let start = words.iter().position(|w| !PARTICLES.contains(w)).unwrap_or(0);
    simplify(&words[start..].concat())
}

/// Nombre de lettres à changer pour passer d'un mot à l'autre.
fn letters_apart(a: &str, b: &str) -> usize {
    let b: Vec<char> = b.chars().collect();
    let mut row: Vec<usize> = (0..=b.len()).collect();
    for (i, ca) in a.chars().enumerate() {
        let mut diag = row[0];
        row[0] = i + 1;
        for (j, cb) in b.iter().enumerate() {
            let cost = (diag + usize::from(ca != *cb)).min(row[j] + 1).min(row[j + 1] + 1);
            diag = std::mem::replace(&mut row[j + 1], cost);
        }
    }
    row[b.len()]
}

/// Un nom commun aux deux fiches, écrit pareil.
fn same_surname(a: &Person, b: &Person) -> bool {
    let (sa, sb) = (surnames(a), surnames(b));
    (sa.is_empty() && sb.is_empty()) || !sa.is_disjoint(&sb)
}

/// Deux orthographes du même nom (« de Sanoit » et « Sanois ») : une lettre sur trois peut changer,
/// ou l'un des noms contient l'autre. « Diard ou Giard » compte pour deux noms.
fn close_surname(a: &Person, b: &Person) -> bool {
    let either = |p: &Person| -> Vec<String> {
        [&p.last_name, &p.birth_name].iter().flat_map(|s| fold(s).split(" ou ").map(str::to_string).collect::<Vec<_>>()).collect()
    };
    let near = |x: &str, y: &str| letters_apart(x, y) * 3 <= x.len().min(y.len());
    // nom en plusieurs mots : un surnom ajouté au milieu ne change pas les autres (« Rossi Bella » et « Rossi Verde Bela »)
    let words = |s: &str| -> Vec<String> { s.split(|c: char| !c.is_alphanumeric()).filter(|w| w.len() > 3).map(str::to_string).collect() };
    let within = |x: &[String], y: &[String]| x.len() > 1 && x.iter().all(|w| y.iter().any(|v| near(w, v)));
    let parts = |p: &Person| -> Vec<Vec<String>> { either(p).iter().map(|s| words(s)).collect() };
    let (pa, pb) = (parts(a), parts(b));
    if pa.iter().any(|x| pb.iter().any(|y| within(x, y) || within(y, x))) {
        return true;
    }
    let names = |p: &Person| {
        let mut out: Vec<String> = either(p).iter().map(|s| bare_surname(s)).filter(|s| s.len() > 3).collect();
        // particule collée au nom : « Desanoix »
        let glued: Vec<String> = out.iter().flat_map(|s| ["des", "de"].map(|d| s.strip_prefix(d))).flatten().filter(|s| s.len() > 4).map(str::to_string).collect();
        out.extend(glued);
        out
    };
    let (na, nb) = (names(a), names(b));
    na.iter().any(|x| nb.iter().any(|y| x.contains(y.as_str()) || y.contains(x.as_str()) || near(x, y)))
}

/// Autres façons d'écrire le nom, d'après la ligne « Autres orthographes : … » des notes.
fn other_spellings(p: &Person) -> Vec<String> {
    p.notes
        .lines()
        .filter_map(|l| l.trim().strip_prefix("Autres orthographes")?.trim_start().strip_prefix(':'))
        .flat_map(|l| l.split([',', ';', '/']))
        .map(bare_surname)
        .filter(|s| s.len() > 2)
        .collect()
}

/// Le nom d'une des fiches est cité parmi les autres orthographes de l'autre.
fn listed_surname(a: &Person, b: &Person) -> bool {
    let cites = |x: &Person, y: &Person| {
        let listed = other_spellings(x);
        [&y.last_name, &y.birth_name].iter().any(|n| listed.contains(&bare_surname(n)))
    };
    cites(a, b) || cites(b, a)
}

/// Années citées dans une date libre, et tolérance (plus large pour « vers », « avant »…).
fn years(s: &str) -> (Vec<i32>, i32) {
    let digits: Vec<i32> = s
        .split(|c: char| !c.is_ascii_digit())
        .filter(|w| w.len() == 4)
        .filter_map(|w| w.parse().ok())
        .filter(|y| (1000..=2100).contains(y))
        .collect();
    let f = fold(s);
    let approx = ["vers", "avant", "apres", "entre", "env", "~", "?"].iter().any(|w| f.contains(w));
    (digits, if approx { 10 } else { 2 })
}

/// Date au jour près : « 12/03/1888 », « 1er mars 1888 ».
fn full_date(s: &str) -> bool {
    let (y, approx) = years(s);
    let day = |w: &str| w.trim_end_matches("er").parse::<u32>().is_ok_and(|d| (1..=31).contains(&d));
    y.len() == 1 && approx < 10 && s.split(|c: char| c.is_whitespace() || c == '/').next().is_some_and(day)
}

/// Some(true) si les deux dates s'accordent, Some(false) si elles se contredisent, None si l'une manque.
fn dates_agree(a: &str, b: &str) -> Option<bool> {
    let (ya, ta) = years(a);
    let (yb, tb) = years(b);
    if ya.is_empty() || yb.is_empty() {
        return None;
    }
    // deux dates au jour près : au plus un an d'écart (année mal lue ou nouvel an), sinon c'est un frère du même nom
    let tol = if full_date(a) && full_date(b) { 1 } else { ta.max(tb) };
    Some(ya.iter().any(|x| yb.iter().any(|y| (x - y).abs() <= tol)))
}

fn first_place(s: &str) -> String {
    simplify(s.split([',', '(']).next().unwrap_or(""))
}

/// Ressemblance entre deux fiches : None si elles ne peuvent pas être la même personne,
/// sinon un score et l'indication qu'une date ou un lieu le confirme.
fn likeness(a: &Person, b: &Person) -> Option<(i32, bool)> {
    let (ga, gb) = (given_names(a), given_names(b));
    // prénom inconnu des deux côtés : seuls les dates, les notes ou les proches diront si c'est la même personne
    let name_score = if ga.is_empty() && gb.is_empty() {
        0
    } else if ga.is_empty() || gb.is_empty() {
        return None;
    } else if ga == gb {
        3
    } else if ga[0] == gb[0] && (ga.iter().all(|x| gb.contains(x)) || gb.iter().all(|x| ga.contains(x))) {
        2
    } else {
        return None;
    };
    // un nom écrit autrement passe après un nom écrit pareil, et demande une date commune ou des proches reconnus
    let respelled = !same_surname(a, b);
    if respelled && (ga.is_empty() || !(close_surname(a, b) || listed_surname(a, b))) {
        return None;
    }
    if ["F", "M"].contains(&a.sex.as_str()) && ["F", "M"].contains(&b.sex.as_str()) && a.sex != b.sex {
        return None;
    }
    let birth = dates_agree(&a.birth_date, &b.birth_date);
    let death = dates_agree(&a.death_date, &b.death_date);
    if birth == Some(false) || death == Some(false) {
        return None;
    }
    let mut score = name_score;
    let mut evidence = false;
    if birth == Some(true) {
        score += 3;
        evidence = true;
        if fold(&a.birth_date) == fold(&b.birth_date) {
            score += 2;
        }
    }
    if death == Some(true) {
        score += 2;
        evidence = true;
    }
    if !a.notes.trim().is_empty() && fold(&a.notes) == fold(&b.notes) {
        score += 3;
        evidence = true;
    }
    let pa = first_place(&a.birth_place);
    if pa.len() > 2 && pa == first_place(&b.birth_place) {
        score += 1;
        evidence |= !respelled;
    }
    if respelled {
        score -= 4;
    }
    Some((score, evidence))
}

/// Nombre d'informations écrites à l'identique : départage deux fiches que le nom, les dates et les
/// proches ne suffisent pas à distinguer (deux frères sans prénom, par exemple).
fn same_fields(a: &Person, b: &Person) -> usize {
    PERSON_TEXT.iter().filter(|(f, _)| !field(a, f).trim().is_empty() && fold(field(a, f)) == fold(field(b, f))).count()
}

/// Deux fiches dont rien de ce qui est écrit ne diffère.
fn same_record(a: &Person, b: &Person) -> bool {
    a.sex == b.sex && fold(&a.notes) == fold(&b.notes) && PERSON_TEXT.iter().all(|(f, _)| fold(field(a, f)) == fold(field(b, f)))
}

/// Proches de chaque personne : (lien, identifiant), le lien étant 'p' (son parent),
/// 'e' (son enfant) ou 'c' (son conjoint).
fn relatives(d: &TreeData) -> HashMap<String, HashSet<(char, String)>> {
    let mut m: HashMap<String, HashSet<(char, String)>> = HashMap::new();
    for l in &d.parent_links {
        m.entry(l.child_id.clone()).or_default().insert(('p', l.parent_id.clone()));
        m.entry(l.parent_id.clone()).or_default().insert(('e', l.child_id.clone()));
    }
    for u in &d.unions {
        m.entry(u.person1_id.clone()).or_default().insert(('c', u.person2_id.clone()));
        m.entry(u.person2_id.clone()).or_default().insert(('c', u.person1_id.clone()));
    }
    m
}

/// Couples (sauvegarde, arbre) où chacun est, sans ex aequo, le meilleur choix de l'autre.
fn mutual_best<S: Ord + Copy>(pairs: &[(&String, &String, S)]) -> Vec<(String, String)> {
    // meilleur score de chacun, et nombre de fois où il est atteint
    let mut left: HashMap<&String, (S, usize)> = HashMap::new();
    let mut right: HashMap<&String, (S, usize)> = HashMap::new();
    for (p, q, s) in pairs {
        for (best, id) in [(&mut left, p), (&mut right, q)] {
            let e = best.entry(id).or_insert((*s, 0));
            match s.cmp(&e.0) {
                std::cmp::Ordering::Greater => *e = (*s, 1),
                std::cmp::Ordering::Equal => e.1 += 1,
                std::cmp::Ordering::Less => {}
            }
        }
    }
    let only = |e: (S, usize), s: S| e == (s, 1);
    pairs.iter().filter(|(p, q, s)| only(left[p], *s) && only(right[q], *s)).map(|(p, q, _)| ((*p).clone(), (*q).clone())).collect()
}

/// Une fiche de l'arbre qui pourrait être la personne cherchée.
struct Candidate {
    id: String,
    score: i32,
    /// une date, un lieu ou une note en commun
    confirmed: bool,
    /// reconnue par ce que la fiche disait avant une correction : il faudra un proche commun
    former: bool,
}

#[derive(Default)]
struct Matching {
    /// identifiant dans la sauvegarde → identifiant dans l'arbre
    matched: HashMap<String, String>,
    /// personnes de la sauvegarde que l'arbre a déjà réunies avec une autre : leur fiche a été
    /// fusionnée à la main, on n'y touche plus
    absorbed: HashSet<String>,
    /// sans correspondance, alors qu'une fiche proche existe : personne → fiche de l'arbre
    uncertain: HashMap<String, String>,
}

/// La fiche telle qu'elle était avant une correction.
fn as_before(p: &Person, f: &Former) -> Person {
    Person {
        first_names: f.first_names.clone(),
        last_name: f.last_name.clone(),
        birth_name: f.birth_name.clone(),
        birth_date: f.birth_date.clone(),
        birth_place: f.birth_place.clone(),
        death_date: f.death_date.clone(),
        death_place: f.death_place.clone(),
        ..p.clone()
    }
}

/// Prénoms et nom écrits à l'identique (« Aldo [?] » n’est pas « Aldo »).
fn exact_name(p: &Person) -> String {
    format!("{}|{}", fold(&p.first_names), fold(&p.last_name))
}

/// Reconnaît les personnes par leurs identifiants (identity.rs).
fn match_identities(local: &TreeData, inc: &TreeData, local_ids: &[Identity], inc_ids: &[Identity], out: &mut Matching) {
    let mut owner: HashMap<&str, &str> = HashMap::new();
    for (person, uids) in identity::by_person(local.persons.iter().map(|p| p.id.as_str()), local_ids) {
        owner.extend(uids.into_iter().map(|u| (u, person)));
    }
    let persons: HashMap<&str, &Person> = local.persons.iter().map(|p| (p.id.as_str(), p)).collect();
    let inc_uids = identity::by_person(inc.persons.iter().map(|p| p.id.as_str()), inc_ids);
    // fiche de l'arbre → personnes de la sauvegarde qui la désignent
    let mut claims: HashMap<&str, Vec<&Person>> = HashMap::new();
    for p in &inc.persons {
        let mut found: Vec<&str> = inc_uids[p.id.as_str()].iter().filter_map(|u| owner.get(u).copied()).collect();
        // réunies dans la sauvegarde, encore séparées ici : la fiche qui porte l'identifiant même, sinon la plus ressemblante
        found.sort_by_key(|q| (owner.get(p.id.as_str()) != Some(q), std::cmp::Reverse(same_fields(p, persons[q])), *q));
        if let Some(q) = found.first() {
            claims.entry(q).or_default().push(p);
        }
    }
    for (q, mut list) in claims {
        list.sort_by_key(|p| (std::cmp::Reverse(same_fields(p, persons[q])), p.id.as_str()));
        for (i, p) in list.into_iter().enumerate() {
            out.matched.insert(p.id.clone(), q.to_string());
            if i > 0 {
                out.absorbed.insert(p.id.clone());
            }
        }
    }
}

/// Associe chaque personne de la sauvegarde à une fiche de l'arbre (ou à rien).
fn match_persons(local: &TreeData, inc: &TreeData, local_ids: &[Identity], inc_ids: &[Identity]) -> Matching {
    let mut out = Matching::default();
    match_identities(local, inc, local_ids, inc_ids, &mut out);
    let mut matched = std::mem::take(&mut out.matched);
    let mut taken: HashSet<String> = matched.values().cloned().collect();
    let former: HashMap<&str, &[Former]> = inc_ids.iter().map(|i| (i.person_id.as_str(), i.former.as_slice())).collect();

    let (lrel, irel) = (relatives(local), relatives(inc));
    let inc_persons: HashMap<&str, &Person> = inc.persons.iter().map(|p| (p.id.as_str(), p)).collect();
    let empty = HashSet::new();

    // fiches de l'arbre classées par nom, pour ne pas tout comparer à tout
    let mut by_surname: HashMap<String, Vec<&Person>> = HashMap::new();
    let mut no_surname: Vec<&Person> = vec![];
    // et par premier prénom : le nom a pu être corrigé d'après un acte
    let mut by_given: HashMap<String, Vec<&Person>> = HashMap::new();
    // et par nom exact, pour les anciennes fiches
    let mut by_exact: HashMap<String, Vec<&Person>> = HashMap::new();
    for p in local.persons.iter().filter(|p| !taken.contains(&p.id)) {
        by_exact.entry(exact_name(p)).or_default().push(p);
        if let Some(g) = given_names(p).into_iter().next() {
            by_given.entry(g).or_default().push(p);
        }
        let s = surnames(p);
        if s.is_empty() {
            no_surname.push(p);
        }
        for n in s {
            by_surname.entry(n).or_default().push(p);
        }
    }
    let mut cands: HashMap<String, Vec<Candidate>> = HashMap::new();
    for p in inc.persons.iter().filter(|p| !matched.contains_key(&p.id)) {
        let s = surnames(p);
        let pool: Vec<&Person> = if s.is_empty() {
            no_surname.clone()
        } else {
            let mut seen = HashSet::new();
            let given = given_names(p).into_iter().next().and_then(|g| by_given.get(&g).cloned()).unwrap_or_default();
            s.iter().flat_map(|n| by_surname.get(n).cloned().unwrap_or_default()).chain(given).filter(|q| seen.insert(q.id.clone())).collect()
        };
        let mut list: Vec<Candidate> = pool
            .iter()
            .filter_map(|q| likeness(p, q).map(|(score, confirmed)| Candidate { id: q.id.clone(), score, confirmed, former: false }))
            .collect();
        for f in former.get(p.id.as_str()).copied().unwrap_or_default() {
            let before = as_before(p, f);
            for q in by_exact.get(&exact_name(&before)).into_iter().flatten() {
                if list.iter().any(|c| c.id == q.id) {
                    continue;
                }
                if let Some((score, confirmed)) = likeness(&before, q) {
                    list.push(Candidate { id: q.id.clone(), score, confirmed, former: true });
                }
            }
        }
        if !list.is_empty() {
            cands.insert(p.id.clone(), list);
        }
    }

    // 1. correspondances évidentes : chacun est, sans ex aequo, le meilleur candidat de l'autre, avec une
    // date ou un lieu en commun. Un frère mort jeune et son cadet du même nom ont souvent deux ans
    // d'écart : la date exacte l'emporte sur la date voisine.
    // Une ancienne fiche ne suffit pas ici, mais elle empêche de conclure trop vite pour une autre.
    let mut confirmed: Vec<(&String, &String, i32)> =
        cands.iter().flat_map(|(p, list)| list.iter().filter(|c| c.confirmed || c.former).map(move |c| (p, &c.id, c.score))).collect();
    confirmed.sort();
    for (p, q) in mutual_best(&confirmed) {
        if cands[&p].iter().any(|c| c.id == q && c.former) {
            continue;
        }
        taken.insert(q.clone());
        matched.insert(p, q);
    }

    // 2. par les proches déjà reconnus, tant que ça avance : le plus de proches en commun, puis la
    // meilleure ressemblance. Quand plus rien n'avance, le reste de la fiche départage les ex aequo.
    let local_persons: HashMap<&str, &Person> = local.persons.iter().map(|p| (p.id.as_str(), p)).collect();
    let by_former: HashSet<&String> = cands.values().flatten().filter(|c| c.former).map(|c| &c.id).collect();
    loop {
        let mut tie_break = false;
        loop {
            let mut pairs: Vec<(&String, &String, (usize, i32, usize))> = vec![];
            for (pid, list) in cands.iter().filter(|(p, _)| !matched.contains_key(*p)) {
                let mine: HashSet<(char, String)> =
                    irel.get(pid).unwrap_or(&empty).iter().filter_map(|(k, r)| matched.get(r).map(|q| (*k, q.clone()))).collect();
                if mine.is_empty() {
                    continue;
                }
                for Candidate { id: q, score: sc, .. } in list.iter().filter(|c| !taken.contains(&c.id)) {
                    let n = lrel.get(q).unwrap_or(&empty).iter().filter(|r| mine.contains(r)).count();
                    // une ancienne fiche en jeu : on ne tranche pas sur des détails, un doublon vaut mieux
                    if n > 0 && !(tie_break && by_former.contains(q)) {
                        let same = if tie_break { same_fields(inc_persons[pid.as_str()], local_persons[q.as_str()]) } else { 0 };
                        pairs.push((pid, q, (n, *sc, same)));
                    }
                }
            }
            pairs.sort();
            let mut found = mutual_best(&pairs);
            if found.is_empty() && tie_break {
                // des fiches de l'arbre en tout point semblables, avec les mêmes proches (deux enfants sans
                // prénom) : prendre l'une ou l'autre revient au même
                found = pairs
                    .iter()
                    .find(|(p, q, best)| {
                        let rivals = pairs.iter().filter(|x| x.0 == *p && x.1 != *q);
                        let better = pairs.iter().any(|x| x.1 == *q && x.2 > *best);
                        !better
                            && rivals.into_iter().all(|x| {
                                x.2 < *best
                                    || (x.2 == *best && same_record(local_persons[q.as_str()], local_persons[x.1.as_str()]) && lrel.get(*q) == lrel.get(x.1))
                            })
                    })
                    .map(|(p, q, _)| vec![((*p).clone(), (*q).clone())])
                    .unwrap_or_default();
            }
            if found.is_empty() && tie_break {
                break;
            }
            tie_break = found.is_empty();
            for (p, q) in found {
                taken.insert(q.clone());
                matched.insert(p, q);
            }
        }

        // 3. plus aucun proche en commun : la meilleure ressemblance restante, si elle est seule en tête et
        // qu'aucun proche ne la contredit. Une à la fois : ses proches se reconnaissent ensuite par elle.
        let mut left: Vec<(i32, &String, &String)> = cands
            .iter()
            .filter(|(p, _)| !matched.contains_key(*p))
            // des proches reconnus mais aucun en commun avec le candidat : ce n'est sans doute pas lui
            .filter(|(p, _)| !irel.get(*p).unwrap_or(&empty).iter().any(|(_, r)| matched.contains_key(r)))
            .filter_map(|(p, list)| {
                let mut free: Vec<&Candidate> = list.iter().filter(|c| !taken.contains(&c.id) && !c.former).collect();
                free.sort_by_key(|c| std::cmp::Reverse(c.score));
                let best = *free.first()?;
                let alone = free.get(1).map_or(true, |c| c.score < best.score);
                // sans prénom, ou avec un nom écrit autrement, il faut au moins une date, un lieu ou une note en commun
                let person = inc_persons[p.as_str()];
                let enough = best.confirmed || (!given_names(person).is_empty() && same_surname(person, local_persons[best.id.as_str()]));
                (alone && enough).then_some((best.score, p, &best.id))
            })
            .collect();
        left.sort_by_key(|(score, p, _)| (std::cmp::Reverse(*score), *p));
        let Some((_, p, q)) = left.first() else { break };
        taken.insert((*q).clone());
        matched.insert((*p).clone(), (*q).clone());
    }
    // reste-t-il une fiche ressemblante que personne d'autre ne réclame ?
    for p in inc.persons.iter().filter(|p| !matched.contains_key(&p.id)) {
        let mut free: Vec<&Candidate> = cands.get(&p.id).into_iter().flatten().filter(|c| !taken.contains(&c.id)).collect();
        free.sort_by_key(|c| (std::cmp::Reverse(c.score), &c.id));
        let found = free.first().map(|c| c.id.clone()).or_else(|| {
            // mêmes nom, prénom et proche, mais des dates qui se contredisent : un frère ou une sœur du
            // même nom, ou une date corrigée depuis. À comparer.
            let mine: HashSet<(char, String)> =
                irel.get(&p.id).unwrap_or(&empty).iter().filter_map(|(k, r)| matched.get(r).map(|q| (*k, q.clone()))).collect();
            let given = given_names(p);
            let same = by_given.get(given.first()?)?.iter().filter(|q| {
                !taken.contains(&q.id)
                    && given_names(q).first() == given.first()
                    && same_surname(p, q)
                    && (p.sex == q.sex || p.sex == "U" || q.sex == "U")
                    && !lrel.get(&q.id).unwrap_or(&empty).is_disjoint(&mine)
            });
            same.map(|q| q.id.clone()).min()
        });
        if let Some(q) = found {
            out.uncertain.insert(p.id.clone(), q);
        }
    }
    out.matched = matched;
    out
}

// ---------------------------------------------------------------------
// Fusion des valeurs
// ---------------------------------------------------------------------

pub(crate) enum Merge {
    Same,
    Take(String),
    Differ,
}

/// Que faire d'un champ texte : rien, prendre la valeur de la sauvegarde, ou signaler une différence.
pub(crate) fn merge_text(here: &str, backup: &str) -> Merge {
    let (h, b) = (here.trim(), backup.trim());
    if b.is_empty() {
        return Merge::Same;
    }
    if h.is_empty() {
        return Merge::Take(b.to_string());
    }
    let (fh, fb) = (fold(h), fold(b));
    if fh == fb || fh.contains(&fb) {
        Merge::Same
    } else if fb.contains(&fh) {
        Merge::Take(b.to_string()) // plus complet : « 1888 » → « 12 mars 1888 »
    } else {
        Merge::Differ
    }
}

const PERSON_TEXT: &[(&str, &str)] = &[
    ("first_names", "Prénoms"),
    ("last_name", "Nom"),
    ("birth_name", "Nom de naissance"),
    ("birth_date", "Date de naissance"),
    ("birth_place", "Lieu de naissance"),
    ("death_date", "Date de décès"),
    ("death_place", "Lieu de décès"),
    ("occupation", "Profession"),
    ("wikipedia_url", "Page Wikipédia"),
];

fn field<'a>(p: &'a Person, name: &str) -> &'a str {
    match name {
        "first_names" => &p.first_names,
        "last_name" => &p.last_name,
        "birth_name" => &p.birth_name,
        "birth_date" => &p.birth_date,
        "birth_place" => &p.birth_place,
        "death_date" => &p.death_date,
        "death_place" => &p.death_place,
        "occupation" => &p.occupation,
        "wikipedia_url" => &p.wikipedia_url,
        _ => "",
    }
}

/// Ce que disait une ancienne fiche ; None pour une information qu'elle ne garde pas.
fn was<'a>(f: &'a Former, name: &str) -> Option<&'a str> {
    match name {
        "first_names" => Some(&f.first_names),
        "last_name" => Some(&f.last_name),
        "birth_name" => Some(&f.birth_name),
        "birth_date" => Some(&f.birth_date),
        "birth_place" => Some(&f.birth_place),
        "death_date" => Some(&f.death_date),
        "death_place" => Some(&f.death_place),
        "occupation" => Some(&f.occupation),
        _ => None,
    }
}

fn display_name(p: &Person) -> String {
    let n = format!("{} {}", p.first_names.trim(), p.family_name()).trim().to_string();
    if n.is_empty() {
        "(sans nom)".into()
    } else {
        n
    }
}

/// Valeurs à changer sur une fiche reconnue.
fn person_changes(here: &Person, b: &Person, former: &[Former], replace: bool, did: &HashMap<String, String>, diffs: &mut Vec<Difference>) -> Map<String, Value> {
    let mut v = Map::new();
    for (f, label) in PERSON_TEXT {
        match merge_text(field(here, f), field(b, f)) {
            Merge::Same => {}
            Merge::Take(x) => {
                v.insert((*f).into(), x.into());
            }
            // la sauvegarde corrige justement ce qui est écrit ici
            Merge::Differ if former.iter().any(|x| was(x, f).is_some_and(|x| !x.trim().is_empty() && fold(x) == fold(field(here, f)))) => {
                v.insert((*f).into(), field(b, f).trim().into());
            }
            Merge::Differ => {
                diffs.push(Difference {
                    person: display_name(here),
                    field: (*label).into(),
                    here: field(here, f).trim().into(),
                    backup: field(b, f).trim().into(),
                });
                if replace {
                    v.insert((*f).into(), field(b, f).trim().into());
                }
            }
        }
    }
    // notes : rien ne se perd, les lignes qui manquent sont ajoutées à la suite
    match merge_text(&here.notes, &b.notes) {
        Merge::Same => {}
        Merge::Take(x) => {
            v.insert("notes".into(), x.into());
        }
        Merge::Differ if replace => {
            v.insert("notes".into(), b.notes.trim().into());
        }
        Merge::Differ => {
            if let Some(x) = doc_merge::join_texts(&here.notes, &b.notes) {
                v.insert("notes".into(), x.into());
            }
        }
    }
    let known = |s: &str| s == "F" || s == "M";
    if known(&b.sex) && b.sex != here.sex {
        if !known(&here.sex) || replace {
            v.insert("sex".into(), b.sex.clone().into());
        }
        if known(&here.sex) {
            let label = |s: &str| if s == "F" { "femme" } else { "homme" };
            diffs.push(Difference { person: display_name(here), field: "Sexe".into(), here: label(&here.sex).into(), backup: label(&b.sex).into() });
        }
    }
    if b.is_deceased && !here.is_deceased {
        v.insert("is_deceased".into(), true.into());
    }
    if here.photo_document_id.is_none() {
        if let Some(d) = b.photo_document_id.as_ref().and_then(|d| did.get(d)) {
            v.insert("photo_document_id".into(), d.clone().into());
        }
    }
    v
}

fn changed(map: &mut Map<String, Value>, f: &str, here: &str, backup: &str) {
    if let Merge::Take(x) = merge_text(here, backup) {
        map.insert(f.into(), x.into());
    }
}

// ---------------------------------------------------------------------
// Mise à jour
// ---------------------------------------------------------------------

/// Fait entrer le fichier `path` dans l'arbre `tree_id`. Avec `write_files` faux (aperçu),
/// les fichiers des nouveaux documents ne sont pas copiés ; les lignes le sont quand même,
/// et l'aperçu les annule.
pub fn update_tree(conn: &Connection, docs_dir: &Path, tree_id: &str, path: &Path, replace: bool, write_files: bool) -> Res<Summary> {
    let mut inc = read_incoming(path)?;
    let corrected_texts = correct_texts(conn, tree_id, &inc.text_corrections)?;
    let local = db::load_tree(conn, tree_id)?;
    let local_src = sources::load(conn, tree_id)?;
    let local_ids = identity::load(conn, tree_id)?;
    let mut s = Summary { persons: inc.data.persons.len(), replaced: replace, corrected_texts, ..Default::default() };
    let mut written: Vec<PathBuf> = vec![];
    let result = apply(conn, docs_dir, tree_id, &mut inc, &local, &local_src, &local_ids, replace, write_files, &mut s, &mut written);
    if result.is_err() {
        for f in written {
            let _ = std::fs::remove_file(f);
        }
    }
    result.map(|_| s)
}

/// Le texte avec les passages corrigés, ou `None` s'il n'y avait rien à corriger. Ce que la personne a
/// écrit autour reste. Un passage déjà corrigé ne l'est pas deux fois, même si le nouveau contient l'ancien.
fn corrected(text: &str, corrections: &[TextCorrection]) -> Option<String> {
    let mut t = text.to_string();
    for c in corrections.iter().filter(|c| !c.before.trim().is_empty() && c.before != c.after) {
        if !t.contains(&c.before) {
            continue;
        }
        t = if c.after.is_empty() {
            t.replace(&c.before, "")
        } else {
            t.split(&c.after).map(|part| part.replace(&c.before, &c.after)).collect::<Vec<_>>().join(&c.after)
        };
    }
    (t != text).then_some(t)
}

/// Corrige dans l'arbre les textes que la sauvegarde dit avoir réécrits, avant de comparer le reste.
/// Renvoie le nombre de textes changés.
fn correct_texts(conn: &Connection, tree_id: &str, corrections: &[TextCorrection]) -> Res<usize> {
    if corrections.is_empty() {
        return Ok(0);
    }
    let mut changed = 0;
    let mut fix = |fields: &[(&str, &str)]| -> Map<String, Value> {
        let v: Map<String, Value> = fields.iter().filter_map(|(f, text)| Some((f.to_string(), corrected(text, corrections)?.into()))).collect();
        changed += v.len();
        v
    };
    let data = db::load_tree(conn, tree_id)?;
    for p in &data.persons {
        let v = fix(&[("notes", &p.notes)]);
        if !v.is_empty() {
            db::update_person(conn, &p.id, &v)?;
        }
    }
    for d in &data.documents {
        let v = fix(&[("title", &d.title), ("description", &d.description)]);
        if !v.is_empty() {
            db::update_document(conn, &d.id, &v)?;
        }
    }
    let src = sources::load(conn, tree_id)?;
    for x in &src.sources {
        let v = fix(&[("title", &x.title), ("notes", &x.notes)]);
        if !v.is_empty() {
            sources::update_source(conn, &x.id, &v)?;
        }
    }
    for c in &src.citations {
        let v = fix(&[("extract", &c.extract)]);
        if !v.is_empty() {
            sources::update_citation(conn, &c.id, &v)?;
        }
    }
    Ok(changed)
}

fn read_document(zip: &mut zip::ZipArchive<File>, d: &Document) -> Res<Option<Vec<u8>>> {
    let Ok(mut entry) = zip.by_name(&format!("documents/{}", d.storage_path)) else { return Ok(None) };
    let mut bytes = Vec::new();
    entry.read_to_end(&mut bytes).map_err(err)?;
    Ok(Some(bytes))
}

/// Documents de la sauvegarde déjà dans l'arbre, reconnus à leur contenu (document → document de
/// l'arbre). Une même page porte parfois deux actes, rangés sous deux titres : le titre départage.
fn match_documents(docs_dir: &Path, local: &[Document], inc: &[Document], zip: &mut zip::ZipArchive<File>) -> Res<HashMap<String, String>> {
    let mut by_print: HashMap<Print, Vec<&Document>> = HashMap::new();
    for l in local.iter().rev() {
        if let Some(p) = doc_merge::print_of_document(docs_dir, l) {
            by_print.entry(p).or_default().push(l);
        }
    }
    let mut out: HashMap<String, String> = HashMap::new();
    if by_print.is_empty() {
        return Ok(out);
    }
    let mut left: Vec<(&Document, &Vec<&Document>)> = vec![];
    for d in inc {
        let Some(list) = read_document(zip, d)?.and_then(|b| by_print.get(&doc_merge::print_of(&b))) else { continue };
        match list.iter().find(|l| fold(&l.title) == fold(&d.title)) {
            Some(l) => {
                out.insert(d.id.clone(), l.id.clone());
            }
            None => left.push((d, list)),
        }
    }
    // titre changé : de préférence une copie que rien d'autre ne réclame
    for (d, list) in left {
        let l = list.iter().find(|l| !out.values().any(|id| *id == l.id)).unwrap_or(&list[0]);
        out.insert(d.id.clone(), l.id.clone());
    }
    Ok(out)
}

#[allow(clippy::too_many_arguments)]
fn apply(
    conn: &Connection,
    docs_dir: &Path,
    tree_id: &str,
    inc: &mut Incoming,
    local: &TreeData,
    local_src: &Sources,
    local_ids: &[Identity],
    replace: bool,
    write_files: bool,
    s: &mut Summary,
    written: &mut Vec<PathBuf>,
) -> Res<()> {
    // 1. documents (avant les personnes : photo de profil)
    let mut did: HashMap<String, String> = HashMap::new();
    let same_docs = match inc.zip.as_mut() {
        Some(zip) => match_documents(docs_dir, &local.documents, &inc.data.documents, zip)?,
        None => HashMap::new(),
    };
    let local_docs: HashMap<&str, &Document> = local.documents.iter().map(|d| (d.id.as_str(), d)).collect();
    for d in &inc.data.documents {
        let Some(zip) = inc.zip.as_mut() else { break };
        if let Some(l) = same_docs.get(&d.id).map(|id| local_docs[id.as_str()]) {
            did.insert(d.id.clone(), l.id.clone());
            let mut v = Map::new();
            changed(&mut v, "description", &l.description, &d.description);
            changed(&mut v, "doc_date", &l.doc_date, &d.doc_date);
            if !v.is_empty() {
                db::update_document(conn, &l.id, &v)?;
            }
            continue;
        }
        let Some(bytes) = read_document(zip, d)? else { continue };
        let id = new_id();
        let ext = d.storage_path.rsplit_once('.').map(|(_, e)| e).unwrap_or("bin");
        let new_path = format!("{}/{}.{}", tree_id, id, storage::clean_ext(ext));
        if write_files {
            let target = storage::resolve(docs_dir, &new_path).ok_or("chemin invalide")?;
            std::fs::create_dir_all(target.parent().ok_or("chemin invalide")?).map_err(err)?;
            std::fs::write(&target, &bytes).map_err(err)?;
            written.push(target);
        }
        db::insert_document(
            conn,
            &Document { id: id.clone(), tree_id: tree_id.into(), storage_path: new_path, size_bytes: bytes.len() as i64, ..d.clone() },
        )?;
        did.insert(d.id.clone(), id);
        s.documents += 1;
    }

    // 2. personnes
    let Matching { matched, absorbed, uncertain } = match_persons(local, &inc.data, local_ids, &inc.identities);
    let former: HashMap<&str, &[Former]> = inc.identities.iter().map(|i| (i.person_id.as_str(), i.former.as_slice())).collect();
    let locals: HashMap<&str, &Person> = local.persons.iter().map(|p| (p.id.as_str(), p)).collect();
    let mut pid: HashMap<String, String> = HashMap::new();
    for p in &inc.data.persons {
        if let Some(q) = matched.get(&p.id) {
            pid.insert(p.id.clone(), q.clone());
            s.matched += 1;
            if absorbed.contains(&p.id) {
                continue;
            }
            let v = person_changes(locals[q.as_str()], p, former.get(p.id.as_str()).copied().unwrap_or_default(), replace, &did, &mut s.differences);
            if !v.is_empty() {
                db::update_person(conn, q, &v)?;
                s.completed += 1;
            }
        } else {
            let id = new_id();
            db::insert_person(
                conn,
                &Person {
                    id: id.clone(),
                    tree_id: tree_id.into(),
                    photo_document_id: p.photo_document_id.as_ref().and_then(|d| did.get(d).cloned()),
                    ..p.clone()
                },
            )?;
            if let Some(other) = uncertain.get(&p.id) {
                s.uncertain.push(Lookalike { id: id.clone(), name: display_name(p), other_id: other.clone(), other_name: display_name(locals[other.as_str()]) });
            }
            pid.insert(p.id.clone(), id);
            s.added += 1;
        }
    }
    identity::import_into(conn, tree_id, &inc.identities, &pid)?;
    // fiches de l'arbre que la sauvegarde ne connaît pas
    let known: HashSet<&String> = matched.values().collect();
    let name_of = |id: &str| -> String {
        conn.query_row("select trim(first_names || ' ' || coalesce(nullif(trim(birth_name), ''), last_name)) from persons where id = ?1", [id], |r| r.get::<_, String>(0))
            .unwrap_or_default()
    };
    let sex_of = |id: &str| -> String { conn.query_row("select sex from persons where id = ?1", [id], |r| r.get(0)).unwrap_or_default() };

    // 3. liens de parenté
    for l in &inc.data.parent_links {
        let (Some(par), Some(child)) = (pid.get(&l.parent_id), pid.get(&l.child_id)) else { continue };
        if par == child {
            continue;
        }
        let mut st = conn.prepare_cached("select parent_id from parent_links where child_id = ?1").map_err(err)?;
        let parents: Vec<String> = st.query_map([child], |r| r.get(0)).map_err(err)?.collect::<Result<_, _>>().map_err(err)?;
        if parents.contains(par) {
            continue;
        }
        let sex = sex_of(par);
        let clash = parents.len() >= 2
            || (sex != "U" && parents.iter().any(|q| sex_of(q) == sex))
            || crate::workspace::is_descendant(conn, child, par)?;
        if clash {
            // l'enfant est le même, mais il a déjà un père (ou une mère) sous un autre nom, que la
            // sauvegarde ne connaît pas : sans doute la même personne, corrigée d'après un acte
            let rival = parents.iter().find(|q| sex != "U" && sex_of(q) == sex && locals.contains_key(q.as_str()) && !known.contains(q));
            if let Some(q) = rival {
                if !locals.contains_key(par.as_str()) && !s.uncertain.iter().any(|u| u.id == *par) {
                    s.uncertain.push(Lookalike { id: par.clone(), name: name_of(par), other_id: q.clone(), other_name: name_of(q) });
                }
            }
            s.skipped_links.push(format!("{} comme parent de {}", name_of(par), name_of(child)));
            continue;
        }
        db::add_parent_link(conn, tree_id, par, child)?;
        s.links += 1;
    }

    // 4. unions
    for u in &inc.data.unions {
        let (Some(a), Some(b)) = (pid.get(&u.person1_id), pid.get(&u.person2_id)) else { continue };
        if a == b {
            continue;
        }
        let existing = conn
            .query_row(
                "select id, date, place, ended from unions where (person1_id = ?1 and person2_id = ?2) or (person1_id = ?2 and person2_id = ?1)",
                params![a, b],
                |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?, r.get::<_, String>(2)?, r.get::<_, bool>(3)?)),
            )
            .ok();
        match existing {
            Some((id, date, place, ended)) => {
                let mut v = Map::new();
                changed(&mut v, "date", &date, &u.date);
                changed(&mut v, "place", &place, &u.place);
                if u.ended && !ended {
                    v.insert("ended".into(), true.into());
                }
                if !v.is_empty() {
                    db::update_union(conn, &id, &v)?;
                }
            }
            None => {
                db::insert_union(conn, &Union { id: new_id(), tree_id: tree_id.into(), person1_id: a.clone(), person2_id: b.clone(), ..u.clone() })?;
                s.unions += 1;
            }
        }
    }

    // 5. documents rattachés aux personnes
    for dp in &inc.data.document_persons {
        let (Some(d), Some(p)) = (did.get(&dp.document_id), pid.get(&dp.person_id)) else { continue };
        db::link_document(conn, tree_id, d, p)?;
    }

    // choix faits à la main parmi les personnes remarquables (ceux de l'arbre l'emportent)
    s.highlights = crate::highlights::import_into(conn, tree_id, &inc.data.highlights, &pid)?;

    // notes personnelles : complétées, jamais remplacées, même avec `replace`
    s.personal_notes = personal_notes::import_into(conn, tree_id, &inc.personal_notes, &pid)?;

    // hypothèses et pistes : en dernier parmi les personnes, elles les désignent
    s.leads = crate::leads::update_into(conn, tree_id, &inc.workspace, &pid, replace, &mut s.differences)?;

    // 6. sources : même titre, même cote et même adresse (une adresse vide dans l'arbre est complétée)
    let skey = |x: &Source| format!("{}|{}", fold(&x.title), fold(&x.cote));
    let mut by_key: HashMap<String, Vec<&Source>> = HashMap::new();
    for x in &local_src.sources {
        by_key.entry(skey(x)).or_default().push(x);
    }
    let mut sid: HashMap<String, String> = HashMap::new();
    for x in &inc.sources.sources {
        if x.title.trim().is_empty() {
            continue;
        }
        let same = by_key.get(&skey(x)).and_then(|list| {
            list.iter().find(|l| fold(&l.url) == fold(&x.url)).or_else(|| match list.as_slice() {
                [only] if only.url.trim().is_empty() => Some(only),
                _ => None,
            })
        });
        if let Some(l) = same {
            sid.insert(x.id.clone(), l.id.clone());
            let mut v = Map::new();
            changed(&mut v, "repository", &l.repository, &x.repository);
            changed(&mut v, "url", &l.url, &x.url);
            changed(&mut v, "notes", &l.notes, &x.notes);
            if !v.is_empty() {
                sources::update_source(conn, &l.id, &v)?;
            }
            continue;
        }
        let id = new_id();
        let ts = now();
        let kind = if sources::KINDS.contains(&x.kind.as_str()) { x.kind.clone() } else { "autre".into() };
        sources::insert_source(conn, &Source { id: id.clone(), tree_id: tree_id.into(), kind, created_at: ts.clone(), updated_at: ts, ..x.clone() })?;
        sid.insert(x.id.clone(), id);
        s.sources += 1;
    }

    // 7. citations : même source, même personne, même événement, même page
    let ckey = |src: &str, per: &str, ev: &str, page: &str| format!("{src}|{per}|{ev}|{}", fold(page));
    // une source écrite deux fois à l'identique dans l'arbre compte pour une seule (la première, comme ci-dessus)
    let first_of: HashMap<&str, &str> = local_src
        .sources
        .iter()
        .filter_map(|x| by_key[&skey(x)].iter().find(|l| fold(&l.url) == fold(&x.url)).map(|l| (x.id.as_str(), l.id.as_str())))
        .collect();
    let local_cits: HashMap<String, &Citation> = local_src
        .citations
        .iter()
        .map(|c| (ckey(first_of.get(c.source_id.as_str()).copied().unwrap_or(&c.source_id), &c.person_id, &c.event, &c.page), c))
        .collect();
    // citations de la sauvegarde → celles de l'arbre, pour les lieux de vie
    let mut cid: HashMap<String, String> = HashMap::new();
    let mut seen: HashMap<String, String> = HashMap::new();
    for c in &inc.sources.citations {
        let (Some(src), Some(per)) = (sid.get(&c.source_id), pid.get(&c.person_id)) else { continue };
        let event = if sources::EVENTS.contains(&c.event.as_str()) { c.event.clone() } else { "general".into() };
        let k = ckey(src, per, &event, &c.page);
        let doc = c.document_id.as_ref().and_then(|d| did.get(d)).cloned();
        if let Some(l) = local_cits.get(&k) {
            cid.insert(c.id.clone(), l.id.clone());
            let mut v = Map::new();
            changed(&mut v, "extract", &l.extract, &c.extract);
            if l.document_id.is_none() {
                if let Some(d) = &doc {
                    v.insert("document_id".into(), d.clone().into());
                }
            }
            if !v.is_empty() {
                sources::update_citation(conn, &l.id, &v)?;
            }
            continue;
        }
        if let Some(id) = seen.get(&k) {
            cid.insert(c.id.clone(), id.clone());
            continue;
        }
        let id = new_id();
        seen.insert(k, id.clone());
        cid.insert(c.id.clone(), id.clone());
        let quality = if sources::QUALITIES.contains(&c.quality.as_str()) { c.quality.clone() } else { "copie".into() };
        let ai_reading = if sources::AI_READINGS.contains(&c.ai_reading.as_str()) { c.ai_reading.clone() } else { "a-verifier".into() };
        sources::insert_citation(
            conn,
            &Citation {
                id,
                tree_id: tree_id.into(),
                source_id: src.clone(),
                person_id: per.clone(),
                document_id: doc,
                event,
                quality,
                ai_reading,
                created_at: if c.created_at.is_empty() { now() } else { c.created_at.clone() },
                ..c.clone()
            },
        )?;
        s.citations += 1;
    }

    // lieux de vie : après les citations, qu'ils désignent
    s.residences = crate::residences::import_into(conn, tree_id, &inc.data.residences, &pid, &cid, replace, &mut s.differences)?;

    // 8. lectures d'actes
    for r in &inc.readings {
        let Some(doc) = did.get(&r.document_id) else { continue };
        if r.text.trim().is_empty() {
            continue;
        }
        let here = reading::list(conn, doc)?;
        if let Some(l) = here.iter().find(|l| fold(&l.text) == fold(&r.text) || reading::same(l, r)) {
            reading::take_layout(conn, l, r)?;
            continue;
        }
        reading::insert(
            conn,
            &Reading {
                id: new_id(),
                tree_id: tree_id.into(),
                document_id: doc.clone(),
                created_at: if r.created_at.is_empty() { now() } else { r.created_at.clone() },
                ..r.clone()
            },
        )?;
        s.readings += 1;
    }
    s.duplicate_documents = doc_merge::find(conn, docs_dir, tree_id)?.iter().map(|g| g.extra.len()).sum();
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::{create_person, create_tree, init};

    fn person(first: &str, last: &str, birth: &str) -> Person {
        Person { first_names: first.into(), last_name: last.into(), birth_date: birth.into(), sex: "U".into(), ..Default::default() }
    }

    #[test]
    fn comparaisons() {
        assert!(matches!(merge_text("1888", "12 mars 1888"), Merge::Take(_)));
        assert!(matches!(merge_text("Cardaillac (Lot)", "Cardaillac"), Merge::Same));
        assert!(matches!(merge_text("Cardaillac", "Figeac"), Merge::Differ));
        assert!(matches!(merge_text("", "Figeac"), Merge::Take(_)));
        assert_eq!(dates_agree("1888", "vers 1890"), Some(true));
        assert_eq!(dates_agree("1888", "1920"), Some(false));
        assert_eq!(dates_agree("", "1920"), None);
        assert!(likeness(&person("Jean David", "MONTEIL", "1888"), &person("Jean", "Monteil", "12/03/1888")).is_some());
        assert!(likeness(&person("Jean", "Monteil", "1888"), &person("Pierre", "Monteil", "1888")).is_none());
        assert!(likeness(&person("Élise", "Périé", ""), &person("Elise", "Perie", "1902")).is_some());
    }

    /// Arbre local : Jean (1888) et son père Pierre, sans dates. Sauvegarde : les mêmes,
    /// plus précis, avec une mère, un document, une source citée et une lecture.
    #[test]
    fn mise_a_jour_puis_annulation() {
        let dir = tempfile::tempdir().unwrap();
        let docs = dir.path().join("documents");
        let mut c = Connection::open_in_memory().unwrap();
        init(&c).unwrap();
        let t = create_tree(&c, "Ici").unwrap().id;
        let jean = create_person(&c, &t, Person { notes: "Mon grand-père.".into(), occupation: "Cultivateur".into(), ..person("Jean", "Monteil", "1888") }).unwrap();
        let pierre = create_person(&c, &t, Person { sex: "M".into(), ..person("Pierre", "Monteil", "") }).unwrap();
        db::add_parent_link(&c, &t, &pierre.id, &jean.id).unwrap();
        let before = db::load_tree(&c, &t).unwrap();

        // la sauvegarde, faite dans un autre arbre
        let o = create_tree(&c, "Ailleurs").unwrap().id;
        let j2 = create_person(
            &c,
            &o,
            Person { birth_place: "Cardaillac".into(), notes: "Né au Mas.".into(), occupation: "Forgeron".into(), ..person("Jean David", "MONTEIL", "12/03/1888") },
        )
        .unwrap();
        let p2 = create_person(&c, &o, Person { sex: "M".into(), ..person("Pierre", "Monteil", "vers 1850") }).unwrap();
        let m2 = create_person(&c, &o, Person { sex: "F".into(), ..person("Marie", "Lapergue", "") }).unwrap();
        db::add_parent_link(&c, &o, &p2.id, &j2.id).unwrap();
        db::add_parent_link(&c, &o, &m2.id, &j2.id).unwrap();
        let d = storage::add_document(
            &c,
            &docs,
            storage::NewDocument {
                tree_id: o.clone(),
                file_name: "acte.jpg".into(),
                mime_type: "image/jpeg".into(),
                title: "Naissance de Jean".into(),
                kind: "acte".into(),
                description: "".into(),
                doc_date: "1888".into(),
                person_ids: vec![j2.id.clone()],
            },
            b"image de l'acte",
        )
        .unwrap();
        let src = sources::create_source(&c, &o, Source { title: "État civil de Cardaillac".into(), kind: "etat-civil".into(), ..Default::default() }).unwrap();
        sources::create_citation(&c, Citation { source_id: src.id.clone(), person_id: j2.id.clone(), document_id: Some(d.id.clone()), event: "naissance".into(), page: "acte 13".into(), ai_reading: "a-verifier".into(), ..Default::default() }).unwrap();
        let layout = r#"[{"at":[0.1,0.2,0.9,0.2,0.05],"words":[null,null]}]"#;
        reading::save(&c, &o, &d.id, "Claude", &reading::ReadResult { text: "TRANSCRIPTION\nL'an mil…".into(), layout: layout.into() }).unwrap();
        let zip = dir.path().join("sauvegarde.zip");
        archive::export_zip(&c, &docs, &o, &zip).unwrap();

        // aperçu : rien ne change, aucun fichier écrit
        let (sum, rows) = crate::history::preview(&mut c, |c| update_tree(c, &docs, &t, &zip, false, false)).unwrap();
        assert!(!rows.is_empty());
        assert_eq!((sum.persons, sum.matched, sum.added), (3, 2, 1));
        assert_eq!(db::load_tree(&c, &t).unwrap().persons.len(), 2);
        assert_eq!(std::fs::read_dir(docs.join(&t)).map(|r| r.count()).unwrap_or(0), 0);

        // pour de vrai
        let (sum, change) = crate::history::record(&mut c, "Mise à jour", "sauvegarde", |c| update_tree(c, &docs, &t, &zip, false, true)).unwrap();
        assert_eq!((sum.links, sum.documents, sum.sources, sum.citations, sum.readings), (1, 1, 1, 1, 1));
        assert_eq!(sum.differences.len(), 1, "{:?}", sum.differences);
        assert_eq!(sum.differences[0].field, "Profession");
        let data = db::load_tree(&c, &t).unwrap();
        assert_eq!(data.persons.len(), 3);
        let j = data.persons.iter().find(|p| p.id == jean.id).unwrap();
        assert_eq!(j.birth_date, "12/03/1888");
        assert_eq!(j.first_names, "Jean David");
        assert_eq!(j.birth_place, "Cardaillac");
        assert_eq!(j.occupation, "Cultivateur", "valeur différente gardée");
        assert_eq!(j.notes, "Mon grand-père.\n\nNé au Mas.");
        assert_eq!(data.parent_links.len(), 2);
        assert_eq!(data.document_persons.len(), 1);
        let file = storage::resolve(&docs, &data.documents[0].storage_path).unwrap();
        assert_eq!(std::fs::read(file).unwrap(), b"image de l'acte");
        let cit = &sources::load(&c, &t).unwrap().citations[0];
        assert_eq!(cit.person_id, jean.id);
        assert_eq!(cit.ai_reading, "a-verifier");

        // une deuxième fois : plus rien à faire
        let (again, rows) = crate::history::preview(&mut c, |c| update_tree(c, &docs, &t, &zip, false, false)).unwrap();
        assert!(rows.is_empty(), "{rows:?}");
        assert_eq!((again.matched, again.added), (3, 0));

        // un mot corrigé ici : la lecture d'origine ne revient pas par la sauvegarde
        let lu = reading::list(&c, &data.documents[0].id).unwrap().remove(0);
        assert!(!lu.layout.is_empty(), "la place du texte suit la lecture");
        crate::history::preview(&mut c, |c| {
            reading::correct(c, &lu.id, &lu.text, "TRANSCRIPTION\nL'an mille", "")?;
            let sum = update_tree(c, &docs, &t, &zip, false, false)?;
            assert_eq!((sum.readings, reading::list(c, &lu.document_id)?.len()), (0, 1));
            Ok(())
        })
        .unwrap();

        // en prenant les valeurs de la sauvegarde
        let (_, rows) = crate::history::preview(&mut c, |c| update_tree(c, &docs, &t, &zip, true, false)).unwrap();
        assert_eq!(rows.len(), 1);

        // annuler rend l'arbre d'avant
        crate::history::undo(&mut c, &t, &[change.unwrap().id], "Annuler").unwrap();
        let after = db::load_tree(&c, &t).unwrap();
        assert_eq!(after.persons.len(), before.persons.len());
        assert_eq!(after.persons.iter().find(|p| p.id == jean.id).unwrap().birth_date, "1888");
        assert!(after.documents.is_empty());
    }

    #[test]
    fn passages_corriges() {
        let fix = |b: &str, a: &str| TextCorrection { before: b.into(), after: a.into() };
        let c = [fix("le 29 juin", "le 19 juin"), fix("signé Jean", "signé Jean Petit"), fix(" (copie)", "")];
        assert_eq!(corrected("né le 29 juin, ma note", &c).as_deref(), Some("né le 19 juin, ma note"));
        assert_eq!(corrected("signé Jean Petit puis signé Jean", &c).as_deref(), Some("signé Jean Petit puis signé Jean Petit"));
        assert_eq!(corrected("signé Jean Petit", &c), None);
        assert_eq!(corrected("acte (copie)", &c).as_deref(), Some("acte"));
        assert_eq!(corrected("rien", &[fix("", "x"), fix(" ", "x")]), None);
    }

    /// Une transcription relue remplace la fausse dans la fiche du document, les notes et l'extrait de la
    /// citation, et laisse ce que la personne a écrit autour.
    #[test]
    fn transcription_corrigee() {
        let (old, new) = ("Le vingt et neuf juin est née Marie", "Le dix et neuf juin est née Marie. Signé : Curé");
        let dir = tempfile::tempdir().unwrap();
        let docs = dir.path().join("documents");
        let mut c = Connection::open_in_memory().unwrap();
        init(&c).unwrap();
        let fill = |c: &Connection, text: &str, mine: &str| {
            let t = create_tree(c, "Arbre").unwrap().id;
            let p = create_person(c, &t, Person { notes: format!("Baptême : « {text} »{mine}"), ..person("Marie", "Monteils", "1752") }).unwrap();
            let new = storage::NewDocument {
                tree_id: t.clone(),
                file_name: "acte.jpg".into(),
                mime_type: "image/jpeg".into(),
                title: "Baptême".into(),
                kind: "acte".into(),
                description: format!("Transcription : « {text} »{mine}"),
                doc_date: String::new(),
                person_ids: vec![p.id.clone()],
            };
            let d = storage::add_document(c, &docs, new, b"image").unwrap();
            let src = sources::create_source(c, &t, Source { title: "Registre".into(), kind: "etat-civil".into(), ..Default::default() }).unwrap();
            sources::create_citation(c, Citation { source_id: src.id, person_id: p.id, document_id: Some(d.id), event: "naissance".into(), extract: text.into(), ai_reading: "a-verifier".into(), ..Default::default() }).unwrap();
            t
        };
        let here = fill(&c, old, "\nVu avec ma tante.");
        let there = fill(&c, new, "");
        let plain = dir.path().join("sans.zip");
        archive::export_zip(&c, &docs, &there, &plain).unwrap();
        // la même sauvegarde, avec la correction
        let zip = dir.path().join("avec.zip");
        let mut from = zip::ZipArchive::new(File::open(&plain).unwrap()).unwrap();
        let mut to = zip::ZipWriter::new(File::create(&zip).unwrap());
        for i in 0..from.len() {
            let mut f = from.by_index(i).unwrap();
            let name = f.name().unwrap().to_string();
            let mut bytes = vec![];
            f.read_to_end(&mut bytes).unwrap();
            if name == "arbre.json" {
                let mut m: Value = serde_json::from_slice(&bytes).unwrap();
                m["version"] = 2.into();
                m["text_corrections"] = serde_json::json!([{ "before": old, "after": new }]);
                bytes = serde_json::to_vec(&m).unwrap();
            }
            to.start_file(name, zip::write::SimpleFileOptions::default()).unwrap();
            std::io::Write::write_all(&mut to, &bytes).unwrap();
        }
        to.finish().unwrap();

        let (sum, _) = crate::history::record(&mut c, "Mise à jour", "sauvegarde", |c| update_tree(c, &docs, &here, &zip, false, true)).unwrap();
        assert_eq!((sum.corrected_texts, sum.matched, sum.documents), (3, 1, 0));
        let data = db::load_tree(&c, &here).unwrap();
        assert_eq!(data.persons[0].notes, format!("Baptême : « {new} »\nVu avec ma tante."));
        assert_eq!(data.documents[0].description, format!("Transcription : « {new} »\nVu avec ma tante."));
        assert_eq!(sources::load(&c, &here).unwrap().citations[0].extract, new);
        // une deuxième fois : plus rien à faire
        let (again, rows) = crate::history::preview(&mut c, |c| update_tree(c, &docs, &here, &zip, false, false)).unwrap();
        assert!(rows.is_empty(), "{rows:?}");
        assert_eq!(again.corrected_texts, 0);
    }

    #[test]
    fn homonymes_departages_par_les_parents() {
        let c = Connection::open_in_memory().unwrap();
        init(&c).unwrap();
        let t = create_tree(&c, "Ici").unwrap().id;
        // deux Jean Monteil sans date, fils de pères différents
        let a = create_person(&c, &t, Person { sex: "M".into(), ..person("Antoine", "Monteil", "1820") }).unwrap();
        let b = create_person(&c, &t, Person { sex: "M".into(), ..person("Bernard", "Monteil", "1830") }).unwrap();
        let ja = create_person(&c, &t, person("Jean", "Monteil", "")).unwrap();
        let jb = create_person(&c, &t, person("Jean", "Monteil", "")).unwrap();
        db::add_parent_link(&c, &t, &a.id, &ja.id).unwrap();
        db::add_parent_link(&c, &t, &b.id, &jb.id).unwrap();
        let local = db::load_tree(&c, &t).unwrap();
        // la sauvegarde ne connaît que le fils de Bernard
        let o = create_tree(&c, "Ailleurs").unwrap().id;
        let b2 = create_person(&c, &o, Person { sex: "M".into(), ..person("Bernard", "Monteil", "1830") }).unwrap();
        let j2 = create_person(&c, &o, person("Jean", "Monteil", "")).unwrap();
        db::add_parent_link(&c, &o, &b2.id, &j2.id).unwrap();
        let inc = db::load_tree(&c, &o).unwrap();
        let Matching { matched: m, uncertain: unsure, .. } = match_persons(&local, &inc, &[], &[]);
        assert_eq!(m.get(&b2.id), Some(&b.id));
        assert_eq!(m.get(&j2.id), Some(&jb.id));
        assert!(unsure.is_empty());
    }

    #[test]
    fn nom_ecrit_autrement() {
        let near = |a: &str, b: &str| close_surname(&person("Jean", a, ""), &person("Jean", b, ""));
        assert!(near("de Valmoit", "Valmois"));
        assert!(near("DE VALMOIT", "Desvalmoix"));
        assert!(near("Durand ou Turand", "Durand"));
        assert!(near("Durand ou Turand", "Tuirand"));
        assert!(near("Rossi Bella", "Rossi Verde Bela"));
        assert!(!near("Rossi Bella", "Rossi Verde"));
        assert!(!near("Martin", "Bernard"));
        assert!(!near("Roy", "Ray"));

        let c = Connection::open_in_memory().unwrap();
        init(&c).unwrap();
        let t = create_tree(&c, "Ici").unwrap().id;
        let father = create_person(&c, &t, person("Jean", "de Valmoit", "1683")).unwrap();
        let son = create_person(&c, &t, person("Laurent", "de Valmoit", "")).unwrap();
        let other = create_person(&c, &t, person("Denis", "de Valmoit", "")).unwrap();
        db::add_parent_link(&c, &t, &father.id, &son.id).unwrap();
        // la sauvegarde écrit le nom comme dans les actes
        let o = create_tree(&c, "Ailleurs").unwrap().id;
        let father2 = create_person(&c, &o, person("Jean", "de Valmois", "1683")).unwrap();
        let son2 = create_person(&c, &o, person("Laurent", "Valmoix", "")).unwrap();
        let other2 = create_person(&c, &o, person("Denis", "Valmois", "")).unwrap();
        db::add_parent_link(&c, &o, &father2.id, &son2.id).unwrap();
        let Matching { matched: m, uncertain: unsure, .. } = match_persons(&db::load_tree(&c, &t).unwrap(), &db::load_tree(&c, &o).unwrap(), &[], &[]);
        assert_eq!(m.get(&father2.id), Some(&father.id), "même date de naissance");
        assert_eq!(m.get(&son2.id), Some(&son.id), "même père");
        assert_eq!(m.get(&other2.id), None, "rien d'autre que le prénom : à vérifier");
        assert!(unsure.contains_key(&other2.id));
        let _ = other;
    }

    /// Un arbre d'ici et une sauvegarde préparée par un outil, qui sait dire ce qu'il a corrigé.
    struct Bench {
        c: Connection,
        dir: tempfile::TempDir,
        here: String,
        there: String,
        identities: Vec<Identity>,
    }

    impl Bench {
        fn new() -> Bench {
            let c = Connection::open_in_memory().unwrap();
            init(&c).unwrap();
            let (here, there) = (create_tree(&c, "Ici").unwrap().id, create_tree(&c, "Ailleurs").unwrap().id);
            Bench { c, dir: tempfile::tempdir().unwrap(), here, there, identities: vec![] }
        }

        fn docs(&self) -> PathBuf {
            self.dir.path().join("documents")
        }

        fn add(&self, tree: &str, sex: &str, first: &str, last: &str, birth: &str, parents: &[&String]) -> String {
            let id = create_person(&self.c, tree, Person { sex: sex.into(), ..person(first, last, birth) }).unwrap().id;
            for p in parents {
                db::add_parent_link(&self.c, tree, p, &id).unwrap();
            }
            id
        }

        fn was(&mut self, id: &str, first: &str, last: &str, birth: &str) {
            let former = Former { first_names: first.into(), last_name: last.into(), birth_date: birth.into(), ..Default::default() };
            self.identities.push(Identity { person_id: id.into(), uids: vec![], former: vec![former] });
        }

        fn doc(&self, tree: &str, title: &str, bytes: &[u8], person: &str) -> String {
            let new = storage::NewDocument {
                tree_id: tree.into(),
                file_name: "acte.jpg".into(),
                mime_type: "image/jpeg".into(),
                title: title.into(),
                kind: "acte".into(),
                description: String::new(),
                doc_date: String::new(),
                person_ids: vec![person.into()],
            };
            storage::add_document(&self.c, &self.docs(), new, bytes).unwrap().id
        }

        fn zip(&self) -> PathBuf {
            let out = self.dir.path().join("sauvegarde.zip");
            let data = db::load_tree(&self.c, &self.there).unwrap();
            archive::write_zip(&self.docs(), data, Default::default(), Default::default(), vec![], self.identities.clone(), vec![], &out).unwrap();
            out
        }

        fn update(&mut self) -> Summary {
            let zip = self.zip();
            let (docs, here) = (self.docs(), self.here.clone());
            crate::history::record(&mut self.c, "Mise à jour", "sauvegarde", |c| update_tree(c, &docs, &here, &zip, false, true)).unwrap().0
        }

        fn names(&self) -> Vec<String> {
            let mut v: Vec<String> = db::load_tree(&self.c, &self.here).unwrap().persons.iter().map(|p| format!("{} {}", display_name(p), p.birth_date).trim().to_string()).collect();
            v.sort();
            v
        }
    }

    #[test]
    fn fiche_corrigee_reconnue_par_son_ancien_nom_et_un_proche() {
        let mut b = Bench::new();
        let (h, t) = (b.here.clone(), b.there.clone());
        // ici : le père et la mère mal lus, et une épouse mal datée
        let father = b.add(&h, "M", "Aldo [?]", "Valombre", "", &[]);
        let mother = b.add(&h, "F", "Nina", "Tosca [?]", "", &[]);
        let child = b.add(&h, "F", "Livia", "Valombre", "1788", &[&father, &mother]);
        b.add(&h, "F", "Oda", "Sorbier", "vers 1725", &[&child]);
        // la sauvegarde a lu les actes
        let f2 = b.add(&t, "M", "Elio", "Valombre", "", &[]);
        let m2 = b.add(&t, "F", "Nina", "Brusca", "", &[]);
        let c2 = b.add(&t, "F", "Livia", "Valombre", "1788", &[&f2, &m2]);
        let o2 = b.add(&t, "F", "Oda", "Sorbier", "31/12/1736", &[&c2]);
        b.was(&f2, "Aldo [?]", "Valombre", "");
        b.was(&m2, "Nina", "Tosca [?]", "");
        b.was(&o2, "Oda", "Sorbier", "vers 1725");
        let s = b.update();
        assert_eq!((s.matched, s.added, s.links), (4, 0, 0), "{:?}", s.uncertain);
        assert!(s.differences.is_empty(), "l'arbre avait l'ancienne valeur : {:?}", s.differences);
        assert_eq!(b.names(), ["Elio Valombre", "Livia Valombre 1788", "Nina Brusca", "Oda Sorbier 31/12/1736"]);
        // les identifiants sont retenus : plus besoin des anciennes fiches
        b.identities.clear();
        b.c.execute("update persons set first_names = 'Dario' where id = ?1", [&f2]).unwrap();
        let s = b.update();
        assert_eq!((s.matched, s.added), (4, 0));
        assert_eq!(s.differences.len(), 1, "ton prénom reste, la différence est signalée");
    }

    #[test]
    fn ancienne_fiche_sans_proche_commun_non_reunie() {
        let mut b = Bench::new();
        let (h, t) = (b.here.clone(), b.there.clone());
        let homonym = b.add(&h, "M", "Aldo", "Valombre", "", &[]);
        let elio = b.add(&t, "M", "Elio", "Valombre", "", &[]);
        b.add(&t, "F", "Livia", "Valombre", "1788", &[&elio]);
        b.was(&elio, "Aldo", "Valombre", "");
        let s = b.update();
        assert_eq!((s.matched, s.added), (0, 2));
        // mais on propose de comparer
        assert_eq!(s.uncertain.len(), 1);
        assert_eq!((s.uncertain[0].name.as_str(), &s.uncertain[0].other_id), ("Elio Valombre", &homonym));
    }

    #[test]
    fn ancien_nom_porte_par_un_frere() {
        // Aldo, mal lu, est devenu Elio ; un vrai Aldo, son frère, a été trouvé depuis
        let mut b = Bench::new();
        let (h, t) = (b.here.clone(), b.there.clone());
        let p = b.add(&h, "M", "Remo", "Valombre", "1700", &[]);
        let aldo = b.add(&h, "M", "Aldo", "Valombre", "", &[&p]);
        let p2 = b.add(&t, "M", "Remo", "Valombre", "1700", &[]);
        let elio = b.add(&t, "M", "Elio", "Valombre", "", &[&p2]);
        b.add(&t, "M", "Aldo", "Valombre", "", &[&p2]);
        b.was(&elio, "Aldo", "Valombre", "");
        let s = b.update();
        // impossible de trancher : personne n'est réuni à tort, et c'est dit
        assert_eq!((s.matched, s.added), (1, 2));
        assert!(s.uncertain.iter().all(|u| u.other_id == aldo) && !s.uncertain.is_empty());

        // un enfant connu des deux côtés tranche
        let mut b = Bench::new();
        let (h, t) = (b.here.clone(), b.there.clone());
        let p = b.add(&h, "M", "Remo", "Valombre", "1700", &[]);
        let aldo = b.add(&h, "M", "Aldo", "Valombre", "", &[&p]);
        b.add(&h, "F", "Livia", "Valombre", "1760", &[&aldo]);
        let p2 = b.add(&t, "M", "Remo", "Valombre", "1700", &[]);
        let elio = b.add(&t, "M", "Elio", "Valombre", "", &[&p2]);
        b.add(&t, "M", "Aldo", "Valombre", "", &[&p2]);
        b.add(&t, "F", "Livia", "Valombre", "1760", &[&elio]);
        b.was(&elio, "Aldo", "Valombre", "");
        assert_eq!(b.update().added, 1);
        assert_eq!(b.c.query_row("select first_names from persons where id = ?1", [&aldo], |r| r.get::<_, String>(0)).unwrap(), "Elio");
    }

    #[test]
    fn nom_cite_parmi_les_autres_orthographes() {
        let a = person("Nina", "TOSCA [?]", "");
        let b = Person { notes: "Lue sur l'acte.\nAutres orthographes : Brusque, Tosca".into(), ..person("Nina", "Brusca", "") };
        assert!(likeness(&a, &b).is_some_and(|(_, confirmed)| !confirmed));
        assert!(likeness(&a, &Person { notes: String::new(), ..b.clone() }).is_none());
        assert!(likeness(&Person { first_names: "Rosa".into(), ..a }, &b).is_none());
    }

    #[test]
    fn pere_sous_un_autre_nom_propose_a_comparer() {
        let mut b = Bench::new();
        let (h, t) = (b.here.clone(), b.there.clone());
        let father = b.add(&h, "M", "Aldo", "Valombre", "", &[]);
        b.add(&h, "F", "Livia", "Valombre", "1788", &[&father]);
        let f2 = b.add(&t, "M", "Elio", "Valombre", "", &[]);
        b.add(&t, "F", "Livia", "Valombre", "1788", &[&f2]);
        let s = b.update();
        assert_eq!((s.added, s.skipped_links.len(), s.uncertain.len()), (1, 1, 1));
        let u = &s.uncertain[0];
        assert_eq!((u.name.as_str(), u.other_name.as_str(), &u.other_id), ("Elio Valombre", "Aldo Valombre", &father));

        // une fois les deux fiches fusionnées, la mise à jour suivante ne ramène pas le doublon
        crate::merge::merge_persons(&b.c, &father, &u.id, &Map::new()).unwrap();
        let s = b.update();
        assert_eq!((s.matched, s.added, s.uncertain.len()), (2, 0, 0));
        assert_eq!(b.names().len(), 2);
    }

    #[test]
    fn date_corrigee_sans_le_dire_proposee_a_comparer() {
        let mut b = Bench::new();
        let (h, t) = (b.here.clone(), b.there.clone());
        let father = b.add(&h, "M", "Aldo", "Valombre", "1698", &[]);
        let oda = b.add(&h, "F", "Oda", "Valombre", "vers 1725", &[&father]);
        let f2 = b.add(&t, "M", "Aldo", "Valombre", "1698", &[]);
        b.add(&t, "F", "Oda", "Valombre", "31/12/1736", &[&f2]);
        let s = b.update();
        assert_eq!((s.matched, s.added, s.uncertain.len()), (1, 1, 1));
        assert_eq!(s.uncertain[0].other_id, oda);
    }

    #[test]
    fn deux_fiches_reunies_ici_restent_reunies() {
        let mut b = Bench::new();
        let (h, t) = (b.here.clone(), b.there.clone());
        let a = b.add(&t, "M", "Aldo", "Valombre", "1700", &[]);
        let twin = b.add(&t, "M", "Alduccio", "Valombre", "", &[]);
        b.add(&t, "F", "Livia", "Valombre", "1730", &[&twin]);
        assert_eq!(b.update().added, 3);
        let id = |b: &Bench, n: &str| b.c.query_row("select id from persons where tree_id = ?1 and first_names = ?2", [&h, n], |r| r.get::<_, String>(0)).unwrap();
        let (x, y) = (id(&b, "Aldo"), id(&b, "Alduccio"));
        crate::merge::merge_persons(&b.c, &x, &y, &Map::new()).unwrap();
        let s = b.update();
        assert_eq!((s.matched, s.added, s.links, s.differences.len()), (3, 0, 0, 0));
        let _ = a;
    }

    #[test]
    fn identifiant_ecrit_a_la_main_ignore() {
        // « p1 » peut être quelqu'un d'autre dans chaque fichier
        let b = Bench::new();
        let (h, t) = (b.here.clone(), b.there.clone());
        b.c.execute("insert into persons (id, tree_id, first_names, last_name, created_at, updated_at) values ('p1', ?1, 'Aldo', 'Valombre', '', '')", [&h]).unwrap();
        b.add(&t, "F", "Rosa", "Brusca", "", &[]);
        let zip = b.zip();
        let mut inc = read_incoming(&zip).unwrap().data;
        inc.persons[0].id = "p1".into();
        let m = match_persons(&db::load_tree(&b.c, &h).unwrap(), &inc, &[], &[]);
        assert!(m.matched.is_empty());
    }

    #[test]
    fn image_deja_la_malgre_sa_marque_de_provenance() {
        let jpeg = |pixels: &[u8], mark: bool| {
            let mut v = vec![0xff, 0xd8];
            if mark {
                v.extend([0xff, 0xeb, 0, 6, b'J', b'U', b'M', b'B']);
            }
            v.extend([0xff, 0xda, 0, 2]);
            v.extend(pixels);
            v
        };
        let mut b = Bench::new();
        let (h, t) = (b.here.clone(), b.there.clone());
        let p = b.add(&h, "M", "Aldo", "Valombre", "1700", &[]);
        let p2 = b.add(&t, "M", "Aldo", "Valombre", "1700", &[]);
        let marriage = b.doc(&h, "Mariage", &jpeg(b"page 1", false), &p);
        let baptism = b.doc(&h, "Baptême", &jpeg(b"page 1", false), &p);
        // la même page, marquée, sous ses deux titres dans l'autre ordre, et une page nouvelle
        b.doc(&t, "Baptême", &jpeg(b"page 1", true), &p2);
        b.doc(&t, "Mariage", &jpeg(b"page 1", true), &p2);
        b.doc(&t, "Mariage", &jpeg(b"page 2", true), &p2);
        let s = b.update();
        assert_eq!((s.documents, s.duplicate_documents), (1, 0));
        let docs = db::load_tree(&b.c, &h).unwrap().documents;
        assert_eq!(docs.len(), 3);
        assert!([&marriage, &baptism].iter().all(|id| docs.iter().any(|d| d.id == **id)));
        let s = b.update();
        assert_eq!((s.documents, s.added), (0, 0));
        // copie arrivée avec une version précédente de l'application : signalée
        b.doc(&h, "Mariage", &jpeg(b"page 1", true), &p);
        assert_eq!(b.update().duplicate_documents, 1);
    }

    #[test]
    fn notes_completees_sans_les_recopier() {
        let mut b = Bench::new();
        let (h, t) = (b.here.clone(), b.there.clone());
        let p = b.add(&h, "M", "Aldo", "Valombre", "1700", &[]);
        let p2 = b.add(&t, "M", "Aldo", "Valombre", "1700", &[]);
        b.c.execute("update persons set notes = 'Laboureur.\nPiste : Turin.' where id = ?1", [&p]).unwrap();
        b.c.execute("update persons set notes = 'Laboureur.\nProuvé par son mariage.' where id = ?1", [&p2]).unwrap();
        b.update();
        let notes = |b: &Bench| b.c.query_row("select notes from persons where id = ?1", [&p], |r| r.get::<_, String>(0)).unwrap();
        assert_eq!(notes(&b), "Laboureur.\nPiste : Turin.\n\nProuvé par son mariage.");
        assert_eq!(b.update().completed, 0);
    }

    #[test]
    fn ged_refuse_un_autre_fichier() {
        let dir = tempfile::tempdir().unwrap();
        let f = dir.path().join("x.txt");
        std::fs::write(&f, "x").unwrap();
        assert!(read_incoming(&f).is_err());
    }

    #[test]
    fn noms_simplifies() {
        assert_eq!(simplify("Périé"), "perie");
        assert_eq!(simplify("MONTEILL"), "monteil");
        assert_eq!(fold("  Élise   Périé "), "elise perie");
    }
}

#[cfg(test)]
mod essai_reel {
    /// Essai sur une vraie sauvegarde : `SAUVEGARDE=/chemin.zip cargo test essai_reel -- --ignored --nocapture`.
    /// Importe la sauvegarde, puis la fait entrer une seconde fois : tout doit être reconnu.
    #[test]
    #[ignore]
    fn meme_sauvegarde_deux_fois() {
        let Ok(path) = std::env::var("SAUVEGARDE") else { return };
        let dir = tempfile::tempdir().unwrap();
        let docs = dir.path().join("documents");
        let mut c = rusqlite::Connection::open_in_memory().unwrap();
        crate::db::init(&c).unwrap();
        let t = crate::archive::import(&mut c, &docs, std::path::Path::new(&path)).unwrap().id;
        let (s, rows) = crate::history::preview(&mut c, |c| super::update_tree(c, &docs, &t, std::path::Path::new(&path), false, false)).unwrap();
        println!("{} personnes, {} reconnues, {} ajoutées, {} lignes, incertaines {:?}", s.persons, s.matched, s.added, rows.len(), s.uncertain);
        for r in rows.iter().take(6) {
            println!("  {} {:?} -> {:?}", r.tbl, r.before, r.after);
        }
        let local = crate::db::load_tree(&c, &t).unwrap();
        let mut z = zip::ZipArchive::new(std::fs::File::open(&path).unwrap()).unwrap();
        let inc = crate::archive::read_manifest(&mut z).unwrap().unwrap().data;
        let m = super::match_persons(&local, &inc, &[], &[]).matched;
        let by: std::collections::HashMap<_, _> = local.persons.iter().map(|p| (p.id.clone(), p)).collect();
        let wrong: Vec<_> = inc.persons.iter().filter(|p| m.get(&p.id).is_some_and(|q| by[q].notes != p.notes || by[q].birth_date != p.birth_date || by[q].first_names != p.first_names)).collect();
        println!("mal appariées : {}", wrong.len());
        for p in wrong.iter().take(6) {
            let q = by[&m[&p.id]];
            println!("  {} {} {} | {} {} {} | {:.60} / {:.60}", p.first_names, p.last_name, p.birth_date, q.first_names, q.last_name, q.birth_date, p.notes, q.notes);
        }
        assert!(wrong.is_empty() && rows.is_empty() && s.added == 0);

        // sans les identifiants, comme un arbre importé par une ancienne version de l'application
        c.execute("delete from person_uids", []).unwrap();
        // ancienne version de l'arbre : une personne sur vingt absente, des dates et prénoms en moins
        c.execute("delete from persons where tree_id = ?1 and rowid % 20 = 0", [&t]).unwrap();
        c.execute("update persons set birth_date = '', first_names = substr(first_names, 1, instr(first_names || ' ', ' ') - 1) where tree_id = ?1 and rowid % 7 = 0", [&t]).unwrap();
        let local = crate::db::load_tree(&c, &t).unwrap();
        let (s, _) = crate::history::preview(&mut c, |c| super::update_tree(c, &docs, &t, std::path::Path::new(&path), false, false)).unwrap();
        println!("ancienne version : {} fiches ; {} reconnues, {} complétées, {} ajoutées, {} liens, {} différences, incertaines {:?}, liens écartés {:?}", local.persons.len(), s.matched, s.completed, s.added, s.links, s.differences.len(), s.uncertain, s.skipped_links);
        let m = super::match_persons(&local, &inc, &[], &[]).matched;
        let by: std::collections::HashMap<_, _> = local.persons.iter().map(|p| (p.id.clone(), p)).collect();
        let wrong: Vec<_> = inc.persons.iter().filter(|p| m.get(&p.id).is_some_and(|q| by[q].notes != p.notes)).collect();
        println!("mal appariées : {}", wrong.len());
        for p in wrong.iter().take(8) {
            let q = by[&m[&p.id]];
            println!("  {} {} {} {} | {} {} {} | {:.70} / {:.70}", p.first_names, p.last_name, p.birth_date, p.death_date, q.first_names, q.last_name, q.birth_date, p.notes.replace('\n', " "), q.notes.replace('\n', " "));
        }
        assert!(wrong.is_empty());
        assert_eq!(s.matched, local.persons.len());
    }

    /// D'une ancienne sauvegarde à la nouvelle :
    /// `ANCIENNE=/a.zip SAUVEGARDE=/b.zip cargo test ancienne_puis_nouvelle -- --ignored --nocapture`.
    /// `SANS_IDENTIFIANTS=1` : arbre importé par une version qui ne les retenait pas.
    /// `RESULTAT=/c.zip` : garde l'arbre obtenu, pour le comparer à la nouvelle sauvegarde.
    #[test]
    #[ignore]
    fn ancienne_puis_nouvelle() {
        let (Ok(old), Ok(new)) = (std::env::var("ANCIENNE"), std::env::var("SAUVEGARDE")) else { return };
        let (old, new) = (std::path::Path::new(&old), std::path::Path::new(&new));
        let dir = tempfile::tempdir().unwrap();
        let docs = dir.path().join("documents");
        let mut c = rusqlite::Connection::open_in_memory().unwrap();
        crate::db::init(&c).unwrap();
        let t = crate::archive::import(&mut c, &docs, old).unwrap().id;
        if std::env::var("SANS_IDENTIFIANTS").is_ok() {
            c.execute("delete from person_uids", []).unwrap();
        }
        let before = crate::db::load_tree(&c, &t).unwrap();
        println!("avant : {} personnes, {} documents", before.persons.len(), before.documents.len());
        for turn in 1..=2 {
            let start = std::time::Instant::now();
            let (s, change) = crate::history::record(&mut c, "Mise à jour", "sauvegarde", |c| super::update_tree(c, &docs, &t, new, false, true)).unwrap();
            let after = crate::db::load_tree(&c, &t).unwrap();
            println!(
                "tour {turn} ({:.1?}) : {} dans la sauvegarde, {} reconnues, {} ajoutées, {} complétées, {} textes corrigés, {} liens, {} documents, {} citations, {} documents en double, {} lignes ; arbre : {} personnes, {} documents",
                start.elapsed(), s.persons, s.matched, s.added, s.completed, s.corrected_texts, s.links, s.documents, s.citations, s.duplicate_documents,
                change.map_or(0, |c| c.row_count), after.persons.len(), after.documents.len()
            );
            s.uncertain.iter().for_each(|u| println!("  à comparer : {} / {}", u.name, u.other_name));
            s.skipped_links.iter().for_each(|l| println!("  lien écarté : {l}"));
            s.differences.iter().for_each(|d| println!("  différence : {} {} : {:.60} / {:.60}", d.person, d.field, d.here, d.backup));
        }
        if let Ok(to) = std::env::var("RESULTAT") {
            crate::archive::export_zip(&c, &docs, &t, std::path::Path::new(&to)).unwrap();
        }
    }
}
