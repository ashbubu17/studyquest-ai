// Tiny dependency-free Supabase REST client for Edge Functions (no npm download at boot → faster cold starts,
// and works in locked-down networks). Uses PostgREST and GoTrue HTTP APIs directly.
const URL_ = Deno.env.get('SUPABASE_URL')!;
const ANON = Deno.env.get('SUPABASE_ANON_KEY')!;
const SERVICE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';

export interface Rest {
  /** GET /rest/v1/<table>?<query>; returns rows. `single` returns the first row or null. */
  select<T = Record<string, unknown>>(table: string, query: string): Promise<T[]>;
  one<T = Record<string, unknown>>(table: string, query: string): Promise<T | null>;
  insert(table: string, row: Record<string, unknown>): Promise<void>;
  rpc<T = unknown>(fn: string, args?: Record<string, unknown>): Promise<T>;
}

function client(bearer: string, apikey: string): Rest {
  const h = { apikey, Authorization: `Bearer ${bearer}`, 'Content-Type': 'application/json' };
  const must = async (r: Response) => { if (!r.ok) throw new Error(`${r.status} ${(await r.text()).slice(0, 200)}`); return r; };
  return {
    async select(table, query) { return (await must(await fetch(`${URL_}/rest/v1/${table}?${query}`, { headers: h }))).json(); },
    async one(table, query) { const rows = await this.select(table, `${query}&limit=1`); return (rows[0] ?? null) as never; },
    async insert(table, row) { await must(await fetch(`${URL_}/rest/v1/${table}`, { method: 'POST', headers: { ...h, Prefer: 'return=minimal' }, body: JSON.stringify(row) })); },
    async rpc(fn, args = {}) { return (await must(await fetch(`${URL_}/rest/v1/rpc/${fn}`, { method: 'POST', headers: h, body: JSON.stringify(args) }))).json(); },
  };
}

/** Acts as the calling user: RLS and per-user limits apply. */
export const asUser = (jwt: string) => client(jwt, ANON);
/** Service role — server-side only, never sent to the browser. */
export const asService = () => client(SERVICE, SERVICE);

export async function getUser(jwt: string): Promise<{ id: string } | null> {
  const r = await fetch(`${URL_}/auth/v1/user`, { headers: { apikey: ANON, Authorization: `Bearer ${jwt}` } });
  return r.ok ? await r.json() : null;
}
export async function adminSetPassword(userId: string, password: string): Promise<string | null> {
  const r = await fetch(`${URL_}/auth/v1/admin/users/${encodeURIComponent(userId)}`, {
    method: 'PUT', headers: { apikey: SERVICE, Authorization: `Bearer ${SERVICE}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ password }),
  });
  return r.ok ? null : (await r.json().catch(() => ({}))).msg ?? `HTTP ${r.status}`;
}
export const jwtOf = (req: Request) => (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
