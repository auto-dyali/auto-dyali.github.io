"use client";

import { useState, useEffect, type ReactNode, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Icone, type NomIcone } from "@/components/icones";
import { PageNavPremium } from "@/components/page-nav-premium";
import { cn } from "@/lib/utils";
import { supabase } from "@/lib/supabase-browser";
import {
  useFeatures,
  useProfil,
  FEATURE_LABEL,
  PLAN_LABEL,
  PLAN_ORDER,
  type FeatureKey,
  type PlanCode,
} from "@/lib/features";
import { DemandeUpgradeModal } from "@/components/demande-upgrade-modal";

import { applyThemeToDOM, resolveThemeAssets, DEFAULT_THEME, type ThemeValues } from "@/components/theme-customizer";
import {
  EntreeWhatsAppSidebar,
  BoutonWhatsAppIcone,
  useAttentionWhatsApp,
} from "@/components/whatsapp-centre-entry";

/**
 * Shell de l'application connectée — navigation latérale fidèle à la
 * maquette (14 entrées) + en-tête avec salutation et avatar.
 * Responsive : sidebar rétractable en tiroir sur tablette / smartphone.
 *
 * Sécurité : vérifie la session ET le rôle (manager / saas_admin), et
 * filtre la navigation selon le forfait (moteur de droits, migration 0009).
 */

const modules: { label: string; icone: NomIcone; href: string; feature: FeatureKey }[] = [
  { label: "Tableau de bord", icone: "pos", href: "/tableau-de-bord", feature: "dashboard" },
  { label: "Mini-POS", icone: "pos", href: "/tableau-de-bord#mini-pos", feature: "dashboard" },
  { label: "Atelier & Interventions", icone: "cle", href: "/tableau-de-bord/atelier", feature: "workshop" },
  { label: "Clients & Véhicules", icone: "client", href: "/tableau-de-bord/clients", feature: "clients" },
  { label: "Point de vente", icone: "pos", href: "/tableau-de-bord/point-de-vente", feature: "pos" },
  { label: "Véhicules", icone: "voiture", href: "/tableau-de-bord/vehicules", feature: "vehicles" },
  { label: "Historique des ventes", icone: "historique", href: "/tableau-de-bord/historique-ventes", feature: "pos" },
  { label: "Catalogue", icone: "carton", href: "/tableau-de-bord/catalogue", feature: "catalogue" },
  { label: "Stock", icone: "carton", href: "/tableau-de-bord/stock", feature: "stock" },
  { label: "Stockage fichiers", icone: "carton", href: "/tableau-de-bord/stockage", feature: "dashboard" },
  { label: "Pneumatiques", icone: "resistance", href: "/tableau-de-bord/pneumatiques", feature: "tires" },
  { label: "Fournisseurs & Achats", icone: "client", href: "/tableau-de-bord/fournisseurs", feature: "suppliers" },
  { label: "Demandes d’achat", icone: "carton", href: "/tableau-de-bord/demandes-achat", feature: "suppliers" },
  { label: "Caisse & Trésorerie", icone: "ca", href: "/tableau-de-bord/caisse", feature: "dashboard" },
  { label: "Chèques", icone: "ca", href: "/tableau-de-bord/cheques", feature: "cheques" },
  { label: "Créances", icone: "benefice", href: "/tableau-de-bord/creances", feature: "reports_finance" },
  { label: "Devis", icone: "rapport", href: "/tableau-de-bord/devis", feature: "quotes" },
  { label: "Facturation", icone: "rapport", href: "/tableau-de-bord/facturation", feature: "invoices" },
  { label: "Employés & RH", icone: "profil", href: "/tableau-de-bord/employes", feature: "employees" },
  { label: "Planning & Rendez-vous", icone: "planning", href: "/tableau-de-bord/planning", feature: "appointments" },
  { label: "Rapports & Analyses", icone: "rapport", href: "/tableau-de-bord/rapports", feature: "reports_basic" },
  { label: "Communication IA", icone: "plus", href: "/tableau-de-bord/assistant", feature: "ai" },
  { label: "Permissions", icone: "cle", href: "/tableau-de-bord/permissions", feature: "advanced_permissions" },
  { label: "Import / Export", icone: "scanner", href: "/tableau-de-bord/import-export", feature: "excel" },
  { label: "Support", icone: "cloche", href: "/tableau-de-bord/support", feature: "support" },
  { label: "Notifications", icone: "cloche", href: "/tableau-de-bord/notifications", feature: "alerts" },
  { label: "Mon abonnement", icone: "ca", href: "/tableau-de-bord/souscription", feature: "dashboard" },
  { label: "Paramètres", icone: "plus", href: "/tableau-de-bord/parametres", feature: "dashboard" },
  { label: "Comptes & utilisateurs", icone: "users", href: "/tableau-de-bord/comptes", feature: "dashboard" },
];

const modulesMaquetteDashboard: { label: string; icone: NomIcone; href: string; feature: FeatureKey }[] = [
  { label: "Dashboard", icone: "pos", href: "/tableau-de-bord", feature: "dashboard" },
  { label: "Point de Vente", icone: "pos", href: "/tableau-de-bord/point-de-vente", feature: "pos" },
  { label: "Atelier & Interventions", icone: "cle", href: "/tableau-de-bord/atelier", feature: "workshop" },
  { label: "Clients & Véhicules", icone: "client", href: "/tableau-de-bord/clients", feature: "clients" },
  { label: "Catalogue", icone: "carton", href: "/tableau-de-bord/catalogue", feature: "catalogue" },
  { label: "Stock", icone: "carton", href: "/tableau-de-bord/stock", feature: "stock" },
  { label: "Fournisseurs & Achats", icone: "client", href: "/tableau-de-bord/fournisseurs", feature: "suppliers" },
  { label: "Demandes d’achat", icone: "carton", href: "/tableau-de-bord/demandes-achat", feature: "suppliers" },
  { label: "Caisse & Trésorerie", icone: "ca", href: "/tableau-de-bord/caisse", feature: "dashboard" },
  { label: "Comptabilité", icone: "rapport", href: "/tableau-de-bord/facturation", feature: "invoices" },
  { label: "Employés & RH", icone: "profil", href: "/tableau-de-bord/employes", feature: "employees" },
  { label: "Planning & Rendez-vous", icone: "planning", href: "/tableau-de-bord/planning", feature: "appointments" },
  { label: "Rapports & Analyses", icone: "rapport", href: "/tableau-de-bord/rapports", feature: "reports_basic" },
  { label: "Communication IA", icone: "plus", href: "/tableau-de-bord/assistant", feature: "ai" },
  { label: "Mon abonnement", icone: "ca", href: "/tableau-de-bord/souscription", feature: "dashboard" },
  { label: "Paramètres", icone: "plus", href: "/tableau-de-bord/parametres", feature: "dashboard" },
  { label: "Comptes & utilisateurs", icone: "users", href: "/tableau-de-bord/comptes", feature: "dashboard" },
];

/**
 * Écran affiché quand le forfait n'inclut pas la fonctionnalité demandée.
 *
 * Le motif est RÉEL (migration 0102) : on indique le module demandé, le forfait
 * réellement attribué (lu via my_plan, jamais déduit), le forfait requis (d'après
 * la matrice plan_features) et la vraie cause du blocage :
 *   - forfait insuffisant  → « nécessite le forfait X » ;
 *   - module du forfait mais filtré par les permissions granulaires de
 *     l'établissement → message dédié (ce n'est pas une question de forfait) ;
 *   - forfait inconnu (chargement/erreur) → on n'affiche JAMAIS « STANDARD »
 *     comme forfait confirmé.
 */
function ModuleVerrouille({
  feature,
  plan,
  planRequis,
  planLoading,
  peutDemander,
  onUpgrade,
}: {
  feature: FeatureKey;
  plan: PlanCode | null;
  planRequis: PlanCode | null;
  planLoading: boolean;
  peutDemander: boolean;
  onUpgrade: () => void;
}) {
  const nomModule = FEATURE_LABEL[feature] ?? feature;

  let motif: string;
  if (planLoading || !plan) {
    motif =
      "Votre forfait n'a pas pu être vérifié (chargement ou connexion au serveur). " +
      "Réessayez — aucune formule ne vous est attribuée tant que le serveur n'a pas répondu.";
  } else if (planRequis && PLAN_ORDER[plan] < PLAN_ORDER[planRequis]) {
    motif = `Ce module nécessite le forfait ${PLAN_LABEL[planRequis]}. Votre forfait actuel est ${PLAN_LABEL[plan]}.`;
  } else {
    // Depuis 0103, l'ouverture d'un module est pilotée par la matrice
    // `plan_features` du forfait effectif. Atteindre cette branche signifie une
    // incohérence (module listé au forfait mais non renvoyé actif par le
    // serveur) : on affiche un motif honnête, jamais une formule inventée.
    motif = `Ce module est inclus dans votre forfait ${PLAN_LABEL[plan]} mais son activation n'est pas confirmée par le serveur. Rafraîchissez la page ; si le problème persiste, contactez le support.`;
  }

  const offrirUpgrade = peutDemander && plan !== "gold";

  return (
    <div className="mx-auto max-w-xl">
      <section className="carte p-8 text-center">
        <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-[#8FB59B]/15">
          <Icone nom="cle" taille={26} />
        </span>
        <h1 className="titre-or mt-4 text-2xl font-extrabold">Module non inclus</h1>
        <p className="mt-3 text-sm leading-6 text-[#A7B7A8]" data-testid="module-verrouille-motif">
          <strong className="text-[#E8ECE8]">{nomModule}</strong> — {motif}
        </p>
        {!planLoading && plan && (
          <p className="mt-2 text-xs leading-5 text-[#A7B7A8]" data-testid="module-verrouille-forfait">
            Forfait réellement attribué à votre établissement :{" "}
            <strong className="text-[#DFE7E2]">{PLAN_LABEL[plan]}</strong>
            {planRequis ? ` · forfait requis pour ce module : ${PLAN_LABEL[planRequis]}` : ""}
          </p>
        )}
        <p className="mt-3 text-xs leading-5 text-[#A7B7A8]">
          Contactez votre administrateur pour une mise à niveau, ou connectez-vous au compte
          Super Admin pour changer le forfait de l’établissement.
        </p>
        <div className="mt-6 flex justify-center gap-3">
          <Link href="/tableau-de-bord" className="rounded-lg border border-[#8FB59B]/40 px-4 py-2 text-sm text-[#DFE7E2]">
            Retour au tableau de bord
          </Link>
          {offrirUpgrade && (
            <button type="button" onClick={onUpgrade} className="btn-or px-4 py-2 text-sm">
              Demander une mise à niveau
            </button>
          )}
        </div>
      </section>
    </div>
  );
}

export function ShellApp({
  actif,
  children: enfants,
  salutation,
  sousTitre,
  feature,
}: {
  actif: string;
  children: ReactNode;
  salutation: string;
  sousTitre: string;
  feature?: FeatureKey;
}) {
  const [ouvert, setOuvert] = useState(false);
  // Le POS (sans en-tête shell sur desktop) peut demander l'ouverture du menu
  // latéral principal sur tablette / smartphone via ce signal.
  useEffect(() => {
    const ouvrirMenu = () => setOuvert(true);
    window.addEventListener("auto-dyali:open-menu", ouvrirMenu);
    return () => window.removeEventListener("auto-dyali:open-menu", ouvrirMenu);
  }, []);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => {
    if (typeof window === "undefined") return false;
    return localStorage.getItem("auto-dyali-sidebar") === "collapsed";
  });
  const [aujourdHui, setAujourdHui] = useState("");
  const [heureActuelle, setHeureActuelle] = useState("");
  const [confirmerDeconnexion, setConfirmerDeconnexion] = useState(false);
  const [messageDroit, setMessageDroit] = useState<string | null>(null);
  const [modalUpgrade, setModalUpgrade] = useState(false);
  const [horsLigne, setHorsLigne] = useState(false);
  const [erreurSession, setErreurSession] = useState(false);
  const [nomEtablissement, setNomEtablissement] = useState("");
  const router = useRouter();

  // Connectivité réelle : bandeau explicite quand le réseau est absent.
  // L'état initial est pris en charge par l'événement « online »/« offline »
  // (pas de lecture navigator pendant le rendu, règle de pureté React).
  useEffect(() => {
    const enLigne = () => setHorsLigne(false);
    const horsReseau = () => setHorsLigne(true);
    window.addEventListener("online", enLigne);
    window.addEventListener("offline", horsReseau);
    // État initial (page ouverte déjà hors ligne) : lecture différée hors rendu.
    const timer = window.setTimeout(() => { if (!navigator.onLine) setHorsLigne(true); }, 0);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("online", enLigne);
      window.removeEventListener("offline", horsReseau);
    };
  }, []);
  const basePath = process.env.NEXT_PUBLIC_SITE_BASE_PATH ?? "";
  const [estConnecte, setEstConnecte] = useState(false);
  const profil = useProfil();

  // Appliquer le thème établissement (AUTO DYALI PRO) sur le shell.
  useEffect(() => {
    const sb = supabase;
    if (!sb || profil.loading) return;
    const run = async () => {
      const { data, error } = await sb.rpc("get_theme_settings", { p_establishment_id: null, p_theme_type: "auto_dyali_pro" });
      if (error || !data) return;
      const merged = { ...DEFAULT_THEME, ...(data as Partial<ThemeValues>) } as ThemeValues;
      const resolved = await resolveThemeAssets(merged);
      applyThemeToDOM(resolved);
    };
    void run();
  }, [profil.loading]);
  const droits = useFeatures();

  // Entrée globale WhatsApp : fixe en partie haute de la barre latérale,
  // présente sur toutes les pages (le shell persiste à la navigation).
  // Affichage conditionné à la fonctionnalité « whatsapp » du forfait
  // (moteur de droits, migration 0009) ; le shell global reste réservé aux
  // rôles manager / saas_admin / caissier (garde de rôle existante plus bas).
  // Le compteur d'attention est réel (RLS établissement courant).
  const whatsappAutorise = !droits.loading && droits.allows("whatsapp");
  const attentionWhatsApp = useAttentionWhatsApp(whatsappAutorise);

  useEffect(() => {
    let vivant = true;
    const timer = window.setTimeout(async () => {
      try {
        const { data } = (await supabase?.auth.getSession()) ?? { data: { session: null } };
        if (!vivant) return;
        if (!data.session) { router.replace("/connexion/"); return; }
        // Rotation obligatoire : tant que le mot de passe temporaire n'a pas
        // été changé, aucune donnée de l'établissement n'est accessible.
        const { data: securite, error: securiteError } = await supabase!.rpc("get_my_security_state");
        if (!vivant) return;
        const etat = securite as { must_change_password?: boolean; is_active?: boolean; establishment_is_active?: boolean | null; establishment_suspended_at?: string | null } | null;
        if (!securiteError && etat?.is_active === false) {
          await supabase!.auth.signOut();
          router.replace("/connexion/");
          return;
        }
        if (!securiteError && (etat?.establishment_is_active === false || etat?.establishment_suspended_at)) {
          await supabase!.auth.signOut();
          router.replace("/connexion/");
          return;
        }
        if (!securiteError && etat?.must_change_password === true) {
          router.replace("/changer-mot-de-passe/");
          return;
        }
        setEstConnecte(true);
      } catch {
        // Échec réseau / extension de blocage : ne JAMAIS rester bloqué sur
        // « Vérification de la session… ». Afficher un état explicite.
        if (!vivant) return;
        setErreurSession(true);
      }
    }, 0);
    return () => { vivant = false; window.clearTimeout(timer); };
  }, [router]);

  // Nom réel de l'établissement connecté (lecture RLS, aucune écriture).
  useEffect(() => {
    if (!estConnecte || !supabase) return;
    let vivant = true;
    void (async () => {
      try {
        const { data: profile } = await supabase.rpc("get_my_profile");
        const row = (profile as Array<{ establishment_id?: string; establishment_name?: string; full_name?: string }> | null)?.[0];
        if (!vivant || !row) return;
        const direct = (row.establishment_name ?? "").trim();
        if (direct) { setNomEtablissement(direct); return; }
        const eid = row.establishment_id;
        if (eid) {
          const { data: etab } = await supabase
            .from("establishments")
            .select("name")
            .eq("id", eid)
            .maybeSingle();
          if (!vivant) return;
          const nom = ((etab as { name?: string } | null)?.name ?? "").trim();
          if (nom) setNomEtablissement(nom);
        }
      } catch {
        /* pas bloquant : on n'invente pas de nom */
      }
    })();
    return () => { vivant = false; };
  }, [estConnecte]);

  function toggleSidebar() {
    setSidebarCollapsed((prev) => {
      const next = !prev;
      localStorage.setItem("auto-dyali-sidebar", next ? "collapsed" : "expanded");
      return next;
    });
  }

  // Garde de rôle : le tableau de bord professionnel est réservé aux managers / super admin / caissier.
  useEffect(() => {
    if (!estConnecte || profil.loading) return;
    if (profil.role && !profil.is(["manager", "saas_admin", "caissier"])) {
      if (profil.role === "employee") router.replace("/employe/");
      else {
        void supabase?.auth.signOut();
        router.replace("/connexion/");
      }
    }
  }, [estConnecte, profil, router]);

  useEffect(() => {
    const formatterDate = new Intl.DateTimeFormat("fr-FR", {
        weekday: "long",
        day: "numeric",
        month: "long",
        year: "numeric",
      });
    const formatterHeure = new Intl.DateTimeFormat("fr-FR", {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
    const actualiserHorloge = () => {
      const maintenant = new Date();
      setAujourdHui(formatterDate.format(maintenant));
      setHeureActuelle(formatterHeure.format(maintenant));
    };
    actualiserHorloge();
    const intervalle = window.setInterval(actualiserHorloge, 1000);
    return () => window.clearInterval(intervalle);
  }, []);

  async function seDeconnecter() {
    await supabase?.auth.signOut();
    router.replace("/connexion/");
  }

  const recherche = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const q = String(new FormData(e.currentTarget).get("q") ?? "").trim();
    if (!q) return;
    router.push(`/tableau-de-bord/clients/?q=${encodeURIComponent(q)}`);
  };

  const estMaquette = actif === "Tableau de bord" || actif === "Point de vente";
  const labelActif = estMaquette ? (actif === "Tableau de bord" ? "Dashboard" : "Point de Vente") : actif;
  // Le POS réutilise le menu latéral principal complet (toutes les options
  // autorisées par le forfait et les permissions), pas un second menu.
  const baseModules = actif === "Tableau de bord" ? modulesMaquetteDashboard : modules;
  const navModules = baseModules.filter((m) => droitAllows(m.feature));

  function droitAllows(f: FeatureKey) {
    // Pendant le chargement : n'afficher que la base (jamais ouvrir en grand).
    if (droits.loading) return ["dashboard", "clients", "vehicles", "stock", "pos", "invoices", "quotes", "suppliers", "reports_basic"].includes(f);
    return droits.allows(f);
  }

  const nav = (reduite: boolean) => (
    <nav className="flex flex-col gap-1">
      {navModules.map((m) => (
        <Link
          key={m.label}
          href={m.href}
          onClick={() => setOuvert(false)}
          aria-current={labelActif === m.label ? "page" : undefined}
          title={m.label}
          aria-label={m.label}
          className={cn(
            "maquette-nav-link flex items-center gap-3 rounded-xl py-2.5 text-sm transition",
            reduite ? "justify-center px-2" : "px-3.5",
            labelActif === m.label
              ? "bg-[#8FB59B] font-bold text-[#252D2D]"
              : "text-[#E8ECE8]/80 hover:bg-[#344440] hover:text-[#E8ECE8]"
          )}
        >
          <Icone nom={m.icone} taille={18} />
          {!reduite && <span className="menu-label min-w-0 truncate">{m.label}</span>}
        </Link>
      ))}
    </nav>
  );

  if (erreurSession) {
    return (
      <main className="flex min-h-screen flex-col items-center justify-center gap-4 bg-[#252D2D] p-6 text-center">
        <p className="text-sm text-[#D6A34D]">Impossible de joindre le serveur d&#39;authentification.</p>
        <p className="max-w-md text-xs leading-5 text-[#A7B7A8]">
          Vérifiez votre connexion internet, désactivez temporairement les bloqueurs/VPN, puis réessayez.
        </p>
        <button type="button" onClick={() => window.location.reload()} className="btn-or px-5 py-2 text-sm">
          Réessayer
        </button>
      </main>
    );
  }

  if (!estConnecte || profil.loading) return <div className="flex min-h-screen items-center justify-center bg-[#252D2D] text-sm text-[#A7B7A8]">Vérification de la session…</div>;

  // Garde de rôle : refus explicite si l'URL est saisie manuellement.
  if (profil.role && !profil.is(["manager", "saas_admin", "caissier"])) {
    const destination = profil.role === "employee" ? "/employe/" : "/connexion/";
    return (
      <main className="flex min-h-screen flex-col items-center justify-center gap-4 bg-[#252D2D] p-6 text-center">
        <p className="text-sm text-[#C5716B]">Accès refusé : cette section est réservée aux gestionnaires professionnels.</p>
        <button type="button" onClick={() => router.replace(destination)} className="btn-or px-5 py-2 text-sm">
          Revenir à mon espace
        </button>
      </main>
    );
  }

  const initiales = (profil.fullName || "AD").split(" ").map((mot) => mot[0]).join("").slice(0, 2).toUpperCase();
  const libelleRole = profil.role === "saas_admin" ? "Super Admin" : profil.role === "manager" ? "Manager" : profil.role === "caissier" ? "Caissier" : "Utilisateur";
  const etatConnexion = horsLigne ? "hors_ligne" : estConnecte ? "en_ligne" : "inconnu";
  const libelleConnexion = etatConnexion === "en_ligne" ? "EN LIGNE" : etatConnexion === "hors_ligne" ? "HORS LIGNE" : "ÉTAT INCONNU";
  const couleurConnexion = etatConnexion === "en_ligne" ? "bg-[#3dffb4]" : etatConnexion === "hors_ligne" ? "bg-[#e05a5a]" : "bg-[#A7B7A8]";
  const couleurTexteConnexion = etatConnexion === "en_ligne" ? "text-[#9af0c8]" : etatConnexion === "hors_ligne" ? "text-[#f0a8a4]" : "text-[#A7B7A8]";

  // Garde de forfait : module présent dans l'URL mais pas dans l'offre.
  const moduleDemande = feature && !droits.loading && !droits.allows(feature);

  const estPosFixe = actif === "Point de vente";

  const blocHaut = (reduite: boolean) => (
    <div className={cn("shrink-0 border-b border-[#46524d] pb-3", reduite ? "px-1" : "px-1")}>
      {whatsappAutorise && (
        <EntreeWhatsAppSidebar reduite={reduite} attention={attentionWhatsApp} />
      )}
      <div className={cn("flex items-center gap-2", reduite ? "justify-center" : "justify-between")}>
        {!reduite && (
          <div className="min-w-0 flex-1">
            <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-[#A7B7A8]">Établissement</p>
            <p className="mt-1 truncate text-xs font-bold text-[#E8ECE8]" title={nomEtablissement || "Établissement"}>
              {nomEtablissement || "Établissement"}
            </p>
          </div>
        )}
        <button
          type="button"
          onClick={toggleSidebar}
          aria-label={sidebarCollapsed ? "Développer le menu" : "Réduire le menu"}
          title={sidebarCollapsed ? "Développer le menu" : "Réduire le menu"}
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#46524d] bg-[#2f3a38] text-[#D0C6AE] transition hover:bg-[#3a4745]"
        >
          <svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            {sidebarCollapsed ? <path d="M7 4l6 6-6 6M4 4v12" /> : <path d="M13 4l-6 6 6 6M16 4v12" />}
          </svg>
        </button>
      </div>
      {reduite && (
        <p className="mt-2 truncate text-center text-[9px] font-bold text-[#A7B7A8]" title={nomEtablissement || "Établissement"}>
          {nomEtablissement ? (nomEtablissement.length > 10 ? nomEtablissement.slice(0, 10) + "…" : nomEtablissement) : "—"}
        </p>
      )}
    </div>
  );

  const blocBas = (reduite: boolean) => (
    <div className={cn("shrink-0 border-t border-[#46524d] pt-3", reduite ? "px-1" : "px-1")}>
      <div className={cn("rounded-2xl border border-[#46524d] bg-[#2f3a38] p-2.5", reduite && "px-1.5")}>
        <div className={cn("flex items-center gap-2.5", reduite && "flex-col gap-2")}>
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#49675B] text-xs font-extrabold text-[#F2F7F3]" title={profil.fullName || "Utilisateur"} aria-label="Profil utilisateur">
            {initiales}
          </span>
          {!reduite && (
            <div className="min-w-0 flex-1">
              <p className="truncate text-xs font-bold text-[#E8ECE8]" title={profil.fullName || "Utilisateur"}>{profil.fullName || "Utilisateur"}</p>
              <p className="truncate text-[10px] text-[#8da298]">{libelleRole}</p>
            </div>
          )}
        </div>

        <div className={cn("mt-2 flex items-center gap-2", reduite ? "justify-center" : "justify-between")}>
          <span className={cn("inline-flex items-center gap-1.5 rounded-full border border-[#46524d] bg-[#252D2D] px-2 py-1", reduite && "px-1.5")} title={libelleConnexion} aria-label={libelleConnexion}>
            <span className={cn("h-2.5 w-2.5 shrink-0 rounded-full", couleurConnexion)} aria-hidden="true" />
            {!reduite && <span className={cn("text-[10px] font-bold tracking-wide", couleurTexteConnexion)}>{libelleConnexion}</span>}
          </span>
          {reduite && <span className="sr-only">{libelleConnexion}</span>}
        </div>

        <button
          type="button"
          onClick={() => setConfirmerDeconnexion(true)}
          title="Déconnexion"
          aria-label="Déconnexion"
          className={cn(
            "mt-2 flex min-h-10 w-full items-center gap-2 rounded-xl border border-[#C5716B]/35 bg-[#C5716B]/10 px-3 py-2 text-sm font-semibold text-[#F0B7B2] transition hover:bg-[#C5716B]/18",
            reduite && "justify-center px-0"
          )}
        >
          <Icone nom="deconnexion" taille={18} />
          {!reduite && <span>Déconnexion</span>}
        </button>
      </div>

      {!reduite && (
        <div className="mt-3 rounded-xl bg-[#344440] px-3 py-2" data-testid="bloc-forfait">
          <p className="text-[10px] uppercase tracking-[0.18em] text-[#A7B7A8]">Offre</p>
          {droits.loading ? (
            <p className="text-xs font-semibold text-[#A7B7A8]" role="status" data-testid="forfait-valeur">Chargement du forfait…</p>
          ) : droits.plan ? (
            <p className="text-xs font-bold text-[#F0DCae]" data-testid="forfait-valeur">{PLAN_LABEL[droits.plan]}</p>
          ) : (
            <p
              className="text-xs font-semibold text-[#C5716B]"
              role="status"
              data-testid="forfait-valeur"
              title={droits.error ?? "Forfait indisponible"}
            >
              Forfait indisponible
            </p>
          )}
        </div>
      )}
    </div>
  );

  return (
    <div className={`flex ${estPosFixe ? "md:h-screen md:overflow-hidden" : "min-h-screen"} bg-cover bg-center bg-fixed ${["Tableau de bord", "Point de vente", "Mini-POS"].includes(actif) ? "maquette-shell" : ""}`} style={{ backgroundColor: "var(--theme-bg, #252D2D)", backgroundImage: "var(--theme-texture-image, none), linear-gradient(rgba(37,45,45,.45),rgba(37,45,45,.62)), var(--theme-bg-image, url('" + basePath + "/images/backgrounds/connexion.webp'))" }}>
      {/* Sidebar desktop */}
      <aside
        className={cn(
          "carte app-sidebar hidden shrink-0 rounded-none border-y-0 border-l-0 sticky top-0 h-screen min-h-0 overflow-hidden lg:flex lg:flex-col",
          sidebarCollapsed ? "is-collapsed p-2" : "p-3",
          estPosFixe && "!pt-1.5"
        )}
      >
        {blocHaut(sidebarCollapsed)}
        <div className="min-h-0 flex-1 overflow-y-auto py-3 pr-1">
          {nav(sidebarCollapsed)}
        </div>
        {blocBas(sidebarCollapsed)}
      </aside>

      {/* Tiroir mobile / tablette */}
      {ouvert && (
        <div className="fixed inset-0 z-40 lg:hidden" role="dialog" aria-label="Menu">
          <div className="absolute inset-0 bg-black/60" onClick={() => setOuvert(false)} />
          <aside className="carte absolute top-0 left-0 flex h-full w-72 max-w-[88vw] flex-col overflow-hidden rounded-none p-3">
            <div className="shrink-0 border-b border-[#46524d] pb-3">
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-[#A7B7A8]">Établissement</p>
                  <p className="mt-1 truncate text-xs font-bold text-[#E8ECE8]" title={nomEtablissement || "Établissement"}>{nomEtablissement || "Établissement"}</p>
                </div>
                {whatsappAutorise && (
                  <BoutonWhatsAppIcone attention={attentionWhatsApp} onClick={() => setOuvert(false)} />
                )}
                <button
                  type="button"
                  onClick={() => setOuvert(false)}
                  aria-label="Fermer le menu"
                  className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#46524d] bg-[#2f3a38] text-[#E8ECE8]"
                >
                  <svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M5 5l10 10M15 5 5 15" /></svg>
                </button>
              </div>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto py-3 pr-1">
              {nav(false)}
            </div>

            <div className="shrink-0 border-t border-[#46524d] pt-3">
              <div className="rounded-2xl border border-[#46524d] bg-[#2f3a38] p-2.5">
                <div className="flex items-center gap-2.5">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#49675B] text-xs font-extrabold text-[#F2F7F3]" aria-label="Profil utilisateur">{initiales}</span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-xs font-bold text-[#E8ECE8]">{profil.fullName || "Utilisateur"}</p>
                    <p className="truncate text-[10px] text-[#8da298]">{libelleRole}</p>
                  </div>
                </div>
                <div className="mt-2 flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-[#46524d] bg-[#252D2D] px-2 py-1" title={libelleConnexion}>
                    <span className={cn("h-2.5 w-2.5 shrink-0 rounded-full", couleurConnexion)} aria-hidden="true" />
                    <span className={cn("text-[10px] font-bold tracking-wide", couleurTexteConnexion)}>{libelleConnexion}</span>
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => { setOuvert(false); setConfirmerDeconnexion(true); }}
                  title="Déconnexion"
                  aria-label="Déconnexion"
                  className="mt-2 flex min-h-10 w-full items-center gap-2 rounded-xl border border-[#C5716B]/35 bg-[#C5716B]/10 px-3 py-2 text-sm font-semibold text-[#F0B7B2]"
                >
                  <Icone nom="deconnexion" taille={18} />
                  <span>Déconnexion</span>
                </button>
              </div>
            </div>
          </aside>
        </div>
      )}

      {/* Contenu */}
      <div className={`flex min-w-0 flex-1 flex-col ${estPosFixe ? "md:h-full md:min-h-0" : ""}`}>
        {/* En-tête */}
        <header className="carte maquette-header sticky top-0 z-30 flex items-center gap-3 rounded-none border-x-0 border-t-0 px-4 py-3 lg:px-7">
          <button type="button"
            className="lg:hidden min-h-11 min-w-11 touch-manipulation rounded-lg bg-[#344440] p-2.5"
            onClick={() => setOuvert(true)}
            aria-label="Ouvrir le menu"
            aria-expanded={ouvert}
          >
            <svg viewBox="0 0 20 20" width="18" height="18">
              <path d="M3 5h14M3 10h11M3 15h14" stroke="#8FB59B" strokeWidth="2" strokeLinecap="round" />
            </svg>
          </button>

          {actif === "Point de vente" ? (
            <div className="min-w-0 flex-1" />
          ) : estMaquette ? (
            <form onSubmit={recherche} className="hidden min-w-0 flex-1 md:flex md:justify-center">
              <label className="maquette-search flex min-h-11 w-full max-w-xl items-center gap-3 rounded-full px-4">
                <span aria-hidden className="text-[#D9F4E7]">⌕</span>
                <input name="q" type="search" placeholder="Rechercher un client, un véhicule (plaque), un téléphone…" className="w-full border-0 bg-transparent text-sm text-[#F2F7F3] outline-none placeholder:text-[#8da298]" aria-label="Rechercher un client ou un véhicule" />
                <button type="submit" aria-label="Lancer la recherche" className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[#F2D58A] transition hover:bg-white/10">⌕</button>
              </label>
            </form>
          ) : (
            <>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-bold text-[#E8ECE8]">
                  {salutation} <span className="block text-xs font-normal text-[#A7B7A8]">{sousTitre}</span>
                </p>
              </div>

              <form onSubmit={recherche} className="hidden items-center gap-2 md:flex">
                <input name="q" type="search" placeholder="Client, véhicule, téléphone…" className="champ maquette-search w-64 py-2 text-sm" aria-label="Rechercher un client ou un véhicule" />
                <button type="submit" aria-label="Lancer la recherche" className="maquette-icon-btn flex h-10 w-10 items-center justify-center rounded-xl text-[#F2D58A]">⌕</button>
              </form>
            </>
          )}

          {/* Entrée WhatsApp ALWAYS visible (y compris smartphone, sans ouvrir
              le tiroir) — n'oculte aucun menu ni commande existante. */}
          {whatsappAutorise && <BoutonWhatsAppIcone attention={attentionWhatsApp} />}

          <div className="hidden sm:flex items-center gap-2">
            <Link href="/tableau-de-bord/notifications" className="maquette-icon-btn relative flex h-10 w-10 items-center justify-center rounded-xl" aria-label="Notifications">
              <Icone nom="cloche" taille={20} />
            </Link>
            <Link href="/tableau-de-bord/planning" className="maquette-icon-btn flex h-10 w-10 items-center justify-center rounded-xl" aria-label="Planning">
              <Icone nom="planning" taille={20} />
            </Link>
          </div>

          {!estPosFixe && (
            <>
              <div className="hidden sm:block text-right text-[11px] leading-tight text-[#A7B7A8] capitalize">
                <span>{aujourdHui}</span>
                <span className="mt-0.5 block text-[#DFE7E2]">{heureActuelle}</span>
              </div>

              <div className="flex items-center gap-2">
                <span className="flex h-9 w-9 items-center justify-center rounded-full bg-[#344440] text-xs font-bold text-[#DFE7E2]" title={profil.fullName || "Utilisateur"}>
                  {initiales}
                </span>
                <span className="hidden text-xs text-[#E8ECE8] md:block">{profil.fullName || "Manager"} <span className="block text-[10px] text-[#A7B7A8]">{libelleRole}</span></span>
              </div>
            </>
          )}
        </header>

        {horsLigne && (
          <p role="status" className="bg-[#8FB59B]/20 px-4 py-2 text-center text-xs font-semibold text-[#DFE7E2] lg:px-7">
            Hors connexion — les données affichées peuvent ne pas être à jour et les écritures seront impossibles jusqu’au retour du réseau.
          </p>
        )}

        <main className={estPosFixe ? "md:min-h-0 md:flex-1 md:overflow-hidden p-0" : "flex-1 p-4 pb-28 lg:pb-7 lg:p-7"}>
          {/* Session 3 (UX globale) — navigation premium sur les pages Manager.
              Exclus : Point de vente (POS conserve SON design, consigne stricte)
              et la racine Tableau de bord (le composant renvoie null). */}
          {!estPosFixe && <PageNavPremium espace="manager" />}
          {moduleDemande ? (
            <ModuleVerrouille
              feature={feature!}
              plan={droits.plan}
              planRequis={droits.planRequisPour(feature!)}
              planLoading={droits.loading}
              peutDemander={profil.is(["manager", "saas_admin"])}
              onUpgrade={() => setModalUpgrade(true)}
            />
          ) : (
            enfants
          )}
          <DemandeUpgradeModal
            key={modalUpgrade ? "upgrade-ouvert" : "upgrade-ferme"}
            ouvert={modalUpgrade}
            planCourant={droits.plan}
            onFermer={() => setModalUpgrade(false)}
            onSucces={(message) => setMessageDroit(message)}
          />
          {messageDroit && (
            <p role="status" className="mx-auto mt-4 max-w-xl rounded-lg bg-[#5D9E7F]/10 px-4 py-3 text-center text-xs text-[#7FBF9E]">
              {messageDroit}
            </p>
          )}
        </main>
      </div>

      {/* Navigation mobile fixe — Accueil · Point de vente · Stock · Menu.
          Masquée sur la page Point de vente : le POS possède SA PROPRE barre
          fixe de paiement (panier + total) qui occupe déjà cette zone. */}
      {actif !== "Point de vente" && (
        <nav
          aria-label="Navigation mobile"
          className="carte safe-bas fixed bottom-0 left-0 right-0 z-30 flex items-stretch justify-around rounded-none border-t border-[#344440] lg:hidden"
        >
        {([
          { label: "Tableau de bord", href: "/tableau-de-bord", icone: "ca", lib: "Accueil" },
          { label: "Point de vente", href: "/tableau-de-bord/point-de-vente", icone: "pos", lib: "Vente" },
          { label: "Stock", href: "/tableau-de-bord/stock", icone: "carton", lib: "Stock" },
        ] as const).map((m) => (
          <Link
            key={m.label}
            href={m.href}
            aria-current={actif === m.label ? "page" : undefined}
            className={cn(
              "flex min-h-14 min-w-16 touch-manipulation flex-1 flex-col items-center justify-center gap-0.5 rounded-t-lg py-2 text-[10px] font-semibold transition",
              actif === m.label ? "bg-[#344440] text-[#DFE7E2]" : "text-[#A7B7A8] active:bg-[#2C3735]",
            )}
          >
            <Icone nom={m.icone} taille={20} />
            {m.lib}
          </Link>
        ))}
        <button
          type="button"
          onClick={() => setOuvert(true)}
          aria-label="Ouvrir le menu complet"
          className="flex min-h-14 min-w-16 touch-manipulation flex-1 flex-col items-center justify-center gap-0.5 rounded-t-lg py-2 text-[10px] font-semibold text-[#A7B7A8] active:bg-[#2C3735]"
        >
          <svg viewBox="0 0 20 20" width="20" height="20" aria-hidden>
            <path d="M3 5h14M3 10h11M3 15h14" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
          </svg>
          Menu
        </button>
      </nav>
      )}

      {confirmerDeconnexion && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-5" role="dialog" aria-modal="true" aria-labelledby="deconnexion-titre">
          <div className="carte w-full max-w-sm p-6 shadow-2xl">
            <div className="flex items-center gap-3">
              <span className="flex h-10 w-10 items-center justify-center rounded-full bg-[#C5716B]/15"><Icone nom="deconnexion" taille={20} /></span>
              <h2 id="deconnexion-titre" className="font-bold text-[#E8ECE8]">Confirmer la déconnexion</h2>
            </div>
            <p className="mt-4 text-sm leading-6 text-[#A7B7A8]">Voulez-vous vraiment quitter votre espace AUTO DYALI ? Votre session sera fermée en toute sécurité.</p>
            <div className="mt-6 flex justify-end gap-3">
              <button type="button" onClick={() => setConfirmerDeconnexion(false)} className="rounded-lg px-4 py-2 text-sm text-[#A7B7A8] hover:bg-[#344440]">Annuler</button>
              <button type="button" onClick={() => void seDeconnecter()} className="rounded-lg bg-[#C5716B] px-4 py-2 text-sm font-bold text-white hover:bg-[#B05A55]">Se déconnecter</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
