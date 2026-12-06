// Chapter hub: the 8-stage teaching flow.
// 1 Intro → 2 Subchapters (lessons with checkpoints) → 3 Recap & mind map → 4 Practice → 5 Chapter test → 6 Review & revision.
import { motion } from 'framer-motion';
import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useAuth } from '@/lib/auth';
import { useT } from '@/lib/i18n';
import { rpc, supabase, friendlyError } from '@/lib/supabase';
import { getChapter, title } from '@/lib/curriculum';
import { speak } from '@/lib/sound';
import type { Chapter, Subchapter } from '@/lib/types';
import { useStage } from '@/characters/Stage';
import { Visual } from '@/components/Visual';
import { RichText } from '@/components/RichText';
import { Badge, ErrorBox, PageHeader, Spinner, XpPop } from '@/components/ui';

interface Prog { intro_done_at: string | null; recap_done_at: string | null; practice_done_at: string | null; best_assessment: number | null; mastered_at: string | null }
interface LP { subchapter_id: string; card_index: number; completed_at: string | null }

const STAGES = ['Intro', 'Lessons', 'Recap', 'Practice', 'Test', 'Review'] as const;

export function ChapterPage() {
  const { chapterId = '' } = useParams();
  const { student } = useAuth();
  const { lang } = useT();
  const nav = useNavigate();
  const { react, setTutorContext } = useStage();
  const [data, setData] = useState<{ chapter: Chapter; subchapters: Subchapter[] } | null>(null);
  const [withLesson, setWithLesson] = useState<Set<string>>(new Set());
  const [prog, setProg] = useState<Prog | null>(null);
  const [lp, setLp] = useState<Record<string, LP>>({});
  const [view, setView] = useState<'hub' | 'intro' | 'recap'>('hub');
  const [error, setError] = useState(''); const [msg, setMsg] = useState(''); const [xp, setXp] = useState(0);
  const [bookmarked, setBookmarked] = useState(false);
  const alt = student?.settings.showAlt;

  async function load() {
    try {
      const d = await getChapter(chapterId); setData(d);
      setTutorContext({ subjectId: d.chapter.subject_id, chapterId });
      const ids = d.subchapters.map((s) => s.id);
      if (navigator.onLine && student) {
        const [l, p, lps, b] = await Promise.all([
          supabase.from('lessons').select('subchapter_id').in('subchapter_id', ids),
          supabase.from('chapter_progress').select('*').eq('student_id', student.id).eq('chapter_id', chapterId).maybeSingle(),
          supabase.from('lesson_progress').select('*').eq('student_id', student.id).in('subchapter_id', ids),
          supabase.from('bookmarks').select('target').eq('student_id', student.id).eq('target', chapterId).maybeSingle(),
        ]);
        setWithLesson(new Set(((l.data ?? []) as { subchapter_id: string }[]).map((x) => x.subchapter_id)));
        setProg(p.data as Prog | null);
        setLp(Object.fromEntries(((lps.data ?? []) as LP[]).map((x) => [x.subchapter_id, x])));
        setBookmarked(!!b.data);
      } else {
        setWithLesson(new Set(d.chapter.content_status === 'structure_only' ? [] : ids));
      }
    } catch (e) { setError(friendlyError(e)); }
  }
  useEffect(() => { void load(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [chapterId, student?.id]);

  async function finishStage(stage: 'intro' | 'recap') {
    setMsg('');
    try {
      const r = await rpc<{ xp: number }>('complete_chapter_stage', { p_chapter: chapterId, p_stage: stage });
      if (r.xp) { setXp(r.xp); react('mission'); }
      setView('hub'); void load();
    } catch (e) { setMsg(friendlyError(e)); }
  }
  async function toggleBookmark() {
    if (!student) return;
    if (bookmarked) await supabase.from('bookmarks').delete().eq('student_id', student.id).eq('target', chapterId);
    else await supabase.from('bookmarks').insert({ student_id: student.id, target: chapterId });
    setBookmarked(!bookmarked);
  }

  if (error) return <div className="p-4"><ErrorBox error={error} onRetry={load} /></div>;
  if (!data) return <Spinner />;
  const { chapter: c, subchapters } = data;
  const lessonSubs = subchapters.filter((s) => withLesson.has(s.id));
  const subsDone = lessonSubs.filter((s) => lp[s.id]?.completed_at).length;
  const stageDone = [!!prog?.intro_done_at, lessonSubs.length > 0 && subsDone === lessonSubs.length, !!prog?.recap_done_at, !!prog?.practice_done_at, (prog?.best_assessment ?? 0) > 0, !!prog?.mastered_at];

  if (c.content_status === 'structure_only') {
    return (
      <div className="p-4">
        <PageHeader title={`${c.number}. ${title(c, lang)}`} subtitle={lang === 'ms' ? c.title_en : c.title_ms} back={`/learn/${c.subject_id}`} />
        <div className="card p-5 text-center">
          <p className="text-5xl">🚧</p>
          <h2 className="h2 mt-2">Lessons for this chapter are coming soon</h2>
          <p className="mt-2 text-sm text-slate-500">We only publish lessons after checking them against the official syllabus. This chapter's title is listed so you can see the whole year, but its lessons haven't been written and reviewed yet.</p>
          <div className="mt-3 flex justify-center gap-1"><Badge status={c.verification} /></div>
          {c.source_note && <p className="mt-2 text-xs text-slate-400">{c.source_note}</p>}
          {subchapters.length > 0 && <ul className="mt-4 grid gap-1 text-left text-sm">{subchapters.map((s) => <li key={s.id} className="rounded-xl bg-slate-50 p-2 font-bold dark:bg-slate-900/40">{s.number} {title(s, lang)}</li>)}</ul>}
        </div>
      </div>);
  }

  if (view === 'intro') {
    const i = c.intro;
    return (
      <div className="p-4">
        <PageHeader title="Chapter introduction" subtitle={title(c, lang)} right={<button className="chip" onClick={() => setView('hub')}>✕</button>} back={false} />
        <motion.div initial={{ y: 10, opacity: 0 }} animate={{ y: 0, opacity: 1 }} className="card grid gap-4 p-5">
          {i.why && <section><h3 className="h2">💡 Why this matters</h3><RichText className="mt-1" text={i.why} glossary={c.glossary} /></section>}
          {i.overview && <section><h3 className="h2">🗺️ What you'll learn</h3><RichText className="mt-1" text={i.overview} glossary={c.glossary} /></section>}
          {i.objectives?.length ? <section><h3 className="h2">🎯 Learning objectives</h3><ul className="mt-1 list-disc pl-5 text-sm font-semibold">{i.objectives.map((o) => <li key={o}>{o}</li>)}</ul></section> : null}
          {i.keyConcepts?.length ? <section><h3 className="h2">🔑 Key concepts</h3><div className="mt-2 flex flex-wrap gap-2">{i.keyConcepts.map((k) => <span key={k} className="chip bg-brand-100 text-brand-700 dark:bg-slate-700 dark:text-brand-200">{k}</span>)}</div></section> : null}
          {alt && i.alt && <p className="rounded-2xl bg-slate-50 p-3 text-sm italic dark:bg-slate-900/40">{i.alt}</p>}
          <button className="chip w-fit" onClick={() => speak([i.why, i.overview].filter(Boolean).join('. '), lang)}>🔊 Read aloud</button>
        </motion.div>
        {msg && <p className="mt-3 text-sm font-bold text-rose-600">{msg}</p>}
        <button className="btn-primary mt-4 w-full py-4" onClick={() => finishStage('intro')}>Got it — start the lessons</button>
      </div>);
  }

  if (view === 'recap') {
    const r = c.recap;
    return (
      <div className="p-4">
        <PageHeader title="Recap & mind map" subtitle={title(c, lang)} right={<button className="chip" onClick={() => setView('hub')}>✕</button>} back={false} />
        <div className="grid gap-3">
          {r.mindmap && <div className="card p-4"><h3 className="h2 mb-2">🧠 Mind map</h3><Visual v={r.mindmap} /></div>}
          {r.summary?.length ? <div className="card p-4"><h3 className="h2">📌 Summary</h3><ul className="mt-1 list-disc pl-5 text-sm font-semibold">{r.summary.map((s) => <li key={s}><RichText text={s} glossary={c.glossary} /></li>)}</ul></div> : null}
          {r.facts?.length ? <div className="card p-4"><h3 className="h2">⭐ Key facts</h3><ul className="mt-1 list-disc pl-5 text-sm font-semibold">{r.facts.map((s) => <li key={s}>{s}</li>)}</ul></div> : null}
          {r.formulas?.length ? <div className="card p-4"><h3 className="h2">🧮 Formulas</h3><ul className="mt-1 grid gap-1 font-mono text-sm font-bold">{r.formulas.map((s) => <li key={s} className="rounded-xl bg-slate-50 p-2 dark:bg-slate-900/40">{s}</li>)}</ul></div> : null}
          {r.memory?.length ? <div className="card p-4"><h3 className="h2">🪄 Memory tricks</h3><ul className="mt-1 list-disc pl-5 text-sm font-semibold">{r.memory.map((s) => <li key={s}>{s}</li>)}</ul></div> : null}
          {c.glossary.length > 0 && <div className="card p-4"><h3 className="h2">📖 Glossary</h3><dl className="mt-1 grid gap-1 text-sm">{c.glossary.map((g) => <div key={g.term}><dt className="inline font-black">{g.term}: </dt><dd className="inline">{g.meaning}{alt && g.meaning_alt ? ` (${g.meaning_alt})` : ''}</dd></div>)}</dl></div>}
        </div>
        {msg && <p className="mt-3 text-sm font-bold text-rose-600">{msg}</p>}
        <button className="btn-primary mt-4 w-full py-4" onClick={() => finishStage('recap')}>Finish recap</button>
      </div>);
  }

  const nextSub = lessonSubs.find((s) => !lp[s.id]?.completed_at);
  return (
    <div className="p-4">
      {xp > 0 && <XpPop amount={xp} />}
      <PageHeader title={`${c.number}. ${title(c, lang)}`} subtitle={lang === 'ms' ? c.title_en : c.title_ms} back={`/learn/${c.subject_id}`}
        right={<button className="chip" onClick={toggleBookmark} aria-pressed={bookmarked}>{bookmarked ? '🔖 Saved' : '🔖 Save'}</button>} />
      <div className="mb-3 flex flex-wrap gap-1"><Badge status={c.content_status} /><Badge status={c.verification} /></div>
      {c.content_status === 'partial' && <p className="mb-3 rounded-2xl bg-amber-50 p-3 text-xs font-bold text-amber-800 dark:bg-amber-900/30 dark:text-amber-200">Some subchapters in this chapter don't have lessons yet — they're marked "coming soon".</p>}

      <div className="mb-4 flex items-center gap-1" aria-label="Chapter progress">
        {STAGES.map((s, i) => (
          <div key={s} className="flex flex-1 flex-col items-center gap-1">
            <div className={`h-2 w-full rounded-full ${stageDone[i] ? 'bg-emerald-500' : 'bg-slate-200 dark:bg-slate-700'}`} />
            <span className="text-[9px] font-black text-slate-500">{s}</span>
          </div>))}
      </div>

      <div className="grid gap-3">
        <StageCard n={1} icon="💡" title="Chapter introduction" done={stageDone[0]} onClick={() => setView('intro')} sub="Why it matters, objectives and key ideas" />

        <div className="card p-4">
          <div className="flex items-center gap-2"><span className="text-2xl">📖</span><div className="flex-1"><p className="font-black">2. Lessons</p><p className="text-xs text-slate-500">{subsDone}/{lessonSubs.length} subchapters complete · each has checkpoint questions</p></div>{stageDone[1] && <span>✅</span>}</div>
          <ul className="mt-3 grid gap-2">
            {subchapters.map((s) => {
              const has = withLesson.has(s.id); const p = lp[s.id];
              return (
                <li key={s.id}>
                  {has ? (
                    <Link to={`/lesson/${s.id}`} className="flex items-center gap-3 rounded-2xl bg-slate-50 p-3 dark:bg-slate-900/40">
                      <span className={`grid h-9 w-9 place-items-center rounded-xl text-sm font-black ${p?.completed_at ? 'bg-emerald-500 text-white' : 'bg-white text-brand shadow dark:bg-slate-700'}`}>{p?.completed_at ? '✓' : s.number}</span>
                      <span className="flex-1 text-sm font-bold">{title(s, lang)}</span>
                      {!p?.completed_at && p && p.card_index > 0 && <span className="chip">Resume</span>}
                    </Link>
                  ) : (
                    <div className="flex items-center gap-3 rounded-2xl bg-slate-50 p-3 opacity-60 dark:bg-slate-900/40">
                      <span className="grid h-9 w-9 place-items-center rounded-xl bg-slate-200 text-sm font-black dark:bg-slate-700">{s.number}</span>
                      <span className="flex-1 text-sm font-bold">{title(s, lang)}</span><span className="chip">Coming soon</span>
                    </div>)}
                </li>);
            })}
          </ul>
          {nextSub && <button className="btn-primary mt-3 w-full" onClick={() => nav(`/lesson/${nextSub.id}`)}>{subsDone ? 'Continue' : 'Start'}: {nextSub.number} {title(nextSub, lang)}</button>}
        </div>

        <StageCard n={3} icon="🧠" title="Recap & mind map" done={stageDone[2]} onClick={() => setView('recap')} sub={stageDone[1] ? 'Summary, formulas and memory tricks' : 'Best after finishing the lessons'} />
        <StageCard n={4} icon="✏️" title="Practice" done={stageDone[3]} onClick={() => nav(`/practice/${c.id}`)} sub="Adaptive questions with hints and instant feedback" />
        <div className="card p-4">
          <div className="flex items-center gap-2"><span className="text-2xl">📝</span><div className="flex-1"><p className="font-black">5. Chapter test</p><p className="text-xs text-slate-500">{prog?.best_assessment != null ? `Best score: ${Math.round(prog.best_assessment)}%` : 'Score 80% or more to master this chapter'}</p></div>{stageDone[4] && <span>✅</span>}</div>
          <div className="mt-3 grid grid-cols-3 gap-2 text-center text-xs font-black">
            <Link to={`/assess/quick/${c.subject_id}/${c.id}`} className="rounded-2xl bg-slate-50 p-2 dark:bg-slate-900/40">⚡ Quick<br /><span className="font-bold text-slate-500">5 Qs</span></Link>
            <Link to={`/assess/standard/${c.subject_id}/${c.id}`} className="rounded-2xl bg-slate-50 p-2 dark:bg-slate-900/40">📝 Standard<br /><span className="font-bold text-slate-500">12 Qs</span></Link>
            <Link to={`/assess/comprehensive/${c.subject_id}/${c.id}`} className="rounded-2xl bg-slate-50 p-2 dark:bg-slate-900/40">🏁 Full<br /><span className="font-bold text-slate-500">25 Qs</span></Link>
          </div>
        </div>
        <StageCard n={6} icon="🔁" title="Review & smart revision" done={stageDone[5]} onClick={() => nav('/revision')} sub={prog?.mastered_at ? 'Mastered! Keep it fresh with spaced revision' : 'Questions you missed come back at the right time'} />
        <button className="btn-secondary" onClick={() => react('help')}>🙋 Ask a companion for help</button>
      </div>
      {c.source_note && <p className="mt-4 text-[11px] text-slate-400">Source note: {c.source_note}</p>}
    </div>
  );
}

function StageCard({ n, icon, title: t, sub, done, onClick }: { n: number; icon: string; title: string; sub: string; done: boolean; onClick: () => void }) {
  return (
    <motion.button whileTap={{ scale: 0.98 }} onClick={onClick} className="card flex items-center gap-2 p-4 text-left">
      <span className="text-2xl">{icon}</span>
      <div className="flex-1"><p className="font-black">{n}. {t}</p><p className="text-xs text-slate-500">{sub}</p></div>
      {done ? <span>✅</span> : <span className="text-slate-400">›</span>}
    </motion.button>
  );
}
