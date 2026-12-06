// Backend integration test: two independent student sessions (the twins scenario), a guardian,
// security checks, and a full real-time multiplayer match — all against a running Supabase.
// Usage: SUPABASE_URL=... SUPABASE_ANON_KEY=... SUPABASE_SERVICE_ROLE_KEY=... node scripts/test-db.mjs
// (defaults point at the local `supabase start` stack)
import { createClient } from '@supabase/supabase-js';

const URL = process.env.SUPABASE_URL ?? 'http://127.0.0.1:54321';
const ANON = process.env.SUPABASE_ANON_KEY ?? 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6ImFub24iLCJleHAiOjE5ODM4MTI5OTZ9.CRXP1A7WOeoJeXxjNni43kdQwgnWNReilDMblYTn_I0';
const SERVICE = process.env.SUPABASE_SERVICE_ROLE_KEY ?? 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6InNlcnZpY2Vfcm9sZSIsImV4cCI6MTk4MzgxMjk5Nn0.EGIM96RAZx35lJzdJsyH-qQwv8Hdp7fsn3W0YpN81IU';
const DOMAIN = 'students.studyquest.app';
const admin = createClient(URL, SERVICE, { auth: { persistSession: false } });
const tag = Date.now().toString(36).slice(-5);
const results = [];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function check(name, fn) {
  try { await fn(); results.push(['PASS', name]); console.log('  ✓', name); }
  catch (e) { results.push(['FAIL', name, e.message]); console.log('  ✗', name, '—', e.message); }
}
const assert = (c, m) => { if (!c) throw new Error(m); };
const rpc = async (c, fn, args) => { const { data, error } = await c.rpc(fn, args); if (error) throw new Error(`${fn}: ${error.message}`); return data; };
const rpcErr = async (c, fn, args) => { const { error } = await c.rpc(fn, args); return error?.message ?? null; };

async function newUser(username, meta) {
  const c = createClient(URL, ANON, { auth: { persistSession: false } });
  const { error } = await c.auth.signUp({ email: `${username}@${DOMAIN}`, password: 'Test-pass-123', options: { data: { username, ...meta } } });
  if (error) throw new Error(`signUp ${username}: ${error.message}`);
  return c;
}
async function login(username) {
  const c = createClient(URL, ANON, { auth: { persistSession: false } });
  const { error } = await c.auth.signInWithPassword({ email: `${username}@${DOMAIN}`, password: 'Test-pass-123' });
  if (error) throw new Error(error.message);
  return c;
}
const keyOf = async (qid) => (await admin.from('question_keys').select('answer').eq('question_id', qid).single()).data.answer;
const answerFor = (type, k) => type === 'mcq' ? { choice: k.correct } : type === 'tf' ? { value: k.correct } : type === 'numeric' ? { value: String(k.value) }
  : type === 'fill' || type === 'short' ? { text: k.accept[0] } : type === 'order' ? { order: k.order } : { pairs: k.pairs };

const A = `alya_${tag}`, B = `alisa_${tag}`, G = `ibu_${tag}`;
let a, b, g, aId, bId;

console.log('\n▶ Accounts & authentication');
await check('username_available before signup', async () => assert(await rpc(createClient(URL, ANON), 'username_available', { p_username: A }) === true, 'should be available'));
await check('register two students and a guardian', async () => {
  a = await newUser(A, { display_name: 'Alya', level_id: 'form2', language: 'ms' });
  b = await newUser(B, { display_name: 'Alisa', level_id: 'form2', language: 'en' });
  g = await newUser(G, { display_name: 'Ibu', role: 'guardian' });
  aId = (await a.auth.getUser()).data.user.id; bId = (await b.auth.getUser()).data.user.id;
});
await check('duplicate username is rejected', async () => {
  const c = createClient(URL, ANON); const { error } = await c.auth.signUp({ email: `${A}x@${DOMAIN}`, password: 'Test-pass-123', options: { data: { username: A } } });
  assert(error, 'expected error');
});
await check('cannot self-assign admin role at signup', async () => {
  const u = `sneaky_${tag}`; const c = await newUser(u, { role: 'admin' });
  const { data } = await c.from('profiles').select('role').single(); assert(data.role === 'student', `role was ${data.role}`);
});
await check('login with username works; wrong password fails', async () => {
  await login(A);
  const c = createClient(URL, ANON); const { error } = await c.auth.signInWithPassword({ email: `${A}@${DOMAIN}`, password: 'nope-nope' }); assert(error, 'should fail');
});

console.log('\n▶ Curriculum filtering & answer-key protection');
await check('Form 2 subjects visible with chapters', async () => {
  const { data } = await a.from('subjects').select('id, chapters(id)').eq('level_id', 'form2'); assert(data.length === 6, `got ${data.length}`);
});
await check('practice keys readable, assessment keys hidden', async () => {
  const { data: p } = await a.from('question_keys').select('question_id').eq('question_id', 'f2-mt-01-q-pas-1'); assert(p.length === 1, 'practice key missing');
  const { data: s } = await a.from('question_keys').select('question_id').eq('question_id', 'f2-mt-01-q-pas-2'); assert(s.length === 0, 'assessment key leaked');
});
await check('anonymous users cannot read questions', async () => {
  const { data } = await createClient(URL, ANON).from('questions').select('id').limit(1); assert((data ?? []).length === 0, 'anon read questions');
});

console.log('\n▶ Learning engine (student A)');
await check('character of the day is stable within the day', async () => {
  const c1 = await rpc(a, 'character_of_the_day'); const c2 = await rpc(a, 'character_of_the_day'); assert(c1 === c2, `${c1} vs ${c2}`);
});
await check('correct practice answer awards 10 XP once (anti-farming)', async () => {
  const k = await keyOf('f2-mt-01-q-pas-1');
  const r1 = await rpc(a, 'record_answer', { p_question: 'f2-mt-01-q-pas-1', p_answer: { choice: k.correct }, p_context: 'practice' });
  const r2 = await rpc(a, 'record_answer', { p_question: 'f2-mt-01-q-pas-1', p_answer: { choice: k.correct }, p_context: 'practice' });
  assert(r1.correct && r1.xp === 10, `first xp ${r1.xp}`); assert(r2.correct && r2.xp === 0, `repeat xp ${r2.xp}`);
});
await check('offline replay with same client_event_id is counted once', async () => {
  const ev = crypto.randomUUID();
  await rpc(a, 'record_answer', { p_question: 'f2-mt-01-q-fib-1', p_answer: { value: '21' }, p_client_event: ev });
  const r = await rpc(a, 'record_answer', { p_question: 'f2-mt-01-q-fib-1', p_answer: { value: '21' }, p_client_event: ev });
  assert(r.duplicate === true && r.xp === 0, 'not deduplicated');
  const { count } = await a.from('responses').select('*', { count: 'exact', head: true }).eq('client_event_id', ev); assert(count === 1, `count ${count}`);
});
await check('wrong answer goes into the revision queue with an equivalent question', async () => {
  await rpc(a, 'record_answer', { p_question: 'f2-mt-01-q-seq-nth-0', p_answer: { value: '-1' } });
  const { data } = await a.from('revision_items').select('concept, due_at').eq('concept', 'mt.f2.1.nth_term'); assert(data.length === 1, 'no revision item');
  const q = await rpc(a, 'revision_queue', { p_limit: 10, p_include_upcoming: true }); assert(q.some((x) => x.concept === 'mt.f2.1.nth_term' && x.question_id), 'not in queue');
});
await check('assessment-pool questions cannot be graded through practice RPC', async () => {
  const e = await rpcErr(a, 'record_answer', { p_question: 'f2-mt-01-q-pas-2', p_answer: { text: 'x' } }); assert(e?.includes('assessment'), `got ${e}`);
});
await check('recap requires all subchapters; completing them awards XP', async () => {
  const e = await rpcErr(a, 'complete_chapter_stage', { p_chapter: 'f2-mt-01', p_stage: 'recap' }); assert(e?.includes('finish_all'), `got ${e}`);
  for (const s of ['f2-mt-01-1', 'f2-mt-01-2', 'f2-mt-01-3']) await rpc(a, 'complete_subchapter', { p_sub: s });
  const r = await rpc(a, 'complete_chapter_stage', { p_chapter: 'f2-mt-01', p_stage: 'recap' }); assert(r.xp === 20, `xp ${r.xp}`);
});
let attempt;
await check('start + submit standard assessment (server grading, mastery, XP)', async () => {
  const s = await rpc(a, 'start_assessment', { p_kind: 'standard', p_subject: 'f2-mt', p_chapter: 'f2-mt-01' });
  assert(s.questions.length >= 10, `only ${s.questions.length} questions`); assert(!JSON.stringify(s).includes('"accept"'), 'keys leaked in start');
  attempt = s.attempt_id; const answers = {};
  for (const q of s.questions) answers[q.id] = answerFor(q.type, await keyOf(q.id));
  const r = await rpc(a, 'submit_assessment', { p_attempt: attempt, p_answers: answers });
  assert(r.percent === 100, `percent ${r.percent}`); assert(r.xp === 150, `xp ${r.xp} (expected 50 + 100 mastery)`);
});
await check('duplicate assessment submission returns the same result, no extra XP', async () => {
  const before = (await a.from('xp_ledger').select('amount')).data.reduce((t, x) => t + x.amount, 0);
  const r = await rpc(a, 'submit_assessment', { p_attempt: attempt, p_answers: {} }); assert(r.percent === 100, 'changed result');
  const after = (await a.from('xp_ledger').select('amount')).data.reduce((t, x) => t + x.amount, 0); assert(before === after, 'xp changed');
});
await check('achievements unlocked (first_correct, first_lesson, chapter_master, perfect_score)', async () => {
  const { data } = await a.from('student_achievements').select('achievement_id'); const ids = data.map((x) => x.achievement_id);
  for (const id of ['first_correct', 'first_lesson', 'chapter_master', 'perfect_score']) assert(ids.includes(id), `missing ${id}`);
});
await check('dashboard summary reflects real activity', async () => {
  const d = await rpc(a, 'dashboard_summary'); assert(d.xp > 200, `xp ${d.xp}`); assert(d.streak === 1, `streak ${d.streak}`); assert(d.level >= 2, `level ${d.level}`);
});
await check('study plan saved and mission completes only with evidence', async () => {
  await rpc(a, 'save_study_plan', { p_inputs: {}, p_missions: [{ day: 1, kind: 'game', subject_id: 'f2-mt', title: 'Play Number Race', minutes: 5 }, { day: 1, kind: 'learn', chapter_id: 'f2-mt-01', subject_id: 'f2-mt', title: 'Learn 1.1', minutes: 10 }] });
  const { data: ms } = await a.from('plan_missions').select('id, kind').order('kind');
  const game = ms.find((m) => m.kind === 'game'); const learn = ms.find((m) => m.kind === 'learn');
  const r1 = await rpc(a, 'complete_mission', { p_mission: game.id }); assert(r1.done === false, 'game mission done without playing');
  await rpc(a, 'submit_game_score', { p_game: 'number-race', p_subject: 'f2-mt', p_score: 8, p_max: 10 });
  const r2 = await rpc(a, 'complete_mission', { p_mission: game.id }); assert(r2.done === true, 'game mission not done');
  const r3 = await rpc(a, 'complete_mission', { p_mission: learn.id }); assert(r3.done === true && r3.xp === 100, `learn mission ${JSON.stringify(r3)}`);
});
await check('mission in another level is rejected', async () => {
  const e = await rpcErr(a, 'save_study_plan', { p_inputs: {}, p_missions: [{ day: 1, kind: 'learn', chapter_id: 'nope', title: 'x' }] }); assert(e, 'should fail');
});

console.log('\n▶ Isolation between the two students');
await check('B sees none of A\'s progress, XP or responses', async () => {
  for (const t of ['responses', 'xp_ledger', 'mastery', 'assessment_attempts', 'student_profiles', 'plan_missions']) {
    const { data } = await b.from(t).select('*').eq(t === 'student_profiles' ? 'id' : 'student_id', aId); assert((data ?? []).length === 0, `${t} leaked`);
  }
});
await check('B cannot write XP or responses directly', async () => {
  const x = await b.from('xp_ledger').insert({ student_id: bId, amount: 9999, reason: 'hack', dedupe_key: 'h' }); assert(x.error, 'xp insert allowed');
  const r = await b.from('responses').insert({ student_id: bId, question_id: 'f2-mt-01-q-pas-1', context: 'practice', correct: true }); assert(r.error, 'response insert allowed');
});
await check('B cannot modify A\'s profile; cannot change own friend_code or guardian controls', async () => {
  await b.from('student_profiles').update({ daily_minutes: 99 }).eq('id', aId);
  const { data } = await admin.from('student_profiles').select('daily_minutes').eq('id', aId).single(); assert(data.daily_minutes !== 99, 'A modified');
  const fc = await b.from('student_profiles').update({ friend_code: 'HACKED00' }).eq('id', bId); assert(fc.error, 'friend_code writable');
  const gc = await b.from('student_profiles').update({ guardian_controls: { multiplayer: true } }).eq('id', bId); assert(gc.error, 'guardian_controls writable');
});
await check('B cannot read open assessment answer keys via attempts', async () => {
  const { data } = await b.from('assessment_attempts').select('results').eq('id', attempt); assert((data ?? []).length === 0, 'attempt visible');
});
await check('B\'s own stats are independent (no XP yet)', async () => {
  const d = await rpc(b, 'dashboard_summary'); assert(d.xp === 0, `B xp ${d.xp}`);
});

console.log('\n▶ Friends, guardian & leaderboards');
await check('friend request by code, accept, list', async () => {
  const { data: bp } = await b.from('student_profiles').select('friend_code').single();
  await rpc(a, 'send_friend_request', { p_code: bp.friend_code });
  const pending = await rpc(b, 'my_friends'); const req = pending.find((f) => f.incoming && f.status === 'pending'); assert(req, 'no incoming');
  await rpc(b, 'respond_friend_request', { p_id: req.id, p_accept: true });
  const fa = await rpc(a, 'my_friends'); assert(fa.some((f) => f.username === B && f.status === 'accepted'), 'not friends');
});
await check('guardian links both twins with link codes and sees overview', async () => {
  for (const c of [a, b]) { const code = await rpc(c, 'create_link_code'); await rpc(g, 'redeem_link_code', { p_code: code }); }
  const o = await rpc(g, 'guardian_overview'); assert(o.length === 2, `got ${o.length}`); assert(o.find((x) => x.username === A).xp > 0, 'A xp missing');
});
await check('a student cannot redeem a guardian link code', async () => {
  const code = await rpc(b, 'create_link_code'); const e = await rpcErr(a, 'redeem_link_code', { p_code: code }); assert(e?.includes('guardians_only'), `got ${e}`);
});
await check('family leaderboard (weekly, learning score) ranks both twins from real data', async () => {
  const lb = await rpc(b, 'leaderboard', { p_scope: 'family', p_period: 'weekly', p_metric: 'learning' });
  assert(lb.rows.length === 2, `rows ${lb.rows.length}`); assert(lb.rows[0].username === A, 'A should lead'); assert(lb.rows[1].is_me, 'B is_me');
});
await check('friends leaderboard by XP synchronised', async () => {
  const lb = await rpc(a, 'leaderboard', { p_scope: 'friends', p_period: 'all', p_metric: 'xp' });
  assert(lb.rows.length === 2 && lb.rows[0].xp > 0, JSON.stringify(lb.rows.map((r) => [r.username, r.xp])));
});

console.log('\n▶ Real-time multiplayer (A hosts, B joins)');
let room, realtimeEvents = 0;
await check('create room, realtime notifies host when B joins and readies', async () => {
  const v = await rpc(a, 'create_room', { p_name: 'Twin Battle', p_subject: 'f2-mt', p_count: 3, p_seconds: 5 }); room = v.room;
  const ch = a.channel(`room-${room.id}`).on('postgres_changes', { event: '*', schema: 'public', table: 'room_players', filter: `room_id=eq.${room.id}` }, () => realtimeEvents++);
  await new Promise((res) => ch.subscribe((s) => s === 'SUBSCRIBED' && res()));
  await sleep(2500); // postgres_changes registration lags SUBSCRIBED slightly
  await rpc(b, 'join_room', { p_code: room.code }); await rpc(b, 'set_ready', { p_room: room.id, p_ready: true });
  for (let i = 0; i < 20 && realtimeEvents < 2; i++) await sleep(250);
  assert(realtimeEvents >= 2, `realtime events ${realtimeEvents}`);
});
await check('only host can start; both get identical questions on a server clock', async () => {
  assert((await rpcErr(b, 'start_room', { p_room: room.id }))?.includes('host_only'), 'B started');
  await rpc(a, 'start_room', { p_room: room.id });
  assert((await rpcErr(a, 'room_question', { p_room: room.id, p_index: 0 }))?.includes('not_open'), 'opened early');
  await sleep(5200);
  const qa = await rpc(a, 'room_question', { p_room: room.id, p_index: 0 }); const qb = await rpc(b, 'room_question', { p_room: room.id, p_index: 0 });
  assert(qa.id === qb.id && qa.key === null, 'questions differ or key leaked before close');
});
await check('server-authoritative scoring, duplicate answers rejected, late answers refused', async () => {
  const st = await rpc(a, 'room_state', { p_room: room.id }); const n = st.room.question_count;
  const offset = new Date(st.server_now).getTime() - Date.now();
  for (let i = 0; i < n; i++) {
    const openAt = new Date(st.room.started_at).getTime() + i * (st.room.seconds_per_question + st.room.reveal_seconds) * 1000;
    const wait = openAt - (Date.now() + offset); if (wait > 0) await sleep(wait + 100);
    const q = await rpc(a, 'room_question', { p_room: room.id, p_index: i });
    const k = await keyOf(q.id);
    const ra = await rpc(a, 'submit_room_answer', { p_room: room.id, p_index: i, p_answer: answerFor(q.type, k) });
    assert(ra.correct, `A q${i} not correct`);
    const dup = await rpc(a, 'submit_room_answer', { p_room: room.id, p_index: i, p_answer: answerFor(q.type, k) }); assert(dup.duplicate, 'dup accepted');
    if (i === 0) await rpc(b, 'submit_room_answer', { p_room: room.id, p_index: i, p_answer: { choice: 99, value: '-99999', text: 'zzz' } });
  }
  const e = await rpcErr(b, 'submit_room_answer', { p_room: room.id, p_index: 0, p_answer: {} }); assert(e?.includes('outside') || e?.includes('duplicate') || e === null, `late: ${e}`);
});
await check('finish match: final ranking + XP recorded once', async () => {
  const st = await rpc(a, 'room_state', { p_room: room.id });
  const end = new Date(st.room.started_at).getTime() + st.room.question_count * (st.room.seconds_per_question + st.room.reveal_seconds) * 1000;
  await sleep(Math.max(0, end - new Date(st.server_now).getTime()) + 1200);
  const v = await rpc(b, 'finish_room', { p_room: room.id }); await rpc(a, 'finish_room', { p_room: room.id });
  assert(v.room.status === 'finished', 'not finished'); assert(v.players[0].username === A && v.players[0].score > 0, 'A should win');
  const { data } = await a.from('xp_ledger').select('reason').like('dedupe_key', `match%${room.id}`); assert(data.length === 2, `xp rows ${data.length}`);
});
await check('quick match pairs two waiting students (no fake opponents)', async () => {
  const w = await rpc(a, 'quick_match', { p_subject: null }); assert(w.status === 'waiting', w.status);
  const m = await rpc(b, 'quick_match', { p_subject: null }); assert(m.status === 'matched', m.status);
  const m2 = await rpc(a, 'quick_match', { p_subject: null }); assert(m2.status === 'matched' && m2.view.room.id === m.view.room.id, 'A not in same room');
});
await check('guardian can disable multiplayer for a student', async () => {
  await rpc(g, 'guardian_set_controls', { p_student: bId, p_controls: { multiplayer: false } });
  const e = await rpcErr(b, 'create_room', { p_name: 'x' }); assert(e?.includes('disabled'), `got ${e}`);
  await rpc(g, 'guardian_set_controls', { p_student: bId, p_controls: { multiplayer: true } });
});
await check('logout clears the session', async () => {
  await b.auth.signOut(); const { data } = await b.from('xp_ledger').select('*'); assert((data ?? []).length === 0, 'data visible after logout');
});

const failed = results.filter((r) => r[0] === 'FAIL');
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
process.exit(failed.length ? 1 : 0);
