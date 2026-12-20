"use client";

/**
 * AUTO DYALI — Sélection véhicule dépendante (catalogue international).
 *
 * Parcours par défaut : Marque → Modèle → (Génération → Année → Motorisation).
 * Parcours étendu (`avecType`) : Type de véhicule → Marque → Modèle →
 * Génération/Version → Année → Motorisation.
 *
 * Chaque niveau propose « Autre » : une marque ou un modèle inconnu ne
 * bloque jamais l'enregistrement (champ libre affiché à la place). Les
 * valeurs techniques (énergie, cylindrée, puissance, boîte, transmission)
 * proviennent du catalogue quand la motorisation y figure ; sinon elles
 * restent saisissables manuellement dans des bornes contrôlées.
 *
 * Deux usages :
 *   - <SelectionVehicule niveaux={5}/> : fiche véhicule complète ;
 *   - <SelectionVehicule niveaux={2}/> ou <PaireMarqueModele/> : formulaires
 *     compacts (fiche client, POS).
 *
 * La valeur portée est toujours le NOM final (marque, modèle…) : les
 * formulaires stockent directement ces libellés, sans identifiant interne.
 * Un nom inconnu du catalogue = saisie libre « autre ».
 */

import { useMemo, useState } from "react";
import type { Energie, TypeVehicule } from "@/lib/catalogue-auto";
import {
  ANNEE_MAX,
  ANNEE_MIN,
  ENERGIES,
  TYPES_VEHICULE,
  anneeHorsGeneration,
  anneesPlausibles,
  listerGenerations,
  listerMarques,
  listerMarquesParType,
  listerModeles,
  listerModelesParType,
  listerMotorisations,
  rechercherCatalogue,
  typeDeModele,
  VALEUR_AUTRE,
} from "@/lib/catalogue-auto";

export type Transmission = "traction" | "propulsion" | "4x4";

export type ValeurVehicule = {
  typeVehicule?: TypeVehicule | "";
  marqueNom: string;
  modeleNom: string;
  generationNom: string;
  annee: string;
  motorisationNom: string;
  /** Énergie déduite de la motorisation du catalogue (ou saisie contrôlée). */
  energie?: Energie;
  /** Version / finition commerciale (facultative). */
  version?: string;
  /** Cylindrée en cm³ si connue. */
  cylindree?: number | null;
  /** Puissance en chevaux si connue. */
  puissance?: number | null;
  /** Boîte de vitesses lisible (« Automatique 8 », « Manuelle 6 »). */
  boite?: string;
  /** Transmission / motricité si connue. */
  transmission?: Transmission | "";
};

export const VEHICULE_VIDE: ValeurVehicule = {
  typeVehicule: "",
  marqueNom: "",
  modeleNom: "",
  generationNom: "",
  annee: "",
  motorisationNom: "",
  version: "",
  cylindree: null,
  puissance: null,
  boite: "",
  transmission: "",
};

const AUTRE_MODELE = "__autre_modele__";
const AUTRE_GENERATION = "__autre_generation__";
const AUTRE_MOTORISATION = "__autre_motorisation__";
const LIBRE = " ";

const classesSelect = (compact: boolean) =>
  `champ w-full ${compact ? "min-h-10 text-sm" : "min-h-11"}`;
const classesTexte = (compact: boolean) =>
  `champ w-full ${compact ? "min-h-10 text-sm" : "min-h-11"}`;
const classesLabel = (compact: boolean) =>
  `${compact ? "text-[11px]" : "text-xs"} text-[#A7B7A8]`;

function nombreControle(valeur: string, max: number): number | null {
  const chiffres = valeur.replace(/\D/g, "");
  if (!chiffres) return null;
  const n = Number(chiffres);
  if (!Number.isFinite(n) || n <= 0) return null;
  return Math.min(n, max);
}

/**
 * Validation partagée d'une sélection véhicule (catalogue ou saisie libre).
 * Ne bloque jamais un véhicule absent du catalogue ; vérifie les champs
 * obligatoires et refuse une année incohérente avec la génération choisie.
 */
export function verifierValeurVehicule(
  valeur: ValeurVehicule,
  options?: { exigerType?: boolean },
): string | null {
  if (options?.exigerType && !valeur.typeVehicule) return "Choisissez un type de véhicule.";
  const marqueNom = valeur.marqueNom.trim();
  const modeleNom = valeur.modeleNom.trim();
  if (!marqueNom) return "Choisissez une marque (catalogue ou saisie libre).";
  if (!modeleNom) return "Choisissez un modèle (catalogue ou saisie libre).";
  if (valeur.annee.trim() !== "") {
    const annee = Number(valeur.annee.trim());
    if (!Number.isInteger(annee) || annee < ANNEE_MIN || annee > ANNEE_MAX) {
      return `Année invalide : saisissez une année entre ${ANNEE_MIN} et ${ANNEE_MAX}.`;
    }
    const marque = listerMarques().find((m) => m.nom === marqueNom);
    const modele = marque ? listerModeles(marque.id).find((m) => m.nom === modeleNom) : undefined;
    if (modele && valeur.generationNom.trim() !== "") {
      const generation = listerGenerations(modele.id).find((g) => g.nom === valeur.generationNom);
      if (generation && anneeHorsGeneration(generation.id, annee)) {
        return `Année ${annee} incohérente avec la génération « ${generation.nom} » (${generation.anneeDebut}–${generation.anneeFin ?? "…"}). Choisissez une autre génération ou « Autre génération ».`;
      }
    }
  }
  return null;
}

export function SelectionVehicule({
  valeur,
  surChange,
  niveaux = 5,
  compact = false,
  avecType = false,
  rechercheRapide = false,
  afficherDetails = false,
}: {
  valeur: ValeurVehicule;
  surChange: (valeur: ValeurVehicule) => void;
  /** 2 = marque + modèle ; 5 = parcours complet. */
  niveaux?: 2 | 5;
  compact?: boolean;
  /** Ajoute le premier niveau Type de véhicule (filtre marques et modèles). */
  avecType?: boolean;
  /** Affiche une recherche rapide marque/modèle/alias au-dessus des listes. */
  rechercheRapide?: boolean;
  /** Affiche/édite les caractéristiques techniques (énergie, cylindrée…). */
  afficherDetails?: boolean;
}) {
  const [requete, setRequete] = useState("");
  const typeActif = avecType ? (valeur.typeVehicule || null) : null;

  const marques = useMemo(
    () => (typeActif ? listerMarquesParType(typeActif) : listerMarques()),
    [typeActif],
  );
  const marqueConnue = marques.find((m) => m.nom === valeur.marqueNom);
  const marqueId = marqueConnue?.id ?? null;
  const modeles = useMemo(
    () => (marqueId ? listerModelesParType(marqueId, avecType ? typeActif : null) : []),
    [marqueId, avecType, typeActif],
  );
  const modeleConnu = modeles.find((m) => m.nom === valeur.modeleNom);
  const modeleId = modeleConnu?.id ?? null;
  const generations = useMemo(() => (modeleId ? listerGenerations(modeleId) : []), [modeleId]);
  const generationActive = useMemo(() => {
    if (!modeleId) return null;
    if (valeur.generationNom && valeur.generationNom !== LIBRE) {
      return generations.find((g) => g.nom === valeur.generationNom) ?? null;
    }
    if (valeur.annee.trim().length === 4) {
      const annee = Number(valeur.annee);
      return (
        generations.find(
          (g) => annee >= g.anneeDebut && (g.anneeFin === null || annee <= g.anneeFin),
        ) ?? null
      );
    }
    return null;
  }, [modeleId, generations, valeur.generationNom, valeur.annee]);
  const motorisations = useMemo(() => {
    if (!modeleId) return [];
    const toutes = listerMotorisations(modeleId);
    if (!generationActive) return toutes;
    // Dépendance Année/Génération → Motorisation : quand le dataset relie une
    // motorisation à une génération, on n'affiche pas celles d'une autre
    // génération ; les motorisations historiques sans lien restent visibles.
    const compatibles = toutes.filter(
      (m) => !m.generationId || m.generationId === generationActive.id,
    );
    return compatibles.length > 0 ? compatibles : toutes;
  }, [modeleId, generationActive]);
  const bornes = useMemo(() => (modeleId ? anneesPlausibles(modeleId) : { debut: ANNEE_MIN, fin: ANNEE_MAX }), [modeleId]);

  const resultatsRecherche = useMemo(() => {
    if (!rechercheRapide || requete.trim().length < 2) return [];
    return rechercherCatalogue(requete, {
      type: typeActif,
      limite: 12,
    });
  }, [rechercheRapide, requete, typeActif]);

  const modeleLibre = valeur.modeleNom === LIBRE;
  const marqueLibreInconnue = marqueConnue === undefined && valeur.marqueNom.trim() !== "";
  const generationConnue = generations.some((g) => g.nom === valeur.generationNom);
  const motorisationConnue = motorisations.some((m) => m.libelle === valeur.motorisationNom);
  const generationHorsCatalogue = valeur.generationNom !== "" && !generationConnue;
  const motorisationHorsCatalogue = valeur.motorisationNom !== "" && !motorisationConnue;

  const horsGeneration =
    valeur.generationNom !== "" &&
    valeur.generationNom !== LIBRE &&
    valeur.annee !== "" &&
    anneeHorsGeneration(
      generations.find((g) => g.nom === valeur.generationNom)?.id ?? "",
      Number(valeur.annee),
    );

  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {rechercheRapide && (
        <div className="flex flex-col gap-1 sm:col-span-2">
          <label className="flex flex-col gap-1">
            <span className={classesLabel(compact)}>Recherche rapide catalogue</span>
            <input
              className={classesTexte(compact)}
              value={requete}
              onChange={(e) => setRequete(e.target.value)}
              placeholder="Marque, modèle ou alias (ex. Clio, Duster, BYD…)"
              aria-label="Recherche rapide catalogue"
              autoComplete="off"
            />
          </label>
          {resultatsRecherche.length > 0 && (
            <ul className="max-h-48 overflow-y-auto rounded-lg border border-[#46524D] bg-[#122018] p-1 text-xs" role="listbox" aria-label="Résultats catalogue">
              {resultatsRecherche.map((r) => (
                <li key={r.modele.id}>
                  <button
                    type="button"
                    className="flex w-full items-center justify-between gap-2 rounded px-2 py-1.5 text-left hover:bg-[#233929]"
                    onClick={() => {
                      const type = typeDeModele(r.modele) ?? "";
                      surChange({
                        ...VEHICULE_VIDE,
                        typeVehicule: avecType ? type : "",
                        marqueNom: r.marque.nom,
                        modeleNom: r.modele.nom,
                      });
                      setRequete("");
                    }}
                  >
                    <span>
                      {r.marque.nom} · <strong>{r.modele.nom}</strong>
                    </span>
                    {r.type && (
                      <span className="text-[10px] text-[#8FB59B]">
                        {TYPES_VEHICULE.find((t) => t.valeur === r.type)?.libelle ?? r.type}
                      </span>
                    )}
                  </button>
                </li>
              ))}
            </ul>
          )}
          {requete.trim().length >= 2 && resultatsRecherche.length === 0 && (
            <span className="text-[11px] text-[#A7B7A8]">
              Aucun résultat catalogue — choisissez « Autre marque » / « Autre modèle » ci-dessous.
            </span>
          )}
        </div>
      )}

      {/* ------------------------------------------------------- Type véhicule */}
      {avecType && (
        <label className="flex flex-col gap-1 sm:col-span-2">
          <span className={classesLabel(compact)}>Type de véhicule *</span>
          <select
            className={classesSelect(compact)}
            value={valeur.typeVehicule ?? ""}
            onChange={(e) => {
              const type = e.target.value as TypeVehicule | "";
              surChange({ ...VEHICULE_VIDE, typeVehicule: type });
            }}
            aria-label="Type de véhicule"
          >
            <option value="">Choisir un type…</option>
            {TYPES_VEHICULE.map((t) => (
              <option key={t.valeur} value={t.valeur}>
                {t.libelle}
              </option>
            ))}
          </select>
        </label>
      )}

      {/* ---------------------------------------------------------- Marque */}
      <label className="flex flex-col gap-1">
        <span className={classesLabel(compact)}>Marque *</span>
        {avecType && !typeActif ? (
          <input disabled className={classesSelect(compact) + " opacity-50"} value="" placeholder="Choisir d'abord un type…" aria-label="Marque du véhicule" />
        ) : marqueConnue === undefined && valeur.marqueNom !== "" ? (
          <input
            className={classesTexte(compact)}
            value={valeur.marqueNom === LIBRE ? "" : valeur.marqueNom}
            onChange={(e) => surChange({ ...VEHICULE_VIDE, typeVehicule: valeur.typeVehicule ?? "", marqueNom: e.target.value })}
            placeholder="Marque libre (autre)"
            aria-label="Marque libre"
          />
        ) : (
          <select
            className={classesSelect(compact)}
            value={marqueConnue ? valeur.marqueNom : ""}
            onChange={(e) => {
              const nom = e.target.value;
              if (nom === VALEUR_AUTRE)
                surChange({ ...VEHICULE_VIDE, typeVehicule: valeur.typeVehicule ?? "", marqueNom: LIBRE });
              else surChange({ ...VEHICULE_VIDE, typeVehicule: valeur.typeVehicule ?? "", marqueNom: nom });
            }}
            aria-label="Marque du véhicule"
          >
            <option value="">Choisir une marque…</option>
            {marques.map((m) => (
              <option key={m.id} value={m.nom}>
                {m.nom}
              </option>
            ))}
            <option value={VALEUR_AUTRE}>Autre marque…</option>
          </select>
        )}
        {marqueConnue === undefined && valeur.marqueNom !== "" && (
          <button
            type="button"
            onClick={() => surChange({ ...VEHICULE_VIDE, typeVehicule: valeur.typeVehicule ?? "" })}
            className="self-start text-[11px] text-[#8FB59B] hover:underline"
          >
            ← revenir au catalogue
          </button>
        )}
      </label>

      {/* ---------------------------------------------------------- Modèle */}
      <label className="flex flex-col gap-1">
        <span className={classesLabel(compact)}>Modèle *</span>
        {!marqueConnue && !marqueLibreInconnue ? (
          <input disabled className={classesSelect(compact) + " opacity-50"} value="" placeholder={avecType && !typeActif ? "Choisir d'abord un type…" : "Choisir d'abord une marque…"} aria-label="Modèle du véhicule" />
        ) : marqueLibreInconnue || (modeleConnu === undefined && valeur.modeleNom !== "") ? (
          <input
            className={classesTexte(compact)}
            value={modeleLibre ? "" : valeur.modeleNom}
            onChange={(e) =>
              surChange({
                ...valeur,
                modeleNom: e.target.value,
                generationNom: "",
                motorisationNom: "",
                cylindree: null,
                puissance: null,
                boite: "",
                transmission: "",
              })
            }
            placeholder="Modèle libre (autre)"
            aria-label="Modèle libre"
          />
        ) : (
          <select
            className={classesSelect(compact)}
            value={modeleConnu ? valeur.modeleNom : ""}
            onChange={(e) => {
              const nom = e.target.value;
              if (nom === AUTRE_MODELE)
                surChange({
                  ...valeur,
                  modeleNom: LIBRE,
                  generationNom: "",
                  motorisationNom: "",
                  cylindree: null,
                  puissance: null,
                  boite: "",
                  transmission: "",
                });
              else {
                const modele = modeles.find((m) => m.nom === nom);
                const type = avecType ? (typeDeModele(modele) ?? valeur.typeVehicule ?? "") : "";
                surChange({
                  ...valeur,
                  typeVehicule: type,
                  modeleNom: nom,
                  generationNom: "",
                  motorisationNom: "",
                  cylindree: null,
                  puissance: null,
                  boite: "",
                  transmission: "",
                });
              }
            }}
            aria-label="Modèle du véhicule"
          >
            <option value="">Choisir un modèle…</option>
            {modeles.map((m) => (
              <option key={m.id} value={m.nom}>
                {m.nom}
              </option>
            ))}
            <option value={AUTRE_MODELE}>Autre modèle…</option>
          </select>
        )}
        {marqueConnue && modeleConnu === undefined && valeur.modeleNom !== "" && (
          <button
            type="button"
            onClick={() => surChange({ ...valeur, modeleNom: "", generationNom: "", motorisationNom: "", cylindree: null, puissance: null, boite: "", transmission: "" })}
            className="self-start text-[11px] text-[#8FB59B] hover:underline"
          >
            ← revenir au catalogue
          </button>
        )}
      </label>

      {niveaux < 5 ? null : (
        <>
          {/* ---------------------------------------------------- Génération */}
          <label className="flex flex-col gap-1">
            <span className={classesLabel(compact)}>Génération</span>
            {!modeleConnu || generations.length === 0 || generationHorsCatalogue ? (
              <input
                className={classesTexte(compact)}
                value={valeur.generationNom === LIBRE ? "" : valeur.generationNom}
                onChange={(e) => surChange({ ...valeur, generationNom: e.target.value })}
                placeholder="Génération (libre)"
                aria-label="Génération du véhicule"
              />
            ) : (
              <select
                className={classesSelect(compact)}
                value={generations.some((g) => g.nom === valeur.generationNom) ? valeur.generationNom : ""}
                onChange={(e) => {
                  const nom = e.target.value;
                  surChange({
                    ...valeur,
                    generationNom: nom === AUTRE_GENERATION ? LIBRE : nom,
                    motorisationNom: "",
                    cylindree: null,
                    puissance: null,
                    boite: "",
                    transmission: "",
                  });
                }}
                aria-label="Génération du véhicule"
              >
                <option value="">Choisir une génération…</option>
                {generations.map((g) => (
                  <option key={g.id} value={g.nom}>
                    {g.nom} ({g.anneeDebut}–{g.anneeFin ?? "…"})
                  </option>
                ))}
                <option value={AUTRE_GENERATION}>Autre génération…</option>
              </select>
            )}
            {horsGeneration && (
              <span className="text-[11px] text-[#D6A34D]">⚠ Année hors plage de cette génération — vérifiez ou choisissez « Autre génération ».</span>
            )}
          </label>

          {/* ------------------------------------------------------- Année */}
          <label className="flex flex-col gap-1">
            <span className={classesLabel(compact)}>Année-modèle</span>
            <input
              type="number"
              inputMode="numeric"
              min={bornes.debut}
              max={bornes.fin}
              className={classesTexte(compact)}
              value={valeur.annee}
              onChange={(e) => surChange({ ...valeur, annee: e.target.value.replace(/\D/g, "").slice(0, 4) })}
              placeholder={`${bornes.debut}–${bornes.fin}`}
              aria-label="Année du véhicule"
            />
            {/* La source sous licence ne fournit qu'une plage de production par
                génération (`yearStart`–`yearEnd`) : ni année de présentation, ni
                année-modèle, ni année de commercialisation distincte. Aucune de
                ces distinctions n'est inventée — l'année saisie est contrôlée
                contre la plage de production de la génération choisie. */}
            <span className="text-[11px] text-[#A7B7A8]">
              Contrôlée sur la plage de production de la génération
              {generationActive
                ? ` (${generationActive.anneeDebut}–${generationActive.anneeFin ?? "…"})`
                : " (choisissez une génération pour la vérifier)"}
              . Année de présentation / commercialisation non distinguées par la source.
            </span>
          </label>

          {/* ------------------------------------------------ Motorisation */}
          <label className="flex flex-col gap-1 sm:col-span-2">
            <span className={classesLabel(compact)}>Motorisation / version</span>
            {!modeleConnu || motorisations.length === 0 || motorisationHorsCatalogue ? (
              <input
                className={classesTexte(compact)}
                value={valeur.motorisationNom === LIBRE ? "" : valeur.motorisationNom}
                onChange={(e) => surChange({ ...valeur, motorisationNom: e.target.value })}
                placeholder="Motorisation (libre) — ex. 1.5 dCi 110"
                aria-label="Motorisation du véhicule"
              />
            ) : (
              <select
                className={classesSelect(compact)}
                value={motorisations.some((m) => m.libelle === valeur.motorisationNom) ? valeur.motorisationNom : ""}
                onChange={(e) => {
                  const nom = e.target.value;
                  if (nom === AUTRE_MOTORISATION) {
                    surChange({
                      ...valeur,
                      motorisationNom: LIBRE,
                      cylindree: null,
                      puissance: null,
                      boite: "",
                      transmission: "",
                    });
                    return;
                  }
                  const connue = motorisations.find((m) => m.libelle === nom);
                  surChange({
                    ...valeur,
                    motorisationNom: nom,
                    energie: connue?.energie,
                    cylindree: connue?.cylindree ?? null,
                    puissance: connue?.puissance ?? null,
                    boite: connue?.boite ?? "",
                    transmission: connue?.transmission ?? "",
                  });
                }}
                aria-label="Motorisation du véhicule"
              >
                <option value="">Choisir une motorisation…</option>
                {motorisations.map((m) => (
                  <option key={m.id} value={m.libelle}>
                    {m.libelle}
                  </option>
                ))}
                <option value={AUTRE_MOTORISATION}>Autre motorisation…</option>
              </select>
            )}
            {modeleConnu && motorisations.length > 0 && motorisationHorsCatalogue && (
              <button
                type="button"
                onClick={() => surChange({ ...valeur, motorisationNom: "" })}
                className="self-start text-[11px] text-[#8FB59B] hover:underline"
              >
                ← revenir aux motorisations du catalogue
              </button>
            )}
          </label>
        </>
      )}

      {afficherDetails && (
        <div className="grid gap-3 sm:col-span-2 sm:grid-cols-3">
          <label className="flex flex-col gap-1">
            <span className={classesLabel(compact)}>Version / finition (facultatif)</span>
            <input
              className={classesTexte(compact)}
              value={valeur.version ?? ""}
              onChange={(e) => surChange({ ...valeur, version: e.target.value })}
              placeholder="Ex. Allure, GT Line…"
              aria-label="Version ou finition du véhicule"
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className={classesLabel(compact)}>Carburant / énergie</span>
            <select
              className={classesSelect(compact)}
              value={valeur.energie ?? ""}
              onChange={(e) => surChange({ ...valeur, energie: (e.target.value || undefined) as Energie | undefined })}
              aria-label="Carburant ou énergie du véhicule"
            >
              <option value="">Non précisé</option>
              {ENERGIES.map((en) => (
                <option key={en.valeur} value={en.valeur}>
                  {en.libelle}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1">
            <span className={classesLabel(compact)}>Boîte de vitesses</span>
            <input
              className={classesTexte(compact)}
              value={valeur.boite ?? ""}
              onChange={(e) => surChange({ ...valeur, boite: e.target.value })}
              placeholder="Ex. Manuelle 6, Automatique 8, CVT"
              aria-label="Boîte de vitesses du véhicule"
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className={classesLabel(compact)}>Cylindrée (cm³)</span>
            <input
              className={classesTexte(compact)}
              type="number"
              inputMode="numeric"
              min={50}
              max={10000}
              value={valeur.cylindree ?? ""}
              onChange={(e) => surChange({ ...valeur, cylindree: nombreControle(e.target.value, 10000) })}
              placeholder="Ex. 1499"
              aria-label="Cylindrée du véhicule"
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className={classesLabel(compact)}>Puissance (ch)</span>
            <input
              className={classesTexte(compact)}
              type="number"
              inputMode="numeric"
              min={1}
              max={2500}
              value={valeur.puissance ?? ""}
              onChange={(e) => surChange({ ...valeur, puissance: nombreControle(e.target.value, 2500) })}
              placeholder="Ex. 115"
              aria-label="Puissance du véhicule"
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className={classesLabel(compact)}>Transmission / motricité</span>
            <select
              className={classesSelect(compact)}
              value={valeur.transmission ?? ""}
              onChange={(e) => surChange({ ...valeur, transmission: e.target.value as Transmission | "" })}
              aria-label="Transmission du véhicule"
            >
              <option value="">Non précisée</option>
              <option value="traction">Traction (avant)</option>
              <option value="propulsion">Propulsion (arrière)</option>
              <option value="4x4">Intégrale / 4x4</option>
            </select>
          </label>
        </div>
      )}
    </div>
  );
}

/** Paie compacte marque + modèle (fiche client, POS). */
export function PaireMarqueModele({
  marqueNom,
  modeleNom,
  surMarque,
  surModele,
  compact = true,
}: {
  marqueNom: string;
  modeleNom: string;
  surMarque: (nom: string) => void;
  surModele: (nom: string) => void;
  compact?: boolean;
}) {
  return (
    <SelectionVehicule
      valeur={{ ...VEHICULE_VIDE, marqueNom, modeleNom }}
      surChange={(v) => {
        if (v.marqueNom !== marqueNom) surMarque(v.marqueNom.trim());
        else surModele(v.modeleNom.trim());
      }}
      niveaux={2}
      compact={compact}
    />
  );
}
