# Référentiel bancaire marocain — état final du 30/12/2026 (mission §3 + finalisation §1)

Fichier central : `src/lib/banques-maroc.ts` (utilisé par le POS, le registre
Chèques, la fiche chèque, le paiement fournisseur et les règlements crédits).
Tests : `src/lib/cheques-mega-pro.test.ts` (vitest) + `scripts/test-cheques-mega-pro.mjs` (statique).

## 0. Résultat exécutif

| Indicateur | Valeur |
|---|---|
| Total entrées du référentiel | **21** |
| Banques conventionnelles | **11** (10 vérifiées + 1 « à vérifier » : Banque Al-Amal) |
| Banques participatives | **5** (3 vérifiées : Bank Assafa, Al Akhdar, Umnia + 2 « à vérifier » : Bank Al Yousr, Bank Al Karam/ex-BTI) |
| Fenêtres participatives (≠ banques indépendantes) | **3** (2 vérifiées : Arreda → Crédit du Maroc, Najmah → BMCI + 1 « à vérifier » : Dar Al Amane) |
| Autres établissements (non émetteurs) | **2** (CDG Capital, Autre) |
| Émetteurs de chèques **confirmés** (`emissionCheques: true`) | **13** |
| Alias / anciennes appellations (total) | **61** |
| Établissements « à vérifier » (réintégrés sur décision utilisateur 30/12/2026, catégorie distincte, jamais présentés comme agréés) | **4** (Banque Al-Amal, Bank Al Yousr, Bank Al Karam ex-BTI, Dar Al Amane) |
| Établissements retirés du référentiel (non bancaires) | **1** (AFMA — assureur vérifié afma.ma) + doublon BTI consolidé dans Bank Al Karam |

**Décision utilisateur du 30/12/2026 (mission finalisation §1)** : les 4
établissements non vérifiables depuis cet environnement sont **réintégrés**
(« ne les supprime pas du catalogue sous prétexte qu'une source est
momentanément inaccessible »), dans un **groupe distinct clairement identifié**
« À vérifier — éligibilité chèque non confirmée (ne pas présenter comme
émetteurs agréés) ». S'ils sont vérifiés officiellement ensuite, leur statut
passe à `verifie_officiel` et leur éligibilité à `emissionCheques: true`
(intégration à la sélection normale) — procédure §6.

## 1. Méthodologie et sources

- **Bank Al-Maghrib** — https://www.bkam.ma/ : racine + page « Agrément »
  consultées le 30/12/2026. La page « Agrément » décrit la procédure mais ne
  publie PAS de liste téléchargeable des établissements agréés ; cette liste
  n'est pas accessible depuis cet environnement (limitation §6).
- **GPBM** — https://www.gpmb.ma/ : inaccessible depuis cet environnement (30/12/2026).
- **Sites officiels consultés en direct le 30/12/2026** : sahambank.com,
  alakhdarbank.ma, bankassafa.com, creditdumaroc.ma, bmci.ma, arreda.ma,
  cdgcapital.ma, afma.ma (contrôle AFMA), bkam.ma.
- **Snippets de sites officiels (moteur Bing, 30/12/2026)** : attijariwafabank.com,
  bankofafrica.ma, cihbank.ma, albaridbank.ma, cfgbank.com, bpnet.gbp.ma,
  **umniabank.ma** (« Première banque participative au Maroc », indicators au
  30/06/2026, 53 agences — domaine officiel `umniabank.ma`, et non `umnia.bank`).
- **Outils dégradés (consigné)** : recherche web générique indisponible
  (HTTP 402, crédits espace de travail), DuckDuckGo bloqué par captcha,
  résultats Bing français partiellement pollués pour certaines requêtes.
- **Aucun annuaire commercial utilisé comme preuve d'agrément.** L'actionnariat
  d'Umnia (CIH/QIB) rapporté par wafir.ma (annuaire) est explicitement NOTÉ
  « non retenu comme vérifié ». La filiation « Bank Al Karam = ex-BTI Bank »
  provient de l'énoncé de mission (base de vérification, PAS une source
  d'agrément) : conservée en alias/note, non confirmée officiellement.

## 2. Tableau des 5 établissements « a_verifier_externe » (mission §3.1/§3.3)

| Nom initial | Nom officiel | Catégorie | Statut vérifié | Éligibilité chèque | Décision | Source officielle |
|---|---|---|---|---|---|---|
| Umnia Bank (`umnia.bank`, inaccessible) | **Umnia Bank** (الأمنية بنك) | participative | **VÉRIFIÉ officiellement 30/12/2026** | **OUI — émetteur confirmé** (`emissionCheques: true`) | **Intégré à la sélection normale** — site corrigé `https://www.umnia.bank.ma/`, statut `verifie_officiel` | umniabank.ma (snippets officiels Bing 30/12/2026 ; indicators 30/06/2026, 53 agences) |
| Banque Al-Amal (`bab`) | Banque Al-Amal | conventionnelle | **NON vérifiable** — banquealamal.ma inaccessible (réessayé 30/12 finalisation) ; alamal.ma = association homonyme (ONG Tétouan) NON retenue ; zéro résultat Bing | **NON confirmée** (`emissionCheques: false`) | **Réintégré 30/12 sur décision utilisateur** dans la catégorie distincte « À vérifier » ; traçabilité des tentatives | TENTATIVES_VERIFICATION_BANQUES (3 tentatives datées) |
| Bank Al Yousr (`alyousr`) | Bank Al Yousr | participative | **NON vérifiable** — 3 domaines inaccessibles ; zéro résultat Bing | **NON confirmée** | **Réintégré 30/12 sur décision utilisateur** dans la catégorie « À vérifier » | idem (4 tentatives datées) |
| Bank Al Karam ex-BTI (`bankalkaram` ; entrée `bti` dupliquée supprimée) | Bank Al Karam | participative | **NON vérifiable** — bankalkaram.ma/.com + btibank.com inaccessibles ; zéro résultat Bing ; filiation « ex-BTI Bank » non confirmée officiellement | **NON confirmée** | **Réintégré 30/12 sur décision utilisateur** dans la catégorie « À vérifier » ; alias « BTI Bank »/« BTI » conservés (compatibilité historique) | idem (4 tentatives datées) |
| Dar Al Amane (`daralmalk`) | Dar Al Amane | **fenêtre participative** (reclassée — jamais une banque indépendante) | **NON vérifiable** — 3 domaines inaccessibles ; zéro résultat Bing ; banque mère inconnue (**jamais inventée**, `banqueMere: null`) | **NON confirmée** (une fenêtre n'émet pas ses propres chèques) | **Réintégré 30/12 sur décision utilisateur** dans la catégorie « À vérifier », étiqueté « fenêtre participative (banque mère à vérifier) » | idem (4 tentatives datées) |

## 3. Référentiel final (21 entrées)

### A. Banques conventionnelles (11 — dont 10 émetteurs confirmés)

attijariwafa, bcp, boa, cih, saham (ex-SGMA/SGMB), cdm, cam, bmci, albarid,
cfg — **vérifiées** (sites officiels/snippets 30/12/2026, cf. §1) — +
**bab (Banque Al-Amal) « à vérifier »**.

### B. Banques participatives (5 — dont 3 émetteurs confirmés)

bankassafa (domaine `.com` corrigé), alakhdar, umnia — **vérifiées** — +
**alyousr, bankalkaram (ex-BTI) « à vérifier »**.

### C. Fenêtres participatives (3 — non émetteurs ; 2 mères vérifiées)

arreda (→ Crédit du Maroc, arreda.ma : branding CDM, @cdm.ma), najmah
(→ BMCI, rubrique officielle bmci.ma) — **vérifiées** — + **daralmalk
(Dar Al Amane) « à vérifier », banque mère non vérifiée**.

### D. Autres établissements (2 — non émetteurs)

cdb (CDG Capital — société d'investissement, site consulté 30/12), autre.

### Entrées retirées (historique préservé via « valeur existante », testé)

- **`afma` — « AFMA Bank »** : afma.ma consulté le 30/12/2026 = assureur
  (courtage), PAS une banque — entrée antérieure erronée, retirée.
- **`bti` — « BTI Bank »** : doublon consolidé dans `bankalkaram` (alias de
  recherche conservé).

## 4. Établissements de la liste mission NON intégrés (8 — justification)

Arab Bank Maroc, Citibank Maghreb, La Caixa, Banco Sabadell (statuts Maroc non
vérifiables depuis cet environnement — jamais présentés comme agréés) ;
Mediafinance (société de financement, PAS une banque), FEC (institution
publique, PAS une banque), Union Marocaine de Banques (corps professionnel),
BCP Securities Services (filiale de services, PAS une banque de détail — BCP
est déjà au catalogue). AFMA (9ᵉ retrait, non bancaire) figure §3.

## 5. Fonctionnalités du catalogue (exigences mission §3.2/§4.E + finalisation §1)

- Présence des **4 établissements réintégrés** dans le référentiel (tests
  vitest : comptes exacts 11/5/3/2 = 21, ids `bab`/`alyousr`/`bankalkaram`/
  `daralmalk`, traçabilité `TENTATIVES_VERIFICATION_BANQUES`).
- Recherche par nom, **alias**, **ancienne appellation** (« BTI Bank » →
  Bank Al Karam ; « SGMB » → Saham ; « Chaabi » → Banque Populaire ; « BMCE »
  → Bank of Africa), banque mère — insensible casse et **accents** (NFD).
- Sélection : `<select>` natif groupé par `<optgroup>` ; les 4 « à vérifier »
  sont dans un **groupe distinct en dernier** (« À vérifier — éligibilité
  chèque non confirmée »), étiquetés par nature (banque conventionnelle /
  participative / fenêtre participative) + mention « À VÉRIFIER » — **jamais
  mélangés aux émetteurs confirmés** (testé).
- **Unicité** : identifiants uniques + noms normalisés uniques (testé).
- **Compatibilité historique** : aucune valeur existante supprimée ni renommée
  en base ; « valeur existante » conservée pour les valeurs hors référentiel
  (« BMCE », « BTI Bank », « AFMA Bank » — testé) ; les noms officiels
  réintégrés n'ont pas besoin d'option séparée (testé).
- **Aucune migration de données nécessaire** (`cheques.bank` = texte libre).
- Fenêtres ≠ banques : `emissionCheques: false` pour toutes les fenêtres ;
  banque mère explicitée quand vérifiée, `null` (jamais inventée) sinon.

## 6. Limites de vérification et procédure de réexamen

1. La liste détaillée des établissements agréés par Bank Al-Maghrib n'est pas
   téléchargeable depuis cet environnement (page « Agrément » = procédure ;
   GPBM inaccessible ; recherche web générique indisponible HTTP 402 ;
   DuckDuckGo captcha). Les statuts « verifie_officiel » reposent sur les
   sites officiels consultés/snippets du 30/12/2026, pas sur le registre BAM.
2. **Procédure de réexamen des 4 établissements « à vérifier »** : depuis un
   réseau non restreint (ou le registre BAM « établissements de crédit et
   fenêtres participatives »), vérifier pour chacun : nom officiel actuel,
   agrément, éligibilité émission de chèques, banque mère (Dar Al Amane),
   domaine officiel. Puis : statut → `verifie_officiel` (source + date),
   `emissionCheques` → `true` si éligible, sortie du groupe « À vérifier »,
   mise à jour de la traçabilité `TENTATIVES_VERIFICATION_BANQUES` et de ce
   document (tests vitest/statiques à ajuster en conséquence).
3. Tant que cette vérification n'a pas lieu, les 4 établissements restent
   sélectionnables (décision utilisateur) mais **étiquetés « À VÉRIFIER »** —
   l'opérateur saisie reste averti ; aucune présentation comme agréé.
