//! Fusion de deux fiches qui décrivent la même personne.
//!
//! La fiche gardée reçoit les valeurs choisies par l'utilisateur, puis tout ce qui pointait vers
//! l'autre fiche (parents, enfants, unions, documents, hypothèses…) est rattaché à elle, sans
//! créer de doublon de lien. L'autre fiche est ensuite supprimée.
//!
//! Pas de transaction ici : l'appelant (aperçu ou historique) fournit l'atomicité.

use crate::db::{err, update_person, Res};
use crate::workspace::is_descendant;
use rusqlite::{params, Connection, OptionalExtension};
use serde_json::{Map, Value};

pub fn merge_persons(conn: &Connection, keep: &str, drop: &str, values: &Map<String, Value>) -> Res<()> {
    if keep == drop {
        return Err("Choisissez deux fiches différentes.".into());
    }
    let tree_of = |id: &str| -> Res<String> {
        conn.query_row("select tree_id from persons where id = ?1", [id], |r| r.get(0))
            .optional()
            .map_err(err)?
            .ok_or_else(|| "Cette fiche n’existe plus.".to_string())
    };
    let tree = tree_of(keep)?;
    if tree_of(drop)? != tree {
        return Err("Les deux fiches ne sont pas dans le même arbre.".into());
    }
    // un père et son fils, un grand-père et son petit-fils portent souvent le même nom : les
    // confondre ferait de quelqu'un son propre ancêtre
    if is_descendant(conn, keep, drop)? || is_descendant(conn, drop, keep)? {
        return Err("L’une de ces deux personnes descend de l’autre : on ne peut pas fusionner leurs fiches.".into());
    }

    if !values.is_empty() {
        update_person(conn, keep, values)?;
    }
    // photo de profil : garder celle de l'autre fiche si la fiche gardée n'en a pas
    conn.execute(
        "update persons set photo_document_id = (select photo_document_id from persons where id = ?2)
         where id = ?1 and photo_document_id is null",
        params![keep, drop],
    )
    .map_err(err)?;

    // liens de parenté (la clé primaire évite les doublons)
    let exec = |sql: &str| conn.execute(sql, params![keep, drop]).map(|_| ()).map_err(err);
    exec(
        "insert or ignore into parent_links (tree_id, parent_id, child_id)
         select tree_id, ?1, child_id from parent_links where parent_id = ?2 and child_id <> ?1",
    )?;
    exec(
        "insert or ignore into parent_links (tree_id, parent_id, child_id)
         select tree_id, parent_id, ?1 from parent_links where child_id = ?2 and parent_id <> ?1",
    )?;
    exec("delete from parent_links where parent_id = ?2 or child_id = ?2")?;

    // unions : une union entre les deux fiches disparaît ; une union avec un conjoint que la fiche
    // gardée a déjà est fondue dans l'existante (date, lieu et mariage complétés)
    exec("delete from unions where (person1_id = ?1 and person2_id = ?2) or (person1_id = ?2 and person2_id = ?1)")?;
    let mut stmt = conn
        .prepare("select id, case when person1_id = ?1 then person2_id else person1_id end, date, place, kind, ended from unions where person1_id = ?1 or person2_id = ?1")
        .map_err(err)?;
    let drop_unions = stmt
        .query_map([drop], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?, r.get::<_, String>(2)?, r.get::<_, String>(3)?, r.get::<_, String>(4)?, r.get::<_, bool>(5)?)))
        .map_err(err)?
        .collect::<rusqlite::Result<Vec<_>>>()
        .map_err(err)?;
    for (id, other, date, place, kind, ended) in drop_unions {
        let existing: Option<String> = conn
            .query_row(
                "select id from unions where (person1_id = ?1 and person2_id = ?2) or (person1_id = ?2 and person2_id = ?1)",
                params![keep, other],
                |r| r.get(0),
            )
            .optional()
            .map_err(err)?;
        match existing {
            Some(eid) => {
                conn.execute(
                    "update unions set date = case when date = '' then ?2 else date end,
                                       place = case when place = '' then ?3 else place end,
                                       kind = case when ?4 = 'mariage' then ?4 else kind end,
                                       ended = max(ended, ?5) where id = ?1",
                    params![eid, date, place, kind, ended],
                )
                .map_err(err)?;
                conn.execute("delete from unions where id = ?1", [&id]).map_err(err)?;
            }
            None => {
                conn.execute(
                    "update unions set person1_id = case when person1_id = ?2 then ?1 else person1_id end,
                                       person2_id = case when person2_id = ?2 then ?1 else person2_id end where id = ?3",
                    params![keep, drop, id],
                )
                .map_err(err)?;
            }
        }
    }

    // documents, racine de l'arbre, espace de travail
    exec(
        "insert or ignore into document_persons (tree_id, document_id, person_id)
         select tree_id, document_id, ?1 from document_persons where person_id = ?2",
    )?;
    exec("delete from document_persons where person_id = ?2")?;
    exec("update trees set root_person_id = ?1 where root_person_id = ?2")?;
    exec("update hypotheses set person_id = ?1 where person_id = ?2")?;
    exec("update hypothesis_candidates set person_id = ?1 where person_id = ?2")?;
    exec("update citations set person_id = ?1 where person_id = ?2")?;
    // personnes remarquables : pour une même raison, le choix de la fiche gardée l'emporte
    exec(
        "insert or ignore into highlights (tree_id, person_id, reason, hidden, text)
         select tree_id, ?1, reason, hidden, text from highlights where person_id = ?2",
    )?;
    exec("delete from highlights where person_id = ?2")?;
    crate::residences::merge(conn, &tree, keep, drop)?;
    // notes personnelles : celles des deux fiches, à la suite
    let notes = crate::personal_notes::get(conn, drop)?;
    crate::personal_notes::complete(conn, &tree, keep, &notes)?;
    // la fiche gardée répond désormais aux identifiants de l'autre : une mise à jour depuis une
    // sauvegarde ne ramènera pas la fiche en double
    exec("update person_uids set person_id = ?1 where person_id = ?2")?;
    crate::identity::add(conn, &tree, drop, keep)?;

    exec("delete from persons where id = ?2")?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::{add_parent_link, create_person, create_tree, init, insert_union, load_tree, new_id, Person, Union};

    fn person(c: &Connection, tree: &str, name: &str, birth: &str) -> String {
        create_person(
            c,
            tree,
            Person {
                first_names: name.into(),
                last_name: "Monteil".into(),
                birth_date: birth.into(),
                ..Default::default()
            },
        )
        .unwrap()
        .id
    }

    fn union(c: &Connection, tree: &str, a: &str, b: &str, date: &str) {
        insert_union(
            c,
            &Union {
                id: new_id(),
                tree_id: tree.into(),
                person1_id: a.into(),
                person2_id: b.into(),
                kind: "mariage".into(),
                date: date.into(),
                place: String::new(),
                ended: false,
            },
        )
        .unwrap();
    }

    #[test]
    fn fusion_rattache_tout_a_la_fiche_gardee() {
        let c = Connection::open_in_memory().unwrap();
        init(&c).unwrap();
        let t = create_tree(&c, "Test").unwrap().id;
        let keep = person(&c, &t, "Jean David", "25/07/1888");
        let drop = person(&c, &t, "Jean", "1888");
        let pere = person(&c, &t, "Pierre", "");
        let fils = person(&c, &t, "Paul", "1927");
        let fille = person(&c, &t, "Marguerite", "1926");
        let epouse = person(&c, &t, "Élise", "");
        add_parent_link(&c, &t, &pere, &keep).unwrap();
        add_parent_link(&c, &t, &pere, &drop).unwrap();
        add_parent_link(&c, &t, &keep, &fils).unwrap();
        add_parent_link(&c, &t, &drop, &fille).unwrap();
        union(&c, &t, &keep, &epouse, "");
        union(&c, &t, &epouse, &drop, "1921");
        union(&c, &t, &keep, &drop, "");
        c.execute("update trees set root_person_id = ?1 where id = ?2", params![drop, t]).unwrap();

        let mut values = Map::new();
        values.insert("occupation".into(), "cultivateur".into());
        merge_persons(&c, &keep, &drop, &values).unwrap();

        let data = load_tree(&c, &t).unwrap();
        assert_eq!(data.persons.len(), 5);
        assert_eq!(data.tree.root_person_id.as_deref(), Some(keep.as_str()));
        let k = data.persons.iter().find(|p| p.id == keep).unwrap();
        assert_eq!(k.occupation, "cultivateur");
        assert_eq!(k.first_names, "Jean David");
        let mut links: Vec<_> = data.parent_links.iter().map(|l| (l.parent_id.clone(), l.child_id.clone())).collect();
        links.sort();
        let mut want = vec![(pere.clone(), keep.clone()), (keep.clone(), fils.clone()), (keep.clone(), fille.clone())];
        want.sort();
        assert_eq!(links, want);
        assert_eq!(data.unions.len(), 1);
        assert_eq!(data.unions[0].date, "1921");
    }

    #[test]
    fn refuse_parent_et_enfant() {
        let c = Connection::open_in_memory().unwrap();
        init(&c).unwrap();
        let t = create_tree(&c, "Test").unwrap().id;
        let a = person(&c, &t, "Jean", "");
        let b = person(&c, &t, "Jean", "");
        add_parent_link(&c, &t, &a, &b).unwrap();
        assert!(merge_persons(&c, &a, &b, &Map::new()).is_err());
        assert!(merge_persons(&c, &a, &a, &Map::new()).is_err());
    }

    #[test]
    fn fusion_annulable() {
        let mut c = Connection::open_in_memory().unwrap();
        init(&c).unwrap();
        let t = create_tree(&c, "Test").unwrap().id;
        let a = person(&c, &t, "Jean", "1888");
        let b = person(&c, &t, "Jean", "1888");
        let enfant = person(&c, &t, "Paul", "1927");
        add_parent_link(&c, &t, &b, &enfant).unwrap();
        let (_, change) = crate::history::record(&mut c, "Fusion", "local", |c| merge_persons(c, &a, &b, &Map::new())).unwrap();
        assert_eq!(load_tree(&c, &t).unwrap().persons.len(), 2);
        crate::history::undo(&mut c, &t, &[change.unwrap().id], "Annuler").unwrap();
        let data = load_tree(&c, &t).unwrap();
        assert_eq!(data.persons.len(), 3);
        assert_eq!(data.parent_links[0].parent_id, b);
    }
}
