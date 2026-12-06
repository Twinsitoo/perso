# RonyIA — Suivi de prospection

Mini-CRM + dashboard de prospection pour l'agence d'automatisation IA RonyIA. **Accès direct, sans connexion.**

- **Dashboard** : accueil du jour (priorités, objectif du mois en anneau), KPI colorés, ton équipe IA en un coup d'œil, entonnoir du pipeline, timeline « Aujourd'hui », CA sur 12 mois, derniers prospects
- **Pipeline** : Kanban en glisser-déposer (souris et tactile), total € par colonne, raison demandée au passage en « Perdu »
- **Prospects** : tableau avec recherche, filtres (étape, priorité, source, ville), tri par colonne, import / export CSV
- **Fiche prospect** : toutes les infos, boutons Appeler / Email / LinkedIn, historique des interactions, modifier / supprimer / marquer comme perdu
- **Agenda** : calendrier mensuel des relances et calls, retards en rouge
- **Agents** : le centre de commande animé. Atlas, l'agent mère, relié à ses agents par des tentacules ; un clic sur un agent ouvre son module (rôle, chiffres, mission du jour, bouton pour le lancer) ; plan du jour en dessous
- **Prospection IA** : recherche des PME de ta zone par secteur et taille (registre officiel SIRENE), score de potentiel + idée d'automatisation + accroche rédigés par l'IA, recherche web des coordonnées publiques, ajout au pipeline en un clic
- **Emails** : brouillons de premiers emails rédigés par l'IA, relus par toi, envoyés depuis ton Gmail
- **Liste d'appels** (onglet Prospects) : nom, entreprise, téléphone cliquable, accroche et résultat de l'appel en un clic
- **Paramètres** : étapes du pipeline, sources, objectifs mensuels, réglages de l'équipe d'agents, données de démo, sauvegarde / restauration

Stack : Next.js 16 (App Router) · TypeScript · Tailwind CSS 4 · shadcn/ui · Recharts · dnd-kit.

## Où sont mes données ?

Deux modes :

- **Avec Supabase + n8n (recommandé)** : les données vivent dans ta base Supabase, les agents tournent sur le serveur 24 h/24 (même app fermée) et tout te suit sur tous tes appareils. Voir [Supabase + n8n](#supabase--n8n--agents-24-h24).
- **Sans** : les données sont enregistrées dans le navigateur (localStorage) de l'appareil utilisé, et les agents ne travaillent que quand l'app est ouverte.

Dans les deux cas, le navigateur garde une copie locale. En mode navigateur seul :

- L'app démarre vide, prête pour tes vrais prospects. Des données fictives peuvent être chargées pour une démo client dans **Paramètres → Données de démo**, puis supprimées en un clic.
- Chaque navigateur / appareil a ses propres données : ce que tu saisis sur ton PC n'apparaît pas sur ton téléphone.
- Vider les données du navigateur efface tout → utilise **Paramètres → Sauvegarde des données → Télécharger une sauvegarde** régulièrement. Le fichier `.json` se restaure en un clic, y compris sur un autre appareil.
- L'adresse Vercel est publique, mais chaque visiteur ne voit que les données de son propre navigateur (au départ, une app vide).

## Lancer en local

Prérequis : Node.js 20+.

```powershell
npm install
npm run dev
```

Puis ouvre http://localhost:3000.

## Pousser sur GitHub

```powershell
git add .
git commit -m "Mise à jour"
git push origin main
```

## Déployer sur Vercel

1. [vercel.com/new](https://vercel.com/new) → connecte-toi avec GitHub → importe le repo `perso`.
2. Garde les réglages proposés (préréglage **Next.js**), aucune variable d'environnement n'est nécessaire.
3. **Deploy**.

Ensuite, chaque `git push` sur `main` redéploie automatiquement.

## Équipe d'agents IA

Chaque agent a un nom. Ils sont déclarés dans `lib/agent/agents.ts` : pour en ajouter un, une entrée (nom, rôle, couleur, icône) et il apparaît dans l'onglet Agents.

| Agent | Rôle | Ce qu'il fait |
|---|---|---|
| **Atlas** | Agent mère | Lit la situation (pipeline, objectifs, appels, emails, retards), écrit le briefing et distribue les tâches du jour |
| **Scout** | Prospection | Cherche les PME de ta zone (registre SIRENE), les note de 0 à 100, propose l'automatisation et l'accroche |
| **Lynx** | Coordonnées | Recherche web : site, standard, email de contact, LinkedIn (infos pro publiques uniquement) |
| **Plume** | Emails | Rédige le premier email des prospects qui ont un email **mais pas de téléphone** ; tu valides, ça part de ton Gmail |
| **Chrono** | Agenda | Programme les relances, les rappels et les RDV ; tourne tout seul à chaque ouverture de l'app |
| **Toi** | Appels & closing | La liste d'appels (onglet Prospects) et la validation des emails |

Les agents IA utilisent Claude : `claude-sonnet-5-5` (rapide et économe) pour Scout et Lynx, `claude-opus-5-5` pour le plan d'Atlas et les emails de Plume (variables `ANTHROPIC_FAST_MODEL` et `ANTHROPIC_MODEL` pour changer). Le coût réel de chaque appel est compté et affiché sur la page Agents (carte « Coût de l'IA »). Chrono n'utilise pas d'IA : ses règles sont fixes (tableau ci-dessous).

### Pilote automatique (activé par défaut)

Dès que l'app est ouverte, chaque agent a sa propre boucle et travaille seul dès qu'il a du travail, sans attendre les autres ni un clic :

| Agent | Quand il se déclenche | Garde-fous |
|---|---|---|
| Atlas | Une fois par jour : briefing + tes tâches (appels, validation, relances) | Zone et clé IA requises |
| Chrono | Au démarrage puis toutes les 5 min | Aucune IA, aucun coût |
| Scout | Quand la réserve à contacter descend sous 2 × l'objectif quotidien | Objectif quotidien de prospects, 4 recherches / jour max |
| Lynx | Dès qu'un nouveau prospect n'a pas de coordonnées (par lots de 4) | 40 fiches / jour, jamais deux fois la même |
| Plume | Dès qu'un prospect n'est joignable que par email (par lots de 5) | 40 brouillons / jour, **aucun envoi sans toi** |

Ils s'enchaînent naturellement : Scout ajoute → Lynx trouve les numéros → ceux avec téléphone arrivent dans ta liste d'appels, les autres chez Plume. Page **Agents** : interrupteur général, pause et « Lancer maintenant » par agent, journal d'activité en direct. Un seul onglet pilote à la fois.

### Enchaîner vite

- **Mode appel** (Prospects, ou la pastille « appels » du Dashboard) : un prospect à la fois en plein écran, numéro cliquable, accroche, résultat au clavier (1 à 5, → pour passer, Entrée pour valider une date). Le suivant s'affiche aussitôt.
- **Validation express** (Emails) : un brouillon à la fois, modifiable ; Ctrl+Entrée = envoyer et suivant, Ctrl+→ = plus tard.

Pilote coupé, le bouton **Lancer ma journée** fait tout passer en une fois (Atlas planifie puis exécute).

Mises à jour automatiques de l'agenda :

| Événement | Ce qui se passe |
|---|---|
| Email envoyé | Prospect en « Contacté », relance dans 3 jours ouvrés |
| Appel « Pas de réponse » | Nouvel essai le jour ouvré suivant |
| Appel « Échange, à relancer » | « Contacté », relance dans 5 jours ouvrés |
| Appel « À rappeler » / « RDV fixé » | Rappel ou RDV à la date choisie (RDV → étape « Call / Démo prévu ») |
| Appel « Pas intéressé » | Prospect en « Perdu » |

Rien ne part sans toi : chaque email est relu puis envoyé par un clic (avec confirmation). Sans Supabase, les agents travaillent quand l'app est ouverte ; avec Supabase + n8n, ils tournent sur le serveur en continu.

## Supabase + n8n : agents 24 h/24

```
n8n (toutes les 5 min) ──POST /api/engine/run──▶ App Next.js (Vercel) ──▶ Supabase (prospects, brouillons, plan, journal)
                                                      ▲                         │
                                     ton navigateur ──┘  lit / écrit ◀──────────┘
```

- **Supabase** stocke les données (une table par collection). Seul le serveur de l'app y accède, avec la clé secrète ; le navigateur passe par `/api/data`, protégé par le code d'accès.
- **Le moteur** (`lib/server/engine.ts`) fait travailler Atlas, Chrono, Scout, Lynx et Plume côté serveur, avec les mêmes règles et plafonds que le pilote automatique, un verrou par agent (jamais deux passages en même temps) et un journal d'activité.
- **n8n** déclenche le moteur toutes les 5 minutes et te laisse brancher ce que tu veux derrière (notifications Telegram / Slack, Google Agenda, Sheets…).
- Si n8n ne s'est pas manifesté depuis 12 min, l'app ouverte déclenche elle-même le moteur : rien ne s'arrête.
- **Aucun email ne part tout seul** : Plume prépare des brouillons, l'envoi reste dans la Validation express.

### 1. Supabase

1. Crée un projet sur [supabase.com](https://supabase.com) (offre gratuite), région Europe (Paris / Francfort).
2. **SQL Editor → New query** : colle le contenu de `supabase/schema.sql` → **Run**.
3. **Project Settings → API Keys** : copie l'URL du projet et une clé **secret** (`sb_secret_…`). Ne la mets jamais dans le code ni dans n8n.

### 2. Variables d'environnement (`.env.local` et Vercel)

| Variable | Valeur |
|---|---|
| `SUPABASE_URL` | `https://xxxx.supabase.co` |
| `SUPABASE_SECRET_KEY` | la clé secret Supabase |
| `AGENT_ACCESS_CODE` | un code long de ton choix (obligatoire : il protège tes données et le moteur) |
| `ANTHROPIC_API_KEY`, `GMAIL_USER`, `GMAIL_APP_PASSWORD` | comme avant |

Redéploie, ouvre l'app, saisis le code d'accès dans **Paramètres → Équipe d'agents IA** : à la première connexion, l'app envoie tes données locales dans Supabase. La carte **Paramètres → Base partagée & n8n** indique l'état de la synchro.

### 3. n8n Cloud

1. **Workflows → Import from File** : `n8n/ronyia-moteur.json`.
2. Nœud **Config** : remplace `https://TON-APP.vercel.app` par l'adresse de ton app.
3. Nœud **Lancer les agents** → Credential → **Header Auth** : nom `x-agent-code`, valeur = ton `AGENT_ACCESS_CODE`.
4. **Test workflow**, puis active-le (**Active**).

La page **Agents** affiche alors « pilotés par n8n ». Branche tes notifications après le nœud « Agents qui ont travaillé » (chaque résultat contient `agent`, `ran`, `message`, `created`).

### Appeler le moteur toi-même

```
POST /api/engine/run?agent=all            # ou chef | agenda | prospection | coordonnees | emails
     en-têtes : x-agent-code: <code>, x-trigger: n8n (facultatif)
     ?force=1 ignore le délai entre deux passages (pas les plafonds du jour)
GET  /api/engine/status                   # état des agents + journal
```

### Envoi depuis Gmail

1. Active la validation en 2 étapes sur ton compte Google.
2. Crée un mot de passe d'application : [myaccount.google.com/apppasswords](https://myaccount.google.com/apppasswords) (nom : « RonyIA »).
3. Ajoute les variables `GMAIL_USER` (ton adresse Gmail) et `GMAIL_APP_PASSWORD` (les 16 caractères) dans `.env.local` et sur Vercel.

Les emails partent de ta boîte (ils apparaissent dans « Messages envoyés »), avec ta signature (Paramètres) et une phrase de désinscription ajoutée automatiquement. Limite Gmail : 500 emails par jour.

## Prospection IA

Page **Prospection IA** (ou bouton « Trouver des entreprises » dans Prospects).

1. **Recherche** (gratuite, sans clé) : secteur, département ou code postal, taille. Les données viennent de l'API officielle [Recherche d'entreprises](https://recherche-entreprises.api.gouv.fr) : nom, adresse, effectif, dirigeant, CA publié. Les entreprises qui ont refusé la prospection commerciale sont écartées automatiquement.
2. **Analyser avec l'IA** : Claude note chaque entreprise de la page (0-100) selon ton offre (Paramètres → Équipe d'agents IA), propose l'automatisation la plus utile et rédige une accroche.
3. **Trouver les coordonnées** : l'agent cherche sur le web le site, le standard, l'email générique et la page LinkedIn de l'entreprise (10 entreprises max par clic).
4. **Ajouter au pipeline** : les entreprises arrivent à l'étape « Nouveau lead », source « Agent IA », avec le score, l'idée et l'accroche dans « Besoins ». Pas de doublon (SIREN).

### Activer l'IA

Variables d'environnement (Vercel → projet → Settings → Environment Variables, puis redéployer ; en local, fichier `.env.local`) :

| Variable | Rôle |
|---|---|
| `ANTHROPIC_API_KEY` | Clé API Claude, à créer sur [console.anthropic.com](https://console.anthropic.com) (facturation à l'usage) |
| `AGENT_ACCESS_CODE` | Code de ton choix, **obligatoire en ligne** : l'app n'a pas de connexion, ce code empêche les visiteurs d'utiliser ta clé. Saisis le même dans Paramètres → Équipe d'agents IA. |
| `ANTHROPIC_MODEL` | Facultatif, modèle d'Atlas et Plume, par défaut `claude-opus-5-5` |
| `ANTHROPIC_FAST_MODEL` | Facultatif, modèle de Scout et Lynx, par défaut `claude-sonnet-5-5` |
| `GOOGLE_PLACES_API_KEY` | Facultatif, clé Google Maps (Places API) : Lynx trouve le numéro sur la fiche Google avant de chercher sur le web |
| `CRON_SECRET` | Pour la tournée du matin (Vercel Cron, `vercel.json`) : Scout vers 6 h, Lynx vers 7 h, du lundi au vendredi |
| `GMAIL_USER` / `GMAIL_APP_PASSWORD` | Envoi des emails depuis ton Gmail (voir ci-dessus) |

Ordre de grandeur : quelques centimes pour analyser une page de 25 entreprises ou rédiger 10 emails, quelques centimes par entreprise pour la recherche de coordonnées (recherches web incluses). Une journée lancée par le chef coûte en général moins d'un euro. Les fallbacks côté serveur sont activés : si le modèle refuse une requête, l'API la relance sur un autre modèle.

**RGPD** : la prospection B2B par email est autorisée si le message concerne l'activité professionnelle du destinataire ; mets toujours un lien ou une phrase de désinscription. L'agent ne relève que des coordonnées professionnelles publiques.

## Structure

```
app/(app)/                    Pages (dashboard, agents, pipeline, prospects, prospection, emails, agenda, paramètres)
components/views/             Vues des pages (lisent les données locales)
components/                   UI (shadcn/ui) et composants métier
lib/store.ts                  Données de l'app + toutes les actions (prospects, interactions, réglages, sauvegarde)
lib/core/                     Opérations métier partagées navigateur / serveur, calcul des différences à synchroniser
lib/sync.ts                   Synchro navigateur ↔ Supabase (envoi des changements, récupération toutes les 20 s)
lib/server/                   Supabase (REST), registre SIRENE, moteur des agents côté serveur
supabase/schema.sql           Tables de la base partagée
n8n/ronyia-moteur.json        Workflow n8n à importer (déclenche le moteur toutes les 5 min)
lib/demo-data.ts              20 prospects de démo
lib/stats.ts                  Calcul des KPI
lib/csv.ts, lib/format.ts     Import/export CSV, formats fr-FR (heure de Paris)
lib/validation.ts             Validation des formulaires
lib/agent/autopilot.ts        Pilote automatique : une boucle indépendante par agent, limites journalières, journal
lib/agent/agents.ts           Registre des agents (Atlas, Scout, Lynx, Plume, Chrono) : noms, rôles, couleurs
lib/agent/                    Équipe d'agents : secteurs (codes NAF), appels Claude (chef, analyse, emails, recherche web),
                              envoi Gmail, files de travail, orchestration du plan du jour
app/api/                      Routes serveur : entreprises, agent/*, data (synchro), engine/run et engine/status (moteur)
```

## Notes

- **Étapes** : « Signé » et « Perdu » sont fixes (renommables) ; les autres étapes sont libres. La date de signature se remplit automatiquement au passage en « Signé ».
- **Import CSV** : colonnes reconnues : Entreprise (obligatoire), Contact, Poste, Email, Téléphone, LinkedIn, Site web, Ville, Secteur, Source, Étape, Montant estimé, Priorité, Prochaine relance, Besoins. Séparateur `,` ou `;`. L'export s'ouvre directement dans Excel.
