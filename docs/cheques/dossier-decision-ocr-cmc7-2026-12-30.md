# Dossier de décision OCR / MICR / CMC7 — chèques marocains (30/12/2026)

Objectif mission §6 : produire un dossier de décision exploitable (et non un
simple « fournisseur non disponible »). Décision commerciale finale : HUMAINE.

## 0. Méthodologie et limites outillées (consignées, 30/12/2026)

- Recherche web générique : **indisponible** (outil `websearch` → HTTP 402,
  crédits espace de travail) ; DuckDuckGo : **captcha anti-bot** ; Bing :
  exploitable mais résultats français partiellement pollués.
- Pages officielles consultées **en direct** le 30/12/2026 :
  miteksystems.com/mobile-deposit ✅, scanbot.io ✅,
  basedigitale.com/…/4cheque ✅.
- Aucun prototype réalisé : **aucun échantillon de chèque marocain autorisé**
  n'est disponible (condition humaine §4) ; aucune licence/acquisition n'est
  engageable par l'agent (décision commerciale).
- Rien n'est simulé ni inventé : chaque affirmation ci-dessous renvoie à une
  page officielle consultée le 30/12/2026.

## 1. Tableau comparatif (critères mission §6)

### 1.1 Mitek — Mobile Deposit / MiSnap (mRDC)

Source : https://www.miteksystems.com/mobile-deposit (consultée 30/12/2026)

| Critère | Résultat | Preuve |
|---|---|---|
| Compatibilité Maroc | **Non vérifiée** | Page = standards US (Check 21, X9, CAR/LAR) ; aucune mention Maroc/Maghreb |
| Lecture CMC7 | **Non vérifiée** | Page : « MICR validation », « CAR/LAR matching » — CMC7 NON nommé |
| OCR manuscrit | Non démontré sur la page | Page : extraction « MICR and amount information » ; manuscrit non évoqué |
| API | **Disponible** (vérifié) | « Captured images are packaged and submitted through Mitek APIs » ; « Mitek APIs support integration » |
| Protection des données | **À vérifier** (contrat) | Images traitées via API Mitek (hébergement US, San Diego) ; privacy policy = cadre US ; contrat loi 09-08/CNDP Maroc à négocier |
| Coût | **Devis requis** | « Speak with an expert » — aucun tarif public |
| Licence | **À vérifier** | Licencié par « thousands of financial institutions » ; contrat entreprise non public |
| Capture mobile | Oui (vérifié) | MiSnap auto-capture front/back, contrôles qualité image |

### 1.2 Scanbot SDK — Data Capture Modules (checks)

Source : https://scanbot.io/ (consultée 30/12/2026)

| Critère | Résultat | Preuve |
|---|---|---|
| Compatibilité Maroc | **Non vérifiée** | Aucun mention Maroc/Maghreb sur la page |
| Lecture CMC7 | **Non vérifiée** | Page : extraction « MRZs, driver's licenses, passports, and **checks**, as key-value pairs » — CMC7/MICR NON évoqués |
| OCR manuscrit | Non démontré sur la page | « Data extraction » générique ; manuscrit non évoqué |
| API | **Disponible** (vérifié) | SDK mobile **et web** (« for mobile & web apps »), docs + démos + GitHub examples |
| Protection des données | **Favorable (vérifié)** | « On-Device Intelligence » — traitement **on-device** (les images n'ont pas à quitter l'appareil) ; hébergement propre possible |
| Coût | **Partiellement connu** | Mention « Fixed pricing » sur la page ; barème détaillé non récupéré (page pricing non consultée) |
| Licence | **À vérifier** | Licences par app/siège — contrat à obtenir |
| Capture mobile | Oui (vérifié) | SDK natif + web, capture documentaire |

### 1.3 Base Digitale (Groupe Sesa) — 4Cheque

Source : https://basedigitale.com/vertical-banking-capital-market-insurance/incassi-e-pagamenti/4cheque/ (consultée 30/12/2026)

| Critère | Résultat | Preuve |
|---|---|---|
| Compatibilité Maroc | **Alléguée, non démontrée** | Page : décode « tous les font les plus courants présents sur chaque chèque bancaire… de **chaque pays** » — aucune performance mesurée sur chèques marocains publiée |
| Lecture CMC7 | **Alléguée explicitement (seul fournisseur)** | Page : « In grado di decodificare **qualsiasi codeline con font MICR (CMC7 e E13B)** » — affirmation officielle, **non testée par nous** sur chèques marocains |
| OCR manuscrit | Non démontré sur la page | Solution focalisée codeline MICR +numérisation ; manuscrit non évoqué |
| API | **Intégration affirmée** | « facilement et complètement intégré avec les systèmes bancaires… compatibles avec les principaux langages de développement et environnements » — modalités techniques non publiques |
| Protection des données | **À vérifier** | Solution matériel (scanner A4) + logiciel en filiale/back-office banque ; modèle d'hébergement des images non documenté publiquement |
| Coût | **Devis requis** | Formulaire « Richiedi informazioni » / démo personnalisée — aucun tarif public |
| Licence | **À vérifier** | B2B bancaire (100 000+ installations banques italiennes, 200+ BCC) ; contrat non public |
| Capture mobile | **Non** | Solution **fiscale/comptoir** : scanner A4 + device unique — PAS de SDK mobile/web smartphone |

### 1.4 OCR interne (Tesseract & équivalents open source)

| Critère | Résultat | Preuve |
|---|---|---|
| Compatibilité Maroc | N/A | OCR générique imprimé |
| Lecture CMC7 | **Non fiable (conclusion technique établie)** | CMC7 = police magnétique à encre magnétique ; les OCR génériques ne lisent pas fiablement les codelines MICR sans entraînement spécifique ; aucun jeu d'entraînement public marocain identifié |
| OCR manuscrit | Non fiable | Champs manuscrits (montant en lettres, bénéficiaire) hors portée OCR générique sans modèle dédié |
| Coût | Ouvert source | Licence permissive ; coût = exploitation (CPU/GPU serveur ou WASM lourd mobile) |

## 2. Conclusion documentée (aucun fournisseur validable en l'état)

**Aucun fournisseur ne satisfait simultanément les critères de la mission** :
compatibilité Maroc démontrée + CMC7 + capture mobile/web pour AUTO DYALI +
coût/licence accessibles + protection des données conforme loi 09-08/CNDP.

- **4Cheque/Base Digitale** : seul à alléguer explicitement le CMC7, mais
  solution **matérielle de filiale bancaire** (pas de SDK mobile/web), prix sur
  devis, performance sur chèques marocains non démontrée. Pistes : compatible
  avec un usage « comptoir garage » (scanner A4) SI démonstration sur
  échantillons marocains réels + contrat données.
- **Scanbot SDK** : meilleure adéquation technique **capture + extraction
  clés/valeurs on-device** (mobile/web, prix fixe annoncé), mais **aucune
  affirmation CMC7/MICR** — ne pourrait couvrir que les champs imprimés
  standards, jamais présentés comme lecture CMC7.
- **Mitek** : mRDC bancaire complet (MICR, IQA, CAR/LAR) mais standards US,
  hébergement API US, prix non public, CMC7/Maroc non évoqués.
- **OCR interne** : non fiable sur CMC7 — écarté (jamais présenté comme
  compatible CMC7 sans preuve).

**Décision par défaut maintenue (état du code)** : saisie/vérification humaine
obligatoire, capture photo privée `cheque-docs`, `getFournisseurLectureCheque()`
retourne `null`, message explicite `MESSAGE_LECTEUR_INDISPONIBLE` — aucune
simulation (testé : vitest « Lecture automatique chèques — aucune simulation »).

## 3. Architecture prête à accueillir une solution future (vérifiée dans le code)

- Contrat fournisseur : `src/lib/cheque-ocr.ts` — `reconnaitreCheque(file)`,
  `statutLectureCheque()`, `getFournisseurLectureCheque()` (plug-in :
  ajout d'un fournisseur = implémenter le contrat + l'enregistrer, sans
  toucher l'UI).
- Validation humaine **déjà obligatoire** dans les 3 flux (POS classique, POS
  intervention, fournisseur) : champs pré-remplis jamais enregistrés sans
  validation (saisie manuelle = `sourceLecture: "manuel"`).
- Photo privée : bucket `cheque-docs`, chemin `{etab}/cheques/{uuid}`, URL
  signée 30 min, aucune data URL persistée (0052/0054 appliqués STAGING).
- Traçabilité : colonne `ocr_payload`/`ocr_confidence`/`ocr_provider` (0052) —
  réserve l'audit brut d'un futur fournisseur sans vérité implicite.

## 4. Conditions de levée (décision humaine §6 mission)

1. **Échantillons** : fournir 10–20 images de chèques marocains **anonymisés**
   (3 banques minimum, cas difficiles : plis, ombres, montants manuscrits).
2. **Démonstrations** : contacter Base Digitale (4Cheque — CMC7 allégué) et
   Scanbot (capture/extraction on-device) ; mesurer le taux d'erreur réel sur
   les échantillons ; exiger un contrat de traitement des données conforme
   loi 09-08 / CNDP (hébergement des images).
3. **Budget/licence** : arbitrer devis (4Cheque : scanner + licence filiale ;
   Scanbot : licence SDK par app ; Mitek : contrat institution).
4. **Intégration** : prototype isolé derrière `cheque-ocr.ts`, validation
   humaine conservée, métriques publiées dans ce dossier avant toute activation.
