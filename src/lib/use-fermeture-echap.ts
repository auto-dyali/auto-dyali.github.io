import { useEffect } from "react";

/**
 * Ferme une fenêtre avec la touche Échap — accessibilité clavier
 * (mission UI Session 3 §4 « Fermeture des modales » / §5 « Navigation
 * clavier »).
 *
 * Actif uniquement quand `ouvert` est vrai ; l'écouteur est retiré à la
 * fermeture ou au démontage. `onFermer` est inclus aux dépendances : si
 * l'appelant passe un closure recréé à chaque render, l'écouteur est
 * simplement ré-abonné (coût négligeable pour un keydown).
 *
 * Le comportement de fermeture est IDENTIQUE à celui du bouton ×
 * (`form-pro__close`) de la fenêtre — aucun ajout de logique métier.
 * Les fenêtres avec garde-fou (données non enregistrées) doivent passer
 * leur fonction de fermeture complète en `onFermer`.
 */
export function useFermetureEchap(ouvert: boolean, onFermer: () => void) {
  useEffect(() => {
    if (!ouvert) return;
    const surKey = (e: KeyboardEvent) => {
      // Un contrôle imbriqué (ex. ComboBox ouverte) peut consommer Échap via
      // preventDefault afin de se fermer sans fermer la modale parente.
      if (e.key === "Escape" && !e.defaultPrevented) onFermer();
    };
    document.addEventListener("keydown", surKey);
    return () => document.removeEventListener("keydown", surKey);
  }, [ouvert, onFermer]);
}