# Version Android

L'application tourne aussi sur téléphone et tablette Android (Tauri 2). Elle est distribuée en **fichier APK**
joint à chaque version GitHub (choix de Robin, 21/12/2026) : ni Play Store ni iPhone pour l'instant.

## Installer

Sur le téléphone, ouvrir la page de la dernière version
(<https://github.com/rmonteil/genealogy/releases/latest>), toucher `Arbre-de-famille-<version>.apk`, puis accepter
« Installer des applications inconnues » pour le navigateur quand Android le demande. Pour mettre à jour, installer
l'APK de la version suivante par-dessus : les données sont gardées, à condition que les deux APK soient signés avec
**la même clé** (voir plus bas).

## Ce qui change sur Android

- Mises à jour par un APK que l'application télécharge et fait installer par Android (docs/MISES-A-JOUR.md). Le module de
  mises à jour de Tauri n'existe que sur ordinateur (dépendances
  `cfg(not(android/ios))` dans `Cargo.toml`, capacité `capabilities/desktop.json`, `isMobile` côté interface).
- Pas de bouton pour ouvrir le dossier des données, ni de synchronisation par dossier partagé : Android ne donne pas accès à un dossier libre.
- Pour passer un arbre de l'ordinateur au téléphone : synchronisation par **Google Drive** (docs/PARTAGE.md). La connexion passe par les
  services Google du téléphone (`src-tauri/src/google_android.rs`, `GooglePlugin.kt`), pas par le navigateur : Google refuse le retour par
  `127.0.0.1` aux applications Android. Il faut un client OAuth « Android » (docs/GOOGLE-DRIVE.md), lié à la clé de signature ci-dessous :
  un APK signé avec une clé d'essai ne peut pas se connecter. Sinon : sauvegarde .zip, puis « Importer un fichier ».
- Les fenêtres « Enregistrer » et « Ouvrir » d'Android renvoient des adresses `content://…` : `src-tauri/src/files.rs`
  passe par un fichier temporaire et le module fs de Tauri (sauvegarde, GEDCOM, site familial, copie d'un document, import).
- Mise en page : la barre de navigation passe en bas sous 600 px (déjà prévu par le style Robliv).

## Construire

Le projet Android généré par `tauri android init` est dans `src-tauri/gen/android` (versionné).

```sh
export ANDROID_HOME=…/android-sdk NDK_HOME=$ANDROID_HOME/ndk/<version>
rustup target add aarch64-linux-android armv7-linux-androideabi i686-linux-android x86_64-linux-android
npx tauri android build --apk        # APK non signé dans src-tauri/gen/android/app/build/outputs/apk/
npx tauri android dev                # sur un téléphone branché en mode développeur
```

La CI (`installeurs.yml`, tâche « Android (APK) ») construit l'APK universel à chaque pull request, le signe, le publie en
artefact, et le joint au brouillon de version sur une étiquette `v*`.

## Clé de signature

Android refuse d'installer une mise à jour signée par une autre clé. La clé est donc créée **une fois** et gardée :

```sh
keytool -genkeypair -keystore genealogie-android.jks -alias genealogie -keyalg RSA -keysize 2048 -validity 10000 \
  -dname "CN=Arbre de famille"
base64 -w0 genealogie-android.jks | gh secret set ANDROID_KEYSTORE
gh secret set ANDROID_KEYSTORE_PASSWORD
```

Secrets GitHub : `ANDROID_KEYSTORE` (fichier .jks en base64) et `ANDROID_KEYSTORE_PASSWORD` (mot de passe du magasin et de
la clé, alias `genealogie`). Sans eux, la CI signe les APK de pull request avec une clé d'essai jetable, et refuse de
publier une version.
