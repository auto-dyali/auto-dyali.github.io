import type { Page, Route } from '@playwright/test';

/**
 * Fixture locale isolée pour les tests responsive (Session 3 — tableaux et formulaires).
 *
 * ATTENTION : les tests qui utilisent cette fixture simulent l'authentification
 * et toutes les réponses Supabase via interception réseau (`page.route`).
 * Aucun appel vers un vrai projet Supabase n'est effectué, aucune donnée réelle
 * n'est utilisée, aucune mutation n'est possible.
 *
 * Ces tests valident la présentation et les interactions frontend uniquement.
 * Ils ne remplacent PAS une validation avec authentification réelle.
 */

export type FixtureRole = 'manager' | 'employee' | 'saas_admin';

export const SUPABASE_GLOB = 'https://*.supabase.co/**';

export const VIEWPORTS = [
  { name: 'smartphone-360', width: 360, height: 844 },
  { name: 'smartphone-390', width: 390, height: 844 },
  { name: 'smartphone-430', width: 430, height: 844 },
  { name: 'tablette-768', width: 768, height: 1024 },
  { name: 'tablette-1024', width: 1024, height: 768 },
  { name: 'ordinateur-1280', width: 1280, height: 800 },
  { name: 'ordinateur-1440', width: 1440, height: 900 },
  { name: 'ordinateur-1920', width: 1920, height: 1080 },
] as const;

export interface ResponsivePageDef {
  path: string;
  role: FixtureRole;
  label: string;
  /** Texte attendu dans la page une fois les données fictives chargées. */
  expectedText: string;
}

export const PAGES: ResponsivePageDef[] = [
  { path: '/tableau-de-bord/stock', role: 'manager', label: 'stock', expectedText: 'Filtre à huile MANN' },
  { path: '/tableau-de-bord/clients', role: 'manager', label: 'clients', expectedText: 'Youssef El Amrani' },
  { path: '/tableau-de-bord/souscription', role: 'manager', label: 'souscription', expectedText: 'Or' },
  { path: '/tableau-de-bord/stockage', role: 'manager', label: 'stockage', expectedText: 'facture-test.pdf' },
  { path: '/super-admin/abonnements', role: 'saas_admin', label: 'abonnements', expectedText: 'Atelier Centre' },
  { path: '/super-admin/audit', role: 'saas_admin', label: 'audit', expectedText: 'update_subscription' },
  { path: '/super-admin/entreprises', role: 'saas_admin', label: 'entreprises', expectedText: 'Atelier Centre' },
  { path: '/super-admin/integrations', role: 'saas_admin', label: 'integrations', expectedText: 'WhatsApp' },
  { path: '/super-admin/paiements', role: 'saas_admin', label: 'paiements', expectedText: '49' },
  { path: '/super-admin/roles', role: 'saas_admin', label: 'roles', expectedText: 'Stock avancé' },
  { path: '/super-admin/managers', role: 'saas_admin', label: 'managers', expectedText: 'Manager Test' },
  { path: '/super-admin/employes', role: 'saas_admin', label: 'employes', expectedText: 'Ahmed Tazi' },
  { path: '/employe/', role: 'employee', label: 'employe-accueil', expectedText: 'INT-2026-0001' },
  { path: '/employe/interventions/', role: 'employee', label: 'employe-interventions', expectedText: 'INT-2026-0001' },
  { path: '/employe/interventions/nouvelle/', role: 'employee', label: 'employe-nouvelle-intervention', expectedText: 'Fiche de prise en charge structurée' },
  { path: '/employe/plus/', role: 'employee', label: 'employe-pointage', expectedText: 'Sessions du jour' },
];

export const TEST_EMAILS: Record<FixtureRole, string> = {
  manager: 'manager@test.local',
  employee: 'employe@test.local',
  saas_admin: 'admin@autodyali.test',
};

export const TEST_USER_IDS: Record<FixtureRole, string> = {
  manager: 'profile-mock-manager',
  employee: 'profile-mock-employee',
  saas_admin: 'profile-mock-saas',
};

const FULL_NAMES: Record<FixtureRole, string> = {
  manager: 'Manager Test',
  employee: 'Employé Test',
  saas_admin: 'Super Admin Test',
};

export function mockSession(role: FixtureRole) {
  return {
    access_token: 'mock-access-token',
    token_type: 'bearer',
    expires_in: 3600,
    expires_at: Math.floor(Date.now() / 1000) + 3600,
    refresh_token: 'mock-refresh-token',
    user: {
      id: TEST_USER_IDS[role],
      email: TEST_EMAILS[role],
      role: 'authenticated',
      aud: 'authenticated',
    },
  };
}

export function mockProfile(role: FixtureRole) {
  return [
    {
      id: TEST_USER_IDS[role],
      role,
      full_name: FULL_NAMES[role],
      email: TEST_EMAILS[role],
      phone: role === 'saas_admin' ? null : '0600000000',
      login_id: TEST_EMAILS[role],
      establishment_id: role === 'saas_admin' ? null : 'est-1',
      establishment_name: role === 'saas_admin' ? null : 'Atelier Centre',
      is_active: true,
      created_at: '2026-01-01T08:00:00Z',
    },
  ];
}

export function mockSecurityState(role: FixtureRole) {
  return {
    user_id: TEST_USER_IDS[role],
    role,
    full_name: FULL_NAMES[role],
    establishment_id: role === 'saas_admin' ? null : 'est-1',
    login_id: TEST_EMAILS[role],
    must_change_password: false,
    temporary_password_expires_at: null,
    password_changed_at: '2026-01-01T08:00:00Z',
    is_active: true,
    establishment_is_active: role === 'saas_admin' ? null : true,
    establishment_suspended_at: null,
  };
}

export function mockPermissions() {
  return [
    { module: 'stock', can_view: true, can_create: true, can_edit: true, can_delete: true },
    { module: 'clients', can_view: true, can_create: true, can_edit: true, can_delete: false },
    { module: 'facturation', can_view: true, can_create: true, can_edit: false, can_delete: false },
    { module: 'stockage', can_view: true, can_create: true, can_edit: false, can_delete: true },
  ];
}

const PLANS = [
  {
    code: 'gold',
    label: 'Or',
    description: 'Forfait complet pour ateliers professionnels',
    price_monthly: 49000,
    price_yearly: 490000,
    trial_days: 14,
    max_users: 15,
    max_sites: 3,
    storage_mb: 102400,
  },
  {
    code: 'silver',
    label: 'Argent',
    description: 'Forfait intermédiaire',
    price_monthly: 29000,
    price_yearly: 290000,
    trial_days: 14,
    max_users: 5,
    max_sites: 1,
    storage_mb: 20480,
  },
];

const PLAN_FEATURES = [
  { plan_code: 'gold', feature_key: 'stock_advanced', enabled: true },
  { plan_code: 'gold', feature_key: 'employees', enabled: true },
  { plan_code: 'gold', feature_key: 'workshop', enabled: true },
  { plan_code: 'gold', feature_key: 'whatsapp', enabled: true },
  { plan_code: 'gold', feature_key: 'reports_finance', enabled: true },
  { plan_code: 'silver', feature_key: 'stock_advanced', enabled: true },
  { plan_code: 'silver', feature_key: 'employees', enabled: true },
  { plan_code: 'silver', feature_key: 'workshop', enabled: false },
  { plan_code: 'silver', feature_key: 'whatsapp', enabled: false },
];

const PROFILES = [
  {
    id: 'profile-mock-saas',
    full_name: 'Super Admin Test',
    email: 'admin@autodyali.test',
    phone: null,
    login_id: 'admin@autodyali.test',
    role: 'saas_admin',
    is_active: true,
    establishment_id: null,
    created_at: '2026-01-01T08:00:00Z',
  },
  {
    id: 'profile-mock-manager',
    full_name: 'Manager Test',
    email: 'manager@test.local',
    phone: '0600000000',
    login_id: 'manager@test.local',
    role: 'manager',
    is_active: true,
    establishment_id: 'est-1',
    created_at: '2026-01-02T08:00:00Z',
  },
  {
    id: 'profile-mock-employee',
    full_name: 'Employé Test',
    email: 'employe@test.local',
    phone: '0600000001',
    login_id: 'employe@test.local',
    role: 'employee',
    is_active: true,
    establishment_id: 'est-1',
    created_at: '2026-01-03T08:00:00Z',
  },
  {
    id: 'pr1',
    full_name: 'Ahmed Tazi',
    email: 'ahmed@test.local',
    phone: '0611111111',
    login_id: 'ahmed@test.local',
    role: 'employee',
    is_active: true,
    establishment_id: 'est-1',
    created_at: '2026-01-10T08:00:00Z',
  },
  {
    id: 'pr2',
    full_name: 'Fatima Zahra',
    email: 'fatima@test.local',
    phone: '0622222222',
    login_id: 'fatima@test.local',
    role: 'employee',
    is_active: true,
    establishment_id: 'est-1',
    created_at: '2026-02-15T09:00:00Z',
  },
  {
    id: 'plongeur-test',
    full_name: 'Client Fictif',
    email: 'client@test.local',
    phone: '0633333333',
    login_id: null,
    role: 'client',
    is_active: false,
    establishment_id: 'est-1',
    created_at: '2026-02-20T09:00:00Z',
  },
];

const MANAGER_ROW = PROFILES.find((p) => p.role === 'manager')!;

const ESTABLISHMENTS = [
  {
    id: 'est-1',
    name: 'Atelier Centre',
    slug: 'atelier-centre',
    city: 'Casablanca',
    region: 'Casablanca-Settat',
    phone: '0522000000',
    email: 'contact@atelier-centre.test',
    plan: 'gold',
    is_active: true,
    created_at: '2026-01-01T08:00:00Z',
    suspended_at: null,
    archived_at: null,
    professional_id: 'PRO-0001',
    legal_name: 'Atelier Centre SARL',
    activity_type: 'mecanique',
    storage_used_bytes: 14500,
    storage_limit_bytes: 104857600,
    subscriptions: [
      {
        id: 's1',
        status: 'active',
        plan_code: 'gold',
        trial_ends_at: null,
        current_period_end: '2027-01-01T00:00:00Z',
      },
    ],
    profiles: [MANAGER_ROW, PROFILES[2]],
  },
];

const SUBSCRIPTIONS = [
  {
    id: 's1',
    establishment_id: 'est-1',
    plan_code: 'gold',
    status: 'active',
    started_at: '2026-01-01T00:00:00Z',
    trial_ends_at: null,
    current_period_end: '2027-01-01T00:00:00Z',
    cancelled_at: null,
    created_at: '2026-01-01T00:00:00Z',
    establishments: { name: 'Atelier Centre', slug: 'atelier-centre' },
  },
];

const EMPLOYEES_TABLE = [
  {
    id: 'emp-mock',
    profile_id: 'profile-mock-employee',
    full_name: 'Employé Test',
    phone: '0600000001',
    establishment_id: 'est-1',
    code: 'EMP-000',
    job_title: 'Mécanicien',
    weekly_hours: 44,
    active_permanent: true,
    is_active: true,
    created_at: '2026-01-03T08:00:00Z',
  },
  {
    id: 'emp-1',
    profile_id: 'pr1',
    full_name: 'Ahmed Tazi',
    phone: '0611111111',
    establishment_id: 'est-1',
    code: 'EMP-001',
    job_title: 'Mécanicien',
    weekly_hours: 44,
    active_permanent: true,
    is_active: true,
    created_at: '2026-01-10T08:00:00Z',
  },
  {
    id: 'emp-2',
    profile_id: 'pr2',
    full_name: 'Fatima Zahra',
    phone: '0622222222',
    establishment_id: 'est-1',
    code: 'EMP-002',
    job_title: 'Réceptionnaire',
    weekly_hours: 39,
    active_permanent: true,
    is_active: true,
    created_at: '2026-02-15T09:00:00Z',
  },
];

const AUDIT_LOG = [
  {
    id: 'a1',
    action: 'update_subscription',
    entity: 'subscriptions',
    entity_id: 's1',
    actor_id: 'profile-mock-manager',
    establishment_id: 'est-1',
    payload_json: { plan: 'gold', status: 'active' },
    created_at: '2026-06-15T10:30:00Z',
  },
  {
    id: 'a2',
    action: 'admin_renew_subscription',
    entity: 'subscriptions',
    entity_id: 's1',
    actor_id: 'profile-mock-saas',
    establishment_id: 'est-1',
    payload_json: { months: 12 },
    created_at: '2026-06-16T11:00:00Z',
  },
];

const STORAGE_FILES = [
  {
    id: 'file-1',
    establishment_id: 'est-1',
    category: 'factures',
    bucket_id: 'etablissements',
    object_path: 'est-1/factures/facture-test.pdf',
    size_bytes: 14500,
    uploaded_by: 'profile-mock-manager',
    created_at: '2026-06-15T10:30:00Z',
    deleted_at: null,
  },
];

const INVITATIONS = [
  {
    id: 'inv-1',
    email_status: 'accepte_par_fournisseur',
    whatsapp_status: 'accepte_par_fournisseur',
  },
  {
    id: 'inv-2',
    email_status: 'envoye',
    whatsapp_status: 'non_envoye',
  },
];

const VEHICLES = [
  {
    id: 'v1',
    client_id: 'c1',
    plate: '12345-A-1',
    brand: 'Peugeot',
    model: '206',
    year: 2019,
    mileage: 82000,
    vin: 'VF3XXXXXXXXXXXXXX',
    fuel_type: 'diesel',
    version: '1.4 HDi',
    color: 'Gris',
    gearbox: 'manuelle',
    vehicle_type: 'voiture',
    notes: '',
    created_at: '2026-01-01T08:00:00Z',
  },
  {
    id: 'v2',
    client_id: 'c2',
    plate: '67890-B-2',
    brand: 'Dacia',
    model: 'Duster',
    year: 2021,
    mileage: 45000,
    vin: 'UU1XXXXXXXXXXXXXX',
    fuel_type: 'essence',
    version: 'Comfort',
    color: 'Blanc',
    gearbox: 'manuelle',
    vehicle_type: 'voiture',
    notes: '',
    created_at: '2026-01-01T08:00:00Z',
  },
];

const INTERVENTIONS = [
  {
    id: '00000000-0000-0000-0000-000000000001',
    establishment_id: 'est-1',
    employee_id: 'emp-mock',
    profile_id: 'profile-mock-employee',
    client_id: 'c1',
    vehicle_id: 'v1',
    work_order_id: null,
    sale_id: null,
    day_date: '2026-12-26',
    daily_number: 1,
    reference_code: 'INT-2026-0001',
    type_intervention: 'Entretien / Vidange',
    description: 'Vidange complète et contrôle des filtres',
    status: 'en_cours',
    parts_total: 1200,
    labor_total: 800,
    tax_total: 400,
    discount_total: 0,
    grand_total: 2400,
    started_at: '2026-12-26T09:00:00Z',
    last_started_at: '2026-12-26T09:30:00Z',
    ended_at: null,
    submitted_at: null,
    paid_at: null,
    cancelled_at: null,
    active_seconds: 600,
    cancel_reason: null,
    cancelled_by: null,
    created_by: 'profile-mock-employee',
    created_at: '2026-12-26T08:55:00Z',
    updated_at: '2026-12-26T09:30:00Z',
    arrival_at: '2026-12-26T08:45:00Z',
    mileage_km: 82000,
    fuel_level: '1/2',
    customer_complaint: 'Bruit moteur au démarrage',
    symptoms: 'Vidange à prévoir',
    employee_observations: '',
    diagnosis_text: null,
    requested_work: 'Vidange',
    performed_work: null,
    vehicle_condition_notes: null,
    accessories_notes: null,
    body_damage_notes: null,
    intervention_category: 'entretien',
  },
];

const ATTENDANCE = [
  {
    id: 'att-1',
    establishment_id: 'est-1',
    employee_id: 'emp-mock',
    clock_in: '2026-12-26T08:00:00Z',
    clock_out: '2026-12-26T12:00:00Z',
    method: 'manual',
  },
];

const TABLES: Record<string, unknown[]> = {
  products: [
    {
      id: 'p1',
      establishment_id: 'est-1',
      sku: 'SKU-001',
      barcode: '123456789',
      name: 'Filtre à huile MANN',
      brand: 'MANN',
      manufacturer_ref: 'HU-8010',
      image_url: null,
      category: 'filtre',
      tax_rate: 20,
      unit: 'pcs',
      purchase_price: 800,
      sale_price: 1200,
      min_stock: 5,
      stock: 25,
      location: 'A-01',
      description: 'Filtre à huile moteur',
    },
    {
      id: 'p2',
      establishment_id: 'est-1',
      sku: 'SKU-002',
      barcode: '987654321',
      name: 'Plaquettes de frein BOSCH',
      brand: 'BOSCH',
      manufacturer_ref: 'BP-444',
      image_url: null,
      category: 'freinage',
      tax_rate: 20,
      unit: 'pcs',
      purchase_price: 4500,
      sale_price: 6500,
      min_stock: 10,
      stock: 8,
      location: 'B-03',
      description: 'Plaquettes de frein avant',
    },
  ],
  clients: [
    {
      id: 'c1',
      code: 'CLI-001',
      full_name: 'Youssef El Amrani',
      phone: '0612345678',
      email: 'youssef@test.local',
      client_type: 'particulier',
      balance_due: 15000,
      vehicles: [{ id: 'v1', label: 'Peugeot 206' }],
      segment: 'regulier',
      prochaine_echeance: null,
      notes: '',
      address: '123 rue de Test',
      city: 'Casablanca',
    },
    {
      id: 'c2',
      code: 'CLI-002',
      full_name: 'Sara Bennani',
      phone: '0698765432',
      email: 'sara@test.local',
      client_type: 'professionnel',
      balance_due: 0,
      vehicles: [{ id: 'v2', label: 'Dacia Duster' }],
      segment: 'fidele',
      prochaine_echeance: null,
      notes: '',
      address: '456 av. Hassan II',
      city: 'Rabat',
    },
  ],
  profiles: PROFILES,
  subscriptions: SUBSCRIPTIONS,
  audit_log: AUDIT_LOG,
  establishments: ESTABLISHMENTS,
  plan_features: PLAN_FEATURES,
  plans: PLANS,
  employees: EMPLOYEES_TABLE,
  establishment_storage_files: STORAGE_FILES,
  storage_objects: STORAGE_FILES,
  storage_files: STORAGE_FILES,
  invitations: INVITATIONS,
  interventions: INTERVENTIONS,
  vehicles: VEHICLES,
  attendance: ATTENDANCE,
};

function getQuery(url: string) {
  try {
    return new URL(url).searchParams;
  } catch {
    return new URLSearchParams();
  }
}

function applyFilters(rows: unknown[], params: URLSearchParams): unknown[] {
  let out = rows;
  for (const [key, raw] of params.entries()) {
    if (key === 'select' || key === 'order' || key === 'limit' || key === 'offset' || key === 'columns') continue;
    // N'appliquer un filtre que si la colonne existe dans les données fictives
    // (les requêtes PostgREST réelles ne filtrent que des colonnes existantes).
    const columnExists = out.some(
      (row) => typeof row === 'object' && row !== null && Object.prototype.hasOwnProperty.call(row, key),
    );
    if (!columnExists) continue;

    if (raw.startsWith('eq.')) {
      const value = raw.slice(3);
      out = out.filter((row) => {
        const v = (row as Record<string, unknown>)[key];
        return v !== null && v !== undefined && String(v) === value;
      });
    } else if (raw.startsWith('neq.')) {
      const value = raw.slice(4);
      out = out.filter((row) => {
        const v = (row as Record<string, unknown>)[key];
        return v !== null && v !== undefined && String(v) !== value;
      });
    } else if (raw.startsWith('is.')) {
      const target = raw.slice(3);
      if (target === 'null') out = out.filter((row) => (row as Record<string, unknown>)[key] == null);
    } else if (raw.startsWith('not.is.')) {
      const target = raw.slice(7);
      if (target === 'null') out = out.filter((row) => (row as Record<string, unknown>)[key] != null);
    } else if (raw.startsWith('in.(') && raw.endsWith(')')) {
      const values = raw.slice(4, -1).split(',').map((v) => v.replace(/^"|"$/g, ''));
      out = out.filter((row) => values.includes(String((row as Record<string, unknown>)[key])));
    }
  }
  const limit = params.get('limit');
  if (limit && /^\d+$/.test(limit)) out = out.slice(0, Number(limit));
  return out;
}

function wantsObject(route: Route): boolean {
  const accept = route.request().headers()['accept'] ?? '';
  return accept.includes('application/vnd.pgrst.object+json');
}

function mockTableData(table: string, role: FixtureRole, params: URLSearchParams): unknown[] {
  let rows = (TABLES[table] ?? []).slice();

  // Filtrer les données selon le rôle pour rester cohérent avec la RLS simulée.
  if (role !== 'saas_admin') {
    if (table === 'establishments') rows = rows.filter((r) => (r as { id: string }).id === 'est-1');
    if (table === 'establishment_storage_files') rows = rows.filter((r) => (r as { establishment_id: string }).establishment_id === 'est-1');
  }
  return applyFilters(rows, params);
}

/**
 * Installe les mocks réseau Supabase pour les tests responsive.
 * Aucune requête réelle vers Supabase.
 */
export async function installResponsiveMocks(page: Page, role: FixtureRole) {
  const session = mockSession(role);
  const profile = mockProfile(role);

  await page.route(SUPABASE_GLOB, async (route) => {
    const url = route.request().url();
    const method = route.request().method();
    const params = getQuery(url);

    if (url.includes('/auth/v1/token') && method === 'POST') {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(session) });
    }
    if (url.includes('/auth/v1/user') && method === 'GET') {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(session.user) });
    }
    if (url.includes('/auth/v1/logout')) {
      return route.fulfill({ status: 204, body: '' });
    }
    if (url.includes('/rest/v1/rpc/get_my_profile')) {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(profile) });
    }
    if (url.includes('/rest/v1/rpc/get_my_security_state')) {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(mockSecurityState(role)),
      });
    }
    if (url.includes('/rest/v1/rpc/my_permissions')) {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(role === 'saas_admin' ? [] : mockPermissions()),
      });
    }
    if (url.includes('/rest/v1/rpc/get_theme_settings')) {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({}) });
    }

    const tableMatch = url.match(/\/rest\/v1\/([a-z_]+)(\?|$)/);
    if (tableMatch && method === 'GET') {
      const data = mockTableData(tableMatch[1], role, params);
      const range = data.length > 0 ? `0-${data.length - 1}/${data.length}` : '*/0';
      const body = wantsObject(route) ? (data[0] ?? null) : data;
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        headers: { 'content-range': range },
        body: JSON.stringify(body),
      });
    }
    if (tableMatch && method === 'HEAD') {
      const data = mockTableData(tableMatch[1], role, params);
      return route.fulfill({
        status: 200,
        headers: { 'content-range': `0-${Math.max(data.length - 1, 0)}/${data.length}` },
        body: '',
      });
    }
    if (url.includes('/rest/v1/rpc/')) {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify([]) });
    }
    if (url.includes('/functions/v1/')) {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true }) });
    }
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({}) });
  });
}

export async function mockLogin(page: Page, role: FixtureRole) {
  await installResponsiveMocks(page, role);
  await page.goto('/connexion/');
  await page.getByPlaceholder(/email/i).fill(TEST_EMAILS[role]);
  await page.getByPlaceholder(/mot de passe/i).fill('password123');
  await page.getByRole('button', { name: /se connecter|connexion/i }).click();
  await page.waitForURL((url) => !url.pathname.includes('/connexion'), { timeout: 15_000 });
}
