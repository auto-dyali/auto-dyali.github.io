"use client";

/**
 * Clavier numérique tactile du POS — AUTO DYALI.
 *
 * Saisie du montant reçu (espèces / paiement partiel) directement sur
 * l'écran principal, comme sur la maquette de référence :
 *  · touches 7 8 9 ⌫ · 4 5 6 C · 1 2 3 0
 *  · zones tactiles ≥ 44 px, sans dépendance au survol
 *
 * Composant PUR : la valeur et le déclencheur sont remontés par props ;
 * aucun calcul financier n'est dupliqué ici.
 */

export type NumericKeypadProps = {
  /** Valeur saisie (chaîne libre, décimale acceptée). */
  value: string;
  onChange: (valeur: string) => void;
};

export function NumericKeypad({ value, onChange }: NumericKeypadProps) {
  function presser(cle: string) {
    if (cle === "C") {
      onChange("");
      return;
    }
    if (cle === "⌫") {
      onChange(value.slice(0, -1));
      return;
    }
    if (cle === ",") {
      if (value.includes(",")) return;
      onChange(value === "" ? "0," : `${value},`);
      return;
    }
    // Évite « 05 » : le premier zéro est remplacé par le chiffre suivant.
    if (value.startsWith("0") && value.length > 1 && !value.includes(",")) {
      onChange(cle);
      return;
    }
    onChange(value + cle);
  }

  const touches = ["7", "8", "9", "⌫", "4", "5", "6", "C", "1", "2", "3", "0"];

  return (
    <div className="grid grid-cols-4 gap-1" role="group" aria-label="Clavier numérique — montant reçu">
      {touches.map((cle) => {
        const estSpeciale = cle === "⌫" || cle === "C";
        const aria =
          cle === "⌫"
            ? "Effacer le dernier chiffre"
            : cle === "C"
              ? "Réinitialiser la saisie"
              : `Chiffre ${cle}`;
        return (
          <button
            key={cle}
            type="button"
            onClick={() => presser(cle)}
            aria-label={aria}
            className={`min-h-11 rounded-lg border text-base font-bold transition-colors ${
              estSpeciale
                ? "border-[#F2D58A]/40 bg-[#F2D58A]/10 text-[#F2D58A] hover:bg-[#F2D58A]/20"
                : "border-[#31ffb0]/25 bg-black/40 text-[#F2F7F3] hover:border-[#31ffb0]/55 hover:bg-[#31ffb0]/10"
            }`}
          >
            {cle}
          </button>
        );
      })}
    </div>
  );
}
