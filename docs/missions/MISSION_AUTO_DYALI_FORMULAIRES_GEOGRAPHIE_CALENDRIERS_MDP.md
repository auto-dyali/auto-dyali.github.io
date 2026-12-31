# RAPPORT FINAL — MISSION AUTO DYALI — Correction globale des formulaires, géographie, calendriers et mots de passe

**Mission** : « correction globale des formulaires, géographie, calendriers et mots de passe » (Phases 0 à 8)
**Date** : 31 décembre 2026
**Branche** : `fix/formulaires-geographie-calendriers-mdp` (worktree `session-3-menus-mega-pro`)
**Base** : `1c2ee8b` (= `origin/main` après fusion PR #35 menus)
**Commits** : `99c3146` (46 fichiers, +3258/−303), `37aeac0` (1 fichier, +86)
**Statut global** : **Partiellement conforme** — Phases 0 à 7 conformes (code + tests locaux verts), Phase 8 rapport rédigé ; la bascule serveur sécurisée est bloquée sans GO explicite.

---

## 1. PROBLÈME (Phases 0–4)

### A. Géographie
1. Formulaires fragmentés : saisie libre de ville sans validation, référentiel local limité (Maroc uniquement dans certains formulaires), aucune recherche par pays/région/ville.
2. Combinaisons incohérentes pouvaient être enregistrées (pays ≠ région ≠ ville) ; le pays historique « Maroc » n'était pas normalisé.

### B. Calendriers et dates
1. Bug UTC : « aujourd'hui » décalé d'un jour en UTC+1 (`toISOString()` donne le jour civil −1 après minuit).
2. Échéance effective des chèques décalée d'un jour (ajout de jours via `toISOString`).
3. Défauts « aujourd'hui » erronés (fournisseurs, POS, studio d'abonnement, clôture de caisse) et défauts au format UTC.
4. Champs date bruts (`type="date"`) non harmonisés ; min/max manquants (échéance antérieure à l'émission possible) ; pas de calendrier professionnel mutualisé.

### C. Mots de passe
1. Règles divergentes selon le parcours (6/8/10/12) ; absence de règle partagée `^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z0-9]).{8,}$`.
2. Pas de critères affichés/validés visuellement, pas d'œil afficher/masquer, pas de confirmation.
3. Contournable côté serveur (`supabase.auth.updateUser` seul garantit GoTrue min 6 caractères).

## 2. ANALYSE (Phase 1 — audit)

- ~30 usages de `ChampDateFr` ; 3 champs date bruts (abonne-workspace, onboarding, `reservation` slot_start).
- ~8+ formulaires à ville seule (pré-achat, clients, fournisseurs, POS client-form, employe nouvelle) avec saisie libre sans autocomplétion.
- Seuils divergents : comptes 12, activation/onboarding 10, traite/règle de référence 8.
- Référentiel géographique : import GV5 (`882df6a`, `0881b3f`) réutilisé : 252 pays, 209 004 villes, Maroc conservée à 528 villes (142 locales + 386 internationales), 12 régions.

## 3. CORRECTIONS (Phases 2–4)

### Phase 2 — Géographie
- Référentiel international importé : `public/data/pays-iso.json`, `public/data/villes-par-pays.json`, `public/data/villes-maroc-par-region.json`, `scripts/generate-geodata.mjs` (reproductible).
- `src/lib/geographie.ts` : `PAYS`, libellés FR, chargement à la demande (`/data/villes-par-pays.json`), normalisation accents/casse, alias, nouveau `diagnostiquerGeographie` (diagnostic non destructif : ville hors référentiel → « hors-reference » conservée ; combinaison incohérente → « incoherent »).
- `src/components/ChampGeographieMaroc.tsx` : cascade pays → région (Maroc) → villes, recherche normalisée, reset en cascade, aucun retrait automatique de ville.
- `src/components/ui/champ-ville.tsx` (nouveau) : autocomplétion ville ; intégré pré-achat, clients, fournisseurs, POS client-form, employe nouvelle.
- Country « Maroc » normalisé en « MA » (onboarding, abonne-workspace).
- Blocage d'enregistrement sur combinaison incohérente : onboarding (`soumettre`) et abonne-workspace (`executerEtab`/`enregistrerEtab`).
### Phase 3 — Calendriers
- `src/lib/date-locale.ts` : `dateLocaleIso`, `ajouterJoursIso`, `construireGrilleMois`, `estIsoValide` (calcul UTC pur ; « aujourd'hui » = jour civil local).
- `src/components/ui/calendrier-fr.tsx` (nouveau) : `CalendrierFr` (navigation jours/mois/années, min/max, « Aujourd'hui », Escape, cible tactile 40 px).
- `src/components/ui/champ-date-fr.tsx` réécrit pour utiliser `CalendrierFr` (remplace le picker natif caché) avec min/max.
- Champs date bruts remplacés : abonne-workspace, onboarding, `reservation` slot_start (min = aujourd'hui).
- Bugs UTC corrigés : échéance effective des chèques (décalage d'un jour), défauts « aujourd'hui » (fournisseurs, POS, subscription-studio, clôture de caisse), `todayIso` onboarding.
- Cohérence croisée ajoutée : échéance ≥ émission (chèques client/fournisseur/POS/crédit), échéance facture ≥ date facture, devis ≥ aujourd'hui.
### Phase 4 — Mots de passe
- `src/lib/mot-de-passe.ts` : règle de référence, `criteresMotDePasse`, `premierCritereManquant`, `validerMotDePasse`, `validerPaireMotsDePasse`.
- `src/components/ui/champ-mot-de-passe.tsx` (nouveau) : critères ✓/○, œil afficher/masquer, confirmation avec alerte live.
- Parcours : activer, changer-mot-de-passe, mot-de-passe-traite (règle de référence), comptes (min 12 conservé), onboarding SA (min 10 conservé).
- `src/lib/activation.ts` → délégation `premierCritereManquant`.
- Serveur : complexité ajoutée dans `supabase/functions/_shared/contract.ts`, `activate-manager`, `create-member-account` (messages par critère) ; nouveau `supabase/functions/secure-update-password/index.ts` (préparée, NON déployée — voir SUIVAIT).

## 4. SQL

Aucune migration. Aucune colonne ajoutée : référentiels géographiques en JSON côté client (`public/data/`), règles côté code et Edge Functions. Aucune écriture Base de données dans ce périmètre.

## 5. TESTS (Phase 7)

| Suite | Résultat |
|---|---|
| `npm test` (node --test, scripts) | 388/388 |
| `npm run test:unit` (vitest) | 158/158 (16 fichiers) — dont +11 : `src/lib/geographie.test.ts` (diagnostic géographique : vide/ok/incoherent/hors-reference, normalisation pays « Maroc », casse, vérification statique des appelants onboarding + abonne-workspace) |
| `npx tsc --noEmit` | OK |
| `npm run lint` | 0 erreur, 53 warnings préexistantes |
| Build (Turbopack, override temporaire `turbopack.root` ; `next.config.ts` restauré) | OK ; données géo exportées dans `out/data/` (3 fichiers, `villes-par-pays.json` ≈ 3,1 Mo) |
| E2E mockés — `tests/e2e/formulaires-mega-pro.spec.ts` (nouveau) | 4/4 : calendrier (ouverture, navigation mois/années, « Aujourd'hui »), mots de passe (critères, œil, confirmation différente), cascade géo (pays → région → ville, recherche accents/casse, reset cascade), autocomplétion ville (ChampVille) |
| E2E de régression (117/117) | menus-mega-pro, gv566-access, dashboard-manager-premium, formulaires ; super-admin, whatsapp-globale, session3-premium-smoke, plans-forfaits ; cheques-mega-pro-mocked, chatbot-mega, achats-pro-p1-fournisseurs, achats-pro-p1-resolvable-contestation |
| Spécifiques (staging réel, non exécutables dans cet environnement) | gv572-activation, gv583-onboarding, gv581-comptes, gv584-preflight, gv575-workspace — sélecteurs vérifiés statiquement (`input[type="password"]` nth(0)/nth(1) → ChampMotDePasse offre 2 champs ; `getByLabel("Mot de passe temporaire")` / `Confirmer le mot de passe`) |

Suite mot de passe : `scripts/test-mot-de-passe.mjs` (19 tests node:test — matrice mission : 7 caractères refus, 8 sans majuscule/minuscule/chiffre/spécial refus, conforme accepté, confirmation différente refus ; parcours activation ; contrat serveur ; Edge Functions).
Suite géographie : `scripts/test-geographie-final.mjs`, `scripts/test-geographie-form.mjs` (15 tests), `src/lib/geographie.test.ts` (11 tests vitest).
Unités vitest : date-locale (11), ChampDateFr/CalendrierFr (9), ChampMotDePasse (7).

## 6. PREUVES

- Captures (4, dans `test-results/mission-formulaires/`, gitignored) :
  - `geo-cascade-onboarding.png` — cascade pays → région → ville (onboarding SA)
  - `calendrier-pro-checkes.png` — calendrier professionnel (module Chèques)
  - `mots-de-passe-criteres.png` — critères, œil, confirmation (page Comptes)
  - `champ-ville-clients.png` — autocomplétion ville (modale Clients)
- Sorties E2E dans `test-results/` (nettoyées après usage).
- Documentation des données : `docs/GEODATA_STATS.md` (licence CC BY 4.0, attribution).

## 7. SUIVAIT

- **NO-GO** pour :
  1. le déploiement de `supabase/functions/secure-update-password` ;
  2. la bascule des pages `/changer-mot-de-passe/` et `/mot-de-passe-traite/` vers cette Edge Function (contenu préparé, en-tête du fichier documente la procédure : `supabase functions deploy secure-update-password --project-ref <ref>`, puis remplacement des appels `auth.updateUser`).
- Parcours « changer mot de passe » / « mot de passe traite » : la validation client est désormais conforme, mais le serveur `updateUser` direct (GoTrue min 6) reste contournable tant que l'Edge Function n'est pas déployée/basculée.
- Aucun push, aucun merge, aucun déploiement Production effectué. Aucune modification Production, aucun travail d'une autre session touché (achats-pro-p1, auto-dyali-phase2, reset-compte-pro, chantier-2-recovery, quick-circuit préservés ; fichiers interdits non modifiés : zone `.app-sidebar.is-collapsed` dans `globals.css`, `super-admin/entreprises`, `achats/nav-ultra-premium`).

## 8. STATUT

| Vérification | Résultat |
|---|---|
| Phase 0 (isolation, conventions git) | Conforme |
| Phase 2 (géographie, cascade, diagnostic non destructif) | Conforme (tests verts) |
| Phase 3 (calendriers, bugs UTC, cohérences) | Conforme (tests verts) |
| Phase 4 (règles MDP, critères, œil, confirmation, serveur) | Partiellement conforme (client oui ; bascule Edge Function bloquée sans GO) |
| Phase 7 (tests) | Conforme |
| Phase 8 (rapport) | Conforme (ce document) |
| Déploiement `secure-update-password` + bascule pages | **Bloqué — nécessite GO explicite** |
