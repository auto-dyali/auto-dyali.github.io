/* eslint-disable @typescript-eslint/no-explicit-any */
import { supabase } from '@/lib/supabase-browser';
import type { Intervention, InterventionItem, InterventionEvent, InterventionCheckoutPayload } from '../types/intervention.types';

function sb() {
  if (!supabase) throw new Error('Supabase non configuré');
  return supabase;
}

export async function listMyInterventions(): Promise<Intervention[]> {
  const { data, error } = await sb()
    .from('interventions')
    .select('*')
    .order('created_at', { ascending: false });
  if (error) throw error;
  return (data ?? []) as Intervention[];
}

export async function listInterventionsForEstablishment(): Promise<Intervention[]> {
  const { data, error } = await sb()
    .from('interventions')
    .select('*')
    .order('day_date', { ascending: false })
    .order('daily_number', { ascending: false });
  if (error) throw error;
  return (data ?? []) as Intervention[];
}

export async function getIntervention(id: string): Promise<Intervention | null> {
  const { data, error } = await sb().from('interventions').select('*').eq('id', id).maybeSingle();
  if (error) throw error;
  return (data as Intervention) ?? null;
}

export async function listInterventionItems(interventionId: string): Promise<InterventionItem[]> {
  const { data, error } = await sb().from('intervention_items').select('*').eq('intervention_id', interventionId).order('created_at', { ascending: true });
  if (error) throw error;
  return (data ?? []) as InterventionItem[];
}

export async function listInterventionEvents(interventionId: string): Promise<InterventionEvent[]> {
  const { data, error } = await sb().from('intervention_time_events').select('*').eq('intervention_id', interventionId).order('occurred_at', { ascending: true });
  if (error) throw error;
  return (data ?? []) as InterventionEvent[];
}

export async function createIntervention(input: {
  client_id?: string | null;
  vehicle_id?: string | null;
  type_intervention: string;
  description?: string | null;
  p_arrival_at?: string | null;
  p_mileage_km?: number | null;
  p_fuel_level?: string | null;
  p_customer_complaint?: string | null;
  p_symptoms?: string | null;
  p_employee_observations?: string | null;
  p_diagnosis_text?: string | null;
  p_requested_work?: string | null;
  p_performed_work?: string | null;
  p_vehicle_condition_notes?: string | null;
  p_accessories_notes?: string | null;
  p_body_damage_notes?: string | null;
  p_intervention_category?: string | null;
}) {
  const { data, error } = await sb().rpc('intervention_create', {
    p_client_id: input.client_id ?? null,
    p_vehicle_id: input.vehicle_id ?? null,
    p_type_intervention: input.type_intervention,
    p_description: input.description ?? null,
    p_arrival_at: input.p_arrival_at ?? null,
    p_mileage_km: input.p_mileage_km ?? null,
    p_fuel_level: input.p_fuel_level ?? null,
    p_customer_complaint: input.p_customer_complaint ?? null,
    p_symptoms: input.p_symptoms ?? null,
    p_employee_observations: input.p_employee_observations ?? null,
    p_diagnosis_text: input.p_diagnosis_text ?? null,
    p_requested_work: input.p_requested_work ?? null,
    p_performed_work: input.p_performed_work ?? null,
    p_vehicle_condition_notes: input.p_vehicle_condition_notes ?? null,
    p_accessories_notes: input.p_accessories_notes ?? null,
    p_body_damage_notes: input.p_body_damage_notes ?? null,
    p_intervention_category: input.p_intervention_category ?? null,
  });
  if (error) throw error;
  return data as { ok: boolean; id: string; reference_code: string; daily_number: number; day_date: string; status: string };
}

export async function updateIntervention(id: string, input: {
  client_id?: string | null;
  vehicle_id?: string | null;
  type_intervention: string;
  description?: string | null;
  p_arrival_at?: string | null;
  p_mileage_km?: number | null;
  p_fuel_level?: string | null;
  p_customer_complaint?: string | null;
  p_symptoms?: string | null;
  p_employee_observations?: string | null;
  p_diagnosis_text?: string | null;
  p_requested_work?: string | null;
  p_performed_work?: string | null;
  p_vehicle_condition_notes?: string | null;
  p_accessories_notes?: string | null;
  p_body_damage_notes?: string | null;
  p_intervention_category?: string | null;
}) {
  const { data, error } = await sb().rpc('intervention_update', {
    p_intervention_id: id,
    p_client_id: input.client_id ?? null,
    p_vehicle_id: input.vehicle_id ?? null,
    p_type_intervention: input.type_intervention,
    p_description: input.description ?? null,
    p_arrival_at: input.p_arrival_at ?? null,
    p_mileage_km: input.p_mileage_km ?? null,
    p_fuel_level: input.p_fuel_level ?? null,
    p_customer_complaint: input.p_customer_complaint ?? null,
    p_symptoms: input.p_symptoms ?? null,
    p_employee_observations: input.p_employee_observations ?? null,
    p_diagnosis_text: input.p_diagnosis_text ?? null,
    p_requested_work: input.p_requested_work ?? null,
    p_performed_work: input.p_performed_work ?? null,
    p_vehicle_condition_notes: input.p_vehicle_condition_notes ?? null,
    p_accessories_notes: input.p_accessories_notes ?? null,
    p_body_damage_notes: input.p_body_damage_notes ?? null,
    p_intervention_category: input.p_intervention_category ?? null,
  });
  if (error) throw error;
  return data;
}

export async function addInterventionItem(interventionId: string, productId: string, quantity: number) {
  const { data, error } = await sb().rpc('intervention_add_item', {
    p_intervention_id: interventionId,
    p_product_id: productId,
    p_quantity: quantity,
  });
  if (error) throw error;
  return data;
}

export async function setInterventionLabor(interventionId: string, label: string, amount: number, taxRate = 0) {
  const { data, error } = await sb().rpc('intervention_set_labor', {
    p_intervention_id: interventionId,
    p_label: label,
    p_amount: amount,
    p_tax_rate: taxRate,
  });
  if (error) throw error;
  return data;
}

export async function removeInterventionItem(itemId: string) {
  const { data, error } = await sb().rpc('intervention_remove_item', { p_item_id: itemId });
  if (error) throw error;
  return data;
}

export async function updateInterventionItem(itemId: string, quantity: number) {
  const { data, error } = await sb().rpc('intervention_update_item', { p_item_id: itemId, p_quantity: quantity });
  if (error) throw error;
  return data;
}

export async function timerStart(id: string) { const { data, error } = await sb().rpc('intervention_timer_start', { p_intervention_id: id }); if (error) throw error; return data as any; }
export async function timerPause(id: string) { const { data, error } = await sb().rpc('intervention_timer_pause', { p_intervention_id: id }); if (error) throw error; return data as any; }
export async function timerResume(id: string) { const { data, error } = await sb().rpc('intervention_timer_resume', { p_intervention_id: id }); if (error) throw error; return data as any; }
export async function timerFinish(id: string) { const { data, error } = await sb().rpc('intervention_timer_finish', { p_intervention_id: id }); if (error) throw error; return data as any; }
export async function submitToCashier(id: string) { const { data, error } = await sb().rpc('intervention_submit_to_cashier', { p_intervention_id: id }); if (error) throw error; return data as any; }
export async function cancelIntervention(id: string, reason: string) { const { data, error } = await sb().rpc('intervention_cancel', { p_intervention_id: id, p_reason: reason }); if (error) throw error; return data as any; }

export async function getCheckoutPayload(id: string): Promise<InterventionCheckoutPayload> {
  const { data, error } = await sb().rpc('intervention_get_checkout_payload', { p_intervention_id: id });
  // Objet d'erreur PostgREST ≠ Error : on propage le VRAI message serveur
  // (ex. invalid_status_for_checkout) au lieu d'un objet opaque.
  if (error) throw new Error(error.message ?? 'intervention_get_checkout_payload refusée');
  return data as InterventionCheckoutPayload;
}

export type InterventionCheckoutPayment = {
  method: string;
  amount: number;
  /** Statut du règlement (ex. 'en_attente' pour un chèque non encaissé). */
  status?: 'en_attente' | 'encaisse';
  /**
   * Métadonnées du chèque (CHÈQUES MÉGA PRO) : transmises à la RPC atomique
   * `pos_checkout_intervention_avec_cheques` (migration 0053), qui rattache le
   * chèque au registre central DANS LA MÊME TRANSACTION que la vente.
   * Jamais de data URL : uniquement bucket/chemin privé (cheque-docs),
   * recontrôlés côté serveur.
   */
  cheque?: {
    numero: string;
    banque: string;
    date: string;
    echeance: string;
    statut: 'en_attente' | 'recu' | 'a_deposer' | 'encaisse';
    serie?: string;
    titulaire?: string;
    beneficiaire?: string;
    depotPrevu?: string;
    observations?: string;
    photoStorageBucket?: string;
    photoStoragePath?: string;
    photoCapturedAt?: string;
    sourceLecture?: 'manuel' | 'ocr' | 'camera';
  };
};

export type InterventionCheckoutResult = {
  ok: boolean;
  sale_id?: string;
  idempotent?: boolean;
  /** 'payee' côté intervention ; le vrai statut de la vente est `sale_status`. */
  status?: string;
  /** Statut réel de la vente créée par `create_pos_sale_v2` (0072+). */
  sale_status?: string;
  /** Total TTC réel de la vente côté serveur (MAD). */
  sale_total?: number;
  paid_total?: number;
  error?: string;
  message?: string;
};

export async function checkoutIntervention(id: string, reference: string, payments: InterventionCheckoutPayment[]): Promise<InterventionCheckoutResult> {
  // CHÈQUES MÉGA PRO (0053) : dès qu'un règlement est au chèque, chemin
  // ATOMIQUE `pos_checkout_intervention_avec_cheques` — encaissement de
  // l'intervention ET chèque central au registre dans UNE SEULE transaction.
  // Un échec annule tout : l'intervention n'est jamais déclarée encaissée
  // sans chèque au registre central.
  const avecCheque = payments.some(
    (p) => p.method === 'cheque' && p.cheque && p.cheque.numero.trim() !== '' && p.cheque.banque.trim() !== '',
  );
  if (avecCheque) {
    const { data, error } = await sb().rpc('pos_checkout_intervention_avec_cheques', {
      p_intervention_id: id,
      p_reference: reference,
      p_payments: payments,
    });
    if (!error) return data as InterventionCheckoutResult;
    const msg = error.message ?? '';
    const rpcNonDeployee = error.code === 'PGRST202' || error.code === '42883'
      || /could not find the function|does not exist|function .*not found/i.test(msg);
    if (!rpcNonDeployee) {
      // Échec métier serveur : transaction annulée, rien n'est enregistré.
      // La photo privée est conservée pour revalider avec la même saisie.
      throw new Error(msg || 'pos_checkout_intervention_avec_cheques refusée');
    }
    // 0053 absente de cette base : repli transitoire sur la RPC legacy.
  }
  const { data, error } = await sb().rpc('pos_checkout_intervention', {
    p_intervention_id: id,
    p_reference: reference,
    p_payments: payments,
  });
  // Objet d'erreur PostgREST ≠ Error : on propage le VRAI message serveur
  // (ex. intervention_payment_incomplete) pour un affichage/actionnable.
  if (error) throw new Error(error.message ?? 'pos_checkout_intervention refusée');
  return data as InterventionCheckoutResult;
}

export async function managerValidateIntervention(id: string) {
  const { data, error } = await sb().rpc('intervention_manager_validate', { p_intervention_id: id });
  if (error) throw error;
  return data as any;
}

export async function managerRefuseIntervention(id: string, reason: string) {
  const { data, error } = await sb().rpc('intervention_manager_refuse', { p_intervention_id: id, p_reason: reason });
  if (error) throw error;
  return data as any;
}

export interface FinalizeInterventionResult {
  ok: boolean;
  status: string;
  finished?: boolean;
  idempotent?: boolean;
  message?: string;
}

/**
 * Validation finale côté employé : termine définitivement l'intervention
 * (arrête le chronomètre si en_cours/en_pause) puis déclenche le transfert
 * automatique vers l'AUTO POS existant (statut a_encaisser, file du caissier).
 *
 * - Idempotent : re-valider une fiche déjà transférée ne crée aucun doublon
 *   (RPC intervention_submit_to_cashier renvoie idempotent:true).
 * - Aucun débit de stock ni vente à cette étape : la vente AUTO POS n'est
 *   créée que par le caissier via pos_checkout_intervention (transaction
 *   unique + garde d'idempotence sur sale_id et la référence).
 * - En cas d'échec, la fiche est conservée intacte : une nouvelle tentative
 *   est possible sans risque.
 */
export async function finalizeIntervention(id: string): Promise<FinalizeInterventionResult> {
  const current = await getIntervention(id);
  if (!current) throw new Error('intervention_not_found');
  if (current.status === 'payee') return { ok: true, status: 'payee', message: 'Intervention déjà encaissée.' };
  if (current.status === 'annulee') throw new Error('intervention_annulee');

  let finished = false;
  if (current.status === 'en_cours' || current.status === 'en_pause') {
    const f = (await timerFinish(id)) as any;
    if (f && f.ok === false) throw new Error(f.error || f.message || 'timer_finish_refused');
    finished = true;
  } else if (current.status !== 'terminee') {
    // brouillon : le chronomètre doit être démarré avant la validation finale.
    throw new Error('intervention_not_started');
  }

  const s = (await submitToCashier(id)) as any;
  if (s && s.ok === false) throw new Error(s.error || s.message || 'submit_refused');
  return {
    ok: true,
    status: (s?.status as string) ?? 'a_encaisser',
    finished,
    idempotent: !!s?.idempotent,
    message: s?.idempotent
      ? 'Intervention déjà transférée à AUTO POS.'
      : 'Intervention validée et transférée à AUTO POS.',
  };
}
