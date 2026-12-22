"use client";

/**
 * AUTO DYALI — Centre WhatsApp (espace centralisé).
 *
 * Ouvert depuis l'icône globale de la barre latérale / en-tête (composant
 * partagé whatsapp-centre-entry). Cette page NE crée aucune deuxième
 * intégration : elle affiche l'ÉTAT RÉEL de l'architecture WhatsApp existante
 * (WhatsAuto / Meta Cloud API), en lecture seule sous RLS :
 *
 *   - `cheque_messages`     : messages de rappel liés aux chèques (statuts
 *                             a_envoyer / envoye / echec — « envoye » uniquement
 *                             sur acceptation fournisseur 2xx) ;
 *   - `client_notifications`: notifications clients WhatsApp (module Notifications).
 *
 * HONNÊTETÉ OBLIGATOIRE : l'envoi automatique WhatsApp n'est présenté comme
 * opérationnel QUE si un envoi réel a été testé et accepté par le fournisseur.
 * En l'absence d'identifiants Meta / modèles approuvés / destinataires
 * autorisés, la page affiche explicitement « non configuré — aucun envoi réel ».
 */

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Icone } from "@/components/icones";
import { supabase } from "@/lib/supabase-browser";
import { useProfil } from "@/lib/features";
import {
  LIBELLE_STATUT_MESSAGE_WHATSAPP,
  type AttenteWhatsApp,
} from "@/lib/whatsapp-attention";
import { useAttentionWhatsApp } from "@/components/whatsapp-centre-entry";

type MessageCheque = {
  id: string;
  status: string;
  channel: string;
  created_at: string | null;
  sent_at: string | null;
  error_message: string | null;
  body: string | null;
  cheques: { number: string | null; bank: string | null } | null;
};

type NotificationClient = {
  id: string;
  title: string | null;
  body: string | null;
  channel: string;
  is_read: boolean;
  created_at: string | null;
  clients: { full_name: string | null } | null;
};

const COULEUR_STATUT: Record<string, string> = {
  a_envoyer: "text-[#D6A34D]",
  envoye: "text-[#7ED9A0]",
  echec: "text-[#F0B7B2]",
};

function dateCourte(iso: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "—" : d.toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" });
}

export function CentreWhatsApp() {
  const profil = useProfil();
  const attention: AttenteWhatsApp = useAttentionWhatsApp(Boolean(supabase));
  const [loading, setLoading] = useState(true);
  const [erreur, setErreur] = useState<string | null>(null);
  const [messages, setMessages] = useState<MessageCheque[]>([]);
  const [notifs, setNotifs] = useState<NotificationClient[]>([]);
  const [tableChequesAbsente, setTableChequesAbsente] = useState(false);
  const [tableNotifsAbsente, setTableNotifsAbsente] = useState(false);

  useEffect(() => {
    let vivant = true;
    // Chargement différé (jamais de setState synchrone dans le corps de
    // l'effect — règle react-hooks de ce dépôt).
    const timer = window.setTimeout(() => {
      if (!vivant) return;
      if (!supabase) {
        setErreur("Supabase n'est pas configuré.");
        setLoading(false);
        return;
      }
      void (async () => {
        const [msgReq, notifReq] = await Promise.all([
          supabase
            .from("cheque_messages")
            .select("id, status, channel, created_at, sent_at, error_message, body, cheques(number, bank)")
            .order("created_at", { ascending: false })
            .limit(50),
          supabase
            .from("client_notifications")
            .select("id, title, body, channel, is_read, created_at, clients(full_name)")
            .eq("channel", "whatsapp")
            .order("created_at", { ascending: false })
            .limit(50),
        ]);
        if (!vivant) return;
        const absente = (e: { message: string } | null) =>
          Boolean(e && /does not exist|relation|schema cache|404|not found/i.test(e.message));
        if (msgReq.error) {
          if (absente(msgReq.error)) setTableChequesAbsente(true);
          else setErreur(msgReq.error.message);
        } else setMessages((msgReq.data ?? []) as unknown as MessageCheque[]);
        if (notifReq.error) {
          if (absente(notifReq.error)) setTableNotifsAbsente(true);
          else setErreur(notifReq.error.message);
        } else setNotifs((notifReq.data ?? []) as unknown as NotificationClient[]);
        setLoading(false);
      })();
    }, 0);
    return () => {
      vivant = false;
      window.clearTimeout(timer);
    };
  }, []);

  const stats = useMemo(() => {
    const compteur: Record<string, number> = {};
    for (const m of messages) compteur[m.status] = (compteur[m.status] ?? 0) + 1;
    return compteur;
  }, [messages]);

  const nonLues = useMemo(() => notifs.filter((n) => !n.is_read).length, [notifs]);
  const envoiConfirme = Boolean(stats.envoye);

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-5">
      {/* Bandeau d'état HONNÊTE — jamais « opérationnel » sans preuve d'envoi réel */}
      <section
        className={`carte rounded-2xl border-l-4 p-5 ${envoiConfirme ? "border-[#5D9E7F]" : "border-[#D6A34D]"}`}
        aria-label="État réel de l'intégration WhatsApp"
      >
        <div className="flex items-start gap-3">
          <span className="mt-0.5 shrink-0"><Icone nom="whatsapp" taille={22} couleur="#7ED9A0" /></span>
          <div>
            <h1 className="titre-or text-lg font-extrabold">Centre WhatsApp</h1>
            <p className="mt-1 text-sm leading-6 text-[#A7B7A8]">
              {envoiConfirme
                ? "Des envois WhatsApp ont été acceptés par le fournisseur (statut « envoyé » = confirmation Meta 2xx). La délivrance finale reste côté destinataire et n'est pas suivie (aucun webhook signé)."
                : "Aucun envoi WhatsApp automatique confirmé à ce jour. L'envoi réel (rappels de dépôt J-5 / J-1 / jour J) est développé mais NON validé en conditions réelles : il exige les identifiants Meta, des modèles approuvés et des destinataires autorisés. Rien n'est simulé."}
            </p>
          </div>
        </div>
      </section>

      {erreur && (
        <p role="alert" className="rounded-xl bg-[#C5716B]/10 px-4 py-3 text-sm text-[#F0B7B2]">{erreur}</p>
      )}

      {/* KPIs réels (RLS établissement courant) */}
      <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4" aria-label="Indicateurs WhatsApp">
        <article className="carte p-5">
          <p className="text-xs uppercase tracking-[0.18em] text-[#A7B7A8]">En file (pas encore envoyé)</p>
          <p className="titre-or mt-2 text-3xl font-extrabold text-[#D6A34D]">{stats.a_envoyer ?? 0}</p>
          <p className="mt-1 text-[11px] text-[#8da298]">Messages de chèques préparés</p>
        </article>
        <article className="carte p-5">
          <p className="text-xs uppercase tracking-[0.18em] text-[#A7B7A8]">Échecs / non configuré</p>
          <p className="titre-or mt-2 text-3xl font-extrabold text-[#F0B7B2]">{stats.echec ?? 0}</p>
          <p className="mt-1 text-[11px] text-[#8da298]">Nécessite une attention</p>
        </article>
        <article className="carte p-5">
          <p className="text-xs uppercase tracking-[0.18em] text-[#A7B7A8]">Envoyés (fournisseur)</p>
          <p className="titre-or mt-2 text-3xl font-extrabold text-[#7ED9A0]">{stats.envoye ?? 0}</p>
          <p className="mt-1 text-[11px] text-[#8da298]">Acceptés par Meta (2xx)</p>
        </article>
        <article className="carte p-5">
          <p className="text-xs uppercase tracking-[0.18em] text-[#A7B7A8]">Notifications non lues</p>
          <p className="titre-or mt-2 text-3xl font-extrabold">{nonLues}</p>
          <p className="mt-1 text-[11px] text-[#8da298]">Clients WhatsApp</p>
        </article>
      </section>

      {/* Indicateur global (reflet de la pastille de l'icône) */}
      {attention.total > 0 && (
        <p role="status" className="rounded-xl bg-[#25D366]/10 px-4 py-3 text-sm text-[#C9EEDA]">
          {attention.total} élément{attention.total > 1 ? "s" : ""} WhatsApp nécessite
          {attention.total > 1 ? "nt" : ""} une attention ({attention.aEnvoyer} en file, {attention.echecs} en échec, {attention.nonLues} notification{attention.nonLues > 1 ? "s" : ""} non lue{attention.nonLues > 1 ? "s" : ""}).
        </p>
      )}

      {loading ? (
        <p className="py-8 text-center text-sm text-[#A7B7A8]">Chargement du centre WhatsApp…</p>
      ) : (
        <>
          {/* Derniers messages de chèques (statuts réels, honteux) */}
          <section className="carte overflow-hidden" aria-label="Derniers messages WhatsApp chèques">
            <div className="border-b border-[#8FB59B]/10 p-5">
              <h2 className="font-bold text-[#E8ECE8]">Messages de rappel chèques</h2>
              <p className="mt-1 text-xs text-[#A7B7A8]">
                Statuts réellement enregistrés — « envoyé » uniquement sur acceptation du fournisseur.
              </p>
            </div>
            {tableChequesAbsente ? (
              <p className="p-5 text-sm text-[#D6A34D]">
                Table `cheque_messages` absente : appliquez les migrations chèques pour activer le suivi.
              </p>
            ) : messages.length === 0 ? (
              <p className="p-5 text-sm text-[#A7B7A8]">
                Aucun message WhatsApp de chèque pour le moment. Les rappels de dépôt (J-5 / J-1 / jour J)
                apparaîtront ici dès qu’ils seront préparés ou envoyés.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[640px] text-left text-sm">
                  <thead className="bg-[#344440]/50 text-xs uppercase text-[#A7B7A8]">
                    <tr>
                      <th className="px-5 py-3">Chèque</th>
                      <th className="px-5 py-3">Statut</th>
                      <th className="px-5 py-3">Créé le</th>
                      <th className="px-5 py-3">Détail</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#8FB59B]/10">
                    {messages.map((m) => (
                      <tr key={m.id}>
                        <td className="px-5 py-3 text-[#E8ECE8]">
                          {m.cheques?.number ?? "—"}
                          {m.cheques?.bank && <span className="block text-[11px] text-[#8da298]">{m.cheques.bank}</span>}
                        </td>
                        <td className={`px-5 py-3 font-semibold ${COULEUR_STATUT[m.status] ?? "text-[#A7B7A8]"}`}>
                          {LIBELLE_STATUT_MESSAGE_WHATSAPP[m.status] ?? m.status}
                        </td>
                        <td className="px-5 py-3 text-[#A7B7A8]">{dateCourte(m.sent_at ?? m.created_at)}</td>
                        <td className="max-w-64 truncate px-5 py-3 text-[11px] text-[#8da298]" title={m.error_message ?? m.body ?? ""}>
                          {m.error_message ?? "—"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {/* Notifications clients WhatsApp non lues */}
          <section className="carte overflow-hidden" aria-label="Notifications clients WhatsApp">
            <div className="border-b border-[#8FB59B]/10 p-5">
              <h2 className="font-bold text-[#E8ECE8]">Notifications clients WhatsApp</h2>
              <p className="mt-1 text-xs text-[#A7B7A8]">
                Envoyées via le module Notifications (ouverture WhatsApp du manager). Lecture seule ici.
              </p>
            </div>
            {tableNotifsAbsente ? (
              <p className="p-5 text-sm text-[#D6A34D]">Table `client_notifications` absente.</p>
            ) : notifs.length === 0 ? (
              <p className="p-5 text-sm text-[#A7B7A8]">Aucune notification WhatsApp client.</p>
            ) : (
              <ul className="divide-y divide-[#8FB59B]/10">
                {notifs.slice(0, 10).map((n) => (
                  <li key={n.id} className="flex items-start gap-3 px-5 py-3">
                    <span
                      className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${n.is_read ? "bg-[#46524d]" : "bg-[#25D366]"}`}
                      aria-hidden="true"
                    />
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-[#E8ECE8]">
                        {n.title ?? "(sans titre)"}
                        <span className="ml-2 text-[11px] font-normal text-[#8da298]">
                          {n.clients?.full_name ?? "Client"} · {dateCourte(n.created_at)}
                          {!n.is_read && " · non lue"}
                        </span>
                      </p>
                      {n.body && <p className="mt-0.5 truncate text-xs text-[#A7B7A8]">{n.body}</p>}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      )}

      {/* Activation envoi réel — rappel honnête */}
      <section className="carte p-5" aria-label="Activation de l'envoi réel">
        <h2 className="font-bold text-[#E8ECE8]">Activer l’envoi WhatsApp réel</h2>
        <ol className="mt-3 list-decimal space-y-1.5 pl-5 text-sm text-[#A7B7A8]">
          <li>Identifiants Meta WhatsApp Business (secrets serveur : <span className="font-mono text-[11px]">WHATSAPP_ACCESS_TOKEN</span>, <span className="font-mono text-[11px]">WHATSAPP_PHONE_NUMBER_ID</span>).</li>
          <li>Modèles de message approuvés par Meta (français + arabe) pour les rappels de dépôt.</li>
          <li>Destinataires autorisés et consentement client (« service ») pour les envois au client.</li>
          <li>Déploiement de l’Edge Function <span className="font-mono text-[11px]">cheque-whatsapp-reminders</span> puis test réel (script <span className="font-mono text-[11px]">docs/cheques/scripts/06_test_whatsauto.sh</span>).</li>
        </ol>
        <p className="mt-3 text-xs text-[#8da298]">
          Tant que ces étapes ne sont pas faites, aucun envoi automatique n’est présenté comme opérationnel.
        </p>
      </section>

      {/* Accès aux espaces existants (aucune duplication) */}
      <nav className="flex flex-wrap gap-2" aria-label="Espaces connexes">
        <Link href="/tableau-de-bord/cheques" className="btn-or px-4 py-2 text-sm">Module Chèques</Link>
        <Link href="/tableau-de-bord/notifications" className="rounded-lg border border-[#8FB59B]/40 px-4 py-2 text-sm text-[#DFE7E2] hover:bg-[#344440]">
          Notifications & contact client
        </Link>
        {profil.is("saas_admin") && (
          <Link href="/super-admin/whatsapp" className="rounded-lg border border-[#8FB59B]/40 px-4 py-2 text-sm text-[#DFE7E2] hover:bg-[#344440]">
            WhatsApp Business (Super Admin)
          </Link>
        )}
      </nav>
    </div>
  );
}
