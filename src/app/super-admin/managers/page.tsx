"use client";

/**
 * AUTO DYALI — Super Admin › Comptes & Managers
 * Profils `manager` réels, jointure avec le répertoire `clients`
 * (email/code par téléphone), activation/désactivation journalisée.
 *
 * AUTO_D (12/12/2026) — parcours complet des actions :
 *   • Modifier / Suspendre / Réactiver passent par `admin_update_manager`
 *     (garde Super Admin + journalisation côté serveur) ;
 *   • Supprimer définitivement passe par `admin_delete_member_account`
 *     (migration 0045) après recopie exacte du nom ;
 *   • aucune écriture directe dans `profiles` depuis l'interface.
 */

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { supabase } from "@/lib/supabase-browser";
import { ModulePage } from "@/components/super-admin-module-page";
import { ModuleHeader, Chargement, Vide, Erreur } from "@/components/super-admin-page";
import { AbonneActionsMenu } from "@/components/super-admin-actions-menu";
import { CartesMobileDataTable, type ColonneDataTable } from "@/components/data-table";
import { useFermetureEchap } from "@/lib/use-fermeture-echap";
import { downloadCsv, dateFrCourte } from "@/lib/csv-export";
import { useNotification } from "@/lib/use-notification";
import {
  actionsPourCompte,
  confirmationSuppressionValide,
  peutSupprimerCompte,
  traduireErreurRpc,
  type CompteAction,
} from "@/lib/comptes-actions";

type Manager = {
  id: string;
  full_name: string;
  phone: string | null;
  login_id: string | null;
  establishment_id: string | null;
  is_active: boolean;
  created_at: string;
  email: string | null;
  code: string | null;
  establishment_name: string | null;
};

type DirectoryRow = { code: string | null; email: string | null; phone: string | null };

export default function ManagersPage() {
  const [rows, setRows] = useState<Manager[]>([]);
  const [loading, setLoading] = useState(true);
  const [erreur, setErreur] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [recherche, setRecherche] = useState("");
  const [filtreEtat, setFiltreEtat] = useState<"tous" | "actifs" | "inactifs">("tous");
  const [traitement, setTraitement] = useState<string | null>(null);
  const [acteurId, setActeurId] = useState<string | null>(null);
  const { success: notifySuccess, error: notifyError } = useNotification();

  // Édition
  const [formOuvert, setFormOuvert] = useState(false);
  const [formId, setFormId] = useState<string | null>(null);
  const [formFullName, setFormFullName] = useState("");
  const [formPhone, setFormPhone] = useState("");
  const [formLoginId, setFormLoginId] = useState("");
  const [formEmail, setFormEmail] = useState("");

  // Suppression définitive
  const [suppression, setSuppression] = useState<Manager | null>(null);
  const [confirmationNom, setConfirmationNom] = useState("");

  // Fermeture Échap des deux modales — comportement identique aux boutons
  // Fermer/Annuler (accessibilité clavier, mission UI §4/§5).
  useFermetureEchap(formOuvert, () => setFormOuvert(false));
  useFermetureEchap(suppression !== null, () => {
    setSuppression(null);
    setConfirmationNom("");
  });

  useEffect(() => {
    void (async () => {
      if (!supabase) return;
      const { data } = await supabase.auth.getSession();
      setActeurId(data.session?.user.id ?? null);
      await charger();
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function charger() {
    if (!supabase) return;
    setLoading(true);
    setErreur(null);
    const [profiles, etabs, directory] = await Promise.all([
      supabase.from("profiles").select("id, full_name, phone, login_id, establishment_id, role, is_active, created_at").eq("role", "manager").order("created_at", { ascending: false }),
      supabase.from("establishments").select("id, name"),
      supabase.from("clients").select("code, email, phone"),
    ]);
    if (profiles.error) {
      notifyError({ title: "Erreur de chargement", message: profiles.error.message });
      setLoading(false);
      return;
    }
    const etabMap = new Map((etabs.data ?? []).map((e) => [(e as { id: string }).id, (e as { name: string }).name]));
    const dirByPhone = new Map<string, DirectoryRow>();
    for (const c of (directory.data ?? []) as DirectoryRow[]) {
      if (c.phone) dirByPhone.set(c.phone, c);
    }
    setRows(
      ((profiles.data ?? []) as Array<Record<string, unknown>>).map((p) => {
        const phone = (p.phone as string | null) ?? null;
        const info = phone ? dirByPhone.get(phone) : undefined;
        const estabId = (p.establishment_id as string | null) ?? null;
        return {
          id: p.id as string,
          full_name: p.full_name as string,
          phone,
          login_id: (p.login_id as string | null) ?? null,
          establishment_id: estabId,
          is_active: Boolean(p.is_active),
          created_at: (p.created_at as string) ?? "",
          email: info?.email ?? null,
          code: info?.code ?? null,
          establishment_name: estabId ? etabMap.get(estabId) ?? null : null,
        };
      })
    );
    setLoading(false);
  }

  const visibles = useMemo(() => {
    const q = recherche.trim().toLowerCase();
    return rows.filter((r) => {
      if (filtreEtat === "actifs" && !r.is_active) return false;
      if (filtreEtat === "inactifs" && r.is_active) return false;
      if (!q) return true;
      return [r.full_name, r.phone, r.email, r.code, r.establishment_name, r.login_id]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(q));
    });
  }, [rows, recherche, filtreEtat]);

  async function changerEtat(row: Manager, actif: boolean) {
    if (!supabase) return;
    if (traitement) return; // anti double-soumission
    setTraitement(row.id);
    setNotice(null);
    setErreur(null);
    const { error } = await supabase.rpc("admin_update_manager", {
      p_profile_id: row.id,
      p_full_name: row.full_name,
      p_login_id: row.login_id,
      p_phone: row.phone,
      p_is_active: actif,
      // Ne jamais réécrire l'e-mail Auth depuis l'annuaire `clients` :
      // null = « conserver l'e-mail actuel » dans admin_update_manager.
      p_email: null,
    });
    if (error) {
      setErreur(traduireErreurRpc(error.message));
    } else {
      notifySuccess({ title: "Statut modifié", message: `« ${row.full_name} » ${actif ? "réactivé" : "suspendu"}.` });
      await charger();
    }
    setTraitement(null);
  }

  function ouvrirModification(row: Manager) {
    setFormId(row.id);
    setFormFullName(row.full_name);
    setFormPhone(row.phone ?? "");
    setFormLoginId(row.login_id ?? "");
    setFormEmail("");
    setFormOuvert(true);
  }

  async function enregistrer() {
    if (!supabase || !formId) return;
    if (traitement !== null) return;
    setTraitement(formId);
    setErreur(null);
    const { error } = await supabase.rpc("admin_update_manager", {
      p_profile_id: formId,
      p_full_name: formFullName.trim(),
      p_login_id: formLoginId.trim() || null,
      p_phone: formPhone.trim() || null,
      p_is_active: rows.find((r) => r.id === formId)?.is_active ?? true,
      p_email: formEmail.trim() || null,
    });
    setTraitement(null);
    if (error) {
      setErreur(traduireErreurRpc(error.message));
      return;
    }
    notifySuccess({ title: "Manager modifié", message: "Les informations ont été enregistrées et journalisées." });
    setFormOuvert(false);
    await charger();
  }

  async function supprimerDefinitivement() {
    if (!supabase || !suppression) return;
    if (traitement !== null) return;
    if (!confirmationSuppressionValide(confirmationNom, suppression.full_name)) {
      setErreur("Le nom saisi ne correspond pas au manager à supprimer.");
      return;
    }
    setTraitement(suppression.id);
    setErreur(null);
    const { error } = await supabase.rpc("admin_delete_member_account", { p_profile_id: suppression.id });
    setTraitement(null);
    if (error) {
      setErreur(traduireErreurRpc(error.message));
      return;
    }
    notifySuccess({
      title: "Compte supprimé",
      message: `« ${suppression.full_name} » supprimé définitivement. L'historique d'audit est conservé.`,
    });
    setSuppression(null);
    setConfirmationNom("");
    await charger();
  }

  function dispatchAction(row: Manager, action: CompteAction) {
    switch (action) {
      case "modifier":
        ouvrirModification(row);
        break;
      case "suspendre":
        void changerEtat(row, false);
        break;
      case "reactiver":
        void changerEtat(row, true);
        break;
      case "supprimer":
        if (!peutSupprimerCompte({ ...row, role: "manager" }, acteurId)) {
          setErreur("Vous ne pouvez pas supprimer votre propre compte.");
          return;
        }
        setSuppression(row);
        setConfirmationNom("");
        break;
    }
  }

  function exporter() {
    downloadCsv(
      `auto-dyali-managers-${new Date().toISOString().slice(0, 10)}.csv`,
      ["Nom", "Email", "Code client", "Téléphone", "Établissement", "État", "Créé le"],
      visibles.map((r) => [r.full_name, r.email, r.code, r.phone, r.establishment_name, r.is_active ? "Actif" : "Inactif", dateFrCourte(r.created_at)])
    );
  }

  /* ----- Vue smartphone : cartes (mêmes données que le tableau) --------- */
  const cartesManagers: ColonneDataTable<Manager>[] = [
    { cle: "nom", libelle: "Manager", cartePrimaire: true, render: (r) => <span className="font-semibold text-[#E8ECE8]">{r.full_name}</span> },
    { cle: "contact", libelle: "Contact", cartePrimaire: true, render: (r) => `${r.email ?? "email non renseigné"} · ${r.phone ?? "—"}` },
    { cle: "code", libelle: "Code", render: (r) => r.code ?? "—" },
    { cle: "etablissement", libelle: "Établissement", render: (r) => r.establishment_name ?? "—" },
    {
      cle: "etat",
      libelle: "État",
      render: (r) => (
        <span className={`font-semibold ${r.is_active ? "text-[#5D9E7F]" : "text-[#C5716B]"}`}>
          {r.is_active ? "Actif" : "Inactif"}
        </span>
      ),
    },
  ];

  /** Actions manager — réutilisées desktop (colonne) et carte mobile. */
  function actionsManager(r: Manager) {
    return (
      <AbonneActionsMenu
        actions={actionsPourCompte({ ...r, role: "manager" })}
        onAction={(a) => dispatchAction(r, a as CompteAction)}
        disabled={traitement === r.id}
        label={r.full_name}
      />
    );
  }

  return (
    <ModulePage titre="Comptes & Managers">
      <ModuleHeader
        surtitre="AUTO DYALI · Comptes professionnels"
        titre="Comptes & Managers"
        description="Profils managers et employés (rôles manager et employee), email et code retrouvés via le répertoire clients — aucune donnée de session exposée."
        action={
          <>
            <Link
              href="/super-admin/employes/"
              className="rounded-lg border border-[#8FB59B]/40 px-4 py-2 text-sm text-[#DFE7E2] hover:bg-[#344440] mr-2"
            >
              Gérer les employés
            </Link>
            <button type="button" onClick={exporter} className="rounded-lg border border-[#8FB59B]/40 px-4 py-2 text-sm text-[#DFE7E2] hover:bg-[#344440]">
              Exporter CSV
            </button>
          </>
        }
      />

      <div className="carte-premium mt-6 grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-4">
        <label className="text-xs text-[#A7B7A8]">
          Recherche
          <input type="search" value={recherche} onChange={(e) => setRecherche(e.target.value)} placeholder="Nom, email, code, téléphone, établissement…" className="champ mt-1 min-h-11 w-full" aria-label="Rechercher un manager" />
        </label>
        <label className="text-xs text-[#A7B7A8]">
          État
          <select value={filtreEtat} onChange={(e) => setFiltreEtat(e.target.value as typeof filtreEtat)} className="champ mt-1 min-h-11">
            <option value="tous">Tous</option>
            <option value="actifs">Actifs</option>
            <option value="inactifs">Inactifs</option>
          </select>
        </label>
        <div className="flex items-end lg:col-span-2">
          <p className="text-xs text-[#A7B7A8]"><span className="text-lg font-extrabold text-[#E8ECE8]">{visibles.length}</span> / {rows.length} managers</p>
        </div>
      </div>

      {notice && <p role="status" className="mt-4 rounded-lg bg-[#5D9E7F]/10 px-4 py-3 text-sm text-[#7FBF9E]">{notice}</p>}
      {erreur && <div className="mt-4"><Erreur message={erreur} /></div>}

      {loading ? (
        <div className="mt-6"><Chargement /></div>
      ) : visibles.length === 0 ? (
        <div className="mt-6"><Vide titre="Aucun manager" detail={recherche ? "Aucun résultat pour cette recherche." : "Aucun profil manager enregistré."} /></div>
      ) : (
        <div className="carte mt-6 hidden overflow-hidden sm:block">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[820px] text-left text-sm">
              <thead className="bg-[#344440]/50 text-xs uppercase text-[#A7B7A8]">
                <tr>
                  <th className="px-5 py-3">Manager</th>
                  <th className="px-5 py-3">Code</th>
                  <th className="px-5 py-3">Établissement</th>
                  <th className="px-5 py-3">État</th>
                  <th className="px-5 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#8FB59B]/10">
                {visibles.map((r) => (
                  <tr key={r.id}>
                    <td className="px-5 py-4">
                      <p className="font-semibold">{r.full_name}</p>
                      <p className="text-[11px] text-[#A7B7A8]">{r.email ?? "email non renseigné"} · {r.phone ?? "—"}</p>
                    </td>
                    <td className="px-5 py-4 text-[#A7B7A8]">{r.code ?? "—"}</td>
                    <td className="px-5 py-4 text-[#A7B7A8]">{r.establishment_name ?? "—"}</td>
                    <td className={`px-5 py-4 font-semibold ${r.is_active ? "text-[#5D9E7F]" : "text-[#C5716B]"}`}>{r.is_active ? "Actif" : "Inactif"}</td>
                    <td className="px-5 py-4 text-right">
                      <AbonneActionsMenu
                        actions={actionsPourCompte({ ...r, role: "manager" })}
                        onAction={(a) => dispatchAction(r, a as CompteAction)}
                        disabled={traitement === r.id}
                        label={r.full_name}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <CartesMobileDataTable colonnes={cartesManagers} lignes={visibles} actions={actionsManager} />

      {/* Édition d'un manager */}
      {formOuvert && (
        <div className="ad-modal-overlay" role="dialog" aria-modal="true" aria-labelledby="manager-form-titre">
          <div className="carte ad-modal-panel w-full max-w-md bg-[#252D2D]">
            <div className="flex items-center justify-between mb-4">
              <h2 id="manager-form-titre" className="text-lg font-bold text-[#E8ECE8]">Modifier le manager</h2>
              <button type="button" onClick={() => setFormOuvert(false)} className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg px-2 text-xs text-[#A7B7A8] hover:text-[#DFE7E2]">Fermer</button>
            </div>
            <form onSubmit={(e) => { e.preventDefault(); void enregistrer(); }} className="space-y-4">
              <div>
                <label className="block text-xs text-[#A7B7A8] mb-1">Nom complet</label>
                <input type="text" value={formFullName} onChange={(e) => setFormFullName(e.target.value)} className="champ w-full" required />
              </div>
              <div>
                <label className="block text-xs text-[#A7B7A8] mb-1">Identifiant de connexion</label>
                <input type="text" value={formLoginId} onChange={(e) => setFormLoginId(e.target.value)} className="champ w-full" />
              </div>
              <div>
                <label className="block text-xs text-[#A7B7A8] mb-1">Téléphone</label>
                <input type="tel" value={formPhone} onChange={(e) => setFormPhone(e.target.value)} className="champ w-full" />
              </div>
              <div>
                <label className="block text-xs text-[#A7B7A8] mb-1">Nouvel e-mail (facultatif)</label>
                <input type="email" value={formEmail} onChange={(e) => setFormEmail(e.target.value)} placeholder={rows.find((r) => r.id === formId)?.email ?? "Laisser vide pour conserver"} className="champ w-full" />
                <p className="mt-1 text-[11px] text-[#A7B7A8]">Vide = e-mail de connexion inchangé. Le changement est journalisé côté serveur.</p>
              </div>
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setFormOuvert(false)} className="min-h-11 rounded-lg border border-[#8FB59B]/40 px-4 py-2 text-sm text-[#A7B7A8] hover:bg-[#344440]">Annuler</button>
                <button type="submit" disabled={traitement === formId} className="min-h-11 rounded-lg bg-[#8FB59B] px-4 py-2 text-sm text-[#252D2D] font-bold hover:bg-[#b8c8bf] disabled:opacity-60">
                  {traitement === formId ? "…" : "Enregistrer"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Suppression définitive */}
      {suppression && (
        <div className="ad-modal-overlay" role="dialog" aria-modal="true" aria-labelledby="manager-delete-titre">
          <div className="carte my-auto w-full max-w-md bg-[#252D2D]">
            <h2 id="manager-delete-titre" className="text-lg font-bold text-[#C5716B]">Supprimer définitivement</h2>
            <p className="mt-2 text-sm text-[#A7B7A8]">
              Le compte d’accès de <strong className="text-[#E8ECE8]">{suppression.full_name}</strong> sera supprimé (profil + identifiants).
              L’historique d’audit est conservé. Cette action est irréversible et distincte d’une suspension.
            </p>
            <label className="mt-4 block text-xs text-[#A7B7A8]">
              Recopiez le nom exact pour confirmer
              <input type="text" value={confirmationNom} onChange={(e) => setConfirmationNom(e.target.value)} className="champ mt-1 w-full" autoComplete="off" />
            </label>
            <div className="mt-4 flex justify-end gap-2">
              <button type="button" onClick={() => { setSuppression(null); setConfirmationNom(""); }} className="min-h-11 rounded-lg border border-[#8FB59B]/40 px-4 py-2 text-sm text-[#A7B7A8] hover:bg-[#344440]">Annuler</button>
              <button type="button" disabled={!confirmationSuppressionValide(confirmationNom, suppression.full_name) || traitement === suppression.id} onClick={() => void supprimerDefinitivement()} className="min-h-11 rounded-lg bg-[#C5716B] px-4 py-2 text-sm font-bold text-white hover:bg-[#d4837d] disabled:opacity-50">
                {traitement === suppression.id ? "Suppression…" : "Supprimer définitivement"}
              </button>
            </div>
          </div>
        </div>
      )}
    </ModulePage>
  );
}
