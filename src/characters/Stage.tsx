// Character appearance engine: weighted, varied, non-blocking appearances + speech bubbles,
// a floating companion button that opens the tutor chat, and a context the tutor reads from.
import { AnimatePresence, motion } from 'framer-motion';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Character, type Pose } from './Character';
import { CHARACTERS, lineFor, pickCharacter, type CharEvent } from './registry';
import type { CharacterId, Question, Answer } from '@/lib/types';
import { useAuth } from '@/lib/auth';

export interface TutorContextData {
  subjectId?: string; chapterId?: string; subchapterId?: string;
  question?: Question | null; lastAnswer?: Answer | null; lastWrong?: Question | null;
}

interface Appearance { key: number; id: CharacterId; pose: Pose; text: string; side: 'left' | 'right'; entrance: 'walk' | 'drop' | 'pop' | 'run'; ms: number }

interface StageApi {
  react: (event: CharEvent, opts?: { text?: string; pose?: Pose; character?: CharacterId; ms?: number }) => void;
  setFocus: (on: boolean) => void;           // exams / focus mode: no appearances, no chat button
  focus: boolean;
  dailyCharacter: CharacterId;
  setDailyCharacter: (c: CharacterId) => void;
  openTutor: (prefill?: string) => void;
  tutorOpen: boolean; closeTutor: () => void; tutorPrefill: string | null;
  tutorContext: TutorContextData; setTutorContext: (c: TutorContextData) => void;
}
const Ctx = createContext<StageApi | null>(null);
export const useStage = () => { const c = useContext(Ctx); if (!c) throw new Error('StageProvider missing'); return c; };

const POSES_FOR: Partial<Record<CharEvent, Pose[]>> = {
  correct: ['celebrate', 'dance', 'jump'], perfect: ['dance', 'celebrate'], wrong: ['confused', 'sad', 'think', 'encourage'],
  idk: ['think', 'talk', 'encourage'], help: ['talk', 'think'], match: ['run', 'jump', 'encourage'], mock: ['fly', 'talk'],
  game: ['dance', 'jump', 'run'], mission: ['wave', 'talk', 'encourage'], achievement: ['celebrate', 'dance'], greet: ['wave', 'jump', 'talk'],
  streak: ['celebrate', 'run'], tip: ['talk', 'think', 'wave'], results: ['talk', 'celebrate'], onboard: ['wave', 'talk'],
};

export function StageProvider({ children }: { children: ReactNode }) {
  const { student } = useAuth();
  const [current, setCurrent] = useState<Appearance | null>(null);
  const [focus, setFocus] = useState(false);
  const [dailyCharacter, setDailyCharacter] = useState<CharacterId>('patapim');
  const [tutorOpen, setTutorOpen] = useState(false);
  const [tutorPrefill, setTutorPrefill] = useState<string | null>(null);
  const [tutorContext, setTutorContext] = useState<TutorContextData>({});
  const last = useRef<{ id?: CharacterId; pose?: Pose; at: number }>({ at: 0 });
  const timer = useRef<number | undefined>(undefined);
  const mode = student?.settings.characters ?? 'on';

  const react = useCallback<StageApi['react']>((event, opts) => {
    if (focus || mode === 'off') return;
    // Rate-limit ambient chatter so characters never get in the way of studying.
    if (Date.now() - last.current.at < 1200 && event !== 'wrong' && event !== 'correct') return;
    const id = opts?.character ?? pickCharacter(event, last.current.id);
    const poses = POSES_FOR[event] ?? ['talk'];
    let pose = opts?.pose ?? poses[Math.floor(Math.random() * poses.length)];
    if (pose === last.current.pose && poses.length > 1 && !opts?.pose) pose = poses.find((p) => p !== pose)!;
    const entrances: Appearance['entrance'][] = id === 'bombardiro' ? ['drop', 'pop'] : ['walk', 'drop', 'pop', 'run'];
    const a: Appearance = { key: Date.now(), id, pose, text: opts?.text ?? lineFor(id, event), side: Math.random() < 0.5 ? 'left' : 'right',
      entrance: entrances[Math.floor(Math.random() * entrances.length)], ms: opts?.ms ?? 3800 };
    last.current = { id, pose, at: Date.now() };
    setCurrent(a);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setCurrent(null), a.ms);
  }, [focus, mode]);

  const api = useMemo<StageApi>(() => ({
    react, focus, setFocus, dailyCharacter, setDailyCharacter,
    openTutor: (prefill) => { setTutorPrefill(prefill ?? null); setTutorOpen(true); },
    tutorOpen, closeTutor: () => setTutorOpen(false), tutorPrefill, tutorContext, setTutorContext,
  }), [react, focus, dailyCharacter, tutorOpen, tutorPrefill, tutorContext]);

  return (
    <Ctx.Provider value={api}>
      {children}
      <AnimatePresence>{current && !focus && <AppearanceView key={current.key} a={current} minimal={mode === 'minimal'} onDismiss={() => setCurrent(null)} />}</AnimatePresence>
    </Ctx.Provider>
  );
}

function AppearanceView({ a, minimal, onDismiss }: { a: Appearance; minimal: boolean; onDismiss: () => void }) {
  const { student } = useAuth();
  const reduced = student?.settings.reducedMotion || window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const off = a.side === 'left' ? -220 : 220;
  const enter = reduced || minimal ? { opacity: 0 } : a.entrance === 'drop' ? { y: -320, opacity: 1 } : a.entrance === 'pop' ? { scale: 0, opacity: 0 } : { x: off, opacity: 1 };
  const exit = reduced || minimal ? { opacity: 0 } : { x: off, opacity: 0, transition: { duration: 0.6 } };
  const [pose, setPose] = useState<Pose>(a.entrance === 'walk' ? 'walk' : a.entrance === 'run' ? 'run' : a.pose);
  useEffect(() => { const t = setTimeout(() => setPose(a.pose), reduced ? 0 : 700); return () => clearTimeout(t); }, [a.pose, reduced]);
  const size = minimal ? 54 : 96;
  return (
    <motion.div className={`pointer-events-none fixed bottom-24 z-40 flex items-end gap-1 ${a.side === 'left' ? 'left-2 flex-row' : 'right-2 flex-row-reverse'}`}
      initial={enter} animate={{ x: 0, y: 0, scale: 1, opacity: 1 }} exit={exit}
      transition={{ type: a.entrance === 'drop' ? 'spring' : 'tween', duration: a.entrance === 'run' ? 0.45 : 0.75, bounce: 0.45 }}>
      <button className="pointer-events-auto" onClick={onDismiss} aria-label={`Dismiss ${CHARACTERS[a.id].name}`}>
        <Character id={a.id} pose={reduced ? 'idle' : pose} size={size} still={reduced} flip={a.side === 'right'} />
      </button>
      <motion.div initial={{ scale: 0.6, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ delay: reduced ? 0 : 0.5 }}
        className="pointer-events-auto mb-16 max-w-[13rem] rounded-2xl bg-white px-3 py-2 text-sm font-bold shadow-lg ring-1 ring-slate-900/10 dark:bg-slate-800 dark:ring-white/10">
        <div className="text-[10px] font-black uppercase tracking-wide" style={{ color: CHARACTERS[a.id].color }}>{CHARACTERS[a.id].name}</div>
        {a.text}
      </motion.div>
    </motion.div>
  );
}

/** Floating companion: today's character; tap to open the tutor chat. */
export function CompanionButton({ compact = false }: { compact?: boolean }) {
  const { focus, dailyCharacter, openTutor, tutorOpen } = useStage();
  const { student } = useAuth();
  if (focus || tutorOpen || student?.settings.characters === 'off') return null;
  return (
    <motion.button onClick={() => openTutor()} whileTap={{ scale: 0.9 }} aria-label="Open study helper chat"
      className={`fixed z-30 grid place-items-center overflow-hidden rounded-full bg-gradient-to-br from-brand to-sky shadow-xl ring-4 ring-white dark:ring-slate-800 ${compact ? 'right-2 top-[42%] h-12 w-12' : 'bottom-24 right-3 h-16 w-16'}`}>
      {/* On study screens it docks mid-right so it never covers answer buttons. */}
      <div className={compact ? 'mt-4' : 'mt-6'}><Character id={dailyCharacter} size={compact ? 44 : 58} still={student?.settings.reducedMotion} pose="idle" /></div>
      <span className="absolute -top-0.5 -right-0.5 grid h-5 w-5 place-items-center rounded-full bg-sun text-[10px] font-black text-ink">?</span>
    </motion.button>
  );
}
