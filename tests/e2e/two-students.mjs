// End-to-end browser test: two independent student sessions (separate browser contexts = separate storage,
// like two phones) using the real built app against the real local Supabase backend.
// Usage: npm run build && npm run test:e2e   (needs `supabase start` running and `vite preview` free on :4173)
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { createClient } from '@supabase/supabase-js';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const BASE = process.env.E2E_BASE ?? 'http://127.0.0.1:4173';
const SB = process.env.SUPABASE_URL ?? 'http://127.0.0.1:54321';
const SERVICE = process.env.SUPABASE_SERVICE_ROLE_KEY ?? 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6InNlcnZpY2Vfcm9sZSIsImV4cCI6MTk4MzgxMjk5Nn0.EGIM96RAZx35lJzdJsyH-qQwv8Hdp7fsn3W0YpN81IU';
const admin = createClient(SB, SERVICE, { auth: { persistSession: false } });
const tag = Date.now().toString(36).slice(-5);
const A = { username: `e2e_alya_${tag}`, nick: 'Alya', pw: 'Alya-pass-123' };
const B = { username: `e2e_alisa_${tag}`, nick: 'Alisa', pw: 'Alisa-pass-123' };
const results = []; const consoleErrors = []; const pages = {};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function step(name, fn) {
  const t = Date.now();
  try { await fn(); results.push(['PASS', name]); console.log(`  ✓ ${name} (${Date.now() - t} ms)`); }
  catch (e) {
    results.push(['FAIL', name, e.message.split('\n')[0]]); console.log(`  ✗ ${name} — ${e.message.split('\n')[0]}`);
    const dir = process.env.E2E_SHOTS; const n = results.length;
    if (dir) (await import('node:fs')).writeFileSync(`${dir}/fail-${n}.log`, e.stack ?? e.message);
    if (dir) for (const [k, p] of Object.entries(pages)) await p.screenshot({ path: `${dir}/fail-${n}-${k}.png` }).catch(() => {});
  }
}
const assert = (c, m) => { if (!c) throw new Error(m); };
/** True only if the element exists right now and is enabled (never waits for it to appear). */
const enabled = async (loc) => {
  await loc.page().waitForTimeout(350);                       // let exit/enter animations settle
  const n = await loc.count();
  for (let i = 0; i < n; i++) if (await loc.nth(i).isVisible() && await loc.nth(i).isEnabled().catch(() => false)) return true;
  return false;
};
const uid = async (username) => (await admin.from('profiles').select('id').eq('username', username).single()).data?.id;

/** Answer whatever question is on screen (inside an optional container). */
async function answerAny(page, scope = 'body') {
  const root = page.locator(scope).last();
  const o = { timeout: 3000 };
  try {
    const input = root.locator('[data-answer="input"]:enabled');
    if (await input.count()) { await input.first().fill('1', o); return; }
    const order = root.locator('[data-answer="order-item"]:enabled');
    if (await order.count()) { for (let i = 0; i < 12 && (await order.count()); i++) await order.first().click(o); return; }
    const left = root.locator('[data-answer="match-left"]:enabled');
    if (await left.count()) { const n = await left.count(); for (let i = 0; i < n; i++) { await left.nth(i).click(o); await root.locator('[data-answer="match-right"]:enabled').first().click(o); } return; }
    const opt = root.locator('[data-answer="option"]:enabled');
    if (await opt.count()) await opt.first().click(o);
  } catch { /* the question changed under us (timer / animation) — the caller moves on */ }
}

async function register(page, u, lang = 'ms') {
  await page.goto(`${BASE}/register`);
  await page.getByLabel('Nickname (shown to friends)').fill(u.nick);
  await page.getByLabel('Username (for logging in)').fill(u.username);
  await page.getByText('✔ Available').waitFor({ timeout: 10_000 });
  await page.getByLabel('Password (min 8 characters)').fill(u.pw);
  await page.getByLabel('Confirm password').fill(u.pw);
  await page.getByLabel('Education level').selectOption('form2');
  await page.getByRole('button', { name: '13 – 17' }).click();
  if (lang === 'en') await page.getByRole('button', { name: 'English', exact: true }).click();
  await page.getByRole('button', { name: 'Create account' }).click();
  await page.waitForURL(/\/onboarding/, { timeout: 20_000 });
}

async function main() {
  console.log(`StudyQuest E2E — two students (${A.username}, ${B.username}) at ${BASE}`);
  const preview = process.env.E2E_BASE ? null : spawn('npx', ['vite', 'preview', '--host', '127.0.0.1', '--port', '4173', '--strictPort'], { stdio: 'ignore' });
  for (let i = 0; i < 40; i++) { try { if ((await fetch(BASE)).ok) break; } catch { /* starting */ } await sleep(500); }

  // Two windows act at once; stop Chromium from throttling the background one (each phone has its own screen).
  const browser = await chromium.launch({ args: ['--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows'] });
  const phone = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true };
  const ctxA = await browser.newContext(phone); const ctxB = await browser.newContext(phone);
  const pa = await ctxA.newPage(); const pb = await ctxB.newPage();
  pages.A = pa; pages.B = pb;
  for (const [n, p] of [['A', pa], ['B', pb]]) p.on('pageerror', (e) => consoleErrors.push(`${n}: ${e.message}`));

  await step('Welcome screen renders with characters and no fake data', async () => {
    await pa.goto(BASE); await pa.getByRole('link', { name: 'Create account' }).waitFor();
    assert(await pa.getByText('Tung Tung Tung Sahur').count(), 'characters missing');
  });

  await step('Student A registers (username + password, no email asked)', async () => {
    await register(pa, A, 'en');
    assert(!(await pa.locator('input[type=email]').count()), 'email field shown');
  });

  await step('Student A onboarding: intro → profile → goals → diagnostic (10 Qs) → 30-day plan', async () => {
    await pa.getByRole('button', { name: 'Skip intro' }).click();
    await pa.getByRole('button', { name: 'Next', exact: true }).click();
    await pa.getByRole('button', { name: 'Next: diagnostic check' }).click();
    await pa.getByRole('button', { name: /Matematik/ }).click();
    for (let i = 0; i < 10; i++) {
      await pa.getByText(new RegExp(`Question ${i + 1} of`)).waitFor({ timeout: 10_000 });
      await answerAny(pa, '.card');
      const btn = pa.getByRole('button', { name: i < 9 ? 'Next' : 'Finish', exact: true });
      if (await enabled(btn)) await btn.click(); else await pa.getByRole('button', { name: /I don't know/ }).click();
    }
    await pa.getByText('Diagnostic done!').waitFor({ timeout: 15_000 });
    await pa.getByRole('button', { name: 'Build my 30-day plan' }).click();
    await pa.getByRole('button', { name: 'Create plan & start' }).click();
    await pa.waitForURL(/\/home/, { timeout: 20_000 });
    await pa.getByText("Today's missions").waitFor();
    const id = await uid(A.username);
    const { count } = await admin.from('plan_missions').select('id', { count: 'exact', head: true }).eq('student_id', id);
    assert(count > 20, `expected a 30-day plan, got ${count} missions`);
    const { data: att } = await admin.from('assessment_attempts').select('kind, submitted_at').eq('student_id', id);
    assert(att?.some((a) => a.kind === 'diagnostic' && a.submitted_at), 'diagnostic not saved');
  });

  await step('Student B registers in a separate session and skips onboarding', async () => {
    await register(pb, B);
    await pb.getByRole('button', { name: 'Skip intro' }).click();
    await pb.getByRole('button', { name: 'Next', exact: true }).click();
    await pb.getByRole('button', { name: 'Next: diagnostic check' }).click();
    await pb.getByRole('button', { name: 'Skip the diagnostic for now' }).click();
    await pb.getByRole('button', { name: /Skip — I'll explore first/ }).click();
    await pb.waitForURL(/\/home/, { timeout: 15_000 });
    await pb.getByText(/No plan yet/).waitFor();
  });

  await step('Both sessions stay independent (each sees only their own name)', async () => {
    await pa.reload(); await pb.reload();
    await pa.getByRole('heading', { name: /Alya/ }).waitFor(); await pb.getByRole('heading', { name: /Alisa/ }).waitFor();
    assert(!(await pa.getByText('Alisa').count()), 'A sees B');
  });

  await step('Student A: chapter hub → intro stage → lesson cards with checkpoint', async () => {
    await pa.goto(`${BASE}/learn/f2-mt`); await pa.getByText('Pola dan Jujukan').first().click();
    await pa.getByRole('button', { name: /Chapter introduction/ }).click();
    await pa.getByRole('button', { name: /Got it/ }).click();
    await pa.goto(`${BASE}/lesson/f2-mt-01-1`);
    await pa.getByText(/\d+\/\d+/).first().waitFor();
    let sawCheck = false;
    for (let i = 0; i < 30; i++) {
      if (await pa.getByText('Quick check — can you answer this?').count()) {
        sawCheck = true;
        await answerAny(pa, 'article');
        const check = pa.getByRole('button', { name: 'Check', exact: true });
        if (await enabled(check)) await check.click();
        await sleep(300);
        // Wrong twice reveals the answer; "I Don't Know" always unlocks continue.
        if (await pa.getByRole('button', { name: /Answer to continue/ }).count()) {
          const idk = pa.getByRole('button', { name: /I Don't Know/ });
          if (await idk.count()) await idk.click();
        }
      }
      const finish = pa.getByRole('button', { name: /Finish 🎉/ });
      if (await enabled(finish)) { await finish.click(); break; }
      const next = pa.getByRole('button', { name: /Next ›/ });
      if (await enabled(next)) await next.click();
      await sleep(250);
    }
    assert(sawCheck, 'no checkpoint card encountered');
    await pa.getByText('Subchapter complete!').waitFor({ timeout: 10_000 });
    const { data } = await admin.from('lesson_progress').select('completed_at').eq('student_id', await uid(A.username)).eq('subchapter_id', 'f2-mt-01-1').single();
    assert(data?.completed_at, 'lesson completion not stored');
  });

  await step("Student A: adaptive practice incl. the \"I Don't Know\" guided flow", async () => {
    await pa.goto(`${BASE}/practice/f2-mt-01`);
    await pa.getByRole('button', { name: /I Don't Know/ }).click();
    await pa.getByText(/Let's learn it together/).waitFor();
    await pa.getByRole('button', { name: /Show me an example/ }).click();
    await pa.getByRole('button', { name: /Try an easier one/ }).click();
    if (await pa.getByRole('button', { name: 'Check', exact: true }).count()) { await answerAny(pa, '.card'); const c = pa.getByRole('button', { name: 'Check', exact: true }); if (await enabled(c)) await c.click(); }
    await pa.getByRole('button', { name: /Continue ›/ }).click();
    for (let i = 0; i < 14; i++) {
      const nx = pa.getByRole('button', { name: /Next ›|Continue ›|Show me an example|Try an easier one/ });
      if (await enabled(nx)) { await nx.locator('visible=true').first().click({ timeout: 5000 }).catch(() => {}); await sleep(300); continue; }
      await answerAny(pa, '.card');
      const c = pa.getByRole('button', { name: 'Check', exact: true });
      const idk = pa.getByRole('button', { name: /I Don't Know/ });
      if (await enabled(c)) await c.click(); else if (await enabled(idk)) await idk.click();
      await sleep(400);
    }
    const { data } = await admin.from('responses').select('context, idk').eq('student_id', await uid(A.username));
    assert(data.some((r) => r.idk), 'IDK response not recorded');
    assert(data.filter((r) => r.context === 'practice').length >= 3, `practice answers missing (${data.length})`);
  });

  await step('Student A: quick chapter test is graded by the server (no keys before submit)', async () => {
    await pa.goto(`${BASE}/assess/quick/f2-mt/f2-mt-01`);
    let sawKey = false;
    pa.on('response', async (r) => { if (r.url().includes('/rpc/start_assessment')) { const t = await r.text(); if (/"key"|"correct"/.test(t)) sawKey = true; } });
    await pa.getByRole('button', { name: 'Start', exact: true }).click();
    for (let i = 0; i < 5; i++) {
      await pa.getByText(new RegExp(`Q${i + 1}/`)).waitFor();
      await answerAny(pa, '.card');
      if (i < 4) await pa.getByRole('button', { name: 'Next ›' }).click();
    }
    await pa.getByRole('button', { name: 'Submit', exact: true }).first().click();
    await pa.getByRole('dialog').getByRole('button', { name: 'Submit' }).click();
    await pa.getByText('Review answers').waitFor({ timeout: 15_000 });
    assert(!sawKey, 'answer keys were sent before submission');
  });

  await step('Isolation: Student B sees zero activity; A’s dashboard shows real counts', async () => {
    await pb.goto(`${BASE}/analytics`); await pb.getByText('No activity in this period yet').waitFor({ timeout: 10_000 });
    await pa.goto(`${BASE}/home`); await pa.getByText('questions today').waitFor();
    const q = await pa.locator('text=questions today').locator('..').locator('p').first().textContent();
    assert(Number(q) > 0, `A dashboard shows ${q} questions`);
  });

  let codeA = '';
  await step('Friends: B adds A by friend code, A accepts (real-time notification)', async () => {
    await pa.goto(`${BASE}/friends`); codeA = (await pa.locator('p.font-mono').first().textContent()).trim();
    await pb.goto(`${BASE}/friends`); await pb.getByLabel('Friend code').fill(codeA); await pb.getByRole('button', { name: 'Add', exact: true }).click();
    await pb.getByText('Friend request sent!').waitFor();
    await pa.getByText(/sent a friend request/).waitFor({ timeout: 10_000 });
    await pa.reload(); await pa.getByRole('button', { name: 'Accept' }).click();
    await pa.getByText(/Friends \(1\)/).waitFor();
    await pb.reload(); await pb.getByText(/Friends \(1\)/).waitFor();
  });

  await step('Leaderboard (friends scope) lists exactly the two real students', async () => {
    await pb.goto(`${BASE}/leaderboard`); await pb.getByRole('button', { name: '🤝 Friends' }).click();
    await pb.getByText('Alya').first().waitFor({ timeout: 10_000 });
    const rows = await pb.locator('ol > li').count();
    assert(rows === 2, `expected 2 rows, got ${rows}`);
  });

  await step('Multiplayer: A hosts a room, B joins by code, synchronised server-timed match to results', async () => {
    await pa.goto(`${BASE}/challenge`);
    const room = pa.locator('section', { hasText: 'Create a group room' });
    await room.getByRole('combobox').nth(0).selectOption('f2-mt');
    await room.getByLabel('Questions').selectOption('5');
    await room.getByLabel('Seconds each').selectOption('10');
    await room.getByRole('button', { name: 'Create room' }).click();
    await pa.waitForURL(/\/room\//);
    const code = (await pa.locator('p.font-mono').first().textContent()).trim();
    await pb.goto(`${BASE}/challenge`); await pb.getByLabel('Room code').fill(code); await pb.getByRole('button', { name: 'Join', exact: true }).click();
    await pb.waitForURL(/\/room\//);
    await pa.getByText('Alisa').waitFor({ timeout: 10_000 });               // realtime lobby update on A
    await pb.getByRole('button', { name: "I'm ready!" }).click();
    await pa.getByRole('button', { name: 'Start match' }).click({ timeout: 15_000 });
    const t0 = Date.now(); const answered = { a: 0, b: 0 };
    while (Date.now() - t0 < 120_000) {
      for (const [k, p] of [['a', pa], ['b', pb]]) {
        const lock = p.getByRole('button', { name: 'Lock in answer' });
        if (await lock.count()) { await answerAny(p, '.card'); if (await enabled(lock)) { await lock.click(); answered[k]++; } }
      }
      if (await pa.getByText(/You won|Match complete/).count() && await pb.getByText(/You won|Match complete/).count()) break;
      await sleep(400);
    }
    await pa.getByText(/You won|Match complete/).waitFor({ timeout: 10_000 });
    await pb.getByText(/You won|Match complete/).waitFor({ timeout: 10_000 });
    assert(answered.a >= 3 && answered.b >= 3, `answers locked A=${answered.a} B=${answered.b}`);
    const { data: r } = await admin.from('rooms').select('id, status').eq('code', code).order('created_at', { ascending: false }).limit(1).single();
    assert(r.status === 'finished', 'room not finished server-side');
    const { data: ps } = await admin.from('room_players').select('score, answered').eq('room_id', r.id);
    assert(ps.length === 2 && ps.every((p) => p.answered >= 3), 'server scores incomplete');
  });

  await step('Offline: A answers practice offline, the answer syncs when back online', async () => {
    const id = await uid(A.username);
    const before = (await admin.from('responses').select('id', { count: 'exact', head: true }).eq('student_id', id)).count;
    await pa.goto(`${BASE}/practice/f2-mt-01`); await pa.getByRole('button', { name: 'Check', exact: true }).waitFor();
    await ctxA.setOffline(true);
    await answerAny(pa, '.card');
    const c = pa.getByRole('button', { name: 'Check', exact: true });
    if (await enabled(c)) await c.click(); else await pa.getByRole('button', { name: /I Don't Know/ }).click();
    await pa.getByText(/Offline/).first().waitFor();
    await ctxA.setOffline(false);
    let after = before;
    for (let i = 0; i < 20 && after <= before; i++) { await sleep(500); after = (await admin.from('responses').select('id', { count: 'exact', head: true }).eq('student_id', id)).count; }
    assert(after > before, 'offline answer did not sync');
  });

  await step('Guardian links both students and sees the side-by-side comparison', async () => {
    const ctxG = await browser.newContext(phone); const pg = await ctxG.newPage();
    await pg.goto(`${BASE}/register`);
    await pg.getByRole('button', { name: /Parent \/ guardian/ }).click();
    await pg.getByLabel('Nickname (shown to friends)').fill('Mum');
    await pg.getByLabel('Username (for logging in)').fill(`e2e_mum_${tag}`);
    await pg.getByText('✔ Available').waitFor();
    await pg.getByLabel('Password (min 8 characters)').fill('Mum-pass-1234'); await pg.getByLabel('Confirm password').fill('Mum-pass-1234');
    await pg.getByRole('button', { name: 'Create account' }).click();
    await pg.waitForURL(/\/guardian/, { timeout: 15_000 });
    for (const p of [pa, pb]) {
      await p.goto(`${BASE}/settings`); await p.getByRole('button', { name: /Create a guardian link code/ }).click();
      const code = (await p.locator('p.font-mono.text-3xl').textContent()).trim();
      await pg.getByLabel('Link code').fill(code); await pg.getByRole('button', { name: 'Link', exact: true }).click();
      await pg.getByText('Linked! 🎉').waitFor();
    }
    await pg.getByRole('button', { name: /Compare side by side/ }).click();
    await pg.locator('th', { hasText: 'Alya' }).waitFor(); await pg.locator('th', { hasText: 'Alisa' }).waitFor();
    // Guardian-assisted recovery through the account-admin Edge Function (service role stays server-side).
    await pg.getByRole('button', { name: 'Show details' }).click();
    await pg.getByRole('button', { name: "🔑 Reset Alya's password" }).click();
    await pg.getByPlaceholder('New password (min 8 characters)').fill('Alya-new-pass-9');
    await pg.getByRole('dialog').getByRole('button', { name: 'Reset password' }).click();
    await pg.getByText(/Password for Alya was reset/).waitFor({ timeout: 20_000 });
    A.pw = 'Alya-new-pass-9';
    await ctxG.close();
  });

  await step('Helper chat is clearly labelled as the built-in helper (not live AI) when no AI key is set', async () => {
    await pb.goto(`${BASE}/chapter/f2-mt-01`);
    await pb.getByRole('button', { name: 'Open study helper chat' }).click();
    await pb.getByText('(not live AI)').first().waitFor({ timeout: 10_000 });
    await pb.keyboard.press('Escape');
  });

  await step('Logging out A does not affect B’s session', async () => {
    await pa.goto(`${BASE}/settings`); await pa.getByRole('button', { name: 'Log out' }).last().click();
    await pa.getByRole('button', { name: 'Log in' }).or(pa.getByRole('link', { name: 'Log in' })).first().waitFor({ timeout: 10_000 });
    assert(!(await pa.getByRole('navigation', { name: 'Main' }).count()), 'bottom nav visible after logout');
    await pb.goto(`${BASE}/home`); await pb.getByRole('heading', { name: /Alisa/ }).waitFor();
  });

  await step('A logs back in with username + password and progress is still there', async () => {
    await pa.goto(`${BASE}/login`);
    await pa.getByLabel('Username').fill(A.username); await pa.getByLabel('Password', { exact: true }).fill(A.pw);
    await pa.getByRole('button', { name: 'Log in' }).click();
    await pa.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 15_000 });   // returns to the page they came from
    await pa.goto(`${BASE}/home`); await pa.getByText('questions today').waitFor();
  });

  await step('Every student screen renders (games, revision, plan, notebook, search, browse, bot, profile)', async () => {
    const routes = [['/play', 'Play & Learn'], ['/play/number-race', 'Number Race'], ['/play/peribahasa-pairs', 'Peribahasa Pairs'], ['/play/bio-sort', 'Bio Sort'],
      ['/revision', 'Smart Revision'], ['/plan', '30-Day Plan'], ['/notebook', 'Notebook'], ['/search', 'Search'], ['/browse', 'All levels'],
      ['/bot-match', 'StudyBot'], ['/profile', 'Achievements'], ['/analytics', 'My progress'], ['/leaderboard', 'Leaderboard']];
    for (const [r, text] of routes) {
      await pa.goto(`${BASE}${r}`);
      await pa.getByText(text).first().waitFor({ timeout: 10_000 }).catch(() => { throw new Error(`${r} did not show "${text}"`); });
    }
    // Play one real game round end-to-end (Bio Sort: 12 sorting decisions, score saved server-side).
    await pa.goto(`${BASE}/play/bio-sort`); await pa.getByRole('button', { name: 'Play', exact: true }).click();
    for (let i = 0; i < 12; i++) { await pa.getByRole('button', { name: /Vertebrate/ }).first().click(); await sleep(i < 11 ? 1800 : 600); }
    await pa.getByRole('button', { name: 'Play again' }).waitFor({ timeout: 10_000 });
    const { data } = await admin.from('game_scores').select('game_id, score, max_score').eq('student_id', await uid(A.username));
    assert(data.some((g) => g.game_id === 'bio-sort' && g.max_score === 12), 'game score not saved');
  });

  await step('Admin console: stats, review queue and PDF tab load for a promoted admin', async () => {
    await admin.from('profiles').update({ role: 'admin' }).eq('username', B.username);
    const ctxX = await browser.newContext(phone); const px = await ctxX.newPage();
    px.on('pageerror', (e) => consoleErrors.push(`admin: ${e.message}`));
    await px.goto(`${BASE}/login`); await px.getByLabel('Username').fill(B.username); await px.getByLabel('Password', { exact: true }).fill(B.pw);
    await px.getByRole('button', { name: 'Log in' }).click();
    await px.waitForURL(/\/admin/, { timeout: 15_000 });
    await px.getByText('Answers recorded').waitFor({ timeout: 10_000 });
    await px.getByRole('button', { name: '✅ Review' }).click(); await px.getByText(/Questions \(/).waitFor();
    await px.getByRole('button', { name: '📄 PDF' }).click(); await px.getByText('Upload a textbook / DSKP PDF').waitFor();
    await ctxX.close();
    await admin.from('profiles').update({ role: 'student' }).eq('username', B.username);
  });

  await step('No uncaught page errors in either session', async () => { assert(consoleErrors.length === 0, consoleErrors.join(' | ')); });

  await browser.close(); preview?.kill();
  const failed = results.filter((r) => r[0] === 'FAIL');
  console.log(`\n${results.length - failed.length}/${results.length} passed`);
  if (failed.length) { for (const f of failed) console.log('FAIL:', f[1], '—', f[2]); process.exit(1); }
}
main().catch((e) => { console.error(e); process.exit(1); });
