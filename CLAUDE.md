# Consignes pour Claude

Projet : application de généalogie locale (Tauri 2, cœur Rust, interface React), en français,
pour un public âgé. Répondre et écrire en français.

## Recherches généalogiques

Toute recherche pour construire ou corriger un arbre suit **docs/RECHERCHE.md**. L'essentiel :

- L'IA propose, l'acte prouve. Rien de ce que Claude dit de mémoire n'est une source.
- Chaque fait a une source citée complète (dépôt, commune, registre, cote, n° d'acte, vue,
  adresse), avec sa qualité : acte original, copie ou relevé (INSEE, tables), arbre ou
  témoignage (Geneanet…), supposition.
- Un acte lu par Claude est marqué « Lu par Claude, à vérifier » (dans l'app : *Lu par l'IA, à
  vérifier*) tant qu'une personne ne l'a pas relu mot à mot sur l'image.
- Transcrire mot à mot avant de résumer, avec `[illisible]` et `[?]`, sans compléter ce
  qu'on ne lit pas.
- Les noms s'écrivent comme dans les actes (naissance ou baptême, sinon le plus ancien acte lu) ;
  les autres orthographes vont dans la note, ligne « Autres orthographes : … ».
- Les contradictions se gardent et se discutent. L'absence d'un document est une déduction.
- Vivants (sans décès connu, nés il y a moins de 100 ans) : seulement ce que la famille donne,
  rien de plus en ligne, rien qui sorte de l'ordinateur.
- Respecter les conditions des sites (pas de robot sur Geneanet, pas d'API FamilySearch).

## Application

- Toute modification de l'arbre passe par un aperçu validé et l'historique (docs/HISTORIQUE.md).
- Jamais d'appel à l'API de Claude avec une clé : passer par Claude Code connecté à
  l'abonnement de la personne.
- Style et règles d'interface : docs/DESIGN.md. Format de sauvegarde : docs/FORMAT-SAUVEGARDE.md.
- Vérifications : `npm run lint`, `npm test`, `npx tsc -b`, et dans `src-tauri` `cargo test`
  et `cargo clippy --all-targets -- -D warnings`.
