use super::*;
use crate::db::{self, Union};
use crate::{history, sources_import};

/// Jean (mort en 2004), sa femme Rose (vivante), leur fils Paul (vivant), son père Louis (né en 1901).
fn family() -> (Connection, String, HashMap<&'static str, String>) {
    let c = Connection::open_in_memory().unwrap();
    db::init(&c).unwrap();
    let t = db::create_tree(&c, "Essai").unwrap().id;
    let mut ids = HashMap::new();
    let people = [
        ("jean", "Jean", "Martin", "M", "vers 1931", "Figeac", "2004"),
        ("rose", "Rose", "Secret", "F", "05/06/1935", "Cachée", ""),
        ("paul", "Paul", "Martin", "M", "01/02/1960", "Discret", ""),
        ("louis", "Louis", "Martin", "M", "1901", "Figeac", ""),
    ];
    for (key, first, last, sex, birth, place, death) in people {
        let p = Person {
            first_names: first.into(),
            last_name: last.into(),
            sex: sex.into(),
            birth_date: birth.into(),
            birth_place: place.into(),
            death_date: death.into(),
            notes: "Une note privée".into(),
            ..Default::default()
        };
        ids.insert(key, db::create_person(&c, &t, p).unwrap().id);
    }
    db::add_parent_link(&c, &t, &ids["louis"], &ids["jean"]).unwrap();
    db::add_parent_link(&c, &t, &ids["jean"], &ids["paul"]).unwrap();
    let u = Union {
        id: "u".into(),
        tree_id: t.clone(),
        person1_id: ids["jean"].clone(),
        person2_id: ids["rose"].clone(),
        kind: "mariage".into(),
        date: "1958".into(),
        place: "Noces".into(),
        ended: false,
    };
    db::insert_union(&c, &u).unwrap();
    (c, t, ids)
}

#[test]
fn rien_ne_part_sur_les_vivants() {
    let (c, t, ids) = family();
    let data = db::load_tree(&c, &t).unwrap();
    let d = dossier(&data, &ids["jean"], Goal::Parents, 2026).unwrap();
    assert_eq!(d.title, "Parents de Jean Martin");
    assert_eq!(d.living_hidden, 2);
    assert!(d.insee);
    assert_eq!(
        d.text,
        "Jean Martin ; homme ; naissance : vers 1931, Figeac ; décès : 2004\nParent déjà connu : Louis Martin ; homme ; naissance : 1901, Figeac"
    );
    for id in ["rose", "paul"] {
        assert!(dossier(&data, &ids[id], Goal::Parents, 2026).unwrap_err().contains("peut-être en vie"));
    }
    let p = prompt(Goal::Parents, Depth::Rapide, &d.text, "", &[], 2026);
    for private in ["Rose", "Secret", "Paul", "Discret", "Noces", "privée"] {
        assert!(!p.contains(private), "{private}");
    }
}

const SEARCH: &str = r#"{"type":"assistant","parent_tool_use_id":"a1","message":{"content":[{"type":"tool_use","id":"s1","name":"WebSearch","input":{"query":"Martin Figeac 1901"}}]}}"#;

fn watched() -> Watch {
    let mut w = Watch::default();
    let answer = json!({
        "type": "result", "subtype": "success", "is_error": false,
        "modelUsage": { "x": { "inputTokens": 10, "outputTokens": 20, "cacheCreationInputTokens": 5, "cacheReadInputTokens": 9000 } },
        "structured_output": {
            "summary": "Peut-être Pierre.",
            "persons": [
                { "relation": "pere", "first_names": "Pierre", "last_name": "Martin", "sex": "U", "birth_date": "1870", "why": "Même commune", "doubts": "Homonyme possible",
                  "sources": [
                    { "title": "Registre", "url": "https://www.exemple.fr/a/", "kind": "releve", "extract": "fils de\n Pierre" },
                    { "title": "Liste", "url": "http://exemple.fr/b", "kind": "autre", "extract": "" },
                    { "title": "Inventée", "url": "https://exemple.fr/zzz", "kind": "acte", "extract": "" },
                    { "title": "Mauvaise", "url": "javascript:alert(1)", "kind": "acte", "extract": "" } ] },
                { "relation": "mere", "first_names": "Sans", "last_name": "Source", "sex": "F", "why": "", "doubts": "", "sources": [] },
                { "relation": "conjoint", "first_names": "Encore", "last_name": "Vivante", "sex": "F", "birth_date": "1960", "why": "", "doubts": "",
                  "sources": [{ "title": "x", "url": "https://exemple.fr/a", "kind": "arbre", "extract": "" }] }
            ],
            "facts": [
                { "field": "death_date", "value": "2004", "why": "", "sources": [{ "title": "x", "url": "https://exemple.fr/refusee", "kind": "arbre", "extract": "" }] },
                { "field": "notes", "value": "non", "why": "", "sources": [{ "title": "x", "url": "https://exemple.fr/a", "kind": "arbre", "extract": "" }] }
            ],
            "to_open": [{ "title": "Archives", "url": "https://archives.lot.fr/x", "why": "Naissances 1901" }],
            "dead_ends": ["Rien dans les journaux"]
        }
    });
    let lines = [
        r#"{"type":"system","subtype":"init","apiKeySource":"none"}"#.to_string(),
        r#"{"type":"assistant","parent_tool_use_id":null,"message":{"content":[{"type":"text","text":"…"},{"type":"tool_use","id":"a1","name":"Agent","input":{"description":"Registres de Figeac"}}]}}"#.into(),
        SEARCH.into(),
        SEARCH.into(),
        r#"{"type":"user","message":{"content":[{"type":"tool_result","tool_use_id":"s1","content":"Links: [{\"title\":\"B\",\"url\":\"https://www.exemple.fr/b\"}]"}]}}"#.into(),
        r#"{"type":"assistant","parent_tool_use_id":"a1","message":{"content":[{"type":"tool_use","id":"f1","name":"WebFetch","input":{"url":"https://exemple.fr/a"}},{"type":"tool_use","id":"f2","name":"WebFetch","input":{"url":"https://exemple.fr/refusee"}}]}}"#.into(),
        r#"{"type":"user","message":{"content":[{"type":"tool_result","tool_use_id":"f1","content":"Pierre"},{"type":"tool_result","tool_use_id":"f2","content":"The server returned HTTP 403 Forbidden.\n\nThe response body was not retrieved."}]}}"#.into(),
        r#"{"type":"rate_limit_event","rate_limit_info":{"status":"allowed","rateLimitType":"seven_day","utilization":0.42,"unifiedWindows":{"five_hour":{"utilization":0.8,"resetsAt":1798122600},"seven_day":{"utilization":0.42,"resetsAt":1798178400}}}}"#.into(),
        "pas du json".into(),
        answer.to_string(),
    ];
    for l in lines {
        ClaudeCode.read_line(&l, &mut w);
    }
    w
}

#[test]
fn suit_le_travail_et_compare_les_adresses() {
    let w = watched();
    assert_eq!(w.error, None);
    assert_eq!(w.usage, Usage { searches: 1, pages: 2, tokens: 35, plan_used: Some(0.8), plan_window: "five_hour".into(), plan_resets: Some(1798122600) });
    let steps: Vec<_> = w.steps.iter().map(|s| (s.kind.as_str(), s.agent.as_str(), s.ok)).collect();
    let agent = "Registres de Figeac";
    assert_eq!(steps, [("enqueteur", "", None), ("cherche", agent, Some(true)), ("ouvre", agent, Some(true)), ("ouvre", agent, Some(false))]);

    let f = w.findings(2026, Some(1931)).unwrap();
    // sans source, ou peut-être vivante : retirée
    assert_eq!(f.persons.len(), 1);
    assert_eq!(f.living_hidden, 1);
    assert_eq!(f.persons[0].sex, "M");
    let checks: Vec<_> = f.persons[0].sources.iter().map(|s| s.check.as_str()).collect();
    assert_eq!(checks, ["ouverte", "apercue", "inconnue"]);
    assert_eq!(f.facts.len(), 1);
    assert_eq!(f.facts[0].sources[0].check, "inconnue");
    assert_eq!(f.to_open[0].check, "inconnue");
}

#[test]
fn proche_sans_date_peut_etre_vivant() {
    let mut w = Watch::default();
    let s = json!([{ "title": "x", "url": "https://exemple.fr/a", "kind": "arbre", "extract": "" }]);
    let p = |relation: &str| json!({ "relation": relation, "first_names": "A", "last_name": "B", "sources": s.clone() });
    w.answer = Some(json!({ "persons": [p("pere"), p("conjoint")] }));
    let kept = |birth| w.findings(2026, birth).unwrap().persons.len();
    assert_eq!(kept(Some(1955)), 0);
    assert_eq!(kept(Some(1935)), 1); // le père a plus de 100 ans, pas forcément le conjoint
    assert_eq!(kept(Some(1880)), 2);
}

#[test]
fn refuse_une_cle_payante() {
    let mut w = Watch::default();
    ClaudeCode.read_line(r#"{"type":"rate_limit_event","rate_limit_info":{"rateLimitType":"seven_day","utilization":0.5}}"#, &mut w);
    assert_eq!((w.usage.plan_used, w.usage.plan_window.as_str()), (Some(0.5), "seven_day"));
    ClaudeCode.read_line(r#"{"type":"system","subtype":"init","apiKeySource":"ANTHROPIC_API_KEY"}"#, &mut w);
    assert_eq!(w.error.as_deref(), Some(PAID_KEY));
}

#[test]
fn garder_une_personne_en_fait_une_piste() {
    let (mut c, t, ids) = family();
    let mut run = new_run(&t, &ids["jean"], Goal::Parents, Depth::Rapide, "Parents de Jean Martin", String::new(), ENGINES[0]);
    run.findings = watched().findings(2026, Some(1931));
    run.status = "terminee".into();
    save(&c, &run).unwrap();
    let (_, rows) = history::preview(&mut c, |c| keep_person(c, &run, 0)).unwrap();
    assert_eq!(rows.len(), 2);
    assert!(workspace::load(&c, &t).unwrap().hypotheses.is_empty());
    history::record(&mut c, "Piste", "ia", |c| keep_person(c, &run, 0)).unwrap();
    // une seconde trouvaille pour la même question rejoint la même hypothèse
    history::record(&mut c, "Piste", "ia", |c| keep_person(c, &run, 0)).unwrap();
    let ws = workspace::load(&c, &t).unwrap();
    assert_eq!((ws.hypotheses.len(), ws.candidates.len()), (1, 2));
    assert_eq!(ws.hypotheses[0].title, "Qui est le père de Jean Martin ?");
    let why = &ws.candidates[0].arguments;
    assert!(why.contains("Source : Registre (relevé), https://www.exemple.fr/a/ : « fils de Pierre »"), "{why}");
    assert!(why.contains("https://exemple.fr/zzz (adresse non vérifiée)"));
    assert!(why.contains("\nStatut : probable"));

    assert_eq!(mark_kept(&c, &run.id, "p0").unwrap().kept, ["p0"]);
    assert_eq!(list(&c, &t).unwrap()[0].kept, ["p0"]);
    // la recherche elle-même n'entre pas dans l'historique
    assert!(!history::TRACKED.contains(&"research_runs"));
}

#[test]
fn sources_reprises_depuis_les_notes() {
    let (c, t, ids) = family();
    let s = WebSource { title: "Arbre de Zoé".into(), url: "https://exemple.fr/a".into(), kind: "arbre".into(), extract: "né en 1901".into(), check: "ouverte".into() };
    let notes = format!("{}\nTrouvé par l’IA, à vérifier.", source_lines(&[s]));
    db::update_person(&c, &ids["louis"], json!({ "notes": notes }).as_object().unwrap()).unwrap();
    let plan = sources_import::plan(&c, &t).unwrap();
    let cite = &plan.sources[0].citations[0];
    // un arbre en ligne ne doit pas devenir un acte original
    assert_ne!(cite.quality, "original");
}

#[test]
fn recherche_interrompue_par_la_fermeture() {
    let (c, t, ids) = family();
    let run = new_run(&t, &ids["jean"], Goal::Vie, Depth::Rapide, "x", String::new(), ENGINES[0]);
    save(&c, &run).unwrap();
    init(&c).unwrap();
    assert_eq!(get(&c, &run.id).unwrap().status, "interrompue");
    delete(&c, &run.id).unwrap();
    // la fin d'une recherche supprimée ne la fait pas revenir
    update(&c, &run).unwrap();
    assert!(get(&c, &run.id).is_err());
}

#[test]
fn trois_recherches_a_la_fois() {
    let jobs = Jobs::default();
    for i in 0..MAX_RUNNING {
        jobs.add(&i.to_string()).unwrap();
    }
    assert!(jobs.add("x").is_err());
    jobs.remove("0");
    assert!(jobs.add("x").is_ok());
}

/// Un programme qui joue le rôle de l'IA.
#[cfg(unix)]
async fn follow_script(script: &str, job: &Job, limit: u64) -> (End, Watch) {
    let mut c = tokio::process::Command::new("sh");
    c.args(["-c", script]).kill_on_drop(true);
    let mut w = Watch::default();
    let end = follow(&ClaudeCode, c, Duration::from_millis(limit), "question", job, &mut w, |_| ()).await;
    (end, w)
}

#[cfg(unix)]
#[tokio::test]
async fn fin_arret_et_panne() {
    let ok = r#"cat >/dev/null; echo '{"type":"result","subtype":"success","structured_output":{"summary":"ok"}}'; exec sleep 30"#;
    let (end, w) = follow_script(ok, &Job::default(), 10_000).await;
    assert_eq!(end, End::Done);
    assert_eq!(w.findings(2026, None).unwrap().summary, "ok");

    let job = Arc::new(Job::default());
    let j = job.clone();
    tokio::spawn(async move {
        tokio::time::sleep(Duration::from_millis(100)).await;
        j.stop();
    });
    assert_eq!(follow_script("exec sleep 30", &job, 10_000).await.0, End::Stopped);

    let (end, _) = follow_script("exec sleep 30", &Job::default(), 100).await;
    assert!(matches!(end, End::Failed(m) if m.contains("trop de temps")));
    let (end, _) = follow_script("echo 'error: unknown option' >&2; exit 1", &Job::default(), 10_000).await;
    assert!(matches!(end, End::Failed(m) if m.contains("unknown option")));
    let login = r#"echo '{"type":"result","subtype":"success","is_error":true,"result":"Not logged in · Please run /login"}'"#;
    let (end, _) = follow_script(login, &Job::default(), 10_000).await;
    assert!(matches!(end, End::Failed(m) if m.contains("pas connecté")));
}

// Essais réels, à la main : Claude Code n'est connecté que sur l'ordinateur de la personne.
// 1. `ESSAI=dossier cargo test essai_commande -- --ignored` écrit `lancer.sh` et `consigne.txt`
//    à partir de `dossier.txt` (et `approfondie` si le fichier existe) ;
// 2. lancer `lancer.sh` là où Claude Code est connecté : il écrit `reponse.jsonl` ;
// 3. `ESSAI=dossier cargo test essai_reponse -- --ignored --nocapture` montre ce que l'application en tire.

#[test]
#[ignore]
fn essai_commande() {
    let dir = PathBuf::from(std::env::var("ESSAI").expect("ESSAI"));
    let depth = if dir.join("approfondie").exists() { Depth::Approfondie } else { Depth::Rapide };
    let text = std::fs::read_to_string(dir.join("dossier.txt")).unwrap();
    std::fs::write(dir.join("consigne.txt"), prompt(Goal::Parents, depth, text.trim(), "", &[], site::current_year())).unwrap();
    let cmd = ClaudeCode.command(Path::new("claude"), depth);
    let args: Vec<_> = cmd.as_std().get_args().map(|a| format!("'{}'", a.to_string_lossy().replace('\'', r"'\''"))).collect();
    let script = format!(
        "#!/bin/sh\nhere=$(cd \"$(dirname \"$0\")\" && pwd)\ncd \"$(mktemp -d)\" || exit 1\nCLAUDE_CODE_DISABLE_BACKGROUND_TASKS=1 claude {} < \"$here/consigne.txt\" > \"$here/reponse.jsonl\" 2> \"$here/erreurs.txt\"\n",
        args.join(" ")
    );
    std::fs::write(dir.join("lancer.sh"), script).unwrap();
}

#[test]
#[ignore]
fn essai_reponse() {
    let dir = PathBuf::from(std::env::var("ESSAI").expect("ESSAI"));
    let mut w = Watch::default();
    for l in std::fs::read_to_string(dir.join("reponse.jsonl")).unwrap().lines() {
        ClaudeCode.read_line(l, &mut w);
    }
    for s in &w.steps {
        println!("{:?} {:9} [{}] {}", s.ok, s.kind, s.agent, s.text);
    }
    println!("{:?}\n{:?}\n{}", w.error, w.usage, serde_json::to_string_pretty(&w.findings(site::current_year(), None)).unwrap());
}
