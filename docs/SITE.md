# Site public (genealogie.robinmonteil.fr)

Dossier `site/` : page d'accueil, règles de confidentialité et conditions d'utilisation, exigées par Google pour publier
l'écran de consentement de la synchronisation Google Drive (Google Auth Platform › Branding). HTML et CSS seuls, mêmes
jetons de couleur que l'application. Publié sur GitHub Pages par `.github/workflows/site.yml` à chaque modification de
`site/` sur `main`.

Adresses à donner à Google :

- Page d'accueil : <https://genealogie.robinmonteil.fr/>
- Règles de confidentialité : <https://genealogie.robinmonteil.fr/confidentialite.html>
- Conditions d'utilisation : <https://genealogie.robinmonteil.fr/conditions.html>
- Domaine autorisé : `robinmonteil.fr` (vérifié dans Google Search Console, propriété de type « Domaine »)

Exigences de Google à garder en tête si on modifie les pages : la page d'accueil décrit l'application, est publique,
est sur un domaine vérifié et donne le lien vers les règles de confidentialité ; les règles de confidentialité sont sur
le même domaine, disent comment l'application accède, utilise, conserve et partage les données Google, et contiennent la
phrase sur l'utilisation limitée (Limited Use). Si l'application demande un jour un autre droit que `drive.file`, mettre
la page à jour **avant**.

Mise en place, une seule fois (faite à la main par le propriétaire) :

1. GitHub › Settings › Pages › Source : **GitHub Actions** ; Custom domain : `genealogie.robinmonteil.fr` ; puis
   « Enforce HTTPS » une fois le certificat prêt.
2. Cloudflare › DNS de robinmonteil.fr : enregistrement `CNAME` `genealogie` → `rmonteil.github.io`, **DNS only**
   (nuage gris), sinon GitHub ne peut pas créer le certificat HTTPS.
3. Google Search Console : propriété « Domaine » `robinmonteil.fr`, vérifiée par l'enregistrement `TXT` proposé
   (à ajouter chez Cloudflare), avec le compte Google propriétaire du projet Google Cloud.
