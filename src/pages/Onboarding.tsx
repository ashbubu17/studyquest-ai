// First-run experience: animated character intro → learning profile → diagnostic check → personalised 30-day plan.
import { AnimatePresence, motion } from 'framer-motion';
import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '@/lib/auth';
import { rpc, friendlyError } from '@/lib/supabase';
import { getChapters, getSubjects } from '@/lib/curriculum';
import { generatePlan } from '@/lib/plan';
import type { AssessmentResult, AssessmentStart, Answer, Chapter, Subject } from '@/lib/types';
import { Character } from '@/characters/Character';
import { CHARACTER_IDS, CHARACTERS } from '@/characters/registry';
import { QuestionView, isAnswered } from '@/components/QuestionView';
import { Bar, Spinner } from '@/components/ui';

type Step = 'intro' | 'profile' | 'goals' | 'diag-pick' | 'diag' | 'diag-result' | 'plan';
const TIMES = [['morning', '🌅 Morning'], ['afternoon', '☀️ Afternoon'], ['evening', '🌆 Evening'], ['night', '🌙 Night']] as const;

export default function Onboarding() {
  const { student, updateStudent, profile } = useAuth();
  const nav = useNavigate();
  const [step, setStepState] = useState<Step>('intro');
  // Exiting screens stay on-screen briefly during their animation; a ref ignores taps on a screen that is leaving.
  const stepRef = useRef<Step>('intro');
  const setStep = (s: Step) => { stepRef.current = s; setStepState(s); };
  const [introI, setIntroI] = useState(0);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [chapters, setChapters] = useState<Chapter[]>([]);
  const [chosen, setChosen] = useState<string[]>([]);
  const [struggles, setStruggles] = useState<string[]>([]);
  const [marks, setMarks] = useState<Record<string, number>>({});
  const [targets, setTargets] = useState<Record<string, number>>({});
  const [minutes, setMinutes] = useState(30);
  const [time, setTime] = useState('evening');
  const [examDate, setExamDate] = useState('');
  const [dlp, setDlp] = useState(false);
  const [diag, setDiag] = useState<AssessmentStart | null>(null);
  const [di, setDi] = useState(0);
  const [answers, setAnswers] = useState<Record<string, Answer>>({});
  const [result, setResult] = useState<AssessmentResult | null>(null);
  const [busy, setBusy] = useState(false); const [error, setError] = useState('');

  useEffect(() => {
    if (!student) return;
    getSubjects(student.level_id).then(async (s) => {
      setSubjects(s); setChosen(s.map((x) => x.id));
      const lists = await Promise.all(s.map((x) => getChapters(x.id).catch(() => [] as Chapter[])));
      setChapters(lists.flat());
    }).catch(() => {});
    setMinutes(student.daily_minutes || 30); setDlp(student.dlp);
  }, [student]);

  const intro = [
    { id: CHARACTER_IDS[0], text: `Hi ${profile?.display_name ?? ''}! Welcome to StudyQuest AI. We're your study companions.` },
    { id: CHARACTER_IDS[1], text: 'We will guide you through lessons step by step — and cheer when you get it right.' },
    { id: CHARACTER_IDS[2], text: "Stuck? Tap \"I Don't Know\" — we'll explain it a simpler way, no shame." },
    { id: CHARACTER_IDS[3], text: 'Practise, challenge friends in live quiz battles, and play mini-games that teach.' },
    { id: CHARACTER_IDS[4], text: 'First, a few questions about you so we can build your personal 30-day plan.' },
    { id: CHARACTER_IDS[5], text: "Then a short diagnostic check — it's not a test, it just shows where to start. Ready?" },
  ];

  async function saveProfile() {
    setBusy(true); setError('');
    try {
      await updateStudent({ subjects: chosen, struggles, current_marks: marks, target_marks: targets, daily_minutes: minutes, preferred_time: time, exam_date: examDate || null, dlp });
      setStep('diag-pick');
    } catch (e) { setError(friendlyError(e)); } finally { setBusy(false); }
  }

  async function startDiag(subjectId: string) {
    setBusy(true); setError('');
    try { const d = await rpc<AssessmentStart>('start_assessment', { p_kind: 'diagnostic', p_subject: subjectId }); setDiag(d); setDi(0); setAnswers({}); setStep('diag'); }
    catch (e) { setError(friendlyError(e)); } finally { setBusy(false); }
  }
  async function submitDiag() {
    if (!diag) return; setBusy(true);
    try { const r = await rpc<AssessmentResult>('submit_assessment', { p_attempt: diag.attempt_id, p_answers: answers }); setResult(r); setStep('diag-result'); }
    catch (e) { setError(friendlyError(e)); } finally { setBusy(false); }
  }

  async function buildPlan() {
    setBusy(true); setError('');
    try {
      const weak = result ? [...new Set(result.items.filter((i) => !i.correct).map((i) => i.chapter_id))] : [];
      const missions = generatePlan({ subjects: chosen, struggles, dailyMinutes: minutes, weakChapters: weak, completedChapters: [], examDate: examDate || null, hasDiagnostic: !!result }, subjects, chapters);
      await rpc('save_study_plan', { p_inputs: { subjects: chosen, struggles, minutes, weak, examDate: examDate || null, source: 'onboarding' }, p_missions: missions });
      await updateStudent({ onboarded: true });
      nav('/home', { replace: true });
    } catch (e) { setError(friendlyError(e)); } finally { setBusy(false); }
  }
  async function skipAll() { await updateStudent({ onboarded: true }).catch(() => {}); nav('/home', { replace: true }); }

  if (!student) return <Spinner />;
  const toggle = (xs: string[], x: string) => (xs.includes(x) ? xs.filter((y) => y !== x) : [...xs, x]);

  return (
    <div className="flex min-h-dvh flex-col p-4">
      <AnimatePresence mode="wait">
        {step === 'intro' && (
          <motion.div key={'i' + introI} initial={{ opacity: 0, x: 40 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -40 }} className="flex flex-1 flex-col items-center justify-center text-center">
            <motion.div initial={{ y: -200 }} animate={{ y: 0 }} transition={{ type: 'spring', bounce: 0.5 }}>
              <Character id={intro[introI].id} pose={(['wave', 'dance', 'think', 'jump', 'talk', 'celebrate'] as const)[introI]} size={180} />
            </motion.div>
            <p className="text-xs font-black uppercase tracking-wide" style={{ color: CHARACTERS[intro[introI].id].color }}>{CHARACTERS[intro[introI].id].name}</p>
            <div className="card mt-3 max-w-sm p-4 text-lg font-bold">{intro[introI].text}</div>
            <div className="mt-4 flex gap-1">{intro.map((_, k) => <span key={k} className={`h-2 w-6 rounded-full ${k <= introI ? 'bg-brand' : 'bg-slate-300'}`} />)}</div>
            <div className="mt-6 grid w-full max-w-sm gap-2">
              <button className="btn-primary py-4" onClick={() => { if (stepRef.current !== 'intro') return; if (introI < intro.length - 1) setIntroI(introI + 1); else setStep('profile'); }}>{introI < intro.length - 1 ? 'Next tip' : "Let's go!"}</button>
              <button className="btn-ghost text-sm" onClick={() => { if (stepRef.current === 'intro') setStep('profile'); }}>Skip intro</button>
            </div>
          </motion.div>)}

        {step === 'profile' && (
          <motion.div key="profile" initial={{ opacity: 0, x: 40 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0 }} className="grid gap-4">
            <h1 className="h1">Your subjects</h1>
            {subjects.length === 0 ? <p className="card p-4 text-sm">Subjects for your level are coming soon. You can still explore the app — Form 2 lessons are available in Browse.</p> : (<>
              <div><p className="label">Which subjects do you take?</p>
                <div className="grid grid-cols-2 gap-2">{subjects.map((s) => (
                  <button key={s.id} onClick={() => setChosen(toggle(chosen, s.id))} className={`rounded-2xl border-2 p-3 text-left text-sm font-black ${chosen.includes(s.id) ? 'border-brand bg-brand-50 dark:bg-brand-700/30' : 'border-slate-200 dark:border-slate-600'}`}>{s.icon} {s.name_ms}</button>))}</div></div>
              <div><p className="label">Which ones feel hard? (we'll give them more time)</p>
                <div className="flex flex-wrap gap-2">{subjects.filter((s) => chosen.includes(s.id)).map((s) => (
                  <button key={s.id} onClick={() => setStruggles(toggle(struggles, s.id))} className={`chip ${struggles.includes(s.id) ? 'bg-rose-500 text-white' : ''}`}>{s.icon} {s.name_ms}</button>))}</div></div>
              <label className="flex items-center gap-2 text-sm font-bold"><input type="checkbox" className="h-5 w-5 accent-brand" checked={dlp} onChange={(e) => setDlp(e.target.checked)} /> I'm in a DLP class (Maths & Science in English)</label>
            </>)}
            <button className="btn-primary py-4" onClick={() => setStep('goals')}>Next</button>
          </motion.div>)}

        {step === 'goals' && (
          <motion.div key="goals" initial={{ opacity: 0, x: 40 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0 }} className="grid gap-4">
            <h1 className="h1">Your goals</h1>
            {subjects.filter((s) => chosen.includes(s.id)).length > 0 && (
              <div className="card grid gap-2 p-4"><p className="text-xs font-bold text-slate-500">Optional: your latest mark and your target (%). Only you and your guardian see these.</p>
                {subjects.filter((s) => chosen.includes(s.id)).map((s) => (
                  <div key={s.id} className="grid grid-cols-[1fr_4.5rem_4.5rem] items-center gap-2 text-sm font-bold">
                    <span>{s.icon} {s.name_ms}</span>
                    <input aria-label={`Current mark ${s.name_ms}`} className="input px-2 py-2 text-center" inputMode="numeric" placeholder="now" value={marks[s.id] ?? ''} onChange={(e) => setMarks({ ...marks, [s.id]: Math.min(100, Number(e.target.value.replace(/\D/g, '')) || 0) })} />
                    <input aria-label={`Target mark ${s.name_ms}`} className="input px-2 py-2 text-center" inputMode="numeric" placeholder="goal" value={targets[s.id] ?? ''} onChange={(e) => setTargets({ ...targets, [s.id]: Math.min(100, Number(e.target.value.replace(/\D/g, '')) || 0) })} />
                  </div>))}</div>)}
            <div><p className="label">How long can you study each day? <b className="text-brand">{minutes} min</b></p>
              <input type="range" min={10} max={120} step={5} value={minutes} onChange={(e) => setMinutes(Number(e.target.value))} className="w-full accent-brand" /></div>
            <div><p className="label">Best time to study</p><div className="grid grid-cols-2 gap-2">{TIMES.map(([v, l]) => (
              <button key={v} onClick={() => setTime(v)} className={`rounded-xl border-2 py-2 text-sm font-bold ${time === v ? 'border-brand bg-brand-50 dark:bg-brand-700/30' : 'border-slate-200 dark:border-slate-600'}`}>{l}</button>))}</div></div>
            <div><label className="label" htmlFor="ex">Next big exam (optional)</label><input id="ex" type="date" className="input" value={examDate} onChange={(e) => setExamDate(e.target.value)} /></div>
            {error && <p className="text-sm font-bold text-rose-600">{error}</p>}
            <button className="btn-primary py-4" disabled={busy} onClick={saveProfile}>{busy ? 'Saving…' : 'Next: diagnostic check'}</button>
          </motion.div>)}

        {step === 'diag-pick' && (
          <motion.div key="dp" initial={{ opacity: 0, x: 40 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0 }} className="grid gap-4">
            <div className="flex items-center gap-3"><Character id="patapim" pose="think" size={90} /><div><h1 className="h1">Diagnostic check</h1><p className="text-sm text-slate-500">10 questions, no timer, no XP pressure. Pick a subject to start with.</p></div></div>
            <div className="grid gap-2">{subjects.filter((s) => chosen.includes(s.id)).map((s) => (
              <button key={s.id} disabled={busy} onClick={() => startDiag(s.id)} className="card flex items-center gap-3 p-4 text-left"><span className="text-2xl">{s.icon}</span><span className="flex-1 font-black">{s.name_ms}</span><span className="text-slate-400">›</span></button>))}</div>
            {error && <p className="text-sm font-bold text-rose-600">{error === 'Not enough questions' || /not.enough/i.test(error) ? "This subject doesn't have enough reviewed questions for a diagnostic yet — please pick another." : error}</p>}
            <button className="btn-ghost text-sm" onClick={() => { setResult(null); setStep('plan'); }}>Skip the diagnostic for now</button>
          </motion.div>)}

        {step === 'diag' && diag && (() => {
          const q = diag.questions[di];
          return (
            <motion.div key={'d' + di} initial={{ opacity: 0, x: 40 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -40 }} className="grid gap-4">
              <div><p className="text-xs font-black text-slate-500">Question {di + 1} of {diag.questions.length}</p><Bar value={((di + 1) / diag.questions.length) * 100} /></div>
              <div className="card p-5"><QuestionView id={q.id} type={q.type} prompt={q.prompt} value={answers[q.id] ?? null} onChange={(a) => setAnswers({ ...answers, [q.id]: a })} /></div>
              <div className="grid grid-cols-2 gap-2">
                <button className="btn-ghost" onClick={() => { const { [q.id]: _, ...rest } = answers; void _; setAnswers(rest); di < diag.questions.length - 1 ? setDi(di + 1) : void submitDiag(); }}>🤷 I don't know</button>
                <button className="btn-primary" disabled={!isAnswered(q.type, answers[q.id] ?? null, q.prompt) || busy} onClick={() => (di < diag.questions.length - 1 ? setDi(di + 1) : void submitDiag())}>{di < diag.questions.length - 1 ? 'Next' : 'Finish'}</button>
              </div>
              {error && <p className="text-sm font-bold text-rose-600">{error}</p>}
            </motion.div>);
        })()}

        {step === 'diag-result' && result && (
          <motion.div key="dr" initial={{ opacity: 0, scale: 0.95 }} animate={{ opacity: 1, scale: 1 }} className="grid gap-4 text-center">
            <Character id="cappuccina" pose="celebrate" size={140} className="mx-auto" />
            <h1 className="h1">Diagnostic done!</h1>
            <p className="text-4xl font-black text-brand">{result.percent}%</p>
            <div className="card p-4 text-left text-sm">
              <p className="font-black">What we learned</p>
              <ul className="mt-1 list-disc pl-5">
                <li>{result.items.filter((i) => i.correct).length} correct out of {result.items.length}.</li>
                {[...new Set(result.items.filter((i) => !i.correct).map((i) => i.chapter_id))].length > 0 &&
                  <li>Your plan will start with: {[...new Set(result.items.filter((i) => !i.correct).map((i) => chapters.find((c) => c.id === i.chapter_id)?.title_ms ?? i.chapter_id))].join(', ')}.</li>}
                <li>Missed questions are now in your Smart Revision queue.</li>
              </ul>
            </div>
            <button className="btn-primary py-4" onClick={() => setStep('plan')}>Build my 30-day plan</button>
          </motion.div>)}

        {step === 'plan' && (
          <motion.div key="plan" initial={{ opacity: 0, x: 40 }} animate={{ opacity: 1, x: 0 }} className="grid gap-4 text-center">
            <Character id="tralalero" pose="talk" size={140} className="mx-auto" />
            <h1 className="h1">Your 30-day plan</h1>
            <p className="text-sm text-slate-600 dark:text-slate-300">About {minutes} minutes a day: learn a chapter, practise it, take a quick test, and revise what you missed. You can change it any time in <b>Plan</b>.</p>
            {error && <p className="text-sm font-bold text-rose-600">{error}</p>}
            <button className="btn-primary py-4" disabled={busy || chosen.length === 0} onClick={buildPlan}>{busy ? 'Building…' : 'Create plan & start'}</button>
            <button className="btn-ghost text-sm" onClick={skipAll}>Skip — I'll explore first</button>
          </motion.div>)}
      </AnimatePresence>
    </div>
  );
}
