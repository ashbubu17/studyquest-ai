import { AnimatePresence, motion } from 'framer-motion';
import { useEffect, useRef, useState } from 'react';
import { useStage } from '@/characters/Stage';
import { Character } from '@/characters/Character';
import { CHARACTERS } from '@/characters/registry';
import { aiStatus, askAI, builtinReply, QUICK, type TutorMsg } from '@/lib/tutor';
import { useAuth } from '@/lib/auth';
import { supabase } from '@/lib/supabase';
import { speak } from '@/lib/sound';
import { grade, describeKey } from '@/lib/grade';
import { QuestionView } from './QuestionView';
import { RichText } from './RichText';
import { Visual } from './Visual';
import type { Answer, LessonCard } from '@/lib/types';

export function TutorChat() {
  const { tutorOpen, closeTutor, dailyCharacter, tutorContext, tutorPrefill } = useStage();
  const { student } = useAuth();
  const lang = student?.language ?? 'en';
  const helper = 'patapim';
  const [msgs, setMsgs] = useState<TutorMsg[]>([]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [ai, setAi] = useState<{ available: boolean; provider?: string }>({ available: false });
  const [minimized, setMinimized] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  const charId = tutorContext.question || tutorContext.lastWrong ? helper : dailyCharacter;

  useEffect(() => { if (tutorOpen) { void aiStatus().then(setAi); setMinimized(false); } }, [tutorOpen]);
  useEffect(() => { if (tutorOpen && tutorPrefill) void send(tutorPrefill); /* eslint-disable-next-line */ }, [tutorOpen, tutorPrefill]);
  useEffect(() => { end.current?.scrollIntoView({ behavior: 'smooth' }); }, [msgs, busy]);

  async function send(text: string) {
    if (!text.trim() || busy) return;
    const next = [...msgs, { role: 'user' as const, text }];
    setMsgs(next); setInput(''); setBusy(true);
    try {
      let reply: TutorMsg;
      if (ai.available && navigator.onLine) {
        try { reply = { role: 'assistant', source: 'ai', text: await askAI(next, tutorContext, lang) }; }
        catch (e) { reply = { ...(await builtinReply(text, tutorContext)), text: `(Live AI unavailable: ${(e as Error).message}. Using the built-in helper.)\n\n` + (await builtinReply(text, tutorContext)).text }; }
      } else reply = await builtinReply(text, tutorContext);
      setMsgs((m) => [...m, reply]);
    } finally { setBusy(false); }
  }

  async function saveFlashcards(cards: LessonCard[]) {
    if (!student) return;
    const rows = cards.flatMap((c) => (c.type === 'term' ? [{ student_id: student.id, subject_id: tutorContext.subjectId ?? null, front: c.term, back: c.meaning }] : []));
    const { error } = await supabase.from('flashcards').insert(rows);
    setMsgs((m) => [...m, { role: 'assistant', source: 'builtin', text: error ? `Could not save: ${error.message}` : `Saved ${rows.length} flashcards to your Notebook ✅` }]);
  }

  return (
    <AnimatePresence>
      {tutorOpen && (
        <motion.section initial={{ y: '100%' }} animate={{ y: minimized ? 'calc(100% - 4.5rem)' : 0 }} exit={{ y: '100%' }} transition={{ type: 'spring', damping: 26, stiffness: 260 }}
          className="fixed inset-x-0 bottom-0 z-50 mx-auto flex h-[78vh] max-w-lg flex-col rounded-t-3xl bg-white shadow-2xl ring-1 ring-slate-900/10 dark:bg-slate-800" aria-label="Study helper chat">
          <header className="flex items-center gap-3 rounded-t-3xl bg-gradient-to-r from-brand to-sky px-4 py-2 text-white">
            <div className="-mb-6 -mt-8"><Character id={charId} pose={busy ? 'think' : 'talk'} size={64} still={student?.settings.reducedMotion} /></div>
            <div className="min-w-0 flex-1">
              <div className="truncate font-black">{CHARACTERS[charId].name}</div>
              <div className="text-[11px] font-bold opacity-90">{ai.available ? `Live AI tutor (${ai.provider}) · checks your lessons` : 'Built-in helper · answers from StudyQuest lessons (not live AI)'}</div>
            </div>
            <button className="rounded-full bg-white/20 px-3 py-1 text-sm font-black" onClick={() => setMinimized((v) => !v)} aria-label={minimized ? 'Expand chat' : 'Minimise chat'}>{minimized ? '▴' : '▾'}</button>
            <button className="rounded-full bg-white/20 px-3 py-1 text-sm font-black" onClick={closeTutor} aria-label="Close chat">✕</button>
          </header>
          <div className="flex-1 space-y-3 overflow-y-auto p-4">
            {msgs.length === 0 && (
              <div className="rounded-2xl bg-brand-50 p-3 text-sm font-bold dark:bg-slate-700">
                Hi! I'm a fictional study companion — I help you understand, not just give answers. Pick a button or type a question.
                {!ai.available && <div className="mt-1 text-xs font-semibold text-slate-500 dark:text-slate-300">Live AI is not set up on this server, so I answer from the lessons stored in the app.</div>}
              </div>
            )}
            {msgs.map((m, i) => (
              <div key={i} className={m.role === 'user' ? 'ml-10 rounded-2xl rounded-br-sm bg-brand p-3 text-sm font-bold text-white' : 'mr-6 rounded-2xl rounded-bl-sm bg-slate-100 p-3 text-sm dark:bg-slate-700'}>
                <RichText text={m.text} />
                {m.cards?.map((c, j) => <CardPreview key={j} c={c} />)}
                {m.cards?.some((c) => c.type === 'term') && <button className="btn-secondary mt-2 px-3 py-2 text-xs" onClick={() => saveFlashcards(m.cards!)}>Save flashcards</button>}
                {m.question && <InlineQuiz q={m.question} />}
                {m.role === 'assistant' && (
                  <div className="mt-1 flex items-center gap-2 text-[10px] font-bold text-slate-400">
                    <span>{m.source === 'ai' ? 'Live AI' : 'Built-in helper'}</span>
                    <button onClick={() => speak(m.text, lang)} aria-label="Read aloud">🔊</button>
                  </div>
                )}
              </div>
            ))}
            {busy && <div className="mr-6 w-16 rounded-2xl bg-slate-100 p-3 dark:bg-slate-700"><motion.div className="flex gap-1" initial="a" animate="b">{[0, 1, 2].map((i) => <motion.span key={i} className="h-2 w-2 rounded-full bg-slate-400" animate={{ y: [0, -4, 0] }} transition={{ repeat: Infinity, duration: 0.6, delay: i * 0.15 }} />)}</motion.div></div>}
            <div ref={end} />
          </div>
          <div className="no-scrollbar flex gap-2 overflow-x-auto px-4 pb-2">
            {QUICK.map((s) => <button key={s} onClick={() => send(s)} className="chip shrink-0 bg-brand-100 py-2 text-brand-700 dark:bg-slate-700 dark:text-brand-200">{s}</button>)}
          </div>
          <form className="flex gap-2 border-t border-slate-100 p-3 pb-[max(env(safe-area-inset-bottom),0.75rem)] dark:border-slate-700" onSubmit={(e) => { e.preventDefault(); void send(input); }}>
            <input className="input py-2" maxLength={500} value={input} onChange={(e) => setInput(e.target.value)} placeholder="Ask about your lesson…" aria-label="Message" />
            <button className="btn-primary px-4 py-2" disabled={busy || !input.trim()}>Send</button>
          </form>
        </motion.section>
      )}
    </AnimatePresence>
  );
}

function CardPreview({ c }: { c: LessonCard }) {
  return (
    <div className="mt-2 rounded-xl bg-white p-3 dark:bg-slate-800">
      {c.type === 'term' ? <><b>{c.term}</b>: {c.meaning}</> : c.type === 'example' ? (
        <><b>{c.title}</b><p className="mt-1">{c.problem}</p><ol className="ml-4 mt-1 list-decimal">{c.steps.map((s, i) => <li key={i}>{s}</li>)}</ol><p className="mt-1 font-black">✅ {c.answer}</p></>
      ) : c.type === 'check' ? null : (<><b>{c.title}</b><RichText text={c.body} />{'visual' in c && c.visual && <div className="mt-2"><Visual v={c.visual} /></div>}</>)}
    </div>
  );
}

function InlineQuiz({ q }: { q: NonNullable<TutorMsg['question']> }) {
  const [a, setA] = useState<Answer | null>(null); const [done, setDone] = useState<boolean | null>(null);
  return (
    <div className="mt-2 rounded-xl bg-white p-3 dark:bg-slate-800">
      <QuestionView id={q.id} type={q.type} prompt={q.prompt} value={a} onChange={setA} disabled={done !== null} />
      {done === null ? <button className="btn-primary mt-2 w-full py-2" disabled={!a} onClick={() => setDone(grade(q.type, q.key, a))}>Check</button>
        : <p className={`mt-2 font-bold ${done ? 'text-emerald-600' : 'text-rose-600'}`}>{done ? 'Correct! 🎉' : `Not quite. Answer: ${describeKey(q.type, q.key, q.prompt)}. ${q.explanation}`}</p>}
    </div>
  );
}
