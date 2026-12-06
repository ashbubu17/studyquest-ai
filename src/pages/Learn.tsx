import { motion } from 'framer-motion';
import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useAuth } from '@/lib/auth';
import { useT } from '@/lib/i18n';
import { supabase, friendlyError } from '@/lib/supabase';
import { getChapters, getLevels, getSubject, getSubjects, subjectName, title } from '@/lib/curriculum';
import type { Chapter, Level, Subject } from '@/lib/types';
import { Bar, Badge, ErrorBox, PageHeader, Spinner } from '@/components/ui';

interface ChapterProg { chapter_id: string; intro_done_at: string | null; recap_done_at: string | null; practice_done_at: string | null; best_assessment: number | null; mastered_at: string | null }

export function Learn() {
  const { student } = useAuth();
  const { t, lang } = useT();
  const [subjects, setSubjects] = useState<Subject[] | null>(null);
  const [level, setLevel] = useState<Level | null>(null);
  const [error, setError] = useState('');
  const [mastery, setMastery] = useState<Record<string, number>>({});

  useEffect(() => {
    if (!student) return;
    getSubjects(student.level_id).then(setSubjects).catch((e) => setError(friendlyError(e)));
    getLevels().then((ls) => setLevel(ls.find((l) => l.id === student.level_id) ?? null)).catch(() => {});
    void supabase.from('mastery').select('score, subchapters(chapter_id, chapters(subject_id))').eq('student_id', student.id).then(({ data }) => {
      const agg: Record<string, number[]> = {};
      for (const r of (data ?? []) as unknown as { score: number; subchapters: { chapters: { subject_id: string } } }[]) {
        const s = r.subchapters?.chapters?.subject_id; if (s) (agg[s] ??= []).push(Number(r.score));
      }
      setMastery(Object.fromEntries(Object.entries(agg).map(([k, v]) => [k, v.reduce((a, b) => a + b, 0) / v.length])));
    });
  }, [student]);

  if (error) return <div className="p-4"><ErrorBox error={error} /></div>;
  if (!subjects) return <Spinner />;
  return (
    <div className="p-4">
      <PageHeader title={t('learn')} subtitle={level ? `${level.name_en} · ${level.name_ms}` : undefined} back={false}
        right={<Link to="/revision" className="chip">🔁 {t('revision')}</Link>} />
      {subjects.length === 0 && (
        <div className="card p-5 text-center"><p className="text-4xl">🚧</p><p className="mt-2 font-black">Lessons for {level?.name_en ?? 'your level'} are coming soon.</p>
          <p className="mt-1 text-sm text-slate-500">Form 2 is the first level with full lessons. You can browse it from <Link to="/browse" className="font-black text-brand">All levels</Link>.</p></div>)}
      <div className="grid gap-3">
        {subjects.map((s, i) => (
          <motion.div key={s.id} initial={{ y: 12, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={{ delay: i * 0.05 }}>
            <Link to={`/learn/${s.id}`} className="card flex items-center gap-4 p-4">
              <span className="grid h-14 w-14 place-items-center rounded-2xl text-3xl" style={{ background: `${s.color}22` }}>{s.icon}</span>
              <div className="flex-1">
                <p className="font-black">{subjectName(s, lang)}</p>
                <p className="text-xs font-bold text-slate-500">{lang === 'ms' ? s.name_en : s.name_ms}</p>
                <Bar className="mt-2" value={mastery[s.id] ?? 0} color={s.color} />
              </div>
              <span className="text-xs font-black text-slate-500">{Math.round(mastery[s.id] ?? 0)}%</span>
            </Link>
          </motion.div>))}
      </div>
    </div>
  );
}

const STATUS_LABEL: Record<Chapter['content_status'], string> = { full: 'Full lessons', partial: 'Partial', structure_only: 'Lessons coming soon' };

export function SubjectPage() {
  const { subjectId = '' } = useParams();
  const { student } = useAuth();
  const { lang } = useT();
  const [subject, setSubject] = useState<Subject | null>(null);
  const [chapters, setChapters] = useState<Chapter[] | null>(null);
  const [prog, setProg] = useState<Record<string, ChapterProg>>({});
  const [error, setError] = useState('');

  useEffect(() => {
    getSubject(subjectId).then(setSubject).catch(() => {});
    getChapters(subjectId).then(setChapters).catch((e) => setError(friendlyError(e)));
    if (student) void supabase.from('chapter_progress').select('*').eq('student_id', student.id).then(({ data }) =>
      setProg(Object.fromEntries(((data ?? []) as ChapterProg[]).map((p) => [p.chapter_id, p]))));
  }, [subjectId, student]);

  if (error) return <div className="p-4"><ErrorBox error={error} /></div>;
  if (!chapters) return <Spinner />;
  const full = chapters.filter((c) => c.content_status !== 'structure_only').length;
  return (
    <div className="p-4">
      <PageHeader title={subject ? `${subject.icon} ${subjectName(subject, lang)}` : 'Subject'} subtitle={`${chapters.length} chapters · ${full} with lessons`} back="/learn" />
      {subject?.structure_basis && <p className="mb-3 rounded-2xl bg-slate-100 p-3 text-xs font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">📌 {subject.structure_basis}</p>}
      {subject && (
        <div className="mb-4 grid grid-cols-2 gap-2">
          <Link to={`/assess/standard/${subject.id}`} className="btn-secondary text-sm">📝 Subject test</Link>
          <Link to={`/assess/mock/${subject.id}`} className="btn-secondary text-sm">⏱️ Mock exam</Link>
        </div>)}
      <ol className="relative grid gap-3 before:absolute before:bottom-4 before:left-7 before:top-4 before:w-1 before:rounded before:bg-brand-100 dark:before:bg-brand-700/40">
        {chapters.map((c) => {
          const p = prog[c.id]; const locked = c.content_status === 'structure_only';
          const stars = p ? [p.intro_done_at, p.recap_done_at, p.practice_done_at, p.mastered_at].filter(Boolean).length : 0;
          return (
            <li key={c.id} className="relative">
              <Link to={`/chapter/${c.id}`} className={`card ml-0 flex items-center gap-3 p-3 ${locked ? 'opacity-70' : ''}`}>
                <span className={`relative z-10 grid h-12 w-12 shrink-0 place-items-center rounded-2xl text-lg font-black ${p?.mastered_at ? 'bg-emerald-500 text-white' : locked ? 'bg-slate-200 text-slate-500 dark:bg-slate-700' : 'bg-brand text-white'}`}>{p?.mastered_at ? '★' : c.number}</span>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-black leading-tight">{title(c, lang)}</p>
                  <p className="truncate text-xs text-slate-500">{lang === 'ms' ? c.title_en : c.title_ms}</p>
                  <div className="mt-1 flex flex-wrap items-center gap-1">
                    <Badge status={c.content_status} /><span className="text-[10px] font-bold text-slate-400">{STATUS_LABEL[c.content_status]}</span>
                    {c.verification !== 'verified' && <Badge status={c.verification} />}
                  </div>
                </div>
                {!locked && <span className="text-sm" aria-label={`${stars} of 4 stages`}>{'★'.repeat(stars)}<span className="text-slate-300">{'★'.repeat(4 - stars)}</span></span>}
              </Link>
            </li>);
        })}
      </ol>
    </div>
  );
}
