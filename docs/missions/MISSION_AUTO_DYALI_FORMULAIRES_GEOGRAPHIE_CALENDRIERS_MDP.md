# RAPPORT FINAL — MISSION AUTO DYALI — Correction globale des formulaires, géographie, calendriers et mots de passe

**Mission** : « correction globale des formulaires, géographie, calendriers et mots de passe » (Phases 0 à 8)
**Date** : 31 décembre 2026 (mis à jour après finalisation du bloc `secure-update-password`)
**Branche** : `fix/formulaires-geographie-calendriers-mdp` (worktree `session-3-menus-mega-pro`)
**Base** : `1c2ee8b` (= `origin/main` après fusion PR #35 menus)
**Commits** : `99c3146` (46 fichiers, +3258/−303), `37aeac0` (1 fichier, +86), `90314bc` (rapport Phase 8), puis commits de finalisation du bloc mot de passe serveur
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

### D. (Finalisation) Parcours « changer mot de passe » / « mot de passe traite »
4. `auth.updateUser({ password })` ne garantit que GoTrue (min 6) : les règles Phase 4 n'étaient pas revalées serveur.
5. L'Edge Function `secure-update-password` était préparée mais non déployée et les pages n'invoquaient pas la fonction.

## 2. ANALYSE (Phase 1 — audit)

- ~30 usages de `ChampDateFr` ; 3 champs date bruts (abonne-workspace, onboarding, `reservation` slot_start).
- ~8+ formulaires à ville seule (pré-achat, clients, fournisseurs, POS client-form, employe nouvelle) avec saisie libre sans autocomplétion.
- Seuils divergents : comptes 12, activation/onboarding 10, traite/règle de référence 8.
- Référentiel géographique : import GV5 (`882df6a`, `0881b3f`) réutilisé : 252 pays, 209 004 villes, Maroc conservée à 528 villes (142 locales + 386 internationales), 12 régions.
- Sélecteur E2E obsolète : `tests/e2e/gv586-formulaires.spec.ts` attendait encore « Au moins 6 caractères » sur `/mot-de-passe-traite` (le parcours applique désormais le minimum 8).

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
- Serveur : complexité ajoutée dans `supabase/functions/_shared/contract.ts`, `activate-manager`, `create-member-account` (messages par critère) ; `supabase/functions/secure-update-password/index.ts` (préparée, puis finalisée).
### Finalisation bloc `secure-update-password` (cette étape)
- EF durci : le corps JSON n'accepte plus que le champ `password` (champ manquant ou inconnu → `400 payload`); ordre resserré : authentification (JWT via `auth.getUser`) **avant** la validation de la règle (401 prime sur 400 `weak_password`); cible du `updateUserById` = compte de l'appelant (aucune cible depuis le corps).
- Pages `/changer-mot-de-passe/` et `/mot-de-passe-traite/` basculées : `supabase.auth.updateUser({ password })` **supprimé** (contournement interdit); remplacé par `supabase.functions.invoke("secure-update-password", { body: { password } })` avec gestion des erreurs via le nouveau helper `src/lib/fonctions-edge.ts` (`readFunctionError`). La protection `admin_complete_password_change` (levée du drapeau `must_change_password`) est conservée sur `/changer-mot-de-passe/`.
- Sélecteur obsolète corrigé : `tests/e2e/gv586-formulaires.spec.ts` → « Au moins 8 caractères » (le parcours traite applique le minimum 8).
- À valider au déploiement (runtime, nécessite le projet réel) : connexion avec le nouveau mot de passe réussie ; ancien mot de passe rejeté ; le EF refuse (400 `weak_password`) tout mot de passe < 8 caractères ou manquant une classe ; utilisateur non authentifié → 401 ; aucun paramètre cible n'étant accepté, un utilisateur ne peut modifier que son propre mot de passe.

## 4. SQL

Aucune migration. Aucune colonne ajoutée : référentiels géographiques en JSON côté client (`public/data/`), règles côté code et Edge Functions. Aucune écriture Base de données dans ce périmètre.

## 5. TESTS (Phase 7)

| Suite | Résultat |
|---|---|
| `npm test` (node --test, scripts) | 398/398 (dont +10 : `scripts/test-secure-update-password.mjs`) |
| `npm run test:unit` (vitest) | 162/162 (17 fichiers) — dont +11 : `src/lib/geographie.test.ts` (diagnostic géographique : vide/ok/incoherent/hors-reference, normalisation pays « Maroc », casse, vérification statique des appelants onboarding + abonne-workspace) et +4 : `src/lib/fonctions-edge.test.ts` (`readFunctionError`) |
| `npx tsc --noEmit` | OK |
| `npm run lint` | 0 erreur, 53 warnings préexistantes |
| Build (Turbopack, override temporaire `turbopack.root` ; `next.config.ts` restauré) | OK ; données géo exportées dans `out/data/` (3 fichiers, `villes-par-pays.json` ≈ 3,1 Mo) |
| E2E mockés — `tests/e2e/formulaires-mega-pro.spec.ts` (nouveau) | 4/4 : calendrier (ouverture, navigation mois/années, « Aujourd'hui »), mots de passe (critères, œil, confirmation différente), cascade géo (pays → région → ville, recherche accents/casse, reset cascade), autocomplétion ville (ChampVille) |
| E2E de régression (117/117) | menus-mega-pro, gv566-access, dashboard-manager-premium, formulaires ; super-admin, whatsapp-globale, session3-premium-smoke, plans-forfaits ; cheques-mega-pro-mocked, chatbot-mega, achats-pro-p1-fournisseurs, achats-pro-p1-resolvable-contestation |
| Spécifiques (staging réel, non exécutables dans cet environnement) | gv572-activation, gv583-onboarding, gv581-comptes, gv584-preflight, gv575-workspace, gv586-formulaires — sélecteurs vérifiés statiquement (`input[type="password"]` nth(0)/nth(1) → ChampMotDePasse offre 2 champs ; `getByPlaceholder(/Au moins 8 caractères/)` sur /mot-de-passe-traite) |

Suite mot de passe : `scripts/test-mot-de-passe.mjs` (19 tests — matrice mission : 7 caractères refus, 8 sans majuscule/minuscule/chiffre/spécial refus, conforme accepté, confirmation différente refus ; parcours activation ; contrat serveur ; Edge Functions).
Suite géographie : `scripts/test-geographie-final.mjs`, `scripts/test-geographie-form.mjs` (15 tests), `src/lib/geographie.test.ts` (11 tests vitest).
Unités vitest : date-locale (11), ChampDateFr/CalendrierFr (9), ChampMotDePasse (7), fonctions-edge (4).
Nouveau script de sécurité (finalisation) : `scripts/test-secure-update-password.mjs` (10 tests structurels — règle EF = règle de référence, corps strict `{ password }` uniquement, cible = compte de l'appelant, pas de mot de passe journalisé, erreurs HTTP, ordre auth avant règle, pages sans `auth.updateUser` mais invoquant l'EF, `admin_complete_password_change` conservé).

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
  1. le déploiement de `supabase/functions/secure-update-password` (aucun `supabase` CLI ni secret d'accès dans cet environnement) ;
  2. la bascule côté serveur (déploiement de la fonction puis bascule effective des pages vers `supabase.functions.invoke`).
- Le basculement **client** est terminé : `/changer-mot-de-passe/` et `/mot-de-passe-traite/` invoquent désormais l'Edge Function ; plus aucune voie `auth.updateUser` pour changer le mot de passe (contournement supprimé).
- Parcours « changer mot de passe » : la validation client (règle Phase 4 + confirmation) reste en place, puis appel de l'EF, puis `admin_complete_password_change` (levée du drapeau `must_change_password`).
- Parcours « mot de passe traite » : validation client + confirmation, appel de l'EF, puis `signOut` et redirection vers `/connexion/`.
- À vérifier au déploiement : après le changement via l'EF (updateUserById), la session navigateur de la page `/changer-mot-de-passe/` peut être invalidée par GoTrue — la suite `admin_complete_password_change` / `get_my_profile` qui suit doit être rejouée avec une session rafraîchie si nécessaire.
- Aucun push, aucun merge, aucun déploiement Production effectué. Aucune modification Production, aucun travail d'une autre session touché (achats-pro-p1, auto-dyali-phase2, reset-compte-pro, chantier-2-recovery, quick-circuit préservés ; fichiers interdits non modifiés : zone `.app-sidebar.is-collapsed` dans `globals.css`, `super-admin/entreprises`, `achats/nav-ultra-premium`).

## 8. STATUT FINAL

| Vérification | Résultat |
|---|---|
| Phase 0 (isolation, conventions git) | Conforme |
| Phase 2 (géographie, cascade, diagnostic non destructif) | Conforme |
| Phase 3 (calendriers, bugs UTC, cohérences) | Conforme |
| Phase 4 (règles MDP, critères, œil, confirmation) | Conforme (client) |
| Bascage serveur (`secure-update-password`) | **BLOQUÉ** (code finalisé + tests structurels ; déploiement impossible sans GO/secrets) |
| Pages `/changer-mot-de-passe/` et `/mot-de-passe-traite/` | TERMINÉES (basculées vers l'EF, sans repli) / TESTÉES (structurel : sélecteurs, appels, conservation de `admin_complete_password_change`) |
| Tests de sécurité | 10 structurels (`scripts/test-secure-update-password.mjs`) + 4 vitest (`readFunctionError`) ; npm test 398/398, test:unit 162/162 |
| Commits | 4 (99c3146, 37aeac0, 90314bc, puis le commit de finalisation) |
| Production | NON TOUCHÉE sauf autorisation explicite |
