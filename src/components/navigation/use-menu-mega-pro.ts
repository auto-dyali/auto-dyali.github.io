"use client";

/**
 * AUTO DYALI — Primitives d'état des menus latéraux mégapro.
 *
 * Deux comportements partagés Pro / Employé / Super Admin :
 *   • barre latérale : mode développé / réduit persisté par espace et
 *     réduction automatique après sélection sur desktop (jamais sur mobile) ;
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

  useEffect(() => {
    const stocke = lireStockage(cleStockage);
    if (stocke === null) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setReduite(stocke === valeurReduite);
  }, [cleStockage, valeurReduite]);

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

  const reduireApresSelection = useCallback(() => {
    if (typeof window === "undefined") return;
    if (window.matchMedia(mediaDesktop).matches) {
      setReduite(true);
      ecrireStockage(cleStockage, valeurReduite);
    }
  }, [cleStockage, mediaDesktop, valeurReduite]);

  return { reduite, appliquer, basculer, reduireApresSelection };
}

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
