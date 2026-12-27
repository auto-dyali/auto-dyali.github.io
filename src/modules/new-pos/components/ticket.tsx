"use client";

/**
 * Ticket / petite facture imprimable affiché après validation d'un paiement.
 * - Aperçu lisible à l'écran (format ticket de caisse).
 * - Impression 80 mm monochrome, sans dépendance à la couleur de l'écran.
 * - Repli sur l'impression du navigateur si les fenêtres pop-up sont bloquées.
 */

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import type { TicketTermine } from "../hooks/use-pos";
import { etablissementCourant, ouvrirImpressionNavigateur } from "@/lib/print-pro-client";
import { libelleMethode } from "@/lib/print-pro";
import {
  construireTicketHtml,
  montantMad,
  type EtablissementImpression,
  type TicketImpression,
} from "@/lib/ticket-impression";

const STATUTS: Record<string, string> = {
  paid: "Payé",
  open: "À régler",
  opened: "Crédit client — à régler",
  partial: "Partiellement payé",
  refunded: "Remboursé",
  cancelled: "Annulé",
};

export function TicketVente({
  ticket,
  onFermer,
  document: natureDocument = "ticket",
  factureNumero = null,
  documentErreur = null,
}: {
  ticket: TicketTermine;
  onFermer: () => void;
  document?: "ticket" | "facture";
  factureNumero?: string | null;
  documentErreur?: string | null;
}) {
  const [etab, setEtab] = useState<EtablissementImpression | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);

  // En-tête réel de l'établissement (nom, adresse, téléphone) — jamais inventé.
  useEffect(() => {
    let vivant = true;
    void etablissementCourant()
      .then((e) => {
        if (!vivant || !e) return;
        setEtab({ nom: e.nom, adresse: e.adresse, ville: e.ville, telephone: e.telephone, email: e.email });
      })
      .catch(() => {
        // Pas d'en-tête distant : le ticket reste imprimable avec « AUTO DYALI ».
      });
    return () => {
      vivant = false;
    };
  }, []);

  // Fermeture au clavier (Échap) — l'écran de vente est déjà prêt derrière.
  useEffect(() => {
    const auClavier = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented) onFermer();
    };
    window.addEventListener("keydown", auClavier);
    return () => window.removeEventListener("keydown", auClavier);
  }, [onFermer]);

  const donnees = useMemo<TicketImpression>(() => {
    const vehicule = ticket.vehicule
      ? [ticket.vehicule.plaque, [ticket.vehicule.marque, ticket.vehicule.modele].filter(Boolean).join(" ")]
          .filter(Boolean)
          .join(" — ")
      : null;

    const lignesProduits = ticket.lignes.filter((l) => !l.mainOeuvre);
    const lignesMainOeuvre = ticket.lignes.filter((l) => l.mainOeuvre);
    const mainOeuvreCent = lignesMainOeuvre.reduce(
      (s, l) => s + Math.round(l.quantite * l.prixUnitaireCent),
      0,
    );

    return {
      reference: factureNumero ?? ticket.reference,
      document: natureDocument,
      date: ticket.date,
      statut: ticket.statut,
      client: ticket.client?.nomComplet ?? null,
      vehicule,
      lignes: lignesProduits.map((l) => ({
        libelle: l.libelle,
        quantite: l.quantite,
        prixUnitaire: l.prixUnitaireCent / 100,
      })),
      lignesMainOeuvre: lignesMainOeuvre.map((l) => ({
        libelle: l.libelle,
        quantite: l.quantite,
        prixUnitaire: l.prixUnitaireCent / 100,
      })),
      brutHt: (ticket.totaux.brutCent - mainOeuvreCent) / 100,
      remise: ticket.totaux.remiseTotalCent / 100,
      baseHtNette: (ticket.totaux.baseHtNetCent - mainOeuvreCent) / 100,
      tvaParTaux: ticket.totaux.tvaParTaux
        .filter((g) => g.tvaCent > 0)
        .map((g) => ({ taux: g.taux, montant: g.tvaCent / 100 })),
      mainOeuvre: mainOeuvreCent / 100,
      totalTtc: ticket.totaux.ttcCent / 100,
      reglements: ticket.reglements.map((r) => ({
        mode: libelleMethode(r.mode, "fr"),
        montant: r.montantCent / 100,
      })),
      monnaie: ticket.totaux.monnaieRendueCent / 100,
      reste: ticket.totaux.resteDuCent / 100,
    };
  }, [ticket, natureDocument, factureNumero]);

  const etablissement: EtablissementImpression = etab ?? { nom: "AUTO DYALI" };

  function imprimer() {
    setErreur(null);
    try {
      const html = construireTicketHtml(donnees, etablissement);
      const res = ouvrirImpressionNavigateur(html);
      if (res.ok) return;
      // Pop-up bloquée : repli sur l'impression du navigateur (l'aperçu est
      // isolé par la feuille @media print de globals.css).
      setErreur(res.message ?? "Impression bloquée par le navigateur.");
      document.body.classList.add("ticket-impression-active");
      window.print();
      document.body.classList.remove("ticket-impression-active");
    } catch (e) {
      setErreur(e instanceof Error ? e.message : "Impression impossible.");
    }
  }

  const estFacture = natureDocument === "facture";
  const libelleDocument = estFacture ? "Facture" : "Ticket";
  const statut = STATUTS[ticket.statut] ?? ticket.statut;
  const paye = ticket.totaux.payeCent;
  const titreDocument = estFacture
    ? (ticket.statut === "paid" || paye >= ticket.totaux.ttcCent ? "FACTURE" : "FACTURE — À RÉGLER")
    : (ticket.statut === "paid" || paye >= ticket.totaux.ttcCent ? "TICKET DE VENTE" : "TICKET — À RÉGLER");

  return (
    <div
      className="ticket-overlay fixed inset-0 z-[70] flex items-end justify-center overflow-y-auto bg-black/75 p-3 sm:items-center sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-label={`${libelleDocument} de vente ${donnees.reference}`}
    >
      <div className="ticket-modal w-full max-w-[430px] overflow-hidden rounded-2xl border border-[#D6A34D]/35 bg-[#07130d] shadow-[0_30px_120px_rgba(0,0,0,0.65)]">
        {/* --- Aperçu papier ------------------------------------------------- */}
        <div className="ticket-paper max-h-[72vh] overflow-y-auto bg-white px-4 py-5 text-[#111] sm:px-6">
          <header className="ticket-paper__head">
            <p className="ticket-paper__etab">{etablissement.nom}</p>
            {[etablissement.adresse, etablissement.ville].filter(Boolean).length > 0 && (
              <p>{[etablissement.adresse, etablissement.ville].filter(Boolean).join(", ")}</p>
            )}
            {etablissement.telephone && <p>Tél : {etablissement.telephone}</p>}
            {etablissement.email && <p>{etablissement.email}</p>}
          </header>

          <div className="ticket-paper__title">
            <span className="ticket-paper__doctype">{titreDocument}</span>
            <span className="ticket-paper__ref">N° {donnees.reference}</span>
            <span>{ticket.date}</span>
            <span>Client : {ticket.client?.nomComplet ?? "Comptoir"}</span>
            {donnees.vehicule && <span>Véhicule : {donnees.vehicule}</span>}
          </div>

          <table className="ticket-paper__table">
            <thead>
              <tr>
                <th>Article</th>
                <th className="num">Qté × PU</th>
                <th className="num">Montant</th>
              </tr>
            </thead>
            <tbody>
              {donnees.lignes.map((l, i) => (
                <tr key={`${l.libelle}-${i}`}>
                  <td>{l.libelle}</td>
                  <td className="num">
                    {l.quantite} × {montantMad(l.prixUnitaire)}
                  </td>
                  <td className="num">{montantMad(l.quantite * l.prixUnitaire)}</td>
                </tr>
              ))}
            </tbody>
          </table>

          {donnees.lignesMainOeuvre && donnees.lignesMainOeuvre.length > 0 && (
            <>
              <p className="ticket-paper__section">Main-d&apos;œuvre de réparation</p>
              <table className="ticket-paper__table">
                <thead>
                  <tr>
                    <th>Désignation</th>
                    <th className="num">Qté × PU</th>
                    <th className="num">Montant</th>
                  </tr>
                </thead>
                <tbody>
                  {donnees.lignesMainOeuvre.map((l, i) => (
                    <tr key={`mo-${l.libelle}-${i}`}>
                      <td>{l.libelle}</td>
                      <td className="num">
                        {l.quantite} × {montantMad(l.prixUnitaire)}
                      </td>
                      <td className="num">{montantMad(l.quantite * l.prixUnitaire)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          )}

          <div className="ticket-paper__totaux">
            <div><span>Sous-total HT produits</span><span>{montantMad(donnees.brutHt)}</span></div>
            {donnees.remise > 0.004 && (
              <div><span>Remise</span><span>− {montantMad(donnees.remise)}</span></div>
            )}
            <div><span>Base HT nette produits</span><span>{montantMad(donnees.baseHtNette)}</span></div>
            {donnees.tvaParTaux.map((g) => (
              <div key={g.taux}>
                <span>TVA {g.taux === 0 ? "exonérée" : `${g.taux}%`}</span>
                <span>{montantMad(g.montant)}</span>
              </div>
            ))}
            {(donnees.mainOeuvre ?? 0) > 0.004 && (
              <div className="gras"><span>Main-d&apos;œuvre</span><span>{montantMad(donnees.mainOeuvre ?? 0)}</span></div>
            )}
            <div className="ticket-paper__total"><span>TOTAL TTC</span><span>{montantMad(donnees.totalTtc)}</span></div>
          </div>

          <div className="ticket-paper__paiements">
            {ticket.reglements.length > 0 ? (
              ticket.reglements.map((r, i) => (
                <div key={`${r.mode}-${i}`}>
                  <span>{libelleMethode(r.mode, "fr")}</span>
                  <span>{montantMad(r.montantCent / 100)}</span>
                  {r.mode === "cheque" && r.cheque ? (
                    <>
                      <span> N° {r.cheque.numero} · {r.cheque.banque}</span>
                      <Link href={`/tableau-de-bord/cheques?open=${encodeURIComponent(r.cheque.numero)}`}>Fiche chèque</Link>
                    </>
                  ) : null}
                </div>
              ))
            ) : (
              <p>Aucun règlement encaissé.</p>
            )}
            {donnees.monnaie > 0.004 && (
              <div className="gras"><span>Monnaie rendue</span><span>{montantMad(donnees.monnaie)}</span></div>
            )}
            {donnees.reste > 0.004 && (
              <div className="gras"><span>Reste à payer</span><span>{montantMad(donnees.reste)}</span></div>
            )}
          </div>

          <p className="ticket-paper__merci">Merci de votre confiance — {etablissement.nom}</p>
          <p className="ticket-paper__statut">Statut : {statut}</p>
        </div>

        {/* --- Actions -------------------------------------------------------- */}
        <div className="ticket-no-print space-y-2 border-t border-[#D6A34D]/25 bg-[#07130d] p-3">
          {documentErreur && (
            <p role="status" className="rounded-lg border border-[#D6A34D]/40 bg-[#D6A34D]/10 px-2.5 py-1.5 text-[11px] text-[#F2D58A]">
              {documentErreur}
            </p>
          )}
          {erreur && (
            <p role="alert" className="rounded-lg border border-[#F0A8A4]/30 bg-[#F0A8A4]/10 px-2.5 py-1.5 text-[11px] text-[#F0A8A4]">
              {erreur} L’aperçu est isolé : validez l’impression du navigateur.
            </p>
          )}
          <div className="flex gap-2">
            <button
              type="button"
              onClick={imprimer}
              autoFocus
              className="pos-final-btn min-h-12 flex-1 rounded-xl text-sm font-black"
            >
              ⎙ Imprimer {estFacture ? "la facture" : "le ticket"}
            </button>
            <button
              type="button"
              onClick={onFermer}
              className="neon-btn-ghost min-h-12 flex-1 text-sm"
            >
              Fermer
            </button>
          </div>
          <p className="text-center text-[10px] text-[#8da298]">
            Ticket 80 mm — les montants sont ceux validés par le serveur.
          </p>
        </div>
      </div>
    </div>
  );
}
