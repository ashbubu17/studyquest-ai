// All education levels, Kindergarten → STPM. Levels without lessons are labelled "coming soon" — never shown as ready.
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useT } from '@/lib/i18n';
import { getLevels, getSubjects, subjectName } from '@/lib/curriculum';
import type { Level, Subject } from '@/lib/types';
import { Badge, PageHeader, Spinner } from '@/components/ui';

const STAGE: Record<string, string> = { preschool: 'Preschool (Prasekolah)', primary: 'Primary (Sekolah Rendah)', secondary: 'Secondary (Sekolah Menengah)', preu: 'Form 6 (STPM)' };

export default function Browse() {
  const { lang } = useT();
  const [levels, setLevels] = useState<Level[] | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [subs, setSubs] = useState<Record<string, Subject[]>>({});
  useEffect(() => { void getLevels().then(setLevels); }, []);
  useEffect(() => { if (open && !subs[open]) void getSubjects(open).then((s) => setSubs((x) => ({ ...x, [open]: s }))).catch(() => {}); }, [open, subs]);
  if (!levels) return <Spinner />;
  const stages = [...new Set(levels.map((l) => l.stage))];
  return (
    <div className="p-4">
      <PageHeader title="🧭 All levels" subtitle="Kindergarten to STPM" />
      {stages.map((st) => (
        <section key={st} className="mb-4"><h2 className="h2 mb-2">{STAGE[st] ?? st}</h2>
          <div className="grid gap-2">{levels.filter((l) => l.stage === st).map((l) => (
            <div key={l.id} className="card p-3">
              <button className="flex w-full items-center gap-2 text-left" onClick={() => setOpen(open === l.id ? null : l.id)} aria-expanded={open === l.id}>
                <span className="flex-1 font-black">{l.name_en} <span className="font-bold text-slate-500">· {l.name_ms}</span></span><Badge status={l.status === 'available' ? 'full' : l.status} />
              </button>
              {open === l.id && (
                <div className="mt-2">
                  {l.status === 'coming_soon' && <p className="text-xs text-slate-500">Lessons for this level are not available yet. Subjects are listed so you can see what's planned.</p>}
                  <div className="mt-2 grid grid-cols-2 gap-2">{(subs[l.id] ?? []).map((s) => (
                    <Link key={s.id} to={`/learn/${s.id}`} className="rounded-xl bg-slate-50 p-2 text-sm font-bold dark:bg-slate-900/40">{s.icon} {subjectName(s, lang)}</Link>))}</div>
                  {subs[l.id]?.length === 0 && <p className="text-xs text-slate-500">No subjects registered yet.</p>}
                </div>)}
            </div>))}</div>
        </section>))}
    </div>
  );
}
