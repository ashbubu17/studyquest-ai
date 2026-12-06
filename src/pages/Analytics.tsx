// Personal analytics from real activity only (daily_activity, mastery, assessment attempts).
import { motion } from 'framer-motion';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '@/lib/auth';
import { useT } from '@/lib/i18n';
import { supabase } from '@/lib/supabase';
import { getSubjects, subjectName, title } from '@/lib/curriculum';
import type { Subject } from '@/lib/types';
import { Bar, OnlineOnly, PageHeader, Spinner, Empty } from '@/components/ui';

interface Day { day: string; xp: number; minutes: number; questions: number; correct: number }
interface Att { kind: string; subject_id: string; chapter_id: string | null; score: number; max_score: number; submitted_at: string }
interface M { score: number; attempts: number; subchapter_id: string; subchapters: { title_ms: string; title_en: string; chapter_id: string; chapters: { subject_id: string } } }

export default function Analytics() { return <OnlineOnly what="Progress reports"><Inner /></OnlineOnly>; }

function Inner() {
  const { student } = useAuth();
  const { lang } = useT();
  const [days, setDays] = useState<Day[] | null>(null);
  const [atts, setAtts] = useState<Att[]>([]);
  const [mastery, setMastery] = useState<M[]>([]);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [range, setRange] = useState<7 | 30>(7);

  useEffect(() => {
    if (!student) return;
    const since = new Date(Date.now() - 29 * 86_400_000).toISOString().slice(0, 10);
    void Promise.all([
      supabase.from('daily_activity').select('day, xp, minutes, questions, correct').eq('student_id', student.id).gte('day', since).order('day'),
      supabase.from('assessment_attempts').select('kind, subject_id, chapter_id, score, max_score, submitted_at').eq('student_id', student.id).not('submitted_at', 'is', null).order('submitted_at', { ascending: false }).limit(30),
      supabase.from('mastery').select('score, attempts, subchapter_id, subchapters(title_ms, title_en, chapter_id, chapters(subject_id))').eq('student_id', student.id),
      getSubjects(student.level_id),
    ]).then(([d, a, m, s]) => {
      const map = new Map(((d.data ?? []) as Day[]).map((x) => [x.day, x]));
      const filled: Day[] = Array.from({ length: 30 }, (_, i) => { const k = new Date(Date.now() - (29 - i) * 86_400_000).toISOString().slice(0, 10); return map.get(k) ?? { day: k, xp: 0, minutes: 0, questions: 0, correct: 0 }; });
      setDays(filled); setAtts((a.data ?? []) as Att[]); setMastery((m.data ?? []) as unknown as M[]); setSubjects(s);
    });
  }, [student]);

  if (!days) return <Spinner />;
  const shown = days.slice(-range);
  const sum = (k: keyof Day) => shown.reduce((t, d) => t + Number(d[k]), 0);
  const q = sum('questions'); const acc = q ? Math.round((sum('correct') / q) * 100) : null;
  const activeDays = shown.filter((d) => d.questions || d.minutes).length;
  const bySubject = subjects.map((s) => { const ms = mastery.filter((m) => m.subchapters?.chapters?.subject_id === s.id); return { s, avg: ms.length ? ms.reduce((t, m) => t + Number(m.score), 0) / ms.length : null, n: ms.length }; });
  const weak = mastery.filter((m) => m.attempts >= 2 && m.score < 60).sort((a, b) => a.score - b.score).slice(0, 6);
  const strong = mastery.filter((m) => m.score >= 80).sort((a, b) => b.score - a.score).slice(0, 6);
  const maxQ = Math.max(5, ...shown.map((d) => d.questions));

  return (
    <div className="grid gap-4 p-4">
      <PageHeader title="📊 My progress" right={<div className="flex gap-1">{([7, 30] as const).map((r) => <button key={r} onClick={() => setRange(r)} className={`chip ${range === r ? 'bg-brand text-white' : ''}`}>{r}d</button>)}</div>} />
      <div className="grid grid-cols-2 gap-2">
        {[['⏱️', `${sum('minutes')} min`, 'study time'], ['❓', String(q), 'questions'], ['🎯', acc === null ? '—' : `${acc}%`, 'accuracy'], ['📅', `${activeDays}/${range}`, 'active days']].map(([i, v, l]) => (
          <div key={l} className="card p-3"><p className="text-xl">{i}</p><p className="text-2xl font-black">{v}</p><p className="text-xs font-bold text-slate-500">{l}</p></div>))}
      </div>
      {q === 0 && <Empty icon="🌱" title="No activity in this period yet" text="Your charts fill in as you learn and practise." action={<Link to="/learn" className="btn-primary">Start learning</Link>} />}
      {q > 0 && (
        <section className="card p-4">
          <h2 className="h2">Questions per day</h2>
          <div className="mt-3 flex h-32 items-end gap-0.5" role="img" aria-label="Bar chart of questions answered and correct per day">
            {shown.map((d) => (
              <div key={d.day} className="relative flex flex-1 flex-col justify-end" title={`${d.day}: ${d.correct}/${d.questions} correct, ${d.minutes} min`}>
                <motion.div className="w-full rounded-t bg-brand/25" initial={{ height: 0 }} animate={{ height: `${(d.questions / maxQ) * 120}px` }}>
                  <motion.div className="absolute bottom-0 w-full rounded-t bg-brand" initial={{ height: 0 }} animate={{ height: `${(d.correct / maxQ) * 120}px` }} /></motion.div>
              </div>))}
          </div>
          <div className="mt-1 flex justify-between text-[10px] font-bold text-slate-400"><span>{shown[0].day.slice(5)}</span><span>today</span></div>
          <p className="mt-1 text-[11px] text-slate-500"><span className="inline-block h-2 w-2 rounded bg-brand" /> correct · <span className="inline-block h-2 w-2 rounded bg-brand/25" /> answered</p>
        </section>)}
      <section className="card p-4">
        <h2 className="h2">Subject mastery</h2>
        <ul className="mt-2 grid gap-2">{bySubject.map(({ s, avg, n }) => (
          <li key={s.id} className="text-sm"><div className="flex justify-between font-bold"><span>{s.icon} {subjectName(s, lang)}</span><span>{avg === null ? 'not started' : `${Math.round(avg)}% · ${n} topics`}</span></div><Bar value={avg ?? 0} color={s.color} /></li>))}</ul>
      </section>
      {(weak.length > 0 || strong.length > 0) && <div className="grid gap-3 sm:grid-cols-2">
        {weak.length > 0 && <section className="card p-4"><h2 className="h2">💪 Needs work</h2><ul className="mt-1 grid gap-1 text-sm">{weak.map((m) => <li key={m.subchapter_id} className="flex justify-between gap-2"><Link className="font-bold underline-offset-2 hover:underline" to={`/lesson/${m.subchapter_id}`}>{title(m.subchapters, lang)}</Link><span className="font-black text-rose-500">{Math.round(m.score)}%</span></li>)}</ul></section>}
        {strong.length > 0 && <section className="card p-4"><h2 className="h2">⭐ Strengths</h2><ul className="mt-1 grid gap-1 text-sm">{strong.map((m) => <li key={m.subchapter_id} className="flex justify-between gap-2"><span className="font-bold">{title(m.subchapters, lang)}</span><span className="font-black text-emerald-600">{Math.round(m.score)}%</span></li>)}</ul></section>}
      </div>}
      <section className="card p-4">
        <h2 className="h2">Test history</h2>
        {atts.length === 0 ? <p className="text-sm text-slate-500">No tests yet.</p> : <ul className="mt-2 grid gap-1 text-sm">{atts.map((a, i) => (
          <li key={i} className="flex justify-between gap-2 rounded-xl bg-slate-50 p-2 dark:bg-slate-900/40"><span className="font-bold capitalize">{a.kind} · {subjects.find((s) => s.id === a.subject_id)?.name_ms ?? a.subject_id}</span><span className="font-black">{a.max_score ? Math.round((a.score / a.max_score) * 100) : 0}%</span><span className="text-xs text-slate-500">{new Date(a.submitted_at).toLocaleDateString()}</span></li>))}</ul>}
      </section>
    </div>
  );
}
