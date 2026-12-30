# Référentiel bancaire marocain — finalisation du 30/12/2026 (mission §3)

Fichier central : `src/lib/banques-maroc.ts` (utilisé par le POS, le registre
Chèques, la fiche chèque, le paiement fournisseur et les règlements crédits).
Tests : `src/lib/cheques-mega-pro.test.ts` (vitest, 105 tests au total) +
`scripts/test-cheques-mega-pro.mjs` (statique).

## 0. Résultat exécutif (objectif mission §3)

| Indicateur | Valeur |
|---|---|
| Banques conventionnelles vérifiées (sélection) | **10** |
| Banques participatives vérifiées (sélection) | **3** (Bank Assafa, Al Akhdar, Umnia) |
| Fenêtres participatives (sélection, ≠ banques indépendantes) | **2** (Arreda → Crédit du Maroc, Najmah → BMCI) |
| Autres établissements (non émetteurs de chèques) | **2** (CDG Capital, Autre) |
| Total entrées sélectionnables | **17** — dont **13 émetteurs de chèques** |
| Alias (référentiel sélectionnable) | **48** |
| Établissements écartés tracés (non vérifiables ici) | **4** (Banque Al-Amal, Bank Al Yousr, Bank Al Karam/ex-BTI, Dar Al Amane) |
| Établissements écartés (non bancaires / liste mission non intégrés) | **9** (AFMA + 8 de la liste mission, §4) |
| Entrées « a_verifier_externe » dans la sélection | **0** (objectif atteint — voir §3 pour les écarts tracés) |

## 1. Méthodologie et sources

- **Bank Al-Maghrib** — https://www.bkam.ma/ : racine + page « Agrément »
  consultées le 30/12/2026. La page « Agrément » décrit la procédure mais ne
  publie PAS de liste téléchargeable des établissements agréés ; cette liste
  n'est pas accessible depuis cet environnement (limitation documentée §5).
- **GPBM** — https://www.gpmb.ma/ : inaccessible depuis cet environnement (30/12/2026).
- **Sites officiels consultés directement le 30/12/2026** : sahambank.com,
  alakhdarbank.ma, bankassafa.com, creditdumaroc.ma, bmci.ma, arreda.ma,
  cdgcapital.ma, afma.ma (contrôle AFMA), bkam.ma.
- **Snippets de sites officiels (moteur Bing, 30/12/2026)** : attijariwafabank.com,
  bankofafrica.ma, cihbank.ma, albaridbank.ma, cfgbank.com, bpnet.gbp.ma,
  **umniabank.ma** (« Première banque participative au Maroc », indicators au
  30/06/2026, 53 agences — domaine officiel `umniabank.ma`, et non `umnia.bank`).
- **Outils dégradés (consigné)** : recherche web générique indisponible
  (HTTP 402, crédits espace de travail), DuckDuckGo bloqué par captcha,
  résultats Bing français partiellement pollués pour certaines requêtes —
  d'où la méthode « site officiel en direct + snippet officiel Bing ».
- **Aucun annuaire commercial n'est utilisé comme preuve d'agrément.**
  L'actionnariat d'Umnia (CIH/QIB) rapporté par wafir.ma (annuaire) est
  explicitement NOTÉ « non retenu comme vérifié ».

## 2. Tableau des 5 établissements « a_verifier_externe » (mission §3.1/§3.3)

| Nom initial | Nom officiel | Catégorie | Statut vérifié | Éligibilité chèque | Décision | Source officielle |
|---|---|---|---|---|---|---|
| Umnia Bank (`umnia.bank`, inaccessible) | **Umnia Bank** (الأمنية بنك) | participative | **Vérifié officiellement 30/12/2026** | Oui (banque participative agréée — « Première banque participative au Maroc ») | **Intégrée** — site corrigé `https://www.umnia.bank.ma/`, statut `verifie_officiel` | umniabank.ma (snippets officiels Bing 30/12/2026 ; indicators 30/06/2026, 53 agences) |
| Banque Al-Amal (`bab`) | Banque Al-Amal (non confirmé) | conventionnelle (antérieure) | **NON vérifiable** — banquealamal.ma inaccessible ; alamal.ma = association homonyme (ONG Tétouan) NON retenue ; zéro résultat Bing | Non démontrée | **Écartée de la sélection** — historique préservé (« valeur existante ») | Tentatives tracées dans `ETABLISSEMENTS_ECARTE_NON_VERIFIES` (30/12/2026) |
| Bank Al Yousr (`alyousr`) | Bank Al Yousr (non confirmé) | participative (antérieure) | **NON vérifiable** — 3 domaines inaccessibles ; zéro résultat Bing | Non démontrée | **Écartée de la sélection** — historique préservé | idem (4 tentatives tracées) |
| Bank Al Karam ex-BTI (`bankalkaram` + `bti` supprimé) | Bank Al Karam (non confirmé) | participative (antérieure) | **NON vérifiable** — bankalkaram.ma/.com + btibank.com inaccessibles ; zéro résultat Bing. La filiation « ex-BTI Bank » provient de l'énoncé de mission (base de vérification, PAS une source d'agrément) : non confirmée officiellement | Non démontrée | **Écartée de la sélection** — « BTI Bank »/« BTI » historiques préservés via « valeur existante » | idem (4 tentatives tracées) |
| Dar Al Amane (`daralmalk`) | Dar Al Amane (non confirmé) | **fenêtre participative** (reclassée — jamais une banque indépendante) | **NON vérifiable** — 3 domaines inaccessibles ; zéro résultat Bing ; banque mère inconnue (jamais inventée) | Non démontrée (une fenêtre n'émet pas ses propres chèques) | **Écartée de la sélection** — historique « Dar Al Amane » préservé | idem (4 tentatives tracées) |

**Traçabilité** : chaque écartement porte raison, tentatives datées (URL +
résultat), décision et date (`ETABLISSEMENTS_ECARTE_NON_VERIFIES`, testé par
vitest + test statique). Réintégration possible après vérification officielle
(Bank Al-Maghrib ou site officiel de l'établissement).

## 3. Référentiel sélectionnable final (17 entrées)

### A. Banques conventionnelles (10 — émettrices de chèques)

| id | Nom | Aliases | Vérification |
|---|---|---|---|
| attijariwafa | Attijariwafa Bank | AWB, Attijari, Wafabank, Attijariwafa | officiel (snippet 30/12) |
| bcp | Banque Populaire | BCP, Banque Centrale Populaire, Chaabi, BP, Banque Populaire du Maroc | officiel (bpnet.gbp.ma 30/12) |
| boa | Bank of Africa | BOA, BMCE Bank, BMCE, BMCE Bank of Africa, Maroc BCE | officiel (snippet 30/12) |
| cih | CIH Bank | CIH, Crédit Immobilier et Hôtelier | officiel (snippet 30/12) |
| saham | Saham Bank | Saham, SGMB, SGMA, Société Générale, Société Générale Maroc | **site consulté 30/12** (© 2026 ; app historique `com.sgma.prod` = ex-SGMA/SGMB) |
| cdm | Crédit du Maroc | CDM, Credit du Maroc | **site consulté 30/12** |
| cam | Crédit Agricole du Maroc | CAM, Crédit Agricole, Credit Agricole du Maroc | revue précédente 30/12 (non reconsulté) |
| bmci | BMCI | BNP Paribas, Banque Marocaine pour le Commerce et l'Industrie, BMCI Bank | **site consulté 30/12** |
| albarid | Al Barid Bank | ABB, Barid Bank, Poste, Al Barid | officiel (snippet daté 22/12/2026) |
| cfg | CFG Bank | CFG, CFG Banque | officiel (snippet 30/12) |

### B. Banques participatives (3 — émettrices de chèques participatifs)

| id | Nom | Aliases | Vérification |
|---|---|---|---|
| bankassafa | Bank Assafa | Assafa, Bank Assafa Maroc | **site consulté 30/12** — « Banque participative 100 % marocaine » ; domaine `.com` corrigé |
| alakhdar | Al Akhdar Bank | Al Akhdar, Al Akhdar Bank Maroc | **site consulté 30/12** — « Banque Participative au Maroc » © 2024, Mourabaha actives |
| umnia | Umnia Bank | Umnia, Umnia Bank Maroc, الأمنية بنك, أمنية بنك | **vérifié officiellement 30/12** — `umniabank.ma`, « Première banque participative au Maroc » |

### C. Fenêtres participatives (2 — NON des banques indépendantes)

| id | Nom | Banque mère | Vérification |
|---|---|---|---|
| arreda | Arreda | **Crédit du Maroc** | **site consulté 30/12** — arreda.ma : branding « CDM », contacts @cdm.ma/@ca-cdm.ma, « نافذة تشاركية », conformité Conseil supérieur des Oulémas |
| najmah | Najmah | **BMCI** | **site officiel BMCI consulté 30/12** — rubrique « NAJMAH — BMCI Najmah » |

Étiquetage UI explicite : « Arreda — fenêtre participative (Crédit du Maroc) »,
« Najmah — fenêtre participative (BMCI) » dans les `<optgroup>` dédiés.

### D. Autres établissements (2 — non émetteurs de chèques)

| id | Nom | Vérification | Note |
|---|---|---|---|
| cdb | CDG Capital | **site consulté 30/12** | Société d'investissement (filiale 100 % CDG : bourse, gestion, Ajarinvest) — PAS émettrice de chèques |
| autre | Autre (banque étrangère / autre) | — | Repli réglementaire Bank Al-Maghrib |

### Entrées retirées du référentiel (historique préservé via « valeur existante »)

- **`afma` — « AFMA Bank »** : afma.ma consulté le 30/12/2026 = « AFMA —
  Assurance Conseil et Courtage Maroc » (assureur, Casablanca, © 2025).
  **Pas une banque** — entrée antérieure erronée, retirée.
- **`bti` — « BTI Bank »** : doublon de l'entrée Bank Al Karam, retiré
  (consolidation mission) ; Bank Al Karam elle-même écartée (§2, non vérifiable).
- **4 établissements non vérifiables** (§2) : Banque Al-Amal, Bank Al Yousr,
  Bank Al Karam (ex-BTI), Dar Al Amane.

## 4. Établissements de la liste mission NON intégrés (9 — justification)

| Établissement | Raison |
|---|---|
| Arab Bank Maroc | Statut/activité au Maroc non vérifiable depuis cet environnement (aucune source officielle accessible). |
| Citibank Maghreb | Citigroup a cédé/fermé des entités dans plusieurs marchés ; statut Maroc non vérifiable ici. |
| La Caixa | Retrait historique du Maroc non revérifiable depuis cet environnement. |
| Banco Sabadell | Aucune implantation marocaine vérifiable. |
| Mediafinance | Société de financement (crédit à la consommation), PAS une banque — non émettrice de chèques. |
| FEC (Fonds d'Équipement Communal) | Institution publique de financement, PAS une banque. |
| Union Marocaine de Banques | Corps professionnel, PAS un établissement émetteur. |
| BCP Securities Services | Filiale de services de la Banque Populaire, PAS une banque de détail (BCP est déjà au catalogue). |
| AFMA (« AFMA Bank ») | Assureur (afma.ma vérifié 30/12/2026), PAS une banque — entrée antérieure erronée retirée. |

Aucun de ces établissements n'apparaît comme « agréé » dans le catalogue.

## 5. Fonctionnalités du catalogue (exigences mission §3.2/§4.E)

- Recherche par nom, **alias**, **ancienne appellation**, banque mère —
  insensible à la **casse** et aux **accents** (`normaliserRechercheBanque` :
  NFD + suppression des diacritiques ; « credit du maroc » → « Crédit du Maroc »).
- Sélection rapide : `<select>` natif groupé par `<optgroup>` (catégories
  lisibles, fenêtres étiquetées) sur ordinateur comme sur smartphone.
- **Unicité** : identifiants uniques + noms normalisés uniques (tests vitest).
- **Compatibilité historique** : aucune valeur existante supprimée ni renommée
  en base ; `optionsBanqueAvecHistorique` conserve la valeur exacte en option
  « valeur existante » (y compris pour les établissements écartés :
  « Bank Al Yousr », « BTI Bank », « Dar Al Amane », « Banque Al-Amal »,
  « AFMA Bank » — testé). **Aucune migration de données nécessaire**
  (`cheques.bank` est un texte libre ; les alias ne sont pas réécrits).
- Typage : `categorie`, `banqueMere`, `emissionCheques`, `statut`, `source`,
  `dateVerification`, `note` par entrée + liste tracée des établissements écartés.

## 6. Limites de vérification (honnêteté intellectuelle)

1. La liste détaillée des établissements de crédit agréés par Bank Al-Maghrib
   n'est pas téléchargeable depuis cet environnement (page « Agrément » =
   procédure uniquement ; GPBM inaccessible ; recherche web générique
   indisponible HTTP 402 ; DuckDuckGo captcha). Les statuts « verifie_officiel »
   reposent sur les sites officiels consultés/snippets du 30/12/2026, pas sur
   le registre BAM.
2. Quatre établissements restent **écartés de la sélection** faute de preuve
   officielle accessible (traçabilité complète §2/`ETABLISSEMENTS_ECARTE_NON_VERIFIES`).
   Leur existence réelle n'est PAS niée — seule leur éligibilité n'est pas
   démontrable d'ici ; la règle mission « écarter tout établissement dont
   l'éligibilité n'est pas démontrée » est appliquée.
3. Pour lever ces limites : accès au registre BAM (« établissements de crédit
   et fenêtres participatives ») ou validation manuelle par un responsable
   AUTO DYALI depuis un réseau non restreint, puis réintégration documentée.
