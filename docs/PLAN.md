# Plan de la refonte « prospection TwinIA »

Statut : **en attente de validation**. Aucune phase n'est codée.

## Ce qui existe et ce qu'on réutilise

| Existant | Réutilisé pour |
|---|---|
| Fiches prospects, historique des interactions, étapes de pipeline configurables, import/export CSV | Phase 1 : on enrichit, on ne repart pas de zéro |
| Registre officiel SIRENE, **gratuit** : dirigeant, tranche d'effectif, CA, date de création ; nature juridique disponible mais pas encore lue | Phase 1 : remplace Pappers. Pappers reste en option si tu veux plus de précision |
| Google Places (`lib/server/places.ts`) : téléphone, site, horaires | Phase 1 : import par secteur + ville (on ajoute note, nombre d'avis, adresse) |
| Lynx : contact direct du gérant (recherche web IA + FullEnrich) | Phase 1 : alimente « décideur identifié » |
| Liste d'appels + **mode appel plein écran avec raccourcis 1–5** (`focus-modes.tsx`) | Phase 3 : on l'étend au lieu de le refaire |
| `logCall` (résultat d'appel → étape, relance) | Phases 3 et 6 |
| Plume (emails IA relus avant envoi, Gmail) + validation express | Phase 4 |
| Chrono (agenda des relances) | Phases 3 et 4 (rappels automatiques) |
| Dashboard, coûts IA, objectifs | Phase 7 |

**Ce qui coince aujourd'hui :**
- Les infos en plus sont stockées en lignes de texte dans `needs`. Pas fiable pour trier, scorer ou faire des stats, il faut de vraies colonnes.
- Les statuts d'appel sont limités à 5 résultats, et il n'y a pas de journal d'appels inviolable.

**Recommandation : adapter, pas refondre.** Le socle (données, synchro, moteur, UI) est sain et déjà en prod. Une refonte ferait perdre les agents et la synchro pour rien.

## Décisions à prendre avant de coder

1. **Taille des cibles.** Le nouveau brief veut « BTP 15+ salariés en priorité », alors que Scout filtre aujourd'hui sur **1 à 19 salariés** (ta demande du 7 déc.). Proposition : on retire le filtre de taille, on laisse le **score** classer, et les petites structures sont étiquetées « offre agent seul ».
2. **Email obligatoire.** Aujourd'hui Lynx écarte les leads sans email. Avec la prospection 100 % téléphone, proposition : l'email devient un **bonus**, pas une condition.
3. **Secteurs.** On limite Scout et l'import à BTP, dentaire et restaurant. Les autres secteurs disparaissent des réglages, mais on ne supprime aucun prospect existant.
4. **Statut d'appel et étape du pipeline.** Proposition : un nouveau champ `call_status` (à appeler / pas décroché / barrage / rappeler / pas intéressé / envoyez un mail / RDV pris / ne plus appeler / froid), à côté de l'étape commerciale du pipeline, qui reste. « RDV pris » fait avancer l'étape automatiquement.
5. **Nom.** L'app s'appelle « RonyIA », les scripts disent « TwinIA ». On renomme l'interface en TwinIA ?
6. **Ordre des phases.** Proposition : la **liste « ne plus appeler » et le journal d'appels (phase 6) arrivent dès les phases 1 et 3**. Ils sont la base légale, inutile de les ajouter après coup.

## Phases

Chaque phase donne lieu à un commit, avec un build qui passe et une vérification à l'écran.

### Phase 1 : fiches prospects et ciblage
- **Base de données** (SQL à exécuter dans Supabase, je te le donne prêt à coller) :
  - nouvelles colonnes sur `prospects` : `address`, `mobile_perso` (bool), `legal_form`, `google_rating`, `google_reviews`, `establishments`, `headcount`, `revenue`, `has_website`, `call_status`, `call_attempts`, `score`, `offer_tier` (infra / agent seul), `loom_url` ;
  - nouvelle table `do_not_call` (téléphone normalisé, nom, date).
- **Fichiers** : `types/database.ts`, `supabase/schema.sql`, `lib/server/data.ts` (colonnes), `lib/core/data.ts`, `lib/server/places.ts` (import par secteur + ville), `lib/server/sirene.ts` (nature juridique), nouveau `lib/core/score.ts`, formulaire et fiche prospect, Paramètres (poids du score), `lib/csv.ts` (dédoublonnage).
- **Score 0–100** : critères et poids modifiables dans les réglages, règles par secteur comme dans le brief.
- **Reprise de l'existant** : les lignes de `needs` sont migrées vers les colonnes par une opération de réparation. Rien n'est perdu.
- **Risque** : tant que le SQL n'est pas exécuté dans Supabase, la synchro casse. Je ferai en sorte que l'app tolère les colonnes absentes.

### Phase 2 : test appel
- Bouton « Test appel » sur la fiche. On note la date, l'heure et le résultat dans `interactions` (type `test`).
- Accroche générée automatiquement si le test est raté. Bonus de score.
- Créneau conseillé par secteur (13h resto, 12h30 dentaire, journée BTP).
- **Base de données** : aucun changement (`interactions` suffit).

### Phase 3 : mode session d'appels
- Extension de `focus-modes.tsx` :
  - file triée par score puis par « rappeler à » ;
  - script du secteur et accroche ;
  - 7 résultats sur les touches 1 à 7 ;
  - note rapide et objection (liste déroulante) ;
  - compteur de session et objectif du jour (60).
- **Règles** : « pas décroché » est reprogrammé sur un autre créneau, et passe en « froid » après 4 tentatives. « RDV pris » ouvre le formulaire Meet (alimente la phase 5).
- **Scripts et objections** modifiables dans Paramètres (stockés dans `settings`).
- **Journal d'appels inviolable** : table `call_log` en ajout seul, avec un trigger SQL qui refuse toute modification ou suppression.
- Créneaux conseillés affichés.

### Phase 4 : relances après « envoyez-moi un mail »
- Plume rédige à partir de la fiche, du problème évoqué au téléphone, du lien Loom et de 2 créneaux.
- Chaque email inclut une ligne de désinscription.
- Envoi Gmail déjà branché, sinon bouton « Copier » ou `mailto:`. Jamais d'envoi de masse.
- Tâches de relance automatiques : appel à J+2, puis J+5, puis « froid » (via Chrono).

### Phase 5 : brief RDV
- Page « Brief » avec un export texte à copier. L'IA rédige à partir des notes, du test appel et des objections.
- Offre suggérée selon le score et la taille.

### Phase 6 : conformité
- Le blocage « ne plus appeler » s'applique partout : files, emails, ré-import (par numéro et par nom).
- Alerte « mobile perso » ou micro-entreprise / entreprise individuelle.
- Purge ou anonymisation après 3 ans sans contact, avec export avant purge.
- Page publique « Mentions / données ».

### Phase 7 : statistiques
- Entonnoir appels → décrochés → conversations → RDV → signés.
- Taux par secteur, jour, tranche horaire, accroche (avec ou sans test appel) et objection.
- Meilleurs créneaux calculés sur tes propres données (remplacent les créneaux conseillés). Objectif de 5 RDV par semaine.

## Clés et réglages de ton côté

| Quoi | Phase | Obligatoire ? |
|---|---|---|
| `GOOGLE_PLACES_API_KEY` (Google Cloud, API « Places API (New) », environ 200 $/mois de crédit offert) | 1 | Oui pour l'import Places |
| `PAPPERS_API_KEY` | 1 | Non : le registre SIRENE gratuit couvre l'essentiel |
| Exécuter le SQL fourni dans Supabase → SQL Editor | 1, 3 | Oui |
| `GMAIL_USER` / `GMAIL_APP_PASSWORD` avec ton adresse pro | 4 | Non (sinon copier / `mailto:`) |
