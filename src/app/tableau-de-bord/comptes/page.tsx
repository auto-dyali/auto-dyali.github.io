"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { supabase } from "@/lib/supabase-browser";
import { ShellApp } from "@/components/shell-app";
import { ModuleHeader, Chargement, Erreur, Vide } from "@/components/super-admin-page";
import { useNotification } from "@/lib/use-notification";
import { useProfil } from "@/lib/features";

type RoleOption = { valeur: string; label: string; description: string; roleBase: "manager" | "employee" };

const ROLES_PAR_FORFAIT_MANAGER: Record<string, RoleOption[]> = {
  standard: [
    { valeur: "employe", roleBase: "employee", label: "Employé", description: "Accès aux fonctions de base" },
    { valeur: "caissier", roleBase: "employee", label: "Caissier", description: "Point de vente et encaissements" },
  ],
  silver: [
    { valeur: "employe", roleBase: "employee", label: "Employé", description: "Accès aux fonctions de base" },
    { valeur: "caissier", roleBase: "employee", label: "Caissier", description: "Point de vente et encaissements" },
    { valeur: "gestionnaire_stock", roleBase: "employee", label: "Gestionnaire de stock", description: "Réceptions, sorties, inventaire" },
  ],
  gold: [
    { valeur: "employe", roleBase: "employee", label: "Employé", description: "Accès aux fonctions de base" },
    { valeur: "caissier", roleBase: "employee", label: "Caissier", description: "Point de vente et encaissements" },
    { valeur: "gestionnaire_stock", roleBase: "employee", label: "Gestionnaire de stock", description: "Réceptions, sorties, inventaire" },
    { valeur: "comptable", roleBase: "employee", label: "Comptable", description: "Factures, paiements, rapports financiers" },
    { valeur: "finance", roleBase: "employee", label: "Finance", description: "Trésorerie, analyse financière avancée" },
  ],
};
const ROLES_PAR_FORFAIT_SA: Record<string, RoleOption[]> = {
  standard: [
    { valeur: "manager", roleBase: "manager", label: "Manager", description: "Gestion complète de l'établissement" },
    { valeur: "employe", roleBase: "employee", label: "Employé", description: "Accès aux fonctions de base" },
    { valeur: "caissier", roleBase: "employee", label: "Caissier", description: "Point de vente et encaissements" },
  ],
  silver: [
    { valeur: "manager", roleBase: "manager", label: "Manager", description: "Gestion complète de l'établissement" },
    { valeur: "employe", roleBase: "employee", label: "Employé", description: "Accès aux fonctions de base" },
    { valeur: "caissier", roleBase: "employee", label: "Caissier", description: "Point de vente et encaissements" },
    { valeur: "gestionnaire_stock", roleBase: "employee", label: "Gestionnaire de stock", description: "Réceptions, sorties, inventaire" },
  ],
  gold: [
    { valeur: "manager", roleBase: "manager", label: "Manager", description: "Gestion complète de l'établissement" },
    { valeur: "employe", roleBase: "employee", label: "Employé", description: "Accès aux fonctions de base" },
    { valeur: "caissier", roleBase: "employee", label: "Caissier", description: "Point de vente et encaissements" },
    { valeur: "gestionnaire_stock", roleBase: "employee", label: "Gestionnaire de stock", description: "Réceptions, sorties, inventaire" },
    { valeur: "comptable", roleBase: "employee", label: "Comptable", description: "Factures, paiements, rapports financiers" },
    { valeur: "finance", roleBase: "employee", label: "Finance", description: "Trésorerie, analyse financière avancée" },
  ],
};

type QuotaState = { planCode: string; quotaManager: number; quotaEmployee: number; usedManager: number; usedEmployee: number };
type UserRow = { id: string; full_name: string; phone: string | null; role: "manager" | "employee" | string; fonction: string | null; is_active: boolean; login_id: string | null; employee_code: string | null; };

function planLabel(plan: string) { return (plan || "standard").toUpperCase(); }
function splitName(full: string): { nom: string; prenom: string } {
  const parts = (full || "").trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return { nom: "—", prenom: "—" };
  if (parts.length === 1) return { nom: parts[0], prenom: "—" };
  return { prenom: parts.slice(0, -1).join(" "), nom: parts.slice(-1).join(" ") };
}
function roleLabel(role: string, fonction: string | null) {
  const f = (fonction || "").trim();
  const map: Record<string, string> = { employe: "Employé", caissier: "Caissier", gestionnaire_stock: "Gestionnaire de stock", comptable: "Comptable", finance: "Finance", technicien: "Technicien", support: "Support", manager: "Manager" };
  if (f && map[f]) return map[f];
  if (role === "manager") return "Manager";
  return map[f] || (f ? f.replace(/_/g, " ") : "Employé");
}
function validatePasswordClient(password: string): string | null {
  if (password.length < 8) return "Le mot de passe doit contenir au moins 8 caractères.";
  if (!/[A-Z]/.test(password)) return "Le mot de passe doit contenir au moins une lettre majuscule.";
  if (!/[0-9]/.test(password)) return "Le mot de passe doit contenir au moins un chiffre.";
  if (!/[^A-Za-z0-9]/.test(password)) return "Le mot de passe doit contenir au moins un symbole (ex: @ # ! ?).";
  return null;
}
function traduireErreur(msg?: string | null) {
  const m = (msg || "").toLowerCase();
  if (m.includes("quota")) return msg || "Quota atteint.";
  if (m.includes("email") && m.includes("invalid")) return "Adresse email invalide.";
  if (m.includes("already") || m.includes("duplicate") || m.includes("unique")) return "Identifiant ou donnée déjà utilisée.";
  return msg || "Erreur inattendue.";
}
type ModalMode = "create" | "edit" | null;

export default function ComptesPage() {
  const { role: profilRole } = useProfil();
  const [myUserId, setMyUserId] = useState<string | null>(null);
  const { success: notifySuccess, error: notifyError } = useNotification();
  const [loading, setLoading] = useState(true);
  const [erreur, setErreur] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [quota, setQuota] = useState<QuotaState | null>(null);
  const [rolesAutorises, setRolesAutorises] = useState<RoleOption[]>([]);
  const [users, setUsers] = useState<UserRow[]>([]);
  const [establishmentId, setEstablishmentId] = useState<string | null>(null);
  const [modal, setModal] = useState<ModalMode>(null);
  const [editing, setEditing] = useState<UserRow | null>(null);
  const [saving, setSaving] = useState(false);
  const [menuOpenId, setMenuOpenId] = useState<string | null>(null);
  const [menuPos, setMenuPos] = useState<{top:number; left:number} | null>(null);

  useEffect(() => {
    if (!menuOpenId) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { setMenuOpenId(null); setMenuPos(null); } };
    const onClose = () => { setMenuOpenId(null); setMenuPos(null); };
    const onDown = (e: MouseEvent | PointerEvent) => {
      const t = e.target as HTMLElement | null;
      if (t?.closest?.('[data-user-menu="true"]')) return;
      if (t?.closest?.('[aria-haspopup="menu"]')) return;
      setMenuOpenId(null); setMenuPos(null);
    };
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('resize', onClose);
    window.addEventListener('scroll', onClose, true);
    document.addEventListener('pointerdown', onDown, true);
    return () => { window.removeEventListener('keydown', onKey, true); window.removeEventListener('resize', onClose); window.removeEventListener('scroll', onClose, true); document.removeEventListener('pointerdown', onDown, true); };
  }, [menuOpenId]);
  const [confirmDelete, setConfirmDelete] = useState<UserRow | null>(null);
  const [formState, setFormState] = useState({ fullName: "", loginId: "", password: "", confirmPassword: "", phone: "", fonction: "" });
  const [editState, setEditState] = useState({ fullName: "", phone: "", fonction: "", code: "" });

  const load = async () => {
    if (!supabase) { setErreur("Supabase non configuré."); setLoading(false); return; }
    try {
      setLoading(true); setErreur(null);
      const { data: features } = await supabase.rpc("my_features");
      const actives = new Set<string>();
      for (const ligne of ((features as { feature_key: string; enabled: boolean }[] | null) ?? [])) { if (ligne.enabled) actives.add(ligne.feature_key); }
      const plan = actives.has("ai") || actives.has("multisite") ? "gold" : actives.has("workshop") ? "silver" : "standard";
      let quotaManager = plan === "gold" ? 5 : plan === "silver" ? 3 : 1;
      let quotaEmployee = plan === "gold" ? 25 : plan === "silver" ? 4 : 2;
      const { data: sessionData } = await supabase.auth.getSession();
      setMyUserId(sessionData.session?.user?.id ?? null);
      const { data: profileRows } = await supabase.rpc("get_my_profile");
      const etabId = (profileRows as { establishment_id?: string | null }[] | null)?.[0]?.establishment_id ?? null;
      setEstablishmentId(etabId);
      if (etabId) {
        const { data: qcfg } = await supabase.rpc("get_quota_config", { p_establishment_id: etabId });
        if (qcfg && typeof qcfg === "object") { const q = qcfg as { quota_manager?: number; quota_employee?: number }; if (typeof q.quota_manager === "number") quotaManager = q.quota_manager; if (typeof q.quota_employee === "number") quotaEmployee = q.quota_employee; }
      }
      let qProfiles = supabase.from("profiles").select("id, full_name, phone, role, fonction, is_active, login_id, establishment_id, created_at").order("created_at", { ascending: false });
      if (etabId) qProfiles = qProfiles.eq("establishment_id", etabId);
      const { data: profilesData, error: profilesError } = await qProfiles;
      if (profilesError) throw profilesError;
      const list = (profilesData ?? []) as Array<{ id: string; full_name: string | null; phone: string | null; role: string; fonction: string | null; is_active: boolean | null; login_id: string | null }>;
      const ids = list.map((p) => p.id);
      const employeesByProfile = new Map<string, { id: string; code: string | null }>();
      if (ids.length > 0) {
        const { data: emps } = await supabase.from("employees").select("id, profile_id, code").in("profile_id", ids);
        for (const e of (emps ?? []) as Array<{ id: string; profile_id: string | null; code: string | null }>) { if (e.profile_id) employeesByProfile.set(e.profile_id, { id: e.id, code: e.code }); }
      }
      const rows: UserRow[] = list.map((p) => { const emp = employeesByProfile.get(p.id); return { id: p.id, full_name: p.full_name || "—", phone: p.phone, role: p.role, fonction: p.fonction, is_active: p.is_active !== false, login_id: p.login_id, employee_code: emp?.code ?? null }; });
      setUsers(rows);
      setQuota({ planCode: plan, quotaManager, quotaEmployee, usedManager: rows.filter((p) => p.role === "manager" && p.is_active).length, usedEmployee: rows.filter((p) => p.role === "employee" && p.is_active).length });
      const roleSet = profilRole === "saas_admin" ? ROLES_PAR_FORFAIT_SA : ROLES_PAR_FORFAIT_MANAGER;
      setRolesAutorises(roleSet[plan] ?? roleSet.standard);
    } catch (err) { setErreur(err instanceof Error ? err.message : "Erreur de chargement."); }
    finally { setLoading(false); }
  };

  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { void load(); }, []);

  const restantesManager = Math.max(0, (quota?.quotaManager ?? 0) - (quota?.usedManager ?? 0));
  const restantesEmployee = Math.max(0, (quota?.quotaEmployee ?? 0) - (quota?.usedEmployee ?? 0));
  const peutCreer = restantesManager > 0 || restantesEmployee > 0;
  const selectedRole = rolesAutorises.find((r) => r.valeur === formState.fonction);
  const restantesSelection = selectedRole ? (selectedRole.roleBase === "manager" ? restantesManager : restantesEmployee) : null;

  const openCreate = () => { setErreur(null); setNotice(null); setFormState({ fullName: "", loginId: "", password: "", confirmPassword: "", phone: "", fonction: "" }); setModal("create"); };
  const closeModal = () => { if (saving) return; setModal(null); setEditing(null); };
  const handleChange = (champ: string, valeur: string) => { setFormState((p) => ({ ...p, [champ]: valeur })); setErreur(null); };

  const validerFormulaire = (): string | null => {
    const { fullName, loginId, password, confirmPassword, fonction } = formState;
    if (!fullName.trim()) return "Le nom complet est obligatoire.";
    if (!loginId.trim()) return "L'identifiant (email) est obligatoire.";
    if (!password) return "Le mot de passe est obligatoire.";
    const pwErr = validatePasswordClient(password);
    if (pwErr) return pwErr;
    if (password !== confirmPassword) return "Les mots de passe ne correspondent pas.";
    if (!fonction) return "Le rôle est obligatoire.";
    return null;
  };

  const creerCompte = async () => {
    const erreurVal = validerFormulaire();
    if (erreurVal) { setErreur(erreurVal); return; }
    if (saving || !quota || !supabase) return;
    const roleOpt = rolesAutorises.find((r) => r.valeur === formState.fonction);
    if (!roleOpt) { setErreur("Rôle invalide."); return; }
    const restantes = roleOpt.roleBase === "manager" ? restantesManager : restantesEmployee;
    if (restantes <= 0) { setErreur(`Aucune place disponible pour le rôle ${roleOpt.roleBase === "manager" ? "Manager" : "Employé"}.`); return; }
    setSaving(true); setErreur(null); setNotice(null);
    try {
      const { data: result, error: efError } = await supabase.functions.invoke("create-member-account", { body: { full_name: formState.fullName.trim(), login_id: formState.loginId.trim(), password: formState.password, role: roleOpt.roleBase, fonction: formState.fonction, phone: formState.phone.trim() || null, establishment_id: null } });
      if (efError) { setErreur(efError.message || "Erreur lors de la création du compte."); return; }
      if (!result || !result.ok) { setErreur(result?.error || "Validation serveur échouée."); return; }
      notifySuccess({ title: "Compte créé", message: `« ${formState.fullName} » (${formState.fonction}) a été créé.` });
      setNotice(`Compte « ${formState.fullName} » créé. Le collaborateur devra changer son mot de passe à la première connexion.`);
      setModal(null); setFormState({ fullName: "", loginId: "", password: "", confirmPassword: "", phone: "", fonction: "" });
      await load();
    } catch (err) { setErreur(err instanceof Error ? err.message : "Erreur inattendue lors de la création."); }
    finally { setSaving(false); }
  };

  const openEdit = (u: UserRow) => { setErreur(null); setNotice(null); setMenuOpenId(null); setEditing(u); setEditState({ fullName: u.full_name === "—" ? "" : u.full_name, phone: u.phone ?? "", fonction: u.fonction ?? (u.role === "manager" ? "manager" : "employe"), code: u.employee_code ?? "" }); setModal("edit"); };
  const saveEdit = async () => {
    if (!supabase || !editing || saving) return;
    const nom = editState.fullName.trim(); if (!nom) { setErreur("Le nom complet est obligatoire."); return; }
    setSaving(true); setErreur(null);
    try {
      const rpc = profilRole === "saas_admin" ? "admin_update_member_account" : "manager_update_member_account";
      const payload = profilRole === "saas_admin"
        ? { p_profile_id: editing.id, p_full_name: nom, p_phone: editState.phone.trim() || null, p_establishment_id: establishmentId, p_is_active: editing.is_active, p_code: editState.code.trim() || null, p_job_title: (editState.fonction || editing.fonction || (editing.role === "manager" ? "Manager" : "Employé")).trim() }
        : { p_profile_id: editing.id, p_full_name: nom, p_phone: editState.phone.trim() || null, p_code: editState.code.trim() || null, p_job_title: (editState.fonction || editing.fonction || "Employé").trim(), p_is_active: editing.is_active };
      const { error } = await supabase.rpc(rpc, payload);
      if (error) { setErreur(traduireErreur(error.message)); return; }
      notifySuccess({ title: "Utilisateur modifié", message: `« ${nom} » a été mis à jour.` });
      setModal(null); setEditing(null); await load();
    } catch (err) { setErreur(err instanceof Error ? err.message : "Modification impossible."); }
    finally { setSaving(false); }
  };

  const toggleActif = async (u: UserRow) => {
    if (!supabase || saving) return;
    setSaving(true); setErreur(null); setNotice(null); setMenuOpenId(null);
    try {
      if (u.is_active) {
        const rpc = profilRole === "saas_admin" ? "admin_update_member_account" : "manager_update_member_account";
        const payload = profilRole === "saas_admin"
          ? { p_profile_id: u.id, p_full_name: u.full_name, p_phone: u.phone, p_establishment_id: establishmentId, p_is_active: false, p_code: u.employee_code, p_job_title: u.fonction || (u.role === "manager" ? "Manager" : "Employé") }
          : { p_profile_id: u.id, p_full_name: u.full_name, p_phone: u.phone, p_code: u.employee_code, p_job_title: u.fonction || "Employé", p_is_active: false };
        const { error } = await supabase.rpc(rpc, payload);
        if (error) throw new Error(error.message);
        notifySuccess({ title: "Compte suspendu", message: `« ${u.full_name} » a été suspendu.` });
      } else {
        const { data, error } = await supabase.rpc("reactivate_member_account", { p_profile_id: u.id });
        if (error) throw new Error(error.message);
        const res = data as { ok?: boolean; error?: string } | null;
        if (res && res.ok === false) throw new Error(res.error || "Réactivation refusée.");
        notifySuccess({ title: "Compte réactivé", message: `« ${u.full_name} » a été réactivé.` });
      }
      await load();
    } catch (err) { const msg = traduireErreur(err instanceof Error ? err.message : String(err)); setErreur(msg); notifyError({ title: "Action impossible", message: msg }); }
    finally { setSaving(false); }
  };

  const supprimer = async () => {
    if (!supabase || !confirmDelete || saving) return;
    setSaving(true); setErreur(null); setNotice(null);
    try {
      const rpc = profilRole === "saas_admin" ? "admin_delete_member_account" : "manager_delete_member_account";
      const { data, error } = await supabase.rpc(rpc, { p_profile_id: confirmDelete.id });
      if (error) throw new Error(error.message);
      const res = data as { ok?: boolean; error?: string } | null;
      if (res && res.ok === false) throw new Error(res.error || "Suppression refusée.");
      notifySuccess({ title: "Utilisateur supprimé", message: `« ${confirmDelete.full_name} » a été supprimé.` });
      setConfirmDelete(null); await load();
    } catch (err) { const msg = traduireErreur(err instanceof Error ? err.message : String(err)); setErreur(msg); notifyError({ title: "Suppression impossible", message: msg }); }
    finally { setSaving(false); }
  };

  if (profilRole !== "manager" && profilRole !== "saas_admin") {
    return (<ShellApp actif="Paramètres du compte" feature="dashboard" salutation="Comptes et utilisateurs" sousTitre="Gestion des comptes collaborateurs"><div className="apparaitre"><ModuleHeader surtitre="AUTO DYALI · Comptes" titre="Accès refusé" description="Cette section est réservée aux Managers et Super Admin." /></div></ShellApp>);
  }

  return (
    <ShellApp actif="Paramètres du compte" feature="dashboard" salutation="Comptes et utilisateurs" sousTitre="Gestion des comptes collaborateurs">
      <div className="apparaitre" onClick={() => { if (menuOpenId) { setMenuOpenId(null); setMenuPos(null); } }}>
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <ModuleHeader surtitre="AUTO DYALI · Comptes professionnels" titre="Comptes & utilisateurs" description={`Forfait ${planLabel(quota?.planCode ?? "standard")} — gérez les comptes de votre établissement.`} />
          <div className="flex items-center gap-2 sm:pt-2">
            <button type="button" onClick={() => void load()} className="rounded-lg border border-[#8FB59B]/40 px-4 py-2 text-sm text-[#DFE7E2] hover:bg-[#344440]">Actualiser</button>
            <button type="button" onClick={openCreate} className="rounded-lg bg-[#5d9e7f] px-4 py-2 text-sm font-bold text-[#04120c] hover:bg-[#7fbf9e]">+ Créer un utilisateur</button>
          </div>
        </div>

        {notice && <p role="status" className="mt-4 rounded-lg bg-[#5D9E7F]/10 px-4 py-3 text-sm text-[#7FBF9E]">{notice}</p>}
        {erreur && <div className="mt-4"><Erreur message={erreur} /></div>}

        <div className="mt-6 grid gap-4 sm:grid-cols-2">
          <div className="carte-premium p-4 rounded-xl border border-[#8FB59B]/20"><p className="text-xs text-[#A7B7A8] uppercase tracking-wider">Quota Managers</p><p className="text-lg font-extrabold text-[#E8ECE8]">{quota?.usedManager ?? "—"} / {quota?.quotaManager ?? "—"} utilisé(s)</p><p className={`text-sm font-semibold ${restantesManager <= 0 ? "text-[#C5716B]" : "text-[#5D9E7F]"}`}>{restantesManager} place(s) restante(s)</p></div>
          <div className="carte-premium p-4 rounded-xl border border-[#8FB59B]/20"><p className="text-xs text-[#A7B7A8] uppercase tracking-wider">Quota Employés</p><p className="text-lg font-extrabold text-[#E8ECE8]">{quota?.usedEmployee ?? "—"} / {quota?.quotaEmployee ?? "—"} utilisé(s)</p><p className={`text-sm font-semibold ${restantesEmployee <= 0 ? "text-[#C5716B]" : "text-[#5D9E7F]"}`}>{restantesEmployee} place(s) restante(s)</p></div>
        </div>

        <div className="mt-6 carte-premium rounded-xl border border-[#8FB59B]/20 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="min-w-full text-sm">
              <thead className="bg-[#22302D] text-[#A7B7A8]"><tr><th className="px-4 py-3 text-left font-semibold">Nom</th><th className="px-4 py-3 text-left font-semibold">Prénom</th><th className="px-4 py-3 text-left font-semibold">Téléphone</th><th className="px-4 py-3 text-left font-semibold">Matricule</th><th className="px-4 py-3 text-left font-semibold">Rôle</th><th className="px-4 py-3 text-left font-semibold">Statut</th><th className="px-4 py-3 text-right font-semibold">Actions</th></tr></thead>
              <tbody>
                {loading && <tr><td colSpan={7} className="px-4 py-8"><Chargement label="Chargement des utilisateurs…" /></td></tr>}
                {!loading && users.length === 0 && <tr><td colSpan={7} className="px-4 py-8"><Vide titre="Aucun utilisateur" detail="Créez le premier compte collaborateur." /></td></tr>}
                {!loading && users.map((u) => { const n = splitName(u.full_name); return (
                  <tr key={u.id} className="border-t border-[#8FB59B]/10 text-[#E8ECE8]">
                    <td className="px-4 py-3 font-medium">{n.nom}</td><td className="px-4 py-3">{n.prenom}</td><td className="px-4 py-3 text-[#A7B7A8]">{u.phone || "—"}</td><td className="px-4 py-3 text-[#A7B7A8]">{u.employee_code || "Non attribué"}</td><td className="px-4 py-3">{roleLabel(u.role, u.fonction)}</td>
                    <td className="px-4 py-3"><span className={`inline-flex rounded-full px-2.5 py-1 text-[11px] font-bold ${u.is_active ? "bg-[#5D9E7F]/15 text-[#7FBF9E]" : "bg-[#C5716B]/15 text-[#C5716B]"}`}>{u.is_active ? "Actif" : "Suspendu"}</span></td>
                    <td className="px-4 py-3 text-right relative">
                      {u.id === myUserId ? (
                        <a href="/changer-mot-de-passe/" className="text-xs text-[#8FB59B] hover:underline">Changer mon mot de passe</a>
                      ) : (profilRole === "manager" && (u.role === "manager" || u.role === "saas_admin")) ? (
                        <span className="text-[11px] text-[#A7B7A8]">Réservé Super Admin</span>
                      ) : (
                        <>
                          <button type="button" aria-haspopup="menu" aria-expanded={menuOpenId === u.id} aria-label={`Actions pour ${u.full_name}`} onClick={(e) => { e.stopPropagation(); const r = (e.currentTarget as HTMLButtonElement).getBoundingClientRect(); const menuW = 176; const vw = window.visualViewport?.width ?? document.documentElement.clientWidth ?? window.innerWidth; const vh = window.visualViewport?.height ?? document.documentElement.clientHeight ?? window.innerHeight; const left = Math.max(8, Math.min(vw - menuW - 8, r.right - menuW)); const top = Math.max(8, Math.min(vh - 150, r.bottom + 6)); if (menuOpenId === u.id) { setMenuOpenId(null); setMenuPos(null); } else { setMenuOpenId(u.id); setMenuPos({ top, left }); } }} className="rounded-lg border border-[#8FB59B]/30 px-3 py-1.5 text-[#DFE7E2] hover:bg-[#344440]">⋮</button>
                          {menuOpenId === u.id && menuPos && typeof document !== "undefined" && createPortal(
                            <div data-user-menu="true" role="menu" className="fixed z-[70] w-44 rounded-xl border border-[#8FB59B]/20 bg-[#243230] shadow-xl text-left overflow-hidden" style={{ top: menuPos.top, left: menuPos.left }} onClick={(e) => e.stopPropagation()}>
                              <button type="button" role="menuitem" onClick={() => { setMenuOpenId(null); setMenuPos(null); openEdit(u); }} className="block w-full px-4 py-2.5 text-sm text-[#E8ECE8] hover:bg-[#344440]">Modifier</button>
                              <button type="button" role="menuitem" onClick={() => { setMenuOpenId(null); setMenuPos(null); void toggleActif(u); }} className="block w-full px-4 py-2.5 text-sm text-[#E8ECE8] hover:bg-[#344440]">{u.is_active ? "Suspendre" : "Réactiver"}</button>
                              <button type="button" role="menuitem" onClick={() => { setMenuOpenId(null); setMenuPos(null); setConfirmDelete(u); }} className="block w-full px-4 py-2.5 text-sm text-[#C5716B] hover:bg-[#3A2A2A]">Supprimer</button>
                            </div>,
                            document.body
                          )}
                        </>
                      )}
                    </td>
                  </tr>); })}
              </tbody>
            </table>
          </div>
        </div>

        {modal === "create" && (<div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4" role="dialog" aria-modal="true"><div className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-2xl border border-[#8FB59B]/20 bg-[#1E2A29] p-6">
          <div className="flex items-start justify-between gap-4 mb-5"><div><h2 className="text-lg font-bold text-[#E8ECE8]">Créer un utilisateur</h2><p className="text-xs text-[#A7B7A8] mt-1">Le compte sera créé avec un mot de passe temporaire.</p></div><button type="button" onClick={closeModal} className="text-[#A7B7A8] hover:text-[#E8ECE8] text-xl leading-none">×</button></div>
          {erreur && <div className="mb-4"><Erreur message={erreur} /></div>}
          <form onSubmit={(e) => { e.preventDefault(); void creerCompte(); }} className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2"><div className="space-y-2"><label className="text-xs text-[#A7B7A8] font-semibold">Nom complet <span className="text-[#C5716B]">*</span></label><input type="text" value={formState.fullName} onChange={(e) => handleChange("fullName", e.target.value)} className="champ w-full min-h-11" required /></div><div className="space-y-2"><label className="text-xs text-[#A7B7A8] font-semibold">Email de connexion <span className="text-[#C5716B]">*</span></label><input type="email" value={formState.loginId} onChange={(e) => handleChange("loginId", e.target.value)} placeholder="nom@entreprise.com" className="champ w-full min-h-11" required /></div></div>
            <div className="grid gap-4 sm:grid-cols-2"><div className="space-y-2"><label className="text-xs text-[#A7B7A8] font-semibold">Mot de passe temporaire <span className="text-[#C5716B]">*</span></label><input type="password" value={formState.password} onChange={(e) => handleChange("password", e.target.value)} placeholder="Min. 8 car. : majuscule, chiffre, symbole" className="champ w-full min-h-11" required minLength={8} /></div><div className="space-y-2"><label className="text-xs text-[#A7B7A8] font-semibold">Confirmer le mot de passe <span className="text-[#C5716B]">*</span></label><input type="password" value={formState.confirmPassword} onChange={(e) => handleChange("confirmPassword", e.target.value)} className="champ w-full min-h-11" required minLength={8} /></div></div>
            <p className="text-[10px] text-[#A7B7A8]">Minimum 8 caractères : 1 majuscule, 1 chiffre, 1 symbole (ex: @ # !).</p>
            <div className="grid gap-4 sm:grid-cols-2"><div className="space-y-2"><label className="text-xs text-[#A7B7A8] font-semibold">Téléphone</label><input type="tel" value={formState.phone} onChange={(e) => handleChange("phone", e.target.value)} placeholder="+212 6 00 00 00 00" className="champ w-full min-h-11" /></div><div className="space-y-2"><label className="text-xs text-[#A7B7A8] font-semibold">Rôle / fonction <span className="text-[#C5716B]">*</span></label><select value={formState.fonction} onChange={(e) => handleChange("fonction", e.target.value)} className="champ w-full min-h-11" required><option value="">Sélectionner…</option>{rolesAutorises.map((r) => (<option key={r.valeur} value={r.valeur} disabled={(r.roleBase === "manager" ? restantesManager : restantesEmployee) <= 0}>{r.label} ({r.roleBase === "manager" ? "Manager" : "Employé"}){(r.roleBase === "manager" ? restantesManager : restantesEmployee) <= 0 ? " — quota atteint" : ""}</option>))}</select>{selectedRole && <p className="text-[10px] text-[#A7B7A8]">{selectedRole.description} — quota restant : {restantesSelection}.</p>}</div></div>
            <div className="flex justify-end gap-3 pt-2"><button type="button" onClick={closeModal} className="rounded-lg border border-[#8FB59B]/40 px-4 py-2 text-sm text-[#A7B7A8] hover:bg-[#344440]">Annuler</button><button type="submit" disabled={saving || !peutCreer} className="rounded-lg bg-[#5d9e7f] px-4 py-2 text-sm font-bold text-[#04120c] hover:bg-[#7fbf9e] disabled:opacity-60">{saving ? "Création…" : "Créer le compte"}</button></div>
          </form>
        </div></div>)}

        {modal === "edit" && editing && (<div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4" role="dialog" aria-modal="true"><div className="w-full max-w-lg rounded-2xl border border-[#8FB59B]/20 bg-[#1E2A29] p-6">
          <div className="flex items-start justify-between gap-4 mb-5"><div><h2 className="text-lg font-bold text-[#E8ECE8]">Modifier l’utilisateur</h2><p className="text-xs text-[#A7B7A8] mt-1">{editing.login_id || editing.full_name}</p></div><button type="button" onClick={closeModal} className="text-[#A7B7A8] hover:text-[#E8ECE8] text-xl leading-none">×</button></div>
          {erreur && <div className="mb-4"><Erreur message={erreur} /></div>}
          <div className="space-y-4">
            <div className="space-y-2"><label className="text-xs text-[#A7B7A8] font-semibold">Nom complet</label><input type="text" value={editState.fullName} onChange={(e) => setEditState((p) => ({ ...p, fullName: e.target.value }))} className="champ w-full min-h-11" /></div>
            <div className="grid gap-4 sm:grid-cols-2"><div className="space-y-2"><label className="text-xs text-[#A7B7A8] font-semibold">Téléphone</label><input type="tel" value={editState.phone} onChange={(e) => setEditState((p) => ({ ...p, phone: e.target.value }))} className="champ w-full min-h-11" /></div><div className="space-y-2"><label className="text-xs text-[#A7B7A8] font-semibold">Matricule</label><input type="text" value={editState.code} onChange={(e) => setEditState((p) => ({ ...p, code: e.target.value }))} className="champ w-full min-h-11" /></div></div>
            <div className="space-y-2"><label className="text-xs text-[#A7B7A8] font-semibold">Fonction / intitulé</label><input type="text" value={editState.fonction} onChange={(e) => setEditState((p) => ({ ...p, fonction: e.target.value }))} className="champ w-full min-h-11" /><p className="text-[10px] text-[#A7B7A8]">Le rôle de sécurité et les quotas ne sont pas modifiés ici.</p></div>
            <div className="flex justify-end gap-3 pt-2"><button type="button" onClick={closeModal} className="rounded-lg border border-[#8FB59B]/40 px-4 py-2 text-sm text-[#A7B7A8] hover:bg-[#344440]">Annuler</button><button type="button" disabled={saving} onClick={() => void saveEdit()} className="rounded-lg bg-[#5d9e7f] px-4 py-2 text-sm font-bold text-[#04120c] hover:bg-[#7fbf9e] disabled:opacity-60">{saving ? "Enregistrement…" : "Enregistrer"}</button></div>
          </div>
        </div></div>)}

        {confirmDelete && (<div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4" role="dialog" aria-modal="true"><div className="w-full max-w-md rounded-2xl border border-[#C5716B]/30 bg-[#1E2A29] p-6">
          <h2 className="text-lg font-bold text-[#E8ECE8]">Confirmer la suppression</h2>
          <p className="mt-2 text-sm text-[#A7B7A8]">Supprimer le compte <span className="font-semibold text-[#E8ECE8]">« {confirmDelete.full_name} »</span> ? Cette action est irréversible.</p>
          {erreur && <div className="mt-3"><Erreur message={erreur} /></div>}
          <div className="mt-5 flex justify-end gap-3"><button type="button" onClick={() => { if (!saving) setConfirmDelete(null); }} className="rounded-lg border border-[#8FB59B]/40 px-4 py-2 text-sm text-[#A7B7A8] hover:bg-[#344440]">Annuler</button><button type="button" disabled={saving} onClick={() => void supprimer()} className="rounded-lg bg-[#C5716B] px-4 py-2 text-sm font-bold text-white hover:bg-[#d07d77] disabled:opacity-60">{saving ? "Suppression…" : "Supprimer"}</button></div>
        </div></div>)}
      </div>
    </ShellApp>
  );
}
