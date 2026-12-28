# Créer l'accès Google Drive de l'application

À faire une seule fois, par le propriétaire du projet, avec son compte Google. Sans cela, l'application fonctionne
mais ne propose pas Google Drive (seulement le dossier partagé). Fonctionnement : docs/PARTAGE.md.

## 1. Projet Google Cloud

1. Ouvrir <https://console.cloud.google.com/> et accepter les conditions si c'est la première fois.
2. En haut, sélecteur de projet › **Nouveau projet** › nom « Arbre de famille » › **Créer**, puis le sélectionner.

## 2. Activer l'API Google Drive

**API et services › Bibliothèque**, chercher « Google Drive API » › **Activer**.

## 3. Écran de consentement (Google Auth Platform)

1. Menu **Google Auth Platform** (ou API et services › Écran de consentement OAuth) › **Commencer**.
2. Informations : nom de l'application « Arbre de famille », adresse e-mail d'assistance : la vôtre.
3. Audience : **Externe**. Coordonnées : votre adresse. Accepter le règlement › **Créer**.
4. **Accès aux données** › **Ajouter ou supprimer des champs d'application** › cocher
   `https://www.googleapis.com/auth/drive.file` (« Afficher, créer et supprimer ses propres fichiers… ») ›
   **Mettre à jour** › **Enregistrer**. Ne rien ajouter d'autre.
5. **Branding** : page d'accueil, règles de confidentialité et conditions d'utilisation (adresses dans docs/SITE.md),
   domaine autorisé `robinmonteil.fr` (vérifié au préalable dans Google Search Console). Google refuse de publier sans.
6. **Audience** › **Publier l'application** › Confirmer : état **En production**.
   Important : en « Test », Google coupe l'accès au bout de 7 jours et seules les adresses de test peuvent se connecter.
   Le droit `drive.file` est « non sensible » : pas de vérification Google à demander. Ne pas ajouter de logo
   (un logo déclenche une vérification de la marque).

## 4. Client OAuth « Application de bureau »

1. **Google Auth Platform › Clients** › **Créer un client**.
2. Type d'application : **Application de bureau**, nom « Arbre de famille » › **Créer**.
3. Noter l'**ID client** (`….apps.googleusercontent.com`) et le **code secret du client** (`GOCSPX-…`), ou télécharger
   le JSON. Pour une application installée, Google précise que ce « secret » n'en est pas vraiment un ; on le garde quand
   même hors du dépôt.

## 5. Donner les identifiants à la construction des installeurs

Dépôt GitHub › **Settings › Secrets and variables › Actions › New repository secret** :

- `GOOGLE_CLIENT_ID` : l'ID client ;
- `GOOGLE_CLIENT_SECRET` : le code secret.

Ou, sur l'ordinateur, dans le dépôt : `gh secret set GOOGLE_CLIENT_ID` puis `gh secret set GOOGLE_CLIENT_SECRET`
(la valeur est demandée). Les prochains installeurs proposeront Google Drive.

## 6. Client OAuth « Android » (téléphone)

Dans le **même projet** (<https://console.cloud.google.com/auth/clients>) : **Créer un client**, type **Android**.

- Nom du package : `fr.robinmonteil.genealogie`
- Empreinte SHA-1 du certificat qui signe les APK publiés :
  `69:3C:8A:F4:54:F9:DF:DC:63:5C:74:5C:17:FD:AA:27:69:59:E3:59`
  (se relit avec `apksigner verify --print-certs Arbre-de-famille-<version>.apk`)

Rien à mettre dans les secrets : Google reconnaît l'application à son nom et à sa signature. Créé le 28/12/2026. Les deux clients
doivent rester dans le même projet : c'est ce qui doit permettre au téléphone de voir les fichiers déposés par l'ordinateur
(`drive.file`). Google ne l'écrit pas noir sur blanc ; si le téléphone dit « aucun arbre » avec le bon compte, chercher là.

## Essayer sans reconstruire les installeurs

```sh
GENEALOGIE_GOOGLE_CLIENT_ID=….apps.googleusercontent.com GENEALOGIE_GOOGLE_CLIENT_SECRET=GOCSPX-… npm run tauri dev
```
