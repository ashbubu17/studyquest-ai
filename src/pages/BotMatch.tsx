// Practice battle against StudyBot — a computer opponent, always labelled as a bot. Never shown as a real student,
// never on leaderboards. Your answers still count as normal practice (recorded through record_answer).
import { motion } from 'framer-motion';
import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '@/lib/auth';
import { getPracticeQuestions, getSubjects } from '@/lib/curriculum';
import { rpc } from '@/lib/supabase';
import { enqueue } from '@/lib/offline';
import { grade, describeKey } from '@/lib/grade';
import { sfx } from '@/lib/sound';
import type { Answer, Question, Subject } from '@/lib/types';
import { QuestionView, isAnswered } from '@/components/QuestionView';
import { PageHeader, Spinner, Empty } from '@/components/ui';
import { shuffle, rng } from '@/games/games';

const LEVELS = [{ id: 'easy', name: 'Easy bot', acc: 0.5, speed: [9, 15] }, { id: 'medium', name: 'Medium bot', acc: 0.7, speed: [6, 11] }, { id: 'hard', name: 'Hard bot', acc: 0.88, speed: [4, 8] }] as const;
const T = 20;

export default function BotMatch() {
  const { student } = useAuth();
  const nav = useNavigate();
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [subject, setSubject] = useState(''); const [lvl, setLvl] = useState<(typeof LEVELS)[number]>(LEVELS[1]);
  const [qs, setQs] = useState<Question[] | null>(null);
  const [phase, setPhase] = useState<'setup' | 'play' | 'done'>('setup');
  const [k, setK] = useState(0); const [answer, setAnswer] = useState<Answer | null>(null);
  const [left, setLeft] = useState(T); const [me, setMe] = useState(0); const [bot, setBot] = useState(0);
  const [botAt, setBotAt] = useState(0); const [botDone, setBotDone] = useState<boolean | null>(null);
  const [mine, setMine] = useState<boolean | null>(null);
  const timer = useRef<number | undefined>(undefined);

  useEffect(() => { if (student) getSubjects(student.level_id).then((s) => { setSubjects(s); setSubject(s[0]?.id ?? ''); }).catch(() => {}); }, [student]);

  async function start() {
    const list = await getPracticeQuestions({ subjectId: subject }).catch(() => [] as Question[]);
    const pickable = list.filter((q) => ['mcq', 'tf', 'numeric', 'fill'].includes(q.type));
    setQs(shuffle(rng(Date.now() % 99999), pickable).slice(0, 7)); setK(0); setMe(0); setBot(0); setPhase('play'); round();
  }
  function round() {
    setAnswer(null); setMine(null); setBotDone(null); setLeft(T);
    setBotAt(lvl.speed[0] + Math.random() * (lvl.speed[1] - lvl.speed[0]));
  }
  useEffect(() => {
    if (phase !== 'play') return;
    timer.current = window.setInterval(() => setLeft((l) => Math.max(0, l - 0.25)), 250);
    return () => window.clearInterval(timer.current);
  }, [phase, k]);
  useEffect(() => {
    if (phase !== 'play' || botDone !== null) return;
    if (T - left >= botAt) { const ok = Math.random() < lvl.acc; setBotDone(ok); if (ok) setBot((b) => b + 500 + Math.round(500 * (left / T))); }
  }, [left, botAt, botDone, phase, lvl.acc]);
  useEffect(() => { if (phase === 'play' && left === 0 && mine === null) setMine(false); }, [left, mine, phase]);

  function submit() {
    if (!qs || mine !== null) return;
    const q = qs[k]; const ok = grade(q.type, q.key, answer); setMine(ok);
    if (ok) { sfx.correct(); setMe((m) => m + 500 + Math.round(500 * (left / T))); } else sfx.wrong();
    const args = { p_question: q.id, p_answer: answer ?? {}, p_context: 'practice', p_used_hint: false, p_idk: false };
    const id = crypto.randomUUID();
    if (navigator.onLine) void rpc('record_answer', { ...args, p_client_event: id }).catch(() => enqueue({ kind: 'answer', id, args }));
    else void enqueue({ kind: 'answer', id, args });
  }
  function next() { if (!qs) return; if (k + 1 >= qs.length) { setPhase('done'); window.clearInterval(timer.current); } else { setK(k + 1); round(); } }

  if (phase === 'setup') return (
    <div className="grid gap-4 p-4">
      <PageHeader title="🤖 Practice vs StudyBot" subtitle="A computer opponent — not a real person" />
      <div className="card grid gap-3 p-4">
        <p className="rounded-2xl bg-slate-100 p-3 text-xs font-bold dark:bg-slate-900">StudyBot is a simple program that answers with a set accuracy and speed. It's for practice when no one is online. Bot games don't appear on leaderboards.</p>
        <label className="text-sm font-bold">Subject<select className="input mt-1" value={subject} onChange={(e) => setSubject(e.target.value)}>{subjects.map((s) => <option key={s.id} value={s.id}>{s.icon} {s.name_ms}</option>)}</select></label>
        <div className="grid grid-cols-3 gap-2">{LEVELS.map((l) => <button key={l.id} onClick={() => setLvl(l)} className={`rounded-xl border-2 p-2 text-xs font-black ${lvl.id === l.id ? 'border-brand bg-brand-50 dark:bg-brand-700/30' : 'border-slate-200 dark:border-slate-600'}`}>{l.name}<br /><span className="font-bold text-slate-500">~{Math.round(l.acc * 100)}% right</span></button>)}</div>
        <button className="btn-primary py-3" disabled={!subject} onClick={start}>Start</button>
      </div>
    </div>);

  if (!qs) return <Spinner />;
  if (qs.length === 0) return <div className="p-4"><Empty icon="🤖" title="No questions available" text="Open some lessons online first so questions are downloaded." action={<button className="btn-secondary" onClick={() => setPhase('setup')}>Back</button>} /></div>;

  if (phase === 'done') return (
    <div className="p-4"><div className="card p-6 text-center">
      <p className="text-6xl">{me > bot ? '🏆' : me === bot ? '🤝' : '🤖'}</p>
      <h1 className="h1 mt-2">{me > bot ? 'You beat StudyBot!' : me === bot ? 'A draw!' : 'StudyBot wins this time'}</h1>
      <p className="mt-2 font-black">You {me} · {lvl.name} {bot}</p>
      <div className="mt-4 grid gap-2"><button className="btn-primary" onClick={() => setPhase('setup')}>Play again</button><button className="btn-secondary" onClick={() => nav('/challenge')}>Find real players</button></div>
    </div></div>);

  const q = qs[k];
  return (
    <div className="flex min-h-dvh flex-col p-4">
      <div className="grid grid-cols-2 gap-2 text-center text-sm font-black">
        <div className="card p-2">You<br /><span className="text-xl">{me}</span></div>
        <div className="card p-2">🤖 {lvl.name} <span className="chip ml-1 text-[10px]">BOT</span><br /><span className="text-xl">{bot}</span>{botDone !== null && <span className="block text-[10px] text-slate-500">answered</span>}</div>
      </div>
      <div className="mt-3 h-2 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700"><motion.div className="h-full bg-brand" animate={{ width: `${(left / T) * 100}%` }} /></div>
      <div className="card mt-3 p-5"><p className="mb-2 text-xs font-black text-slate-500">Q{k + 1}/{qs.length}</p>
        <QuestionView id={q.id} type={q.type} prompt={q.prompt} value={answer} onChange={setAnswer} disabled={mine !== null}
          reveal={mine !== null ? { correct: mine, correctChoice: q.type === 'mcq' ? (q.key as { correct: number }).correct : undefined } : null} />
        {mine !== null && <p className="mt-3 text-sm font-bold">{mine ? '✔ Correct!' : `✘ Answer: ${describeKey(q.type, q.key, q.prompt)}`} {q.explanation}</p>}
      </div>
      <div className="mt-auto pt-4">{mine === null ? <button className="btn-primary w-full py-4" disabled={!isAnswered(q.type, answer, q.prompt)} onClick={submit}>Lock in</button>
        : <button className="btn-primary w-full py-4" onClick={next}>{k + 1 >= qs.length ? 'Results' : 'Next'}</button>}</div>
    </div>);
}
