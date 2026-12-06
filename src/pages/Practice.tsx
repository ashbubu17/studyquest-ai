// Adaptive practice.
// - Difficulty rises after 2 correct in a row and drops after a miss.
// - A wrong answer shows the explanation and brings back an *equivalent* question (same concept) later in the session.
// - "I Don't Know" opens a guided path: simpler explanation from the lesson → worked example → an easier follow-up question.
import { AnimatePresence, motion } from 'framer-motion';
import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useT } from '@/lib/i18n';
import { rpc, friendlyError } from '@/lib/supabase';
import { getChapter, getLesson, getPracticeQuestions, title } from '@/lib/curriculum';
import { enqueue } from '@/lib/offline';
import { grade, describeKey } from '@/lib/grade';
import { sfx } from '@/lib/sound';
import type { Answer, Chapter, LessonCard, Question } from '@/lib/types';
import { useStage } from '@/characters/Stage';
import { QuestionView, isAnswered } from '@/components/QuestionView';
import { RichText } from '@/components/RichText';
import { Visual } from '@/components/Visual';
import { Bar, ErrorBox, Spinner, XpPop, Empty } from '@/components/ui';

const ROUND = 10;

export function pickNext(pool: Question[], seen: Set<string>, target: number): Question | undefined {
  const fresh = pool.filter((q) => !seen.has(q.id));
  const src = fresh.length ? fresh : pool;
  return [...src].sort((a, b) => Math.abs(a.difficulty - target) - Math.abs(b.difficulty - target) || Math.random() - 0.5)[0];
}

export function PracticePage() {
  const { chapterId = '' } = useParams();
  const [sp] = useSearchParams();
  const subFilter = sp.get('sub');
  const { t, lang } = useT();
  const nav = useNavigate();
  const { react, setTutorContext, openTutor } = useStage();
  const [chapter, setChapter] = useState<Chapter | null>(null);
  const [pool, setPool] = useState<Question[] | null>(null);
  const [error, setError] = useState('');
  const [q, setQ] = useState<Question | null>(null);
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [result, setResult] = useState<{ correct: boolean } | null>(null);
  const [hint, setHint] = useState(false);
  const [target, setTarget] = useState(2);
  const [streak, setStreak] = useState(0);
  const [seen, setSeen] = useState<Set<string>>(new Set());
  const [retry, setRetry] = useState<{ q: Question; at: number }[]>([]);
  const [stats, setStats] = useState({ n: 0, correct: 0, xp: 0, missed: [] as Question[] });
  const [xpPop, setXpPop] = useState(0);
  const [idk, setIdk] = useState<null | { step: 0 | 1 | 2; cards: LessonCard[]; follow?: Question }>(null);
  const [finished, setFinished] = useState(false);

  useEffect(() => {
    (async () => {
      try {
        const [{ chapter: ch }, qs] = await Promise.all([getChapter(chapterId), getPracticeQuestions({ chapterId })]);
        setChapter(ch);
        const filtered = subFilter ? qs.filter((x) => x.subchapter_id === subFilter) : qs;
        setPool(filtered.length ? filtered : qs);
        setTutorContext({ subjectId: ch.subject_id, chapterId });
      } catch (e) { setError(friendlyError(e)); }
    })();
  }, [chapterId, subFilter]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { if (pool && !q && pool.length) setQ(pickNext(pool, seen, target) ?? null); }, [pool]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (q) setTutorContext({ subjectId: q.subject_id, chapterId: q.chapter_id, subchapterId: q.subchapter_id ?? undefined, question: q }); }, [q]); // eslint-disable-line react-hooks/exhaustive-deps

  async function record(question: Question, a: Answer | null, correct: boolean, opts: { idk?: boolean; context?: string } = {}) {
    const args = { p_question: question.id, p_answer: a ?? {}, p_context: opts.context ?? 'practice', p_used_hint: hint, p_idk: !!opts.idk };
    const id = crypto.randomUUID();
    if (navigator.onLine) {
      try {
        const r = await rpc<{ xp: number }>('record_answer', { ...args, p_client_event: id });
        if (r.xp) { setXpPop(Date.now()); setStats((s) => ({ ...s, xp: s.xp + r.xp })); }
      } catch { void enqueue({ kind: 'answer', id, args }); }
    } else void enqueue({ kind: 'answer', id, args });
    void correct;
  }

  async function check() {
    if (!q) return;
    const correct = grade(q.type, q.key, answer);
    setResult({ correct });
    setSeen((s) => new Set(s).add(q.id));
    setStats((s) => ({ ...s, n: s.n + 1, correct: s.correct + (correct ? 1 : 0), missed: correct ? s.missed : [...s.missed, q] }));
    setRetry((r) => r.filter((x) => x.q.id !== q.id));
    if (correct) {
      sfx.correct(); react('correct');
      const st = streak + 1; setStreak(st);
      if (st >= 2) { setTarget((d) => Math.min(5, d + 1)); setStreak(0); }
    } else {
      sfx.wrong(); react('wrong'); setStreak(0); setTarget((d) => Math.max(1, d - 1));
      // Bring back an equivalent question (same concept, different item where possible) a little later.
      const eq = pool?.find((x) => x.concept === q.concept && x.id !== q.id && !seen.has(x.id)) ?? q;
      if (stats.n < ROUND + 2) setRetry((r) => [...r, { q: eq, at: stats.n + 3 }]); // bounded so a round always ends
    }
    await record(q, answer, correct);
  }

  async function startIdk() {
    if (!q) return;
    react('idk');
    setSeen((s) => new Set(s).add(q.id));
    setStats((s) => ({ ...s, n: s.n + 1, missed: [...s.missed, q] }));
    void record(q, null, false, { idk: true });
    let cards: LessonCard[] = [];
    if (q.subchapter_id) { try { cards = (await getLesson(q.subchapter_id))?.cards ?? []; } catch { /* offline & not downloaded */ } }
    const explain = cards.filter((c) => c.type === 'concept' || c.type === 'term' || c.type === 'memory').slice(0, 2);
    const example = cards.filter((c) => c.type === 'example').slice(0, 1);
    const follow = pool?.filter((x) => x.id !== q.id && (x.concept === q.concept || x.subchapter_id === q.subchapter_id) && x.difficulty <= q.difficulty)
      .sort((a, b) => a.difficulty - b.difficulty)[0];
    setIdk({ step: 0, cards: [...explain, ...example], follow });
    setTarget((d) => Math.max(1, d - 1));
  }

  function next() {
    setAnswer(null); setResult(null); setHint(false); setIdk(null);
    if (!pool) return;
    const due = retry.find((r) => r.at <= stats.n) ?? (stats.n >= ROUND ? retry[0] : undefined);
    if (due) { setQ(due.q); return; }
    if (stats.n >= ROUND) { void finish(); return; }
    setQ(pickNext(pool, seen, target) ?? null);
  }

  async function finish() {
    setFinished(true);
    if (stats.correct === stats.n && stats.n >= 5) react('perfect'); else react('results');
    if (navigator.onLine) await rpc('complete_chapter_stage', { p_chapter: chapterId, p_stage: 'practice' }).catch(() => {});
  }

  const progress = useMemo(() => Math.min(100, (stats.n / ROUND) * 100), [stats.n]);

  if (error) return <div className="p-4"><ErrorBox error={error} /></div>;
  if (!pool || !chapter) return <Spinner label="Loading practice…" />;
  if (pool.length === 0) return <div className="p-4"><Empty icon="🚧" title="Practice coming soon" text="No reviewed practice questions for this chapter yet." action={<Link to={`/chapter/${chapterId}`} className="btn-secondary">Back</Link>} /></div>;

  if (finished) {
    const pct = stats.n ? Math.round((stats.correct / stats.n) * 100) : 0;
    return (
      <div className="p-4">
        <motion.div initial={{ scale: 0.9, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} className="card p-6 text-center">
          <p className="text-6xl">{pct >= 80 ? '🌟' : pct >= 50 ? '👍' : '💪'}</p>
          <h1 className="h1 mt-2">Practice round done</h1>
          <p className="mt-2 text-3xl font-black text-brand">{stats.correct}/{stats.n} <span className="text-base text-slate-500">({pct}%)</span></p>
          <p className="text-sm font-bold text-slate-500">+{stats.xp} XP (practice XP counts once per question per week)</p>
          {stats.missed.length > 0 && (
            <div className="mt-4 text-left"><p className="font-black">To review</p>
              <ul className="mt-1 grid gap-1 text-sm">{[...new Map(stats.missed.map((m) => [m.id, m])).values()].map((m) => (
                <li key={m.id} className="rounded-xl bg-slate-50 p-2 dark:bg-slate-900/40"><b>{m.prompt.text.slice(0, 90)}</b><br /><span className="text-slate-500">Answer: {describeKey(m.type, m.key, m.prompt)}</span></li>))}</ul>
              <p className="mt-2 text-xs text-slate-500">These are now in your Smart Revision queue and will come back in 1, 3, 7, 14 and 30 days.</p></div>)}
          <div className="mt-5 grid gap-2">
            <button className="btn-primary" onClick={() => { setStats({ n: 0, correct: 0, xp: 0, missed: [] }); setFinished(false); setSeen(new Set()); setRetry([]); setQ(pickNext(pool, new Set(), target)!); }}>Another round</button>
            <Link className="btn-secondary" to={`/assess/quick/${chapter.subject_id}/${chapter.id}`}>Take the quick test</Link>
            <Link className="btn-ghost" to={`/chapter/${chapter.id}`}>Back to chapter</Link>
          </div>
        </motion.div>
      </div>);
  }

  return (
    <div className="flex min-h-dvh flex-col p-4">
      {xpPop > 0 && <XpPop key={xpPop} amount={5} />}
      <header className="flex items-center gap-3">
        <button className="grid h-10 w-10 place-items-center rounded-xl bg-white text-lg shadow dark:bg-slate-800" onClick={() => nav(`/chapter/${chapterId}`)} aria-label="Exit practice">✕</button>
        <div className="flex-1"><p className="truncate text-xs font-black text-slate-500">{t('practice')} · {title(chapter, lang)}</p><Bar value={progress} color="#10B981" /></div>
        <span className="chip" title="Current difficulty">{'●'.repeat(target)}<span className="text-slate-300">{'●'.repeat(5 - target)}</span></span>
      </header>

      <AnimatePresence mode="wait">
        {idk ? (
          <motion.div key="idk" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="card mt-4 grid gap-3 p-5">
            <p className="text-xs font-black uppercase text-brand">🤝 Let's learn it together — step {idk.step + 1} of 3</p>
            {idk.step === 0 && (<>
              <h2 className="h2">The idea, simply</h2>
              {idk.cards.filter((c) => c.type !== 'example').length === 0 && q && <p className="text-sm font-semibold">{q.explanation}</p>}
              {idk.cards.filter((c) => c.type !== 'example').map((c, k) => <MiniCard key={k} c={c} glossary={chapter.glossary} />)}
              <button className="btn-ghost text-sm" onClick={() => openTutor('Make it simpler')}>Still confusing? Ask the helper</button>
              <button className="btn-primary" onClick={() => setIdk({ ...idk, step: 1 })}>Show me an example ›</button>
            </>)}
            {idk.step === 1 && (<>
              <h2 className="h2">Worked example</h2>
              {idk.cards.filter((c) => c.type === 'example').map((c, k) => <MiniCard key={k} c={c} glossary={chapter.glossary} />)}
              {q && <div className="rounded-2xl bg-emerald-50 p-3 text-sm font-bold dark:bg-emerald-900/30"><p className="font-black">For the question you skipped:</p><p>Answer: {describeKey(q.type, q.key, q.prompt)}</p><p className="mt-1 font-semibold">{q.explanation}</p></div>}
              <button className="btn-primary" onClick={() => { setIdk({ ...idk, step: 2 }); setAnswer(null); setResult(null); }}>Try an easier one ›</button>
            </>)}
            {idk.step === 2 && (idk.follow ? (<>
              <h2 className="h2">Your turn (easier)</h2>
              <QuestionView id={idk.follow.id} type={idk.follow.type} prompt={idk.follow.prompt} value={answer} onChange={setAnswer} disabled={!!result} reveal={result ? { correct: result.correct } : null} />
              {result ? (<>
                <p className={`rounded-2xl p-3 text-sm font-bold ${result.correct ? 'bg-emerald-50 text-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-200' : 'bg-rose-50 text-rose-800 dark:bg-rose-900/30 dark:text-rose-200'}`}>
                  {result.correct ? '✔ You got it! ' : `✘ Answer: ${describeKey(idk.follow.type, idk.follow.key, idk.follow.prompt)}. `}{idk.follow.explanation}</p>
                <button className="btn-primary" onClick={next}>Continue ›</button></>
              ) : <button className="btn-primary" disabled={!isAnswered(idk.follow.type, answer, idk.follow.prompt)} onClick={async () => {
                const f = idk.follow!; const c = grade(f.type, f.key, answer); setResult({ correct: c }); setSeen((s) => new Set(s).add(f.id));
                if (c) { sfx.correct(); react('correct'); } else { sfx.wrong(); }
                await record(f, answer, c, { context: 'idk_followup' });
              }}>{t('check')}</button>}
            </>) : (<><p className="text-sm">No easier question is available for this concept yet — it has been added to your revision queue.</p><button className="btn-primary" onClick={next}>Continue ›</button></>))}
          </motion.div>
        ) : q && (
          <motion.div key={q.id + stats.n} initial={{ opacity: 0, x: 40 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -40 }} className="card mt-4 grid gap-3 p-5">
            {retry.some((r) => r.q.id === q.id) && <p className="chip w-fit bg-amber-100 text-amber-700">🔁 Second chance</p>}
            <QuestionView id={q.id} type={q.type} prompt={q.prompt} value={answer} onChange={setAnswer} disabled={!!result}
              reveal={result ? { correct: result.correct, correctChoice: q.type === 'mcq' ? (q.key as { correct: number }).correct : undefined } : null} />
            {hint && q.hint && !result && <p className="rounded-2xl bg-sun/15 p-3 text-sm font-bold">💡 {q.hint}</p>}
            {result && (
              <motion.div initial={{ scale: 0.95 }} animate={{ scale: 1 }} className={`rounded-2xl p-3 text-sm font-bold ${result.correct ? 'bg-emerald-50 text-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-200' : 'bg-rose-50 text-rose-800 dark:bg-rose-900/30 dark:text-rose-200'}`}>
                <p className="text-base font-black">{result.correct ? `✔ ${t('correct')}` : `✘ ${t('notQuite')}`}</p>
                {!result.correct && <p className="mt-1">Correct answer: <b>{describeKey(q.type, q.key, q.prompt)}</b></p>}
                <p className="mt-1 font-semibold">{q.explanation}</p>
                {!result.correct && <p className="mt-1 text-xs">A similar question will come back soon so you can try again.</p>}
              </motion.div>)}
          </motion.div>)}
      </AnimatePresence>

      {!idk && q && (
        <div className="mt-auto grid gap-2 pt-4">
          {result ? (
            <div className="grid grid-cols-2 gap-2">
              {!result.correct ? <button className="btn-secondary" onClick={() => openTutor('Explain my mistake')}>🙋 Explain my mistake</button> : <span />}
              <button className="btn-primary" onClick={next}>{stats.n >= ROUND && retry.length === 0 ? 'See results' : `${t('next')} ›`}</button>
            </div>
          ) : (
            <div className="grid grid-cols-3 gap-2">
              <button className="btn-ghost text-sm" onClick={() => setHint(true)} disabled={!q.hint || hint}>💡 Hint</button>
              <button className="btn-ghost text-sm" onClick={startIdk}>🤷 {t('idk')}</button>
              <button className="btn-primary text-sm" onClick={check} disabled={!isAnswered(q.type, answer, q.prompt)}>{t('check')}</button>
            </div>)}
          <p className="text-center text-[11px] font-bold text-slate-400">{stats.correct}/{stats.n} correct · round of {ROUND}{stats.n >= ROUND ? ' · finishing your second-chance questions' : ''}</p>
        </div>)}
    </div>
  );
}

function MiniCard({ c, glossary }: { c: LessonCard; glossary: Chapter['glossary'] }) {
  if (c.type === 'term') return <div className="rounded-2xl bg-sky/10 p-3"><p className="font-black">{c.term}</p><RichText text={c.meaning} glossary={glossary} className="text-sm" /></div>;
  if (c.type === 'example') return (
    <div className="rounded-2xl bg-slate-50 p-3 dark:bg-slate-900/40"><p className="font-black">{c.title}</p><p className="text-sm font-bold">{c.problem}</p>
      <ol className="mt-1 list-decimal pl-5 text-sm">{c.steps.map((s) => <li key={s}><RichText text={s} glossary={glossary} /></li>)}</ol><p className="mt-1 text-sm font-black text-emerald-700">✔ {c.answer}</p></div>);
  if (c.type === 'check') return null;
  return (<div className="rounded-2xl bg-brand-50 p-3 dark:bg-slate-900/40"><p className="font-black">{c.title}</p><RichText text={c.body} glossary={glossary} className="text-sm" />
    {'visual' in c && c.visual && <div className="mt-2"><Visual v={c.visual} /></div>}</div>);
}
