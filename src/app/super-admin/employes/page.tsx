"use client";

/**
 * AUTO DYALI — Super Admin › Comptes & Managers › Employés
 * Profils `employee` réels, jointure avec le répertoire `employees` (code, intitulé de poste).
 *
 * AUTO_D (12/12/2026) — parcours complet des actions :
 *   • Modifier / Suspendre / Réactiver passent par `admin_update_member_account`
 *     (migration 0045) avec repli local tant que la RPC n'est pas appliquée ;
 *   • Supprimer définitivement passe par `admin_delete_member_account`
 *     après recopie exacte du nom ;
 *   • la création renseigne TOUTES les colonnes NOT NULL de `employees`
 *     (establishment_id, full_name, code, job_title, weekly_hours,
 *     active_permanent) : auparavant l'insert échouait systématiquement.
 *
 * Limite connue et assumée : la création d'un profil employé ne génère pas
 * d'identifiants Supabase Auth. Un compte employé réellement connectable
 * exige un parcours d'invitation (Edge Function service_role), qui n'existe
 * pas encore. L'interface l'indique explicitement.
 */

import { useEffect, useMemo, useState } from "react";
import { supabase } from "@/lib/supabase-browser";
import { ModulePage } from "@/components/super-admin-module-page";
import { ModuleHeader, Chargement, Vide, Erreur } from "@/components/super-admin-page";
import { CartesMobileDataTable, type ColonneDataTable } from "@/components/data-table";
import { useFermetureEchap } from "@/lib/use-fermeture-echap";
import { AbonneActionsMenu } from "@/components/super-admin-actions-menu";
import { downloadCsv, dateFrCourte } from "@/lib/csv-export";
import { useNotification } from "@/lib/use-notification";
import {
  actionsPourCompte,
  confirmationSuppressionValide,
  peutSupprimerCompte,
  traduireErreurRpc,
  type CompteAction,
} from "@/lib/comptes-actions";

type Employee = {
  id: string;
  full_name: string;
  phone: string | null;
  establishment_id: string | null;
  role: string;
  is_active: boolean;
  created_at: string;
  job_title: string | null;
  code: string | null;
  establishment_name: string | null;
};

type EtabOption = { id: string; name: string };

const RPC_ABSENTE = /could not find the function|PGRST202|schema cache/i;

export default function EmployeesPage() {
  const [rows, setRows] = useState<Employee[]>([]);
  const [etabs, setEtabs] = useState<EtabOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [erreur, setErreur] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [recherche, setRecherche] = useState("");
  const [filtreEtat, setFiltreEtat] = useState<"tous" | "actifs" | "inactifs">("tous");
  const [traitement, setTraitement] = useState<string | null>(null);
  const [acteurId, setActeurId] = useState<string | null>(null);
  const [formOuvert, setFormOuvert] = useState(false);
  const [formMode, setFormMode] = useState<"creer" | "modifier">("creer");
  const [formId, setFormId] = useState<string | null>(null);
  const [formFullName, setFormFullName] = useState("");
  const [formJobTitle, setFormJobTitle] = useState("");
  const [formCode, setFormCode] = useState("");
  const [formPhone, setFormPhone] = useState("");
  const [formEstablishmentId, setFormEstablishmentId] = useState<string | null>(null);
  const [suppression, setSuppression] = useState<Employee | null>(null);
  const [confirmationNom, setConfirmationNom] = useState("");
  const { success: notifySuccess, error: notifyError } = useNotification();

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
    const [profiles, etabsRes, employees] = await Promise.all([
      supabase
        .from("profiles")
        .select("id, full_name, phone, establishment_id, role, is_active, created_at")
        .eq("role", "employee")
        .order("created_at", { ascending: false }),
      supabase.from("establishments").select("id, name").order("name"),
      supabase.from("employees").select("profile_id, code, job_title, establishment_id"),
    ]);
    if (profiles.error) {
      notifyError({ title: "Erreur de chargement", message: profiles.error.message });
      setLoading(false);
      return;
    }
    const etabList = (etabsRes.data ?? []) as EtabOption[];
    setEtabs(etabList);
    const etabMap = new Map(etabList.map((e) => [e.id, e.name]));
    const empByProfile = new Map<string, { code: string | null; job_title: string | null }>();
    for (const e of (employees.data ?? []) as Array<{ profile_id: string | null; code: string | null; job_title: string | null }>) {
      if (e.profile_id) empByProfile.set(e.profile_id, { code: e.code ?? null, job_title: e.job_title ?? null });
    }
    setRows(
      ((profiles.data ?? []) as Array<Record<string, unknown>>).map((p) => {
        const emp = empByProfile.get(p.id as string);
        const estabId = (p.establishment_id as string | null) ?? null;
        return {
          id: p.id as string,
          full_name: p.full_name as string,
          phone: (p.phone as string | null) ?? null,
          establishment_id: estabId,
          role: (p.role as string) ?? "employee",
          is_active: Boolean(p.is_active),
          created_at: (p.created_at as string) ?? "",
          job_title: emp?.job_title ?? null,
          code: emp?.code ?? null,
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
      return [r.full_name, r.phone, r.job_title, r.code, r.establishment_name]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(q));
    });
  }, [rows, recherche, filtreEtat]);

  /**
   * Met à jour le profil et la ligne `employees`. La RPC est prioritaire ;
   * en son absence, repli local explicite (RLS Super Admin) le temps que la
   * migration 0045 soit appliquée sur l'environnement.
   */
  async function enregistrerCompte(
    profileId: string,
    valeurs: {
      full_name: string;
      phone: string | null;
      establishment_id: string | null;
      is_active: boolean;
      code: string | null;
      job_title: string | null;
    },
  ): Promise<{ erreur: string | null; repli: boolean }> {
    if (!supabase) return { erreur: "Supabase non configuré.", repli: false };
    const { error } = await supabase.rpc("admin_update_member_account", {
      p_profile_id: profileId,
      p_full_name: valeurs.full_name,
      p_phone: valeurs.phone,
      p_establishment_id: valeurs.establishment_id,
      p_is_active: valeurs.is_active,
      p_code: valeurs.code,
      p_job_title: valeurs.job_title,
    });
    if (!error) return { erreur: null, repli: false };
    if (!RPC_ABSENTE.test(error.message)) return { erreur: traduireErreurRpc(error.message), repli: false };

    // Repli local : uniquement parce que la RPC n'est pas encore déployée.
    const { error: profilError } = await supabase
      .from("profiles")
      .update({
        full_name: valeurs.full_name,
        phone: valeurs.phone,
        establishment_id: valeurs.establishment_id,
        is_active: valeurs.is_active,
      })
      .eq("id", profileId);
    if (profilError) return { erreur: traduireErreurRpc(profilError.message), repli: true };

    if (valeurs.establishment_id) {
      const { data: existing } = await supabase
        .from("employees")
        .select("id")
        .eq("profile_id", profileId)
        .maybeSingle();
      const ligne = {
        establishment_id: valeurs.establishment_id,
        full_name: valeurs.full_name,
        code: valeurs.code?.trim() || `EMP-${profileId.slice(0, 6).toUpperCase()}`,
        job_title: valeurs.job_title?.trim() || "Employé",
      };
      const { error: empError } = existing?.id
        ? await supabase.from("employees").update(ligne).eq("id", existing.id)
        : await supabase.from("employees").insert({ ...ligne, profile_id: profileId, weekly_hours: 40, active_permanent: true, hired_at: new Date().toISOString().slice(0, 10) });
      if (empError) return { erreur: traduireErreurRpc(empError.message), repli: true };
    }
    return { erreur: null, repli: true };
  }

  async function basculer(row: Employee) {
    if (traitement !== null) return;
    setTraitement(row.id);
    setNotice(null);
    setErreur(null);
    const { erreur: err, repli } = await enregistrerCompte(row.id, {
      full_name: row.full_name,
      phone: row.phone,
      establishment_id: row.establishment_id,
      is_active: !row.is_active,
      code: row.code,
      job_title: row.job_title,
    });
    if (err) setErreur(err);
    else {
      notifySuccess({ title: "Statut modifié", message: `« ${row.full_name} » ${row.is_active ? "suspendu" : "réactivé"}.` });
      if (repli) setNotice("RPC admin_update_member_account absente : le repli local fonctionne (migration 0045 à appliquer en Production.)");
      await charger();
    }
    setTraitement(null);
  }

  async function creerEmploye() {
    if (!supabase) return;
    if (traitement !== null) return;
    setErreur(null);
    const nom = formFullName.trim();
    const code = formCode.trim();
    const poste = formJobTitle.trim();
    if (!formEstablishmentId) { setErreur("L'établissement est obligatoire."); return; }
    if (!nom) { setErreur("Le nom complet est obligatoire."); return; }
    if (!code) { setErreur("Le code employé est obligatoire (colonne NOT NULL)."); return; }
    if (!poste) { setErreur("L'intitulé de poste est obligatoire (colonne NOT NULL)."); return; }
    setTraitement("nouveau");

    const { data: profileData, error: profileError } = await supabase
      .from("profiles")
      .insert({ full_name: nom, phone: formPhone.trim() || null, establishment_id: formEstablishmentId, role: "employee", is_active: true })
      .select("id")
      .single();

    if (profileError || !profileData) {
      setErreur(traduireErreurRpc(profileError?.message) || "Impossible de créer le profil.");
      setTraitement(null);
      return;
    }

    const { error: employeeError } = await supabase.from("employees").insert({
      profile_id: profileData.id,
      establishment_id: formEstablishmentId,
      full_name: nom,
      code,
      job_title: poste,
      weekly_hours: 40,
      active_permanent: true,
      hired_at: new Date().toISOString().slice(0, 10),
    });

    if (employeeError) {
      // Ne pas laisser un profil orphelin derrière un échec de répertoire.
      await supabase.from("profiles").delete().eq("id", profileData.id);
      setErreur(traduireErreurRpc(employeeError.message));
      setTraitement(null);
      return;
    }

    await supabase.from("audit_log").insert({
      actor_id: acteurId,
      action: "create_employee",
      entity: "profile",
      entity_id: profileData.id,
      payload_json: { full_name: nom, job_title: poste, code, establishment_id: formEstablishmentId },
    });
    notifySuccess({
      title: "Employé créé",
      message: `« ${nom} » ajouté au répertoire. Aucun mot de passe n'a été créé : la connexion employé nécessite une invitation (Edge Function onboard-tenant non configurée).`,
    });
    setFormOuvert(false);
    resetForm();
    await charger();
    setTraitement(null);
  }

  async function enregistrerModification() {
    if (!formId) return;
    if (traitement !== null) return;
    setTraitement(formId);
    setErreur(null);
    const { erreur: err, repli } = await enregistrerCompte(formId, {
      full_name: formFullName.trim(),
      phone: formPhone.trim() || null,
      establishment_id: formEstablishmentId,
      is_active: rows.find((r) => r.id === formId)?.is_active ?? true,
      code: formCode.trim() || null,
      job_title: formJobTitle.trim() || null,
    });
    setTraitement(null);
    if (err) { setErreur(err); return; }
    if (repli) setNotice("RPC admin_update_member_account absente : le repli local fonctionne (migration 0045 à appliquer en Production.)");
    notifySuccess({ title: "Employé modifié", message: `« ${formFullName.trim()} » mis à jour.` });
    setFormOuvert(false);
    resetForm();
    await charger();
  }

  async function supprimerDefinitivement() {
    if (!supabase || !suppression) return;
    if (traitement !== null) return;
    if (!confirmationSuppressionValide(confirmationNom, suppression.full_name)) {
      setErreur("Le nom saisi ne correspond pas à l'employé à supprimer.");
      return;
    }
    setTraitement(suppression.id);
    setErreur(null);
    const { error } = await supabase.rpc("admin_delete_member_account", { p_profile_id: suppression.id });
    setTraitement(null);
    if (error) { setErreur(traduireErreurRpc(error.message)); return; }
    notifySuccess({ title: "Compte supprimé", message: `« ${suppression.full_name} » supprimé définitivement. La fiche employé, l'historique de présence et l'audit sont conservés.` });
    setSuppression(null);
    setConfirmationNom("");
    await charger();
  }

  function dispatchAction(row: Employee, action: CompteAction) {
    switch (action) {
      case "modifier":
        ouvrirModification(row);
        break;
      case "suspendre":
        void basculer(row);
        break;
      case "reactiver":
        void basculer(row);
        break;
      case "supprimer":
        if (!peutSupprimerCompte({ ...row, role: "employee" }, acteurId)) {
          setErreur("Vous ne pouvez pas supprimer votre propre compte.");
          return;
        }
        setSuppression(row);
        setConfirmationNom("");
        break;
    }
  }

  function resetForm() {
    setFormMode("creer");
    setFormId(null);
    setFormFullName("");
    setFormJobTitle("");
    setFormCode("");
    setFormPhone("");
    setFormEstablishmentId(null);
  }

  function ouvrirCreation() {
    resetForm();
    setFormOuvert(true);
  }

  function ouvrirModification(row: Employee) {
    setFormMode("modifier");
    setFormId(row.id);
    setFormFullName(row.full_name);
    setFormJobTitle(row.job_title ?? "");
    setFormCode(row.code ?? "");
    setFormPhone(row.phone ?? "");
    setFormEstablishmentId(row.establishment_id);
    setFormOuvert(true);
  }

  function exporter() {
    downloadCsv(
      `auto-dyali-employes-${new Date().toISOString().slice(0, 10)}.csv`,
      ["Nom", "Poste", "Code", "Téléphone", "Établissement", "État", "Créé le"],
      visibles.map((r) => [r.full_name, r.job_title ?? "—", r.code ?? "—", r.phone ?? "—", r.establishment_name ?? "—", r.is_active ? "Actif" : "Inactif", dateFrCourte(r.created_at)])
    );
  }

  // Fermeture Échap du modale création/modification employé — identique au
  // bouton Fermer (accessibilité clavier, mission UI §4/§5).
  useFermetureEchap(formOuvert, () => { setFormOuvert(false); resetForm(); });
  useFermetureEchap(suppression !== null, () => {
    setSuppression(null);
    setConfirmationNom("");
  });

  /* ----- Vue smartphone : cartes (mêmes données que le tableau) --------- */
  const cartesEmployes: ColonneDataTable<Employee>[] = [
    { cle: "nom", libelle: "Employé", cartePrimaire: true, sansTroncature: true, render: (r) => <span className="font-semibold text-[#D8DAD5]">{r.full_name}</span> },
    { cle: "poste", libelle: "Poste", cartePrimaire: true, sansTroncature: true, render: (r) => r.job_title ?? "—" },
    { cle: "code", libelle: "Code", render: (r) => r.code ?? "—" },
    { cle: "telephone", libelle: "Téléphone", render: (r) => r.phone ?? "—" },
    { cle: "etablissement", libelle: "Établissement", render: (r) => r.establishment_name ?? "—" },
    {
      cle: "etat",
      libelle: "État",
      render: (r) => (
        <span className={`font-semibold ${r.is_active ? "text-[#6FA88B]" : "text-[#C5716B]"}`}>
          {r.is_active ? "Actif" : "Inactif"}
        </span>
      ),
    },
  ];

  /** Actions employé — réutilisées desktop (colonne) et carte mobile. */
  function actionsEmploye(r: Employee) {
    return (
      <AbonneActionsMenu
        actions={actionsPourCompte({ ...r, role: "employee" })}
        onAction={(a) => dispatchAction(r, a as CompteAction)}
        disabled={traitement === r.id}
        label={r.full_name}
      />
    );
  }

  return (
    <ModulePage titre="Employés">
      <ModuleHeader
        surtitre="AUTO DYALI · Comptes professionnels"
        titre="Employés"
        description="Profils employés (rôle employee), avec poste et code depuis le répertoire employees — aucune donnée de session exposée."
        action={
          <>
            <button type="button" onClick={ouvrirCreation} className="rounded-lg border border-[#C6AA78]/40 px-4 py-2 text-sm text-[#D8DAD5] hover:bg-[#323d37] mr-2">
              Nouvel employé
            </button>
            <button type="button" onClick={exporter} className="rounded-lg border border-[#C6AA78]/40 px-4 py-2 text-sm text-[#D8DAD5] hover:bg-[#323d37]">
              Exporter CSV
            </button>
          </>
        }
      />

      <div className="carte-premium mt-6 grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-4">
        <label className="text-xs text-[#A7AEA8]">
          Recherche
          <input type="search" value={recherche} onChange={(e) => setRecherche(e.target.value)} placeholder="Nom, poste, code, téléphone, établissement…" className="champ mt-1 min-h-11 w-full" aria-label="Rechercher un employé" />
        </label>
        <label className="text-xs text-[#A7AEA8]">
          État
          <select value={filtreEtat} onChange={(e) => setFiltreEtat(e.target.value as typeof filtreEtat)} className="champ mt-1 min-h-11">
            <option value="tous">Tous</option>
            <option value="actifs">Actifs</option>
            <option value="inactifs">Inactifs</option>
          </select>
        </label>
        <div className="flex items-end lg:col-span-2">
          <p className="text-xs text-[#A7AEA8]"><span className="text-lg font-extrabold text-[#D8DAD5]">{visibles.length}</span> / {rows.length} employés</p>
        </div>
      </div>

      {notice && <p role="status" className="mt-4 rounded-lg bg-[#6FA88B]/10 px-4 py-3 text-sm text-[#8FC3A5]">{notice}</p>}
      {erreur && <div className="mt-4"><Erreur message={erreur} /></div>}

      {loading ? (
        <div className="mt-6"><Chargement /></div>
      ) : visibles.length === 0 ? (
        <div className="mt-6"><Vide titre="Aucun employé" detail={recherche ? "Aucun résultat pour cette recherche." : "Aucun profil employé enregistré."} /></div>
      ) : (
        <div className="carte mt-6 hidden overflow-hidden sm:block">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[920px] text-left text-sm">
              <thead className="bg-[#323d37]/50 text-xs uppercase text-[#A7AEA8]">
                <tr>
                  <th className="px-5 py-3">Employé</th>
                  <th className="px-5 py-3">Poste</th>
                  <th className="px-5 py-3">Code</th>
                  <th className="px-5 py-3">Téléphone</th>
                  <th className="px-5 py-3">Établissement</th>
                  <th className="px-5 py-3">État</th>
                  <th className="px-5 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#C6AA78]/10">
                {visibles.map((r) => (
                  <tr key={r.id}>
                    <td className="px-5 py-4">
                      <p className="font-semibold">{r.full_name}</p>
                      <p className="text-[11px] text-[#A7AEA8]">{r.phone ?? "—"} · {r.establishment_name ?? "—"}</p>
                    </td>
                    <td className="px-5 py-4 text-[#A7AEA8]">{r.job_title ?? "—"}</td>
                    <td className="px-5 py-4 text-[#A7AEA8]">{r.code ?? "—"}</td>
                    <td className="px-5 py-4 text-[#A7AEA8]">{r.phone ?? "—"}</td>
                    <td className="px-5 py-4 text-[#A7AEA8]">{r.establishment_name ?? "—"}</td>
                    <td className={`px-5 py-4 font-semibold ${r.is_active ? "text-[#6FA88B]" : "text-[#C5716B]"}`}>{r.is_active ? "Actif" : "Inactif"}</td>
                    <td className="px-5 py-4 text-right">
                      <AbonneActionsMenu
                        actions={actionsPourCompte({ ...r, role: "employee" })}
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

      <CartesMobileDataTable colonnes={cartesEmployes} lignes={visibles} actions={actionsEmploye} />

      {/* Formulaire création / modification */}
      {formOuvert && (
        <div className="ad-modal-overlay" role="dialog" aria-modal="true" aria-labelledby="employe-form-titre">
          <div className="carte ad-modal-panel w-full max-w-md bg-[#111514]">
            <div className="flex items-center justify-between mb-4">
              <h2 id="employe-form-titre" className="text-lg font-bold text-[#D8DAD5]">{formMode === "creer" ? "Nouvel employé" : "Modifier l'employé"}</h2>
              <button type="button" onClick={() => { setFormOuvert(false); resetForm(); }} className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg px-2 text-xs text-[#A7AEA8] hover:text-[#D8DAD5]">Fermer</button>
            </div>
            {formMode === "creer" && (
              <p className="mb-3 rounded-lg bg-[#D6A34D]/10 px-3 py-2 text-[11px] text-[#D6A34D]">
                Le profil et la fiche répertoire sont créés. Aucun mot de passe n’est généré :
                la connexion employé nécessite une invitation (parcours non disponible).
              </p>
            )}
            <form onSubmit={(e) => { e.preventDefault(); void (formMode === "creer" ? creerEmploye() : enregistrerModification()); }} className="space-y-4">
              <div>
                <label className="block text-xs text-[#A7AEA8] mb-1">Nom complet</label>
                <input type="text" value={formFullName} onChange={(e) => setFormFullName(e.target.value)} placeholder="Jean Dupont" className="champ w-full" required />
              </div>
              <div>
                <label className="block text-xs text-[#A7AEA8] mb-1">Poste / intitulé</label>
                <input type="text" value={formJobTitle} onChange={(e) => setFormJobTitle(e.target.value)} placeholder="Mécanicien, Responsable stock…" className="champ w-full" required />
              </div>
              <div>
                <label className="block text-xs text-[#A7AEA8] mb-1">Code employé</label>
                <input type="text" value={formCode} onChange={(e) => setFormCode(e.target.value)} placeholder="EMP-001" className="champ w-full" required />
              </div>
              <div>
                <label className="block text-xs text-[#A7AEA8] mb-1">Téléphone</label>
                <input type="text" value={formPhone} onChange={(e) => setFormPhone(e.target.value)} placeholder="+212 6 00 00 00 00" className="champ w-full" />
              </div>
              <div>
                <label className="block text-xs text-[#A7AEA8] mb-1">Établissement</label>
                <select value={formEstablishmentId ?? ""} onChange={(e) => setFormEstablishmentId(e.target.value || null)} className="champ w-full" required>
                  <option value="">Sélectionner…</option>
                  {etabs.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
                </select>
              </div>
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => { setFormOuvert(false); resetForm(); }} className="min-h-11 rounded-lg border border-[#C6AA78]/40 px-4 py-2 text-sm text-[#A7AEA8] hover:bg-[#323d37]">Annuler</button>
                <button type="submit" disabled={traitement === (formId ?? "nouveau")} className="min-h-11 rounded-lg bg-[#C6AA78] px-4 py-2 text-sm text-[#111514] font-bold hover:bg-[#b8c8bf] disabled:opacity-60">
                  {traitement === (formId ?? "nouveau") ? "…" : formMode === "creer" ? "Créer" : "Enregistrer"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Suppression définitive */}
      {suppression && (
        <div className="ad-modal-overlay" role="dialog" aria-modal="true" aria-labelledby="employe-delete-titre">
          <div className="carte my-auto w-full max-w-md bg-[#111514]">
            <h2 id="employe-delete-titre" className="text-lg font-bold text-[#C5716B]">Supprimer définitivement</h2>
            <p className="mt-2 text-sm text-[#A7AEA8]">
              Le compte d’accès de <strong className="text-[#D8DAD5]">{suppression.full_name}</strong> sera supprimé (profil + identifiants).
              La fiche employé et l’historique de présence sont conservés, ainsi que l’audit. Cette action est irréversible et distincte d’une suspension.
            </p>
            <label className="mt-4 block text-xs text-[#A7AEA8]">
              Recopiez le nom exact pour confirmer
              <input type="text" value={confirmationNom} onChange={(e) => setConfirmationNom(e.target.value)} className="champ mt-1 w-full" autoComplete="off" />
            </label>
            <div className="mt-4 flex justify-end gap-2">
              <button type="button" onClick={() => { setSuppression(null); setConfirmationNom(""); }} className="min-h-11 rounded-lg border border-[#C6AA78]/40 px-4 py-2 text-sm text-[#A7AEA8] hover:bg-[#323d37]">Annuler</button>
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
