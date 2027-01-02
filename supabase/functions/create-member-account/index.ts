/**
 * AUTO DYALI — Edge Function `create-member-account`
 *
 * Création atomique d'un compte membre (Manager ou collaborateur) avec
 * contrôle transactionnel de quota, de rôle et d'unicité de l'identifiant.
 *
 * Architecture (trois phases dans un seul appel Edge Function) :
 *   Phase 1 — Réservation (UNE transaction PostgreSQL via RPC) :
 *     1. Vérification du JWT de l'appelant ;
 *     2. Vérification des droits de l'acteur (saas_admin ou manager) ;
 *     3. Détermination de l'établissement cible ;
 *     4. Appel à reserve_member_quota qui :
 *        a. Acquiert pg_advisory_xact_lock (transaction unique) ;
 *        b. Vérifie le forfait et les rôles disponibles ;
 *        c. Compte les profils actifs + réservations pending ;
 *        d. Contrôle le quota global ;
 *        e. Contrôle l'unicité de l'identifiant (profils + réservations) ;
 *        f. Insère une réservation de quota (status='pending') ;
 *        g. Retourne reservation_id ;
 *     5. Le verrou est libéré à la fin de la transaction de la RPC.
 *
 *   Phase 2 — Création du compte Auth (service_role, hors verrou) :
 *     6. Création du compte Supabase Auth via auth.admin.createUser ;
 *
 *   Phase 3 — Finalisation du profil (UNE transaction PostgreSQL via RPC) :
 *     7. Appel à finalize_member_account qui :
 *        a. Vérifie la réservation (existence, statut pending, expiration) ;
 *        b. Acquiert le verrou de l'établissement ;
 *        c. Recalcule le quota sous verrou ;
 *        d. Insère le profil associé à l'identifiant Auth ;
 *        e. Confirme la réservation (status='confirmed') ;
 *     8. Libération du verrou (fin de transaction).
 *
 *   En cas d'échec à l'étape 6 ou 7 : la réservation est libérée
 *   (release_member_quota) et le compte Auth créé le cas échéant est supprimé.
 *   Une réservation non confirmée expire automatiquement après 10 minutes.
 *
 *   NOTE SUR LA TRANSACTIONNALITÉ :
 *     Le verrou pg_advisory_xact_lock ET l'insertion de la réservation
 *     s'exécutent dans UNE SEULE transaction PostgreSQL via la RPC
 *     reserve_member_quota. Le verrou est conservé jusqu'à la fin de
 *     cette fonction SQL.
 *
 *     La création du profil ET la confirmation de la réservation
 *     s'exécutent dans UNE SEULE transaction PostgreSQL via la RPC
 *     finalize_member_account.
 *
 *     La création Auth (étape 6) est hors verrou, mais la réservation est
 *     déjà consommée et comptabilisée, ce qui empêche toute création
 *     concurrente de dépasser le quota.
 */

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function fail(status: number, code: string, error: string): Response {
  return json(status, { ok: false, code, error });
}

function env(name: string): string | null {
  const value = Deno.env.get(name);
  return value && value.trim() ? value.trim() : null;
}

// Note: la source de vérité pour les rôles autorisés et quotas est la DB
// (reserve_member_quota_v2 / get_quota_config, migrations 0052/0053).
// Aucune règle de quota/rôle ne doit être hardcodée ici.

function validatePassword(password: unknown): string | null {
  if (typeof password !== "string" || password.length < 8) {
    return "Le mot de passe doit contenir au moins 8 caractères.";
  }
  if (!/[A-Z]/.test(password)) {
    return "Le mot de passe doit contenir au moins une majuscule.";
  }
  if (!/[a-z]/.test(password)) {
    return "Le mot de passe doit contenir au moins une minuscule.";
  }
  if (!/\d/.test(password)) {
    return "Le mot de passe doit contenir au moins un chiffre.";
  }
  if (!/[^A-Za-z0-9]/.test(password)) {
    return "Le mot de passe doit contenir au moins un caractère spécial.";
  }
  return null;
}

function normalizeLoginId(loginId: string): string {
  return loginId.trim().toLowerCase();
}

Deno.serve(async (req: Request): Promise<Response> => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return fail(405, "method", "Méthode POST requise.");

  try {
    const SUPABASE_URL = env("SUPABASE_URL");
    const SUPABASE_ANON_KEY = env("SUPABASE_ANON_KEY");
    const SUPABASE_SERVICE_ROLE_KEY = env("SUPABASE_SERVICE_ROLE_KEY");
    if (!SUPABASE_URL || !SUPABASE_ANON_KEY || !SUPABASE_SERVICE_ROLE_KEY) {
      return fail(500, "server", "Environnement serveur incomplet.");
    }

    const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
    if (!body) return fail(400, "payload", "Corps JSON invalide.");

    // ---------- PHASE 0 : Récupération de l'appelant via le JWT ----------
    const authHeader = req.headers.get("authorization");
    if (!authHeader || !authHeader.startsWith("Bearer ")) {
      return fail(401, "unauthorized", "Jeton d'authentification requis.");
    }
    const jwt = authHeader.slice(7).trim();

    // Client avec le JWT de l'appelant (pour les RPC qui utilisent auth.uid())
    const userClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      global: { headers: { Authorization: `Bearer ${jwt}` } },
      auth: { persistSession: false, autoRefreshToken: false },
    });
    // Client avec service_role (pour la création du compte Auth)
    const admin = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    // Vérifier l'appelant via le JWT (passé explicitement + header global pour RPC)
    const { data: userData, error: userError } = await userClient.auth.getUser(jwt);
    if (userError || !userData?.user) {
      return fail(401, "unauthorized", "Jeton d'authentification invalide ou expiré.");
    }
    const callerId = userData.user.id;

    const { data: actorProfile, error: actorError } = await userClient
      .from("profiles")
      .select("id, role, establishment_id, is_active")
      .eq("id", callerId)
      .maybeSingle();
    if (actorError) {
      return fail(500, "error", `Lecture du profil acteur impossible : ${actorError.message}`);
    }
    if (!actorProfile) {
      return fail(403, "forbidden", "Profil introuvable pour l'utilisateur connecté.");
    }
    if (actorProfile.is_active !== true) {
      return fail(403, "forbidden", "Votre compte est inactif.");
    }

    const actorRole = actorProfile.role as string;
    if (actorRole !== "saas_admin" && actorRole !== "manager") {
      return fail(403, "forbidden", "Seuls un Super Admin ou un Manager peuvent créer un compte.");
    }

    // ---------- PHASE 1 : Paramètres de création ----------
    const fullName = typeof body.full_name === "string" ? body.full_name.trim() : "";
    const loginIdRaw = typeof body.login_id === "string" ? body.login_id.trim() : "";
    const password = typeof body.password === "string" ? body.password : "";
    const role = typeof body.role === "string" ? body.role : "";
    const fonction = typeof body.fonction === "string" ? body.fonction.trim() : null;
    const phone = typeof body.phone === "string" ? body.phone.trim() || null : null;
    const establishmentId =
      typeof body.establishment_id === "string" ? body.establishment_id.trim() || null : null;

    if (!fullName) return fail(400, "missing", "Le nom complet est obligatoire.");
    if (!loginIdRaw) return fail(400, "missing", "L'identifiant de connexion est obligatoire.");
    const passwordError = validatePassword(password);
    if (passwordError) return fail(400, "weak_password", passwordError);
    if (!role) return fail(400, "missing", "Le rôle est obligatoire.");
    // Option A: seuls les Super Admin peuvent créer des comptes manager.
    if (actorRole === "manager" && role === "manager") {
      return fail(403, "forbidden", "Un Manager ne peut pas créer de compte Manager. Réservé au Super Admin.");
    }

    const loginId = normalizeLoginId(loginIdRaw);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(loginId)) {
      return fail(400, "invalid_login", "L'identifiant doit être une adresse email valide (ex: nom@domaine.com).");
    }

    // ---------- PHASE 2 : Déterminer l'établissement cible ----------
    let targetEstablishmentId: string;
    if (actorRole === "saas_admin") {
      if (!establishmentId) {
        return fail(400, "missing", "L'établissement cible est obligatoire pour un Super Admin.");
      }
      targetEstablishmentId = establishmentId;
      const { data: etab, error: etabError } = await userClient
        .from("establishments")
        .select("id, plan, is_active")
        .eq("id", targetEstablishmentId)
        .maybeSingle();
      if (etabError) {
        return fail(500, "error", `Lecture de l'établissement impossible : ${etabError.message}`);
      }
      if (!etab) {
        return fail(400, "invalid", "Établissement cible introuvable.");
      }
      if (etab.is_active !== true) {
        return fail(400, "invalid", "Établissement cible inactif.");
      }
    } else {
      if (!actorProfile.establishment_id) {
        return fail(403, "forbidden", "Votre compte n'est rattaché à aucun établissement.");
      }
      targetEstablishmentId = actorProfile.establishment_id;
    }

    // ---------- PHASE 3 : Réservation de quota (UNE transaction PostgreSQL) ----------
    // reserve_member_quota_v2 (modèle V2 per-rôle, 0052/0053) exécute dans une
    // seule transaction : verrou établissement, contrôle rôle/forfait,
    // contrôle quota par rôle (manager/employé), unicité login, insertion
    // réservation pending. Le verrou est conservé jusqu'à fin de la RPC.
    const { data: reservationResult, error: reservationError } = await userClient.rpc(
      "reserve_member_quota_v2",
      {
        p_full_name: fullName,
        p_login_id: loginId,
        p_role: role,
        p_fonction: fonction,
        p_phone: phone,
        p_establishment_id: targetEstablishmentId,
      }
    );

    if (reservationError) {
      return fail(500, "error", `Réservation de quota impossible : ${reservationError.message}`);
    }

    if (!reservationResult || !reservationResult.ok) {
      const code = typeof reservationResult?.error === "string" && reservationResult.error.toLowerCase().includes("quota") ? "quota" : "error";
      return fail(409, code, reservationResult?.error || "Réservation de quota échouée.");
    }

    const reservationId = reservationResult.reservation_id as string;
    const roleBase = reservationResult.role_base as string;
    const fonctionEffective = reservationResult.fonction as string;
    const quotaManager = reservationResult.quota_manager as number;
    const quotaEmployee = reservationResult.quota_employee as number;
    const placesRestantesManager = reservationResult.places_restantes_manager as number;
    const placesRestantesEmployee = reservationResult.places_restantes_employee as number;
    const placesUtiliseesManager = reservationResult.places_utilisees_manager as number;
    const placesUtiliseesEmploye = reservationResult.places_utilisees_employe as number;

    // ---------- PHASE 4 : Création du compte Auth (service_role, hors verrou) ----------
    // La réservation de quota est déjà consommée et comptabilisée. Un autre
    // appel concurrent verra la réservation et ne pourra pas dépasser le quota.
    const { data: authData, error: authError } = await admin.auth.admin.createUser({
      email: loginId,
      password,
      email_confirm: true,
      user_metadata: {
        full_name: fullName,
        fonction: fonction ?? (role === "manager" ? "manager" : "employe"),
      },
    });
    if (authError || !authData.user) {
      // Nettoyage : libérer la réservation
      await userClient.rpc("release_member_quota", { p_reservation_id: reservationId });
      return fail(400, "auth_error", `Création du compte d'authentification impossible : ${authError?.message ?? "erreur inconnue"}`);
    }
    const newUserId = authData.user.id;

    // ---------- PHASE 5 : Finalisation du profil (UNE transaction PostgreSQL) ----------
    // finalize_member_account exécute dans une seule transaction :
    //   • vérification de la réservation (pending, non expirée) ;
    //   • acquisition du verrou de l'établissement ;
    //   • recalcul du quota sous verrou ;
    //   • insertion du profil ;
    //   • confirmation de la réservation (status='confirmed') ;
    const { data: finalizeResult, error: finalizeError } = await userClient.rpc(
      "finalize_member_account",
      {
        p_reservation_id: reservationId,
        p_user_id: newUserId,
        p_full_name: fullName,
        p_phone: phone,
      }
    );
    if (finalizeError || !finalizeResult?.ok) {
      // Nettoyage : supprimer le compte Auth et libérer la réservation
      await admin.auth.admin.deleteUser(newUserId).catch(() => undefined);
      await userClient.rpc("release_member_quota", { p_reservation_id: reservationId });
      return fail(400, "finalize_error", finalizeError?.message || finalizeResult?.error || "Finalisation du compte impossible.");
    }

    // ---------- PHASE 5b : Fiche employé (Option A, employee uniquement) ----------
    // Le compte (Auth+profil) est déjà finalisé/confirmé. Cette étape ne doit
    // JAMAIS supprimer le compte créé : en cas d'échec, on journalise et on
    // renvoie un avertissement (le manager pourra rattacher/recréer la fiche).
    let employeeId: string | null = null;
    let employeeLinkWarning: string | null = null;
    if (roleBase === "employee") {
      const { data: existingEmp, error: existingEmpError } = await admin
        .from("employees")
        .select("id")
        .eq("profile_id", newUserId)
        .maybeSingle();
      if (existingEmpError) {
        employeeLinkWarning = `Vérification fiche employé impossible : ${existingEmpError.message}`;
      } else if (existingEmp?.id) {
        employeeId = existingEmp.id as string;
      } else {
        const baseCode = `EMP-${newUserId.slice(0, 8).toUpperCase()}`;
        const suffixes = ["", "-2", "-3", "-4", "-5"];
        for (const suffix of suffixes) {
          const code = `${baseCode}${suffix}`;
          const { data: insertedEmp, error: insertEmpError } = await admin
            .from("employees")
            .insert({
              profile_id: newUserId,
              establishment_id: targetEstablishmentId,
              full_name: fullName,
              code,
              job_title: (fonctionEffective || "Employé").trim() || "Employé",
              weekly_hours: 40,
              active_permanent: true,
              hired_at: new Date().toISOString().slice(0, 10),
            })
            .select("id")
            .maybeSingle();
          if (!insertEmpError && insertedEmp?.id) {
            employeeId = insertedEmp.id as string;
            employeeLinkWarning = null;
            break;
          }
          const msg = (insertEmpError?.message || "").toLowerCase();
          if (msg.includes("duplicate") || msg.includes("unique")) {
            employeeLinkWarning = `Collision code employé (${code}), tentative suivante.`;
            continue;
          }
          employeeLinkWarning = insertEmpError?.message || "Création fiche employé impossible.";
          break;
        }
        if (!employeeId && !employeeLinkWarning) {
          employeeLinkWarning = "Création fiche employé impossible (code unique indisponible).";
        }
        if (!employeeId && employeeLinkWarning) {
          await admin.from("audit_log").insert({
            actor_id: callerId,
            action: "employee_link_failed",
            entity: "profile",
            entity_id: newUserId,
            establishment_id: targetEstablishmentId,
            payload_json: {
              full_name: fullName,
              login_id: loginId,
              role: roleBase,
              fonction: fonctionEffective,
              reason: employeeLinkWarning,
            },
          });
        }
      }
    }

    // ---------- PHASE 6 : Journal d'audit ----------
    await admin.from("audit_log").insert({
      actor_id: callerId,
      action: "create_member_account",
      entity: "profile",
      entity_id: newUserId,
      establishment_id: targetEstablishmentId,
      payload_json: {
        full_name: fullName,
        login_id: loginId,
        role: roleBase,
        fonction: fonctionEffective,
        establishment_id: targetEstablishmentId,
        reservation_id: reservationId,
        employee_id: employeeId,
        employee_link_warning: employeeLinkWarning,
      },
    });

    return json(200, {
      ok: true,
      message: employeeLinkWarning
        ? "Compte créé avec succès, mais la fiche employé n'a pas pu être associée automatiquement."
        : "Compte créé avec succès.",
      user_id: newUserId,
      establishment_id: targetEstablishmentId,
      role: roleBase,
      fonction: fonctionEffective,
      login_id: loginId,
      employee_id: employeeId,
      employee_link_warning: employeeLinkWarning,
      quota_manager: quotaManager,
      quota_employee: quotaEmployee,
      places_utilisees_manager: placesUtiliseesManager,
      places_utilisees_employe: placesUtiliseesEmploye,
      places_restantes_manager: placesRestantesManager,
      places_restantes_employee: placesRestantesEmployee,
    });
  } catch (error) {
    return fail(500, "error", `Erreur serveur : ${String((error as Error)?.message ?? error)}`);
  }
});
