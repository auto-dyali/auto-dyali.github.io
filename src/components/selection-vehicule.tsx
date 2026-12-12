"use client";

/**
 * AUTO DYALI — Sélection véhicule dépendante (catalogue international).
 *
 * Parcours : Marque → Modèle → (Génération → Année → Motorisation).
 * Chaque niveau propose « Autre » : une marque ou un modèle inconnu ne
 * bloque jamais l'enregistrement (champ libre affiché à la place).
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

import { useMemo } from "react";
import type { Energie } from "@/lib/catalogue-auto";
import {
  ANNEE_MAX,
  ANNEE_MIN,
  listerGenerations,
  listerMarques,
  listerModeles,
  listerMotorisations,
  VALEUR_AUTRE,
  anneeHorsGeneration,
  anneesPlausibles,
} from "@/lib/catalogue-auto";

export type ValeurVehicule = {
  marqueNom: string;
  modeleNom: string;
  generationNom: string;
  annee: string;
  motorisationNom: string;
  /** Énergie déduite de la motorisation du catalogue (si connue). */
  energie?: Energie;
};

export const VEHICULE_VIDE: ValeurVehicule = {
  marqueNom: "",
  modeleNom: "",
  generationNom: "",
  annee: "",
  motorisationNom: "",
};

const AUTRE_MODELE = "__autre_modele__";
const AUTRE_GENERATION = "__autre_generation__";
const AUTRE_MOTORISATION = "__autre_motorisation__";

const classesSelect = (compact: boolean) =>
  `champ w-full ${compact ? "min-h-10 text-sm" : "min-h-11"}`;
const classesTexte = (compact: boolean) =>
  `champ w-full ${compact ? "min-h-10 text-sm" : "min-h-11"}`;
const classesLabel = (compact: boolean) =>
  `${compact ? "text-[11px]" : "text-xs"} text-[#A7B7A8]`;

export function SelectionVehicule({
  valeur,
  surChange,
  niveaux = 5,
  compact = false,
}: {
  valeur: ValeurVehicule;
  surChange: (valeur: ValeurVehicule) => void;
  /** 2 = marque + modèle ; 5 = parcours complet. */
  niveaux?: 2 | 5;
  compact?: boolean;
}) {
  const marques = useMemo(() => listerMarques(), []);
  const marqueConnue = marques.find((m) => m.nom === valeur.marqueNom);
  const marqueId = marqueConnue?.id ?? null;
  const modeles = useMemo(() => (marqueId ? listerModeles(marqueId) : []), [marqueId]);
  const modeleConnu = modeles.find((m) => m.nom === valeur.modeleNom);
  const modeleId = modeleConnu?.id ?? null;
  const generations = useMemo(() => (modeleId ? listerGenerations(modeleId) : []), [modeleId]);
  const motorisations = useMemo(() => (modeleId ? listerMotorisations(modeleId) : []), [modeleId]);
  const bornes = useMemo(() => (modeleId ? anneesPlausibles(modeleId) : { debut: ANNEE_MIN, fin: ANNEE_MAX }), [modeleId]);

  const horsGeneration =
    valeur.generationNom !== "" &&
    valeur.annee !== "" &&
    anneeHorsGeneration(
      generations.find((g) => g.nom === valeur.generationNom)?.id ?? "",
      Number(valeur.annee),
    );

  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {/* ---------------------------------------------------------- Marque */}
      <label className="flex flex-col gap-1">
        <span className={classesLabel(compact)}>Marque *</span>
        {marqueConnue === null && valeur.marqueNom !== "" ? (
          <input
            className={classesTexte(compact)}
            value={valeur.marqueNom}
            onChange={(e) => surChange({ ...VEHICULE_VIDE, marqueNom: e.target.value })}
            placeholder="Marque libre (autre)"
            aria-label="Marque libre"
          />
        ) : (
          <select
            className={classesSelect(compact)}
            value={marqueConnue ? valeur.marqueNom : ""}
            onChange={(e) => {
              const nom = e.target.value;
              if (nom === VALEUR_AUTRE) surChange({ ...VEHICULE_VIDE, marqueNom: " " });
              else surChange({ ...VEHICULE_VIDE, marqueNom: nom });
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
        {marqueConnue === null && valeur.marqueNom !== "" && (
          <button type="button" onClick={() => surChange({ ...VEHICULE_VIDE })} className="self-start text-[11px] text-[#8FB59B] hover:underline">
            ← revenir au catalogue
          </button>
        )}
      </label>

      {/* ---------------------------------------------------------- Modèle */}
      <label className="flex flex-col gap-1">
        <span className={classesLabel(compact)}>Modèle *</span>
        {!marqueConnue ? (
          <input disabled className={classesSelect(compact) + " opacity-50"} value="" placeholder="Choisir d'abord une marque…" aria-label="Modèle du véhicule" />
        ) : modeleConnu === null && valeur.modeleNom !== "" ? (
          <input
            className={classesTexte(compact)}
            value={valeur.modeleNom}
            onChange={(e) => surChange({ ...valeur, modeleNom: e.target.value, generationNom: "", motorisationNom: "" })}
            placeholder="Modèle libre (autre)"
            aria-label="Modèle libre"
          />
        ) : (
          <select
            className={classesSelect(compact)}
            value={modeleConnu ? valeur.modeleNom : ""}
            onChange={(e) => {
              const nom = e.target.value;
              if (nom === AUTRE_MODELE) surChange({ ...valeur, modeleNom: " ", generationNom: "", motorisationNom: "" });
              else surChange({ ...valeur, modeleNom: nom, generationNom: "", motorisationNom: "" });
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
        {modeleConnu === null && valeur.modeleNom !== "" && (
          <button type="button" onClick={() => surChange({ ...valeur, modeleNom: "", generationNom: "", motorisationNom: "" })} className="self-start text-[11px] text-[#8FB59B] hover:underline">
            ← revenir au catalogue
          </button>
        )}
      </label>

      {niveaux < 5 ? null : (
        <>
          {/* ---------------------------------------------------- Génération */}
          <label className="flex flex-col gap-1">
            <span className={classesLabel(compact)}>Génération</span>
            {!modeleConnu || generations.length === 0 ? (
              <input
                className={classesTexte(compact)}
                value={valeur.generationNom}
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
                  surChange({ ...valeur, generationNom: nom === AUTRE_GENERATION ? " " : nom });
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
          </label>

          {/* ------------------------------------------------ Motorisation */}
          <label className="flex flex-col gap-1 sm:col-span-2">
            <span className={classesLabel(compact)}>Motorisation / version</span>
            {!modeleConnu || motorisations.length === 0 ? (
              <input
                className={classesTexte(compact)}
                value={valeur.motorisationNom}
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
                  const connue = motorisations.find((m) => m.libelle === nom);
                  surChange({
                    ...valeur,
                    motorisationNom: nom === AUTRE_MOTORISATION ? " " : nom,
                    energie: connue?.energie,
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
          </label>
        </>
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
      valeur={{ marqueNom, modeleNom, generationNom: "", annee: "", motorisationNom: "" }}
      surChange={(v) => {
        if (v.marqueNom !== marqueNom) surMarque(v.marqueNom.trim());
        else surModele(v.modeleNom.trim());
      }}
      niveaux={2}
      compact={compact}
    />
  );
}

