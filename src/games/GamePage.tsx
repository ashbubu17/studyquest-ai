import { AnimatePresence, motion } from 'framer-motion';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { rpc, friendlyError } from '@/lib/supabase';
import { getPracticeQuestions } from '@/lib/curriculum';
import { grade } from '@/lib/grade';
import { sfx } from '@/lib/sound';
import type { Question } from '@/lib/types';
import { SIMPULAN, PERIBAHASA } from '../../content/form2/bm.ts';
import { Character } from '@/characters/Character';
import { CHARACTERS } from '@/characters/registry';
import { useStage } from '@/characters/Stage';
import { Empty, Spinner } from '@/components/ui';
import { ANIMALS, GAMES, makeFactorPairs, makeScale, makeSequence, rng, shuffle, type GameInfo } from './games';

type End = (score: number, max: number) => void;

export default function GamePage() {
  const { gameId = '' } = useParams();
  const g = GAMES.find((x) => x.id === gameId);
  const nav = useNavigate();
  const { react } = useStage();
  const [phase, setPhase] = useState<'intro' | 'play' | 'done'>('intro');
  const [seed, setSeed] = useState(() => Date.now() % 100000);
  const [res, setRes] = useState<{ score: number; max: number; xp: number; best: boolean; prev: number | null; saved: boolean } | null>(null);

  if (!g) return <Empty icon="🎮" title="Game not found" action={<Link to="/play" className="btn-primary">All games</Link>} />;

  const end: End = async (score, max) => {
    setPhase('done'); react(score / max >= 0.8 ? 'perfect' : 'game');
    let r = { score, max, xp: 0, best: false, prev: null as number | null, saved: false };
    if (navigator.onLine) {
      try { const s = await rpc<{ xp: number; personal_best: boolean; previous_best: number | null }>('submit_game_score', { p_game: g.id, p_subject: g.subject_id, p_score: score, p_max: max }); r = { ...r, xp: s.xp, best: s.personal_best, prev: s.previous_best, saved: true }; }
      catch (e) { console.warn(friendlyError(e)); }
    }
    setRes(r);
  };

  return (
    <div className="flex min-h-dvh flex-col p-4">
      <header className="flex items-center gap-2"><button className="grid h-10 w-10 place-items-center rounded-xl bg-white shadow dark:bg-slate-800" onClick={() => nav('/play')} aria-label="Exit game">✕</button>
        <h1 className="flex-1 truncate text-lg font-black">{g.icon} {g.name}</h1></header>
      {phase === 'intro' && <Intro g={g} onStart={() => setPhase('play')} />}
      {phase === 'play' && <Game key={seed} g={g} seed={seed} onEnd={end} />}
      {phase === 'done' && (
        <motion.div initial={{ scale: 0.9, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} className="card mt-6 p-6 text-center">
          <Character id={g.host} pose="celebrate" size={130} className="mx-auto" />
          {!res ? <Spinner /> : (<>
            <p className="text-5xl font-black text-brand">{res.score}<span className="text-xl text-slate-400">/{res.max}</span></p>
            {res.best && <p className="mt-1 font-black text-emerald-600">🎉 New personal best!{res.prev !== null ? ` (was ${res.prev})` : ''}</p>}
            {res.xp > 0 && <p className="font-black text-emerald-600">+{res.xp} XP</p>}
            {!res.saved && <p className="mt-1 text-xs text-slate-500">Offline — this score wasn't saved.</p>}
            <div className="mt-5 grid gap-2"><button className="btn-primary" onClick={() => { setRes(null); setSeed(Date.now() % 100000); setPhase('play'); }}>Play again</button>
              <Link to="/play" className="btn-secondary">More games</Link></div>
          </>)}
        </motion.div>)}
    </div>
  );
}

function Intro({ g, onStart }: { g: GameInfo; onStart: () => void }) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-3 text-center">
      <Character id={g.host} pose="wave" size={150} />
      <p className="text-xs font-black uppercase" style={{ color: CHARACTERS[g.host].color }}>{CHARACTERS[g.host].name} hosts</p>
      <p className="chip">{g.chapter}</p>
      <p className="max-w-sm font-bold">{g.desc}</p>
      <p className="max-w-sm text-sm text-slate-500">{g.how}</p>
      <button className="btn-primary mt-3 w-full max-w-sm py-4 text-lg" onClick={onStart}>Play</button>
    </div>
  );
}

function Game({ g, seed, onEnd }: { g: GameInfo; seed: number; onEnd: End }) {
  switch (g.id) {
    case 'number-race': return <NumberRace seed={seed} onEnd={onEnd} />;
    case 'factor-match': return <FactorMatch seed={seed} onEnd={onEnd} />;
    case 'scale-quest': return <ScaleQuest seed={seed} onEnd={onEnd} />;
    case 'peribahasa-pairs': return <Pairs seed={seed} onEnd={onEnd} />;
    case 'order-it': return <OrderIt seed={seed} onEnd={onEnd} />;
    case 'tense-detective': return <QuestionSprint seed={seed} onEnd={onEnd} chapterId="f2-en-01" />;
    case 'bio-sort': return <BioSort seed={seed} onEnd={onEnd} />;
    default: return null;
  }
}

function useCountdown(seconds: number, onZero: () => void) {
  const [left, setLeft] = useState(seconds);
  const cb = useRef(onZero); cb.current = onZero;
  useEffect(() => { const iv = setInterval(() => setLeft((l) => { if (l <= 1) { clearInterval(iv); setTimeout(() => cb.current(), 0); return 0; } return l - 1; }), 1000); return () => clearInterval(iv); }, []);
  return [left, setLeft] as const;
}
const Timer = ({ left }: { left: number }) => <span className={`chip font-mono ${left <= 10 ? 'bg-rose-500 text-white' : ''}`}>⏱ {left}s</span>;

// ---------------------------------------------------------------- Number Race (sequences)
function NumberRace({ seed, onEnd }: { seed: number; onEnd: End }) {
  const r = useMemo(() => rng(seed), [seed]);
  const [score, setScore] = useState(0); const [n, setN] = useState(0);
  const [item, setItem] = useState(() => makeSequence(r, 1));
  const [val, setVal] = useState(''); const [flash, setFlash] = useState<'ok' | 'no' | null>(null); const [last, setLast] = useState('');
  const done = useRef(false);
  const [left, setLeft] = useCountdown(60, () => { if (!done.current) { done.current = true; onEnd(score, Math.max(score, n, 1)); } });
  function submit() {
    const ok = Number(val) === item.answer;
    setN(n + 1); setFlash(ok ? 'ok' : 'no'); setLast(`${item.terms.join(', ')}, ${item.answer} — rule: ${item.rule}`);
    if (ok) { sfx.correct(); setScore(score + 1); setLeft((l) => l + 2); } else { sfx.wrong(); setLeft((l) => Math.max(1, l - 3)); }
    setTimeout(() => setFlash(null), 1500);
    setItem(makeSequence(r, 1 + Math.floor((score + 1) / 3))); setVal('');
  }
  return (
    <div className="mt-4 grid gap-4">
      <div className="flex justify-between"><span className="chip">🏁 {score}</span><Timer left={left} /></div>
      <div className="relative h-14 overflow-hidden rounded-2xl bg-slate-200 dark:bg-slate-700"><div className="absolute inset-y-0 left-0 border-r-4 border-dashed border-white" style={{ left: '92%' }} />
        <motion.span className="absolute top-2 text-4xl" animate={{ left: `${Math.min(88, score * 6)}%` }}>🏎️</motion.span></div>
      <div className={`card p-5 text-center ${flash === 'ok' ? 'ring-4 ring-emerald-400' : flash === 'no' ? 'ring-4 ring-rose-400' : ''}`}>
        <p className="text-sm font-bold text-slate-500">What comes next?</p>
        <p className="mt-2 text-3xl font-black tracking-wide">{item.terms.join(', ')}, <span className="text-brand">?</span></p>
        {flash === 'no' && <p className="mt-1 text-xs font-bold text-rose-500">Last one: {last}</p>}
      </div>
      <form onSubmit={(e) => { e.preventDefault(); if (val.trim()) submit(); }} className="flex gap-2">
        <input className="input flex-1 text-center text-2xl font-black" inputMode="numeric" value={val} onChange={(e) => setVal(e.target.value.replace(/[^\d-]/g, ''))} aria-label="Next term" autoFocus />
        <button className="btn-primary px-6" disabled={!val}>Go</button></form>
    </div>);
}

// ---------------------------------------------------------------- Factor Match
function FactorMatch({ seed, onEnd }: { seed: number; onEnd: End }) {
  const r = useMemo(() => rng(seed), [seed]);
  const pairs = useMemo(() => makeFactorPairs(r, 5), [r]);
  const right = useMemo(() => shuffle(r, pairs.map((_, i) => i)), [pairs, r]);
  const [sel, setSel] = useState<number | null>(null); const [done, setDone] = useState<Set<number>>(new Set()); const [miss, setMiss] = useState(0); const [bad, setBad] = useState<number | null>(null);
  function tapRight(j: number) {
    if (sel === null) return;
    if (j === sel) { sfx.correct(); const d = new Set(done).add(j); setDone(d); setSel(null); if (d.size === pairs.length) setTimeout(() => onEnd(Math.max(0, pairs.length * 2 - miss), pairs.length * 2), 500); }
    else { sfx.wrong(); setMiss(miss + 1); setBad(j); setTimeout(() => setBad(null), 500); }
  }
  return (
    <div className="mt-4 grid gap-3">
      <div className="flex justify-between text-sm font-black"><span className="chip">✅ {done.size}/{pairs.length}</span><span className="chip">❌ {miss}</span></div>
      <div className="grid grid-cols-2 gap-3">
        <div className="grid gap-2">{pairs.map((p, i) => (
          <button key={i} disabled={done.has(i)} onClick={() => setSel(i)} className={`rounded-2xl p-3 text-left font-mono text-sm font-black shadow ${done.has(i) ? 'bg-emerald-100 opacity-50 dark:bg-emerald-900/30' : sel === i ? 'bg-brand text-white' : 'bg-white dark:bg-slate-800'}`}>{p.expr}</button>))}</div>
        <div className="grid gap-2">{right.map((j) => (
          <motion.button key={j} animate={bad === j ? { x: [0, -8, 8, 0] } : {}} disabled={done.has(j)} onClick={() => tapRight(j)} className={`rounded-2xl p-3 text-left font-mono text-sm font-black shadow ${done.has(j) ? 'bg-emerald-100 opacity-50 dark:bg-emerald-900/30' : 'bg-white dark:bg-slate-800'}`}>{pairs[j].factored}</motion.button>))}</div>
      </div>
      <p className="text-center text-xs text-slate-500">Tip: expand the brackets in your head to check.</p>
    </div>);
}

// ---------------------------------------------------------------- Scale Quest
function ScaleQuest({ seed, onEnd }: { seed: number; onEnd: End }) {
  const r = useMemo(() => rng(seed), [seed]);
  const ROUNDS = 8;
  const [k, setK] = useState(0); const [score, setScore] = useState(0);
  const [item, setItem] = useState(() => makeScale(r)); const [chosen, setChosen] = useState<number | null>(null);
  function choose(o: number) {
    if (chosen !== null) return; setChosen(o);
    const ok = o === item.km; if (ok) { sfx.correct(); setScore((s) => s + 1); } else sfx.wrong();
    setTimeout(() => { if (k + 1 >= ROUNDS) onEnd(score + (ok ? 1 : 0), ROUNDS); else { setK(k + 1); setItem(makeScale(r)); setChosen(null); } }, 1400);
  }
  return (
    <div className="mt-4 grid gap-4">
      <div className="flex justify-between"><span className="chip">Round {k + 1}/{ROUNDS}</span><span className="chip">⭐ {score}</span></div>
      <div className="card p-5 text-center">
        <p className="text-sm font-bold text-slate-500">Map scale</p><p className="text-2xl font-black">1 : {item.ratio.toLocaleString()}</p>
        <div className="mx-auto my-4 flex max-w-xs items-center gap-2"><span>📍</span><div className="h-1.5 flex-1 rounded bg-brand" /><span>🏁</span></div>
        <p className="font-bold">Map distance: <b>{item.mapCm} cm</b>. What is the real distance?</p>
        {chosen !== null && <p className="mt-2 text-xs font-bold text-slate-600 dark:text-slate-300">{item.mapCm} cm × {item.ratio.toLocaleString()} = {(item.mapCm * item.ratio).toLocaleString()} cm = {item.km} km (÷ 100 000)</p>}
      </div>
      <div className="grid grid-cols-2 gap-2">{item.options.map((o) => (
        <button key={o} onClick={() => choose(o)} className={`rounded-2xl p-4 text-lg font-black shadow ${chosen === null ? 'bg-white dark:bg-slate-800' : o === item.km ? 'bg-emerald-500 text-white' : o === chosen ? 'bg-rose-500 text-white' : 'bg-white opacity-50 dark:bg-slate-800'}`}>{o} km</button>))}</div>
    </div>);
}

// ---------------------------------------------------------------- Peribahasa Pairs (memory)
function Pairs({ seed, onEnd }: { seed: number; onEnd: End }) {
  const r = useMemo(() => rng(seed), [seed]);
  const chosen = useMemo(() => shuffle(r, [...SIMPULAN, ...PERIBAHASA]).slice(0, 6), [r]);
  const cards = useMemo(() => shuffle(r, chosen.flatMap(([p, m], i) => [{ pair: i, text: p, kind: 'phrase' as const }, { pair: i, text: m, kind: 'meaning' as const }])), [chosen, r]);
  const [open, setOpen] = useState<number[]>([]); const [matched, setMatched] = useState<Set<number>>(new Set()); const [moves, setMoves] = useState(0);
  function flip(i: number) {
    if (open.length === 2 || open.includes(i) || matched.has(cards[i].pair)) return;
    const o = [...open, i]; setOpen(o);
    if (o.length === 2) {
      setMoves(moves + 1);
      const [a, b] = o;
      if (cards[a].pair === cards[b].pair && cards[a].kind !== cards[b].kind) {
        sfx.correct(); const m = new Set(matched).add(cards[a].pair); setMatched(m); setOpen([]);
        if (m.size === chosen.length) setTimeout(() => onEnd(Math.max(1, 12 - Math.max(0, moves + 1 - 6)), 12), 600);
      } else { setTimeout(() => setOpen([]), 1100); }
    }
  }
  return (
    <div className="mt-4 grid gap-3">
      <div className="flex justify-between"><span className="chip">Pairs {matched.size}/{chosen.length}</span><span className="chip">Moves {moves}</span></div>
      <div className="grid grid-cols-3 gap-2">{cards.map((c, i) => {
        const shown = open.includes(i) || matched.has(c.pair);
        return (<motion.button key={i} onClick={() => flip(i)} animate={{ rotateY: shown ? 0 : 180 }} transition={{ duration: 0.3 }}
          className={`grid min-h-24 place-items-center rounded-2xl p-2 text-center text-[11px] font-black leading-tight shadow ${matched.has(c.pair) ? 'bg-emerald-100 dark:bg-emerald-900/30' : shown ? (c.kind === 'phrase' ? 'bg-sun/30' : 'bg-sky/20') : 'bg-gradient-to-br from-brand to-bubble text-white'}`}>
          {shown ? c.text : '❓'}</motion.button>);
      })}</div>
      <p className="text-center text-xs text-slate-500">Yellow = phrase · Blue = meaning</p>
    </div>);
}

// ---------------------------------------------------------------- Order It (uses published 'order' questions)
function OrderIt({ seed, onEnd }: { seed: number; onEnd: End }) {
  const [qs, setQs] = useState<Question[] | null>(null);
  useEffect(() => {
    Promise.all(['f2-sj', 'f2-sc', 'f2-mt', 'f2-gg'].map((s) => getPracticeQuestions({ subjectId: s }).catch(() => [] as Question[]))).then((lists) => {
      const all = lists.flat().filter((q) => q.type === 'order' && q.key);
      setQs(shuffle(rng(seed), all).slice(0, 5));
    });
  }, [seed]);
  const [k, setK] = useState(0); const [picked, setPicked] = useState<string[]>([]); const [score, setScore] = useState(0); const [checked, setChecked] = useState<boolean | null>(null);
  if (!qs) return <Spinner />;
  if (qs.length === 0) return <Empty icon="📜" title="No ordering questions downloaded" text="Open a lesson while online first." />;
  const q = qs[k]; const items = shuffle(rng(seed + k), q.prompt.items ?? []);
  function check() {
    const ok = grade(q.type, q.key, { order: picked }); setChecked(ok);
    if (ok) { sfx.correct(); setScore(score + 1); } else sfx.wrong();
  }
  function next() { if (k + 1 >= qs!.length) onEnd(score, qs!.length); else { setK(k + 1); setPicked([]); setChecked(null); } }
  const correctOrder = (q.key as { order?: string[] }).order ?? [];
  return (
    <div className="mt-4 grid gap-3">
      <div className="flex justify-between"><span className="chip">Round {k + 1}/{qs.length}</span><span className="chip">⭐ {score}</span></div>
      <div className="card p-4"><p className="font-black">{q.prompt.text}</p>
        <ol className="mt-3 grid min-h-12 gap-1">{picked.map((p, i) => <li key={p} className="rounded-xl bg-brand-100 p-2 text-sm font-bold dark:bg-slate-700">{i + 1}. {p}</li>)}</ol></div>
      <div className="grid gap-2">{items.filter((x) => !picked.includes(x)).map((x) => <button key={x} disabled={checked !== null} onClick={() => setPicked([...picked, x])} className="rounded-2xl bg-white p-3 text-left text-sm font-bold shadow dark:bg-slate-800">{x}</button>)}</div>
      {checked === null ? (
        <div className="grid grid-cols-2 gap-2"><button className="btn-ghost" onClick={() => setPicked([])}>Reset</button><button className="btn-primary" disabled={picked.length !== items.length} onClick={check}>Check</button></div>
      ) : (<>
        <p className={`rounded-2xl p-3 text-sm font-bold ${checked ? 'bg-emerald-50 text-emerald-800' : 'bg-rose-50 text-rose-800'}`}>{checked ? '✔ Perfect order!' : `✘ Correct order: ${correctOrder.join(' → ')}`}</p>
        <button className="btn-primary" onClick={next}>Next</button></>)}
    </div>);
}

// ---------------------------------------------------------------- Question Sprint (Tense Detective)
function QuestionSprint({ seed, onEnd, chapterId }: { seed: number; onEnd: End; chapterId: string }) {
  const [qs, setQs] = useState<Question[] | null>(null);
  useEffect(() => { getPracticeQuestions({ chapterId }).then((l) => setQs(shuffle(rng(seed), l.filter((q) => q.type === 'mcq' || q.type === 'tf')))).catch(() => setQs([])); }, [chapterId, seed]);
  const [k, setK] = useState(0); const [score, setScore] = useState(0); const [streak, setStreak] = useState(0); const [flash, setFlash] = useState<boolean | null>(null);
  const done = useRef(false); const n = useRef(0);
  const [left] = useCountdown(60, () => { if (!done.current) { done.current = true; onEnd(score, Math.max(1, n.current * 2)); } });
  if (!qs) return <Spinner />;
  if (qs.length === 0) return <Empty icon="🕵️" title="Questions not downloaded" text="Open the English Tenses lesson while online first." />;
  const q = qs[k % qs.length];
  function answer(a: { choice?: number; value?: boolean }) {
    const ok = grade(q.type, q.key, a); n.current++;
    setFlash(ok); setTimeout(() => setFlash(null), 400);
    if (ok) { sfx.correct(); setScore(score + 1 + (streak >= 2 ? 1 : 0)); setStreak(streak + 1); } else { sfx.wrong(); setStreak(0); }
    setK(k + 1);
  }
  return (
    <div className="mt-4 grid gap-3">
      <div className="flex justify-between"><span className="chip">⭐ {score}</span>{streak >= 2 && <span className="chip bg-sun text-ink">🔥 x2</span>}<Timer left={left} /></div>
      <AnimatePresence mode="wait"><motion.div key={k} initial={{ opacity: 0, x: 30 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -30 }} className={`card p-5 ${flash === true ? 'ring-4 ring-emerald-400' : flash === false ? 'ring-4 ring-rose-400' : ''}`}>
        <p className="text-lg font-black">{q.prompt.text}</p>
        <div className="mt-3 grid gap-2">
          {q.type === 'mcq' && q.prompt.options?.map((o, i) => <button key={i} onClick={() => answer({ choice: i })} className="rounded-2xl bg-slate-50 p-3 text-left font-bold dark:bg-slate-900/40">{o}</button>)}
          {q.type === 'tf' && <div className="grid grid-cols-2 gap-2"><button className="btn-secondary" onClick={() => answer({ value: true })}>True</button><button className="btn-secondary" onClick={() => answer({ value: false })}>False</button></div>}
        </div>
      </motion.div></AnimatePresence>
    </div>);
}

// ---------------------------------------------------------------- Bio Sort
function BioSort({ seed, onEnd }: { seed: number; onEnd: End }) {
  const list = useMemo(() => shuffle(rng(seed), ANIMALS).slice(0, 12), [seed]);
  const [k, setK] = useState(0); const [score, setScore] = useState(0); const [fb, setFb] = useState<string | null>(null);
  const a = list[k];
  function put(vert: boolean) {
    const ok = vert === a.vertebrate;
    if (ok) { sfx.correct(); setScore(score + 1); setFb(null); } else { sfx.wrong(); setFb(`${a.name} is ${a.vertebrate ? 'a vertebrate (has a backbone)' : 'an invertebrate (no backbone)'}.`); }
    setTimeout(() => { setFb(null); if (k + 1 >= list.length) onEnd(score + (ok ? 1 : 0), list.length); else setK(k + 1); }, ok ? 300 : 1600);
  }
  return (
    <div className="mt-4 grid gap-4">
      <div className="flex justify-between"><span className="chip">{k + 1}/{list.length}</span><span className="chip">⭐ {score}</span></div>
      <AnimatePresence mode="wait"><motion.div key={k} initial={{ y: -80, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ scale: 0.5, opacity: 0 }} className="card grid place-items-center p-8">
        <span className="text-7xl">{a.emoji}</span><p className="mt-2 font-black">{a.name}</p></motion.div></AnimatePresence>
      {fb && <p className="rounded-2xl bg-rose-50 p-3 text-center text-sm font-bold text-rose-800">{fb}</p>}
      <div className="grid grid-cols-2 gap-3">
        <button className="rounded-3xl bg-sky/20 p-5 font-black shadow" onClick={() => put(true)} disabled={!!fb}>🦴 Vertebrate<br /><span className="text-xs font-bold">has a backbone</span></button>
        <button className="rounded-3xl bg-mint/20 p-5 font-black shadow" onClick={() => put(false)} disabled={!!fb}>🐚 Invertebrate<br /><span className="text-xs font-bold">no backbone</span></button>
      </div>
    </div>);
}
