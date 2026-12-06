// Lesson player: swipeable cards (concept, term, worked example, real world, memory trick, checkpoint question).
// Checkpoints are graded instantly offline (practice keys) and recorded through record_answer (queued when offline).
import { AnimatePresence, motion } from 'framer-motion';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useAuth } from '@/lib/auth';
import { useT } from '@/lib/i18n';
import { rpc, supabase, friendlyError } from '@/lib/supabase';
import { getChapter, getLesson, getPracticeQuestions, title } from '@/lib/curriculum';
import { enqueue } from '@/lib/offline';
import { grade, describeKey } from '@/lib/grade';
import { sfx, speak } from '@/lib/sound';
import type { Answer, Chapter, Lesson, LessonCard, Question, Subchapter } from '@/lib/types';
import { useStage } from '@/characters/Stage';
import { Visual } from '@/components/Visual';
import { RichText } from '@/components/RichText';
import { QuestionView, isAnswered } from '@/components/QuestionView';
import { Bar, ErrorBox, Spinner, XpPop, Empty } from '@/components/ui';

const CARD_META: Record<LessonCard['type'], { icon: string; label: string; color: string }> = {
  concept: { icon: '💡', label: 'Concept', color: '#7C3AED' }, term: { icon: '📖', label: 'Key term', color: '#0EA5E9' },
  example: { icon: '🧮', label: 'Worked example', color: '#10B981' }, realworld: { icon: '🌍', label: 'Real world', color: '#F59E0B' },
  memory: { icon: '🪄', label: 'Memory trick', color: '#EC4899' }, check: { icon: '✅', label: 'Checkpoint', color: '#7C3AED' },
};

function cardText(c: LessonCard): string {
  switch (c.type) {
    case 'concept': case 'realworld': case 'memory': return `${c.title}. ${c.body}`;
    case 'term': return `${c.term}. ${c.meaning}`;
    case 'example': return `${c.title}. ${c.problem}. ${c.steps.join('. ')}. ${c.answer}`;
    default: return '';
  }
}

export function LessonPage() {
  const { subId = '' } = useParams();
  const { student, updateSettings } = useAuth();
  const { lang, t } = useT();
  const nav = useNavigate();
  const { react, setTutorContext, openTutor } = useStage();
  const [lesson, setLesson] = useState<Lesson | null | undefined>(undefined);
  const [chapter, setChapter] = useState<Chapter | null>(null);
  const [sub, setSub] = useState<Subchapter | null>(null);
  const [siblings, setSiblings] = useState<Subchapter[]>([]);
  const [qs, setQs] = useState<Record<string, Question>>({});
  const [i, setI] = useState(0); const [dir, setDir] = useState(1);
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [result, setResult] = useState<{ correct: boolean; explanation: string } | null>(null);
  const [tries, setTries] = useState(0); const [hint, setHint] = useState(false);
  const [solved, setSolved] = useState<Set<number>>(new Set());
  const [done, setDone] = useState<{ xp: number } | null>(null);
  const [error, setError] = useState('');
  const [xpPop, setXpPop] = useState(0);
  const alt = !!student?.settings.showAlt;
  const startX = useRef<number | null>(null);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const l = await getLesson(subId);
        if (!alive) return; setLesson(l);
        const chId = subId.replace(/-[^-]+$/, '');
        const { chapter: ch, subchapters } = await getChapter(chId);
        setChapter(ch); setSiblings(subchapters); setSub(subchapters.find((s) => s.id === subId) ?? null);
        setTutorContext({ subjectId: ch.subject_id, chapterId: ch.id, subchapterId: subId });
        const qids = (l?.cards ?? []).filter((c): c is { type: 'check'; qid: string } => c.type === 'check').map((c) => c.qid);
        if (qids.length) { const list = await getPracticeQuestions({ ids: qids }); setQs(Object.fromEntries(list.map((q) => [q.id, q]))); }
        if (student && navigator.onLine) {
          const { data } = await supabase.from('lesson_progress').select('card_index, completed_at').eq('student_id', student.id).eq('subchapter_id', subId).maybeSingle();
          if (data && !data.completed_at && data.card_index > 0 && data.card_index < (l?.cards.length ?? 0)) setI(data.card_index);
        }
      } catch (e) { setError(friendlyError(e)); }
    })();
    return () => { alive = false; };
  }, [subId]); // eslint-disable-line react-hooks/exhaustive-deps

  const cards = lesson?.cards ?? [];
  const card = cards[i];
  const q = card?.type === 'check' ? qs[card.qid] : undefined;
  const mustSolve = card?.type === 'check' && !solved.has(i);

  useEffect(() => { setAnswer(null); setResult(null); setTries(0); setHint(false); }, [i]);
  useEffect(() => { if (q) setTutorContext({ subjectId: q.subject_id, chapterId: q.chapter_id, subchapterId: subId, question: q }); }, [q]); // eslint-disable-line react-hooks/exhaustive-deps

  // Save position (debounced) so students can resume on any device.
  useEffect(() => {
    if (!lesson) return;
    const tm = setTimeout(() => {
      if (navigator.onLine) void rpc('save_lesson_position', { p_sub: subId, p_card: i }).catch(() => {});
      else void enqueue({ kind: 'position', id: crypto.randomUUID(), args: { p_sub: subId, p_card: i } });
    }, 800);
    return () => clearTimeout(tm);
  }, [i, lesson, subId]);

  useEffect(() => { if (student?.settings.tts && card && card.type !== 'check') speak(cardText(card), lang); }, [i, card]); // eslint-disable-line react-hooks/exhaustive-deps

  function go(d: number) {
    if (d > 0 && mustSolve) return;
    const n = i + d; if (n < 0 || n >= cards.length) return;
    sfx.tap(); setDir(d); setI(n);
  }

  async function check(idk = false) {
    if (!q) return;
    const correct = !idk && grade(q.type, q.key, answer);
    setResult({ correct, explanation: q.explanation });
    setTries((x) => x + 1);
    if (correct) { sfx.correct(); setSolved((s) => new Set(s).add(i)); react('correct'); }
    else { sfx.wrong(); react(idk ? 'idk' : 'wrong'); }
    const args = { p_question: q.id, p_answer: answer ?? {}, p_context: 'checkpoint', p_used_hint: hint, p_idk: idk };
    const id = crypto.randomUUID();
    if (navigator.onLine) {
      try { const r = await rpc<{ xp: number }>('record_answer', { ...args, p_client_event: id }); if (r.xp) setXpPop(r.xp); }
      catch { void enqueue({ kind: 'answer', id, args }); }
    } else void enqueue({ kind: 'answer', id, args });
  }

  async function finish() {
    try {
      const r = navigator.onLine ? await rpc<{ xp: number }>('complete_subchapter', { p_sub: subId }) : { xp: 0 };
      setDone(r); react('perfect'); sfx.levelUp();
    } catch (e) { setError(friendlyError(e)); }
  }

  const nextSub = useMemo(() => { const idx = siblings.findIndex((s) => s.id === subId); return siblings.slice(idx + 1)[0]; }, [siblings, subId]);

  if (error) return <div className="p-4"><ErrorBox error={error} /></div>;
  if (lesson === undefined) return <Spinner label="Opening lesson…" />;
  if (lesson === null) return <div className="p-4"><Empty icon="🚧" title="Lesson coming soon" text="This subchapter's lesson hasn't been written and reviewed yet." action={<button className="btn-secondary" onClick={() => nav(-1)}>Back</button>} /></div>;

  if (done) {
    return (
      <div className="grid min-h-dvh place-items-center p-6 text-center">
        <motion.div initial={{ scale: 0.8, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} className="card w-full p-6">
          <p className="text-6xl">🎉</p>
          <h1 className="h1 mt-2">Subchapter complete!</h1>
          <p className="mt-1 font-bold text-slate-500">{sub && `${sub.number} ${title(sub, lang)}`}</p>
          {done.xp > 0 ? <p className="mt-3 text-2xl font-black text-brand">+{done.xp} XP</p> : <p className="mt-3 text-sm text-slate-500">(XP for this subchapter was already earned — great revision!)</p>}
          <div className="mt-5 grid gap-2">
            {nextSub && <button className="btn-primary" onClick={() => nav(`/lesson/${nextSub.id}`)}>Next: {nextSub.number} {title(nextSub, lang)}</button>}
            {chapter && <button className="btn-secondary" onClick={() => nav(`/practice/${chapter.id}?sub=${subId}`)}>Practise this subchapter</button>}
            {chapter && <button className="btn-ghost" onClick={() => nav(`/chapter/${chapter.id}`)}>Back to chapter</button>}
          </div>
        </motion.div>
      </div>);
  }

  const meta = CARD_META[card.type];
  return (
    <div className="flex min-h-dvh flex-col p-4">
      {xpPop > 0 && <XpPop key={xpPop + i} amount={xpPop} />}
      <header className="flex items-center gap-3">
        <button className="grid h-10 w-10 place-items-center rounded-xl bg-white text-lg shadow dark:bg-slate-800" onClick={() => chapter && nav(`/chapter/${chapter.id}`)} aria-label="Close lesson">✕</button>
        <div className="flex-1"><p className="truncate text-xs font-black text-slate-500">{sub ? `${sub.number} ${title(sub, lang)}` : ''}</p><Bar value={((i + 1) / cards.length) * 100} /></div>
        <span className="text-xs font-black text-slate-500">{i + 1}/{cards.length}</span>
      </header>

      <div className="mt-2 flex gap-2 overflow-x-auto pb-1 text-xs">
        <button className={`chip ${alt ? 'bg-brand text-white' : ''}`} onClick={() => updateSettings({ showAlt: !alt })}>🌐 {lang === 'ms' ? 'English help' : 'Bantuan BM'}</button>
        {card.type !== 'check' && <button className="chip" onClick={() => speak(cardText(card), lang)}>🔊 Read aloud</button>}
        <button className="chip" onClick={() => openTutor('Make it simpler')}>🙋 Explain simpler</button>
      </div>

      <div className="relative mt-3 flex-1" onTouchStart={(e) => { startX.current = e.touches[0].clientX; }}
        onTouchEnd={(e) => { if (startX.current === null) return; const dx = e.changedTouches[0].clientX - startX.current; if (Math.abs(dx) > 60) go(dx < 0 ? 1 : -1); startX.current = null; }}>
        <AnimatePresence mode="wait" custom={dir}>
          <motion.article key={i} custom={dir} initial={{ x: dir * 80, opacity: 0 }} animate={{ x: 0, opacity: 1 }} exit={{ x: -dir * 80, opacity: 0 }} transition={{ duration: 0.25 }}
            className="card grid gap-3 p-5">
            <p className="text-xs font-black uppercase tracking-wide" style={{ color: meta.color }}>{meta.icon} {meta.label}</p>
            <CardBody card={card} alt={alt} glossary={chapter?.glossary ?? []} />
            {card.type === 'check' && (q ? (
              <div className="grid gap-3">
                <QuestionView id={q.id} type={q.type} prompt={q.prompt} value={answer} onChange={(a) => { setAnswer(a); if (result && !result.correct) setResult(null); }} disabled={!!result?.correct}
                  reveal={result ? { correct: result.correct, correctChoice: result.correct && q.type === 'mcq' ? (q.key as { correct: number }).correct : undefined } : null} />
                {hint && q.hint && <p className="rounded-2xl bg-sun/15 p-3 text-sm font-bold">💡 {q.hint}</p>}
                {result && (
                  <motion.div initial={{ scale: 0.95, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} className={`rounded-2xl p-3 text-sm font-bold ${result.correct ? 'bg-emerald-50 text-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-200' : 'bg-rose-50 text-rose-800 dark:bg-rose-900/30 dark:text-rose-200'}`}>
                    <p className="text-base font-black">{result.correct ? `✔ ${t('correct')}` : `✘ ${t('notQuite')}`}</p>
                    {(result.correct || tries >= 2) && <p className="mt-1">{!result.correct && <>Answer: <b>{describeKey(q.type, q.key, q.prompt)}</b>. </>}{result.explanation}</p>}
                    {!result.correct && tries < 2 && <p className="mt-1">Have another go{q.hint && !hint ? ' — or use a hint' : ''}.</p>}
                  </motion.div>)}
                {!result?.correct && (
                  <div className="grid grid-cols-3 gap-2">
                    <button className="btn-ghost text-sm" onClick={() => setHint(true)} disabled={!q.hint || hint}>💡 Hint</button>
                    <button className="btn-ghost text-sm" onClick={() => { void check(true); setSolved((s) => new Set(s).add(i)); }}>🤷 {t('idk')}</button>
                    <button className="btn-primary text-sm" onClick={() => check()} disabled={!isAnswered(q.type, answer, q.prompt)}>{t('check')}</button>
                  </div>)}
                {result && !result.correct && tries >= 2 && !solved.has(i) && <button className="btn-secondary text-sm" onClick={() => setSolved((s) => new Set(s).add(i))}>Understood — continue</button>}
              </div>
            ) : <p className="text-sm text-slate-500">Loading question… (needs to be downloaded once while online)</p>)}
          </motion.article>
        </AnimatePresence>
      </div>

      <footer className="sticky bottom-0 mt-4 grid grid-cols-2 gap-3 bg-gradient-to-t from-[var(--bg,transparent)] pb-2 pt-2">
        <button className="btn-secondary" onClick={() => go(-1)} disabled={i === 0}>‹ {t('back')}</button>
        {i < cards.length - 1
          ? <button className="btn-primary" onClick={() => go(1)} disabled={mustSolve}>{mustSolve ? 'Answer to continue' : `${t('next')} ›`}</button>
          : <button className="btn-primary" onClick={finish} disabled={mustSolve}>Finish 🎉</button>}
      </footer>
    </div>
  );
}

function CardBody({ card, alt, glossary }: { card: LessonCard; alt: boolean; glossary: Chapter['glossary'] }) {
  const altBox = (a?: string) => alt && a ? <p className="rounded-2xl bg-slate-50 p-3 text-sm italic text-slate-600 dark:bg-slate-900/40 dark:text-slate-300">🌐 {a}</p> : null;
  switch (card.type) {
    case 'concept': case 'realworld':
      return (<><h2 className="text-xl font-black">{card.title}</h2><RichText text={card.body} glossary={glossary} className="text-base leading-relaxed" />
        {card.visual && <div className="rounded-2xl bg-slate-50 p-4 dark:bg-slate-900/40"><Visual v={card.visual} /></div>}{altBox(card.alt)}</>);
    case 'term':
      return (<><h2 className="text-2xl font-black text-sky-600 dark:text-sky-300">{card.term}</h2><RichText text={card.meaning} glossary={glossary} className="text-base leading-relaxed" />{altBox(card.alt)}</>);
    case 'example':
      return (<><h2 className="text-xl font-black">{card.title}</h2><p className="rounded-2xl bg-slate-50 p-3 font-bold dark:bg-slate-900/40"><RichText text={card.problem} glossary={glossary} /></p>
        <ol className="grid gap-2">{card.steps.map((s, k) => (
          <motion.li key={k} initial={{ opacity: 0, x: -10 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: 0.3 + k * 0.35 }} className="flex gap-2 text-sm font-semibold">
            <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-emerald-500 text-xs font-black text-white">{k + 1}</span><RichText text={s} glossary={glossary} /></motion.li>))}</ol>
        <motion.p initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.4 + card.steps.length * 0.35 }} className="rounded-2xl bg-emerald-50 p-3 font-black text-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-200">✔ {card.answer}</motion.p>{altBox(card.alt)}</>);
    case 'memory':
      return (<><h2 className="text-xl font-black">{card.title}</h2><RichText text={card.body} glossary={glossary} className="rounded-2xl bg-bubble/10 p-4 text-base font-bold leading-relaxed" />{altBox(card.alt)}</>);
    case 'check':
      return <h2 className="text-lg font-black">Quick check — can you answer this?</h2>;
  }
}
