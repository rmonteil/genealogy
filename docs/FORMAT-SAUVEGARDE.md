# Format de la sauvegarde `.zip`

Une sauvegarde (onglet *Sauvegarde › Sauvegarde complète*) est une archive `.zip` qui contient :

| Fichier | Contenu |
|---|---|
| `arbre.json` | toutes les données, format de l’application (c’est lui qui est relu à l’import) |
| `arbre.ged` | les mêmes personnes en GEDCOM 5.5.1, pour les autres logiciels |
| `documents/<chemin de stockage>` | les photos et documents |

On peut fabriquer une archive à la main (ou avec un script) : seul `arbre.json` est obligatoire. À l’import, tous les
identifiants sont régénérés ; ils servent seulement à relier les éléments entre eux dans le fichier. Une archive sans
`arbre.json` est lue à partir du premier fichier `.ged` qu’elle contient.

## `arbre.json`

```json
{
  "format": "arbre-de-famille",
  "version": 1,
  "exported_at": "2026-12-20T20:13:01.123Z",
  "data": {
    "tree": { "id": "t1", "name": "Famille Monteil", "root_person_id": "p1", "created_at": "2026-12-20T20:13:01.123Z" },
    "persons": [
      {
        "id": "p1",
        "tree_id": "t1",
        "first_names": "Victor Marie",
        "last_name": "Hugo",
        "birth_name": "",
        "sex": "M",
        "birth_date": "26/02/1802",
        "birth_place": "Besançon",
        "death_date": "22/05/1885",
        "death_place": "Paris",
        "is_deceased": true,
        "occupation": "Écrivain",
        "notes": "Texte libre, sauts de ligne autorisés.",
        "photo_document_id": null,
        "wikipedia_url": "https://fr.wikipedia.org/wiki/Victor_Hugo"
      }
    ],
    "parentLinks": [{ "tree_id": "t1", "parent_id": "p0", "child_id": "p1" }],
    "unions": [
      { "id": "u1", "tree_id": "t1", "person1_id": "p1", "person2_id": "p2", "kind": "mariage", "date": "12/10/1822", "place": "Paris", "ended": false }
    ],
    "documents": [
      {
        "id": "d1", "tree_id": "t1", "title": "Acte de naissance", "kind": "acte", "description": "", "doc_date": "1802",
        "storage_path": "t1/d1.jpg", "mime_type": "image/jpeg", "size_bytes": 123456, "created_at": "2026-12-20T20:13:01.123Z"
      }
    ],
    "documentPersons": [{ "tree_id": "t1", "document_id": "d1", "person_id": "p1" }]
  }
}
```

### Personnes (`persons`)

Tous les champs sont facultatifs sauf `id` ; un champ absent vaut sa valeur vide.

| Champ | Contenu |
|---|---|
| `first_names`, `last_name` | prénoms, nom d’usage |
| `birth_name` | nom de naissance s’il diffère (nom de jeune fille) |
| `sex` | `F`, `M` ou `U` (inconnu) |
| `birth_date`, `death_date` | texte libre : `12/03/1921`, `03/1921`, `1921`, `vers 1850`, `avant 1900`, `après 1900`, `entre 1850 et 1860` |
| `birth_place`, `death_place`, `occupation` | texte libre |
| `is_deceased` | `true` si la personne est décédée (même sans date connue) |
| `notes` | « Son histoire » : texte libre |
| `photo_document_id` | identifiant d’un document de `documents` utilisé comme photo de profil, ou `null` |
| `wikipedia_url` | **page Wikipédia d’une personne connue**, ou `""`. Doit être une adresse de `wikipedia.org` (n’importe quelle langue, `https://` ajouté s’il manque, espaces changés en `_`) ; une adresse d’un autre site est ignorée à l’import. Les personnes qui en ont une apparaissent dans l’écran *Célébrités* et ont une étoile dans l’arbre. |

### Autres listes

- `parentLinks` : un lien par parent et par enfant (deux lignes pour un enfant dont on connaît le père et la mère).
- `unions` : `kind` vaut `mariage`, `pacs`, `union` ou `autre` ; `ended` = divorce ou séparation.
- `documents` : `kind` vaut `photo`, `acte`, `texte` ou `autre` ; le fichier doit être dans l’archive sous
  `documents/<storage_path>` (sinon le document est ignoré). `storage_path` est libre (`<arbre>/<id>.<extension>`
  conseillé) ; l’extension sert à reconnaître le type du fichier.
- `documentPersons` : rattache un document à une ou plusieurs personnes.

## GEDCOM

Correspondances propres à l’application, en plus des balises habituelles (`NAME`, `SEX`, `BIRT`, `DEAT`, `OCCU`, `NOTE`,
`FAM`, `MARR`…) :

| Donnée | Export | Import |
|---|---|---|
| Page Wikipédia | `1 WWW https://fr.wikipedia.org/wiki/…` sous l’individu | `WWW`, `_WWW`, `_URL` ou `URL` sous l’individu, ou `OBJE` dont le `FILE` est une page de `wikipedia.org` ; le premier lien Wikipédia trouvé est gardé |
| Nom de naissance / d’usage | premier `NAME` = naissance, second `NAME` avec `2 TYPE married` | idem |
| PACS, union libre | `1 EVEN` + `2 TYPE PACS` / `Union` dans la famille | idem |
| Documents (sauvegarde `.zip` seulement) | `1 OBJE` + `2 FILE documents/…` | non relus (le `.zip` passe par `arbre.json`) |
