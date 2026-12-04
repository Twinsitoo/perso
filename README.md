# RonyIA — Suivi de prospection

Mini-CRM + dashboard de prospection pour l'agence d'automatisation IA RonyIA. **Accès direct, sans connexion.**

- **Dashboard** : KPI (prospects, actifs, calls de la semaine, signés du mois, CA signé, CA potentiel, conversion), objectifs mensuels, graphiques par étape et par mois, « À faire aujourd'hui », derniers prospects
- **Pipeline** : Kanban en glisser-déposer (souris et tactile), total € par colonne, raison demandée au passage en « Perdu »
- **Prospects** : tableau avec recherche, filtres (étape, priorité, source, ville), tri par colonne, import / export CSV
- **Fiche prospect** : toutes les infos, boutons Appeler / Email / LinkedIn, historique des interactions, modifier / supprimer / marquer comme perdu
- **Agenda** : calendrier mensuel des relances et calls, retards en rouge
- **Équipe** : un chef d'équipe IA fait le point chaque jour et répartit le travail entre les agents Prospection, Emails et Agenda ; il te laisse les appels et la validation des emails
- **Prospection IA** : recherche des PME de ta zone par secteur et taille (registre officiel SIRENE), score de potentiel + idée d'automatisation + accroche rédigés par l'IA, recherche web des coordonnées publiques, ajout au pipeline en un clic
- **Emails** : brouillons de premiers emails rédigés par l'IA, relus par toi, envoyés depuis ton Gmail
- **Liste d'appels** (onglet Prospects) : nom, entreprise, téléphone cliquable, accroche et résultat de l'appel en un clic
- **Paramètres** : étapes du pipeline, sources, objectifs mensuels, réglages de l'équipe d'agents, données de démo, sauvegarde / restauration

Stack : Next.js 16 (App Router) · TypeScript · Tailwind CSS 4 · shadcn/ui · Recharts · dnd-kit.

## Où sont mes données ?

Il n'y a ni compte ni base de données en ligne : **les données sont enregistrées dans le navigateur** (localStorage) de l'appareil utilisé.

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

Page **Équipe** → **Lancer ma journée** :

1. **Chef d'équipe** : il lit la situation (pipeline, objectifs du mois, prospects à appeler / à écrire, retards) et établit le plan du jour, avec une tâche par agent.
2. **Agent Agenda** : il programme une relance pour chaque prospect en cours qui n'en a pas et nettoie les prospects signés ou perdus. Il tourne aussi tout seul à chaque ouverture de l'app.
3. **Agent Prospection** : si la réserve de prospects est trop basse, il cherche des PME dans un de tes secteurs ciblés, les fait noter par l'IA et ajoute les meilleures (score ≥ 55). Puis il cherche leurs coordonnées sur le web.
4. **Agent Emails** : il rédige le premier email des prospects qui ont un email **mais pas de téléphone**.
5. **Toi** : la **liste d'appels** (onglet Prospects) pour ceux qui ont un téléphone, et la **validation des emails** (onglet Emails).

Mises à jour automatiques de l'agenda :

| Événement | Ce qui se passe |
|---|---|
| Email envoyé | Prospect en « Contacté », relance dans 3 jours ouvrés |
| Appel « Pas de réponse » | Nouvel essai le jour ouvré suivant |
| Appel « Échange, à relancer » | « Contacté », relance dans 5 jours ouvrés |
| Appel « À rappeler » / « RDV fixé » | Rappel ou RDV à la date choisie (RDV → étape « Call / Démo prévu ») |
| Appel « Pas intéressé » | Prospect en « Perdu » |

Rien ne part sans toi : chaque email est relu puis envoyé par un clic (avec confirmation). Les agents travaillent quand l'app est ouverte (bouton « Lancer ma journée ») : tes données étant stockées dans le navigateur, rien ne tourne quand l'app est fermée.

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
| `ANTHROPIC_MODEL` | Facultatif, par défaut `claude-opus-5-5` |
| `GMAIL_USER` / `GMAIL_APP_PASSWORD` | Envoi des emails depuis ton Gmail (voir ci-dessus) |

Ordre de grandeur : quelques centimes pour analyser une page de 25 entreprises ou rédiger 10 emails, quelques centimes par entreprise pour la recherche de coordonnées (recherches web incluses). Une journée lancée par le chef coûte en général moins d'un euro. Les fallbacks côté serveur sont activés : si le modèle refuse une requête, l'API la relance sur un autre modèle.

**RGPD** : la prospection B2B par email est autorisée si le message concerne l'activité professionnelle du destinataire ; mets toujours un lien ou une phrase de désinscription. L'agent ne relève que des coordonnées professionnelles publiques.

## Structure

```
app/(app)/                    Pages (dashboard, pipeline, prospects, agenda, paramètres)
components/views/             Vues des pages (lisent les données locales)
components/                   UI (shadcn/ui) et composants métier
lib/store.ts                  Données locales + toutes les actions (prospects, interactions, réglages, sauvegarde)
lib/demo-data.ts              20 prospects de démo
lib/stats.ts                  Calcul des KPI
lib/csv.ts, lib/format.ts     Import/export CSV, formats fr-FR (heure de Paris)
lib/validation.ts             Validation des formulaires
lib/agent/                    Équipe d'agents : secteurs (codes NAF), appels Claude (chef, analyse, emails, recherche web),
                              envoi Gmail, files de travail, orchestration du plan du jour
app/api/                      Routes serveur : entreprises, agent/chef, analyser, enrichir, emails, envoyer, statut
```

## Notes

- **Étapes** : « Signé » et « Perdu » sont fixes (renommables) ; les autres étapes sont libres. La date de signature se remplit automatiquement au passage en « Signé ».
- **Import CSV** : colonnes reconnues : Entreprise (obligatoire), Contact, Poste, Email, Téléphone, LinkedIn, Site web, Ville, Secteur, Source, Étape, Montant estimé, Priorité, Prochaine relance, Besoins. Séparateur `,` ou `;`. L'export s'ouvre directement dans Excel.
- **Plus tard** : pour retrouver les mêmes données sur tous tes appareils, il faudra brancher une base en ligne (ex. Supabase). La première version avec Supabase est dans l'historique Git (commit initial).
