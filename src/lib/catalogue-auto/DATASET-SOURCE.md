# Catalogue automobile international — source et licence des données enrichies

## Source

- Dépôt : `gor3a/vehicle-makes-models` (GitHub), release **v1.0.3** (15/11/2026).
- Archive utilisée : `vehicle-data-json.zip` (dossier `json/json/<marque>.json`).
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
3. Pour chaque modèle sans génération AUTO DYALI préexistante, conserve au plus les **2 générations
   les plus récentes** disposant d'années valides et de moteurs, soit **787 générations ajoutées**
   (889 avec la base initiale).
4. Ajoute les motorisations dédupliquées par libellé + énergie + cylindrée + puissance + boîte,
   soit **2 506 motorisations ajoutées** (2 644 avec la base initiale) :
   - énergies : essence 1 194, diesel 545, électrique 327, hybride 335, hybride rechargeable 72,
     GNV 24, GPL 9 ;
   - boîte lisible normalisée (`Manuelle 6`, `Automatique 8`, `CVT`…), motricité
     (`traction`, `propulsion`, `4x4`) lorsqu'elle est renseignée ;
   - types de véhicule : dérivés de la catégorie AUTO DYALI du modèle
     (`tourisme`, `suv`, `4x4`, `utilitaire`, `pickup`) via `TYPES_VEHICULE`.

Commande de régénération :

```bash
node --experimental-strip-types scripts/build-catalogue-auto-dataset.mjs <chemin>/json/json
```

## Limites connues (qualité des données)

- Le dataset ne fournit pas de **version/finition commerciale** homogène : la fiche garde un champ
  version/finition facultatif saisi par l'utilisateur. Les libellés moteur du dataset sont conservés
  tels quels.
- Les **utilitaires** et certains modèles récents (ex. Tank, Ora, Jetour) n'ont pas de génération
  ou de motorisation dans la source : ils restent sélectionnables comme marque/modèle avec saisie
  manuelle contrôlée (génération, année, motorisation, énergie, cylindrée, puissance, boîte,
  transmission).
- Les catégories/type de véhicule sont ceux de la base AUTO DYALI (pas de champ `bodyType` fiable
  dans le dataset).
- Les générations issues du dataset portent des libellés de la source (`Clio V (2019)` etc.) et
  sont limitées aux deux plus récentes par modèle pour maîtriser le poids et éviter les doublons.
- Les colonnes `vehicles.version`, `color`, `gearbox`, `vehicle_type`, `notes` (migration 0068)
  stockent les caractéristiques du véhicule créé : `fuel_type` pour l'énergie, `gearbox` pour la
  boîte, `vehicle_type` pour le type (mappé sur la contrainte `vehicles_vehicle_type_chk` :
  tourisme/suv/4x4 → `voiture`, utilitaire/pick-up → `utilitaire`), `color` pour la couleur et
  `notes` pour les observations. Il n'existe pas de colonne dédiée « motorisation », « cylindrée »,
  « puissance » ou « transmission » : ces informations (version/finition, génération, motorisation,
  cylindrée, puissance, transmission) sont conservées dans `version` sous forme de synthèse lisible.
- `vehicles.mileage` est `NOT NULL DEFAULT 0` : si le kilométrage n'est pas saisi, la colonne est
  omise à l'insertion pour laisser la valeur par défaut de la base (le formulaire reste rapide).
