//! Aucun lien de parenté ne doit se perdre : sauvegarde, GEDCOM, mise à jour, fusion, branche.
//!
//! Les mêmes vérifications passent sur une petite famille écrite à la main, avec les cas qui ont
//! déjà posé problème (ancêtre présent par deux chemins, demi-frères et sœurs, homonymes), puis sur
//! beaucoup de familles tirées au hasard. Tous les noms sont inventés.
//!
//! Chaque fiche porte une étiquette unique dans sa profession : on compare les liens par étiquettes,
//! quels que soient les identifiants, et deux étiquettes différentes trahissent deux personnes confondues.

use crate::branch::{self, BranchOptions, Format, Scope};
use crate::db::{self, new_id, Person, TreeData, Union};
use crate::site::Living;
use crate::{archive, gedcom, merge, sources, update};
use rusqlite::Connection;
use serde_json::Map;
use std::collections::{BTreeSet, HashMap};
use std::path::{Path, PathBuf};

type Pairs = BTreeSet<(String, String)>;

struct Lab {
    conn: Connection,
    dir: tempfile::TempDir,
}

impl Lab {
    fn new() -> Lab {
        let conn = Connection::open_in_memory().unwrap();
        db::init(&conn).unwrap();
        Lab { conn, dir: tempfile::tempdir().unwrap() }
    }
    fn docs(&self) -> PathBuf {
        self.dir.path().join("documents")
    }
    fn load(&self, tree: &str) -> TreeData {
        db::load_tree(&self.conn, tree).unwrap()
    }
    /// La même sauvegarde sous d'autres identifiants, comme celles d'avant person_uids : seuls les
    /// noms, les dates et les proches permettent de reconnaître les personnes.
    fn unknown_zip(&self, tree: &str) -> PathBuf {
        let zip = self.zip(tree);
        let mut z = zip::ZipArchive::new(std::fs::File::open(&zip).unwrap()).unwrap();
        let mut text = String::new();
        std::io::Read::read_to_string(&mut z.by_name("arbre.json").unwrap(), &mut text).unwrap();
        for p in self.load(tree).persons {
            text = text.replace(&p.id, &db::new_id());
        }
        let out = self.dir.path().join(format!("{}.zip", db::new_id()));
        let mut w = zip::ZipWriter::new(std::fs::File::create(&out).unwrap());
        w.start_file("arbre.json", zip::write::SimpleFileOptions::default()).unwrap();
        std::io::Write::write_all(&mut w, text.as_bytes()).unwrap();
        w.finish().unwrap();
        out
    }

    fn zip(&self, tree: &str) -> PathBuf {
        let p = self.dir.path().join("arbre.zip");
        archive::export_zip(&self.conn, &self.docs(), tree, &p).unwrap();
        p
    }
    fn ged(&self, tree: &str) -> PathBuf {
        let p = self.dir.path().join("arbre.ged");
        archive::export_gedcom(&self.conn, tree, &p).unwrap();
        p
    }
    fn import(&mut self, path: &Path) -> String {
        let docs = self.docs();
        archive::import(&mut self.conn, &docs, path).unwrap().id
    }
    fn update(&self, tree: &str, path: &Path) -> update::Summary {
        update::update_tree(&self.conn, &self.docs(), tree, path, false, true).unwrap()
    }
    /// Écrit une famille dans un nouvel arbre ; renvoie l'arbre et l'identifiant de chaque étiquette.
    fn write(&self, f: &Family) -> (String, HashMap<String, String>) {
        let tree = db::create_tree(&self.conn, "Famille inventée").unwrap().id;
        let mut ids = HashMap::new();
        for p in &f.persons {
            ids.insert(p.occupation.clone(), db::create_person(&self.conn, &tree, p.clone()).unwrap().id);
        }
        for (p, c) in &f.links {
            db::add_parent_link(&self.conn, &tree, &ids[p], &ids[c]).unwrap();
        }
        for (a, b, date) in &f.unions {
            self.union(&tree, &ids[a], &ids[b], date);
        }
        (tree, ids)
    }
    fn union(&self, tree: &str, a: &str, b: &str, date: &str) {
        let u = Union {
            id: new_id(),
            tree_id: tree.into(),
            person1_id: a.into(),
            person2_id: b.into(),
            kind: "mariage".into(),
            date: date.into(),
            place: String::new(),
            ended: false,
        };
        db::insert_union(&self.conn, &u).unwrap();
    }
}

#[derive(Clone, Default)]
struct Family {
    persons: Vec<Person>,
    /// (parent, enfant), par étiquettes
    links: Vec<(String, String)>,
    /// (conjoint, conjoint, date), par étiquettes
    unions: Vec<(String, String, String)>,
}

impl Family {
    fn add(&mut self, tag: &str, first: &str, last: &str, sex: &str, birth: &str) {
        self.persons.push(Person {
            first_names: first.into(),
            last_name: last.into(),
            sex: sex.into(),
            birth_date: birth.into(),
            is_deceased: true,
            occupation: tag.into(),
            ..Default::default()
        });
    }
    fn child(&mut self, tag: &str, parents: &[&str]) {
        self.links.extend(parents.iter().map(|p| (p.to_string(), tag.to_string())));
    }
    fn marry(&mut self, a: &str, b: &str, date: &str) {
        self.unions.push((a.into(), b.into(), date.into()));
    }
}

fn tags(d: &TreeData) -> HashMap<&str, &str> {
    d.persons.iter().map(|p| (p.id.as_str(), p.occupation.as_str())).collect()
}

fn links(d: &TreeData) -> Pairs {
    let t = tags(d);
    d.parent_links.iter().map(|l| (t[l.parent_id.as_str()].to_string(), t[l.child_id.as_str()].to_string())).collect()
}

/// Couples, sans tenir compte de l'ordre des conjoints.
fn couples(d: &TreeData) -> Pairs {
    let t = tags(d);
    d.unions
        .iter()
        .map(|u| {
            let (a, b) = (t[u.person1_id.as_str()].to_string(), t[u.person2_id.as_str()].to_string());
            if a < b { (a, b) } else { (b, a) }
        })
        .collect()
}

fn pairs(v: &[(&str, &str)]) -> Pairs {
    v.iter().map(|(a, b)| (a.to_string(), b.to_string())).collect()
}

/// Aldric a eu Mahaut avec Oda, puis Thibaud avec Berthe. Le fils de Mahaut épouse la fille de
/// Thibaud, sa cousine : Aldric est deux fois l'ancêtre de Garin. Les trois Garin portent le même nom.
fn cousins() -> Family {
    let mut f = Family::default();
    f.add("aldric", "Aldric", "Valombre", "M", "1518");
    f.add("oda", "Oda", "", "F", "1515");
    f.add("berthe", "Berthe", "Sorbière", "F", "vers 1521");
    f.add("mahaut", "Mahaut", "Valombre", "F", "vers 1540");
    f.add("thibaud", "Thibaud", "Valombre", "M", "vers 1540");
    f.add("garin1", "Garin", "Rochebise", "M", "");
    f.add("alix", "Alix", "Fontclaire", "F", "vers 1544");
    f.add("garin2", "Garin", "Rochebise", "M", "");
    f.add("isaure", "Isaure", "Valombre", "F", "vers 1569");
    f.add("garin3", "Garin", "Rochebise", "M", "");
    f.child("mahaut", &["aldric", "oda"]);
    f.child("thibaud", &["aldric", "berthe"]);
    f.child("garin2", &["garin1", "mahaut"]);
    f.child("isaure", &["thibaud", "alix"]);
    f.child("garin3", &["garin2", "isaure"]);
    f.marry("aldric", "oda", "");
    f.marry("aldric", "berthe", "1535");
    f.marry("garin2", "isaure", "1590");
    f
}

/// Générateur pseudo-aléatoire minimal (xorshift) : les mêmes familles à chaque essai.
struct Rng(u64);
impl Rng {
    fn next(&mut self) -> u64 {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 7;
        self.0 ^= self.0 << 17;
        self.0
    }
    fn below(&mut self, n: usize) -> usize {
        (self.next() >> 11) as usize % n
    }
    fn chance(&mut self, percent: usize) -> bool {
        self.below(100) < percent
    }
}

/// Cinq générations qui se marient entre elles (cousins compris), avec remariages, parents inconnus,
/// dates manquantes ou vagues et beaucoup d'homonymes.
fn random_family(seed: u64) -> Family {
    let mut r = Rng(seed.wrapping_mul(0x9E37_79B9_7F4A_7C15) | 1);
    let mut f = Family::default();
    let (men, women) = (["Garin", "Aldric", "Thibaud", "Jehan"], ["Mahaut", "Alix", "Oda", "Isaure"]);
    let names = ["Valombre", "Rochebise", "Sorbière"];
    let mut generation: Vec<(String, bool, String)> = Vec::new(); // étiquette, homme, nom
    let mut n = 0;
    let mut born = |f: &mut Family, r: &mut Rng, g: i32, man: bool, name: &str| {
        n += 1;
        let tag = format!("n{n}");
        let year = 1500 + g * 30 + r.below(12) as i32;
        let birth = match r.below(10) {
            0..=3 => String::new(),
            4..=5 => format!("vers {year}"),
            6 => format!("{year}"),
            _ => format!("{}/{:02}/{year}", 10 + r.below(18), 1 + r.below(12)),
        };
        // (une fiche sans prénom, sans date et sans aucun proche ne se reconnaît pas : pas chez les fondateurs)
        let first = if g > 0 && r.chance(5) { "" } else if man { men[r.below(4)] } else { women[r.below(4)] };
        f.add(&tag, first, name, if man { "M" } else { "F" }, &birth);
        (tag, man, name.to_string())
    };
    for i in 0..6 {
        generation.push(born(&mut f, &mut r, 0, i % 2 == 0, names[i / 2]));
    }
    for g in 1..5 {
        let mut next = Vec::new();
        let men: Vec<_> = generation.iter().filter(|p| p.1).cloned().collect();
        let women: Vec<_> = generation.iter().filter(|p| !p.1).cloned().collect();
        for m in &men {
            if women.is_empty() {
                break;
            }
            for _ in 0..if r.chance(30) { 2 } else { 1 } {
                let w = &women[r.below(women.len())];
                if !f.unions.iter().any(|(a, b, _)| a == &m.0 && b == &w.0) && r.chance(80) {
                    f.marry(&m.0, &w.0, "");
                }
                for _ in 0..1 + r.below(3) {
                    let man = r.chance(50);
                    let c = born(&mut f, &mut r, g, man, &m.2);
                    match r.below(10) {
                        0 => f.child(&c.0, &[&m.0]),
                        1 => f.child(&c.0, &[&w.0]),
                        _ => f.child(&c.0, &[&m.0, &w.0]),
                    }
                    next.push(c);
                }
            }
        }
        next.truncate(9);
        generation = next;
    }
    f
}

/// Assez de familles pour croiser les cas rares, en quelques secondes.
fn families() -> impl Iterator<Item = (u64, Family)> {
    std::iter::once((0, cousins())).chain((1..=60).map(|s| (s, random_family(s))))
}

#[test]
fn sauvegarde_et_gedcom_gardent_tous_les_liens() {
    for (seed, f) in families() {
        let mut lab = Lab::new();
        let (t, _) = lab.write(&f);
        let before = lab.load(&t);
        let (l, c) = (links(&before), couples(&before));
        assert_eq!(l.len(), f.links.len());

        let zip = lab.zip(&t);
        let z = lab.import(&zip);
        let z = lab.load(&z);
        assert_eq!((links(&z), couples(&z)), (l.clone(), c.clone()), "sauvegarde, famille {seed}");

        let ged = lab.ged(&t);
        let g = lab.import(&ged);
        let g = lab.load(&g);
        assert_eq!(links(&g), l, "GEDCOM, famille {seed}");
        assert!(couples(&g).is_superset(&c), "unions GEDCOM, famille {seed}");
    }
}

#[test]
fn mise_a_jour_avec_sa_propre_sauvegarde_ne_change_rien() {
    for (seed, f) in families() {
        let lab = Lab::new();
        let (t, _) = lab.write(&f);
        let before = lab.load(&t);
        let s = lab.update(&t, &lab.unknown_zip(&t));
        let after = lab.load(&t);
        assert!(s.differences.is_empty(), "personnes confondues, famille {seed} : {:?}", s.differences);
        assert_eq!((s.added, s.links, s.unions), (0, 0, 0), "famille {seed} : {:?} {:?}", s.uncertain, s.skipped_links);
        assert!(s.skipped_links.is_empty(), "famille {seed} : {:?}", s.skipped_links);
        assert_eq!(links(&after), links(&before), "famille {seed}");
    }
}

/// Des noms et des dates corrigés après coup : les identifiants suffisent, même sans rien d'autre en commun.
#[test]
fn fiches_corrigees_reconnues_par_leurs_identifiants() {
    for (seed, f) in families() {
        let mut lab = Lab::new();
        let (t, _) = lab.write(&f);
        let copy = lab.import(&lab.zip(&t));
        lab.conn.execute("update persons set first_names = 'Prénom ' || rowid, last_name = 'Nom', birth_date = '1500' where tree_id = ?1", [&t]).unwrap();
        // dans les deux sens, et encore après un second passage par une sauvegarde
        let again = lab.import(&lab.zip(&copy));
        for (from, to) in [(&t, &copy), (&copy, &t), (&t, &again), (&again, &t)] {
            let s = lab.update(to, &lab.zip(from));
            assert_eq!((s.matched, s.added, s.links, s.unions, s.skipped_links.len()), (f.persons.len(), 0, 0, 0, 0), "famille {seed}");
        }
    }
}

/// Pareil sans étiquettes, quand rien d'écrit ne distingue plus certains frères et sœurs.
#[test]
fn mise_a_jour_sans_etiquettes_n_ajoute_personne() {
    for (seed, f) in families() {
        let lab = Lab::new();
        let (t, _) = lab.write(&f);
        lab.conn.execute("update persons set occupation = ''", []).unwrap();
        let s = lab.update(&t, &lab.unknown_zip(&t));
        assert_eq!((s.added, s.links, s.unions, s.skipped_links.len()), (0, 0, 0, 0), "famille {seed} : {:?} {:?}", s.uncertain, s.skipped_links);
    }
}

/// Une branche où il ne reste que les noms (personnes vivantes protégées) : reconnue de proche en proche.
#[test]
fn mise_a_jour_avec_des_noms_seulement() {
    let lab = Lab::new();
    let mut f = Family::default();
    f.add("p", "Aldric", "Valombre", "M", "3 mai 1980");
    f.add("m", "Alix", "Sorbière", "F", "4 juin 1982");
    f.add("e1", "Oda", "Valombre", "F", "2010");
    f.add("e2", "Garin", "Valombre", "M", "2012");
    f.child("e1", &["p", "m"]);
    f.child("e2", &["p", "m"]);
    f.marry("p", "m", "");
    let (t, _) = lab.write(&f);
    f.persons.iter_mut().for_each(|p| p.birth_date.clear());
    let (o, _) = lab.write(&f);
    let s = lab.update(&t, &lab.unknown_zip(&o));
    assert_eq!((s.matched, s.added, s.links, s.differences.len()), (4, 0, 0, 0), "{:?}", s.uncertain);
}

/// L'arbre d'ici ne connaît qu'une partie des personnes et des liens : tout le reste arrive.
#[test]
fn mise_a_jour_complete_un_arbre_partiel() {
    let mut incomplete = 0;
    for (seed, f) in families() {
        let lab = Lab::new();
        let (full, _) = lab.write(&f);
        let mut r = Rng(seed + 7);
        let mut part = f.clone();
        part.persons.retain(|_| r.chance(75));
        let kept: BTreeSet<&str> = part.persons.iter().map(|p| p.occupation.as_str()).collect();
        part.links.retain(|(a, b)| kept.contains(a.as_str()) && kept.contains(b.as_str()) && r.chance(85));
        part.unions.retain(|(a, b, _)| kept.contains(a.as_str()) && kept.contains(b.as_str()));
        let (t, _) = lab.write(&part);
        let had = links(&lab.load(&t));
        let s = lab.update(&t, &lab.unknown_zip(&full));
        let after = links(&lab.load(&t));
        assert!(after.is_superset(&had), "un lien d'ici a disparu, famille {seed}");
        let missing: Vec<_> = links(&lab.load(&full)).difference(&after).cloned().collect();
        // un lien peut manquer si deux homonymes sont impossibles à départager, mais jamais en silence
        incomplete += usize::from(!missing.is_empty());
        if !missing.is_empty() {
            assert!(
                !s.skipped_links.is_empty() || !s.differences.is_empty() || !s.uncertain.is_empty(),
                "liens perdus sans rien dire, famille {seed} : {missing:?}"
            );
        }
    }
    // homonymes impossibles à départager : 3 familles sur 61 quand ce test a été écrit (22 auparavant)
    assert!(incomplete <= 6, "{incomplete} familles incomplètes");
}

/// Toute paire de fiches en double, chacune avec une partie des proches, se fusionne sans rien perdre.
#[test]
fn fusion_garde_tous_les_liens() {
    for (seed, f) in families() {
        let lab = Lab::new();
        let mut r = Rng(seed + 3);
        let who = f.persons[r.below(f.persons.len())].clone();
        let mut split = f.clone();
        split.persons.push(Person { occupation: "double".into(), ..who.clone() });
        let tag = &who.occupation;
        for (a, b) in split.links.iter_mut() {
            for x in [a, b] {
                if x == tag && r.chance(50) {
                    *x = "double".into();
                }
            }
        }
        for (a, b, _) in split.unions.iter_mut() {
            for x in [a, b] {
                if x == tag && r.chance(50) {
                    *x = "double".into();
                }
            }
        }
        let (t, ids) = lab.write(&split);
        merge::merge_persons(&lab.conn, &ids[tag], &ids["double"], &Map::new()).unwrap();
        let after = lab.load(&t);
        assert_eq!(links(&after), f.links.iter().cloned().collect(), "famille {seed}, {tag}");
        assert_eq!(after.unions.len(), f.unions.len(), "famille {seed}, {tag}");
    }
}

#[test]
fn branche_garde_tous_les_liens_entre_ses_membres() {
    for (seed, f) in families() {
        let mut lab = Lab::new();
        let (t, ids) = lab.write(&f);
        let all = links(&lab.load(&t));
        let person = &f.persons[f.persons.len() - 1].occupation;
        for (scope, from) in [(Scope::Ancetres, person), (Scope::Famille, person), (Scope::Descendants, &f.persons[0].occupation)] {
            for format in [Format::Zip, Format::Gedcom] {
                let ext = if format == Format::Zip { "zip" } else { "ged" };
                let dest = lab.dir.path().join(format!("branche.{ext}"));
                let o = BranchOptions { person_id: ids[from].clone(), scope, format, living: Living::Tout, include_documents: false, remove_notes: false, remove_testimony: false, allowed: vec![] };
                branch::export(&lab.conn, &lab.docs(), &t, &dest, &o, "").unwrap();
                let b = lab.import(&dest);
                let b = lab.load(&b);
                let members: BTreeSet<&str> = b.persons.iter().map(|p| p.occupation.as_str()).collect();
                let want: Pairs =
                    all.iter().filter(|(a, c)| members.contains(a.as_str()) && members.contains(c.as_str())).cloned().collect();
                assert_eq!(links(&b), want, "famille {seed}, {scope:?} de {from}, {format:?}");
            }
        }
    }
}

#[test]
fn branche_avec_un_ancetre_par_deux_chemins() {
    let lab = Lab::new();
    let (t, ids) = lab.write(&cousins());
    let o = BranchOptions { person_id: ids["garin3"].clone(), scope: Scope::Ancetres, format: Format::Zip, living: Living::Tout, include_documents: false, remove_notes: false, remove_testimony: false, allowed: vec![] };
    let s = branch::preview(&lab.conn, &t, &o).unwrap();
    assert_eq!(s.persons, 10, "chaque ancêtre une seule fois");
}

/// Fusionner un grand-père et son petit-fils homonymes ferait de quelqu'un son propre ancêtre.
#[test]
fn fusion_refuse_un_ancetre_et_son_descendant() {
    let lab = Lab::new();
    let (t, ids) = lab.write(&cousins());
    for (a, b) in [("garin1", "garin3"), ("garin3", "garin1"), ("aldric", "garin3")] {
        assert!(merge::merge_persons(&lab.conn, &ids[a], &ids[b], &Map::new()).is_err(), "{a} et {b}");
    }
    assert_eq!(lab.load(&t).persons.len(), 10);
}

/// Le même couple marié deux fois et trois parents enregistrés : le GEDCOM écrit tout.
#[test]
fn gedcom_garde_remariage_et_parents_en_plus() {
    let mut lab = Lab::new();
    let mut f = cousins();
    f.child("isaure", &["oda"]);
    f.marry("aldric", "berthe", "1541");
    let (t, _) = lab.write(&f);
    let ged = lab.ged(&t);
    let back = lab.import(&ged);
    let back = lab.load(&back);
    assert_eq!(links(&back), f.links.iter().cloned().collect());
    let mut dates: Vec<&str> = back.unions.iter().map(|u| u.date.as_str()).filter(|d| !d.is_empty()).collect();
    dates.sort();
    assert_eq!(dates, ["1535", "1541", "1590"]);
}

/// Certains logiciels n'écrivent le lien que d'un côté : sur l'enfant (FAMC) ou sur le parent (FAMS).
#[test]
fn gedcom_lien_ecrit_seulement_sur_les_personnes() {
    let text = "0 HEAD\n1 CHAR UTF-8\n\
        0 @I1@ INDI\n1 NAME Aldric /Valombre/\n1 SEX M\n1 FAMS @F1@\n\
        0 @I2@ INDI\n1 NAME Oda //\n1 SEX F\n1 FAMS @F1@\n\
        0 @I3@ INDI\n1 NAME Mahaut /Valombre/\n1 SEX F\n1 FAMC @F1@\n\
        0 @I4@ INDI\n1 NAME Thibaud /Valombre/\n1 SEX M\n1 FAMC @F1@\n\
        0 @F1@ FAM\n1 HUSB @I1@\n1 CHIL @I3@\n0 TRLR\n";
    let g = gedcom::import(text).unwrap();
    let mut l: Vec<(String, String)> = g.parent_links.iter().map(|l| (l.parent_id.clone(), l.child_id.clone())).collect();
    l.sort();
    let want = pairs(&[("@I1@", "@I3@"), ("@I1@", "@I4@"), ("@I2@", "@I3@"), ("@I2@", "@I4@")]);
    assert_eq!(l, want.into_iter().collect::<Vec<_>>());
    assert_eq!(g.unions.len(), 1);
}

/// La sauvegarde a deux fiches pour la même personne d'ici : aucune boucle, aucun lien d'ici perdu.
#[test]
fn mise_a_jour_ne_cree_pas_de_boucle() {
    let lab = Lab::new();
    // ici, Garin est le père de Mahaut ; là-bas, un Garin qui ne peut être que lui est son fils
    let mut here = Family::default();
    here.add("g", "Garin", "Rochebise", "M", "1500");
    here.add("m", "Mahaut", "Rochebise", "F", "1530");
    here.child("m", &["g"]);
    let mut there = Family::default();
    there.add("g", "Garin", "Rochebise", "M", "1500");
    there.add("m", "Mahaut", "Rochebise", "F", "1530");
    there.child("g", &["m"]);
    let (t, _) = lab.write(&here);
    let (o, _) = lab.write(&there);
    let s = lab.update(&t, &lab.unknown_zip(&o));
    assert_eq!(links(&lab.load(&t)), pairs(&[("g", "m")]));
    assert_eq!(s.skipped_links.len(), 1, "le lien laissé de côté est signalé");
}

/// Une citation et une union avec date ne se perdent pas quand les deux fiches ont le même conjoint.
#[test]
fn fusion_garde_le_mariage_et_les_sources() {
    let lab = Lab::new();
    let mut f = cousins();
    f.add("double", "Garin", "Rochebise", "M", "");
    let (t, ids) = lab.write(&f);
    lab.union(&t, &ids["double"], &ids["alix"], "1560");
    lab.conn
        .execute("insert into unions (id, tree_id, person1_id, person2_id, kind, date, place, ended) values ('u', ?1, ?2, ?3, 'union', '', '', 0)", [&t, &ids["garin1"], &ids["alix"]])
        .unwrap();
    let src = sources::create_source(&lab.conn, &t, sources::Source { title: "Registre".into(), kind: "paroisse".into(), ..Default::default() }).unwrap();
    sources::create_citation(&lab.conn, sources::Citation { source_id: src.id, person_id: ids["double"].clone(), event: "mariage".into(), ..Default::default() }).unwrap();
    merge::merge_persons(&lab.conn, &ids["garin1"], &ids["double"], &Map::new()).unwrap();
    let d = lab.load(&t);
    let u = d.unions.iter().find(|u| u.person1_id == ids["garin1"] || u.person2_id == ids["garin1"]).unwrap();
    assert_eq!((u.kind.as_str(), u.date.as_str()), ("mariage", "1560"));
    assert_eq!(sources::load(&lab.conn, &t).unwrap().citations[0].person_id, ids["garin1"]);
}
