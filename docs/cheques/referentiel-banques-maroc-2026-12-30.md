# Référentiel bancaire marocain — revue finale du 30/12/2026

Fichier central : `src/lib/banques-maroc.ts` (utilisé par le POS, le registre
Chèques, la fiche chèque, le paiement fournisseur et les règlements crédits).
Tests : `src/lib/cheques-mega-pro.test.ts` (vitest) + `scripts/test-cheques-mega-pro.mjs` (statique).

## 1. Méthodologie et sources

- **Bank Al-Maghrib** — https://www.bkam.ma/ : site consulté le 30/12/2026
  (racine + page « Supervision Bancaire > Contrôle micro-prudentiel > Agrément »).
  La page « Agrément » décrit la procédure d'agrément mais ne publie PAS de
  liste téléchargeable des établissements ; la liste détaillée n'est pas
  accessible depuis cet environnement (limitation documentée §5).
- **GPBM** — https://www.gpmb.ma/ : inaccessible depuis cet environnement le
  30/12/2026.
- **Sites officiels des établissements** : consultés directement le
  30/12/2026 pour Saham Bank, Al Akhdar Bank, Bank Assafa, Crédit du Maroc,
  BMCI, Arreda, CDG Capital, AFMA (contrôle), Bank Al-Maghrib.
- **Snippets de sites officiels** (moteur Bing, 30/12/2026) pour Attijariwafa,
  Bank of Africa, CIH, Al Barid Bank, CFG Bank, Banque Populaire (bpnet.gbp.ma).
  Un snippet officiel confirme l'existence et l'activité du site, PAS l'agrément.
- La recherche web générique (`websearch`) était indisponible (HTTP 402,
  crédits espace de travail) et DuckDuckGo bloqué par captcha le
  30/12/2026 : les vérifications d'alias/fusions ont utilisé les sites
  officiels directement.
- **Aucun annuaire commercial n'est utilisé comme preuve d'agrément.**

## 2. Établissements intégrés (21 entrées — 16 émetteurs de chèques)

### A. Banques conventionnelles (11 — émettent des chèques)

| id | Nom | Aliases principales | Vérification | Source |
|---|---|---|---|---|
| attijariwafa | Attijariwafa Bank | AWB, Attijari, Wafabank | officiel 30/12 | attijariwafabank.com (snippet) |
| bcp | Banque Populaire | BCP, Banque Centrale Populaire, Chaabi, BP | officiel 30/12 | bpnet.gbp.ma (snippet) |
| boa | Bank of Africa | BOA, BMCE Bank, BMCE, BMCE Bank of Africa | officiel 30/12 | bankofafrica.ma (snippet) |
| cih | CIH Bank | CIH, Crédit Immobilier et Hôtelier | officiel 30/12 | cihbank.ma (snippet) |
| saham | Saham Bank | Saham, SGMB, SGMA, Société Générale (Maroc) | **site consulté 30/12** | sahambank.com © 2026 ; app Android historique `com.sgma.prod` |
| cdm | Crédit du Maroc | CDM, Credit du Maroc | **site consulté 30/12** | creditdumaroc.ma |
| cam | Crédit Agricole du Maroc | CAM, Crédit Agricole | revue précédente 30/12 | creditagricole.ma (non reconsulté) |
| bmci | BMCI | BNP Paribas, BMCI Bank | **site consulté 30/12** | bmci.ma |
| albarid | Al Barid Bank | ABB, Barid Bank, Poste | officiel 30/12 | albaridbank.ma (snippet daté 22/12/2026) |
| cfg | CFG Bank | CFG, CFG Banque | officiel 30/12 | cfgbank.com (snippet) |
| bab | Banque Al-Amal | Bank Al Amal, Al Amal | **à vérifier (externe)** | banquealamal.ma inaccessible 30/12 ; `alamal.ma` = association homonyme NON retenue |

### B. Banques participatives (5 — émettent des chèques participatifs)

| id | Nom | Vérification | Source |
|---|---|---|---|
| bankassafa | Bank Assafa | **site consulté 30/12** — « Banque participative 100 % marocaine » | bankassafa.com (**domaine .com corrigé** — l'entrée antérieure indiquait .ma) |
| alakhdar | Al Akhdar Bank | **site consulté 30/12** — « Banque Participative au Maroc », © 2024, offres Mourabaha actives | alakhdarbank.ma |
| umnia | Umnia Bank | à vérifier (externe) | umnia.bank et umnia.ma inaccessibles 30/12 |
| alyousr | Bank Al Yousr | à vérifier (externe) | bank-alyousr.ma, alyousr.ma, bankalyousr.ma inaccessibles 30/12 |
| bankalkaram | Bank Al Karam (ex-BTI Bank) | à vérifier (externe) | bankalkaram.ma, bankalkaram.com, btibank.com inaccessibles 30/12 |

**Consolidation BTI Bank → Bank Al Karam** : instruction mission 30/12/2026
(« Bank Al Karam (anciennement BTI Bank) »). L'entrée dupliquée `bti` est
supprimée ; « BTI Bank »/« BTI » deviennent des aliases de recherche de
`bankalkaram`. Les chèques historiques enregistrés « BTI Bank » restent
affichés tels quels via l'option « valeur existante » (aucune réécriture
silencieuse de l'historique).

### C. Fenêtres participatives (3 — NON des banques indépendantes, n'émettent pas leurs propres chèques)

| id | Nom | Banque mère | Vérification | Source |
|---|---|---|---|---|
| arreda | Arreda | **Crédit du Maroc** | **site consulté 30/12** | arreda.ma : branding « CDM », contacts @cdm.ma / @ca-cdm.ma, rubrique « نافذة تشاركية » (fenêtre participative), conformité avis du Conseil supérieur des Oulémas |
| najmah | Najmah | **BMCI** | **site officiel BMCI consulté 30/12** | bmci.ma : rubrique officielle « NAJMAH — BMCI Najmah » (Devenir Client, Agences BMCI Najmah) |
| daralmalk | Dar Al Amane | **non vérifiée (null — jamais inventée)** | à vérifier (externe) | daralaman.ma, dar-al-amane.ma, daralamane.ma inaccessibles 30/12 |

Dar Al Amane était classée « banque » dans l'entrée antérieure (id `daralmalk`
conservé pour l'historique) : **reclassée fenêtre participative** conformément
à l'instruction mission (« ne pas présenter une fenêtre participative comme
une banque indépendante »). Sa banque mère n'a PAS pu être vérifiée depuis cet
environnement : champ `banqueMere: null`, statut `a_verifier_externe`.

Les fenêtres sont proposées à la saisie (un chèque peut porter leur nom) avec
l'étiquette explicite « fenêtre participative (banque mère) » dans les
`<optgroup>` ; l'émission de chèques relève de la banque mère.

### D. Autres établissements (2 — non émetteurs de chèques)

| id | Nom | Vérification | Source / note |
|---|---|---|---|
| cdb | CDG Capital | **site consulté 30/12** | cdgcapital.ma : « banque des institutionnels », filiale 100 % CDG (bourse, gestion d'actifs, Ajarinvest) — société d'investissement, PAS un établissement émetteur de chèques |
| autre | Autre (banque étrangère / autre) | — | repli réglementaire Bank Al-Maghrib |

### Entrées retirées (historique préservé via « valeur existante »)

- **`afma` — « AFMA Bank »** : afma.ma consulté le 30/12/2026 = « AFMA —
  Assurance Conseil et Courtage Maroc » (groupe d'assurance, Casablanca,
  © 2025). **Ce n'est pas une banque** : l'entrée « AFMA Bank » du catalogue
  antérieur était erronée. Retirée du référentiel ; tout chèque historique
  « AFMA Bank » reste affiché via l'option « valeur existante » et n'est plus
  présenté comme banque agréée.
- **`bti` — « BTI Bank »** : consolidée dans `bankalkaram` (voir §B).

## 3. Établissements de la liste mission NON intégrés (statut non vérifié — jamais présentés comme agréés)

| Établissement | Raison de non-intégration |
|---|---|
| Arab Bank Maroc | Statut/activité au Maroc non vérifiable depuis cet environnement (site accessible : non). Non intégré en l'état. |
| Citibank Maghreb | Citigroup a cédé/fermé des entités dans plusieurs marchés ; statut Maroc non vérifiable ici. Non intégré. |
| La Caixa | Retrait historique du Maroc non revérifiable depuis cet environnement. Non intégré. |
| Banco Sabadell | Aucune implantation marocaine vérifiable. Non intégré. |
| Mediafinance | Société de financement (crédit à la consommation), PAS une banque — non émettrice de chèques au sens bancaire. Non intégrée. |
| FEC (Fonds d'Équipement Communal) | Institution publique de financement, PAS une banque. Non intégré. |
| Union Marocaine de Banques | Corps professionnel, PAS un établissement émetteur. Non intégré. |
| BCP Securities Services | Filiale de services de la Banque Populaire, PAS une banque de détail — BCP elle-même est déjà au catalogue. Non intégrée. |

Ces huit établissements sont documentés ici pour traçabilité ; aucun n'apparaît
comme « agréé » dans le catalogue.

## 4. Fonctionnalités du catalogue (exigences mission §4.E)

- Recherche par nom, **alias**, **ancienne appellation** et banque mère
  (`rechercherBanques`, `banqueParAlias`, `estBanqueConnue`).
- Insensible à la **casse** et aux **accents** (`normaliserRechercheBanque` :
  NFD + suppression des diacritiques — « credit du maroc » → « Crédit du Maroc »).
- Sélection rapide : `<select>` natif groupé par `<optgroup>` (catégories
  lisibles, fenêtres étiquetées) sur ordinateur comme sur smartphone.
- **Unicité** : identifiants uniques + noms normalisés uniques (tests vitest).
- **Compatibilité historique** : aucune valeur existante supprimée ni
  renommée en base ; `optionsBanqueAvecHistorique` conserve la valeur exacte
  en option « valeur existante ». **Aucune migration de données n'est
  nécessaire** : le champ `cheques.bank` est un texte libre, les aliases ne
  sont pas réécrits.
- Typage : `categorie`, `banqueMere`, `emissionCheques`, `statut`, `source`,
  `dateVerification`, `note` par établissement.

## 5. Limites de vérification (honnêteté intellectuelle)

1. La liste détaillée des établissements de crédit agréés par Bank Al-Maghrib
   n'est pas téléchargeable depuis cet environnement (page « Agrément » =
   procédure uniquement ; GPBM inaccessible ; `websearch` indisponible HTTP 402 ;
   DuckDuckGo captcha). Les statuts « verifie_officiel » reposent sur les sites
   officiels consultés/snippets du 30/12/2026, pas sur le registre BAM.
2. Sept établissements portent le statut `a_verifier_externe` (sites
   officiels inaccessibles) : Banque Al-Amal, Umnia Bank, Bank Al Yousr,
   Bank Al Karam, Dar Al Amane (+ banque mère non vérifiée). Ils restent
   proposés à la saisie (compatibilité historique) mais ne sont JAMAIS
   présentés comme agréés — le statut est explicite dans le code et testé.
3. Pour lever ces limites : accès au registre BAM (PDF/Excel « établissements
   de crédit et fenêtres participatives ») ou validation manuelle par un
   responsable AUTO DYALI à partir d'un réseau non restreint.
