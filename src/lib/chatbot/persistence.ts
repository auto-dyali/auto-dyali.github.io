/**
 * AUTO DYALI — Persistance des conversations du chatbot (RLS stricte).
 *
 * Toutes les opérations passent par le client Supabase de l'utilisateur
 * connecté : aucune clé service_role côté navigateur. Si la migration SQL du
 * chatbot n'est pas encore appliquée, chaque fonction échoue proprement
 * (`tableAbsente: true`) et le chat continue en mémoire — sans jamais
 * simuler un historique persisté.
 */

import type { SupabaseClient } from "@supabase/supabase-js";

export type IdentiteChatbot = {
  userId: string | null;
  establishmentId: string | null;
  role: string | null;
  fullName: string | null;
};

export type ConversationChatbot = {
  id: string;
  establishment_id: string;
  channel: "app" | "whatsapp";
  status: string;
  langue: string;
  page: string | null;
};

export type MessageChatbotStocke = {
  id: string;
  direction: "in" | "out";
  sender: "user" | "assistant" | "system" | "manager" | "client";
  content: string;
  meta: Record<string, unknown> | null;
  created_at: string;
};

function absente(message: string | undefined | null): boolean {
  return Boolean(message && /does not exist|relation|schema cache|404|not found/i.test(message));
}

export async function resoudreIdentite(client: SupabaseClient): Promise<IdentiteChatbot> {
  try {
    const { data, error } = await client.rpc("get_my_profile");
    if (error) return { userId: null, establishmentId: null, role: null, fullName: null };
    const row = (Array.isArray(data) ? data[0] : data) as Record<string, unknown> | null;
    return {
      userId: row && typeof row.id === "string" ? row.id : null,
      establishmentId: row && typeof row.establishment_id === "string" ? row.establishment_id : null,
      role: row && typeof row.role === "string" ? row.role : null,
      fullName: row && typeof row.full_name === "string" ? row.full_name : null,
    };
  } catch {
    return { userId: null, establishmentId: null, role: null, fullName: null };
  }
}

export async function chargerDerniereConversation(
  client: SupabaseClient,
  canal: "app" | "whatsapp" = "app",
): Promise<{ conversation: ConversationChatbot | null; tableAbsente: boolean }> {
  try {
    const res = await client
      .from("chatbot_conversations")
      .select("id, establishment_id, channel, status, langue, page")
      .eq("channel", canal)
      .order("updated_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (res.error) {
      return { conversation: null, tableAbsente: absente(res.error.message) };
    }
    return { conversation: (res.data as ConversationChatbot | null) ?? null, tableAbsente: false };
  } catch {
    return { conversation: null, tableAbsente: true };
  }
}

export async function chargerMessages(
  client: SupabaseClient,
  conversationId: string,
  limite = 30,
): Promise<MessageChatbotStocke[]> {
  try {
    const res = await client
      .from("chatbot_messages")
      .select("id, direction, sender, content, meta, created_at")
      .eq("conversation_id", conversationId)
      .order("created_at", { ascending: true })
      .limit(limite);
    if (res.error) return [];
    return (res.data ?? []) as MessageChatbotStocke[];
  } catch {
    return [];
  }
}

export async function creerConversation(
  client: SupabaseClient,
  args: { canal: "app" | "whatsapp"; langue: string; page?: string | null; identite: IdentiteChatbot },
): Promise<{ id: string | null; tableAbsente: boolean }> {
  if (!args.identite.establishmentId) return { id: null, tableAbsente: false };
  try {
    const res = await client
      .from("chatbot_conversations")
      .insert({
        establishment_id: args.identite.establishmentId,
        channel: args.canal,
        user_id: args.identite.userId,
        status: "active",
        langue: args.langue,
        page: args.page ?? null,
        last_message_at: new Date().toISOString(),
      })
      .select("id")
      .single();
    if (res.error) return { id: null, tableAbsente: absente(res.error.message) };
    const row = res.data as { id?: string } | null;
    return { id: row?.id ?? null, tableAbsente: false };
  } catch {
    return { id: null, tableAbsente: true };
  }
}

export async function enregistrerMessage(
  client: SupabaseClient,
  args: {
    conversationId: string;
    establishmentId: string;
    direction: "in" | "out";
    sender: "user" | "assistant" | "system" | "manager" | "client";
    content: string;
    meta?: Record<string, unknown>;
  },
): Promise<boolean> {
  try {
    const res = await client.from("chatbot_messages").insert({
      conversation_id: args.conversationId,
      establishment_id: args.establishmentId,
      direction: args.direction,
      sender: args.sender,
      content: args.content.slice(0, 6000),
      meta: args.meta ?? {},
    });
    if (!res.error) {
      await client
        .from("chatbot_conversations")
        .update({ last_message_at: new Date().toISOString(), updated_at: new Date().toISOString() })
        .eq("id", args.conversationId);
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

export async function enregistrerTransfert(
  client: SupabaseClient,
  args: {
    conversationId: string;
    establishmentId: string;
    motif: string;
    demandePar?: "client" | "utilisateur" | "ia";
  },
): Promise<boolean> {
  try {
    const [transfert, maj] = await Promise.all([
      client.from("chatbot_transfers").insert({
        conversation_id: args.conversationId,
        establishment_id: args.establishmentId,
        requested_by: args.demandePar ?? "utilisateur",
        reason: args.motif.slice(0, 500),
        status: "pending",
      }),
      client
        .from("chatbot_conversations")
        .update({ status: "pending_human", updated_at: new Date().toISOString() })
        .eq("id", args.conversationId),
    ]);
    return !transfert.error && !maj.error;
  } catch {
    return false;
  }
}
