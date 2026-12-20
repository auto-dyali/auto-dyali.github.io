# Catalogue automobile international — source et licence des données enrichies

## Source

- Dépôt : `gor3a/vehicle-makes-models` (GitHub), release **v1.0.3** (15/11/2026).
- Archive utilisée : `vehicle-data-json.zip` (dossier `json/json/<marque>.json`) ; le dossier
  `csv/` (`makes-models.csv`, `engines.csv`) contient les mêmes données et a servi à vérifier
  l'absence de colonnes supplémentaires (voir « Limites connues »).
- Champs exploités dans les fiches constructeur : générations (`name`, `yearStart`, `yearEnd`) et
  motorisations (`label`, `fuelType`, `displacementCc`, `powerHp`, `transmission`, `drivetrain`).
- Aucune donnée n'est fabriquée : seules les valeurs présentes et plausibles du dataset sont
  reprises. Les valeurs hors bornes de contrôle (cylindrée 50–10 000 cm³, puissance 1–2 500 ch)
  sont ignorées (laissées vides, jamais remplacées par une estimation).

## Licences et attribution

- Code du générateur/dataset : licence **MIT**.
- Données : licence **ODbL v1.0** (Open Database License), avec attribution au projet
  `gor3a/vehicle-makes-models` et à sa source `autoevolution.com`.
- Toute redistribution du fichier dérivé `src/lib/catalogue-auto/dataset.ts` doit conserver cette
  attribution et les mentions de licence.

## Transformation (`scripts/build-catalogue-auto-dataset.mjs`)

Le script construit `src/lib/catalogue-auto/dataset.ts` de façon reproductible :

1. Charge les 167 marques et 776 modèles AUTO DYALI existants (`marques.ts`, `modeles.ts`).
2. Fait correspondre 128 marques et 580 modèles au dataset via normalisation des libellés et une
   table d'alias explicite (marques : DS Automobiles→DS, Xiaomi Auto→Xiaomi, etc. ; modèles :
   BMW Série 3→3 Series, Mercedes Classe C→C-Klasse, etc.). Aucun alias non vérifié.
3. Pour chaque modèle **sans** génération AUTO DYALI préexistante, ajoute **toutes** les générations
   du dataset dont la plage de production chevauche la période obligatoire **2010–2026** (une
   génération commencée avant 2010 mais encore produite après 2010 est conservée). La limite
   précédente (« 2 générations les plus récentes ») est supprimée : **1 392 générations ajoutées**,
   soit **1 494 au total** (102 de la base fournisseur + 1 392 du dataset).
   **Détection des doublons** : deux entrées source de même nom et même année de début sont
   fusionnées (moteurs réunis, plage la plus large retenue — une année de fin absente signifie
   « toujours en production »). La régénération est **idempotente** : deux exécutions produisent
   exactement le même fichier.
4. Pour un modèle qui possède déjà des générations AUTO DYALI (fiche fournisseur), aucune génération
   synthétique n'est dupliquée : les moteurs du dataset sont rattachés à la génération de base qui
   chevauche le plus leurs années réelles.
5. Ajoute les motorisations dédupliquées par libellé + énergie + cylindrée + puissance + boîte,
   soit **5 146 motorisations ajoutées** (**5 284 au total** : 138 de la base + 5 146 du dataset) :
   - énergies : essence 2 705, diesel 1 481, hybride 451, électrique 366, hybride rechargeable 79,
     GNV 53, GPL 11 ;
   - boîte lisible normalisée (`Manuelle 6`, `Automatique 8`, `CVT`…), motricité
     (`traction`, `propulsion`, `4x4`) lorsqu'elle est renseignée ;
   - types de véhicule : dérivés de la catégorie AUTO DYALI du modèle
     (`tourisme`, `suv`, `4x4`, `utilitaire`, `pickup`) via `TYPES_VEHICULE`.

Commande de régénération :

```bash
node --experimental-strip-types scripts/build-catalogue-auto-dataset.mjs <chemin>/json/json
```

## Statistiques réelles (vérifiables via `statistiquesCatalogue()`)

| Indicateur | Valeur |
| --- | --- |
| Marques | 167 |
| Modèles | 776 |
| Générations | 1 494 (102 base fournisseur + 1 392 dataset) |
| Motorisations | 5 284 (138 base + 5 146 dataset) |
| Plage d'années réelle des générations | 1959 – 2026 |
| Modèles avec au moins une génération | 495 |
| Modèles avec au moins une motorisation | 500 |
| Modèles couverts sur 2010–2026 | 495 |
| Marques sans modèle | 7 (Bugatti, Range Rover, Defender, Discovery, FAW, Saab, Magna Steyr) |

Ces chiffres sont vérifiés par `scripts/test-catalogue-auto.mjs` (seuils de non-régression,
détection des doublons, période 2010–2026) et exposés par `statistiquesCatalogue()`.

Couverture par pays (marques) : Chine 68, États-Unis 16, Royaume-Uni 13, Japon 13, Allemagne 9,
Italie 8, France 6, Inde 6, Corée du Sud 5, Suède 4, Russie 3, Espagne 2, Turquie 1 (TOGG),
Iran 2 (Iran Khodro, SAIPA), Malaisie 2, Viêt Nam 1.

Ces statistiques sont calculées sur les données présentes (`src/lib/catalogue-auto/index.ts`,
`statistiquesCatalogue()`) : elles ne prétendent pas que le catalogue est « mondialement complet ».
Les lacunes (marques sans modèle, modèles sans génération ou sans motorisation) sont affichées
telles quelles.

## Limites connues (qualité des données)

- Le dataset ne fournit **ni version/finition commerciale**, ni année de présentation distincte de
  l'année-modèle, ni année de commercialisation, ni marché/pays de vente par motorisation (les
  colonnes `csv/makes-models.csv` et `csv/engines.csv` ont été vérifiées : aucun de ces champs
  n'existe). Le formulaire garde donc un champ « Version / finition » facultatif saisi par
  l'utilisateur, et l'année saisie est contrôlée contre la plage de production de la génération
  (`anneeDebut`–`anneeFin` du dataset). Aucune de ces distinctions n'est inventée.
- **Peugeot Expert, Peugeot Boxer et Peugeot Partner (motorisations après 2010)** : absents du
  dataset sous licence (vérifié dans `json/peugeot.json` et `csv/engines.csv` : aucune ligne
  `Expert`/`Boxer`, et `Partner Combi` ne couvre que 2002–2008). Ces modèles restent sélectionnables
  (marque + modèle) avec saisie libre contrôlée de la génération, de l'année et de la motorisation ;
  aucune génération ni motorisation n'est fabriquée pour eux.
- Les **utilitaires** et certains modèles récents (ex. Tank, Ora, Jetour) n'ont pas de génération
  ou de motorisation dans la source : ils restent sélectionnables comme marque/modèle avec saisie
  manuelle contrôlée (génération, année, motorisation, énergie, cylindrée, puissance, boîte,
  transmission).
- Les catégories/type de véhicule sont ceux de la base AUTO DYALI (le champ `bodyType` du dataset
  est vide pour les modèles concernés).
- Les générations issues du dataset portent des libellés de la source (`508 (2014)`, `Captur (2019)`
  etc.) et couvrent toute la période 2010–2026 (plus seulement les deux plus récentes).
- Les colonnes `vehicles.version`, `color`, `gearbox`, `vehicle_type`, `notes` (migration 0068)
  stockent les caractéristiques du véhicule créé : `fuel_type` pour l'énergie, `gearbox` pour la
  boîte, `vehicle_type` pour le type (mappé sur la contrainte `vehicles_vehicle_type_chk` :
  tourisme/suv/4x4 → `voiture`, utilitaire/pick-up → `utilitaire`), `color` pour la couleur et
  `notes` pour les observations. Il n'existe pas de colonne dédiée « motorisation », « cylindrée »,
  « puissance » ou « transmission » : ces informations (version/finition, génération, motorisation,
  cylindrée, puissance, transmission) sont conservées dans `version` sous forme de synthèse lisible.
- `vehicles.mileage` est `NOT NULL DEFAULT 0` : si le kilométrage n'est pas saisi, la colonne est
  omise à l'insertion pour laisser la valeur par défaut de la base (le formulaire reste rapide).
