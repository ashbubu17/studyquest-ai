// Admin console: platform stats (real counts), content review workflow, curriculum PDF ingestion, reports & errors.
// PDF ingestion is deliberately conservative: the file is stored privately, only chapter/subchapter *headings* are
// detected, and they are saved as a DRAFT outline that an admin must review before anything becomes visible.
// No textbook prose is copied into lessons.
import { useEffect, useState } from 'react';
import { useAuth } from '@/lib/auth';
import { rpc, supabase, friendlyError } from '@/lib/supabase';
import { describeKey } from '@/lib/grade';
import type { AnswerKey, Prompt, QType } from '@/lib/types';
import { ErrorBox, OnlineOnly, Spinner, Badge } from '@/components/ui';
import { Logo } from './Welcome';

interface Stats { students: number; guardians: number; active_today: number; responses: number; questions: Record<string, number> | null; ai_requests_today: number; ai_tokens_month: number; db_size: string; errors_7d: number; open_reports: number }
interface Outline { chapters: { number: number; title: string; page: number; subchapters: { number: string; title: string; page: number }[] }[] }
interface Upload { id: string; storage_path: string; level_id: string | null; subject_id: string | null; status: string; extracted: Outline | null; note: string | null; created_at: string }

export default function Admin() { return <OnlineOnly what="The admin console"><Inner /></OnlineOnly>; }

function Inner() {
  const { signOut } = useAuth();
  const [tab, setTab] = useState<'stats' | 'review' | 'ingest' | 'reports'>('stats');
  return (
    <div className="grid gap-4 p-4">
      <header className="flex items-center justify-between"><Logo size="text-2xl" /><button className="chip" onClick={() => void signOut()}>Log out</button></header>
      <h1 className="h1">Admin console</h1>
      <div className="grid grid-cols-4 gap-1 rounded-2xl bg-slate-100 p-1 text-xs dark:bg-slate-900">{([['stats', '📈 Stats'], ['review', '✅ Review'], ['ingest', '📄 PDF'], ['reports', '🚩 Reports']] as const).map(([v, l]) => (
        <button key={v} onClick={() => setTab(v)} className={`rounded-xl py-2 font-black ${tab === v ? 'bg-white shadow dark:bg-slate-700' : 'text-slate-500'}`}>{l}</button>))}</div>
      {tab === 'stats' && <StatsTab />}
      {tab === 'review' && <ReviewTab />}
      {tab === 'ingest' && <IngestTab />}
      {tab === 'reports' && <ReportsTab />}
    </div>
  );
}

function StatsTab() {
  const [s, setS] = useState<Stats | null>(null); const [error, setError] = useState('');
  const [chapters, setChapters] = useState<{ content_status: string; verification: string }[]>([]);
  useEffect(() => {
    rpc<Stats>('admin_stats').then(setS).catch((e) => setError(friendlyError(e)));
    void supabase.from('chapters').select('content_status, verification').then(({ data }) => setChapters((data ?? []) as typeof chapters));
  }, []);
  if (error) return <ErrorBox error={error} />;
  if (!s) return <Spinner />;
  const count = (k: string, v: string) => chapters.filter((c) => (c as Record<string, string>)[k] === v).length;
  return (
    <div className="grid gap-3">
      <div className="grid grid-cols-2 gap-2">{[['Students', s.students], ['Guardians', s.guardians], ['Active today', s.active_today], ['Answers recorded', s.responses], ['AI requests today', s.ai_requests_today], ['AI tokens this month', s.ai_tokens_month], ['Database size', s.db_size], ['Errors (7d)', s.errors_7d]].map(([l, v]) => (
        <div key={String(l)} className="card p-3"><p className="text-2xl font-black">{v}</p><p className="text-xs font-bold text-slate-500">{l}</p></div>))}</div>
      <div className="card p-4 text-sm"><h2 className="h2">Content coverage</h2>
        <p className="mt-1">Chapters: {chapters.length} · full {count('content_status', 'full')} · partial {count('content_status', 'partial')} · structure only {count('content_status', 'structure_only')}</p>
        <p>Verification: syllabus-checked {count('verification', 'source_corroborated')} · needs review {count('verification', 'needs_review')} · verified {count('verification', 'verified')}</p>
        <p>Questions: {Object.entries(s.questions ?? {}).map(([k, v]) => `${k} ${v}`).join(' · ')}</p></div>
      <p className="text-xs text-slate-500">Free-tier guide: Supabase free projects allow 500 MB database and 50k monthly active users; watch "Database size" above.</p>
    </div>
  );
}

interface QRow { id: string; chapter_id: string; type: QType; prompt: Prompt; explanation: string; review_status: string; origin: string; difficulty: number; pool: string; question_keys: { answer: AnswerKey } | null }
interface CRow { id: string; subject_id: string; number: number; title_ms: string; title_en: string; content_status: string; verification: string; review_status: string; source_note: string | null }

function ReviewTab() {
  const [status, setStatus] = useState<'draft' | 'in_review' | 'published'>('in_review');
  const [qs, setQs] = useState<QRow[] | null>(null);
  const [chs, setChs] = useState<CRow[]>([]);
  const [error, setError] = useState('');
  async function load() {
    const [q, c] = await Promise.all([
      supabase.from('questions').select('id, chapter_id, type, prompt, explanation, review_status, origin, difficulty, pool, question_keys(answer)').eq('review_status', status).limit(50),
      supabase.from('chapters').select('id, subject_id, number, title_ms, title_en, content_status, verification, review_status, source_note').or(`review_status.eq.${status},verification.eq.needs_review`).order('subject_id').order('number').limit(80),
    ]);
    if (q.error) setError(q.error.message); setQs((q.data ?? []) as unknown as QRow[]); setChs((c.data ?? []) as CRow[]);
  }
  useEffect(() => { void load(); }, [status]); // eslint-disable-line react-hooks/exhaustive-deps
  async function setQ(id: string, s: string) { const { error: e } = await supabase.from('questions').update({ review_status: s }).eq('id', id); if (e) setError(e.message); else void load(); }
  async function setC(id: string, patch: Partial<CRow>) { const { error: e } = await supabase.from('chapters').update(patch).eq('id', id); if (e) setError(e.message); else void load(); }
  return (
    <div className="grid gap-3">
      <div className="flex gap-1">{(['draft', 'in_review', 'published'] as const).map((s) => <button key={s} className={`chip ${status === s ? 'bg-brand text-white' : ''}`} onClick={() => setStatus(s)}>{s.replace('_', ' ')}</button>)}</div>
      {error && <ErrorBox error={error} />}
      <section className="card p-4"><h2 className="h2">Chapters ({status.replace('_', ' ')} or needing verification)</h2>
        <ul className="mt-2 grid gap-2 text-sm">{chs.map((c) => (
          <li key={c.id} className="rounded-xl bg-slate-50 p-2 dark:bg-slate-900/40">
            <p className="font-black">{c.subject_id} · Bab {c.number}: {c.title_ms}</p>
            <div className="mt-1 flex flex-wrap gap-1"><Badge status={c.content_status} /><Badge status={c.verification} /><span className="chip">{c.review_status}</span></div>
            {c.source_note && <p className="mt-1 text-[11px] text-slate-500">{c.source_note}</p>}
            <div className="mt-2 flex flex-wrap gap-1">
              {c.verification !== 'verified' && <button className="chip" onClick={() => setC(c.id, { verification: 'verified' })} title="Only after checking against the official DSKP/textbook">Mark verified</button>}
              {c.review_status !== 'published' && <button className="chip" onClick={() => setC(c.id, { review_status: 'published' })}>Publish</button>}
              {c.review_status === 'published' && <button className="chip" onClick={() => setC(c.id, { review_status: 'in_review' })}>Unpublish</button>}
            </div>
          </li>))}</ul></section>
      <section className="card p-4"><h2 className="h2">Questions ({qs?.length ?? 0})</h2>
        {!qs ? <Spinner /> : qs.length === 0 ? <p className="text-sm text-slate-500">Nothing in this state.</p> : (
          <ul className="mt-2 grid gap-2 text-sm">{qs.map((q) => (
            <li key={q.id} className="rounded-xl bg-slate-50 p-2 dark:bg-slate-900/40">
              <p className="text-[11px] text-slate-500">{q.id} · {q.type} · ★{q.difficulty} · {q.pool} · origin: {q.origin}</p>
              <p className="font-bold">{q.prompt.text}</p>
              {q.prompt.options && <ol className="ml-4 list-[upper-alpha] text-xs">{q.prompt.options.map((o) => <li key={o}>{o}</li>)}</ol>}
              <p className="text-xs">Answer: <b>{describeKey(q.type, q.question_keys?.answer, q.prompt)}</b> — {q.explanation}</p>
              <div className="mt-1 flex gap-1">{q.review_status !== 'published' && <button className="chip bg-emerald-100" onClick={() => setQ(q.id, 'published')}>Approve & publish</button>}
                {q.review_status !== 'draft' && <button className="chip" onClick={() => setQ(q.id, 'draft')}>Send back to draft</button>}
                {q.review_status === 'draft' && <button className="chip" onClick={() => setQ(q.id, 'in_review')}>Submit for review</button>}</div>
            </li>))}</ul>)}
      </section>
    </div>
  );
}

/** Detect chapter / subchapter headings from PDF text lines. Conservative: only clear numbered headings. */
export function detectOutline(pages: string[][]): Outline {
  const chapters: Outline['chapters'] = [];
  const chapRe = /^(?:BAB|Bab|CHAPTER|Chapter|UNIT|Unit|TEMA|Tema)\s+(\d{1,2})\s*[:.\-–]?\s*(.{3,90})$/;
  const subRe = /^(\d{1,2})\.(\d{1,2})\s+([A-Za-zÀ-ÿ].{2,90})$/;
  pages.forEach((lines, p) => {
    for (const raw of lines) {
      const line = raw.replace(/\s+/g, ' ').trim();
      const c = chapRe.exec(line);
      if (c) { const n = Number(c[1]); if (!chapters.some((x) => x.number === n)) chapters.push({ number: n, title: c[2].trim(), page: p + 1, subchapters: [] }); continue; }
      const s = subRe.exec(line);
      if (s) {
        const ch = chapters.find((x) => x.number === Number(s[1]));
        const num = `${s[1]}.${s[2]}`;
        if (ch && !ch.subchapters.some((x) => x.number === num) && !/\.{3,}|\s\d+$/.test(s[3])) ch.subchapters.push({ number: num, title: s[3].trim(), page: p + 1 });
      }
    }
  });
  return { chapters: chapters.sort((a, b) => a.number - b.number) };
}

function IngestTab() {
  const { profile } = useAuth();
  const [subjects, setSubjects] = useState<{ id: string; name_ms: string; level_id: string }[]>([]);
  const [subject, setSubject] = useState(''); const [file, setFile] = useState<File | null>(null);
  const [progress, setProgress] = useState(''); const [error, setError] = useState('');
  const [uploads, setUploads] = useState<Upload[]>([]);
  const load = () => supabase.from('content_uploads').select('*').order('created_at', { ascending: false }).then(({ data }) => setUploads((data ?? []) as Upload[]));
  useEffect(() => { void supabase.from('subjects').select('id, name_ms, level_id').order('level_id').then(({ data }) => setSubjects((data ?? []) as typeof subjects)); void load(); }, []);

  async function run() {
    if (!file || !subject || !profile) return;
    setError(''); setProgress('Uploading (private storage)…');
    try {
      if (file.type !== 'application/pdf') throw new Error('Please choose a PDF file.');
      const path = `${subject}/${Date.now()}-${file.name.replace(/[^\w.\-]/g, '_')}`;
      const up = await supabase.storage.from('curriculum-uploads').upload(path, file, { contentType: 'application/pdf' });
      if (up.error) throw up.error;
      setProgress('Reading headings…');
      const pdfjs = await import('pdfjs-dist');
      const worker = await import('pdfjs-dist/build/pdf.worker.min.mjs?url');
      pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
      const doc = await pdfjs.getDocument({ data: await file.arrayBuffer() }).promise;
      const pages: string[][] = [];
      const max = Math.min(doc.numPages, 400);
      for (let i = 1; i <= max; i++) {
        const page = await doc.getPage(i); const tc = await page.getTextContent();
        const rows = new Map<number, string[]>();
        for (const it of tc.items as { str: string; transform: number[] }[]) { const y = Math.round(it.transform[5]); (rows.get(y) ?? rows.set(y, []).get(y)!).push(it.str); }
        pages.push([...rows.entries()].sort((a, b) => b[0] - a[0]).map(([, xs]) => xs.join(' ')));
        if (i % 20 === 0) setProgress(`Reading headings… page ${i}/${max}`);
      }
      const outline = detectOutline(pages);
      const level = subjects.find((s) => s.id === subject)?.level_id ?? null;
      const { error: e } = await supabase.from('content_uploads').insert({ uploaded_by: profile.id, storage_path: path, level_id: level, subject_id: subject, status: 'extracted', extracted: outline,
        note: `${doc.numPages} pages; ${outline.chapters.length} chapter headings detected. Headings only — no body text stored.` });
      if (e) throw e;
      setProgress(`Done: ${outline.chapters.length} chapters, ${outline.chapters.reduce((t, c) => t + c.subchapters.length, 0)} subchapters detected. Review below.`);
      setFile(null); void load();
    } catch (e) { setError(friendlyError(e)); setProgress(''); }
  }

  async function apply(u: Upload) {
    // Compare against existing structure; create missing chapters as DRAFT, never overwrite published content.
    if (!u.extracted || !u.subject_id) return;
    setError('');
    try {
      const { data: existing } = await supabase.from('chapters').select('id, number, title_ms').eq('subject_id', u.subject_id);
      const have = new Map(((existing ?? []) as { id: string; number: number; title_ms: string }[]).map((c) => [c.number, c]));
      let created = 0; const diffs: string[] = [];
      for (const ch of u.extracted.chapters) {
        const e = have.get(ch.number);
        if (e) { if (e.title_ms.toLowerCase() !== ch.title.toLowerCase()) diffs.push(`Bab ${ch.number}: DB "${e.title_ms}" vs PDF "${ch.title}"`); continue; }
        const id = `${u.subject_id}-${String(ch.number).padStart(2, '0')}`;
        const { error: e1 } = await supabase.from('chapters').insert({ id, subject_id: u.subject_id, number: ch.number, title_ms: ch.title, title_en: ch.title, content_status: 'structure_only', verification: 'needs_review', review_status: 'draft', source_note: `Imported heading from uploaded PDF (${u.storage_path}), page ${ch.page}. Needs review.` });
        if (e1) throw e1;
        for (const [k, s] of ch.subchapters.entries()) {
          await supabase.from('subchapters').insert({ id: `${id}-${s.number.split('.')[1]}`, chapter_id: id, number: s.number, title_ms: s.title, title_en: s.title, sort: k + 1, verification: 'needs_review' });
        }
        created++;
      }
      await supabase.from('content_uploads').update({ status: 'reviewed', note: `${u.note ?? ''}\nApplied: ${created} draft chapter(s) created. ${diffs.length ? 'Title differences: ' + diffs.join('; ') : 'No title differences.'}` }).eq('id', u.id);
      void load();
    } catch (e) { setError(friendlyError(e)); }
  }

  return (
    <div className="grid gap-3">
      <section className="card grid gap-2 p-4">
        <h2 className="h2">Upload a textbook / DSKP PDF</h2>
        <p className="text-xs text-slate-500">The PDF is stored in a private, admin-only bucket. StudyQuest extracts chapter and subchapter <b>headings</b> to check or extend the syllabus structure. It does not copy textbook text into lessons — lessons are written originally and reviewed.</p>
        <select className="input" value={subject} onChange={(e) => setSubject(e.target.value)} aria-label="Subject"><option value="">Choose subject…</option>{subjects.map((s) => <option key={s.id} value={s.id}>{s.level_id} · {s.name_ms}</option>)}</select>
        <input type="file" accept="application/pdf" onChange={(e) => setFile(e.target.files?.[0] ?? null)} aria-label="PDF file" className="text-sm" />
        <button className="btn-primary" disabled={!file || !subject} onClick={run}>Upload & detect outline</button>
        {progress && <p className="text-sm font-bold">{progress}</p>}
        {error && <ErrorBox error={error} />}
      </section>
      <section className="card p-4"><h2 className="h2">Uploads</h2>
        {uploads.length === 0 ? <p className="text-sm text-slate-500">No uploads yet.</p> : <ul className="mt-2 grid gap-2 text-sm">{uploads.map((u) => (
          <li key={u.id} className="rounded-xl bg-slate-50 p-3 dark:bg-slate-900/40">
            <p className="font-black">{u.subject_id} · <span className="chip">{u.status}</span></p>
            <p className="whitespace-pre-line text-[11px] text-slate-500">{u.note}</p>
            {u.extracted && <details className="mt-1"><summary className="cursor-pointer text-xs font-bold">Detected outline ({u.extracted.chapters.length} chapters)</summary>
              <ul className="mt-1 text-xs">{u.extracted.chapters.map((c) => <li key={c.number}><b>Bab {c.number}: {c.title}</b> (p.{c.page}){c.subchapters.map((s) => <div key={s.number} className="ml-3">{s.number} {s.title}</div>)}</li>)}</ul></details>}
            {u.status === 'extracted' && <div className="mt-2 flex gap-1"><button className="chip bg-emerald-100" onClick={() => apply(u)}>Compare & create missing chapters as drafts</button>
              <button className="chip" onClick={() => supabase.from('content_uploads').update({ status: 'rejected' }).eq('id', u.id).then(load)}>Reject</button></div>}
          </li>))}</ul>}
      </section>
    </div>
  );
}

function ReportsTab() {
  const [reports, setReports] = useState<{ id: number; reason: string; resolved: boolean; created_at: string; reported: string }[]>([]);
  const [errors, setErrors] = useState<{ id: number; message: string; context: { path?: string }; created_at: string }[]>([]);
  const load = () => Promise.all([
    supabase.from('username_reports').select('*').eq('resolved', false).order('created_at', { ascending: false }).then(({ data }) => setReports((data ?? []) as typeof reports)),
    supabase.from('error_reports').select('*').order('created_at', { ascending: false }).limit(30).then(({ data }) => setErrors((data ?? []) as typeof errors)),
  ]);
  useEffect(() => { void load(); }, []);
  return (
    <div className="grid gap-3">
      <section className="card p-4"><h2 className="h2">Username reports ({reports.length})</h2>
        {reports.length === 0 ? <p className="text-sm text-slate-500">No open reports.</p> : <ul className="mt-2 grid gap-2 text-sm">{reports.map((r) => (
          <li key={r.id} className="rounded-xl bg-slate-50 p-2 dark:bg-slate-900/40"><p className="font-bold">{r.reason}</p><p className="text-[11px] text-slate-500">Reported account: {r.reported} · {new Date(r.created_at).toLocaleString()}</p>
            <button className="chip mt-1" onClick={() => supabase.from('username_reports').update({ resolved: true }).eq('id', r.id).then(load)}>Mark resolved</button></li>))}</ul>}
      </section>
      <section className="card p-4"><h2 className="h2">Recent client errors</h2>
        {errors.length === 0 ? <p className="text-sm text-slate-500">None.</p> : <ul className="mt-2 grid gap-1 text-xs">{errors.map((e) => <li key={e.id} className="rounded bg-slate-50 p-2 font-mono dark:bg-slate-900/40">{new Date(e.created_at).toLocaleString()} {e.context?.path} — {e.message}</li>)}</ul>}
      </section>
    </div>
  );
}
