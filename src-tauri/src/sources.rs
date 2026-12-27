//! Sources structurées : une source (registre, recensement, site…) décrite une seule fois,
//! citée sur autant de fiches qu'il faut, avec la page et la qualité de la preuve.
//!
//! Tables créées en `if not exists`, comme l'espace de travail.

use crate::db::{self, err, new_id, now, Res};
use rusqlite::{params, Connection, OptionalExtension, Row};
use serde::{Deserialize, Serialize};
use serde_json::Map;
use std::collections::HashMap;

const SCHEMA: &str = r#"
create table if not exists sources (
  id          text primary key,
  tree_id     text not null references trees (id) on delete cascade,
  title       text not null check (length(trim(title)) > 0),
  kind        text not null default 'autre'
              check (kind in ('etat-civil', 'paroisse', 'recensement', 'militaire', 'notaire', 'base', 'livre', 'temoignage', 'autre')),
  repository  text not null default '',
  cote        text not null default '',
  url         text not null default '',
  notes       text not null default '',
  created_at  text not null,
  updated_at  text not null
);
create index if not exists sources_tree_idx on sources (tree_id);

create table if not exists citations (
  id          text primary key,
  tree_id     text not null references trees (id) on delete cascade,
  source_id   text not null references sources (id) on delete cascade,
  person_id   text not null references persons (id) on delete cascade,
  document_id text references documents (id) on delete set null,
  event       text not null default 'general'
              check (event in ('general', 'naissance', 'bapteme', 'mariage', 'deces', 'inhumation', 'recensement', 'autre')),
  page        text not null default '',
  quality     text not null default 'copie'
              check (quality in ('original', 'copie', 'indirect', 'supposition')),
  extract     text not null default '',
  created_at  text not null,
  ai_reading  text not null default ''
              check (ai_reading in ('', 'a-verifier', 'verifiee'))
);
create index if not exists citations_tree_idx on citations (tree_id);
create index if not exists citations_person_idx on citations (person_id);
create index if not exists citations_source_idx on citations (source_id);
"#;

pub const KINDS: &[&str] = &["etat-civil", "paroisse", "recensement", "militaire", "notaire", "base", "livre", "temoignage", "autre"];
pub const EVENTS: &[&str] = &["general", "naissance", "bapteme", "mariage", "deces", "inhumation", "recensement", "autre"];
pub const QUALITIES: &[&str] = &["original", "copie", "indirect", "supposition"];
/// Lecture de l'acte par une IA : '' = lu par une personne, 'a-verifier' = lu par l'IA
/// et pas encore relu sur l'image, 'verifiee' = lu par l'IA puis relu mot à mot.
pub const AI_READINGS: &[&str] = &["", "a-verifier", "verifiee"];

pub fn init(conn: &Connection) -> Res<()> {
    conn.execute_batch(SCHEMA).map_err(err)?;
    // bases créées avant la colonne ai_reading
    let has: bool = conn
        .query_row("select count(*) from pragma_table_info('citations') where name = 'ai_reading'", [], |r| r.get::<_, i64>(0))
        .map_err(err)?
        > 0;
    if !has {
        conn.execute_batch(
            "alter table citations add column ai_reading text not null default ''
             check (ai_reading in ('', 'a-verifier', 'verifiee'));",
        )
        .map_err(err)?;
    }
    Ok(())
}

#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq)]
#[serde(default)]
pub struct Source {
    pub id: String,
    pub tree_id: String,
    pub title: String,
    pub kind: String,
    /// lieu de conservation : « Archives départementales du Lot »
    pub repository: String,
    pub cote: String,
    pub url: String,
    pub notes: String,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq)]
#[serde(default)]
pub struct Citation {
    pub id: String,
    pub tree_id: String,
    pub source_id: String,
    pub person_id: String,
    pub document_id: Option<String>,
    pub event: String,
    /// page, vue, numéro d'acte
    pub page: String,
    pub quality: String,
    /// ce que dit la source (transcription, résumé)
    pub extract: String,
    pub created_at: String,
    /// lecture par une IA (voir AI_READINGS) ; absent des anciennes sauvegardes
    pub ai_reading: String,
}

#[derive(Serialize, Deserialize, Clone, Debug, Default)]
#[serde(default)]
pub struct Sources {
    pub sources: Vec<Source>,
    pub citations: Vec<Citation>,
}

fn source_from(r: &Row) -> rusqlite::Result<Source> {
    Ok(Source {
        id: r.get("id")?,
        tree_id: r.get("tree_id")?,
        title: r.get("title")?,
        kind: r.get("kind")?,
        repository: r.get("repository")?,
        cote: r.get("cote")?,
        url: r.get("url")?,
        notes: r.get("notes")?,
        created_at: r.get("created_at")?,
        updated_at: r.get("updated_at")?,
    })
}

fn citation_from(r: &Row) -> rusqlite::Result<Citation> {
    Ok(Citation {
        id: r.get("id")?,
        tree_id: r.get("tree_id")?,
        source_id: r.get("source_id")?,
        person_id: r.get("person_id")?,
        document_id: r.get("document_id")?,
        event: r.get("event")?,
        page: r.get("page")?,
        quality: r.get("quality")?,
        extract: r.get("extract")?,
        created_at: r.get("created_at")?,
        ai_reading: r.get("ai_reading")?,
    })
}

fn rows<T>(conn: &Connection, sql: &str, tree_id: &str, f: fn(&Row) -> rusqlite::Result<T>) -> Res<Vec<T>> {
    let mut stmt = conn.prepare(sql).map_err(err)?;
    let it = stmt.query_map([tree_id], f).map_err(err)?;
    it.collect::<rusqlite::Result<Vec<T>>>().map_err(err)
}

pub fn load(conn: &Connection, tree_id: &str) -> Res<Sources> {
    Ok(Sources {
        sources: rows(conn, "select * from sources where tree_id = ?1 order by title collate nocase", tree_id, source_from)?,
        citations: rows(conn, "select * from citations where tree_id = ?1 order by created_at", tree_id, citation_from)?,
    })
}

fn check_in(value: &str, allowed: &[&str], what: &str) -> Res<()> {
    if allowed.contains(&value) {
        Ok(())
    } else {
        Err(format!("{what} inconnu : {value}"))
    }
}

fn tree_of(conn: &Connection, table: &str, id: &str) -> Res<Option<String>> {
    conn.query_row(&format!("select tree_id from {table} where id = ?1"), [id], |r| r.get(0))
        .optional()
        .map_err(err)
}

// ---------------------------------------------------------------------
// Sources
// ---------------------------------------------------------------------

pub fn insert_source(conn: &Connection, s: &Source) -> Res<()> {
    if s.title.trim().is_empty() {
        return Err("Donnez un titre à la source.".into());
    }
    check_in(&s.kind, KINDS, "Type de source")?;
    conn.execute(
        "insert into sources (id, tree_id, title, kind, repository, cote, url, notes, created_at, updated_at)
         values (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)",
        params![s.id, s.tree_id, s.title.trim(), s.kind, s.repository, s.cote, s.url, s.notes, s.created_at, s.updated_at],
    )
    .map_err(err)?;
    Ok(())
}

pub fn create_source(conn: &Connection, tree_id: &str, input: Source) -> Res<Source> {
    let ts = now();
    let s = Source {
        id: if input.id.is_empty() { new_id() } else { input.id.clone() },
        tree_id: tree_id.into(),
        title: input.title.trim().into(),
        kind: if input.kind.is_empty() { "autre".into() } else { input.kind.clone() },
        created_at: ts.clone(),
        updated_at: ts,
        ..input
    };
    insert_source(conn, &s)?;
    Ok(s)
}

pub fn update_source(conn: &Connection, id: &str, values: &Map<String, serde_json::Value>) -> Res<()> {
    if let Some(k) = values.get("kind").and_then(|v| v.as_str()) {
        check_in(k, KINDS, "Type de source")?;
    }
    if values.get("title").and_then(|v| v.as_str()).is_some_and(|t| t.trim().is_empty()) {
        return Err("Donnez un titre à la source.".into());
    }
    db::update_row(conn, "sources", id, values, &["title", "kind", "repository", "cote", "url", "notes"], true)
}

/// Supprime la source et toutes ses citations.
pub fn delete_source(conn: &Connection, id: &str) -> Res<()> {
    conn.execute("delete from sources where id = ?1", [id]).map_err(err)?;
    Ok(())
}

// ---------------------------------------------------------------------
// Citations
// ---------------------------------------------------------------------

pub fn insert_citation(conn: &Connection, c: &Citation) -> Res<()> {
    check_in(&c.event, EVENTS, "Événement")?;
    check_in(&c.quality, QUALITIES, "Qualité de la preuve")?;
    check_in(&c.ai_reading, AI_READINGS, "Lecture par l’IA")?;
    conn.execute(
        "insert into citations (id, tree_id, source_id, person_id, document_id, event, page, quality, extract, created_at, ai_reading)
         values (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)",
        params![c.id, c.tree_id, c.source_id, c.person_id, c.document_id, c.event, c.page, c.quality, c.extract, c.created_at, c.ai_reading],
    )
    .map_err(err)?;
    Ok(())
}

pub fn create_citation(conn: &Connection, input: Citation) -> Res<Citation> {
    let tree = tree_of(conn, "sources", &input.source_id)?.ok_or("Cette source n’existe plus.")?;
    if tree_of(conn, "persons", &input.person_id)?.as_deref() != Some(tree.as_str()) {
        return Err("Cette personne n’est pas dans le même arbre que la source.".into());
    }
    if let Some(d) = &input.document_id {
        if tree_of(conn, "documents", d)?.as_deref() != Some(tree.as_str()) {
            return Err("Ce document n’est pas dans le même arbre que la source.".into());
        }
    }
    let c = Citation {
        id: if input.id.is_empty() { new_id() } else { input.id.clone() },
        tree_id: tree,
        event: if input.event.is_empty() { "general".into() } else { input.event.clone() },
        quality: if input.quality.is_empty() { "copie".into() } else { input.quality.clone() },
        created_at: now(),
        ..input
    };
    insert_citation(conn, &c)?;
    Ok(c)
}

pub fn update_citation(conn: &Connection, id: &str, values: &Map<String, serde_json::Value>) -> Res<()> {
    if let Some(v) = values.get("event").and_then(|v| v.as_str()) {
        check_in(v, EVENTS, "Événement")?;
    }
    if let Some(v) = values.get("quality").and_then(|v| v.as_str()) {
        check_in(v, QUALITIES, "Qualité de la preuve")?;
    }
    if let Some(v) = values.get("ai_reading").and_then(|v| v.as_str()) {
        check_in(v, AI_READINGS, "Lecture par l’IA")?;
    }
    if let Some(s) = values.get("source_id").and_then(|v| v.as_str()) {
        let mine: Option<String> = conn
            .query_row("select tree_id from citations where id = ?1", [id], |r| r.get(0))
            .optional()
            .map_err(err)?;
        if tree_of(conn, "sources", s)? != mine {
            return Err("Cette source n’est pas dans le même arbre.".into());
        }
    }
    db::update_row(conn, "citations", id, values, &["source_id", "document_id", "event", "page", "quality", "extract", "ai_reading"], false)
}

pub fn delete_citation(conn: &Connection, id: &str) -> Res<()> {
    conn.execute("delete from citations where id = ?1", [id]).map_err(err)?;
    Ok(())
}

// ---------------------------------------------------------------------
// Lots d'opérations (aperçu puis enregistrement dans l'historique)
// ---------------------------------------------------------------------

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(tag = "op", rename_all = "snake_case")]
pub enum SourceOp {
    /// `source.id` peut être fourni pour la citer dans la même série d'opérations
    CreateSource { source: Source },
    UpdateSource { id: String, values: Map<String, serde_json::Value> },
    DeleteSource { id: String },
    CreateCitation { citation: Citation },
    UpdateCitation { id: String, values: Map<String, serde_json::Value> },
    DeleteCitation { id: String },
}

fn check_tree(conn: &Connection, table: &str, id: &str, tree_id: &str) -> Res<()> {
    match tree_of(conn, table, id)? {
        Some(t) if t == tree_id => Ok(()),
        Some(_) => Err("Cet élément appartient à un autre arbre.".into()),
        None => Err(if table == "sources" { "Cette source n’existe plus." } else { "Cette citation n’existe plus." }.into()),
    }
}

/// Exécute les opérations dans l'ordre ; renvoie l'identifiant créé par chacune (ou null).
pub fn run_ops(conn: &Connection, tree_id: &str, ops: &[SourceOp]) -> Res<Vec<serde_json::Value>> {
    let mut out = Vec::new();
    for op in ops {
        let created = match op {
            SourceOp::CreateSource { source } => Some(create_source(conn, tree_id, source.clone())?.id),
            SourceOp::UpdateSource { id, values } => {
                check_tree(conn, "sources", id, tree_id)?;
                update_source(conn, id, values)?;
                None
            }
            SourceOp::DeleteSource { id } => {
                check_tree(conn, "sources", id, tree_id)?;
                delete_source(conn, id)?;
                None
            }
            SourceOp::CreateCitation { citation } => {
                check_tree(conn, "sources", &citation.source_id, tree_id)?;
                Some(create_citation(conn, citation.clone())?.id)
            }
            SourceOp::UpdateCitation { id, values } => {
                check_tree(conn, "citations", id, tree_id)?;
                update_citation(conn, id, values)?;
                None
            }
            SourceOp::DeleteCitation { id } => {
                check_tree(conn, "citations", id, tree_id)?;
                delete_citation(conn, id)?;
                None
            }
        };
        out.push(created.map(serde_json::Value::from).unwrap_or(serde_json::Value::Null));
    }
    Ok(out)
}

// ---------------------------------------------------------------------
// Sauvegarde .zip
// ---------------------------------------------------------------------

/// Renvoie les citations de la sauvegarde → celles de l'arbre.
pub fn import_into(
    conn: &Connection,
    tree_id: &str,
    data: &Sources,
    pid: &HashMap<String, String>,
    did: &HashMap<String, String>,
) -> Res<HashMap<String, String>> {
    let mut cid = HashMap::new();
    let sid: HashMap<String, String> = data.sources.iter().map(|s| (s.id.clone(), new_id())).collect();
    for s in &data.sources {
        insert_source(conn, &Source { id: sid[&s.id].clone(), tree_id: tree_id.into(), ..s.clone() })?;
    }
    for c in &data.citations {
        let (Some(s), Some(p)) = (sid.get(&c.source_id), pid.get(&c.person_id)) else { continue };
        let doc = c.document_id.as_ref().and_then(|d| did.get(d)).cloned();
        let doc = match doc {
            Some(d) if tree_of(conn, "documents", &d)?.is_some() => Some(d),
            _ => None,
        };
        let id = new_id();
        cid.insert(c.id.clone(), id.clone());
        insert_citation(conn, &Citation { id, tree_id: tree_id.into(), source_id: s.clone(), person_id: p.clone(), document_id: doc, ..c.clone() })?;
    }
    Ok(cid)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::{create_person, create_tree, init, Person};

    #[test]
    fn source_citee_puis_annulee() {
        let mut c = Connection::open_in_memory().unwrap();
        init(&c).unwrap();
        let t = create_tree(&c, "Test").unwrap().id;
        let p = create_person(&c, &t, Person { first_names: "Jean".into(), ..Default::default() }).unwrap().id;
        let sid = new_id();
        let ops = vec![
            SourceOp::CreateSource { source: Source { id: sid.clone(), title: "État civil de Cardaillac".into(), kind: "etat-civil".into(), cote: "4 E 870".into(), ..Default::default() } },
            SourceOp::CreateCitation { citation: Citation { source_id: sid.clone(), person_id: p.clone(), event: "naissance".into(), page: "acte n° 13".into(), quality: "original".into(), ..Default::default() } },
        ];
        // l'aperçu ne change rien
        let rows = crate::history::preview(&mut c, |c| run_ops(c, &t, &ops)).unwrap().1;
        assert_eq!(rows.len(), 2);
        assert!(load(&c, &t).unwrap().sources.is_empty());
        // l'enregistrement crée une entrée d'historique annulable
        let (_, change) = crate::history::record(&mut c, "Source", "local", |c| run_ops(c, &t, &ops)).unwrap();
        let data = load(&c, &t).unwrap();
        assert_eq!(data.citations[0].page, "acte n° 13");
        crate::history::undo(&mut c, &t, &[change.unwrap().id], "Annuler").unwrap();
        assert!(load(&c, &t).unwrap().sources.is_empty());
        // valeurs refusées
        let bad = vec![SourceOp::CreateSource { source: Source { title: " ".into(), ..Default::default() } }];
        assert!(run_ops(&c, &t, &bad).is_err());
    }

    #[test]
    fn sources_dans_la_sauvegarde() {
        let mut c = Connection::open_in_memory().unwrap();
        init(&c).unwrap();
        let t = create_tree(&c, "Test").unwrap().id;
        let p = create_person(&c, &t, Person { first_names: "Jean".into(), ..Default::default() }).unwrap().id;
        let s = create_source(&c, &t, Source { title: "Recensement 1936".into(), kind: "recensement".into(), ..Default::default() }).unwrap();
        create_citation(&c, Citation { source_id: s.id.clone(), person_id: p, page: "vue 4".into(), ai_reading: "a-verifier".into(), ..Default::default() }).unwrap();
        let dir = tempfile::tempdir().unwrap();
        let zip = dir.path().join("arbre.zip");
        crate::archive::export_zip(&c, dir.path(), &t, &zip).unwrap();
        let t2 = crate::archive::import(&mut c, dir.path(), &zip).unwrap().id;
        let data = load(&c, &t2).unwrap();
        assert_eq!(data.sources[0].title, "Recensement 1936");
        assert_eq!(data.citations[0].page, "vue 4");
        assert_eq!(data.citations[0].quality, "copie");
        assert_eq!(data.citations[0].ai_reading, "a-verifier");
        assert_ne!(data.sources[0].id, s.id);
    }

    #[test]
    fn lecture_par_l_ia() {
        let c = Connection::open_in_memory().unwrap();
        init(&c).unwrap();
        let t = create_tree(&c, "Test").unwrap().id;
        let p = create_person(&c, &t, Person { first_names: "Jean".into(), ..Default::default() }).unwrap().id;
        let s = create_source(&c, &t, Source { title: "Naissances 1888".into(), ..Default::default() }).unwrap();
        let cit = create_citation(&c, Citation { source_id: s.id.clone(), person_id: p.clone(), ..Default::default() }).unwrap();
        assert_eq!(cit.ai_reading, "", "par défaut, lu par une personne");
        let set = |v: &str| {
            let mut m = Map::new();
            m.insert("ai_reading".into(), v.into());
            run_ops(&c, &t, &[SourceOp::UpdateCitation { id: cit.id.clone(), values: m }])
        };
        set("a-verifier").unwrap();
        assert_eq!(load(&c, &t).unwrap().citations[0].ai_reading, "a-verifier");
        set("verifiee").unwrap();
        assert!(set("peut-etre").is_err());
        assert_eq!(load(&c, &t).unwrap().citations[0].ai_reading, "verifiee");
    }

    #[test]
    fn colonne_ajoutee_aux_anciennes_bases() {
        let c = Connection::open_in_memory().unwrap();
        init(&c).unwrap();
        let t = create_tree(&c, "Test").unwrap().id;
        let p = create_person(&c, &t, Person { first_names: "Jean".into(), ..Default::default() }).unwrap().id;
        let s = create_source(&c, &t, Source { title: "Naissances 1888".into(), ..Default::default() }).unwrap();
        create_citation(&c, Citation { source_id: s.id.clone(), person_id: p, ..Default::default() }).unwrap();
        // base d'avant : sans la colonne
        c.execute_batch(
            "drop trigger temp.h_citations_i; drop trigger temp.h_citations_u; drop trigger temp.h_citations_d;
             alter table citations drop column ai_reading;",
        )
        .unwrap();
        super::init(&c).unwrap();
        super::init(&c).unwrap();
        assert_eq!(load(&c, &t).unwrap().citations[0].ai_reading, "");
    }
}
