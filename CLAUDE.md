@AGENTS.md

# Logiciel de prospection TwinIA (repo `perso`)

## Contexte business

TwinIA vend des **infrastructures IA en abonnement** (2 000 à 6 000 €/mois selon la taille) et des **agents IA seuls** (à partir d'environ 500 €).
Rony décroche des **rendez-vous par téléphone**. Les RDV se font ensuite en Google Meet avec une équipe partenaire, qui s'occupe de la démo et de la preuve sociale.
**Zone de Scout** (Paramètres → Équipe d'agents IA) : toute la France, région lyonnaise (69, 01, 38, 42), une région ou des départements au choix, stockée en liste dans `agent.departement` (`lib/core/zones.ts`). **Taille** (même carte) : tranches 1-9, 10-19, 20-49, 50-99, 100+ salariés (`SIZES`, `normalizeSizes`, `sizeCodes`, `sizesFocus` dans `lib/agent/sectors.ts`). Choisies à la main, elles remplacent les tailles par défaut des garages et VO (plancher de CA abaissé à 250 k€ / 400 k€) et l'IA ne pénalise plus la petite taille. Scout garde sa page du registre par secteur, zone et tailles.
Secteurs prospectés : BTP, cabinets et centres dentaires, restaurants, **garages & carrosseries**, **revendeurs automobiles**, **agences d'intérim** (clé `interim`, NAF 78.20Z). Pour l'intérim, Scout cherche dans toute la France les PME de 1,5 M€ de CA et plus (`categorie_entreprise=PME`, `ca_min`), sans filtre d'effectif (il compte les intérimaires), et écarte les franchises des grands réseaux (`INTERIM_NETWORKS` dans `lib/server/sirene.ts`). Le score juge l'intérim sur le CA. **Garages & carrosseries** (clé `auto`, NAF 45.20A) : garages indépendants de 6 à 49 salariés, CA de 0,8 à 6 M€, 2 établissements max ; franchises, réseaux et spécialistes (pneus, pare-brise, dépannage, lavage) écartés sur le nom ET les enseignes (`AUTO_NETWORKS`, `enseignesOf`). **Revendeurs automobiles (VO)** (clé `vo`, NAF 45.11Z) : PME de 3 à 19 salariés, CA de 1,5 à 12 M€, concessions de marque et grands groupes écartés (`VO_NETWORKS`).

Objectif de l'app : passer de « j'ai une liste de numéros » à « j'ai X RDV qualifiés par semaine », avec le moins de friction possible pendant les sessions d'appels.

Interface **en français**, rapide pendant les appels : gros boutons, raccourcis clavier, zéro clic inutile.

**Règles de travail :**
- Une phase = un commit, avec build OK et écrans vérifiés.
- On ne supprime rien sans le demander.
- Jamais de clé API dans le code.
- On ne prospecte que des **professionnels**, sur leur ligne pro. Un « ne plus appeler » est définitif.
- **Fiche morte = sans téléphone OU sans nom du gérant** (`lib/core/reach.ts`). Elle ne sort jamais dans les appels (`callQueue`), le tableau ne montre par défaut que les appelables, et « Les écarter » la passe en Perdu (rien n'est supprimé).
- Les agents IA (Scout, Lynx, Plume, Atlas) ne travaillent **jamais tout seuls** : seulement sur « Lancer maintenant » / « Tout lancer » (crédits). Lancé à la main, un agent enchaîne ses passages sur le serveur tant qu'il a du travail (`chainOnServer` dans `lib/agent/autopilot.ts`, 30 passages max) ; « Tout lancer » fait Scout → Lynx → Plume dans l'ordre, Atlas et Chrono en parallèle. Seul Chrono (agenda, sans IA) passe le matin.
- **Gérant vérifié au registre** avant d'appeler (`lib/server/manager-check.ts`, route `/api/gerant/verifier`, gratuit, sans IA) : le mode appel vérifie la session au lancement ; si le gérant a changé, la fiche est corrigée (`lib/core/verify.ts`, l'ancien est gardé en ligne « Ancien gérant (plus en poste) : »). Bouton « Plus le gérant » en mode appel.
- Thème : clair **blanc & orange** par défaut (`app/globals.css`), sombre en gris chaud.

## Stack

- Next.js **16.4** (App Router). Lis `node_modules/next/dist/docs/`, voir AGENTS.md.
- React 19, TypeScript, Tailwind CSS 4, shadcn/ui (base-ui), lucide-react, Recharts, dnd-kit, sonner.
- IA : `@anthropic-ai/sdk`, avec Claude et l'outil de recherche web, dans `lib/agent/claude.ts`.
- Données : Supabase (PostgREST appelé en `fetch`, sans SDK, dans `lib/server/supabase.ts`) et une copie locale dans le navigateur (localStorage).
- Emails : Gmail via nodemailer (`lib/agent/mail.ts`).
- Hébergement : Vercel. Projet `perso`, URL https://perso-gold.vercel.app, déployé à chaque push sur `main` (github.com/Twinsitoo/perso).
- Moteur des agents : `lib/server/engine.ts`. Il est appelé par un cron Vercel (`vercel.json`), par n8n (`n8n/ronyia-moteur.json`) ou par l'app ouverte.

## Commandes (PowerShell ou Git Bash, Windows)

```
npm install
npm run dev      # http://localhost:3000. Attention : .env.local contient ANTHROPIC_API_KEY, donc les agents dépensent des crédits
npm run build    # vérification avant chaque commit
npm run lint
git push         # = déploiement Vercel
```

**Aperçu de design sans dépenser de crédits :** la config de lancement `ronyia-design` démarre `next dev -p 3001` avec toutes les clés vidées. Ensuite, charge les données de démo dans Paramètres → Données de démo.

Python n'est pas installé. Pour les scripts ponctuels, utilise node.

## Structure

- `app/(app)/*` : les pages (dashboard `/`, `/prospects`, `/prospects/[id]`, `/pipeline`, `/agenda`, `/agents`, `/recherche`, `/emails`, `/parametres`).
- `app/api/*` :
  - `data` : synchro du navigateur vers Supabase, par diff ;
  - `agent/*` : appels IA depuis le navigateur ;
  - `engine/*` : moteur serveur, cron et run manuel ;
  - `entreprises` : recherche dans le registre ;
  - `couts` : suivi des coûts.
- `lib/core/data.ts` : opérations pures sur les données (`AppData`), partagées entre le navigateur et le serveur.
- `lib/store.ts` : store côté navigateur (localStorage). Contient `logCall`, `CALL_OUTCOMES`, la sauvegarde et la restauration.
- `lib/sync.ts` : synchro avec `/api/data`.
- `lib/server/data.ts` :
  - `loadData` / `saveDiff` / `mutate` ;
  - corbeille : avant toute suppression, les prospects sont copiés dans `app_state` sous la clé `corbeille:<ISO>`.
- `lib/agent/queues.ts` : files de travail (`callQueue` triée par contact direct puis score, `blockedIds`, `scoreOf`, `missingContacts`…).
- `lib/core/score.ts` : score 0–100 et offre suggérée (infra / agent seul), poids dans `settings.scoring`.
- `lib/core/dnc.ts` : liste « ne plus appeler » (`settings.do_not_call`) et dédoublonnage (téléphone, nom + adresse/ville, fiche Google).
- `lib/server/sirene.ts` : registre officiel gratuit (recherche-entreprises.api.gouv.fr). Fournit dirigeant, tranche d'effectif, CA, date de création. Gère les erreurs 429 en réessayant.
- `lib/server/places.ts` : Google Places API (New), Text Search. Donne le téléphone, le site et les horaires. Facultatif.
- `lib/server/fullenrich.ts` : mobile du gérant en dernier recours. Payant et facultatif.
- `components/agent/call-list.tsx` (liste d'appels), `call-session.tsx` (mode appel plein écran : script, objections, résultats 1 à 7, compteur du jour) et `focus-modes.tsx` (coque plein écran, validation express des emails).
- Colonnes de ciblage (phase 1) : `address`, `mobile_perso`, `legal_form`, `google_rating`, `google_reviews`, `google_place_id`, `establishments`, `headcount`, `revenue`, `call_status`, `call_attempts`. Si la migration n'est pas passée, `lib/server/data.ts` retombe sur les anciennes colonnes (ces champs ne sont alors pas sauvegardés côté serveur).
- Si une colonne manque dans Supabase (migration pas encore passée), `upsertProspects` la retire et réessaie : le reste est enregistré.
- `supabase/schema.sql` : schéma de la base. Toute nouvelle colonne doit y être ajoutée, puis exécutée par Rony dans l'éditeur SQL de Supabase.

## Données

Tables : `call_log` (journal d'appels, ajout seul : un trigger refuse modification et suppression), `prospects`, `interactions` (type call/email/linkedin/rdv/test avec des notes ; un test porte « Résultat : … » en 1re ligne), `drafts` (emails), `app_state` (clé/valeur : `settings`, `plan`, `corbeille:*`), `engine_state`, `agent_log`.

- Les **étapes du pipeline** sont configurables (`settings.stages`, de type open/won/lost). Le statut d'un prospect est `stage`.
- Les infos supplémentaires d'un prospect sont aujourd'hui stockées sous forme de **lignes préfixées dans `needs`** :
  - « Accroche : », « Activité : », « Idée d'automatisation : » ;
  - « Samedi : », « Contact direct : », « Standard : », « Email accueil : », « LinkedIn entreprise : ».
- `linkedin_url` = profil LinkedIn du **gérant** (`linkedin.com/in/`). La page entreprise, si on l'avait, est déplacée dans la ligne « LinkedIn entreprise : ».
- Les écritures serveur ne suppriment jamais de lignes. Les suppressions ne viennent que des diffs envoyés par le navigateur : « Tout effacer », « Vider les prospects », « Restaurer », supprimer un prospect.
- « Vider les prospects » (Paramètres → Sauvegarde, `clearProspects` du store) supprime prospects, historiques, brouillons et plan, garde tous les réglages (code d'accès, secteurs, scripts, « ne plus appeler »), puis remet à zéro les compteurs des agents (`resetAgentCounters`, route `/api/engine/reset`). Scout garde sa page dans le registre.

## Agents

- **Atlas** : plan du jour.
- **Scout** : trouve des entreprises dans le registre.
- **Lynx** :
  - coordonnées (Places, puis recherche web) ;
  - contact direct du gérant ;
  - le gérant lui-même : nom complet, fonction, profil LinkedIn personnel (`findManager`, passe « g: » pour les fiches déjà en place). Les 6 données du gérant (prénom, nom, fonction, LinkedIn, ligne directe, email nominatif) sont dans `lib/core/manager.ts`, affichées par `components/prospects/manager-card.tsx` ;
  - horaires du samedi ;
  - FullEnrich en dernier recours.
- **Plume** : rédige les emails, toujours relus par Rony avant envoi.
- **Chrono** : agenda des relances.

## Variables d'environnement (Vercel et .env.local, jamais dans le code)

| Variable | Rôle |
|---|---|
| `ANTHROPIC_API_KEY`, `ANTHROPIC_MODEL`, `ANTHROPIC_FAST_MODEL` | IA (facultatif : `ANTHROPIC_MODEL` et `ANTHROPIC_FAST_MODEL`) |
| `AGENT_ACCESS_CODE` | code d'accès aux fonctions IA et aux données partagées |
| `SUPABASE_URL`, `SUPABASE_SECRET_KEY` | base partagée |
| `GMAIL_USER`, `GMAIL_APP_PASSWORD` | envoi des emails validés |
| `GOOGLE_PLACES_API_KEY` | Google Places (facultatif) |
| `FULLENRICH_API_KEY`, `FULLENRICH_PER_DAY` | mobile du gérant (facultatif, payant) |
| `CRON_SECRET` | protège les routes cron |

## Pièges connus

- Ne jamais utiliser de suppression par plage avec `sed`, ni d'édition par numéro de ligne. Utilise l'outil d'édition.
- Les logs Vercel (offre Hobby) ne remontent qu'à 1 h. Pour les filtrer, cherche « moteur » ou « [diag] ».
- Un `console.log("[diag]")` temporaire traîne dans l'étape agenda de `engine.ts`. À retirer quand la récupération des prospects supprimés sera faite.

## Avancement de la refonte (prompt `prompt-claude-code-prospection.md`)

- [x] Phase 0 : exploration et CLAUDE.md
- [x] Phase 1 : fiches prospects et ciblage (score `lib/core/score.ts`, liste « ne plus appeler » + doublons `lib/core/dnc.ts`, import Google Maps `/api/places` + `components/prospects/places-import.tsx`, fiche `targeting-card.tsx`)
- [x] Phase 2 : test appel (`lib/core/test-call.ts` : résultats, accroche générée, créneaux par secteur ; interaction de type `test` ; `test-call-dialog.tsx`, panneau `test-now-panel.tsx` sur /prospects ; `hookFor` dans `queues.ts`)
- [x] Phase 3 : mode session d'appels (`components/agent/call-session.tsx` ; 7 résultats et règles dans `lib/core/calls.ts` + `logCall` du store ; scripts et objections `lib/core/scripts.ts`, modifiables dans Paramètres ; journal `call_log` en ajout seul via `/api/call-log`, migration `2026-12-09-phase3-journal-appels.sql`)
- [x] Phase 4 : relances email (« envoyez un mail » → brouillon immédiat `lib/core/followup.ts` puis réécrit par Plume `/api/agent/relance` ; relances téléphone J+2, J+5 puis froid via `mailChain` dans `logCall` ; lien vidéo `video_url` + migration `2026-12-09-phase4-video.sql` ; mailto si Gmail absent ; 10 emails max par envoi groupé)
- [ ] Phase 5 : brief RDV
- [ ] Phase 6 : conformité
- [ ] Phase 7 : statistiques
