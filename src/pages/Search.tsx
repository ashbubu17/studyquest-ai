// Search chapters, subchapters and glossary terms for the student's level (works offline from the cache).
import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '@/lib/auth';
import { useT } from '@/lib/i18n';
import { getChapter, getChapters, getSubjects, title } from '@/lib/curriculum';
import type { Chapter, Subchapter, Subject } from '@/lib/types';
import { PageHeader, Spinner } from '@/components/ui';

const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

export default function Search() {
  const { student } = useAuth();
  const { lang } = useT();
  const [data, setData] = useState<{ subjects: Subject[]; chapters: Chapter[]; subs: Subchapter[] } | null>(null);
  const [q, setQ] = useState('');
  useEffect(() => {
    if (!student) return;
    (async () => {
      const subjects = await getSubjects(student.level_id).catch(() => [] as Subject[]);
      const chapters = (await Promise.all(subjects.map((s) => getChapters(s.id).catch(() => [] as Chapter[])))).flat();
      const subs = (await Promise.all(chapters.filter((c) => c.content_status !== 'structure_only').map((c) => getChapter(c.id).then((x) => x.subchapters).catch(() => [] as Subchapter[])))).flat();
      setData({ subjects, chapters, subs });
    })();
  }, [student]);

  const res = useMemo(() => {
    if (!data || q.trim().length < 2) return null;
    const n = norm(q.trim());
    const hit = (...xs: (string | null | undefined)[]) => xs.some((x) => x && norm(x).includes(n));
    return {
      chapters: data.chapters.filter((c) => hit(c.title_ms, c.title_en, c.theme)).slice(0, 15),
      subs: data.subs.filter((s) => hit(s.title_ms, s.title_en)).slice(0, 15),
      terms: data.chapters.flatMap((c) => c.glossary.filter((g) => hit(g.term, g.meaning, g.meaning_alt)).map((g) => ({ ...g, chapter: c }))).slice(0, 15),
    };
  }, [data, q]);
  const subjectOf = (id: string) => data?.subjects.find((s) => s.id === id);

  return (
    <div className="p-4">
      <PageHeader title="🔎 Search" />
      <input className="input" autoFocus placeholder="Search chapters, topics or terms…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search" />
      {!data && <Spinner />}
      {res && (
        <div className="mt-4 grid gap-4">
          {res.chapters.length + res.subs.length + res.terms.length === 0 && <p className="text-sm text-slate-500">No results for “{q}”.</p>}
          {res.chapters.length > 0 && <section><h2 className="h2 mb-1">Chapters</h2><ul className="grid gap-1">{res.chapters.map((c) => (
            <li key={c.id}><Link to={`/chapter/${c.id}`} className="card block p-3 text-sm"><b>{subjectOf(c.subject_id)?.icon} Bab {c.number}: {title(c, lang)}</b>{c.content_status === 'structure_only' && <span className="chip ml-1">coming soon</span>}</Link></li>))}</ul></section>}
          {res.subs.length > 0 && <section><h2 className="h2 mb-1">Topics</h2><ul className="grid gap-1">{res.subs.map((s) => (
            <li key={s.id}><Link to={`/lesson/${s.id}`} className="card block p-3 text-sm font-bold">{s.number} {title(s, lang)}</Link></li>))}</ul></section>}
          {res.terms.length > 0 && <section><h2 className="h2 mb-1">Glossary</h2><ul className="grid gap-1">{res.terms.map((t, i) => (
            <li key={i}><Link to={`/chapter/${t.chapter.id}`} className="card block p-3 text-sm"><b>{t.term}</b> — {t.meaning}<span className="block text-[11px] text-slate-500">Bab {t.chapter.number}: {t.chapter.title_ms}</span></Link></li>))}</ul></section>}
        </div>)}
    </div>
  );
}
