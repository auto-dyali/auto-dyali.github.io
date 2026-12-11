/**
 * AUTO_D — Double client Supabase adossé à l'instance PostgreSQL locale.
 *
 * POURQUOI : ni Docker ni la CLI Supabase ne sont disponibles sur ce poste ;
 * on ne peut donc pas faire tourner `supabase start`. Pour exécuter le VRAI
 * code de service `retournerVente` contre une VRAIE base (RLS, policies
 * restrictives, RPC SECURITY DEFINER, contraintes), on rejoue le contexte
 * d'exécution de PostgREST :
 *
 *   • `SET LOCAL ROLE authenticated`  → les policies RLS s'appliquent ;
 *   • `request.jwt.claims`            → `auth.uid()`, `auth.role()` ;
 *   • les RPC sont appelés en `SELECT public.<fn>(...)` : les fonctions
 *     SECURITY DEFINER s'exécutent donc avec les droits de leur propriétaire
 *     (comme sous PostgREST).
 *
 * Le client exposes la même API surface que `@supabase/supabase-js` pour les
 * opérations utilisées par le service : from().select/insert/update/delete(),
 * eq(), single(), rpc(), auth.getSession().
 *
 * ⚠️ Outil de TEST LOCAL uniquement : il ne parle à aucun serveur distant.
 */
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";

const PGBIN = "/Library/PostgreSQL/18/bin/psql";
const PGHOST = process.env.AUTO_D_PG_HOST ?? "127.0.0.1";
const PGPORT = process.env.AUTO_D_PG_PORT ?? "55432";
const PGUSER = process.env.AUTO_D_PG_USER ?? "postgres";
const PGDATABASE = process.env.AUTO_D_PG_DATABASE ?? "postgres";

/* ------------------------------------------------------------- SQL utils --- */

/** Convertit une valeur JS en littéral SQL sûr (types stricts uniquement). */
export function literal(v) {
  if (v === null || v === undefined) return "null";
  if (typeof v === "boolean") return v ? "true" : "false";
  if (typeof v === "number") {
    if (!Number.isFinite(v)) throw new Error(`Valeur numérique invalide : ${v}`);
    return String(v);
  }
  if (typeof v === "string") return `'${v.replace(/'/g, "''")}'`;
  if (v instanceof Date) return `'${v.toISOString()}'`;
  if (typeof v === "object") return `'${JSON.stringify(v).replace(/'/g, "''")}'::jsonb`;
  throw new Error(`Type non pris en charge : ${typeof v}`);
}

/** Exécute un script SQL et renvoie { stdout, stderr, code }. */
export function psql(script, { role = null } = {}) {
  const entete = [
    "\\set VERBOSITY verbose",
    role ? `set local role ${role};` : null,
  ].filter(Boolean).join("\n");
  const corps = `${script.trim().replace(/;+$/, "")};`;
  try {
    const stdout = execFileSync(
      PGBIN,
      ["-h", PGHOST, "-p", PGPORT, "-U", PGUSER, "-d", PGDATABASE, "-v", "ON_ERROR_STOP=1", "-Atq", "-f", "-"],
      { input: `${entete}\n${corps}\n`, encoding: "utf8", stdio: ["pipe", "pipe", "pipe"] },
    );
    return { stdout: stdout.trim(), code: 0, stderr: "" };
  } catch (e) {
    const stderr = String(e.stderr ?? "");
    const m = stderr.match(/ERROR:\s+(?:\d+:\s+)?(.*)/);
    return { stdout: String(e.stdout ?? "").trim(), code: e.status ?? 1, stderr, message: m ? m[1].trim() : stderr.trim() };
  }
}

/** Exécute du SQL en superutilisateur (postgres) — hors RLS. */
export function psqlAdmin(script) {
  return psql(script, { role: null });
}

/* --------------------------------------------------------- fabrication SQL --- */

function whereClause(filtres) {
  if (!filtres.length) return "";
  return " where " + filtres.map(([col, val]) => `${col} = ${literal(val)}`).join(" and ");
}

function colonnes(sel) {
  if (!sel || sel === "*") return "*";
  return String(sel).split(",").map((c) => c.trim()).filter(Boolean).join(", ");
}

function jsonArray(sqlSelect) {
  return `select coalesce(json_agg(t), '[]'::json) from (${sqlSelect}) t`;
}

/* --------------------------------------------------------------- client --- */

/**
 * Crée un client compatible Supabase pour la session donnée.
 * @param {object} opts
 * @param {string} opts.userId   uuid de l'utilisateur (sub du JWT)
 * @param {string} opts.email    e-mail (traçabilité)
 * @param {string} opts.role     rôle applicatif (manager, employee, saas_admin)
 */
export function creerClientLocal({ userId, email = "", role = "authenticated" }) {
  const claims = JSON.stringify({
    sub: userId,
    role: "authenticated",
    email,
    app_metadata: { role },
    user_metadata: { role },
  });

  const exec = (sql) => {
    // Le rôle est positionné DANS la transaction (comme PostgREST) ; la
    // transaction est ouverte explicitement pour que `set local role` soit
    // accepté et que la lecture soit atomique.
    const requete = `${sql.trim().replace(/;+$/, "")};`;
    // `set local request.jwt.claims` : la configuration du JWT est posée SANS
    // produire de ligne (sinon elle polluerait la sortie psql).
    const poserJwt = `set local request.jwt.claims = ${literal(claims)};`;
    const r = psql(
      `begin;\nset local role authenticated;\n${poserJwt}\n${requete}\ncommit;`,
    );
    return r;
  };

  const run = (sql) => {
    const r = exec(sql);
    if (r.code !== 0) {
      return { data: null, error: { message: r.message ?? "erreur SQL", code: undefined } };
    }
    try {
      return { data: r.stdout ? JSON.parse(r.stdout) : null, error: null };
    } catch {
      return { data: null, error: { message: `réponse illisible : ${r.stdout.slice(0, 120)}` } };
    }
  };

  const builder = (table, mode) => {
    let filtres = [];
    let sel = "*";
    let opts = {};
    let payload = null;
    let single = false;

    const api = {
      select(cols, options) {
        sel = colonnes(cols);
        opts = options ?? {};
        return api;
      },
      insert(obj) {
        payload = obj;
        mode.op = "insert";
        return api;
      },
      update(obj) {
        payload = obj;
        mode.op = "update";
        return api;
      },
      upsert(obj) {
        payload = obj;
        mode.op = "upsert";
        return api;
      },
      delete() {
        mode.op = "delete";
        return api;
      },
      eq(col, val) {
        filtres.push([col, val]);
        return api;
      },
      in(col, vals) {
        filtres.push([`${col} in (${(vals ?? []).map(literal).join(", ")})`]);
        return api;
      },
      limit(n) {
        mode.limite = n;
        return api;
      },
      order(col, opts) {
        mode.ordre = `${col} ${opts?.ascending === false ? "desc" : "asc"}`;
        return api;
      },
      single() {
        single = true;
        return api;
      },
      then(resolve) {
        const where = whereClause(filtres);
        const suffix = [
          mode.ordre ? ` order by ${mode.ordre}` : "",
          mode.limite ? ` limit ${Number(mode.limite)}` : "",
        ].join("");
        let sql = "";
        if (mode.op === "insert") {
          const rows = Array.isArray(payload) ? payload : [payload];
          const cols = Object.keys(rows[0] ?? {});
          const values = rows
            .map((r) => `(${cols.map((c) => literal(r[c])).join(", ")})`)
            .join(", ");
          sql = `insert into public.${table} (${cols.join(", ")}) values ${values} returning *`;
        } else if (mode.op === "update") {
          const sets = Object.entries(payload ?? {}).map(([c, v]) => `${c} = ${literal(v)}`).join(", ");
          sql = `update public.${table} set ${sets}${where} returning *`;
        } else if (mode.op === "upsert") {
          const rows = Array.isArray(payload) ? payload : [payload];
          const cols = Object.keys(rows[0] ?? {});
          const values = rows
            .map((r) => `(${cols.map((c) => literal(r[c])).join(", ")})`)
            .join(", ");
          const conflict = cols[0] ?? "id";
          const sets = cols
            .slice(1)
            .map((c) => `${c} = excluded.${c}`)
            .join(", ");
          sql = `insert into public.${table} (${cols.join(", ")}) values ${values}
                 on conflict (${conflict}) do update set ${sets || `id = excluded.id`}
                 returning *`;
        } else if (mode.op === "delete") {
          sql = `delete from public.${table}${where} returning *`;
        } else {
          if (opts.head && opts.count) {
            sql = `select count(*)::int as count from public.${table}${where}`;
            const r = exec(sql);
            if (r.code !== 0) return resolve({ data: null, error: { message: r.message } });
            return resolve({ data: null, count: Number(r.stdout), error: null });
          }
          sql = `select ${sel} from public.${table}${where}${suffix}`;
        }

        // Les lignes sont renvoyées en JSON (comme PostgREST) : CTE data-modifying
        // pour les INSERT/UPDATE/DELETE, simple agrégation pour les SELECT.
        const r = exec(`with r as (${sql}) select coalesce(json_agg(r), '[]'::json) from r`);
        if (r.code !== 0) {
          return resolve({ data: null, error: { message: r.message ?? "erreur SQL" } });
        }
        let data = null;
        try {
          data = r.stdout ? JSON.parse(r.stdout) : [];
        } catch {
          data = null;
        }
        if (mode.op === "select" && data && !Array.isArray(data)) data = [data];
        if (single) {
          if (!data || data.length === 0) {
            return resolve({ data: null, error: { message: "JSON object requested, multiple (or no) rows returned" } });
          }
          if (data.length > 1) {
            return resolve({ data: null, error: { message: "JSON object requested, multiple (or no) rows returned" } });
          }
          return resolve({ data: data[0], error: null });
        }
        return resolve({ data, error: null });
      },
    };
    return api;
  };

  const cacheFonctions = new Map();
  const signatureFonction = (fn) => {
    if (cacheFonctions.has(fn)) return cacheFonctions.get(fn);
    const r = psqlAdmin(
      `select p.proretset::text asretset, pg_get_function_identity_arguments(p.oid) as args
         from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname = ${literal(fn)}`,
    );
    if (r.code !== 0 || !r.stdout) {
      cacheFonctions.set(fn, null);
      return null;
    }
    const lignes = r.stdout.split("\n").filter(Boolean);
    if (!lignes.length) {
      cacheFonctions.set(fn, null);
      return null;
    }
    const parts = lignes[0].split("|");
    const info = {
      retourneSet: ["t", "true"].includes(String(parts[0]).trim().toLowerCase()),
      args: parts.slice(1).join("|").trim(),
    };
    cacheFonctions.set(fn, info);
    return info;
  };

  return {
    from: (table) => builder(table, { op: "select" }),
    rpc: async (fn, args = {}) => {
      const info = signatureFonction(fn);
      if (!info) {
        // PostgREST renvoie PGRST202 quand la fonction n'existe pas sur la base.
        return {
          data: null,
          error: {
            message: `Could not find the function public.${fn} in the schema cache`,
            code: "PGRST202",
          },
        };
      }
      const params = Object.entries(args ?? {});
      const argsSql = params.map(([, v]) => literal(v)).join(", ");
      const sql = info.retourneSet
        ? `select coalesce(json_agg(t), '[]'::json) from public.${fn}(${argsSql}) t`
        : `select public.${fn}(${argsSql}) as result`;
      const r = exec(sql);
      if (r.code !== 0) {
        return { data: null, error: { message: r.message ?? "erreur SQL" } };
      }
      let data = null;
      try {
        data = r.stdout ? JSON.parse(r.stdout) : null;
      } catch {
        data = r.stdout || null;
      }
      return { data, error: null };
    },
    auth: {
      // Même forme que `@supabase/supabase-js` : { data: { session }, error }.
      getSession: async () => ({
        data: { session: { user: { id: userId, email } } },
        error: null,
      }),
      signInWithPassword: async () => ({ data: null, error: { message: "non supporté en local" } }),
    },
  };
}

/* ------------------------------------------------------------- fixtures --- */

/** Crée établissement + utilisateurs + profils (manager + employé) en local. */
export function creerFixtures({ prefixe = "auto-d" } = {}) {
  const etabId = randomUUID();
  const managerId = randomUUID();
  const employeId = randomUUID();
  const r = psqlAdmin(`
    begin;
    insert into public.establishments (id, name, slug, plan)
      values ('${etabId}', 'Garage Test AUTO D', '${prefixe}-garage', 'standard');
    -- Le trigger « handle_new_auth_user » (migration 0006) crée le profil :
    -- on insère donc via auth.users, puis on le met à jour.
    insert into auth.users (id, email) values ('${managerId}', '${prefixe}-manager@test.local');
    insert into auth.users (id, email) values ('${employeId}', '${prefixe}-employee@test.local');
    update public.profiles
       set full_name = 'Manager Test', establishment_id = '${etabId}', role = 'manager',
           is_active = true, must_change_password = false
     where id = '${managerId}';
    update public.profiles
       set full_name = 'Employé Test', establishment_id = '${etabId}', role = 'employee',
           is_active = true, must_change_password = false
     where id = '${employeId}';
    commit;
  `);
  if (r.code !== 0) throw new Error(`création des fixtures : ${r.message ?? r.stderr}`);
  return { etabId, managerId, employeId };
}

/** Supprime les fixtures de test (nettoyage). */
export function nettoyerFixtures({ etabId, managerId, employeId }) {
  return psqlAdmin(`
    delete from public.audit_log where establishment_id = ${literal(etabId)};
    delete from public.payments where establishment_id = ${literal(etabId)};
    delete from public.sale_items where establishment_id = ${literal(etabId)};
    delete from public.stock_movements where establishment_id = ${literal(etabId)};
    delete from public.sales where establishment_id = ${literal(etabId)};
    delete from public.products where establishment_id = ${literal(etabId)};
    delete from public.profiles where id in (${literal(managerId)}, ${literal(employeId)});
    delete from auth.users where id in (${literal(managerId)}, ${literal(employeId)});
    delete from public.establishments where id = ${literal(etabId)};
  `);
}
