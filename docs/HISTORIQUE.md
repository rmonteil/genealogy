# Aperçu et historique des modifications

Règle de l'application : **toute modification de l'arbre est montrée avant d'être
enregistrée, et peut être annulée ensuite**. Ce document explique comment brancher une
nouvelle fonctionnalité (fusion de fiches, import, synchronisation, corrections…) sur ce
mécanisme.

## Principe

Le cœur Rust (`src-tauri/src/history.rs`) pose des déclencheurs SQLite **temporaires**
(propres à la connexion) sur chaque table de `history::TRACKED`. Pendant une écriture
encadrée, chaque ligne ajoutée, modifiée ou supprimée est notée avec son état avant et
après, au format JSON (`RowChange`). Les suppressions en cascade sont notées aussi.

- `history::preview(conn, |c| …)` exécute l'écriture dans un savepoint, relève les
  lignes touchées, puis **annule tout**. On obtient l'aperçu à montrer.
- `history::record(conn, libellé, source, |c| …)` exécute la même écriture pour de vrai
  et crée une **entrée d'historique**. Si la fonction renvoie une erreur, rien n'est écrit.
- `history::undo(conn, arbre, [ids], libellé)` annule une ou plusieurs entrées en
  rejouant les états « avant ». L'annulation est elle-même une entrée, donc annulable :
  c'est le « Rétablir ».

Il n'y a donc rien à écrire de spécial dans une fonction d'écriture : elle travaille sur
`&Connection`, **sans ouvrir sa propre transaction** (le savepoint de `preview`/`record`
garantit le tout ou rien).

```text
RowChange {
  tbl: "persons",
  op: "insert" | "update" | "delete",
  key: { "id": "…" },               // clé primaire (plusieurs colonnes possibles)
  before: { …toutes les colonnes… } | null,
  after:  { …toutes les colonnes… } | null,
}
```

## Côté Rust : brancher une nouvelle écriture

```rust
// 1. la fonction d'écriture, sans transaction
pub fn merge_persons(conn: &Connection, keep: &str, drop: &str) -> Res<()> { … }

// 2. deux commandes Tauri
#[tauri::command(rename_all = "snake_case")]
fn preview_merge(state: S, keep: String, drop: String) -> Res<Vec<history::RowChange>> {
    Ok(history::preview(&mut *state.db()?, |c| merge_persons(c, &keep, &drop))?.1)
}

#[tauri::command(rename_all = "snake_case")]
fn merge(state: S, keep: String, drop: String) -> Res<()> {
    rec(&state, "Fusion de deux fiches", |c| merge_persons(c, &keep, &drop))
}
```

`rec` (dans `lib.rs`) est un raccourci pour `history::record(…, "local", …)`. Pour un lot
venu d'ailleurs, passer une autre `source` (`"insee"`, `"sync:<appareil>"`…) : elle est
affichée dans l'écran Historique.

Toutes les commandes d'écriture existantes passent déjà par `rec`, y compris l'espace de
travail et l'ajout de documents : rien n'échappe à l'historique. La mise à jour d'un arbre
depuis une sauvegarde (`update.rs`, source `sauvegarde`) y est aussi. Seuls la création, la
suppression et l'import d'un arbre entier n'y sont pas (un arbre supprimé emporte son
historique).

### Nouvelle table

Ajouter son nom à `history::TRACKED`. Conditions : une clé primaire, une colonne
`tree_id` (pour savoir à quel arbre appartient l'entrée), et la table doit être créée
avant `history::init` (appelé en dernier dans `db::init`). L'annulation est générique :
elle supprime, réinsère ou remet les colonnes telles qu'elles étaient.

Une nouvelle colonne sur une table suivie a un prix : les entrées déjà enregistrées sur ces lignes ne correspondent plus à
l'état actuel et ne peuvent plus être annulées seules. Préférer une table à part (comme `highlights`).

Ajouter aussi, si possible, une phrase lisible dans `describeRows` (`src/lib/changes.ts`) ;
sinon l'aperçu affiche « Ajout (nom_de_table) » avec les champs bruts.

### Fichiers

Les fichiers des documents ne sont **plus effacés** quand on supprime un document ou une
trouvaille : la suppression doit pouvoir être annulée. Ils restent dans
`documents/<arbre>/` jusqu'à la suppression de l'arbre.

## Opérations simples (`Op`)

Pour les modifications courantes, l'interface envoie un lot d'opérations JSON, exécutées
dans l'ordre (enum `history::Op`, balise `op`) :

| op | champs |
| --- | --- |
| `create_person` | `person` (fiche ; `id` peut être fourni pour y faire référence plus loin) |
| `update_person` | `id`, `values` (colonnes à changer) |
| `delete_person` | `id` |
| `add_parent_link` / `remove_parent_link` | `parent_id`, `child_id` |
| `add_union` | `person1_id`, `person2_id`, `kind?`, `date?`, `place?`, `id?` |
| `update_union` | `id`, `values` |
| `remove_union` | `id` |
| `update_document` | `id`, `values` |
| `link_document` / `unlink_document` | `document_id`, `person_id` |
| `delete_document` | `id` |
| `set_root_person` | `person_id` (ou null) |
| `rename_tree` | `name` |
| `set_highlight` | `person_id`, `reason`, `hidden?`, `text?` (personnes remarquables) |
| `remove_highlight` | `person_id`, `reason` |

Commandes : `preview_ops(tree_id, ops) → RowChange[]` et
`apply_ops(tree_id, label, ops) → { change, results }` (`results` : l'identifiant créé
par chaque opération, ou null). En Rust : `history::preview_ops` et `history::apply_ops`
(avec une `source`).

## Lire le journal

Tables `history_changes` (une ligne par entrée : `id` local, `uid` UUID stable,
`tree_id`, `label`, `source`, `created_at`, `undone_by`), `history_rows` (les lignes
touchées, dans l'ordre) et `history_undo` (quelles entrées une annulation annule).

| Commande | Rôle |
| --- | --- |
| `list_history(tree_id, limit?, offset?)` | entrées, de la plus récente à la plus ancienne |
| `history_change(id)` | une entrée et ses lignes (regroupées : un avant/après par ligne) |
| `preview_undo(tree_id, ids)` | aperçu de l'annulation ; `conflicts` liste les lignes retouchées depuis |
| `undo_changes(tree_id, ids, label)` | annule (refusé s'il y a des conflits) |
| `revert_targets(tree_id, id)` | entrées à annuler pour revenir à l'état d'avant `id` |

Une entrée ne peut être annulée seule que si les lignes qu'elle a touchées sont encore
dans l'état où elle les a laissées. Sinon, on propose « Revenir à avant », qui annule
aussi toutes les entrées suivantes (`revert_targets` puis `undo_changes`).

Pour la synchronisation, `history::raw_rows(conn, id)` donne les lignes brutes d'une
entrée et `history::apply_rows(conn, &rows)` les rejoue (dans `preview` ou `record`).

## Côté React

`ChangePreviewProvider` (monté pour chaque arbre dans `App.tsx`) fournit
`useChangePreview()` :

```tsx
const { change, confirmChange } = useChangePreview()

// lot d'opérations simples : aperçu, validation, enregistrement, rechargement de l'arbre
await change('Fiche de Jean Monteil', [{ op: 'update_person', id, values }])

// n'importe quelle écriture qui a sa commande d'aperçu
const res = await confirmChange({
  title: 'Fusionner les deux fiches',
  intro: 'Les liens et documents de la seconde fiche rejoignent la première.',
  confirmLabel: 'Fusionner',
  preview: () => invoke('preview_merge', { keep, drop }),
  apply: () => invoke('merge', { keep, drop }),
})
// res === null si l'utilisateur a renoncé (ou en cas d'erreur, déjà affichée)
```

La fenêtre liste chaque changement (ajout, modification avec un tableau avant/après,
suppression) ; « Enregistrer » applique, « Ne rien changer » abandonne. Après un
`change`, le message en bas de l'écran propose « Annuler ». `ChangeList` et
`describeRows` peuvent servir à afficher un aperçu ailleurs (par exemple une liste de
suggestions).

L'écran **Historique** (`/arbre/:id/historique`) liste les entrées avec « Voir le
détail », « Annuler », « Revenir à avant » et « Rétablir » pour une entrée annulée ;
chacune de ces actions passe elle aussi par l'aperçu.
