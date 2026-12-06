// Smart revision: spaced repetition (1 → 3 → 7 → 14 → 30 days). Each due concept is shown with an *equivalent*
// question (same concept, preferably a different item than last time). The server reschedules on every answer.
import { motion } from 'framer-motion';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useT } from '@/lib/i18n';
import { rpc, friendlyError } from '@/lib/supabase';
import { getPracticeQuestions } from '@/lib/curriculum';
import { grade, describeKey } from '@/lib/grade';
import { sfx } from '@/lib/sound';
import type { Answer, Question } from '@/lib/types';
import { useStage } from '@/characters/Stage';
import { QuestionView, isAnswered } from '@/components/QuestionView';
import { Bar, Empty, ErrorBox, OnlineOnly, PageHeader, Spinner } from '@/components/ui';

interface Due { concept: string; chapter_id: string; subchapter_id: string | null; due_at: string; step: number; lapses: number; question_id: string }
const STEPS = [1, 3, 7, 14, 30];

export default function Revision() { return <OnlineOnly what="Smart Revision"><RevisionInner /></OnlineOnly>; }

function RevisionInner() {
  const { t } = useT();
  const { react, setTutorContext } = useStage();
  const [due, setDue] = useState<Due[] | null>(null);
  const [upcoming, setUpcoming] = useState<Due[]>([]);
  const [qs, setQs] = useState<Record<string, Question>>({});
  const [i, setI] = useState(0);
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [res, setRes] = useState<boolean | null>(null);
  const [score, setScore] = useState(0);
  const [error, setError] = useState('');

  async function load() {
    try {
      const [d, all] = await Promise.all([rpc<Due[]>('revision_queue', { p_limit: 15 }), rpc<Due[]>('revision_queue', { p_limit: 30, p_include_upcoming: true })]);
      setDue(d); setUpcoming(all.filter((x) => new Date(x.due_at) > new Date()));
      const ids = [...new Set(d.map((x) => x.question_id))];
      if (ids.length) { const list = await getPracticeQuestions({ ids }); setQs(Object.fromEntries(list.map((q) => [q.id, q]))); }
      setI(0); setScore(0); setAnswer(null); setRes(null);
    } catch (e) { setError(friendlyError(e)); }
  }
  useEffect(() => { void load(); }, []);
  const item = due?.[i]; const q = item ? qs[item.question_id] : undefined;
  useEffect(() => { if (q) setTutorContext({ subjectId: q.subject_id, chapterId: q.chapter_id, subchapterId: q.subchapter_id ?? undefined, question: q }); }, [q]); // eslint-disable-line react-hooks/exhaustive-deps

  async function check() {
    if (!q) return;
    const ok = grade(q.type, q.key, answer); setRes(ok);
    if (ok) { sfx.correct(); setScore((s) => s + 1); react('correct'); } else { sfx.wrong(); react('wrong'); }
    try { await rpc('record_answer', { p_question: q.id, p_answer: answer ?? {}, p_context: 'revision', p_client_event: crypto.randomUUID() }); }
    catch (e) { setError(friendlyError(e)); }
  }

  if (error) return <div className="p-4"><ErrorBox error={error} onRetry={load} /></div>;
  if (!due) return <Spinner />;
  return (
    <div className="p-4">
      <PageHeader title={`🔁 ${t('revision')}`} subtitle="Questions come back right before you'd forget them" />
      {due.length === 0 ? (
        <>
          <Empty icon="🌈" title="Nothing due right now" text="Missed questions from practice and tests appear here on a 1-3-7-14-30 day schedule." action={<Link to="/learn" className="btn-primary">Keep learning</Link>} />
          {upcoming.length > 0 && <div className="card mt-4 p-4"><h2 className="h2">Coming up</h2><ul className="mt-2 grid gap-1 text-sm">
            {upcoming.slice(0, 10).map((u) => <li key={u.concept} className="flex justify-between"><span className="font-bold">{u.concept.replace(/[-_:]/g, ' ')}</span><span className="text-slate-500">{new Date(u.due_at).toLocaleDateString()}</span></li>)}</ul></div>}
        </>
      ) : i >= due.length ? (
        <motion.div initial={{ scale: 0.9 }} animate={{ scale: 1 }} className="card p-6 text-center">
          <p className="text-6xl">🧠</p><h2 className="h1 mt-2">Revision done!</h2>
          <p className="mt-2 text-2xl font-black text-brand">{score}/{due.length}</p>
          <p className="mt-1 text-sm text-slate-500">Correct items move further out (next: {STEPS.join(' → ')} days). Missed ones come back tomorrow.</p>
          <button className="btn-primary mt-4 w-full" onClick={load}>Check for more</button>
        </motion.div>
      ) : (
        <div className="grid gap-3">
          <div className="flex items-center gap-2 text-xs font-black text-slate-500"><span>{i + 1}/{due.length}</span><Bar className="flex-1" value={(i / due.length) * 100} />
            {item && <span className="chip">Step {Math.min(item.step + 1, 5)}/5{item.lapses ? ` · missed ${item.lapses}×` : ''}</span>}</div>
          {q ? (
            <div className="card grid gap-3 p-5">
              <QuestionView id={q.id} type={q.type} prompt={q.prompt} value={answer} onChange={setAnswer} disabled={res !== null}
                reveal={res !== null ? { correct: res, correctChoice: q.type === 'mcq' ? (q.key as { correct: number }).correct : undefined } : null} />
              {res !== null && <p className={`rounded-2xl p-3 text-sm font-bold ${res ? 'bg-emerald-50 text-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-200' : 'bg-rose-50 text-rose-800 dark:bg-rose-900/30 dark:text-rose-200'}`}>
                {res ? '✔ Remembered! ' : `✘ Answer: ${describeKey(q.type, q.key, q.prompt)}. `}{q.explanation}</p>}
              {res === null ? <button className="btn-primary" disabled={!isAnswered(q.type, answer, q.prompt)} onClick={check}>{t('check')}</button>
                : <button className="btn-primary" onClick={() => { setI(i + 1); setAnswer(null); setRes(null); }}>{t('next')} ›</button>}
            </div>
          ) : <div className="card p-4 text-sm">Loading question…</div>}
        </div>)}
    </div>
  );
}
