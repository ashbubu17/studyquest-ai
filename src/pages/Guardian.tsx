// Guardian dashboard: link children with a code, see real progress (twins side by side), set safety controls,
// and reset a forgotten password (via the account-admin Edge Function; the service role never reaches the browser).
import { useEffect, useState } from 'react';
import { useAuth } from '@/lib/auth';
import { rpc, supabase, friendlyError } from '@/lib/supabase';
import type { Avatar } from '@/lib/types';
import { CharacterAvatar } from '@/characters/Character';
import { Bar, ErrorBox, Modal, OnlineOnly, Spinner } from '@/components/ui';
import { Logo } from './Welcome';

interface Child {
  student_id: string; username: string; display_name: string; avatar: Avatar; level_id: string; daily_minutes: number; subjects: string[];
  controls: Record<string, boolean>; age_band: string; last_active_at: string | null; xp: number; streak: number;
  days: { day: string; minutes: number; questions: number; correct: number; xp: number }[];
  subject_mastery: Record<string, number>; weak_topics: { title_ms: string; title_en: string; subject_id: string; score: number }[];
  assessments: { kind: string; subject_id: string; chapter_id: string | null; score: number; max_score: number; submitted_at: string }[];
  missions: { done: number; total: number };
}
const CONTROLS: [string, string, string][] = [
  ['friends', 'Friends', 'Can add friends by friend code'], ['multiplayer', 'Live battles', 'Can join group rooms and friend challenges'],
  ['quick_match', 'Quick Match', 'Can be paired with other students at the same level'], ['leaderboard_public', 'Level leaderboard', 'Can appear on the level-wide leaderboard (nickname only)'],
  ['sibling_compare', 'Family leaderboard', 'Can compare with siblings linked to you'],
];
const SUBJ: Record<string, string> = { 'f2-bm': 'BM', 'f2-en': 'English', 'f2-mt': 'Matematik', 'f2-sc': 'Sains', 'f2-sj': 'Sejarah', 'f2-gg': 'Geografi' };

export default function Guardian() { return <OnlineOnly what="The guardian dashboard"><Inner /></OnlineOnly>; }

function Inner() {
  const { profile, signOut } = useAuth();
  const [kids, setKids] = useState<Child[] | null>(null);
  const [code, setCode] = useState(''); const [msg, setMsg] = useState(''); const [error, setError] = useState('');
  const [reset, setReset] = useState<Child | null>(null); const [pw, setPw] = useState('');
  const [compare, setCompare] = useState(false);
  const load = () => rpc<Child[]>('guardian_overview').then(setKids).catch((e) => setError(friendlyError(e)));
  useEffect(() => { void load(); }, []);

  async function link() {
    setMsg(''); setError('');
    try { await rpc('redeem_link_code', { p_code: code.trim().toUpperCase() }); setCode(''); setMsg('Linked! 🎉'); void load(); } catch (e) { setError(friendlyError(e)); }
  }
  async function setControl(c: Child, k: string, v: boolean) {
    try { await rpc('guardian_set_controls', { p_student: c.student_id, p_controls: { [k]: v } }); void load(); } catch (e) { setError(friendlyError(e)); }
  }
  async function setMinutes(c: Child, m: number) { try { await rpc('guardian_set_controls', { p_student: c.student_id, p_controls: { daily_minutes: m } }); void load(); } catch (e) { setError(friendlyError(e)); } }
  async function doReset() {
    if (!reset) return; setError('');
    const { data, error: e } = await supabase.functions.invoke('account-admin', { body: { action: 'reset_password', student_id: reset.student_id, new_password: pw } });
    if (e || data?.error) setError(data?.error ?? friendlyError(e)); else { setMsg(`Password for ${reset.display_name} was reset. Tell them the new password in person.`); setReset(null); setPw(''); }
  }

  return (
    <div className="grid gap-4 p-4">
      <header className="flex items-center justify-between"><Logo size="text-2xl" /><button className="chip" onClick={() => void signOut()}>Log out</button></header>
      <div><h1 className="h1">Hello, {profile?.display_name} 👋</h1><p className="text-sm text-slate-500">Guardian dashboard · everything here is your children's real activity</p></div>
      <section className="card p-4">
        <h2 className="h2">Link a child</h2>
        <p className="text-xs text-slate-500">On your child's account: Settings → Guardian → Create a guardian link code. Enter it here.</p>
        <div className="mt-2 flex gap-2"><input className="input flex-1 font-mono uppercase" maxLength={8} value={code} onChange={(e) => setCode(e.target.value.replace(/[^a-z0-9]/gi, ''))} placeholder="CODE" aria-label="Link code" /><button className="btn-primary" disabled={code.length < 6} onClick={link}>Link</button></div>
        {msg && <p className="mt-2 text-sm font-bold text-emerald-600">{msg}</p>}
      </section>
      {error && <ErrorBox error={error} />}
      {!kids ? <Spinner /> : kids.length === 0 ? <p className="text-center text-sm text-slate-500">No children linked yet.</p> : (<>
        {kids.length >= 2 && <button className="btn-secondary" onClick={() => setCompare(!compare)}>{compare ? 'Show details' : '👯 Compare side by side'}</button>}
        {compare && kids.length >= 2 ? <Compare kids={kids} /> : kids.map((c) => {
          const week = c.days.slice(-7); const mins = week.reduce((t, d) => t + d.minutes, 0); const qs = week.reduce((t, d) => t + d.questions, 0); const cor = week.reduce((t, d) => t + d.correct, 0);
          const maxM = Math.max(10, ...c.days.map((d) => d.minutes));
          return (
            <section key={c.student_id} className="card grid gap-3 p-4">
              <div className="flex items-center gap-3"><CharacterAvatar id={c.avatar?.character ?? 'patapim'} color={c.avatar?.color} size={52} />
                <div className="flex-1"><p className="text-lg font-black">{c.display_name}</p><p className="text-xs text-slate-500">@{c.username} · {c.level_id.toUpperCase()} · last active {c.last_active_at ? new Date(c.last_active_at).toLocaleString() : 'never'}</p></div></div>
              <div className="grid grid-cols-4 gap-2 text-center text-xs font-bold">
                <div className="rounded-xl bg-slate-50 p-2 dark:bg-slate-900/40"><p className="text-lg font-black">{mins}</p>min / 7d</div>
                <div className="rounded-xl bg-slate-50 p-2 dark:bg-slate-900/40"><p className="text-lg font-black">{qs}</p>questions</div>
                <div className="rounded-xl bg-slate-50 p-2 dark:bg-slate-900/40"><p className="text-lg font-black">{qs ? Math.round((cor / qs) * 100) : 0}%</p>accuracy</div>
                <div className="rounded-xl bg-slate-50 p-2 dark:bg-slate-900/40"><p className="text-lg font-black">🔥{c.streak}</p>streak</div>
              </div>
              <div><p className="text-xs font-black">Study minutes, last 30 days</p>
                <div className="mt-1 flex h-16 items-end gap-0.5" role="img" aria-label="Daily study minutes">{c.days.map((d) => <div key={d.day} title={`${d.day}: ${d.minutes} min, ${d.questions} questions`} className="flex-1 rounded-t bg-brand/70" style={{ height: `${(d.minutes / maxM) * 60 + (d.minutes ? 2 : 0)}px` }} />)}</div></div>
              <p className="text-xs font-bold">Plan missions this week: {c.missions.done}/{c.missions.total}</p>
              <div><p className="text-xs font-black">Subject mastery</p>
                {Object.keys(c.subject_mastery).length === 0 ? <p className="text-xs text-slate-500">No practice yet.</p> : Object.entries(c.subject_mastery).map(([s, v]) => (
                  <div key={s} className="mt-1 text-xs"><div className="flex justify-between font-bold"><span>{SUBJ[s] ?? s}</span><span>{v}%</span></div><Bar value={v} /></div>))}</div>
              {c.weak_topics.length > 0 && <div><p className="text-xs font-black">Needs support</p><ul className="text-xs">{c.weak_topics.map((w, i) => <li key={i}>• {w.title_ms} ({SUBJ[w.subject_id] ?? w.subject_id}) — {Math.round(w.score)}%</li>)}</ul></div>}
              {c.assessments.length > 0 && <div><p className="text-xs font-black">Recent tests</p><ul className="text-xs">{c.assessments.slice(0, 5).map((a, i) => <li key={i}>• {a.kind} · {SUBJ[a.subject_id] ?? a.subject_id}: {a.max_score ? Math.round((a.score / a.max_score) * 100) : 0}% ({new Date(a.submitted_at).toLocaleDateString()})</li>)}</ul></div>}
              <details className="rounded-2xl bg-slate-50 p-3 dark:bg-slate-900/40"><summary className="cursor-pointer text-sm font-black">Safety controls & goals</summary>
                {CONTROLS.map(([k, l, d]) => {
                  const on = c.controls?.[k] ?? (c.age_band === 'child' ? false : true);
                  return <label key={k} className="flex items-center gap-2 py-1.5 text-sm"><span className="flex-1"><b>{l}</b><span className="block text-[11px] text-slate-500">{d}</span></span><input type="checkbox" className="h-5 w-5 accent-brand" checked={on} onChange={(e) => setControl(c, k, e.target.checked)} /></label>;
                })}
                <label className="mt-2 block text-sm font-bold">Daily study goal: {c.daily_minutes} min<input type="range" min={10} max={120} step={5} defaultValue={c.daily_minutes} onMouseUp={(e) => setMinutes(c, Number((e.target as HTMLInputElement).value))} onTouchEnd={(e) => setMinutes(c, Number((e.target as HTMLInputElement).value))} className="w-full accent-brand" /></label>
              </details>
              <button className="btn-ghost text-sm" onClick={() => { setReset(c); setPw(''); }}>🔑 Reset {c.display_name}'s password</button>
            </section>);
        })}
      </>)}
      <Modal open={!!reset} onClose={() => setReset(null)} title={`Reset password — ${reset?.display_name ?? ''}`}>
        <input type="text" className="input" placeholder="New password (min 8 characters)" value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="off" />
        <p className="mt-1 text-xs text-slate-500">Tell your child the new password in person. They can change it later in Settings.</p>
        <button className="btn-primary mt-3 w-full" disabled={pw.length < 8} onClick={doReset}>Reset password</button>
      </Modal>
    </div>
  );
}

function Compare({ kids }: { kids: Child[] }) {
  const rows: [string, (c: Child) => string | number][] = [
    ['XP (total)', (c) => c.xp], ['Streak', (c) => `${c.streak} days`],
    ['Minutes (7d)', (c) => c.days.slice(-7).reduce((t, d) => t + d.minutes, 0)],
    ['Questions (7d)', (c) => c.days.slice(-7).reduce((t, d) => t + d.questions, 0)],
    ['Accuracy (7d)', (c) => { const w = c.days.slice(-7); const q = w.reduce((t, d) => t + d.questions, 0); return q ? `${Math.round((w.reduce((t, d) => t + d.correct, 0) / q) * 100)}%` : '—'; }],
    ['Missions (7d)', (c) => `${c.missions.done}/${c.missions.total}`],
    ...Object.keys(SUBJ).map((s) => [`${SUBJ[s]} mastery`, (c: Child) => (c.subject_mastery[s] !== undefined ? `${c.subject_mastery[s]}%` : '—')] as [string, (c: Child) => string]),
  ];
  return (
    <div className="card overflow-x-auto p-3">
      <table className="w-full text-sm"><thead><tr><th className="p-2 text-left" />{kids.map((k) => <th key={k.student_id} className="p-2 text-left font-black">{k.display_name}</th>)}</tr></thead>
        <tbody>{rows.map(([l, f]) => <tr key={l} className="border-t border-slate-100 dark:border-slate-700"><td className="p-2 text-xs font-bold text-slate-500">{l}</td>{kids.map((k) => <td key={k.student_id} className="p-2 font-black">{f(k)}</td>)}</tr>)}</tbody></table>
      <p className="mt-2 text-[11px] text-slate-500">Every child learns at their own pace — use this to spot who needs support, not to rank them.</p>
    </div>
  );
}
