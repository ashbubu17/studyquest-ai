// Assessments: quick (5), standard (12), comprehensive (25), mock exam (30, timed, focus mode) and diagnostic (10, untimed).
// Answer keys are never sent to the browser before submission — the server grades in submit_assessment.
import { AnimatePresence, motion } from 'framer-motion';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { rpc, friendlyError } from '@/lib/supabase';
import { describeKey } from '@/lib/grade';
import { sfx } from '@/lib/sound';
import type { Answer, AssessmentResult, AssessmentStart } from '@/lib/types';
import { useStage } from '@/characters/Stage';
import { Character } from '@/characters/Character';
import { QuestionView, isAnswered } from '@/components/QuestionView';
import { ErrorBox, OnlineOnly, Spinner, Modal } from '@/components/ui';

const INFO: Record<string, { name: string; n: string; desc: string }> = {
  quick: { name: 'Quick quiz', n: '5 questions', desc: 'A fast check of this chapter.' },
  standard: { name: 'Chapter test', n: '12 questions', desc: 'Score 80%+ to master the chapter.' },
  comprehensive: { name: 'Comprehensive test', n: '25 questions', desc: 'Covers every part of the chapter. Score 80%+ to master it.' },
  mock: { name: 'Mock exam', n: 'up to 30 questions', desc: 'Exam conditions: timed, no hints, no characters, no helper chat.' },
  diagnostic: { name: 'Diagnostic check', n: '10 questions', desc: 'Not graded for XP. Shows where to start.' },
};

function fmt(s: number) { const m = Math.floor(s / 60); return `${m}:${String(Math.max(0, s % 60)).padStart(2, '0')}`; }

export default function AssessmentPage() {
  return <OnlineOnly what="Tests and mock exams"><AssessmentInner /></OnlineOnly>;
}

function AssessmentInner() {
  const { kind = 'quick', subjectId = '', chapterId } = useParams();
  const nav = useNavigate();
  const { setFocus, react } = useStage();
  const storeKey = `sq-attempt:${kind}:${subjectId}:${chapterId ?? ''}`;
  const [phase, setPhase] = useState<'ready' | 'running' | 'done'>('ready');
  const [a, setA] = useState<AssessmentStart | null>(null);
  const [answers, setAnswers] = useState<Record<string, Answer>>({});
  const [flags, setFlags] = useState<Set<string>>(new Set());
  const [i, setI] = useState(0);
  const [deadline, setDeadline] = useState<number | null>(null);
  const [left, setLeft] = useState<number | null>(null);
  const [result, setResult] = useState<AssessmentResult | null>(null);
  const [error, setError] = useState(''); const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const submitting = useRef(false);
  const info = INFO[kind] ?? INFO.quick;
  const exam = kind === 'mock';

  // Resume an in-progress attempt after a refresh (answers live only in this tab's session storage).
  useEffect(() => {
    const saved = sessionStorage.getItem(storeKey);
    if (saved) {
      const s = JSON.parse(saved) as { a: AssessmentStart; answers: Record<string, Answer>; deadline: number | null };
      setA(s.a); setAnswers(s.answers); setDeadline(s.deadline); setPhase('running');
    }
  }, [storeKey]);
  useEffect(() => { if (phase === 'running' && a) sessionStorage.setItem(storeKey, JSON.stringify({ a, answers, deadline })); }, [answers, a, deadline, phase, storeKey]);
  useEffect(() => { setFocus(phase === 'running' && (exam || kind === 'diagnostic' || kind === 'comprehensive')); return () => setFocus(false); }, [phase, exam, kind, setFocus]);

  async function start() {
    setBusy(true); setError('');
    try {
      const r = await rpc<AssessmentStart>('start_assessment', { p_kind: kind, p_subject: subjectId, p_chapter: chapterId ?? null });
      setA(r); setAnswers({}); setI(0); setPhase('running');
      setDeadline(r.time_limit_s ? Date.now() + r.time_limit_s * 1000 : null); // the server also enforces the limit
    } catch (e) {
      const m = friendlyError(e);
      setError(/not_enough_questions|not enough/i.test(m) ? "There aren't enough reviewed test questions for this yet. Try practice instead — more questions are being added." : m);
    } finally { setBusy(false); }
  }

  const submit = useCallback(async () => {
    if (!a || submitting.current) return;
    submitting.current = true; setBusy(true);
    try {
      const r = await rpc<AssessmentResult>('submit_assessment', { p_attempt: a.attempt_id, p_answers: answers });
      sessionStorage.removeItem(storeKey);
      setResult(r); setPhase('done'); setFocus(false);
      setTimeout(() => react(r.percent >= 80 ? 'perfect' : 'results'), 400);
      if (r.percent >= 80) sfx.levelUp();
    } catch (e) { setError(friendlyError(e)); submitting.current = false; } finally { setBusy(false); }
  }, [a, answers, storeKey, react, setFocus]);

  useEffect(() => {
    if (phase !== 'running' || !deadline) return;
    const iv = setInterval(() => {
      const s = Math.round((deadline - Date.now()) / 1000);
      setLeft(s);
      if (s <= 10 && s > 0) sfx.tick();
      if (s <= 0) { clearInterval(iv); void submit(); }
    }, 1000);
    return () => clearInterval(iv);
  }, [phase, deadline, submit]);

  if (phase === 'ready') {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center gap-4 p-6 text-center">
        <Character id={exam ? 'bombardiro' : 'tralalero'} pose={exam ? 'fly' : 'encourage'} size={150} />
        <h1 className="h1">{info.name}</h1>
        <p className="font-bold text-slate-500">{info.n}{kind !== 'diagnostic' ? ` · about ${exam ? 90 : 75} seconds per question` : ' · no timer'}</p>
        <p className="max-w-sm text-sm">{info.desc}</p>
        {exam && <ul className="card max-w-sm p-4 text-left text-sm font-semibold"><li>⏱️ The timer keeps running if you leave the page.</li><li>🚫 No hints, characters or helper chat until you finish.</li><li>✅ Answers are checked only when you submit.</li></ul>}
        {error && <div className="w-full max-w-sm"><ErrorBox error={error} /></div>}
        <div className="grid w-full max-w-sm gap-2">
          <button className="btn-primary py-4 text-lg" onClick={start} disabled={busy}>{busy ? 'Preparing…' : 'Start'}</button>
          <button className="btn-ghost" onClick={() => nav(-1)}>Not now</button>
        </div>
      </div>);
  }

  if (phase === 'done' && result) return <Results r={result} kind={kind} subjectId={subjectId} chapterId={chapterId} />;
  if (!a) return <Spinner />;

  const q = a.questions[i];
  const answeredCount = a.questions.filter((x) => answers[x.id] && isAnswered(x.type, answers[x.id], x.prompt)).length;
  return (
    <div className="flex min-h-dvh flex-col p-4">
      <header className="flex items-center gap-2">
        <span className="chip">{info.name}</span>
        <span className="flex-1 text-center text-sm font-black">Q{i + 1}/{a.questions.length}</span>
        {left !== null && <span className={`chip font-mono text-sm ${left < 60 ? 'bg-rose-500 text-white' : ''}`} role="timer" aria-live="off">⏱ {fmt(left)}</span>}
      </header>
      <div className="mt-3 flex flex-wrap gap-1" aria-label="Question navigator">
        {a.questions.map((x, k) => {
          const done = answers[x.id] && isAnswered(x.type, answers[x.id], x.prompt);
          return <button key={x.id} onClick={() => setI(k)} aria-label={`Question ${k + 1}${done ? ', answered' : ''}${flags.has(x.id) ? ', flagged' : ''}`}
            className={`h-8 w-8 rounded-lg text-xs font-black ${k === i ? 'ring-2 ring-brand' : ''} ${done ? 'bg-brand text-white' : 'bg-white dark:bg-slate-800'} ${flags.has(x.id) ? 'outline outline-2 outline-amber-400' : ''}`}>{k + 1}</button>;
        })}
      </div>
      <AnimatePresence mode="wait">
        <motion.div key={q.id} initial={{ opacity: 0, x: 30 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -30 }} className="card mt-4 p-5">
          <div className="mb-2 flex items-center justify-between text-xs font-bold text-slate-500"><span>{q.marks} mark{q.marks > 1 ? 's' : ''}</span>
            <button className={`chip ${flags.has(q.id) ? 'bg-amber-400 text-ink' : ''}`} onClick={() => setFlags((f) => { const n = new Set(f); if (n.has(q.id)) n.delete(q.id); else n.add(q.id); return n; })}>🚩 {flags.has(q.id) ? 'Flagged' : 'Flag'}</button></div>
          <QuestionView id={q.id} type={q.type} prompt={q.prompt} value={answers[q.id] ?? null} onChange={(v) => setAnswers({ ...answers, [q.id]: v })} />
        </motion.div>
      </AnimatePresence>
      {error && <div className="mt-3"><ErrorBox error={error} /></div>}
      <div className="mt-auto grid grid-cols-2 gap-2 pt-4">
        <button className="btn-secondary" disabled={i === 0} onClick={() => setI(i - 1)}>‹ Previous</button>
        {i < a.questions.length - 1 ? <button className="btn-primary" onClick={() => setI(i + 1)}>Next ›</button>
          : <button className="btn-primary" onClick={() => setConfirm(true)} disabled={busy}>Submit</button>}
      </div>
      <button className="btn-ghost mt-2 text-sm" onClick={() => setConfirm(true)}>Submit now ({answeredCount}/{a.questions.length} answered)</button>
      <Modal open={confirm} onClose={() => setConfirm(false)} title="Submit your answers?">
        <p className="text-sm">You answered {answeredCount} of {a.questions.length}.{flags.size ? ` ${flags.size} flagged.` : ''} Unanswered questions score zero.</p>
        <div className="mt-4 grid grid-cols-2 gap-2"><button className="btn-secondary" onClick={() => setConfirm(false)}>Keep going</button><button className="btn-primary" disabled={busy} onClick={() => { setConfirm(false); void submit(); }}>{busy ? 'Submitting…' : 'Submit'}</button></div>
      </Modal>
    </div>
  );
}

function Results({ r, kind, subjectId, chapterId }: { r: AssessmentResult; kind: string; subjectId: string; chapterId?: string }) {
  const [open, setOpen] = useState<string | null>(null);
  const { openTutor, setTutorContext } = useStage();
  const wrong = r.items.filter((x) => !x.correct);
  const unanswered = r.items.filter((x) => x.given == null).length;
  return (
    <div className="grid gap-4 p-4">
      <motion.div initial={{ scale: 0.9, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} className="card p-6 text-center">
        <Character id={r.percent >= 80 ? 'cappuccina' : r.percent >= 50 ? 'chimpanzini' : 'patapim'} pose={r.percent >= 80 ? 'celebrate' : 'encourage'} size={130} className="mx-auto" />
        <h1 className="h1">{r.percent >= 80 ? 'Excellent!' : r.percent >= 50 ? 'Good effort!' : "Let's strengthen this"}</h1>
        <p className="mt-2 text-5xl font-black text-brand">{r.percent}%</p>
        <p className="font-bold text-slate-500">{r.score}/{r.max_score} marks{unanswered ? ` · ${unanswered} unanswered` : ''}</p>
        {r.xp > 0 && <p className="mt-2 text-xl font-black text-emerald-600">+{r.xp} XP</p>}
        {r.late && <p className="mt-1 text-xs font-bold text-amber-600">Submitted after the time limit.</p>}
        {r.percent >= 80 && chapterId && (kind === 'standard' || kind === 'comprehensive') && <p className="mt-2 font-black text-emerald-600">⭐ Chapter mastered!</p>}
      </motion.div>
      {wrong.length > 0 && <p className="rounded-2xl bg-sky/10 p-3 text-sm font-bold">🔁 {wrong.length} question{wrong.length > 1 ? 's' : ''} you missed will come back in Smart Revision at 1, 3, 7, 14 and 30 days.</p>}
      <div className="card p-4">
        <h2 className="h2">Review answers</h2>
        <ul className="mt-2 grid gap-2">{r.items.map((it, k) => (
          <li key={it.id} className={`rounded-2xl p-3 ${it.correct ? 'bg-emerald-50 dark:bg-emerald-900/20' : 'bg-rose-50 dark:bg-rose-900/20'}`}>
            <button className="flex w-full items-start gap-2 text-left" onClick={() => setOpen(open === it.id ? null : it.id)} aria-expanded={open === it.id}>
              <span>{it.correct ? '✅' : '❌'}</span><span className="flex-1 text-sm font-bold">{k + 1}. {it.prompt.text}</span></button>
            {open === it.id && (
              <div className="mt-2 grid gap-1 pl-6 text-sm">
                <p>Correct answer: <b>{describeKey(it.type, it.key, it.prompt)}</b></p>
                <p className="text-slate-600 dark:text-slate-300">{it.explanation}</p>
                {!it.correct && <button className="chip w-fit" onClick={() => { setTutorContext({ subjectId, chapterId: it.chapter_id, subchapterId: it.subchapter_id ?? undefined, lastWrong: { ...it, subject_id: subjectId, difficulty: 1, pool: 'assessment', hint: null } as never }); openTutor('Explain my mistake'); }}>🙋 Explain my mistake</button>}
              </div>)}
          </li>))}</ul>
      </div>
      <div className="grid gap-2">
        {chapterId && <Link className="btn-primary" to={`/practice/${chapterId}`}>Practise this chapter</Link>}
        <Link className="btn-secondary" to="/revision">Go to Smart Revision</Link>
        <Link className="btn-ghost" to={chapterId ? `/chapter/${chapterId}` : `/learn/${subjectId}`}>Done</Link>
      </div>
    </div>
  );
}
