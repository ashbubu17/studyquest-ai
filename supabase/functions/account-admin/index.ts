// Guardian-assisted password recovery. Students sign in with usernames (no email), so a linked
// guardian — or an administrator — sets a new password. Uses the service role server-side only.
import { adminSetPassword, asService, getUser, jwtOf } from '../_shared/rest.ts';

const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type' };
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  try {
    const who = await getUser(jwtOf(req));
    if (!who) return json({ error: 'Please log in.' }, 401);
    const { action, student_id, new_password } = await req.json();
    if (action !== 'reset_password') return json({ error: 'Unknown action' }, 400);
    if (typeof student_id !== 'string' || !UUID.test(student_id)) return json({ error: 'Invalid student.' }, 400);
    if (typeof new_password !== 'string' || new_password.length < 8 || new_password.length > 72) return json({ error: 'Password must be 8–72 characters.' }, 400);

    const admin = asService();
    const me = await admin.one<{ role: string }>('profiles', `select=role&id=eq.${who.id}`);
    const link = await admin.one('guardian_links', `select=student_id&guardian_id=eq.${who.id}&student_id=eq.${student_id}`);
    if (me?.role !== 'admin' && !link) return json({ error: 'You can only reset passwords for students linked to you.' }, 403);

    const err = await adminSetPassword(student_id, new_password);
    if (err) return json({ error: err }, 400);
    await admin.insert('notifications', { user_id: student_id, kind: 'password_reset', payload: { by: me?.role === 'admin' ? 'administrator' : 'guardian' } });
    return json({ ok: true });
  } catch (e) {
    return json({ error: (e as Error).message }, 500);
  }
});
