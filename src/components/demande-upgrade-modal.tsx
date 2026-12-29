"use client";

import { useState } from "react";
import { supabase } from "@/lib/supabase-browser";
import { ModaleAction } from "@/components/achats/modales-achats";
import { PLAN_LABEL, type PlanCode } from "@/lib/features";

/**
 * Demande de mise à niveau de forfait (Manager → Super Admin).
 *
 * Remplace l'ancienne simple boîte de dialogue : enregistre une VÉRIDABLE
 * demande via la RPC `demander_mise_a_niveau` (migration 0102), avec :
 *   - forfait actuel lu (my_plan) ;
 *   - choix du forfait demandé (SILVER / GOLD) ;
 *   - commentaire facultatif ;
 *   - anti-doublon géré côté serveur (une seule demande en attente) ;
 *   - confirmation réelle après enregistrement.
 * La demande ne change JAMAIS le forfait : seul le Super Admin peut valider.
 */

type Props = {
  ouvert: boolean;
  planCourant: PlanCode | null;
  onFermer: () => void;
  onSucces?: (message: string) => void;
};

type PlanDemande = Exclude<PlanCode, "standard">;

const OPTIONS: { code: PlanDemande; label: string; details: string }[] = [
  {
    code: "silver",
    label: "SILVER",
    details:
      "Tout STANDARD + stock avancé, achats & commandes fournisseurs, employés, atelier & interventions, rendez-vous, pneumatiques, scanner, Excel, rapports financiers, chèques, alertes, CRM.",
  },
  {
    code: "gold",
    label: "GOLD",
    details:
      "Tout SILVER + AUTO DYALI AI, automatisations intelligentes, analyses avancées, multi-sites, WhatsApp, rapports personnalisés, permissions avancées, fournisseurs avancés.",
  },
];

export function DemandeUpgradeModal({ ouvert, planCourant, onFermer, onSucces }: Props) {
  // L'état est réinitialisé à chaque ouverture grâce au `key` porté par le
  // parent (remontage complet) — évite tout setState dans un effet (règle React)
  // et pré-sélectionne le forfait supérieur au forfait courant.
  const [planDemande, setPlanDemande] = useState<PlanDemande>(() =>
    planCourant === "silver" ? "gold" : "silver",
  );
  const [commentaire, setCommentaire] = useState("");
  const [busy, setBusy] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);

  const options = planCourant === "gold" ? OPTIONS.filter((o) => o.code !== "gold") : OPTIONS;

  async function envoyer() {
    if (!supabase || busy) return;
    setBusy(true);
    setErreur(null);
    const { data, error } = await supabase.rpc("demander_mise_a_niveau", {
      p_plan_demande: planDemande,
      p_commentaire: commentaire.trim() === "" ? null : commentaire.trim(),
    });
    setBusy(false);
    if (error) {
      setErreur(error.message);
      return;
    }
    const res = data as { ok?: boolean; message?: string } | null;
    onSucces?.(res?.message ?? "Demande de mise à niveau enregistrée.");
    onFermer();
  }

  return (
    <ModaleAction
      ouvert={ouvert}
      titre="Demander une mise à niveau"
      busy={busy}
      erreur={erreur}
      libelleConfirmer="Envoyer la demande"
      libelleAnnuler="Fermer"
      onConfirmer={() => void envoyer()}
      onFermer={onFermer}
      confirmerDesactive={busy}
    >
      <div className="space-y-4">
        <p className="text-sm text-[#A7B7A8]">
          Forfait actuel :{" "}
          <strong className="text-[#DFE7E2]">
            {planCourant ? PLAN_LABEL[planCourant] : "—"}
          </strong>
          . Votre demande est transmise au Super Admin, qui seul peut valider le
          changement de forfait. Elle est enregistrée et journalisée.
        </p>

        {planCourant === "gold" ? (
          <p className="rounded-lg bg-[#344440]/60 px-3 py-2 text-xs text-[#A7B7A8]">
            Votre établissement dispose déjà du forfait le plus élevé (GOLD).
            Aucune mise à niveau n&apos;est nécessaire.
          </p>
        ) : (
          <fieldset className="space-y-2">
            <legend className="mb-1 block text-xs text-[#A7B7A8]">Forfait demandé *</legend>
            {options.map((o) => (
              <label
                key={o.code}
                className={
                  planDemande === o.code
                    ? "flex cursor-pointer items-start gap-2 rounded-lg border border-[#8FB59B]/60 bg-[#8FB59B]/10 p-3 text-sm"
                    : "flex cursor-pointer items-start gap-2 rounded-lg border border-[#46524d] p-3 text-sm"
                }
              >
                <input
                  type="radio"
                  name="plan-demande"
                  value={o.code}
                  checked={planDemande === o.code}
                  onChange={() => setPlanDemande(o.code)}
                  className="mt-1"
                />
                <span>
                  <span className="block font-bold text-[#E8ECE8]">{o.label}</span>
                  <span className="block text-xs text-[#A7B7A8]">{o.details}</span>
                </span>
              </label>
            ))}
          </fieldset>
        )}

        {planCourant !== "gold" && (
          <div className="space-y-1">
            <label className="mb-1 block text-xs text-[#A7B7A8]" htmlFor="upgrade-commentaire">
              Commentaire (facultatif)
            </label>
            <textarea
              id="upgrade-commentaire"
              className="champ min-h-20 w-full py-2 text-sm"
              rows={3}
              placeholder="Précisez le contexte de votre demande…"
              value={commentaire}
              onChange={(e) => setCommentaire(e.target.value)}
            />
          </div>
        )}
      </div>
    </ModaleAction>
  );
}
