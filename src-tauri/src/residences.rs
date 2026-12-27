//! Lieux de vie : où une personne a habité, jusqu'à l'adresse quand on la connaît.
//!
//! Une personne peut en avoir autant qu'il faut, chacun avec sa date telle qu'on la connaît
//! (« 1911 », « de 1904 à 1910 ») et la source citée sur sa fiche qui le dit.
//!
//! `citation_id` n'est pas une clé étrangère : une source retirée sur un ordinateur pendant qu'un
//! autre ajoute un lieu de vie bloquerait la synchronisation. Une citation introuvable vaut « sans source ».
//!
//! Une table à part plutôt qu'une colonne de `persons` : voir highlights.rs.

use crate::db::{self, err, new_id, Res};
use crate::identity::is_stable;
use crate::update::{fold, merge_text, Difference, Merge};
use rusqlite::{params, Connection, OptionalExtension, Row};
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use std::collections::{HashMap, HashSet};

const SCHEMA: &str = r#"
create table if not exists residences (
  id          text primary key,
  tree_id     text not null references trees (id) on delete cascade,
  person_id   text not null references persons (id) on delete cascade,
  place       text not null default '',
  address     text not null default '',
  date        text not null default '',
  citation_id text
);
create index if not exists residences_tree_idx on residences (tree_id);
create index if not exists residences_person_idx on residences (person_id);
"#;

pub fn init(conn: &Connection) -> Res<()> {
    conn.execute_batch(SCHEMA).map_err(err)
}

#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq)]
#[serde(default)]
pub struct Residence {
    pub id: String,
    pub tree_id: String,
    pub person_id: String,
    /// commune, écrite comme les autres lieux ; c'est elle que montre la carte
    pub place: String,
    /// rue et numéro ; vide si on ne connaît que la commune
    pub address: String,
    pub date: String,
    /// source citée sur la fiche de la même personne
    pub citation_id: Option<String>,
}

pub fn from_row(r: &Row) -> rusqlite::Result<Residence> {
    Ok(Residence {
        id: r.get("id")?,
        tree_id: r.get("tree_id")?,
        person_id: r.get("person_id")?,
        place: r.get("place")?,
        address: r.get("address")?,
        date: r.get("date")?,
        citation_id: r.get("citation_id")?,
    })
}

const MISSING: &str = "Indiquez au moins la commune ou l’adresse.";

pub fn insert(conn: &Connection, r: &Residence) -> Res<()> {
    let (place, address) = (r.place.trim(), r.address.trim());
    if place.is_empty() && address.is_empty() {
        return Err(MISSING.into());
    }
    conn.execute(
        "insert into residences (id, tree_id, person_id, place, address, date, citation_id) values (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
        params![r.id, r.tree_id, r.person_id, place, address, r.date.trim(), r.citation_id],
    )
    .map_err(err)?;
    Ok(())
}

pub fn update(conn: &Connection, id: &str, values: &Map<String, Value>) -> Res<()> {
    db::update_row(conn, "residences", id, values, &["place", "address", "date", "citation_id"], false)?;
    let empty: Option<bool> = conn
        .query_row("select trim(place) = '' and trim(address) = '' from residences where id = ?1", [id], |r| r.get(0))
        .optional()
        .map_err(err)?;
    match empty {
        None => Err("Ce lieu de vie n’existe plus.".into()),
        Some(true) => Err(MISSING.into()),
        Some(false) => Ok(()),
    }
}

pub fn remove(conn: &Connection, id: &str) -> Res<()> {
    conn.execute("delete from residences where id = ?1", [id]).map_err(err)?;
    Ok(())
}

pub fn load(conn: &Connection, tree_id: &str) -> Res<Vec<Residence>> {
    let mut st = conn.prepare("select * from residences where tree_id = ?1 order by rowid").map_err(err)?;
    let rows = st.query_map([tree_id], from_row).map_err(err)?;
    rows.collect::<rusqlite::Result<_>>().map_err(err)
}

/// Le même lieu à la même date, l'une des deux fiches pouvant en dire plus sur l'adresse.
fn same(a: &Residence, b: &Residence) -> bool {
    let near = |x: &str, y: &str| !matches!(merge_text(x, y), Merge::Differ);
    a.person_id == b.person_id && fold(&a.place) == fold(&b.place) && fold(&a.date) == fold(&b.date) && near(&a.address, &b.address)
}

/// Fait entrer les lieux de vie d'une sauvegarde ou d'un GEDCOM. `pid` et `cid` : personnes et
/// citations du fichier → celles de l'arbre. Un lieu déjà là est complété, jamais ajouté deux fois ;
/// ce qui diffère est gardé et signalé, ou remplacé avec `replace`. Renvoie le nombre d'ajouts.
pub fn import_into(
    conn: &Connection,
    tree_id: &str,
    list: &[Residence],
    pid: &HashMap<String, String>,
    cid: &HashMap<String, String>,
    replace: bool,
    diffs: &mut Vec<Difference>,
) -> Res<usize> {
    let here = load(conn, tree_id)?;
    let by_id: HashMap<&str, &Residence> = here.iter().map(|r| (r.id.as_str(), r)).collect();
    let mut by_person: HashMap<&str, Vec<&Residence>> = HashMap::new();
    for r in &here {
        by_person.entry(&r.person_id).or_default().push(r);
    }
    // l'identifiant d'abord : il reconnaît un lieu dont l'adresse ou la date a été corrigée depuis
    let mut used: HashSet<&str> = list.iter().filter_map(|r| by_id.get(r.id.as_str())).map(|r| r.id.as_str()).collect();
    let mut added = 0;
    for r in list {
        let Some(person) = pid.get(&r.person_id) else { continue };
        if r.place.trim().is_empty() && r.address.trim().is_empty() {
            continue;
        }
        let r = Residence {
            tree_id: tree_id.into(),
            person_id: person.clone(),
            citation_id: r.citation_id.as_ref().and_then(|c| cid.get(c).cloned()),
            ..r.clone()
        };
        let known = by_id.get(r.id.as_str()).copied().filter(|l| l.person_id == r.person_id);
        let known = known.or_else(|| by_person.get(person.as_str())?.iter().copied().find(|l| !used.contains(l.id.as_str()) && same(l, &r)));
        if let Some(l) = known {
            used.insert(&l.id);
            let mut v = Map::new();
            for (f, label, a, b) in [
                ("place", "Lieu de vie", &l.place, &r.place),
                ("address", "Adresse", &l.address, &r.address),
                ("date", "Date du lieu de vie", &l.date, &r.date),
            ] {
                let take = match merge_text(a, b) {
                    Merge::Same => false,
                    Merge::Take(_) => true,
                    Merge::Differ => {
                        let who: String = conn
                            .query_row("select trim(first_names || ' ' || coalesce(nullif(trim(birth_name), ''), last_name)) from persons where id = ?1", [person], |r| r.get(0))
                            .map_err(err)?;
                        diffs.push(Difference { person: who, field: label.into(), here: a.trim().into(), backup: b.trim().into() });
                        replace
                    }
                };
                if take {
                    v.insert(f.into(), b.trim().into());
                }
            }
            if l.citation_id.is_none() {
                if let Some(c) = &r.citation_id {
                    v.insert("citation_id".into(), c.clone().into());
                }
            }
            if !v.is_empty() {
                update(conn, &l.id, &v)?;
            }
            continue;
        }
        // l'identifiant est gardé tant qu'il est libre, pour être reconnu à la prochaine mise à jour
        let free = is_stable(&r.id)
            && !conn.query_row("select exists(select 1 from residences where id = ?1)", [&r.id], |x| x.get::<_, bool>(0)).map_err(err)?;
        insert(conn, &Residence { id: if free { r.id.clone() } else { new_id() }, ..r })?;
        added += 1;
    }
    Ok(added)
}

/// Fusion de deux fiches : la fiche gardée reçoit les lieux de l'autre, sauf ceux qu'elle a déjà.
pub fn merge(conn: &Connection, tree_id: &str, keep: &str, drop: &str) -> Res<()> {
    let all = load(conn, tree_id)?;
    for r in all.iter().filter(|r| r.person_id == drop) {
        let moved = Residence { person_id: keep.into(), ..r.clone() };
        match all.iter().find(|k| k.person_id == keep && same(k, &moved)) {
            Some(k) => {
                let mut v = Map::new();
                if let Merge::Take(a) = merge_text(&k.address, &r.address) {
                    v.insert("address".into(), a.into());
                }
                if let (None, Some(c)) = (&k.citation_id, &r.citation_id) {
                    v.insert("citation_id".into(), c.clone().into());
                }
                if !v.is_empty() {
                    update(conn, &k.id, &v)?;
                }
                remove(conn, &r.id)?;
            }
            None => {
                conn.execute("update residences set person_id = ?1 where id = ?2", [keep, &r.id]).map_err(err)?;
            }
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::Person;
    use crate::history::{self, Op};
    use crate::sources::{self, Citation, Source, SourceOp};
    use crate::{archive, merge, site, update};

    fn tree() -> (Connection, tempfile::TempDir, String) {
        let c = Connection::open_in_memory().unwrap();
        db::init(&c).unwrap();
        let t = db::create_tree(&c, "Test").unwrap().id;
        (c, tempfile::tempdir().unwrap(), t)
    }

    fn person(c: &Connection, t: &str, first: &str, birth: &str, death: &str) -> String {
        let p = Person { first_names: first.into(), last_name: "Rossi".into(), birth_date: birth.into(), death_date: death.into(), ..Default::default() };
        db::create_person(c, t, p).unwrap().id
    }

    fn home(person: &str, place: &str, address: &str, date: &str, cite: Option<&str>) -> Residence {
        Residence { person_id: person.into(), place: place.into(), address: address.into(), date: date.into(), citation_id: cite.map(String::from), ..Default::default() }
    }

    fn add(c: &mut Connection, t: &str, r: Residence) -> String {
        let done = history::apply_ops(c, t, "Ajout", "local", &[Op::AddResidence { residence: r }]).unwrap();
        done.results[0].as_str().unwrap().into()
    }

    fn cite(c: &Connection, t: &str, person: &str, kind: &str, event: &str) -> String {
        let sid = new_id();
        let source = Source { id: sid.clone(), title: format!("Source {kind} {event}"), kind: kind.into(), ..Default::default() };
        let citation = Citation { source_id: sid, person_id: person.into(), event: event.into(), page: "vue 2".into(), quality: "original".into(), ..Default::default() };
        sources::run_ops(c, t, &[SourceOp::CreateSource { source }, SourceOp::CreateCitation { citation }]).unwrap();
        sources::load(c, t).unwrap().citations.into_iter().find(|x| x.person_id == person && x.event == event).unwrap().id
    }

    /// commune, adresse, date et page de la source, triés
    fn seen(c: &Connection, t: &str) -> Vec<(String, String, String, String)> {
        let src = sources::load(c, t).unwrap();
        let page = |id: &Option<String>| src.citations.iter().find(|x| Some(&x.id) == id.as_ref()).map(|x| x.page.clone()).unwrap_or_default();
        let mut v: Vec<_> = load(c, t).unwrap().into_iter().map(|r| (r.place.clone(), r.address.clone(), r.date.clone(), page(&r.citation_id))).collect();
        v.sort();
        v
    }

    fn row(a: &str, b: &str, c: &str, d: &str) -> (String, String, String, String) {
        (a.into(), b.into(), c.into(), d.into())
    }

    #[test]
    fn plusieurs_lieux_annulables() {
        let (mut c, _d, t) = tree();
        let p = person(&c, &t, "Jean", "1860", "1917");
        assert!(history::apply_ops(&mut c, &t, "Vide", "local", &[Op::AddResidence { residence: home(&p, " ", "", "1911", None) }]).is_err());
        let a = add(&mut c, &t, home(&p, " Paris ", "12 rue Blanche", "1896", None));
        add(&mut c, &t, home(&p, "Neuilly", "", "1893", None));
        assert_eq!(seen(&c, &t), [row("Neuilly", "", "1893", ""), row("Paris", "12 rue Blanche", "1896", "")]);

        let mut v = Map::new();
        v.insert("place".into(), "".into());
        v.insert("address".into(), "".into());
        assert!(history::apply_ops(&mut c, &t, "Vidé", "local", &[Op::UpdateResidence { id: a.clone(), values: v }]).is_err());
        let gone = history::apply_ops(&mut c, &t, "Retrait", "local", &[Op::RemoveResidence { id: a }]).unwrap();
        assert_eq!(seen(&c, &t).len(), 1);
        history::undo(&mut c, &t, &[gone.change.unwrap().id], "Annuler").unwrap();
        // la personne supprimée puis reprise retrouve ses lieux
        let gone = history::apply_ops(&mut c, &t, "Suppression", "local", &[Op::DeletePerson { id: p }]).unwrap();
        assert!(seen(&c, &t).is_empty());
        history::undo(&mut c, &t, &[gone.change.unwrap().id], "Annuler").unwrap();
        assert_eq!(seen(&c, &t).len(), 2);
    }

    #[test]
    fn la_fusion_reunit_les_lieux() {
        let (mut c, _d, t) = tree();
        let (a, b) = (person(&c, &t, "Jean", "1860", ""), person(&c, &t, "Jean", "1860", ""));
        add(&mut c, &t, home(&a, "Paris", "", "1896", None));
        add(&mut c, &t, home(&b, "paris", "12 rue Blanche", "1896", None));
        add(&mut c, &t, home(&b, "Paris", "4 rue Mansart", "1905", None));
        merge::merge_persons(&c, &a, &b, &Default::default()).unwrap();
        assert_eq!(seen(&c, &t), [row("Paris", "12 rue Blanche", "1896", ""), row("Paris", "4 rue Mansart", "1905", "")]);
    }

    #[test]
    fn sauvegarde_gedcom_et_mise_a_jour_sans_doublon() {
        let (mut c, dir, t) = tree();
        let p = person(&c, &t, "Jean", "1860", "1917");
        let (naissance, recens) = (cite(&c, &t, &p, "etat-civil", "naissance"), cite(&c, &t, &p, "recensement", "recensement"));
        let a = add(&mut c, &t, home(&p, "Paris", "12 rue Blanche", "de 1896 à 1898", Some(&recens)));
        add(&mut c, &t, home(&p, "Neuilly (Seine)", "", "1893", Some(&naissance)));
        add(&mut c, &t, home(&p, "Neuilly (Seine)", "2 rue Ancelle", "1894", Some(&naissance)));
        let all = seen(&c, &t);
        assert!(all.iter().all(|r| r.3 == "vue 2"));
        let docs = dir.path().join("documents");
        let (zip, ged) = (dir.path().join("a.zip"), dir.path().join("a.ged"));
        archive::export_zip(&c, &docs, &t, &zip).unwrap();
        archive::export_gedcom(&c, &t, &ged).unwrap();
        let text = std::fs::read_to_string(&ged).unwrap();
        assert!(text.contains("1 RESI\r\n2 DATE FROM 1896 TO 1898\r\n2 PLAC Paris\r\n2 ADDR 12 rue Blanche\r\n2 SOUR @S"), "{text}");

        for file in [&zip, &ged] {
            let back = archive::import(&mut c, &docs, file).unwrap();
            assert_eq!(seen(&c, &back.id), all);
            assert_eq!(sources::load(&c, &back.id).unwrap().citations.len(), 2, "une source citée deux fois n'est pas doublée");
            for f in [&zip, &ged] {
                let s = update::update_tree(&c, &docs, &back.id, f, false, false).unwrap();
                assert_eq!((s.residences, s.citations, s.differences.len()), (0, 0, 0));
            }
            assert_eq!(seen(&c, &back.id), all);
        }

        // adresse corrigée ici : reconnue par son identifiant, gardée et signalée, ou remplacée sur demande
        let mut v = Map::new();
        v.insert("address".into(), "21 rue Mansart".into());
        update(&c, &a, &v).unwrap();
        let s = update::update_tree(&c, &docs, &t, &zip, false, false).unwrap();
        assert_eq!((s.residences, s.differences.len(), s.differences[0].field.as_str()), (0, 1, "Adresse"));
        assert_eq!(load(&c, &t).unwrap()[0].address, "21 rue Mansart");
        update::update_tree(&c, &docs, &t, &zip, true, false).unwrap();
        assert_eq!(seen(&c, &t), all);
    }

    #[test]
    fn gedcom_d_autres_logiciels() {
        let (mut c, dir, _t) = tree();
        let ged = dir.path().join("b.ged");
        let text = "0 HEAD\n0 @I1@ INDI\n1 NAME Jean /Rossi/\n\
            1 RESI\n2 DATE FROM 1901\n2 ADDR\n3 ADR1 5 rue Haute\n3 CITY Lyon\n3 CTRY France\n\
            1 RESI\n2 ADDR 3 place Neuve\n3 CONT 46000 Cahors\n2 SOUR Annuaire du Lot\n\
            1 RESI Figeac\n1 RESI Y\n0 TRLR\n";
        std::fs::write(&ged, text).unwrap();
        let back = archive::import(&mut c, dir.path(), &ged).unwrap();
        assert_eq!(seen(&c, &back.id), [row("", "3 place Neuve, 46000 Cahors", "", ""), row("", "Figeac", "", ""), row("Lyon, France", "5 rue Haute", "depuis 1901", "")]);
        assert_eq!(sources::load(&c, &back.id).unwrap().citations.len(), 1);
    }

    #[test]
    fn exports_sans_adresse_de_vivant() {
        let (mut c, _d, t) = tree();
        let vivant = person(&c, &t, "Anne", "1990", "");
        let recent = person(&c, &t, "Paul", "1930", "2015");
        let ancien = person(&c, &t, "Jean", "1860", "1917");
        let dit = cite(&c, &t, &ancien, "temoignage", "general");
        for r in [
            home(&vivant, "Lyon", "SECRET-A", "2020", None),
            home(&recent, "Cahors", "SECRET-B", "2010", None),
            home(&recent, "", "SECRET-C", "", None),
            home(&recent, "Figeac", "SECRET-D", "depuis 1920", None),
            home(&ancien, "Paris", "12 rue Blanche", "1896", None),
            home(&ancien, "Nice", "", "", None),
            home(&ancien, "Rome", "", "1900", Some(&dit)),
        ] {
            add(&mut c, &t, r);
        }
        let data = db::load_tree(&c, &t).unwrap();
        let src = sources::load(&c, &t).unwrap();
        let shown = |living| {
            let s = site::protect(&data, &src, &[], site::SiteOptions { living, include_documents: false }, 2026);
            s.tree.residences.into_iter().map(|r| (r.place, r.address)).collect::<Vec<_>>()
        };
        let kept = |v: &[(&str, &str)]| v.iter().map(|(a, b)| (a.to_string(), b.to_string())).collect::<Vec<_>>();
        assert_eq!(shown(site::Living::Nom), kept(&[("Cahors", ""), ("Figeac", ""), ("Paris", "12 rue Blanche"), ("Nice", ""), ("Rome", "")]));
        assert_eq!(shown(site::Living::Tout).len(), 7);

        let ged = |options: Value| {
            let dir = tempfile::tempdir().unwrap();
            let dest = dir.path().join("x.ged");
            crate::branch::export(&c, dir.path(), &t, &dest, &serde_json::from_value(options).unwrap(), "").unwrap();
            std::fs::read_to_string(dest).unwrap()
        };
        // par défaut, tout ce qui protège est coché
        let out = ged(serde_json::json!({ "scope": "tout", "format": "gedcom", "include_documents": false }));
        assert!(!out.contains("SECRET") && !out.contains("Rome") && out.contains("2 ADDR 12 rue Blanche"), "{out}");
        let out = ged(serde_json::json!({ "scope": "tout", "format": "gedcom", "include_documents": false, "living": "tout", "remove_testimony": false }));
        assert!(out.contains("SECRET-A") && out.contains("Rome"));
        // une branche n'emporte pas les lieux des autres
        let out = ged(serde_json::json!({ "person_id": ancien, "scope": "ancetres", "format": "gedcom", "include_documents": false, "living": "tout" }));
        assert!(out.contains("Paris") && !out.contains("Cahors"));
    }

    #[test]
    fn synchronises_meme_si_la_source_a_disparu() {
        let (mut c, dir, t) = tree();
        let p = person(&c, &t, "Jean", "1860", "1917");
        let src = cite(&c, &t, &p, "livre", "general");
        let link = crate::sync::share(&c, &dir.path().join("d1"), &t, dir.path(), "PC").unwrap();
        let folder = std::path::PathBuf::from(link.folder);
        let mut c2 = Connection::open_in_memory().unwrap();
        db::init(&c2).unwrap();
        let docs2 = dir.path().join("d2");
        crate::sync::join(&mut c2, &docs2, &folder, "Portable").unwrap();
        // l'autre ordinateur a retiré la source entre-temps
        sources::delete_citation(&c2, &src).unwrap();
        add(&mut c, &t, home(&p, "Paris", "12 rue Blanche", "1896", Some(&src)));
        crate::sync::send(&c, dir.path(), &t).unwrap();
        let inc = crate::sync::incoming(&mut c2, &docs2, &t).unwrap();
        crate::sync::receive(&mut c2, &docs2, &t, &inc.entries.iter().map(|e| e.uid.clone()).collect::<Vec<_>>()).unwrap();
        assert_eq!(seen(&c2, &t), [row("Paris", "12 rue Blanche", "1896", "")]);
    }
}
