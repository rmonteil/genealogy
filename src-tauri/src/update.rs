//! « Mettre à jour depuis une sauvegarde » : fait entrer le contenu d'une sauvegarde .zip
//! (ou d'un fichier GEDCOM) dans un arbre qui existe déjà, au lieu d'en créer un nouveau.
//!
//! Les identifiants de la sauvegarde ne disent rien (ils sont régénérés à chaque import) :
//! on reconnaît les mêmes personnes par leur nom, leurs prénoms, leurs dates, puis par leurs
//! proches déjà reconnus. Ensuite :
//! - une personne inconnue est ajoutée ;
//! - une personne reconnue est complétée : un champ vide est rempli, une valeur plus complète
//!   (« 1888 » → « 12/03/1888 ») remplace l'ancienne ; une valeur différente est gardée telle
//!   quelle et signalée, sauf si l'on a demandé de prendre celle de la sauvegarde. Les notes
//!   différentes sont mises bout à bout (rien n'est perdu) ;
//! - liens de parenté, unions, documents, sources, citations et lectures d'actes manquants
//!   sont ajoutés.
//!
//! Rien n'est jamais supprimé. Pas de transaction ici : l'appelant passe par
//! `history::preview` (aperçu) puis `history::record` (entrée annulable, synchronisée).

use crate::db::{self, err, new_id, now, Document, Person, Res, TreeData, Union};
use crate::reading::{self, Reading};
use crate::sources::{self, Citation, Source, Sources};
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
    /// informations qui diffèrent (gardées ou remplacées selon `replace`)
    pub differences: Vec<Difference>,
    /// vrai si les informations différentes ont été remplacées par celles de la sauvegarde
    pub replaced: bool,
    /// ajoutées alors qu'une fiche proche existe déjà (doublons possibles, à voir dans Vérifier)
    pub uncertain: Vec<String>,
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
            },
            sources: Sources { sources: g.sources, citations: g.citations },
            readings: vec![],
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
                Some(m) => Ok(Incoming { data: m.data, sources: m.sources, readings: m.readings, zip: Some(zip) }),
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
fn fold(s: &str) -> String {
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
    if respelled && (ga.is_empty() || !close_surname(a, b)) {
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

/// Associe chaque personne de la sauvegarde à une fiche de l'arbre (ou à rien).
/// Renvoie la correspondance et les personnes laissées sans fiche alors qu'une fiche proche existe.
fn match_persons(local: &TreeData, inc: &TreeData) -> (HashMap<String, String>, HashSet<String>) {
    let (lrel, irel) = (relatives(local), relatives(inc));
    let inc_persons: HashMap<&str, &Person> = inc.persons.iter().map(|p| (p.id.as_str(), p)).collect();
    let empty = HashSet::new();

    // fiches de l'arbre classées par nom, pour ne pas tout comparer à tout
    let mut by_surname: HashMap<String, Vec<&Person>> = HashMap::new();
    let mut no_surname: Vec<&Person> = vec![];
    // et par premier prénom : le nom a pu être corrigé d'après un acte
    let mut by_given: HashMap<String, Vec<&Person>> = HashMap::new();
    for p in &local.persons {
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
    // candidats : (fiche, score, confirmé par une date ou un lieu)
    let mut cands: HashMap<String, Vec<(String, i32, bool)>> = HashMap::new();
    for p in &inc.persons {
        let s = surnames(p);
        let pool: Vec<&Person> = if s.is_empty() {
            no_surname.clone()
        } else {
            let mut seen = HashSet::new();
            let given = given_names(p).into_iter().next().and_then(|g| by_given.get(&g).cloned()).unwrap_or_default();
            s.iter().flat_map(|n| by_surname.get(n).cloned().unwrap_or_default()).chain(given).filter(|q| seen.insert(q.id.clone())).collect()
        };
        let list: Vec<(String, i32, bool)> =
            pool.iter().filter_map(|q| likeness(p, q).map(|(sc, ev)| (q.id.clone(), sc, ev))).collect();
        if !list.is_empty() {
            cands.insert(p.id.clone(), list);
        }
    }

    let mut matched: HashMap<String, String> = HashMap::new();
    let mut taken: HashSet<String> = HashSet::new();

    // 1. correspondances évidentes : chacun est, sans ex aequo, le meilleur candidat de l'autre, avec une
    // date ou un lieu en commun. Un frère mort jeune et son cadet du même nom ont souvent deux ans
    // d'écart : la date exacte l'emporte sur la date voisine.
    let mut confirmed: Vec<(&String, &String, i32)> =
        cands.iter().flat_map(|(p, list)| list.iter().filter(|c| c.2).map(move |c| (p, &c.0, c.1))).collect();
    confirmed.sort();
    for (p, q) in mutual_best(&confirmed) {
        taken.insert(q.clone());
        matched.insert(p, q);
    }

    // 2. par les proches déjà reconnus, tant que ça avance : le plus de proches en commun, puis la
    // meilleure ressemblance. Quand plus rien n'avance, le reste de la fiche départage les ex aequo.
    let local_persons: HashMap<&str, &Person> = local.persons.iter().map(|p| (p.id.as_str(), p)).collect();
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
                for (q, sc, _) in list.iter().filter(|c| !taken.contains(&c.0)) {
                    let n = lrel.get(q).unwrap_or(&empty).iter().filter(|r| mine.contains(r)).count();
                    if n > 0 {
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
                let mut free: Vec<&(String, i32, bool)> = list.iter().filter(|c| !taken.contains(&c.0)).collect();
                free.sort_by_key(|c| std::cmp::Reverse(c.1));
                let best = *free.first()?;
                let alone = free.get(1).map_or(true, |c| c.1 < best.1);
                // sans prénom, ou avec un nom écrit autrement, il faut au moins une date, un lieu ou une note en commun
                let person = inc_persons[p.as_str()];
                let enough = best.2 || (!given_names(person).is_empty() && same_surname(person, local_persons[best.0.as_str()]));
                (alone && enough).then_some((best.1, p, &best.0))
            })
            .collect();
        left.sort_by_key(|(score, p, _)| (std::cmp::Reverse(*score), *p));
        let Some((_, p, q)) = left.first() else { break };
        taken.insert((*q).clone());
        matched.insert((*p).clone(), (*q).clone());
    }
    let uncertain = cands.keys().filter(|p| !matched.contains_key(*p)).cloned().collect();
    (matched, uncertain)
}

// ---------------------------------------------------------------------
// Fusion des valeurs
// ---------------------------------------------------------------------

enum Merge {
    Same,
    Take(String),
    Differ,
}

/// Que faire d'un champ texte : rien, prendre la valeur de la sauvegarde, ou signaler une différence.
fn merge_text(here: &str, backup: &str) -> Merge {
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

fn display_name(p: &Person) -> String {
    let n = format!("{} {}", p.first_names.trim(), p.last_name.trim()).trim().to_string();
    if n.is_empty() {
        "(sans nom)".into()
    } else {
        n
    }
}

/// Valeurs à changer sur une fiche reconnue.
fn person_changes(here: &Person, b: &Person, replace: bool, did: &HashMap<String, String>, diffs: &mut Vec<Difference>) -> Map<String, Value> {
    let mut v = Map::new();
    for (f, label) in PERSON_TEXT {
        match merge_text(field(here, f), field(b, f)) {
            Merge::Same => {}
            Merge::Take(x) => {
                v.insert((*f).into(), x.into());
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
    // notes : rien ne se perd, les textes différents sont mis bout à bout
    match merge_text(&here.notes, &b.notes) {
        Merge::Same => {}
        Merge::Take(x) => {
            v.insert("notes".into(), x.into());
        }
        Merge::Differ if replace => {
            v.insert("notes".into(), b.notes.trim().into());
        }
        Merge::Differ => {
            v.insert("notes".into(), format!("{}\n\n{}", here.notes.trim_end(), b.notes.trim()).into());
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
    let local = db::load_tree(conn, tree_id)?;
    let local_src = sources::load(conn, tree_id)?;
    let mut s = Summary { persons: inc.data.persons.len(), replaced: replace, ..Default::default() };
    let mut written: Vec<PathBuf> = vec![];
    let result = apply(conn, docs_dir, tree_id, &mut inc, &local, &local_src, replace, write_files, &mut s, &mut written);
    if result.is_err() {
        for f in written {
            let _ = std::fs::remove_file(f);
        }
    }
    result.map(|_| s)
}

#[allow(clippy::too_many_arguments)]
fn apply(
    conn: &Connection,
    docs_dir: &Path,
    tree_id: &str,
    inc: &mut Incoming,
    local: &TreeData,
    local_src: &Sources,
    replace: bool,
    write_files: bool,
    s: &mut Summary,
    written: &mut Vec<PathBuf>,
) -> Res<()> {
    // 1. documents (avant les personnes : photo de profil)
    let mut did: HashMap<String, String> = HashMap::new();
    for d in &inc.data.documents {
        let Some(zip) = inc.zip.as_mut() else { break };
        let Ok(mut entry) = zip.by_name(&format!("documents/{}", d.storage_path)) else { continue };
        let mut bytes = Vec::new();
        entry.read_to_end(&mut bytes).map_err(err)?;
        // même fichier déjà dans l'arbre ?
        let same = local.documents.iter().find(|l| {
            l.size_bytes == bytes.len() as i64
                && storage::resolve(docs_dir, &l.storage_path).and_then(|p| std::fs::read(p).ok()).is_some_and(|b| b == bytes)
        });
        if let Some(l) = same {
            did.insert(d.id.clone(), l.id.clone());
            let mut v = Map::new();
            changed(&mut v, "description", &l.description, &d.description);
            changed(&mut v, "doc_date", &l.doc_date, &d.doc_date);
            if !v.is_empty() {
                db::update_document(conn, &l.id, &v)?;
            }
            continue;
        }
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
    let (matched, uncertain) = match_persons(local, &inc.data);
    let locals: HashMap<&str, &Person> = local.persons.iter().map(|p| (p.id.as_str(), p)).collect();
    let mut pid: HashMap<String, String> = HashMap::new();
    for p in &inc.data.persons {
        if let Some(q) = matched.get(&p.id) {
            pid.insert(p.id.clone(), q.clone());
            s.matched += 1;
            let v = person_changes(locals[q.as_str()], p, replace, &did, &mut s.differences);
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
            if uncertain.contains(&p.id) {
                s.uncertain.push(display_name(p));
            }
            pid.insert(p.id.clone(), id);
            s.added += 1;
        }
    }
    let name_of = |id: &str| -> String {
        conn.query_row("select trim(first_names || ' ' || last_name) from persons where id = ?1", [id], |r| r.get::<_, String>(0))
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
    let mut seen: HashSet<String> = HashSet::new();
    for c in &inc.sources.citations {
        let (Some(src), Some(per)) = (sid.get(&c.source_id), pid.get(&c.person_id)) else { continue };
        let event = if sources::EVENTS.contains(&c.event.as_str()) { c.event.clone() } else { "general".into() };
        let k = ckey(src, per, &event, &c.page);
        let doc = c.document_id.as_ref().and_then(|d| did.get(d)).cloned();
        if let Some(l) = local_cits.get(&k) {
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
        if !seen.insert(k) {
            continue;
        }
        let quality = if sources::QUALITIES.contains(&c.quality.as_str()) { c.quality.clone() } else { "copie".into() };
        let ai_reading = if sources::AI_READINGS.contains(&c.ai_reading.as_str()) { c.ai_reading.clone() } else { "a-verifier".into() };
        sources::insert_citation(
            conn,
            &Citation {
                id: new_id(),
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

    // 8. lectures d'actes
    for r in &inc.readings {
        let Some(doc) = did.get(&r.document_id) else { continue };
        let known = reading::list(conn, doc)?.iter().any(|l| fold(&l.text) == fold(&r.text));
        if known || r.text.trim().is_empty() {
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
        reading::save(&c, &o, &d.id, "Claude", "TRANSCRIPTION\nL'an mil…").unwrap();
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
        let (m, unsure) = match_persons(&local, &inc);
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
        let (m, unsure) = match_persons(&db::load_tree(&c, &t).unwrap(), &db::load_tree(&c, &o).unwrap());
        assert_eq!(m.get(&father2.id), Some(&father.id), "même date de naissance");
        assert_eq!(m.get(&son2.id), Some(&son.id), "même père");
        assert_eq!(m.get(&other2.id), None, "rien d'autre que le prénom : à vérifier");
        assert!(unsure.contains(&other2.id));
        let _ = other;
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
        let (m, _) = super::match_persons(&local, &inc);
        let by: std::collections::HashMap<_, _> = local.persons.iter().map(|p| (p.id.clone(), p)).collect();
        let wrong: Vec<_> = inc.persons.iter().filter(|p| m.get(&p.id).is_some_and(|q| by[q].notes != p.notes || by[q].birth_date != p.birth_date || by[q].first_names != p.first_names)).collect();
        println!("mal appariées : {}", wrong.len());
        for p in wrong.iter().take(6) {
            let q = by[&m[&p.id]];
            println!("  {} {} {} | {} {} {} | {:.60} / {:.60}", p.first_names, p.last_name, p.birth_date, q.first_names, q.last_name, q.birth_date, p.notes, q.notes);
        }
        assert!(wrong.is_empty() && rows.is_empty() && s.added == 0);

        // ancienne version de l'arbre : une personne sur vingt absente, des dates et prénoms en moins
        c.execute("delete from persons where tree_id = ?1 and rowid % 20 = 0", [&t]).unwrap();
        c.execute("update persons set birth_date = '', first_names = substr(first_names, 1, instr(first_names || ' ', ' ') - 1) where tree_id = ?1 and rowid % 7 = 0", [&t]).unwrap();
        let local = crate::db::load_tree(&c, &t).unwrap();
        let (s, _) = crate::history::preview(&mut c, |c| super::update_tree(c, &docs, &t, std::path::Path::new(&path), false, false)).unwrap();
        println!("ancienne version : {} fiches ; {} reconnues, {} complétées, {} ajoutées, {} liens, {} différences, incertaines {:?}, liens écartés {:?}", local.persons.len(), s.matched, s.completed, s.added, s.links, s.differences.len(), s.uncertain, s.skipped_links);
        let (m, _) = super::match_persons(&local, &inc);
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
}
