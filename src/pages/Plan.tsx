import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '@/lib/auth';
import { rpc, supabase, friendlyError } from '@/lib/supabase';
import { getChapters, getSubjects } from '@/lib/curriculum';
import { generatePlan } from '@/lib/plan';
import type { Chapter, Mission, Subject } from '@/lib/types';
import { ErrorBox, OnlineOnly, PageHeader, Spinner, Modal } from '@/components/ui';

const ICON: Record<string, string> = { learn: '📖', practice: '✏️', assess: '📝', mock: '⏱️', revise: '🔁', game: '🎮', diagnostic: '🧭', report: '📊' };
const todayMY = () => new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 10);

export default function Plan() { return <OnlineOnly what="Your study plan"><Inner /></OnlineOnly>; }

function Inner() {
  const { student } = useAuth();
  const [missions, setMissions] = useState<Mission[] | null>(null);
  const [day, setDay] = useState(todayMY());
  const [error, setError] = useState(''); const [busy, setBusy] = useState(false);
  const [regen, setRegen] = useState(false);
  const [move, setMove] = useState<Mission | null>(null); const [moveTo, setMoveTo] = useState('');

  async function load() {
    if (!student) return;
    const { data: plan } = await supabase.from('study_plans').select('id').eq('student_id', student.id).eq('active', true).maybeSingle();
    if (!plan) { setMissions([]); return; }
    const { data, error: e } = await supabase.from('plan_missions').select('*').eq('plan_id', plan.id).order('date').order('day_index');
    if (e) setError(e.message); else setMissions(data as Mission[]);
  }
  useEffect(() => { void load(); }, [student?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const byDate = useMemo(() => { const m = new Map<string, Mission[]>(); for (const x of missions ?? []) (m.get(x.date) ?? m.set(x.date, []).get(x.date)!).push(x); return m; }, [missions]);
  const dates = [...byDate.keys()];
  const missed = (missions ?? []).filter((m) => m.status === 'pending' && m.date < todayMY());

  async function create() {
    if (!student) return; setBusy(true); setError('');
    try {
      const subs: Subject[] = await getSubjects(student.level_id);
      const chs: Chapter[] = (await Promise.all(subs.map((s) => getChapters(s.id)))).flat();
      const { data: weak } = await supabase.from('mastery').select('subchapter_id, score, attempts, subchapters(chapter_id)').eq('student_id', student.id).lt('score', 60).gte('attempts', 2);
      const { data: done } = await supabase.from('chapter_progress').select('chapter_id').eq('student_id', student.id).not('mastered_at', 'is', null);
      const { count } = await supabase.from('assessment_attempts').select('id', { count: 'exact', head: true }).eq('student_id', student.id).eq('kind', 'diagnostic').not('submitted_at', 'is', null);
      const inputs = {
        subjects: student.subjects.length ? student.subjects : subs.map((s) => s.id), struggles: student.struggles, dailyMinutes: student.daily_minutes,
        weakChapters: [...new Set(((weak ?? []) as unknown as { subchapters: { chapter_id: string } }[]).map((w) => w.subchapters?.chapter_id).filter(Boolean))],
        completedChapters: ((done ?? []) as { chapter_id: string }[]).map((d) => d.chapter_id), examDate: student.exam_date, hasDiagnostic: (count ?? 0) > 0,
      };
      await rpc('save_study_plan', { p_inputs: { ...inputs, source: 'plan_page' }, p_missions: generatePlan(inputs, subs, chs) });
      setRegen(false); setDay(todayMY()); await load();
    } catch (e) { setError(friendlyError(e)); } finally { setBusy(false); }
  }
  async function reschedule() {
    if (!move || !moveTo) return;
    try { await rpc('reschedule_mission', { p_mission: move.id, p_date: moveTo }); setMove(null); await load(); } catch (e) { setError(friendlyError(e)); }
  }
  async function catchUp() {
    // Spread missed missions over the next days, at most two extra per day.
    try { for (let i = 0; i < missed.length; i++) { const d = new Date(Date.now() + 8 * 3600_000 + (Math.floor(i / 2) + 1) * 86_400_000).toISOString().slice(0, 10); await rpc('reschedule_mission', { p_mission: missed[i].id, p_date: d }); } await load(); }
    catch (e) { setError(friendlyError(e)); }
  }

  if (!missions) return <Spinner />;
  return (
    <div className="p-4">
      <PageHeader title="🗓️ 30-Day Plan" subtitle={student ? `${student.daily_minutes} min/day · built from your goals and results` : ''} right={missions.length ? <button className="chip" onClick={() => setRegen(true)}>↻ Rebuild</button> : undefined} />
      {error && <ErrorBox error={error} />}
      {missions.length === 0 ? (
        <div className="card p-5 text-center"><p className="text-5xl">🗓️</p><p className="mt-2 font-black">No plan yet</p><p className="mt-1 text-sm text-slate-500">We'll build 30 days of missions from your subjects, weak topics and daily time.</p>
          <button className="btn-primary mt-4 w-full" disabled={busy} onClick={create}>{busy ? 'Building…' : 'Create my plan'}</button></div>
      ) : (<>
        {missed.length > 0 && <div className="mb-3 flex items-center gap-2 rounded-2xl bg-amber-50 p-3 text-sm font-bold text-amber-800 dark:bg-amber-900/30 dark:text-amber-200"><span className="flex-1">{missed.length} missed mission(s). No problem — spread them over the next days?</span><button className="chip bg-white" onClick={catchUp}>Catch up</button></div>}
        <div className="flex gap-1 overflow-x-auto pb-2" role="tablist" aria-label="Plan days">
          {dates.map((d) => { const ms = byDate.get(d)!; const done = ms.every((m) => m.status === 'done'); const isToday = d === todayMY();
            return <button key={d} role="tab" aria-selected={d === day} onClick={() => setDay(d)} className={`grid min-w-12 place-items-center rounded-2xl p-2 text-xs font-black ${d === day ? 'bg-brand text-white' : isToday ? 'bg-brand-100 dark:bg-brand-700/40' : 'bg-white dark:bg-slate-800'}`}>
              <span>{new Date(d).toLocaleDateString('en-GB', { weekday: 'short' })}</span><span className="text-base">{Number(d.slice(8))}</span><span>{done ? '✅' : d < todayMY() ? '•' : ''}</span></button>; })}
        </div>
        <ul className="mt-2 grid gap-2">{(byDate.get(day) ?? []).map((m) => (
          <li key={m.id} className={`card flex items-center gap-3 p-3 ${m.status === 'done' ? 'opacity-60' : ''}`}>
            <span className="text-2xl">{ICON[m.kind] ?? '⭐'}</span>
            <div className="min-w-0 flex-1"><p className={`text-sm font-black ${m.status === 'done' ? 'line-through' : ''}`}>{m.title}</p><p className="text-[11px] text-slate-500">~{m.est_minutes} min{m.status === 'rescheduled' ? ' · moved' : ''}</p></div>
            {m.status !== 'done' && <button className="chip" onClick={() => { setMove(m); setMoveTo(''); }}>Move</button>}
            {m.status === 'done' && <span>✅</span>}
          </li>))}
          {(byDate.get(day) ?? []).length === 0 && <p className="text-sm text-slate-500">No missions on this day.</p>}</ul>
        <p className="mt-3 text-xs text-slate-500">Missions tick off on the dashboard when the real activity is done (e.g. a lesson finished or 5 practice questions answered).</p>
        <Link to="/home" className="btn-secondary mt-3 w-full">Go to today's missions</Link>
      </>)}
      <Modal open={regen} onClose={() => setRegen(false)} title="Rebuild your plan?">
        <p className="text-sm">A new 30-day plan replaces the current one, using your latest weak topics and settings. Completed work is kept.</p>
        <div className="mt-4 grid grid-cols-2 gap-2"><button className="btn-secondary" onClick={() => setRegen(false)}>Cancel</button><button className="btn-primary" disabled={busy} onClick={create}>{busy ? 'Building…' : 'Rebuild'}</button></div>
      </Modal>
      <Modal open={!!move} onClose={() => setMove(null)} title="Move mission">
        <p className="text-sm font-bold">{move?.title}</p>
        <input type="date" className="input mt-3" min={todayMY()} value={moveTo} onChange={(e) => setMoveTo(e.target.value)} aria-label="New date" />
        <button className="btn-primary mt-3 w-full" disabled={!moveTo} onClick={reschedule}>Move</button>
      </Modal>
    </div>
  );
}
