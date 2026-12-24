# Recherches avec l'IA

Onglet *Recherches › Avec l'IA*, et « Chercher avec l'IA… » au clic droit sur une personne. L'IA cherche sur les
pages publiques d'Internet les parents, le mariage ou la vie d'une personne **décédée**. Les règles de
[RECHERCHE.md](RECHERCHE.md) s'appliquent : l'IA propose, l'acte prouve.

Code : `src-tauri/src/research.rs` (moteur), `src/lib/research.ts`, `src/lib/ResearchContext.tsx` (suivi en direct),
`src/components/ResearchDialog.tsx` (accord avant l'envoi), `src/components/ResearchTab.tsx` (résultats).

## Ce qui part, ce qui reste

- `dossier()` écrit le texte envoyé : la personne, ses parents, conjoints et enfants, avec dates, lieux et métiers.
  Ce texte est montré avant l'envoi, et le lancement est refusé s'il a changé entre-temps.
- Une personne peut-être vivante (sans décès connu et née il y a moins de 100 ans, ou sans date qui permette d'en
  décider) ne peut pas être cherchée, et n'apparaît pas dans le dossier d'un proche.
- Les notes, photos, documents et sources ne partent pas. Les notes personnelles non plus.
- Une personne trouvée qui pourrait être vivante est retirée de la réponse avant l'affichage.

## Le moteur

L'application lance Claude Code, installé et connecté par la personne (`claude -p`, consigne par l'entrée standard),
avec seulement la recherche et l'ouverture de pages web. Pas de lecture de fichiers, pas de commandes.

- **Jamais de clé d'API** : si une clé est présente dans l'environnement, la recherche est refusée.
- **Rapide** : une seule recherche. **Approfondie** : jusqu'à trois enquêteurs en parallèle (sous-agents).
- Trois recherches au plus en même temps (`MAX_RUNNING`). Elles continuent quand on change d'écran, et s'arrêtent avec
  l'application ; au démarrage suivant elles sont marquées « interrompues ».
- Sites jamais visités par l'IA (`CLOSED_SITES`) : Geneanet, FamilySearch, Ancestry, Filae, MyHeritage. L'application
  propose un lien à ouvrir soi-même. Une page qui refuse l'accès n'est pas contournée.
- Le fichier des décès de l'INSEE est consulté par l'application elle-même, avec les outils déjà en place.

**Ajouter une autre IA** : écrire un type qui remplit le trait `Engine` (commande à lancer, lecture de ses lignes) et
l'ajouter à `ENGINES`. Le reste (dossier, contrôles, écran) ne change pas. L'IA doit savoir chercher sur le web et
passer par l'abonnement de la personne.

## Contrôles sur la réponse

- Chaque adresse citée est comparée aux pages vraiment ouvertes : « Page ouverte par l'IA », vue seulement dans des
  résultats, ou introuvable dans son travail. L'extrait n'est pas comparé au texte de la page : il faut l'ouvrir.
- Une personne ou un renseignement sans aucune source est écarté.
- **Garder comme piste** crée une hypothèse avec un candidat « Statut : probable » ; un renseignement passe par
  l'aperçu et l'historique, avec sa source dans les notes marquée « à vérifier ».
- Les recherches (table `research_runs`) restent sur l'ordinateur : ni sauvegarde, ni synchronisation, ni historique.

## Limites connues

- L'IA ne lit pas les registres en images des archives : elle dit lequel ouvrir. L'image s'ajoute ensuite aux
  documents, et « Lire l'acte » la transcrit (docs/LECTURE-ACTES.md).
- Pour une famille sans page publique, la réponse est souvent « rien trouvé ».
- Pas de recherche sur téléphone : Claude Code n'y existe pas.
- Consommation observée le 24/12/2026 : environ 100 000 jetons en 30 secondes (rapide), 200 000 en une minute
  (approfondie). Elle compte dans les limites de l'abonnement.

## Départ guidé

`src/pages/StartPage.tsx`, `src/lib/start.ts`. Proposé dans un arbre vide. Six étapes, un brouillon sur l'ordinateur
(`depart.<arbre>`), puis un seul lot de changements dans l'aperçu. Ensuite l'application propose les ancêtres décédés à
qui il manque un parent ; aucune recherche ne part toute seule.

## Tester

`cargo test research`, plus deux tests ignorés pour un essai réel : `ESSAI=<dossier> cargo test essai_commande -- --ignored`
prépare la consigne et la commande, à lancer là où `claude` est connecté ; `essai_reponse` relit la réponse
(`reponse.jsonl`). Un essai réel consomme l'abonnement.
