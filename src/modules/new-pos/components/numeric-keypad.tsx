"use client";

/**
 * Clavier numérique de paiement — AUTO POS.
 *
 * Saisie tactile du montant reçu (règlement en espèces / partiel) :
 *  · 7 8 9 · 4 5 6 · 1 2 3 · 0 · virgule · effacement dernier chiffre · réinitialisation
 *  · affichage immédiat, calcul du reste à payer et de la monnaie à rendre
 *  · zones tactiles ≥ 44 px, sans dépendance au survol
 *
 * Composant PUR : la valeur et les déclencheurs sont remontés par props ;
 * aucun calcul financier n'est dupliqué ici (tout pilote reste géré par le
 * moteur de paiement existant).
 */

export type NumericKeypadProps = {
  /** Valeur saisie (chaîne libre, décimale acceptée). */
  value: string;
  onChange: (valeur: string) => void;
  /** Libellé du champ (ex. « Montant reçu »). */
  libelle?: string;
  /** Montant restant à couvrir (en centimes) affiché sous la saisie. */
  resteACouvrirCent?: number;
  /** Montant TTC de la vente (en centimes). */
  ttcCent?: number;
  /** Type de paiement courant (pour adapter l'affichage). */
  modePaiement?: string;
  /** Afficher une touche « Tout » pour saisir le reste exact. */
  afficherTout?: boolean;
};

function formatMad(cent: number): string {
  return `${(Number(cent ?? 0) / 100).toFixed(2)} DH`;
}

export function NumericKeypad({
  value,
  onChange,
  libelle = "Montant reçu",
  resteACouvrirCent = 0,
  ttcCent = 0,
  modePaiement = "especes",
  afficherTout = true,
}: NumericKeypadProps) {
  const euros = Number(String(value || "0").replace(",", ".")) || 0;
  const payeCent = Math.round(euros * 100);
  const reste = Math.max(0, Math.round(resteACouvrirCent) - payeCent);
  const monnaie = Math.max(0, payeCent - Math.round(resteACouvrirCent));
  const estEspeces = modePaiement === "especes";
  const libelleReste = estEspeces && monnaie > 0 ? "Monnaie à rendre" : "Reste à payer";
  const valeurReste = estEspeces && monnaie > 0 ? monnaie : reste;
  const complet = payeCent >= Math.round(resteACouvrirCent) && resteACouvrirCent > 0;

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
    if (cle === "Tout") {
      onChange((resteACouvrirCent / 100).toFixed(2).replace(".", ","));
      return;
    }
    if (cle === "00") {
      if (value === "") return;
      onChange(`${value}00`);
      return;
    }
    // chiffre
    if (value.startsWith("0") && value.length > 1 && !value.includes(",")) {
      onChange(cle); // « 05 » devient « 5 » au premier chiffre
      return;
    }
    onChange(value + cle);
  }

  const touches = [
    ["7", "8", "9", "⌫"],
    ["4", "5", "6", "C"],
    ["1", "2", "3", "0"],
    [",", "00", "Tout"],
  ];
  const touchesCoup = afficherTout ? touches : [...touches.slice(0, 3), [",", "00", "C"]];

  return (
    <div className="pos-keypad" role="group" aria-label={`Clavier numérique — ${libelle}`}>
      {/* Affichage immédiat du montant saisi */}
      <div className="pos-keypad-display">
        <p className="pos-keypad-display-label">{libelle}</p>
        <p className="pos-keypad-display-value" aria-live="polite">
          {value === "" ? "0,00" : value}
          <span className="pos-keypad-display-unit"> MAD</span>
        </p>
        <div className="pos-keypad-display-foot">
          <span className="pos-keypad-display-foot-left">
            {estEspeces ? "Espèces" : "Règlement"} · TTC {formatMad(ttcCent)}
          </span>
          <span className={`pos-keypad-display-foot-right ${complet ? "is-ok" : "is-warn"}`}>
            {libelleReste} : {formatMad(valeurReste)}
          </span>
        </div>
        {estEspeces && monnaie > 0 && (
          <p className="pos-keypad-monnaie" role="status">
            Remise en monnaie : <strong>{formatMad(monnaie)}</strong>
          </p>
        )}
      </div>

      {/* Clavier */}
      <div className="pos-keypad-grid">
        {touchesCoup.flat().map((cle) => {
          const estSpeciale = cle === "⌫" || cle === "C" || cle === "Tout" || cle === "00" || cle === ",";
          const wide = cle === "Tout" ? " is-wide" : "";
          const aria =
            cle === "⌫" ? "Effacer le dernier chiffre"
            : cle === "C" ? "Réinitialiser la saisie"
            : cle === "Tout" ? "Saisir le montant exact restant"
            : cle === "00" ? "Ajouter deux zéros"
            : cle === "," ? "Virgule"
            : `Chiffre ${cle}`;
          return (
            <button
              key={cle}
              type="button"
              onClick={() => presser(cle)}
              aria-label={aria}
              className={`pos-keypad-key ${estSpeciale ? "is-special" : ""}${wide}`}
            style={cle === "Tout" ? { gridColumn: "span 2" } : undefined}
            >
              {cle === "," ? "," : cle === "00" ? "00" : cle}
            </button>
          );
        })}
      </div>
    </div>
  );
}
