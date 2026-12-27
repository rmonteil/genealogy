//! Base SQLite locale : arbres, personnes, liens, unions et documents.
//!
//! Les dates restent du texte libre (« vers 1850 », « 12/03/1921 ») comme
//! dans la version précédente : la généalogie est souvent approximative.

use rusqlite::{params, types::Value, Connection, OptionalExtension, Row};
use serde::{Deserialize, Serialize};
use serde_json::Map;

pub type Res<T> = Result<T, String>;

pub fn err<E: std::fmt::Display>(e: E) -> String {
    e.to_string()
}

pub fn new_id() -> String {
    uuid::Uuid::new_v4().to_string()
}

/// Horodatage UTC au format ISO 8601 (ex. 2026-12-20T20:13:01.123Z).
pub fn now() -> String {
    let d = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap_or_default();
    let secs = d.as_secs() as i64;
    let (days, rem) = (secs.div_euclid(86_400), secs.rem_euclid(86_400));
    // conversion jours → date civile (algorithme de Howard Hinnant)
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let day = doy - (153 * mp + 2) / 5 + 1;
    let month = if mp < 10 { mp + 3 } else { mp - 9 };
    let year = yoe + era * 400 + if month <= 2 { 1 } else { 0 };
    format!(
        "{year:04}-{month:02}-{day:02}T{:02}:{:02}:{:02}.{:03}Z",
        rem / 3600,
        rem % 3600 / 60,
        rem % 60,
        d.subsec_millis()
    )
}

const SCHEMA_V1: &str = r#"
create table trees (
  id             text primary key,
  name           text not null check (length(trim(name)) > 0),
  root_person_id text,
  created_at     text not null
);

create table persons (
  id           text primary key,
  tree_id      text not null references trees (id) on delete cascade,
  first_names  text not null default '',
  last_name    text not null default '',
  birth_name   text not null default '',
  sex          text not null default 'U' check (sex in ('F', 'M', 'U')),
  birth_date   text not null default '',
  birth_place  text not null default '',
  death_date   text not null default '',
  death_place  text not null default '',
  is_deceased  integer not null default 0,
  occupation   text not null default '',
  notes        text not null default '',
  photo_document_id text,
  created_at   text not null,
  updated_at   text not null
);
create index persons_tree_idx on persons (tree_id);

create table parent_links (
  tree_id   text not null references trees (id) on delete cascade,
  parent_id text not null references persons (id) on delete cascade,
  child_id  text not null references persons (id) on delete cascade,
  primary key (parent_id, child_id),
  check (parent_id <> child_id)
);
create index parent_links_tree_idx on parent_links (tree_id);
create index parent_links_child_idx on parent_links (child_id);

create table unions (
  id         text primary key,
  tree_id    text not null references trees (id) on delete cascade,
  person1_id text not null references persons (id) on delete cascade,
  person2_id text not null references persons (id) on delete cascade,
  kind       text not null default 'mariage' check (kind in ('mariage', 'pacs', 'union', 'autre')),
  date       text not null default '',
  place      text not null default '',
  ended      integer not null default 0,
  check (person1_id <> person2_id)
);
create index unions_tree_idx on unions (tree_id);

create table documents (
  id           text primary key,
  tree_id      text not null references trees (id) on delete cascade,
  title        text not null default '',
  kind         text not null default 'autre' check (kind in ('photo', 'acte', 'texte', 'autre')),
  description  text not null default '',
  doc_date     text not null default '',
  storage_path text not null unique,
  mime_type    text not null default '',
  size_bytes   integer not null default 0,
  created_at   text not null
);
create index documents_tree_idx on documents (tree_id);

create table document_persons (
  tree_id     text not null references trees (id) on delete cascade,
  document_id text not null references documents (id) on delete cascade,
  person_id   text not null references persons (id) on delete cascade,
  primary key (document_id, person_id)
);
create index document_persons_person_idx on document_persons (person_id);
"#;

/// v2 : lien vers la page Wikipédia des personnes connues.
const SCHEMA_V2: &str = "alter table persons add column wikipedia_url text not null default '';";

/// Ouvre (ou crée) la base et applique les migrations.
pub fn open(path: &std::path::Path) -> Res<Connection> {
    let conn = Connection::open(path).map_err(err)?;
    init(&conn)?;
    Ok(conn)
}

pub fn init(conn: &Connection) -> Res<()> {
    conn.execute_batch("pragma foreign_keys = on; pragma journal_mode = wal;")
        .map_err(err)?;
    let version: i64 = conn.query_row("pragma user_version", [], |r| r.get(0)).map_err(err)?;
    if version < 1 {
        conn.execute_batch(&format!("begin; {SCHEMA_V1} pragma user_version = 1; commit;"))
            .map_err(err)?;
    }
    if version < 2 {
        conn.execute_batch(&format!("begin; {SCHEMA_V2} pragma user_version = 2; commit;"))
            .map_err(err)?;
    }
    crate::workspace::init(conn)?;
    crate::leads::init(conn)?;
    crate::places::init(conn)?;
    crate::sources::init(conn)?;
    crate::sync::init(conn)?;
    crate::reading::init(conn)?;
    crate::research::init(conn)?;
    crate::highlights::init(conn)?;
    crate::residences::init(conn)?;
    crate::identity::init(conn)?;
    crate::personal_notes::init(conn)?;
    // en dernier : l'historique suit les tables créées ci-dessus
    crate::history::init(conn)?;
    Ok(())
}

/// Nettoie un lien Wikipédia saisi à la main : ajoute `https://` s'il manque et refuse
/// tout ce qui n'est pas une page de wikipedia.org. Une chaîne vide efface le lien.
pub fn normalize_wikipedia_url(raw: &str) -> Res<String> {
    let s = raw.trim();
    if s.is_empty() {
        return Ok(String::new());
    }
    let refused = || "Le lien doit être une page de Wikipédia, par exemple https://fr.wikipedia.org/wiki/Victor_Hugo".to_string();
    let lower = s.to_ascii_lowercase();
    let rest = if lower.starts_with("https://") {
        &s[8..]
    } else if lower.starts_with("http://") {
        &s[7..]
    } else if s.contains("://") {
        return Err(refused());
    } else {
        s
    };
    // « Victor Hugo » collé depuis un titre : Wikipédia met des soulignés à la place des espaces
    let rest = &rest.replace(' ', "_");
    let end = rest.find(['/', '?', '#']).unwrap_or(rest.len());
    let host = rest[..end].to_ascii_lowercase();
    let host_ok = !host.is_empty()
        && host.chars().all(|c| c.is_ascii_alphanumeric() || c == '.' || c == '-')
        && (host == "wikipedia.org" || host.ends_with(".wikipedia.org"));
    if !host_ok || rest.chars().any(|c| c.is_whitespace() || c.is_control()) {
        return Err(refused());
    }
    Ok(format!("https://{host}{}", &rest[end..]))
}

// ---------------------------------------------------------------------
// Types échangés avec l'interface (mêmes noms de champs que src/lib/types.ts)
// ---------------------------------------------------------------------

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct Tree {
    pub id: String,
    pub name: String,
    pub root_person_id: Option<String>,
    pub created_at: String,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct TreeSummary {
    #[serde(flatten)]
    pub tree: Tree,
    pub person_count: i64,
}

#[derive(Serialize, Deserialize, Clone, Debug, Default)]
#[serde(default)]
pub struct Person {
    pub id: String,
    pub tree_id: String,
    pub first_names: String,
    pub last_name: String,
    pub birth_name: String,
    pub sex: String,
    pub birth_date: String,
    pub birth_place: String,
    pub death_date: String,
    pub death_place: String,
    pub is_deceased: bool,
    pub occupation: String,
    pub notes: String,
    pub photo_document_id: Option<String>,
    /// Page Wikipédia (personnes connues), vide sinon.
    pub wikipedia_url: String,
}

impl Person {
    /// Nom montré partout : le nom de naissance, sinon le nom de famille (familyName dans family.ts).
    pub fn family_name(&self) -> &str {
        match self.birth_name.trim() {
            "" => self.last_name.trim(),
            birth => birth,
        }
    }
}

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct ParentLink {
    pub tree_id: String,
    pub parent_id: String,
    pub child_id: String,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct Union {
    pub id: String,
    pub tree_id: String,
    pub person1_id: String,
    pub person2_id: String,
    pub kind: String,
    pub date: String,
    pub place: String,
    pub ended: bool,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct Document {
    pub id: String,
    pub tree_id: String,
    pub title: String,
    pub kind: String,
    pub description: String,
    pub doc_date: String,
    pub storage_path: String,
    pub mime_type: String,
    pub size_bytes: i64,
    pub created_at: String,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct DocumentPerson {
    pub tree_id: String,
    pub document_id: String,
    pub person_id: String,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct TreeData {
    pub tree: Tree,
    pub persons: Vec<Person>,
    #[serde(rename = "parentLinks")]
    pub parent_links: Vec<ParentLink>,
    pub unions: Vec<Union>,
    pub documents: Vec<Document>,
    #[serde(rename = "documentPersons")]
    pub document_persons: Vec<DocumentPerson>,
    /// personnes remarquables choisies à la main ; absentes des anciennes sauvegardes
    #[serde(default)]
    pub highlights: Vec<crate::highlights::Highlight>,
    /// lieux de vie ; absents des anciennes sauvegardes
    #[serde(default)]
    pub residences: Vec<crate::residences::Residence>,
}

fn tree_from(r: &Row) -> rusqlite::Result<Tree> {
    Ok(Tree {
        id: r.get("id")?,
        name: r.get("name")?,
        root_person_id: r.get("root_person_id")?,
        created_at: r.get("created_at")?,
    })
}

fn person_from(r: &Row) -> rusqlite::Result<Person> {
    Ok(Person {
        id: r.get("id")?,
        tree_id: r.get("tree_id")?,
        first_names: r.get("first_names")?,
        last_name: r.get("last_name")?,
        birth_name: r.get("birth_name")?,
        sex: r.get("sex")?,
        birth_date: r.get("birth_date")?,
        birth_place: r.get("birth_place")?,
        death_date: r.get("death_date")?,
        death_place: r.get("death_place")?,
        is_deceased: r.get("is_deceased")?,
        occupation: r.get("occupation")?,
        notes: r.get("notes")?,
        photo_document_id: r.get("photo_document_id")?,
        wikipedia_url: r.get("wikipedia_url")?,
    })
}

fn union_from(r: &Row) -> rusqlite::Result<Union> {
    Ok(Union {
        id: r.get("id")?,
        tree_id: r.get("tree_id")?,
        person1_id: r.get("person1_id")?,
        person2_id: r.get("person2_id")?,
        kind: r.get("kind")?,
        date: r.get("date")?,
        place: r.get("place")?,
        ended: r.get("ended")?,
    })
}

fn document_from(r: &Row) -> rusqlite::Result<Document> {
    Ok(Document {
        id: r.get("id")?,
        tree_id: r.get("tree_id")?,
        title: r.get("title")?,
        kind: r.get("kind")?,
        description: r.get("description")?,
        doc_date: r.get("doc_date")?,
        storage_path: r.get("storage_path")?,
        mime_type: r.get("mime_type")?,
        size_bytes: r.get("size_bytes")?,
        created_at: r.get("created_at")?,
    })
}

fn all<T>(conn: &Connection, sql: &str, tree_id: &str, f: fn(&Row) -> rusqlite::Result<T>) -> Res<Vec<T>> {
    let mut stmt = conn.prepare(sql).map_err(err)?;
    let rows = stmt.query_map([tree_id], f).map_err(err)?;
    rows.collect::<rusqlite::Result<Vec<T>>>().map_err(err)
}

// ---------------------------------------------------------------------
// Arbres
// ---------------------------------------------------------------------

pub fn list_trees(conn: &Connection) -> Res<Vec<TreeSummary>> {
    let mut stmt = conn
        .prepare("select t.*, (select count(*) from persons p where p.tree_id = t.id) as n from trees t order by t.created_at")
        .map_err(err)?;
    let rows = stmt
        .query_map([], |r| {
            Ok(TreeSummary {
                tree: tree_from(r)?,
                person_count: r.get("n")?,
            })
        })
        .map_err(err)?;
    rows.collect::<rusqlite::Result<Vec<_>>>().map_err(err)
}

pub fn create_tree(conn: &Connection, name: &str) -> Res<Tree> {
    let name = name.trim();
    if name.is_empty() {
        return Err("Le nom de l’arbre est vide.".into());
    }
    let t = Tree {
        id: new_id(),
        name: name.into(),
        root_person_id: None,
        created_at: now(),
    };
    conn.execute(
        "insert into trees (id, name, created_at) values (?1, ?2, ?3)",
        params![t.id, t.name, t.created_at],
    )
    .map_err(err)?;
    Ok(t)
}

pub fn rename_tree(conn: &Connection, id: &str, name: &str) -> Res<()> {
    if name.trim().is_empty() {
        return Err("Le nom de l’arbre est vide.".into());
    }
    conn.execute("update trees set name = ?2 where id = ?1", params![id, name.trim()])
        .map_err(err)?;
    Ok(())
}

pub fn set_root_person(conn: &Connection, tree_id: &str, person_id: Option<&str>) -> Res<()> {
    conn.execute("update trees set root_person_id = ?2 where id = ?1", params![tree_id, person_id])
        .map_err(err)?;
    Ok(())
}

/// Supprime l'arbre et renvoie les chemins des fichiers à effacer.
pub fn delete_tree(conn: &Connection, id: &str) -> Res<Vec<String>> {
    let paths = all(conn, "select * from documents where tree_id = ?1", id, document_from)?
        .into_iter()
        .map(|d| d.storage_path)
        .collect();
    conn.execute("delete from trees where id = ?1", [id]).map_err(err)?;
    Ok(paths)
}

pub fn load_tree(conn: &Connection, tree_id: &str) -> Res<TreeData> {
    let tree = conn
        .query_row("select * from trees where id = ?1", [tree_id], tree_from)
        .optional()
        .map_err(err)?
        .ok_or("Cet arbre n’existe pas.")?;
    Ok(TreeData {
        tree,
        persons: all(conn, "select * from persons where tree_id = ?1", tree_id, person_from)?,
        parent_links: all(conn, "select * from parent_links where tree_id = ?1", tree_id, |r| {
            Ok(ParentLink {
                tree_id: r.get(0)?,
                parent_id: r.get(1)?,
                child_id: r.get(2)?,
            })
        })?,
        unions: all(conn, "select * from unions where tree_id = ?1", tree_id, union_from)?,
        documents: all(
            conn,
            "select * from documents where tree_id = ?1 order by created_at desc",
            tree_id,
            document_from,
        )?,
        document_persons: all(conn, "select * from document_persons where tree_id = ?1", tree_id, |r| {
            Ok(DocumentPerson {
                tree_id: r.get(0)?,
                document_id: r.get(1)?,
                person_id: r.get(2)?,
            })
        })?,
        highlights: all(conn, "select * from highlights where tree_id = ?1", tree_id, crate::highlights::from_row)?,
        residences: crate::residences::load(conn, tree_id)?,
    })
}

// ---------------------------------------------------------------------
// Mise à jour partielle générique : seules les colonnes autorisées passent.
// ---------------------------------------------------------------------

fn json_to_sql(v: &serde_json::Value) -> Res<Value> {
    Ok(match v {
        serde_json::Value::Null => Value::Null,
        serde_json::Value::Bool(b) => Value::Integer(*b as i64),
        serde_json::Value::Number(n) => n.as_i64().map(Value::Integer).ok_or("nombre invalide")?,
        serde_json::Value::String(s) => Value::Text(s.clone()),
        _ => return Err("valeur invalide".into()),
    })
}

pub fn update_row(conn: &Connection, table: &str, id: &str, values: &Map<String, serde_json::Value>, allowed: &[&str], touch: bool) -> Res<()> {
    let mut sets = Vec::new();
    let mut args: Vec<Value> = Vec::new();
    for (k, v) in values {
        if !allowed.contains(&k.as_str()) {
            continue; // id, tree_id… ne se modifient pas
        }
        args.push(json_to_sql(v)?);
        sets.push(format!("{k} = ?{}", args.len()));
    }
    if touch {
        args.push(Value::Text(now()));
        sets.push(format!("updated_at = ?{}", args.len()));
    }
    if sets.is_empty() {
        return Ok(());
    }
    args.push(Value::Text(id.into()));
    let sql = format!("update {table} set {} where id = ?{}", sets.join(", "), args.len());
    conn.execute(&sql, rusqlite::params_from_iter(args)).map_err(err)?;
    Ok(())
}

// ---------------------------------------------------------------------
// Personnes et liens
// ---------------------------------------------------------------------

pub const PERSON_FIELDS: &[&str] = &[
    "first_names",
    "last_name",
    "birth_name",
    "sex",
    "birth_date",
    "birth_place",
    "death_date",
    "death_place",
    "is_deceased",
    "occupation",
    "notes",
    "photo_document_id",
    "wikipedia_url",
];

pub fn insert_person(conn: &Connection, p: &Person) -> Res<()> {
    let ts = now();
    conn.execute(
        "insert into persons (id, tree_id, first_names, last_name, birth_name, sex, birth_date, birth_place,
           death_date, death_place, is_deceased, occupation, notes, photo_document_id, wikipedia_url, created_at, updated_at)
         values (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?16)",
        params![
            p.id,
            p.tree_id,
            p.first_names,
            p.last_name,
            p.birth_name,
            if p.sex.is_empty() { "U" } else { &p.sex },
            p.birth_date,
            p.birth_place,
            p.death_date,
            p.death_place,
            p.is_deceased,
            p.occupation,
            p.notes,
            p.photo_document_id,
            // à l'import, un lien invalide est simplement oublié
            normalize_wikipedia_url(&p.wikipedia_url).unwrap_or_default(),
            ts
        ],
    )
    .map_err(err)?;
    Ok(())
}

pub fn create_person(conn: &Connection, tree_id: &str, input: Person) -> Res<Person> {
    let p = Person {
        id: new_id(),
        tree_id: tree_id.into(),
        wikipedia_url: normalize_wikipedia_url(&input.wikipedia_url)?,
        ..input
    };
    insert_person(conn, &p)?;
    Ok(p)
}

pub fn update_person(conn: &Connection, id: &str, values: &Map<String, serde_json::Value>) -> Res<()> {
    let mut values = values.clone();
    if let Some(v) = values.get_mut("wikipedia_url") {
        *v = normalize_wikipedia_url(v.as_str().unwrap_or(""))?.into();
    }
    update_row(conn, "persons", id, &values, PERSON_FIELDS, true)
}

pub fn delete_person(conn: &Connection, id: &str) -> Res<()> {
    conn.execute("update trees set root_person_id = null where root_person_id = ?1", [id])
        .map_err(err)?;
    conn.execute("delete from persons where id = ?1", [id]).map_err(err)?;
    Ok(())
}

pub fn add_parent_link(conn: &Connection, tree_id: &str, parent_id: &str, child_id: &str) -> Res<()> {
    conn.execute(
        "insert or ignore into parent_links (tree_id, parent_id, child_id) values (?1, ?2, ?3)",
        params![tree_id, parent_id, child_id],
    )
    .map_err(err)?;
    Ok(())
}

pub fn remove_parent_link(conn: &Connection, parent_id: &str, child_id: &str) -> Res<()> {
    conn.execute(
        "delete from parent_links where parent_id = ?1 and child_id = ?2",
        params![parent_id, child_id],
    )
    .map_err(err)?;
    Ok(())
}

pub fn insert_union(conn: &Connection, u: &Union) -> Res<()> {
    conn.execute(
        "insert into unions (id, tree_id, person1_id, person2_id, kind, date, place, ended) values (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
        params![u.id, u.tree_id, u.person1_id, u.person2_id, u.kind, u.date, u.place, u.ended],
    )
    .map_err(err)?;
    Ok(())
}

pub fn update_union(conn: &Connection, id: &str, values: &Map<String, serde_json::Value>) -> Res<()> {
    update_row(conn, "unions", id, values, &["kind", "date", "place", "ended"], false)
}

pub fn remove_union(conn: &Connection, id: &str) -> Res<()> {
    conn.execute("delete from unions where id = ?1", [id]).map_err(err)?;
    Ok(())
}

// ---------------------------------------------------------------------
// Documents (le fichier lui-même est géré par storage.rs)
// ---------------------------------------------------------------------

pub fn insert_document(conn: &Connection, d: &Document) -> Res<()> {
    conn.execute(
        "insert into documents (id, tree_id, title, kind, description, doc_date, storage_path, mime_type, size_bytes, created_at)
         values (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)",
        params![
            d.id,
            d.tree_id,
            d.title,
            d.kind,
            d.description,
            d.doc_date,
            d.storage_path,
            d.mime_type,
            d.size_bytes,
            d.created_at
        ],
    )
    .map_err(err)?;
    Ok(())
}

pub fn get_document(conn: &Connection, id: &str) -> Res<Document> {
    conn.query_row("select * from documents where id = ?1", [id], document_from)
        .optional()
        .map_err(err)?
        .ok_or_else(|| "Ce document n’existe plus.".into())
}

pub fn update_document(conn: &Connection, id: &str, values: &Map<String, serde_json::Value>) -> Res<()> {
    update_row(conn, "documents", id, values, &["title", "kind", "description", "doc_date"], false)
}

/// Supprime la fiche du document et renvoie le chemin du fichier à effacer.
pub fn delete_document(conn: &Connection, id: &str) -> Res<String> {
    let d = get_document(conn, id)?;
    conn.execute("update persons set photo_document_id = null where photo_document_id = ?1", [id])
        .map_err(err)?;
    conn.execute("delete from documents where id = ?1", [id]).map_err(err)?;
    Ok(d.storage_path)
}

pub fn link_document(conn: &Connection, tree_id: &str, document_id: &str, person_id: &str) -> Res<()> {
    conn.execute(
        "insert or ignore into document_persons (tree_id, document_id, person_id) values (?1, ?2, ?3)",
        params![tree_id, document_id, person_id],
    )
    .map_err(err)?;
    Ok(())
}

pub fn unlink_document(conn: &Connection, document_id: &str, person_id: &str) -> Res<()> {
    conn.execute(
        "delete from document_persons where document_id = ?1 and person_id = ?2",
        params![document_id, person_id],
    )
    .map_err(err)?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    pub fn mem() -> Connection {
        let c = Connection::open_in_memory().unwrap();
        init(&c).unwrap();
        c
    }

    #[test]
    fn cycle_de_vie() {
        let c = mem();
        let t = create_tree(&c, "  Famille Test ").unwrap();
        assert_eq!(t.name, "Famille Test");
        let a = create_person(
            &c,
            &t.id,
            Person {
                first_names: "Jean".into(),
                sex: "M".into(),
                ..Default::default()
            },
        )
        .unwrap();
        let b = create_person(
            &c,
            &t.id,
            Person {
                first_names: "Marie".into(),
                ..Default::default()
            },
        )
        .unwrap();
        add_parent_link(&c, &t.id, &a.id, &b.id).unwrap();
        add_parent_link(&c, &t.id, &a.id, &b.id).unwrap(); // doublon ignoré
        set_root_person(&c, &t.id, Some(&a.id)).unwrap();

        let mut m = Map::new();
        m.insert("last_name".into(), "Dupont".into());
        m.insert("is_deceased".into(), true.into());
        m.insert("tree_id".into(), "piratage".into()); // ignoré
        update_person(&c, &a.id, &m).unwrap();

        let data = load_tree(&c, &t.id).unwrap();
        assert_eq!(data.persons.len(), 2);
        assert_eq!(data.parent_links.len(), 1);
        let a2 = data.persons.iter().find(|p| p.id == a.id).unwrap();
        assert_eq!(a2.last_name, "Dupont");
        assert!(a2.is_deceased);
        assert_eq!(a2.tree_id, t.id);

        delete_person(&c, &a.id).unwrap();
        let data = load_tree(&c, &t.id).unwrap();
        assert_eq!(data.tree.root_person_id, None);
        assert!(data.parent_links.is_empty());

        assert_eq!(list_trees(&c).unwrap()[0].person_count, 1);
        delete_tree(&c, &t.id).unwrap();
        assert!(list_trees(&c).unwrap().is_empty());
        let n: i64 = c.query_row("select count(*) from persons", [], |r| r.get(0)).unwrap();
        assert_eq!(n, 0);
    }

    #[test]
    fn lien_wikipedia() {
        let ok = |s: &str| normalize_wikipedia_url(s).unwrap();
        assert_eq!(ok(""), "");
        assert_eq!(ok("  fr.wikipedia.org/wiki/Victor_Hugo "), "https://fr.wikipedia.org/wiki/Victor_Hugo");
        assert_eq!(ok("http://FR.Wikipedia.org/wiki/X"), "https://fr.wikipedia.org/wiki/X");
        assert_eq!(ok("https://fr.m.wikipedia.org/wiki/Jean_Jaur%C3%A8s"), "https://fr.m.wikipedia.org/wiki/Jean_Jaur%C3%A8s");
        assert_eq!(ok("https://wikipedia.org"), "https://wikipedia.org");
        assert_eq!(ok("https://fr.wikipedia.org/wiki/Victor Hugo"), "https://fr.wikipedia.org/wiki/Victor_Hugo");
        for bad in [
            "https://evil.com/wikipedia.org",
            "https://wikipedia.org.evil.com/wiki/X",
            "https://user@fr.wikipedia.org/wiki/X",
            "https://fr.wikipedia.org:8080/wiki/X",
            "javascript:alert(1)",
            "file:///etc/passwd",
            "fakewikipedia.org/wiki/X",
            "https://fr.wikipedia.org/wiki/Victor\tHugo",
        ] {
            assert!(normalize_wikipedia_url(bad).is_err(), "{bad}");
        }

        let c = mem();
        let t = create_tree(&c, "T").unwrap();
        let p = create_person(
            &c,
            &t.id,
            Person {
                first_names: "Victor".into(),
                wikipedia_url: "fr.wikipedia.org/wiki/Victor_Hugo".into(),
                ..Default::default()
            },
        )
        .unwrap();
        assert_eq!(p.wikipedia_url, "https://fr.wikipedia.org/wiki/Victor_Hugo");
        let mut m = Map::new();
        m.insert("wikipedia_url".into(), "https://exemple.com".into());
        assert!(update_person(&c, &p.id, &m).is_err());
        m.insert("wikipedia_url".into(), "".into());
        update_person(&c, &p.id, &m).unwrap();
        assert_eq!(load_tree(&c, &t.id).unwrap().persons[0].wikipedia_url, "");
    }

    #[test]
    fn migration_depuis_v1() {
        let c = Connection::open_in_memory().unwrap();
        c.execute_batch(&format!("{SCHEMA_V1} pragma user_version = 1;")).unwrap();
        c.execute(
            "insert into trees (id, name, created_at) values ('t', 'Ancien', 'x')",
            [],
        )
        .unwrap();
        c.execute(
            "insert into persons (id, tree_id, first_names, created_at, updated_at) values ('p', 't', 'Jean', 'x', 'x')",
            [],
        )
        .unwrap();
        init(&c).unwrap();
        let v: i64 = c.query_row("pragma user_version", [], |r| r.get(0)).unwrap();
        assert_eq!(v, 2);
        assert_eq!(load_tree(&c, "t").unwrap().persons[0].wikipedia_url, "");
    }
}
