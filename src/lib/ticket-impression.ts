/**
 * AUTO DYALI — Ticket de vente imprimable (logique pure).
 *
 * Produit un document HTML autonome, monochrome et lisible sur une imprimante
 * thermique 58/80 mm comme sur une imprimante classique (A4). Aucune donnée
 * n'est inventée : tous les montants viennent du ticket calculé par le POS.
 */

export type LigneTicketImpression = {
  libelle: string;
  quantite: number;
  /** Prix unitaire HT en MAD (avant remise). */
  prixUnitaire: number;
};

export type ReglementTicketImpression = {
  mode: string;
  /** Montant en MAD. */
  montant: number;
};

export type TicketImpression = {
  reference: string;
  /** Nature du document imprimé (ticket de caisse ou facture). */
  document?: "ticket" | "facture";
  /** Date déjà formatée en français. */
  date: string;
  statut: string;
  client: string | null;
  vehicule: string | null;
  lignes: LigneTicketImpression[];
  /** Lignes de main-d'œuvre, imprimées dans une section distincte. */
  lignesMainOeuvre?: LigneTicketImpression[];
  /** Somme brute des lignes HT, avant remises (MAD) — produits uniquement. */
  brutHt: number;
  /** Remise totale (lignes + remise globale), en MAD. */
  remise: number;
  /** Base HT nette après remises (MAD) — produits uniquement. */
  baseHtNette: number;
  tvaParTaux: { taux: number; montant: number }[];
  /** Main-d'œuvre de réparation (MAD, jamais remisée). */
  mainOeuvre?: number;
  totalTtc: number;
  reglements: ReglementTicketImpression[];
  monnaie: number;
  reste: number;
};

export type EtablissementImpression = {
  nom: string;
  adresse?: string | null;
  ville?: string | null;
  telephone?: string | null;
  email?: string | null;
};

export function echapperTicket(valeur: unknown): string {
  return String(valeur ?? "")
    .split("&").join("&amp;")
    .split("<").join("&lt;")
    .split(">").join("&gt;")
    .split('"').join("&quot;")
    .split("'").join("&#39;");
}

/** Montant MAD à deux décimales, indépendant de la locale du poste. */
export function montantMad(valeur: number): string {
  const n = Number.isFinite(Number(valeur)) ? Number(valeur) : 0;
  return `${n.toLocaleString("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} MAD`;
}

function estPaye(statut: string): boolean {
  const s = statut.trim().toLowerCase();
  return s === "paid" || s === "paye" || s === "payé";
}

const STYLE_TICKET = `
@page { size: 80mm auto; margin: 0; }
* { box-sizing: border-box; }
html, body { margin: 0; padding: 0; background: #fff; color: #000; }
body {
  width: 80mm;
  padding: 4mm 3mm 6mm;
  font-family: "Courier New", ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 11px;
  line-height: 1.35;
}
h1 { margin: 0; font-size: 15px; line-height: 1.2; text-align: center; letter-spacing: .4px; }
.centre { text-align: center; }
.petit { font-size: 9.5px; }
.gras { font-weight: bold; }
.grand { font-size: 13px; }
.sep { border-top: 1px dashed #000; margin: 5px 0; }
table { width: 100%; border-collapse: collapse; }
th { font-size: 9.5px; text-align: left; border-bottom: 1px solid #000; padding: 2px 0; }
th.num, td.num { text-align: right; }
td { padding: 2px 0; vertical-align: top; }
td.num { white-space: nowrap; padding-left: 5px; }
.row { display: flex; justify-content: space-between; gap: 8px; }
.row span:last-child { white-space: nowrap; }
@media print {
  html, body { width: 80mm; }
}
`.trim();

/**
 * Construit le ticket complet. `autoPrint` déclenche le dialogue d'impression
 * dès l'ouverture du document (utilisé par le bouton « Imprimer »).
 */
export function construireTicketHtml(
  ticket: TicketImpression,
  etab: EtablissementImpression | null,
  opts: { autoPrint?: boolean } = {},
): string {
  const etablissement = etab?.nom?.trim() || "AUTO DYALI";
  const coordonnees = [etab?.adresse, etab?.ville].filter(Boolean).join(", ");

  const lignes = ticket.lignes
    .map((l) => {
      const montant = Number(l.quantite) * Number(l.prixUnitaire);
      return `
        <tr>
          <td>${echapperTicket(l.libelle)}</td>
          <td class="num">${echapperTicket(l.quantite)} × ${echapperTicket(montantMad(l.prixUnitaire))}</td>
          <td class="num">${echapperTicket(montantMad(montant))}</td>
        </tr>`;
    })
    .join("");

  const lignesMainOeuvre = (ticket.lignesMainOeuvre ?? [])
    .map((l) => {
      const montant = Number(l.quantite) * Number(l.prixUnitaire);
      return `
        <tr>
          <td>${echapperTicket(l.libelle)}</td>
          <td class="num">${echapperTicket(l.quantite)} × ${echapperTicket(montantMad(l.prixUnitaire))}</td>
          <td class="num">${echapperTicket(montantMad(montant))}</td>
        </tr>`;
    })
    .join("");

  const tva = ticket.tvaParTaux
    .map(
      (g) =>
        `<div class="row petit"><span>TVA ${g.taux === 0 ? "exonérée" : `${g.taux}%`}</span><span>${echapperTicket(montantMad(g.montant))}</span></div>`,
    )
    .join("");

  const reglements = ticket.reglements
    .map(
      (r) =>
        `<div class="row"><span>${echapperTicket(r.mode)}</span><span>${echapperTicket(montantMad(r.montant))}</span></div>`,
    )
    .join("");

  const reste = ticket.reste > 0.004
    ? `<div class="row gras"><span>Reste à payer</span><span>${echapperTicket(montantMad(ticket.reste))}</span></div>`
    : "";
  const monnaie = ticket.monnaie > 0.004
    ? `<div class="row"><span>Monnaie rendue</span><span>${echapperTicket(montantMad(ticket.monnaie))}</span></div>`
    : "";

  const estFacture = ticket.document === "facture";
  const titreDocument = estFacture
    ? (estPaye(ticket.statut) ? "FACTURE" : "FACTURE — À RÉGLER")
    : (estPaye(ticket.statut) ? "TICKET DE VENTE" : "TICKET — À RÉGLER");
  const titreFichier = estFacture ? "Facture" : "Ticket";
  const mainOeuvre = Number(ticket.mainOeuvre ?? 0);

  return `<!doctype html>
<html lang="fr">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${titreFichier} ${echapperTicket(ticket.reference)}</title>
<style>${STYLE_TICKET}</style>
</head>
<body>
  <h1>${echapperTicket(etablissement)}</h1>
  ${coordonnees ? `<div class="centre petit">${echapperTicket(coordonnees)}</div>` : ""}
  ${etab?.telephone ? `<div class="centre petit">Tél : ${echapperTicket(etab.telephone)}</div>` : ""}
  ${etab?.email ? `<div class="centre petit">${echapperTicket(etab.email)}</div>` : ""}
  <div class="sep"></div>
  <div class="centre gras grand">${titreDocument}</div>
  <div class="centre petit">N° ${echapperTicket(ticket.reference)}</div>
  <div class="petit">Date : ${echapperTicket(ticket.date)}</div>
  <div class="petit">Client : ${echapperTicket(ticket.client || "Comptoir")}</div>
  ${ticket.vehicule ? `<div class="petit">Véhicule : ${echapperTicket(ticket.vehicule)}</div>` : ""}
  <div class="sep"></div>
  <table>
    <thead><tr><th>Article</th><th class="num">Qté × PU</th><th class="num">Montant</th></tr></thead>
    <tbody>${lignes}</tbody>
  </table>
  ${lignesMainOeuvre ? `
  <div class="sep"></div>
  <div class="gras">Main-d'œuvre de réparation</div>
  <table>
    <thead><tr><th>Désignation</th><th class="num">Qté × PU</th><th class="num">Montant</th></tr></thead>
    <tbody>${lignesMainOeuvre}</tbody>
  </table>` : ""}
  <div class="sep"></div>
  <div class="row petit"><span>Sous-total HT produits</span><span>${echapperTicket(montantMad(ticket.brutHt))}</span></div>
  ${ticket.remise > 0.004 ? `<div class="row petit"><span>Remise</span><span>- ${echapperTicket(montantMad(ticket.remise))}</span></div>` : ""}
  <div class="row petit"><span>Base HT nette produits</span><span>${echapperTicket(montantMad(ticket.baseHtNette))}</span></div>
  ${tva}
  ${mainOeuvre > 0.004 ? `<div class="row petit"><span>Main-d'œuvre</span><span>${echapperTicket(montantMad(mainOeuvre))}</span></div>` : ""}
  <div class="row gras grand"><span>TOTAL TTC</span><span>${echapperTicket(montantMad(ticket.totalTtc))}</span></div>
  <div class="sep"></div>
  ${reglements || `<div class="petit">Aucun règlement encaissé.</div>`}
  ${monnaie}
  ${reste}
  <div class="sep"></div>
  <div class="centre petit">Merci de votre confiance — ${echapperTicket(etablissement)}</div>
  <div class="centre petit">${estFacture ? "Facture informatisée — à conserver." : "Ticket informatisé — conservez ce document."}</div>
  ${opts.autoPrint === false ? "" : "<script>window.onload = function () { window.focus(); window.print(); };</script>"}
</body>
</html>`;
}
