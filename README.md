# Notre arbre de famille 🌳

Application web de généalogie pensée pour être **simple et lisible par toute la famille, y compris les personnes âgées**.
Même style que [Robliv](https://github.com/rmonteil/robliv) (Material 3, bleu calme, clair/sombre), avec une taille de texte
réglable et de grands boutons. Règles d'interface : [`docs/DESIGN.md`](docs/DESIGN.md).

## Fonctionnalités (v1)

- **Connexion** avec Google ou par e-mail (lien magique **et** code à 6 chiffres, plus simple quand l’e-mail est ouvert sur un autre appareil).
- **Vue « lignée »** centrée sur une personne : ancêtres en éventail au-dessus (jusqu’à 5 générations), conjoint(s) à côté,
  enfants et petits-enfants en dessous. Un clic sur une personne recentre l’arbre sur sa famille. Zoom, déplacement à la souris, recherche par nom.
- **Cases « + Ajouter le père / la mère / un enfant / un conjoint »** directement dans l’arbre ; on peut créer une nouvelle personne ou relier quelqu’un déjà présent.
- **Fiche personne** : photo, dates et lieux (dates libres : « vers 1850 », « 12/03/1921 »), métier, son histoire, famille proche, documents.
- **Documents** : photos, actes, lettres, PDF… (glisser-déposer, 50 Mo max par fichier), rattachés à une ou plusieurs personnes,
  visionneuse intégrée, « utiliser comme photo de profil ». Page de tous les documents avec filtres.
- **Partage familial** : invitation par e-mail avec deux rôles (« peut seulement regarder » / « peut aussi modifier »).
  La personne invitée se connecte avec cette adresse et l’arbre apparaît automatiquement.

## Technique

| Élément | Choix |
|---|---|
| Interface | React 19 + Vite + TypeScript (application monopage, réutilisable telle quelle dans Tauri) |
| Base de données, auth, fichiers | Supabase (Postgres + RLS, Auth, Storage privé) |
| E-mails | Resend, branché comme SMTP de Supabase Auth |
| Hébergement | Cloudflare Pages (le DNS de robinmonteil.fr y est déjà) |

- `supabase/migrations/` : schéma complet (arbres, membres, invitations, personnes, liens parent-enfant, unions, documents) avec politiques RLS
  et politiques du bucket `documents`. Chaque fichier est rangé sous `<id de l’arbre>/…` et n’est lisible que par les membres de l’arbre.
- `supabase/templates/` : e-mails de connexion en français (bouton + code).
- `src/lib/layout.ts` : calcul de la disposition de l’arbre (testé dans `layout.test.ts`).

```bash
cp .env.example .env.local   # puis remplir l’URL et la clé publique Supabase
npm install
npm run dev                  # http://localhost:5173
npm test
npm run build                # sortie dans dist/
```

## Mise en production — étapes à faire avec tes comptes

Adresse : **https://genealogie.robinmonteil.fr**.

### 1. Supabase

1. Créer un projet (région Europe, ex. Paris `eu-west-3`).
2. **SQL Editor** → coller et exécuter `supabase/migrations/20261219000000_schema_initial.sql`
   (ou `supabase link --project-ref <ref>` puis `supabase db push`).
3. **Project Settings → API Keys** : noter l’URL du projet et la *publishable key* (`sb_publishable_…`) pour l’étape 4.
4. **Authentication → URL Configuration** :
   - Site URL : `https://genealogie.robinmonteil.fr`
   - Redirect URLs : `https://genealogie.robinmonteil.fr/**` et `http://localhost:5173/**`
5. **Authentication → Emails → Templates** : coller `supabase/templates/magic_link.html` dans « Magic Link »
   (objet : « Votre connexion à l’arbre de famille ») et `supabase/templates/confirmation.html` dans « Confirm signup »
   (objet : « Bienvenue sur l’arbre de famille »). Vérifier que la longueur du code e-mail (OTP) est de 6 chiffres.

### 2. Resend (e-mails)

1. **Domains → Add domain** : `robinmonteil.fr` (ou un sous-domaine dédié comme `mail.robinmonteil.fr`).
2. Ajouter dans **Cloudflare → DNS** les enregistrements donnés par Resend (DKIM, SPF/MX du sous-domaine `send`, DMARC conseillé),
   en mode « DNS only » (nuage gris). Attendre la vérification.
3. **API Keys** → créer une clé avec permission « Sending access ».
4. Dans **Supabase → Authentication → Emails → SMTP Settings** : activer le SMTP personnalisé
   - Host `smtp.resend.com`, port `465`, utilisateur `resend`, mot de passe = la clé API Resend
   - Expéditeur : `noreply@robinmonteil.fr`, nom : `Arbre de famille`
5. Dans **Authentication → Rate Limits**, augmenter si besoin la limite d’e-mails par heure (elle est très basse sans SMTP personnalisé).

### 3. Google (connexion « avec Google »)

1. [Google Cloud Console](https://console.cloud.google.com/) → créer un projet → **APIs & Services → OAuth consent screen**
   (type « External », nom de l’app, e-mail de contact, domaine autorisé `robinmonteil.fr`, scopes `email`, `profile`, `openid`) puis **publier** l’application.
2. **Credentials → Create credentials → OAuth client ID** → « Web application » :
   - Authorized JavaScript origins : `https://genealogie.robinmonteil.fr`, `http://localhost:5173`
   - Authorized redirect URI : `https://<ref-du-projet>.supabase.co/auth/v1/callback`
3. **Supabase → Authentication → Sign In / Providers → Google** : activer, coller Client ID et Client Secret.

### 4. Cloudflare Pages (hébergement)

1. **Workers & Pages → Create → Pages → Connect to Git** → dépôt `rmonteil/genealogy`, branche `main`.
2. Build : framework « Vite », commande `npm run build`, dossier `dist`.
3. Variables d’environnement : `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`, et `NODE_VERSION=22`.
4. **Custom domains** → `genealogie.robinmonteil.fr` (le DNS étant chez Cloudflare, l’enregistrement est créé automatiquement).
   Rien à faire chez OVH tant que les serveurs DNS du domaine pointent vers Cloudflare.

## Et ensuite ?

- Version installable sur ordinateur avec **Tauri** (l’application est déjà une SPA statique compatible ; la connexion par code fonctionne sans configuration de liens profonds).
- Import / export **GEDCOM** pour récupérer un arbre existant (Geneanet, Hérédis…).
- Envoi automatique d’un e-mail d’invitation via Resend (fonction Edge Supabase).
- Vue « descendance complète », frise chronologique, carte des lieux.
