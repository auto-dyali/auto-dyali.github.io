# Chèques — lecture automatique & référentiel bancaire (revue du 30/12/2026)

> **Mise à jour session finale (30/12/2026)** :
> - **Référentiel bancaire** : catalogue enrichi et re-vérifié (catégories
>   conventionnelle / participative / fenêtre participative / autre, aliases,
>   banque mère, sources, dates). Fenêtres vérifiées sur sites officiels :
>   **Arreda = fenêtre Crédit du Maroc**, **Najmah = fenêtre BMCI**.
>   Corrections : domaine Bank Assafa (`.com`), « AFMA Bank » retirée
>   (afma.ma = assureur, pas une banque), BTI Bank consolidée dans
>   Bank Al Karam. Détail complet + limites : voir
>   `docs/cheques/referentiel-banques-maroc-2026-12-30.md`.
> - **OCR/MICR/CMC7** : conclusion inchangée (BLOQUÉ, non simulé). Nouvelle
>   tentative de recherche de fournisseur le 30/12/2026 (session finale) :
>   l'outil de recherche web était indisponible (HTTP 402, crédits espace de
>   travail) et DuckDuckGo bloqué par captcha ; aucune source officielle
>   nouvelle n'a pu être consultée au-delà des sites déjà étudiés ci-dessous.
>   Aucun fournisseur sérieux validable n'a été identifié : la conclusion
>   documentée (§1) et l'architecture prête (`src/lib/cheque-ocr.ts`,
>   `getFournisseurLectureCheque()` → `null`, validation humaine obligatoire)
>   restent en vigueur. Conditions de levée inchangées : licence commerciale,
>   contrat de données (loi 09-08 / CNDP), échantillons marocains anonymisés,
>   taux d'erreur mesuré, tests navigateurs mobiles réels, validation juridique.
> - **E2E STAGING réels** : bloqués par l'absence d'identifiants de test —
>   demande de provisionnement sécurisée détaillée dans
>   `docs/cheques/demande-provisionnement-e2e-staging-2026-12-30.md`.

## 1. Lecture automatique (OCR / MICR / CMC7) — état : BLOQUÉ, NON SIMULÉ

Aucun SDK ni service OCR n'est installé, licencié ou configuré. L'interface
`src/lib/cheque-ocr.ts` expose le contrat technique (`reconnaitreCheque`,
`statutLectureCheque`) et renvoie toujours une erreur explicite
(`MESSAGE_LECTEUR_INDISPONIBLE`). Aucune valeur n'est inventée. Les champs
restent saisis et vérifiés humainement.

### Sources officielles consultées (30/12/2026)

| Fournisseur / techno | Source | Ce qui est confirmé | Limites / coût / confidentialité | Navigateur mobile Maroc |
|---|---|---|---|---|
| Mitek — Mobile Deposit / Check Automation | https://www.miteksystems.com/mobile-deposit | Capture, contrôle qualité image, CAR/LAR et lecture MICR pour dépôt mobile bancaire ; licencié par des institutions financières | SDK/contrat entreprise, tarification non publique, données traitées via service Mitek (hébergement US) ; conformité loi 09-08 / CNDP à instruire | SDK natif iOS/Android ; intégration web mobile non documentée publiquement sans accord |
| Scanbot SDK — Check Scanning / Data Capture | https://scanbot.io/ (page check scanning inaccessible le 30/12/2026) | SDK de capture documentaire mobile (barcode, document, data capture) | Licence commerciale par app/siège, pas de tarif public vérifié ; traitement on-device possible selon module | SDK natif + wrappers ; pas de preuve publique de support CMC7 marocain |
| 4Cheque (Base Digitale) | https://www.4cheque.com/ redirige vers https://basedigitale.com/vertical-banking-capital-market-insurance/incassi-e-pagamenti/4cheque/ | Solution italienne de traitement des chèques (endossement, OCR/MICR) orientée banques | Marché principal Italie (format CBI/MICR) ; licence bancaire, pas d'offre self-service publique ; localisation Maroc/CMC7 non démontrée | Plateforme serveur bancaire, pas de SDK navigateur mobile public |
| OCR open source / Tesseract | — | OCR générique imprimé | Peu fiable sur CMC7 (police magnétique) et champs manuscrits ; entraînement spécifique chèques marocains nécessaire ; coût d'exploitation GPU/CPU | Exécution serveur ou WASM lourd sur mobile |

### Décision

- Ne rien simuler : `getFournisseurLectureCheque()` retourne `null`.
- Pré-requis avant activation : licence commerciale, contrat de traitement
  des données (loi 09-08 / CNDP), jeu d'échantillons réels marocains
  anonymisés (banques, CMC7/MICR, montants manuscrits), taux d'erreur mesuré,
  test sur navigateurs mobiles Android/iOS réels, validation juridique.
- En attendant : capture photo privée (`cheque-docs`) + saisie/vérification
  humaine obligatoire dans POS, fournisseurs et registre central.

## 2. Référentiel bancaire marocain unique

Fichier central : `src/lib/banques-maroc.ts` (utilisé par POS, registre
Chèques, fiche Chèque, paiement fournisseur et règlement crédits).

- Source réglementaire : Bank Al-Maghrib — liste des établissements de crédit
  agréés (https://www.bam.ma/ ; page « établissements de crédit » non
  accessible depuis l'environnement le 30/12/2026, HTTP bloqué).
- Sites officiels vérifiés/renseignés dans le référentiel le 30/12/2026 :
  - Attijariwafa Bank — https://www.attijariwafabank.com/ (page consultée)
  - CIH Bank — https://www.cihbank.ma/ (page consultée)
  - Bank of Africa (BMCE) — https://www.bankofafrica.ma/
  - Banque Populaire (BCP) — https://www.banquepopulaire.ma/
  - Crédit Agricole du Maroc — https://www.creditagricole.ma/
  - Crédit du Maroc — https://www.creditdumaroc.ma/
  - BMCI — https://www.bmci.ma/
  - Al Barid Bank — https://www.albaridbank.ma/
  - CFG Bank — https://www.cfgbank.com/
  - Saham Bank / ex-SGMB — https://www.sahambank.com/
  - Bank Assafa — https://www.bankassafa.ma/
  - Umnia Bank — https://www.umnia.bank/
  - Bank Al Yousr — https://www.bank-alyousr.ma/
  - Al Akhdar Bank — https://www.alakhdarbank.ma/
  - Bank Al Karam / ex-BTI — https://www.bankalkaram.ma/
  - Banque Al-Amal — https://www.banquealamal.ma/
  - Dar Al Amane — https://www.daralaman.ma/
  - BTI Bank — https://www.btibank.com/
  - AFMA Bank — https://www.afma.ma/
  - CDG Capital — https://www.cdgcapital.ma/
- Règle : toute valeur historique hors référentiel (ex. « BMCE », « SGMB »,
  « Chaabi ») est conservée telle quelle via l'option « valeur existante » ;
  jamais de réécriture silencieuse.

## 3. Dates métier — exceptions à `ChampDateFr`

Tous les champs date métier utilisent `ChampDateFr` (saisie JJ/MM/AAAA +
calendrier, stockage ISO, dates postdatées conservées). Exceptions justifiées :

| Fichier | Champ | Justification |
|---|---|---|
| `src/app/reservation/page.tsx` | date de réservation publique | formulaire public sans session ni thème tableau de bord ; champ natif HTML conservé |
| `src/app/super-admin/onboarding/page.tsx` | date de début d'abonnement | écran onboarding super-admin hors périmètre module Chèques |
| `src/components/abonne-workspace.tsx` | date de début d'abonnement | espace abonné (gestion forfait) hors périmètre module Chèques |

Note : `src/components/ui/champ-date-fr.tsx` contient le seul `<input type="date">`
interne (calendrier déclenché par bouton, masqué visuellement), ce qui est le
fonctionnement attendu du composant.
