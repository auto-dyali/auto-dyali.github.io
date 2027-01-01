"use client";

/**
 * AUTO DYALI — Primitives d'état des menus latéraux mégapro.
 *
 * Deux comportements partagés Pro / Employé / Super Admin :
 *   • barre latérale : mode développé / réduit persisté par espace et
 *     réduction automatique après sélection sur desktop (jamais sur mobile),
 *     OPTIONNELLE : la réduction ne s'applique que si la préférence « Réduire
 *     après sélection » est activée (défaut : Toujours développé) ;
 *   • groupes : repli/dépli persisté par espace, sans jamais masquer les
 *     entrées en mode réduit (icônes seules) ni bloquer l'entrée active.
 */

import { useCallback, useEffect, useState } from "react";

function lireStockage(cle: string): string | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage.getItem(cle);
  } catch {
    return null;
  }
}

function ecrireStockage(cle: string, valeur: string): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(cle, valeur);
  } catch {
    /* stockage indisponible (navigation privée) : état conservé en mémoire */
  }
}

export function useBarreLaterale({
  cleStockage,
  mediaDesktop = "(min-width: 1024px)",
  valeurReduite = "collapsed",
  valeurDeveloppee = "expanded",
}: {
  cleStockage: string;
  mediaDesktop?: string;
  valeurReduite?: string;
  valeurDeveloppee?: string;
}) {
  // Toujours démarrer sur l'état par défaut pour hydrater sans écart avec le
  // HTML statique, puis appliquer le choix persisté côté navigateur.
  const [reduite, setReduite] = useState(false);
  // Préférence « Réduire après sélection » : OFF par défaut (Toujours
  // développé). Persistée par espace, indépendamment de l'état réduit.
  const [autoReduction, setAutoReduction] = useState(false);
  const cleReductionAuto = `${cleStockage}-auto-reduce`;

  useEffect(() => {
    const stocke = lireStockage(cleStockage);
    if (stocke === null) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setReduite(stocke === valeurReduite);
  }, [cleStockage, valeurReduite]);

  useEffect(() => {
    // La clé canonique `auto-dyali-menu-mode` est la source de vérité ;
    // repli sur la clé legacy `auto-dyali-sidebar-auto-reduce`.
    const mode = lireStockage(CLE_MODE_MENU);
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setAutoReduction(mode !== null ? mode === "apres-selection" : lireStockage(cleReductionAuto) === "1");
  }, [cleReductionAuto]);

  const appliquer = useCallback(
    (suivante: boolean) => {
      setReduite(suivante);
      ecrireStockage(cleStockage, suivante ? valeurReduite : valeurDeveloppee);
    },
    [cleStockage, valeurReduite, valeurDeveloppee],
  );

  const basculer = useCallback(() => {
    setReduite((precedente) => {
      const suivante = !precedente;
      ecrireStockage(cleStockage, suivante ? valeurReduite : valeurDeveloppee);
      return suivante;
    });
  }, [cleStockage, valeurReduite, valeurDeveloppee]);

  const choisirAutoReduction = useCallback(
    (active: boolean) => {
      setAutoReduction(active);
      ecrireStockage(cleReductionAuto, active ? "1" : "0");
      ecrireStockage(CLE_MODE_MENU, active ? "apres-selection" : "developpe");
    },
    [cleReductionAuto],
  );

  const reduireApresSelection = useCallback(() => {
    // La réduction automatique ne s'applique que si la préférence est activée.
    if (!autoReduction) return;
    if (typeof window === "undefined") return;
    if (window.matchMedia(mediaDesktop).matches) {
      setReduite(true);
      ecrireStockage(cleStockage, valeurReduite);
    }
  }, [autoReduction, cleStockage, mediaDesktop, valeurReduite]);

  return { reduite, appliquer, basculer, reduireApresSelection, autoReduction, choisirAutoReduction };
}

// Clé canonique du mode menu « Toujours développé / Réduire après
// sélection » (valeurs "developpe" / "apres-selection"). Synchronisée
// avec la clé legacy auto-dyali-sidebar-auto-reduce ("1" / "0").
const CLE_MODE_MENU = "auto-dyali-menu-mode";

function lireGroupesFermes(cleStockage: string): Record<string, boolean> {
  const brut = lireStockage(cleStockage);
  if (!brut) return {};
  try {
    const liste = JSON.parse(brut);
    if (!Array.isArray(liste)) return {};
    return Object.fromEntries(
      liste.filter((id): id is string => typeof id === "string").map((id) => [id, true]),
    );
  } catch {
    return {};
  }
}

export function useGroupesReplies(cleStockage: string) {
  // Groupes ouverts par défaut au rendu initial (identique au HTML statique),
  // puis application des groupes repliés persistés après hydratation.
  const [fermes, setFermes] = useState<Record<string, boolean>>({});

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setFermes(lireGroupesFermes(cleStockage));
  }, [cleStockage]);

  const estOuvert = useCallback(
    (id: string, forceOuvert = false) => forceOuvert || !fermes[id],
    [fermes],
  );

  const basculer = useCallback(
    (id: string) => {
      setFermes((precedents) => {
        const suivants = { ...precedents };
        if (suivants[id]) delete suivants[id];
        else suivants[id] = true;
        ecrireStockage(cleStockage, JSON.stringify(Object.keys(suivants)));
        return suivants;
      });
    },
    [cleStockage],
  );

  return { estOuvert, basculer };
}
