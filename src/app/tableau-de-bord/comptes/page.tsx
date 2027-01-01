/* eslint-disable react-hooks/set-state-in-effect */
 "use client";

/**
 * AUTO DYALI — Manager › Comptes et utilisateurs › Créer un compte
 *
 * Création de comptes collaborateurs (Manager/Employé + fonction métier)
 * dans le respect des quotas par rôle (V2: 0052/0053) et des rôles autorisés
 * par forfait. La source de vérité quota/rôle est côté serveur (RPC/Edge).
 */

import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase-browser";
import { ShellApp } from "@/components/shell-app";
import { ModuleHeader, Chargement, Vide, Erreur } from "@/components/super-admin-page";
import { useNotification } from "@/lib/use-notification";
import { useProfil } from "@/lib/features";
import { ChampMotDePasse } from "@/components/ui/champ-mot-de-passe";
import { validerMotDePasse } from "@/lib/mot-de-passe";

type RoleOption = { valeur: string; label: string; description: string; roleBase: "manager" | "employee" };

const ROLES_PAR_FORFAIT: Record<string, RoleOption[]> = {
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

type QuotaState = {
  planCode: string;
  quotaManager: number;
  quotaEmployee: number;
  usedManager: number;
  usedEmployee: number;
};

function planLabel(plan: string) {
  return (plan || "standard").toUpperCase();
}

/* Règle Phase 4 : minimum 12 caractères (plancher existant, plus strict que
   la référence de 8) + majuscule + minuscule + chiffre + caractère spécial.
   Logique mutualisée, revalidée côté serveur par `create-member-account`. */
const COMPTE_MIN_PASSWORD_LENGTH = 12;
function validatePasswordClient(password: string): string | null {
  return validerMotDePasse(password, COMPTE_MIN_PASSWORD_LENGTH);
}

export default function ComptesPage() {
  const { role: profilRole } = useProfil();
  const [loading, setLoading] = useState(true);
  const [erreur, setErreur] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [quota, setQuota] = useState<QuotaState | null>(null);
  const [rolesAutorises, setRolesAutorises] = useState<RoleOption[]>([]);
  const [formState, setFormState] = useState({ fullName: "", loginId: "", password: "", confirmPassword: "", phone: "", fonction: "" });
  const [saving, setSaving] = useState(false);
  const { success: notifySuccess, error: notifyError } = useNotification();

  const load = async () => {
    if (!supabase) { setErreur("Supabase non configuré."); setLoading(false); return; }
    try {
      setLoading(true);
      setErreur(null);
      // Forfait EFFECTIF — source de vérité serveur (RPC my_plan, 0102/0103).
      // Jamais déduit des fonctionnalités (bug PSR : `workshop` filtré par les
      // permissions granulaires → déduction « standard » alors que le forfait
      // est GOLD). Repli conservateur « standard » si le serveur ne répond pas
      // (n'ouvre JAMAIS les limites GOLD à l'aveugle en cas d'échec).
      const { data: planData } = await supabase.rpc("my_plan");
      const plan = planData === "silver" || planData === "gold" ? planData : "standard";

      // quotas per-role (V2) - source de vérité DB : la table `plans`
      // (max_users = Managers, max_employees = Employés, distinctes par rôle).
      // Valeurs commerciales 0105 : Managers 1 / 3 / 5 ; Employés 2 / 4 / 25 ;
      // Total 3 / 7 / 30.
      // Repli si la table plans n'a pas pu être lue ; get_quota_config
      // surcharge ensuite si une valeur commerciale est paramétrée pour
      // l'établissement.
      let quotaManager: number | null = null;
      let quotaEmployee: number | null = null;
      if (plan) {
        const { data: planRow } = await supabase
          .from("plans")
          .select("max_users, max_employees")
          .eq("code", plan)
          .maybeSingle();
        if (planRow && typeof planRow.max_users === "number") quotaManager = planRow.max_users;
        if (planRow && typeof planRow.max_employees === "number") quotaEmployee = planRow.max_employees;
      }
      // Valeurs de repli (commerciales 0105) si la table plans n'a pas pu être lue.
      if (quotaManager === null) quotaManager = plan === "gold" ? 5 : plan === "silver" ? 3 : 1;
      if (quotaEmployee === null) quotaEmployee = plan === "gold" ? 25 : plan === "silver" ? 4 : 2;
      // try RPC get_quota_config for current establishment
      const { data: profileRows } = await supabase.rpc("get_my_profile");
      const establishmentId = (profileRows as { establishment_id?: string | null }[] | null)?.[0]?.establishment_id ?? null;
      if (establishmentId) {
        const { data: qcfg } = await supabase.rpc("get_quota_config", { p_establishment_id: establishmentId });
        if (qcfg && typeof qcfg === "object") {
          const q = qcfg as { quota_manager?: number; quota_employee?: number; plan_code?: string };
          if (typeof q.quota_manager === "number") quotaManager = q.quota_manager;
          if (typeof q.quota_employee === "number") quotaEmployee = q.quota_employee;
        }
      }

      const { data: profilesData, error: profilesError } = await supabase
        .from("profiles")
        .select("role, is_active")
        .eq("is_active", true);
      if (profilesError) throw profilesError;
      const usedManager = (profilesData ?? []).filter((p: { role: string }) => p.role === "manager").length;
      const usedEmployee = (profilesData ?? []).filter((p: { role: string }) => p.role === "employee").length;

      setQuota({ planCode: plan, quotaManager, quotaEmployee, usedManager, usedEmployee });
      setRolesAutorises(ROLES_PAR_FORFAIT[plan] ?? ROLES_PAR_FORFAIT.standard);
    } catch (err) {
      setErreur(err instanceof Error ? err.message : "Erreur de chargement.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { void load(); }, []);

  const handleChange = (champ: string, valeur: string) => { setFormState((p) => ({ ...p, [champ]: valeur })); setErreur(null); };

  const resetForm = () => { setFormState({ fullName: "", loginId: "", password: "", confirmPassword: "", phone: "", fonction: "" }); setErreur(null); };

  const validerFormulaire = (): string | null => {
    const { fullName, loginId, password, confirmPassword, fonction } = formState;
    if (!fullName.trim()) return "Le nom complet est obligatoire.";
    if (!loginId.trim()) return "L'identifiant de connexion est obligatoire.";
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
    const restantes = roleOpt.roleBase === "manager" ? (quota.quotaManager - quota.usedManager) : (quota.quotaEmployee - quota.usedEmployee);
    if (restantes <= 0) { setErreur(`Aucune place disponible pour le rôle ${roleOpt.roleBase === "manager" ? "Manager" : "Employé"}.`); return; }

    setSaving(true); setErreur(null); setNotice(null);
    try {
      const { data: result, error: efError } = await supabase.functions.invoke("create-member-account", {
        body: {
          full_name: formState.fullName.trim(),
          login_id: formState.loginId.trim(),
          password: formState.password,
          role: roleOpt.roleBase,
          fonction: formState.fonction,
          phone: formState.phone.trim() || null,
          establishment_id: null,
        },
      });
      if (efError) { setErreur(efError.message || "Erreur lors de la création du compte."); return; }
      if (!result || !result.ok) { setErreur(result?.error || "Validation serveur échouée."); return; }

      setNotice(`Compte « ${formState.fullName} » créé avec succès. Le collaborateur devra changer son mot de passe à sa première connexion.`);
      notifySuccess({ title: "Compte créé", message: `« ${formState.fullName} » (${formState.fonction}) a été ajouté.` });
      resetForm();
      await load();
    } catch (err) {
      setErreur(err instanceof Error ? err.message : "Erreur inattendue lors de la création.");
    } finally {
      setSaving(false);
    }
  };

  if (profilRole !== "manager" && profilRole !== "saas_admin") {
    return (
      <ShellApp actif="Comptes & utilisateurs" feature="dashboard" salutation="Comptes et utilisateurs" sousTitre="Création des comptes collaborateurs">
        <ModuleHeader surtitre="AUTO DYALI · Comptes" titre="Accès refusé" description="Cette section est réservée aux Managers et Super Admin." />
      </ShellApp>
    );
  }

  if (loading) {
    return (
      <ShellApp actif="Comptes & utilisateurs" feature="dashboard" salutation="Comptes et utilisateurs" sousTitre="Création des comptes collaborateurs">
        <ModuleHeader surtitre="AUTO DYALI · Comptes" titre="Chargement…" description="Chargement des informations de quota et des rôles." />
        <div className="mt-6"><Chargement label="Chargement…" /></div>
      </ShellApp>
    );
  }

  if (!quota) {
    return (
      <ShellApp actif="Comptes & utilisateurs" feature="dashboard" salutation="Comptes et utilisateurs" sousTitre="Création des comptes collaborateurs">
        <ModuleHeader surtitre="AUTO DYALI · Comptes" titre="Comptes indisponibles" description="Impossible de déterminer le forfait de l'établissement." />
        {erreur ? <Erreur message={erreur} /> : <Vide titre="Forfait non reconnu" detail="Contactez le support." />}
      </ShellApp>
    );
  }

  const restantesManager = Math.max(0, quota.quotaManager - quota.usedManager);
  const restantesEmployee = Math.max(0, quota.quotaEmployee - quota.usedEmployee);
  const selectedRole = rolesAutorises.find((r) => r.valeur === formState.fonction);
  const restantesSelection = selectedRole ? (selectedRole.roleBase === "manager" ? restantesManager : restantesEmployee) : null;
  const peutCreer = restantesManager > 0 || restantesEmployee > 0;

  return (
    <ShellApp actif="Comptes & utilisateurs" feature="dashboard" salutation="Comptes et utilisateurs" sousTitre="Création des comptes collaborateurs">
      <ModuleHeader
        surtitre="AUTO DYALI · Comptes professionnels"
        titre="Créer un compte collaborateur"
        description={`Forfait ${planLabel(quota.planCode)} — quotas par rôle (Manager / Employé). La création est contrôlée côté serveur.`}
        action={<button type="button" onClick={() => void load()} className="rounded-lg border border-[#8FB59B]/40 px-4 py-2 text-sm text-[#DFE7E2] hover:bg-[#344440]">Actualiser</button>}
      />

      {notice && <p role="status" className="mt-4 rounded-lg bg-[#5D9E7F]/10 px-4 py-3 text-sm text-[#7FBF9E]">{notice}</p>}
      {erreur && <div className="mt-4"><Erreur message={erreur} /></div>}

      <div className="mt-6 grid gap-4 sm:grid-cols-2">
        <div className="carte-premium p-4 rounded-xl border border-[#8FB59B]/20">
          <p className="text-xs text-[#A7B7A8] uppercase tracking-wider">Quota Managers</p>
          <p className="text-lg font-extrabold text-[#E8ECE8]">{quota.usedManager} / {quota.quotaManager} utilisé(s)</p>
          <p className={`text-sm font-semibold ${restantesManager <= 0 ? "text-[#C5716B]" : "text-[#5D9E7F]"}`}>{restantesManager} place(s) restante(s)</p>
        </div>
        <div className="carte-premium p-4 rounded-xl border border-[#8FB59B]/20">
          <p className="text-xs text-[#A7B7A8] uppercase tracking-wider">Quota Employés</p>
          <p className="text-lg font-extrabold text-[#E8ECE8]">{quota.usedEmployee} / {quota.quotaEmployee} utilisé(s)</p>
          <p className={`text-sm font-semibold ${restantesEmployee <= 0 ? "text-[#C5716B]" : "text-[#5D9E7F]"}`}>{restantesEmployee} place(s) restante(s)</p>
        </div>
      </div>
      <p className="mt-2 text-[11px] text-[#A7B7A8]">Le contrôle final (quota, rôle autorisé, identifiant unique) est appliqué côté serveur.</p>

      {peutCreer && (
        <div className="mt-6 carte-premium p-6 rounded-xl border border-[#8FB59B]/20 max-w-2xl">
          <h2 className="text-lg font-bold text-[#E8ECE8] mb-6">Nouveau compte collaborateur</h2>
          <form onSubmit={(e) => { e.preventDefault(); void creerCompte(); }} className="space-y-5">
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <label className="text-xs text-[#A7B7A8] font-semibold">Nom complet <span className="text-[#C5716B]">*</span></label>
                <input type="text" value={formState.fullName} onChange={(e) => handleChange("fullName", e.target.value)} placeholder="Jean Dupont" className="champ w-full min-h-11" required />
              </div>
              <div className="space-y-2">
                <label className="text-xs text-[#A7B7A8] font-semibold">Identifiant de connexion <span className="text-[#C5716B]">*</span></label>
                <input type="text" value={formState.loginId} onChange={(e) => handleChange("loginId", e.target.value)} placeholder="jean.dupont" className="champ w-full min-h-11" required />
                <p className="text-[10px] text-[#A7B7A8]">Identifiant unique (utilisé pour la connexion).</p>
              </div>
            </div>
            <div className="space-y-2">
              <ChampMotDePasse
                obligatoire
                id="mot-de-passe-collaborateur"
                label="Mot de passe temporaire"
                labelConfirmation="Confirmer le mot de passe"
                value={formState.password}
                onChange={(v) => handleChange("password", v)}
                confirmation={formState.confirmPassword}
                onConfirmationChange={(v) => handleChange("confirmPassword", v)}
                minLongueur={COMPTE_MIN_PASSWORD_LENGTH}
                inputClassName="champ w-full min-h-11"
              />
              <p className="text-[10px] text-[#A7B7A8]">Minimum 12 caractères, avec majuscule, minuscule, chiffre et caractère spécial. Le collaborateur devra le changer à sa première connexion.</p>
            </div>
            <div className="space-y-2">
              <label className="text-xs text-[#A7B7A8] font-semibold">Téléphone</label>
              <input type="tel" value={formState.phone} onChange={(e) => handleChange("phone", e.target.value)} placeholder="+212 6 00 00 00 00" className="champ w-full min-h-11" />
            </div>
            <div className="space-y-2">
              <label className="text-xs text-[#A7B7A8] font-semibold">Rôle / fonction <span className="text-[#C5716B]">*</span></label>
              <select value={formState.fonction} onChange={(e) => handleChange("fonction", e.target.value)} className="champ w-full min-h-11" required>
                <option value="">Sélectionner un rôle…</option>
                {rolesAutorises.map((role) => (
                  <option key={role.valeur} value={role.valeur} disabled={(role.roleBase === "manager" ? restantesManager : restantesEmployee) <= 0}>
                    {role.label} ({role.roleBase === "manager" ? "Manager" : "Employé"}){(role.roleBase === "manager" ? restantesManager : restantesEmployee) <= 0 ? " — quota atteint" : ""}
                  </option>
                ))}
              </select>
              {selectedRole && (
                <p className="text-[10px] text-[#A7B7A8]">
                  {selectedRole.description} — quota {selectedRole.roleBase === "manager" ? "Manager" : "Employé"} restant : {restantesSelection}.
                </p>
              )}
            </div>
            <div className="flex justify-end gap-3 pt-3">
              <button type="button" onClick={resetForm} className="btn-sec min-h-11 rounded-lg px-4 text-sm">Annuler</button>
              <button type="submit" disabled={saving || !peutCreer} className="btn-or min-h-11 px-5 text-sm">{saving ? "Création…" : "Créer le compte"}</button>
            </div>
          </form>
        </div>
      )}

      {!peutCreer && (
        <div className="mt-6">
          <Vide titre="Aucun compte ne peut être créé" detail="Les quotas Manager et Employé sont atteints pour cet établissement." />
        </div>
      )}
    </ShellApp>
  );
}
