# Règles de recherche généalogique (avec Claude ou une autre IA)

Ces règles valent pour toute recherche faite par Claude pour construire un arbre (celui de
Robin ou un autre), et pour les fonctions de l'application qui touchent aux preuves. Elles
résument des normes reconnues, adaptées à ce projet :

- le **Genealogical Proof Standard** (GPS) du Board for Certification of Genealogists :
  recherche raisonnablement exhaustive, citations complètes, analyse et recoupement,
  résolution des contradictions, conclusion écrite ;
- le modèle d'analyse d'**Evidence Explained** (Elizabeth Shown Mills) : on distingue la
  *source* (originale ou dérivée), l'*information* (de première main ou rapportée) et la
  *preuve* (directe, indirecte ou négative) ;
- les **Guiding Principles for Responsible AI in Genealogy** de la Coalition for Responsible
  AI in Genealogy (CRAIGEN), adoptés par la NGS en mai 2025 et soutenus par le BCG et
  l'APG : exactitude, transparence, vie privée, formation, respect des règles ;
- la position de la CRAIGEN sur les images retouchées ou générées (novembre 2025) ;
- les recommandations françaises sur les personnes vivantes (CNIL, Geneawiki).

Les liens sont en bas de page.

## 1. L'IA propose, l'acte prouve

- Ce que Claude dit de mémoire, ou déduit, n'est jamais une source. C'est une piste.
- Un fait n'entre dans l'arbre qu'avec une source citée : un acte, un relevé, un index, un
  arbre en ligne ou un témoignage. La qualité de la preuve (Acte original, Copie ou relevé,
  Arbre ou témoignage, Supposition) dit ce que vaut cette source.
- Un arbre en ligne (Geneanet, FamilySearch…) est une **source dérivée d'auteur** : qualité
  « Arbre ou témoignage », statut « probable » au mieux, jamais « prouvé ».
- Un index (fichier INSEE des décès, tables décennales, relevés de cercles) est une
  **copie** : qualité « Copie ou relevé ». Il oriente vers l'acte, il ne le remplace pas.
- « Prouvé » veut dire : l'acte original a été lu, et rien ne le contredit. Un seul acte
  qui contredit les autres se discute dans la note, il ne s'efface pas.

## 2. Lire un acte avec Claude

Les erreurs de lecture d'une IA sont **plausibles** : un prénom voisin, une date décalée
d'un jour, un « 1 » lu « 7 ». Elles passent inaperçues bien plus que celles d'un logiciel
de reconnaissance classique. D'où ces règles :

1. **Donner le contexte** avant de lire : commune, année, type d'acte, noms attendus,
   langue (latin, allemand en Moselle 1871-1918…).
2. **Transcrire d'abord, mot à mot**, ligne par ligne, sans corriger l'orthographe, avec
   `[illisible]` et `[?]` là où c'est douteux. Traduire ou résumer seulement ensuite, à
   partir de la transcription.
   Acte dans une autre langue : garder la transcription dans sa langue, et ajouter après elle
   `Traduction (faite par Claude, à vérifier) : « … »`, complète, sans rien deviner.
3. **Ne rien compléter** : un nom ou une date qu'on ne lit pas reste `[illisible]`, même si
   l'arbre « attend » une valeur. Ne pas laisser l'arbre souffler la lecture.
4. **Noms, dates, lieux, âges et filiations** se relisent un par un sur l'image, de
   préférence en zoomant, et se recoupent avec la table annuelle ou décennale quand elle
   existe.
5. **Dire qui a lu** : toute lecture faite par Claude est marquée « Lu par l'IA, à
   vérifier » dans l'application (champ *Qui a lu l'acte ?* de la source citée), et dans les
   notes par la mention « Lu par Claude, à vérifier ». Elle ne passe à « Lu par l'IA,
   vérifié » qu'une fois relue mot à mot par une personne sur l'image. Jusque-là, le fait
   compte comme « À vérifier », même si l'acte est un original.
6. Garder l'**image de l'acte** dans les documents de la fiche, avec sa référence complète
   (dépôt, commune, registre, cote, numéro d'acte, vue), pour que la relecture soit possible.

## 3. Citer complètement

Une citation doit permettre à quelqu'un d'autre de retrouver l'acte en quelques minutes :

> Archives départementales du Lot, état civil de Cardaillac, naissances 1888, 4 E 870,
> acte n° 13, vues 3 et 4, https://archives.lot.fr/… — Lu par Claude, à vérifier.

- Qui l'a produit (dépôt), quoi (commune, type, années), où (cote, numéro d'acte, vue),
  l'adresse si elle est stable, et qui l'a lu.
- Un arbre en ligne se cite avec le pseudonyme de son auteur, l'adresse de la fiche, et la
  date de consultation. Noter ses propres sources s'il en donne (« relevés du cercle de
  Moselle »).
- Dans l'application, chaque fait cité devient une **source citée** (écran Sources), pas
  seulement une ligne de note. L'écran Sources sait reprendre les lignes « Source : » des
  notes : écrire les notes dans ce format aide.

## 4. Analyser, recouper, résoudre

- Pour chaque information, se demander qui l'a donnée et s'il y était : l'âge d'un défunt
  donné par un voisin vaut moins que la date de naissance donnée par le père.
- Une filiation se prouve souvent par **plusieurs preuves indirectes** (mariage qui nomme
  les parents, recensement, témoins, parrains). Les écrire ensemble dans une hypothèse de
  l'espace Recherches.
- Une **piste** ne va dans l'arbre (en pointillé) que si elle désigne une **personne précise** avec un **lien précis**. Écrire
  pourquoi on y pense, la source, ce qui va contre, et ce qu'il manque pour la prouver. Une légende reste une hypothèse
  « Autre chose ». Une piste qui ne tient pas est écartée avec sa raison, jamais effacée.
- L'**absence** d'une information est une preuve négative, qui reste une déduction : « absent
  du fichier INSEE » ne prouve ni qu'une personne vit encore, ni qu'elle est morte à
  l'étranger. Le noter comme supposition.
- Deux personnes de même nom à la même époque dans la même commune sont fréquentes :
  vérifier les parents, l'âge, le métier, les témoins avant de fusionner.
- Les contradictions (deux dates, deux orthographes) se gardent dans la note avec les
  sources de chaque version, et la conclusion dit pourquoi on en retient une.
- **Les noms s'écrivent comme dans les documents**, pour toutes les personnes. Le nom affiché est
  celui de l'acte de naissance ou de baptême ; sans cet acte, celui du plus ancien acte lu. Si aucun
  acte n'a été lu, on garde le nom de la source (arbre en ligne, famille), sans deviner. Un nom
  décliné en latin est mis au nominatif, et la note le dit. Les autres façons de l'écrire vont dans
  la note, sur une ligne `Autres orthographes : …`, que la recherche de personnes lit aussi.

## 5. Recherche raisonnablement exhaustive

Avant de déclarer « prouvé » un lien entre deux générations, avoir cherché au moins :
l'acte de naissance ou de baptême de l'enfant, l'acte de mariage des parents, et, quand ils
existent, le mariage de l'enfant (qui nomme ses parents) et un recensement. Si une piste est
bloquée (registre lacunaire, archives non en ligne), l'écrire dans la note ou dans
l'hypothèse : c'est utile à la prochaine recherche.

## 6. Personnes vivantes et vie privée

- Est présumée vivante toute personne sans décès connu née il y a moins de 100 ans.
- Sur les vivants, on ne note que ce que la famille donne. Pas de recherche active en ligne
  à leur sujet, et pas de dates ou lieux de naissance de mineurs dans ce qui sort de
  l'ordinateur (site partagé, exports envoyés à d'autres).
- Ne pas envoyer à une IA plus que nécessaire sur les vivants : pour lire un acte ancien,
  seule l'image de l'acte est utile.
- Le site familial (docs/PARTAGE.md) masque les détails des vivants par défaut : le garder.
- Les mentions marginales sensibles (divorce, légitimation, reconnaissance) des actes de moins
  de 100 ans ne se publient pas.

## 7. Images

- Une photo retouchée, colorisée ou « restaurée » par une IA est **étiquetée** comme telle,
  **cite** l'original, et sert d'**illustration**, jamais de preuve d'identité, de date ou de
  lieu. L'original reste dans les documents.
- Une image générée par une IA (portrait imaginé, scène reconstituée) n'est jamais mise sur la
  fiche d'une personne réelle comme si c'était elle.

## 8. Respect des sites et des règles

- Respecter les conditions d'utilisation des sites : Geneanet interdit l'accès automatique
  (ouvrir seulement une recherche dans le navigateur), FamilySearch réserve son API aux
  partenaires, les archives départementales ont leurs licences de réutilisation.
- L'application n'appelle jamais l'API de Claude avec une clé : elle passe par Claude Code
  connecté à l'abonnement de la personne (docs/LECTURE-ACTES.md, quand il existe).
- Toute modification de l'arbre passe par l'aperçu et l'historique, y compris celles qui
  viennent d'une recherche faite par Claude.

## 9. Ce que l'application en fait

- **Qui a lu l'acte ?** : chaque source citée indique si l'acte a été lu par une personne, par
  une IA (à vérifier) ou par une IA puis relu. L'écran Sources a un filtre « Lu par l'IA, à
  vérifier » pour faire les relectures d'un coup.
- **Niveau de preuve par fait** : sur la fiche, la naissance, le mariage et le décès
  affichent « Vu sur l'acte », « D'après un relevé », « À vérifier » ou « Sans source »,
  d'après la meilleure source citée. Une lecture par l'IA non relue compte comme « À
  vérifier » (src/lib/proof.ts).
- La reprise des sources depuis les notes reconnaît « Lu par Claude, à vérifier » (et
  « relu sur l'acte ») et règle ce champ toute seule.

- **Recherches avec l'IA** : l'application lance elle-même une recherche sur une personne décédée et ne garde
  que ce qui a une source (docs/RECHERCHE-IA.md).

## Références

- Coalition for Responsible AI in Genealogy, *Guiding Principles for Responsible AI in
  Genealogy*, adoptés par la NGS : https://www.ngsgenealogy.org/wp-content/uploads/2026/01/Responsible-Use-of-AI.pdf
- CRAIGEN, *Guidelines for the Responsible Use of AI in Genealogy in 2026*, avec la position
  *Protecting Trust in Historical Images* : https://genealogy.org.nz/filescust/CMS/Resources/guidelines-for-the-responsible-use-of-artificial-intelligence-ai-in-genealogy-in-2026-broderick.pdf
- Board for Certification of Genealogists, interprétation sur l'IA (juillet 2024) :
  https://bcgcertification.org/bcg-ai-portfolio-july-2024
- Genealogical Proof Standard : https://en.wikipedia.org/wiki/Genealogical_Proof_Standard
- NGS Monthly, *The Great Mix-Up: Sources, Information, Evidence, and Proof* :
  https://ngsmonthly.ngsgenealogy.org/the-great-mix-up-sources-information-evidence-and-proof/
- Family Locket, *What Genealogists Are Saying About AI Transcription of Foreign Language
  Documents* : https://familylocket.com/what-genealogists-are-saying-about-ai-transcription-of-foreign-language-documents/
- CNIL, *Archives publiques sur Internet : quelles sont les données personnelles concernées ?* :
  https://www.cnil.fr/fr/archives-publiques-sur-internet-quelles-sont-les-donnees-personnelles-concernees
- Geneawiki, *Confidentialité* : https://fr.geneawiki.com/wiki/Confidentialit%C3%A9
