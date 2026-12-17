export type InterventionStatus =
  | 'brouillon'
  | 'en_cours'
  | 'en_pause'
  | 'terminee'
  | 'soumise_manager'
  | 'validee'
  | 'a_encaisser'
  | 'payee'
  | 'annulee'
  | 'refusee';

export type InterventionItemKind = 'piece' | 'main_oeuvre';

export interface Intervention {
  id: string;
  establishment_id: string;
  employee_id: string;
  profile_id: string;
  client_id: string | null;
  vehicle_id: string | null;
  work_order_id: string | null;
  sale_id: string | null;
  day_date: string;
  daily_number: number;
  reference_code: string;
  type_intervention: string;
  description: string | null;
  status: InterventionStatus;
  parts_total: number;
  labor_total: number;
  tax_total: number;
  discount_total: number;
  grand_total: number;
  started_at: string | null;
  last_started_at: string | null;
  ended_at: string | null;
  submitted_at: string | null;
  paid_at: string | null;
  cancelled_at: string | null;
  active_seconds: number;
  cancel_reason: string | null;
  cancelled_by: string | null;
  created_by: string;
  created_at: string;
  updated_at: string;
  // Champs structurés ajoutés par la migration 0068
  arrival_at: string | null;
  mileage_km: number | null;
  fuel_level: string | null;
  customer_complaint: string | null;
  symptoms: string | null;
  employee_observations: string | null;
  diagnosis_text: string | null;
  requested_work: string | null;
  performed_work: string | null;
  vehicle_condition_notes: string | null;
  accessories_notes: string | null;
  body_damage_notes: string | null;
  intervention_category: string | null;
}

export interface InterventionItem {
  id: string;
  intervention_id: string;
  establishment_id: string;
  kind: InterventionItemKind;
  product_id: string | null;
  service_id: string | null;
  label: string;
  quantity: number;
  unit_price: number;
  tax_rate: number;
  discount_amount: number;
  line_total: number;
  created_at: string;
}

export interface InterventionEvent {
  id: string;
  intervention_id: string;
  event_type: string;
  occurred_at: string;
  meta: Record<string, unknown>;
  actor_profile_id: string;
}

export interface InterventionCheckoutPayload {
  ok: boolean;
  intervention: Pick<Intervention,
    'id'|'reference_code'|'status'|'client_id'|'vehicle_id'|'work_order_id'|
    'parts_total'|'labor_total'|'tax_total'|'discount_total'|'grand_total'
  >;
  items: Array<{
    product_id: string | null;
    service_id: string | null;
    label: string;
    quantity: number;
    unit_price: number;
    tax_rate: number;
    discount: number;
    kind: InterventionItemKind;
    line_total: number;
  }>;
}
