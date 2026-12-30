"use client";

/**
 * AUTO DYALI — Fenêtre de chatbot IA flottante (PARTAGÉE PRO + Super Admin).
 *
 * - Icône IA dédiée (distincte de l'icône WhatsApp), présente dans les deux
 *   interfaces via le shell global (shell-app.tsx) et ModulePage (Super Admin).
 * - Répond uniquement à partir des données réelles autorisées (RLS) via le
 *   moteur partagé ; aucune action sensible exécutée, aucun secret exposé.
 * - Historique persistant si la migration chatbot est appliquée ; sinon le
 *   chat fonctionne en mémoire avec mention honnête (jamais de faux historique).
 * - IA optionnelle (Ollama/Mistral) via Edge Function ; repli local explicite
 *   si l'IA est indisponible.
 * - FR / AR (interface + réponses), responsive PC/tablette/mobile.
 */

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { supabase } from "@/lib/supabase-browser";
import { useProfil, useFeatures, type FeatureKey } from "@/lib/features";
import { cn } from "@/lib/utils";
import { Icone } from "@/components/icones";
import {
  actionsRapides,
  repondreChatbot,
  type ResultatChatbot,
  type RoleChatbot,
} from "@/lib/chatbot/engine";
import {
  chargerDerniereConversation,
  chargerMessages,
  creerConversation,
  enregistrerMessage,
  enregistrerTransfert,
  resoudreIdentite,
  type IdentiteChatbot,
  type MessageChatbotStocke,
} from "@/lib/chatbot/persistence";

type MessageUI = {
  id: number;
  role: "user" | "assistant";
  texte: string;
  lignes?: ResultatChatbot["lignes"];
  lien?: ResultatChatbot["lien"];
  mode?: ResultatChatbot["mode"];
  fournisseurIA?: ResultatChatbot["fournisseurIA"];
  bloquee?: boolean;
  transfertHumain?: boolean;
  horodatage?: string;
};

const MODULES_QUESTIONNABLES: FeatureKey[] = [
  "clients", "vehicles", "quotes", "workshop", "invoices", "cheques", "stock",
  "suppliers", "purchasing", "appointments", "reports_basic",
];

type Libelles = {
  titre: string;
  sousTitre: string;
  ouvrir: string;
  fermer: string;
  whatsappOuvrir: string;
  fermerFenetre: string;
  placeholder: string;
  envoyer: string;
  analyse: string;
  vide: string;
  erreur: string;
  memoire: string;
  persiste: string;
  nonPersiste: string;
  reessayer: string;
  aideRapide: string;
  avertissement: string;
  salutation: string;
  suggestion: (label: string) => string;
  modeLocal: string;
  modeIa: string;
  modeFallback: string;
  transfert: string;
  blocage: string;
  lienConsole: string;
  lienAssistant: string;
};

const LIBELLES: Record<"fr" | "ar", Libelles> = {
  fr: {
    titre: "Assistant IA AUTO DYALI",
    sousTitre: "Données réelles autorisées · aucune action sensible",
    ouvrir: "Ouvrir l’assistant IA AUTO DYALI",
    fermer: "Fermer l’assistant IA",
    whatsappOuvrir: "Ouvrir l’espace WhatsApp AUTO DYALI",
    fermerFenetre: "Fermer la fenêtre",
    placeholder: "Posez votre question… (ex. factures impayées)",
    envoyer: "Envoyer",
    analyse: "Analyse des données en cours…",
    vide: "Aucune conversation pour l’instant.",
    erreur: "Une erreur est survenue. Réessayez.",
    memoire: "Session en mémoire (historique non persistant).",
    persiste: "Historique enregistré dans votre espace (RLS).",
    nonPersiste: "Historique non persistant : migration SQL chatbot non appliquée.",
    reessayer: "Réessayer",
    aideRapide: "Questions rapides",
    avertissement: "Je réponds uniquement avec vos données autorisées. Aucune écriture, validation ou envoi n’est exécuté.",
    salutation: "Bonjour ! Je suis l’assistant IA AUTO DYALI. Posez-moi une question sur vos données réelles ou utilisez une question rapide.",
    suggestion: (label) => `Essayer : ${label}`,
    modeLocal: "Moteur local · données réelles",
    modeIa: "IA",
    modeFallback: "Repli local (IA indisponible)",
    transfert: "Demande transmise à l’équipe",
    blocage: "Demande bloquée par sécurité",
    lienConsole: "Centre de contrôle",
    lienAssistant: "Assistant complet",
  },
  ar: {
    titre: "مساعد AUTO DYALI الذكي",
    sousTitre: "معطيات حقيقية مسموح بها · بدون أي عملية حساسة",
    ouvrir: "فتح مساعد AUTO DYALI الذكي",
    fermer: "إغلاق المساعد الذكي",
    whatsappOuvrir: "فتح فضاء واتساب AUTO DYALI",
    fermerFenetre: "إغلاق النافذة",
    placeholder: "اطرح سؤالك… (مثال: فواتير غير مدفوعة)",
    envoyer: "إرسال",
    analyse: "جارٍ تحليل المعطيات…",
    vide: "لا توجد محادثة حاليا.",
    erreur: "حدث خطأ. حاول مرة أخرى.",
    memoire: "جلسة في الذاكرة (السجل غير محفوظ).",
    persiste: "السجل محفوظ في فضائكم (RLS).",
    nonPersiste: "السجل غير محفوظ: لم يتم تطبيق ترحيل SQL الخاص بالمساعد.",
    reessayer: "إعادة المحاولة",
    aideRapide: "أسئلة سريعة",
    avertissement: "أجيب فقط بمعطياتكم المسموح بها. لا يتم تنفيذ أي كتابة أو تأكيد أو إرسال.",
    salutation: "مرحبا! أنا مساعد AUTO DYALI الذكي. اطرح سؤالا حول معطياتكم الحقيقية أو استعمل سؤالا سريعا.",
    suggestion: (label) => `جرب: ${label}`,
    modeLocal: "المحرك المحلي · معطيات حقيقية",
    modeIa: "ذكاء اصطناعي",
    modeFallback: "رجوع محلي (الذكاء الاصطناعي غير متاح)",
    transfert: "تم تحويل الطلب إلى الفريق",
    blocage: "تم حظر الطلب أمنيا",
    lienConsole: "مركز التحكم",
    lienAssistant: "المساعد الكامل",
  },
};

function horodatage(iso?: string): string {
  const d = iso ? new Date(iso) : new Date();
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
}

function messageDepuisStocke(m: MessageChatbotStocke, id: number): MessageUI {
  const meta = (m.meta ?? {}) as Record<string, unknown>;
  return {
    id,
    role: m.sender === "user" || m.sender === "client" ? "user" : "assistant",
    texte: m.content,
    lignes: Array.isArray(meta.lignes) ? (meta.lignes as ResultatChatbot["lignes"]) : undefined,
    lien: meta.lien && typeof meta.lien === "object" ? (meta.lien as ResultatChatbot["lien"]) : undefined,
    mode: typeof meta.mode === "string" ? (meta.mode as ResultatChatbot["mode"]) : undefined,
    fournisseurIA: typeof meta.fournisseurIA === "string" ? (meta.fournisseurIA as ResultatChatbot["fournisseurIA"]) : undefined,
    bloquee: meta.bloquee === true,
    transfertHumain: meta.transfertHumain === true,
    horodatage: m.created_at,
  };
}

export function ChatbotFlottant({ mode = "pro" }: { mode?: "pro" | "super-admin" }) {
  const pathname = usePathname() || "";
  const profil = useProfil();
  const droits = useFeatures();
  const [ouvert, setOuvert] = useState(false);
  const [langueUI, setLangueUI] = useState<"fr" | "ar">("fr");
  const [messages, setMessages] = useState<MessageUI[]>([]);
  const [saisie, setSaisie] = useState("");
  const [attente, setAttente] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [identite, setIdentite] = useState<IdentiteChatbot | null>(null);
  const [persistance, setPersistance] = useState<"inconnu" | "active" | "indisponible" | "memoire">("inconnu");
  const [historiqueCharge, setHistoriqueCharge] = useState(false);
  const compteur = useRef(1);
  const bas = useRef<HTMLDivElement | null>(null);

  const L = LIBELLES[langueUI];
  const role: RoleChatbot = (profil.role ?? (mode === "super-admin" ? "saas_admin" : "manager")) as RoleChatbot;

  // Visibilité : PRO = fonctionnalité "ai" du forfait (ou Super Admin) ;
  // Super Admin = toujours dans son espace. Règle métier : employé /
  // caissier / client ne voient rien (seuls les managers et le Super Admin
  // restent concernés).
  const autorise = mode === "super-admin"
    ? !profil.loading && profil.role === "saas_admin"
    : !profil.loading && (profil.role === "saas_admin" || (profil.role !== null && profil.role !== "employee" && profil.role !== "client" && profil.role !== "caissier" && droits.allows("ai")));
  const persistancePossible = role !== "saas_admin" && Boolean(supabase);

  const salutation = useMemo<MessageUI>(() => ({
    id: 0,
    role: "assistant",
    texte: L.salutation,
    mode: "local",
    fournisseurIA: "local",
    horodatage: new Date().toISOString(),
  }), [L]);

  const messagesAffiches = useMemo<MessageUI[]>(
    () => (messages.length > 0 ? messages : [salutation]),
    [messages, salutation],
  );

  useEffect(() => {
    if (!ouvert) return;
    const timer = window.setTimeout(() => bas.current?.scrollIntoView({ behavior: "smooth", block: "end" }), 40);
    return () => window.clearTimeout(timer);
  }, [messagesAffiches, attente, ouvert]);

  // Chargement de l'historique (une seule fois à l'ouverture, si persistance possible).
  useEffect(() => {
    if (!ouvert || historiqueCharge || !supabase) return;
    let vivant = true;
    const timer = window.setTimeout(() => {
      void (async () => {
        if (!persistancePossible) {
          if (vivant) { setPersistance("memoire"); setHistoriqueCharge(true); }
          return;
        }
        const sb = supabase;
        if (!sb) return;
        const id = await resoudreIdentite(sb);
        if (!vivant) return;
        setIdentite(id);
        if (!id.establishmentId) {
          setPersistance("memoire");
          setHistoriqueCharge(true);
          return;
        }
        const { conversation, tableAbsente } = await chargerDerniereConversation(sb, "app");
        if (!vivant) return;
        if (tableAbsente) {
          setPersistance("indisponible");
          setHistoriqueCharge(true);
          return;
        }
        setPersistance("active");
        if (conversation) {
          setConversationId(conversation.id);
          const stockes = await chargerMessages(sb, conversation.id, 30);
          if (!vivant) return;
          if (stockes.length > 0) {
            let n = 1;
            setMessages(stockes.map((m) => messageDepuisStocke(m, n++)));
            compteur.current = n;
          }
        }
        setHistoriqueCharge(true);
      })();
    }, 0);
    return () => { vivant = false; window.clearTimeout(timer); };
  }, [ouvert, historiqueCharge, persistancePossible]);

  const modulesAutorises = useMemo<string[] | undefined>(() => {
    if (role === "saas_admin") return undefined;
    if (droits.loading) return [];
    return MODULES_QUESTIONNABLES.filter((m) => droits.allows(m) && (droits.permissionsLoaded ? droits.can(m, "view") : true));
  }, [droits, role]);

  const questionsRapides = useMemo(() => {
    const base = actionsRapides(role, pathname);
    if (langueUI === "ar") {
      return base.map((q) => ({
        ...q,
        label: q.label
          .replace("Statistiques plateforme", "إحصائيات المنصة")
          .replace("Sécurité & isolation", "الأمن والعزل")
          .replace("Coûts IA & WhatsApp", "تكاليف الذكاء الاصطناعي وواتساب")
          .replace("Rôles & permissions", "الأدوار والصلاحيات")
          .replace("Résumé d’activité", "ملخص النشاط")
          .replace("Factures impayées", "فواتير غير مدفوعة")
          .replace("Chèques à échéance", "شيكات قريبة الأجل")
          .replace("Ruptures de stock", "نفاد المخزون")
          .replace("Interventions ouvertes", "تدخلات مفتوحة")
          .replace("Combien de clients ?", "كم عدد الزبناء؟")
          .replace("Véhicules enregistrés", "السيارات المسجلة")
          .replace("Aide sur cette page", "مساعدة في هذه الصفحة")
          .replace("Rappels WhatsApp", "تذكيرات واتساب"),
      }));
    }
    return base;
  }, [role, pathname, langueUI]);

  const ajouterMessage = useCallback((m: Omit<MessageUI, "id">) => {
    const item: MessageUI = { ...m, id: compteur.current++ };
    setMessages((prev) => [...prev, item]);
    return item;
  }, []);

  async function envoyer(questionBrute?: string) {
    const question = (questionBrute ?? saisie).trim();
    if (!question || attente) return;
    setSaisie("");
    setErreur(null);
    ajouterMessage({ role: "user", texte: question, horodatage: new Date().toISOString() });
    setAttente(true);
    try {
      let convId = conversationId;
      const peutPersister = persistance === "active" && identite?.establishmentId && role !== "saas_admin";

      if (peutPersister && supabase) {
        if (!convId) {
          const cree = await creerConversation(supabase, {
            canal: "app", langue: langueUI, page: pathname, identite,
          });
          if (cree.tableAbsente) setPersistance("indisponible");
          else if (cree.id) { convId = cree.id; setConversationId(cree.id); }
        }
        if (convId) {
          await enregistrerMessage(supabase, {
            conversationId: convId,
            establishmentId: identite!.establishmentId as string,
            direction: "in",
            sender: "user",
            content: question,
            meta: { page: pathname },
          });
        }
      }

      const reponse = await repondreChatbot({
        client: supabase,
        question,
        role,
        langue: langueUI,
        page: pathname,
        modulesAutorises,
        canal: "app",
        conversationId: convId,
      });

      ajouterMessage({
        role: "assistant",
        texte: reponse.texte,
        lignes: reponse.lignes,
        lien: reponse.lien,
        mode: reponse.mode,
        fournisseurIA: reponse.fournisseurIA,
        bloquee: reponse.bloquee,
        transfertHumain: reponse.transfertHumain,
        horodatage: new Date().toISOString(),
      });

      if (peutPersister && supabase && convId && identite?.establishmentId) {
        await enregistrerMessage(supabase, {
          conversationId: convId,
          establishmentId: identite.establishmentId,
          direction: "out",
          sender: "assistant",
          content: reponse.texte,
          meta: {
            mode: reponse.mode,
            fournisseurIA: reponse.fournisseurIA,
            lignes: reponse.lignes ?? null,
            lien: reponse.lien ?? null,
            bloquee: reponse.bloquee,
            transfertHumain: reponse.transfertHumain,
            sources: reponse.sources,
          },
        });
        if (reponse.transfertHumain) {
          await enregistrerTransfert(supabase, {
            conversationId: convId,
            establishmentId: identite.establishmentId,
            motif: `intention:${reponse.intention}`,
            demandePar: "utilisateur",
          });
        }
      }
    } catch (e) {
      const detail = e instanceof Error ? e.message : "erreur inconnue";
      setErreur(`${L.erreur} (${detail})`);
      ajouterMessage({
        role: "assistant",
        texte: `${L.erreur} ${detail}`,
        mode: "fallback",
        horodatage: new Date().toISOString(),
      });
    } finally {
      setAttente(false);
    }
  }

  function soumettre(e: FormEvent) {
    e.preventDefault();
    void envoyer();
  }

  if (!autorise) return null;

  return (
    <>
      {/* Boutons flottants premium 3D — WhatsApp + Assistant IA (jamais superposés) */}
      <div
        className={cn(
          "fixed z-40 flex flex-col items-center gap-3",
          mode === "super-admin" ? "bottom-5 left-5" : "bottom-24 left-4 sm:bottom-6 sm:left-6",
        )}
      >
        {/* WhatsApp — icône officielle verte, volume 3D */}
        <Link
          href={mode === "super-admin" ? "/super-admin/whatsapp" : "/tableau-de-bord/whatsapp"}
          aria-label={L.whatsappOuvrir}
          title={L.whatsappOuvrir}
          data-testid="whatsapp-flottant-bouton"
          className="group relative flex h-12 w-12 items-center justify-center rounded-full transition-transform duration-200 hover:-translate-y-0.5 hover:scale-[1.06] active:scale-95 motion-reduce:hover:transform-none sm:h-14 sm:w-14"
        >
          <span
            aria-hidden
            className="absolute inset-0 rounded-full shadow-[0_10px_24px_-6px_rgba(37,211,102,0.55),0_3px_8px_rgba(0,0,0,0.45)]"
          />
          <span
            aria-hidden
            className="absolute inset-0 rounded-full bg-gradient-to-b from-[#5FFA8D] via-[#25D366] to-[#0E7A5F] ring-1 ring-[#9FFFBE]/70"
          />
          <span
            aria-hidden
            className="absolute left-[18%] right-[38%] top-[9%] h-[30%] rounded-full bg-gradient-to-b from-white/60 to-white/0 blur-[2px]"
          />
          <svg viewBox="0 0 32 32" className="relative h-6 w-6 drop-shadow-[0_2px_2px_rgba(0,0,0,0.35)] sm:h-7 sm:w-7" aria-hidden fill="#FFFFFF">
            <path d="M16.04 5.33c-5.87 0-10.63 4.76-10.63 10.63 0 1.87.49 3.7 1.42 5.31L5.33 26.67l5.54-1.45a10.6 10.6 0 0 0 5.17 1.32h.01c5.86 0 10.62-4.76 10.62-10.63 0-2.84-1.1-5.5-3.11-7.51a10.55 10.55 0 0 0-7.52-3.07Zm0 19.34h-.01a8.8 8.8 0 0 1-4.48-1.23l-.32-.19-3.29.86.88-3.21-.21-.33a8.78 8.78 0 0 1-1.35-4.68c0-4.87 3.97-8.83 8.84-8.83 2.36 0 4.58.92 6.25 2.59a8.78 8.78 0 0 1 2.59 6.25c0 4.87-3.97 8.77-8.9 8.77Zm4.85-6.57c-.27-.14-1.57-.77-1.81-.86-.24-.09-.42-.13-.6.13-.17.27-.68.86-.84 1.04-.15.17-.31.2-.58.07-.27-.14-1.13-.42-2.15-1.33-.79-.71-1.33-1.58-1.48-1.85-.15-.27-.02-.42.12-.55.12-.12.27-.31.4-.47.14-.15.18-.27.27-.44.09-.18.04-.33-.02-.47-.07-.13-.6-1.44-.82-1.97-.22-.52-.43-.45-.6-.46h-.5c-.17 0-.45.06-.68.33-.24.27-.9.87-.9 2.13s.92 2.47 1.05 2.64c.13.17 1.79 2.73 4.33 3.83.61.26 1.08.42 1.44.53.61.2 1.16.17 1.6.1.49-.07 1.57-.64 1.79-1.26.22-.62.22-1.15.16-1.26-.07-.11-.24-.18-.51-.31Z" />
          </svg>
        </Link>

        {/* Assistant IA — robot 3D */}
        <button
          type="button"
          onClick={() => setOuvert((v) => !v)}
          aria-label={ouvert ? L.fermer : L.ouvrir}
          title={ouvert ? L.fermer : L.ouvrir}
          aria-expanded={ouvert}
          data-testid="chatbot-flottant-bouton"
          className={cn(
            "group relative flex h-12 w-12 items-center justify-center rounded-full transition-transform duration-200 hover:-translate-y-0.5 hover:scale-[1.06] active:scale-95 motion-reduce:hover:transform-none sm:h-14 sm:w-14",
            ouvert && "ring-2 ring-[#E9D998]/60",
          )}
        >
          <span
            aria-hidden
            className="absolute inset-0 rounded-full shadow-[0_10px_26px_-6px_rgba(233,217,152,0.45),0_4px_10px_rgba(0,0,0,0.5)]"
          />
          <span
            aria-hidden
            className="absolute inset-0 rounded-full bg-gradient-to-b from-[#4E615B] via-[#2C3735] to-[#161D1B] ring-1 ring-[#E9D998]/60"
          />
          <span
            aria-hidden
            className="absolute left-[16%] right-[40%] top-[8%] h-[28%] rounded-full bg-gradient-to-b from-white/35 to-white/0 blur-[2px]"
          />
          {/* Robot 3D : antenne LED, tête à visière lumineuse, embase */}
          <svg viewBox="0 0 32 32" className="relative h-6 w-6 sm:h-7 sm:w-7" aria-hidden>
            <defs>
              <linearGradient id="chatbotRobotCorps" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#FFF7D6" />
                <stop offset="45%" stopColor="#E9D998" />
                <stop offset="100%" stopColor="#B3A05C" />
              </linearGradient>
              <linearGradient id="chatbotRobotVisiere" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#122018" />
                <stop offset="100%" stopColor="#0B1410" />
              </linearGradient>
              <linearGradient id="chatbotRobotAntenne" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#8FFFA9" />
                <stop offset="100%" stopColor="#25D366" />
              </linearGradient>
            </defs>
            {/* antenne */}
            <line x1="16" y1="4.2" x2="16" y2="8" stroke="url(#chatbotRobotAntenne)" strokeWidth="1.6" strokeLinecap="round" />
            <circle cx="16" cy="3.4" r="1.9" fill="url(#chatbotRobotAntenne)">
              <animate attributeName="opacity" values="1;0.45;1" dur="2.6s" repeatCount="indefinite" />
            </circle>
            {/* oreilles latérales (volume) */}
            <rect x="4.6" y="14.2" width="2.6" height="6.4" rx="1.3" fill="url(#chatbotRobotCorps)" opacity="0.9" />
            <rect x="24.8" y="14.2" width="2.6" height="6.4" rx="1.3" fill="url(#chatbotRobotCorps)" opacity="0.9" />
            {/* tête */}
            <rect x="7.4" y="8.6" width="17.2" height="13.2" rx="4.6" fill="url(#chatbotRobotCorps)" stroke="#8A7B3E" strokeWidth="0.7" />
            {/* reflet supérieur (volume 3D) */}
            <rect x="9.4" y="9.8" width="9" height="2.6" rx="1.3" fill="#FFFFFF" opacity="0.5" />
            {/* visière */}
            <rect x="9.2" y="12.6" width="13.6" height="7" rx="3.2" fill="url(#chatbotRobotVisiere)" stroke="#6F6230" strokeWidth="0.5" />
            {/* yeux lumineux */}
            <circle cx="13" cy="16.1" r="1.5" fill="#8FFFA9">
              <animate attributeName="opacity" values="1;0.5;1" dur="3.2s" repeatCount="indefinite" />
            </circle>
            <circle cx="19" cy="16.1" r="1.5" fill="#8FFFA9">
              <animate attributeName="opacity" values="1;0.5;1" dur="3.2s" repeatCount="indefinite" />
            </circle>
            {/* bouche sourire discret */}
            <path d="M13.6 18.4q2.4 1.5 4.8 0" stroke="#8FFFA9" strokeWidth="0.9" strokeLinecap="round" fill="none" />
            {/* cou + embase */}
            <rect x="14" y="21.8" width="4" height="1.6" rx="0.8" fill="#B3A05C" />
            <path d="M10 25.2h12a1.6 1.6 0 0 1 1.6 1.6v.9a1 1 0 0 1-1 1H9.4a1 1 0 0 1-1-1v-.9a1.6 1.6 0 0 1 1.6-1.6Z" fill="url(#chatbotRobotCorps)" stroke="#8A7B3E" strokeWidth="0.6" />
          </svg>
        </button>
      </div>

      {ouvert && (
        <section
          role="dialog"
          aria-modal="false"
          aria-label={L.titre}
          dir={langueUI === "ar" ? "rtl" : "ltr"}
          data-testid="chatbot-fenetre"
          className={cn(
            "fixed z-50 flex flex-col overflow-hidden rounded-2xl border border-[#8FB59B]/30 bg-[#252D2D] shadow-2xl",
            "left-2 right-2 bottom-[13.5rem] h-[min(66vh,540px)] sm:left-6 sm:right-auto sm:w-[400px] sm:bottom-[9.5rem]",
            mode === "super-admin" && "sm:bottom-[9.25rem]",
          )}
        >
          {/* En-tête */}
          <header className="flex items-start gap-3 border-b border-[#8FB59B]/15 bg-[#2C3735] px-4 py-3">
            <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#E9D998]/10">
              <Icone nom="ia" taille={20} couleur="#E9D998" />
            </span>
            <div className="min-w-0 flex-1">
              <h2 className="truncate text-sm font-extrabold text-[#E8ECE8]">{L.titre}</h2>
              <p className="truncate text-[11px] text-[#A7B7A8]">{L.sousTitre}</p>
            </div>
            <div className="flex shrink-0 items-center gap-1">
              <div className="flex overflow-hidden rounded-lg border border-[#8FB59B]/30" role="group" aria-label="Langue">
                {(["fr", "ar"] as const).map((lg) => (
                  <button
                    key={lg}
                    type="button"
                    onClick={() => setLangueUI(lg)}
                    aria-pressed={langueUI === lg}
                    className={cn(
                      "px-2 py-1 text-[10px] font-bold uppercase transition",
                      langueUI === lg ? "bg-[#8FB59B] text-[#252D2D]" : "text-[#A7B7A8] hover:bg-[#344440]",
                    )}
                  >
                    {lg === "fr" ? "FR" : "AR"}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={() => setOuvert(false)}
                aria-label={L.fermerFenetre}
                title={L.fermerFenetre}
                className="flex h-11 w-11 items-center justify-center rounded-lg text-[#A7B7A8] transition hover:bg-[#344440] hover:text-[#E8ECE8]"
              >
                <svg viewBox="0 0 20 20" width="16" height="16" aria-hidden fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                  <path d="M5 5l10 10M15 5L5 15" />
                </svg>
              </button>
            </div>
          </header>

          {/* Bandeau mode / liens */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#8FB59B]/10 bg-[#252D2D] px-4 py-2 text-[10px] text-[#A7B7A8]">
            <span>{role === "saas_admin" ? (langueUI === "ar" ? "وضع المدير العام — إحصائيات مجمعة فقط" : "Mode Super Admin — statistiques agrégées uniquement") : L.modeLocal}</span>
            <span className="flex items-center gap-2">
              {mode === "super-admin" || role === "saas_admin" ? (
                <Link href="/super-admin/whatsapp" className="text-[#E9D998] underline-offset-2 hover:underline" onClick={() => setOuvert(false)}>
                  {L.lienConsole}
                </Link>
              ) : (
                <Link href="/tableau-de-bord/assistant" className="text-[#E9D998] underline-offset-2 hover:underline" onClick={() => setOuvert(false)}>
                  {L.lienAssistant}
                </Link>
              )}
            </span>
          </div>

          {/* Messages */}
          <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 py-3">
            {messagesAffiches.length === 0 && <p className="text-xs text-[#A7B7A8]">{L.vide}</p>}
            {messagesAffiches.map((m) => (
              <article key={m.id} className={cn("flex flex-col", m.role === "user" ? "items-end" : "items-start")}>
                <div
                  dir="auto"
                  className={cn(
                    "max-w-[92%] rounded-2xl px-3.5 py-2.5 text-sm leading-6",
                    m.role === "user" ? "bg-[#8FB59B]/20 text-[#E8ECE8]" : "bg-[#344440]/80 text-[#E8ECE8]",
                    m.bloquee && "border border-[#C5716B]/40",
                  )}
                >
                  <p className="whitespace-pre-line break-words">{m.texte}</p>
                  {m.lignes && m.lignes.length > 0 && (
                    <ul className="mt-2 divide-y divide-[#8FB59B]/10 border-t border-[#8FB59B]/10">
                      {m.lignes.map((l, i) => (
                        <li key={i} className="flex flex-wrap justify-between gap-2 py-1.5 text-xs">
                          <span className="text-[#E8ECE8]">{l.gauche}</span>
                          <span className="font-semibold text-[#DFE7E2]">{l.droite}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                  {m.lien && (
                    <Link
                      href={m.lien.href}
                      onClick={() => setOuvert(false)}
                      className="mt-2 inline-block rounded-lg border border-[#8DA298]/40 px-2.5 py-1 text-xs text-[#8DA298] hover:bg-[#344440]"
                    >
                      {m.lien.label} →
                    </Link>
                  )}
                </div>
                {m.role === "assistant" && (
                  <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[10px] text-[#A7B7A8]">
                    <span
                      className={cn(
                        "rounded-full px-2 py-0.5",
                        m.mode === "ia" ? "bg-[#E9D998]/15 text-[#E9D998]" :
                        m.mode === "fallback" ? "bg-[#D6A34D]/15 text-[#D6A34D]" :
                        "bg-[#8FB59B]/10 text-[#A7B7A8]",
                      )}
                    >
                      {m.mode === "ia"
                        ? `${L.modeIa}${m.fournisseurIA && m.fournisseurIA !== "local" ? ` (${m.fournisseurIA})` : ""}`
                        : m.mode === "fallback"
                          ? L.modeFallback
                          : L.modeLocal}
                    </span>
                    {m.transfertHumain && <span className="rounded-full bg-[#8FB59B]/15 px-2 py-0.5 text-[#C9EEDA]">{L.transfert}</span>}
                    {m.bloquee && <span className="rounded-full bg-[#C5716B]/15 px-2 py-0.5 text-[#F0B7B2]">{L.blocage}</span>}
                    {m.horodatage && <span>{horodatage(m.horodatage)}</span>}
                  </div>
                )}
              </article>
            ))}
            {attente && (
              <div role="status" aria-live="polite" className="flex items-center gap-2 text-xs text-[#A7B7A8]">
                <span className="inline-flex gap-1" aria-hidden>
                  <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-[#E9D998] [animation-delay:0ms]" />
                  <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-[#E9D998] [animation-delay:150ms]" />
                  <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-[#E9D998] [animation-delay:300ms]" />
                </span>
                {L.analyse}
              </div>
            )}
            <div ref={bas} />
          </div>

          {/* Questions rapides */}
          <div className="border-t border-[#8FB59B]/10 px-4 py-2">
            <p className="mb-1.5 text-[10px] uppercase tracking-[0.14em] text-[#A7B7A8]">{L.aideRapide}</p>
            <div className="flex flex-wrap gap-1.5">
              {questionsRapides.map((q) => (
                <button
                  key={q.label}
                  type="button"
                  disabled={attente}
                  onClick={() => void envoyer(q.question)}
                  title={L.suggestion(q.label)}
                  className="rounded-full border border-[#8FB59B]/25 px-2.5 py-1 text-[11px] text-[#DFE7E2] transition hover:bg-[#8FB59B]/15 disabled:opacity-40"
                >
                  {q.label}
                </button>
              ))}
            </div>
          </div>

          {erreur && (
            <p role="alert" className="mx-4 mb-2 rounded-lg bg-[#C5716B]/15 px-3 py-2 text-xs text-[#F0B7B2]">{erreur}</p>
          )}

          {/* Saisie */}
          <form onSubmit={soumettre} className="flex items-center gap-2 border-t border-[#8FB59B]/15 px-3 py-3">
            <input
              value={saisie}
              onChange={(e) => setSaisie(e.target.value)}
              placeholder={L.placeholder}
              aria-label={L.placeholder}
              dir="auto"
              maxLength={1500}
              className="champ min-w-0 flex-1 text-sm"
            />
            <button
              type="submit"
              disabled={attente || !saisie.trim()}
              className="btn-or shrink-0 px-4 py-2 text-sm disabled:opacity-40"
            >
              {attente ? "…" : L.envoyer}
            </button>
          </form>

          <p className="border-t border-[#8FB59B]/10 px-4 py-2 text-[10px] leading-4 text-[#8da298]">
            {L.avertissement}
            {persistance === "indisponible" && <><br />{L.nonPersiste}</>}
            {persistance === "memoire" && <><br />{L.memoire}</>}
            {persistance === "active" && <><br />{L.persiste}</>}
          </p>
        </section>
      )}
    </>
  );
}
