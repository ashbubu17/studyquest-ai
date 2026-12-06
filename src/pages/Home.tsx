import { motion } from 'framer-motion';
import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '@/lib/auth';
import { useT } from '@/lib/i18n';
import { rpc, friendlyError } from '@/lib/supabase';
import { cacheGet, cacheSet } from '@/lib/offline';
import { getSubjects, subjectName, title } from '@/lib/curriculum';
import type { Dashboard, Mission, Subject, CharacterId } from '@/lib/types';
import { Character, CharacterAvatar } from '@/characters/Character';
import { CHARACTERS, lineFor } from '@/characters/registry';
import { useStage } from '@/characters/Stage';
import { Bar, ErrorBox, ProgressRing, Spinner } from '@/components/ui';

const MISSION_LINK = (m: Mission) => {
  switch (m.kind) {
    case 'learn': return m.chapter_id ? `/chapter/${m.chapter_id}` : '/learn';
    case 'practice': return m.chapter_id ? `/practice/${m.chapter_id}` : '/learn';
    case 'assess': return m.chapter_id && m.subject_id ? `/assess/quick/${m.subject_id}/${m.chapter_id}` : '/learn';
    case 'mock': return m.subject_id ? `/assess/mock/${m.subject_id}` : '/learn';
    case 'revise': return '/revision';
    case 'game': return '/play';
    case 'diagnostic': return '/onboarding';
    case 'report': return '/analytics';
    default: return '/home';
  }
};
const MISSION_ICON: Record<string, string> = { learn: '📖', practice: '✏️', assess: '📝', mock: '⏱️', revise: '🔁', game: '🎮', diagnostic: '🧭', report: '📊' };

export function Home() {
  const { profile, student } = useAuth();
  const { t, lang } = useT();
  const nav = useNavigate();
  const { react, setDailyCharacter } = useStage();
  const [d, setD] = useState<Dashboard | null>(null);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [error, setError] = useState('');
  const [missionMsg, setMissionMsg] = useState<Record<string, string>>({});

  async function load() {
    setError('');
    try {
      const dash = await rpc<Dashboard>('dashboard_summary');
      setD(dash); void cacheSet('dashboard', dash);
      setDailyCharacter(dash.character);
    } catch (e) {
      const c = await cacheGet<Dashboard>('dashboard');
      if (c) setD(c); else setError(friendlyError(e));
    }
  }
  useEffect(() => { void load(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, []);
  useEffect(() => { if (student) void getSubjects(student.level_id).then(setSubjects).catch(() => {}); }, [student]);
  useEffect(() => { if (d) { const tm = setTimeout(() => react('greet', { character: d.character }), 900); return () => clearTimeout(tm); } }, [d?.character]); // eslint-disable-line react-hooks/exhaustive-deps

  async function tick(m: Mission) {
    try {
      const r = await rpc<{ done: boolean; xp?: number; reason?: string; all_done_today?: boolean }>('complete_mission', { p_mission: m.id });
      if (r.done) { react(r.all_done_today ? 'perfect' : 'mission'); void load(); }
      else setMissionMsg((x) => ({ ...x, [m.id]: 'Not yet — do the activity first, then tap ✓. Missions complete on real progress only.' }));
    } catch (e) { setMissionMsg((x) => ({ ...x, [m.id]: friendlyError(e) })); }
  }

  if (error) return <div className="p-4"><ErrorBox error={error} onRetry={load} /></div>;
  if (!d || !profile) return <Spinner label="Loading your dashboard…" />;
  const pct = d.level_next > d.level_floor ? ((d.xp - d.level_floor) / (d.level_next - d.level_floor)) * 100 : 100;
  const daily: CharacterId = d.character;
  const accuracy = d.today && d.today.questions ? Math.round((d.today.correct / d.today.questions) * 100) : null;
  const goal = student?.daily_minutes ?? 30;
  const todayMinutes = d.today?.minutes ?? 0;
  const pendingMissions = d.missions.filter((m) => m.status !== 'done');

  return (
    <div className="grid gap-4 p-4">
      <header className="flex items-center gap-3">
        <CharacterAvatar id={profile.avatar.character} color={profile.avatar.color} costume={profile.avatar.costume} size={52} />
        <div className="min-w-0 flex-1">
          <p className="text-xs font-black uppercase tracking-wide text-brand">{t('welcomeBack')}</p>
          <h1 className="truncate text-xl font-black">{profile.display_name} 👋</h1>
        </div>
        <Link to="/search" className="grid h-11 w-11 place-items-center rounded-2xl bg-white text-xl shadow ring-1 ring-slate-900/5 dark:bg-slate-800" aria-label="Search">🔎</Link>
        <Link to="/settings" className="grid h-11 w-11 place-items-center rounded-2xl bg-white text-xl shadow ring-1 ring-slate-900/5 dark:bg-slate-800" aria-label="Settings">⚙️</Link>
      </header>

      <motion.section initial={{ y: 10, opacity: 0 }} animate={{ y: 0, opacity: 1 }} className="card relative overflow-hidden bg-gradient-to-br from-brand to-bubble p-4 text-white">
        <div className="flex items-end gap-3">
          <div className="flex-1">
            <p className="text-sm font-bold opacity-90">{t('ready')}</p>
            <div className="mt-3 flex items-center gap-4">
              <div><p className="text-3xl font-black">🔥 {d.streak}</p><p className="text-xs font-bold opacity-80">{t('streak')}</p></div>
              <div><p className="text-3xl font-black">{t('level')} {d.level}</p><p className="text-xs font-bold opacity-80">{d.xp} XP</p></div>
            </div>
            <div className="mt-3 h-3 overflow-hidden rounded-full bg-white/30"><motion.div className="h-full rounded-full bg-sun" initial={{ width: 0 }} animate={{ width: `${pct}%` }} /></div>
            <p className="mt-1 text-[11px] font-bold opacity-80">{d.level_next - d.xp} XP to level {d.level + 1}</p>
          </div>
          <div className="-mb-4 -mr-2"><Character id={daily} pose="wave" size={110} /></div>
        </div>
        <p className="mt-3 rounded-2xl bg-white/15 p-2 text-xs font-bold">
          <span className="font-black">{CHARACTERS[daily].name}</span> is today's companion: “{lineFor(daily, 'greet')}”
        </p>
      </motion.section>

      <section className="grid grid-cols-3 gap-3">
        <div className="card grid place-items-center p-3 text-center">
          <ProgressRing value={Math.min(100, (todayMinutes / goal) * 100)} size={58} color="#10B981"><span className="text-xs font-black">{todayMinutes}m</span></ProgressRing>
          <p className="mt-1 text-[11px] font-bold text-slate-500">of {goal} min goal</p></div>
        <div className="card grid place-items-center p-3 text-center"><p className="text-2xl font-black">{d.today?.questions ?? 0}</p><p className="text-[11px] font-bold text-slate-500">questions today</p></div>
        <div className="card grid place-items-center p-3 text-center"><p className="text-2xl font-black">{accuracy === null ? '—' : `${accuracy}%`}</p><p className="text-[11px] font-bold text-slate-500">accuracy today</p></div>
      </section>

      {!d.has_diagnostic && (
        <Link to="/onboarding" className="card flex items-center gap-3 border-2 border-dashed border-brand p-4">
          <span className="text-3xl">🧭</span><div className="flex-1"><p className="font-black">Take your diagnostic check</p><p className="text-xs text-slate-500">10 questions so your plan fits what you already know.</p></div><span className="btn-primary px-3 py-2 text-sm">Start</span></Link>)}

      {d.continue && (
        <Link to={`/lesson/${d.continue.subchapter_id}`} className="card flex items-center gap-3 p-4">
          <span className="grid h-12 w-12 place-items-center rounded-2xl bg-sky/15 text-2xl">▶️</span>
          <div className="min-w-0 flex-1"><p className="text-xs font-black uppercase text-sky">{t('continueLearning')}</p><p className="truncate font-black">{title(d.continue, lang)}</p></div>
          <span className="text-slate-400">›</span></Link>)}

      <section className="card p-4">
        <div className="flex items-center justify-between"><h2 className="h2">🎯 {t('todaysMissions')}</h2><Link to="/plan" className="text-sm font-black text-brand">Plan ›</Link></div>
        {d.missions.length === 0 ? (
          <div className="mt-2 text-sm text-slate-500">No plan yet. <Link to="/plan" className="font-black text-brand">Create your 30-day plan</Link> to get daily missions.</div>
        ) : (
          <ul className="mt-2 grid gap-2">
            {d.missions.map((m) => (
              <li key={m.id} className={`rounded-2xl p-3 ${m.status === 'done' ? 'bg-emerald-50 dark:bg-emerald-900/20' : 'bg-slate-50 dark:bg-slate-900/40'}`}>
                <div className="flex items-center gap-3">
                  <span className="text-2xl">{MISSION_ICON[m.kind] ?? '⭐'}</span>
                  <button className="min-w-0 flex-1 text-left" onClick={() => nav(MISSION_LINK(m))}>
                    <p className={`truncate text-sm font-black ${m.status === 'done' ? 'line-through opacity-60' : ''}`}>{m.title}</p>
                    <p className="text-[11px] font-bold text-slate-500">~{m.est_minutes} min</p></button>
                  {m.status === 'done' ? <span className="text-xl">✅</span> : <button className="grid h-9 w-9 place-items-center rounded-xl bg-white font-black text-brand shadow dark:bg-slate-700" onClick={() => tick(m)} aria-label="Mark mission done">✓</button>}
                </div>
                {missionMsg[m.id] && <p className="mt-1 text-[11px] font-bold text-amber-600">{missionMsg[m.id]}</p>}
              </li>))}
          </ul>)}
        {d.missed_missions > 0 && <p className="mt-2 text-xs font-bold text-amber-600">You have {d.missed_missions} missed mission(s). <Link to="/plan" className="underline">Reschedule them</Link> — no stress!</p>}
        {d.missions.length > 0 && pendingMissions.length === 0 && <p className="mt-2 text-sm font-black text-emerald-600">All missions done today! 🎉</p>}
      </section>

      <section className="grid grid-cols-2 gap-3">
        <Link to="/revision" className="card p-4"><p className="text-2xl">🔁</p><p className="font-black">{t('revisionDue')}</p><p className="text-sm font-bold text-brand">{d.revision_due} item{d.revision_due === 1 ? '' : 's'}</p></Link>
        <Link to="/leaderboard" className="card p-4"><p className="text-2xl">🏆</p><p className="font-black">{t('leaderboard')}</p><p className="text-sm font-bold text-slate-500">Family & friends</p></Link>
        <Link to="/friends" className="card p-4"><p className="text-2xl">🤝</p><p className="font-black">{t('friends')}</p><p className="text-sm font-bold text-slate-500">{d.pending_friend_requests ? `${d.pending_friend_requests} request(s)` : 'Add by code'}</p></Link>
        <Link to="/analytics" className="card p-4"><p className="text-2xl">📊</p><p className="font-black">{t('analytics')}</p><p className="text-sm font-bold text-slate-500">Charts & reports</p></Link>
      </section>

      <section className="card p-4">
        <div className="flex items-center justify-between"><h2 className="h2">📚 {t('subjects')}</h2><Link to="/learn" className="text-sm font-black text-brand">All ›</Link></div>
        <div className="mt-3 grid gap-3">
          {subjects.length === 0 && <p className="text-sm text-slate-500">Subjects for your level are coming soon. <Link className="font-black text-brand" to="/browse">Browse other levels</Link></p>}
          {subjects.map((s) => (
            <Link key={s.id} to={`/learn/${s.id}`} className="flex items-center gap-3">
              <span className="grid h-10 w-10 place-items-center rounded-xl text-xl" style={{ background: `${s.color}22` }}>{s.icon}</span>
              <div className="flex-1"><p className="text-sm font-black">{subjectName(s, lang)}</p><Bar value={d.subject_mastery[s.id] ?? 0} color={s.color} /></div>
              <span className="w-10 text-right text-xs font-black text-slate-500">{Math.round(d.subject_mastery[s.id] ?? 0)}%</span>
            </Link>))}
        </div>
      </section>

      {d.weak_topics.length > 0 && (
        <section className="card p-4">
          <h2 className="h2">💪 {t('weakTopics')}</h2>
          <ul className="mt-2 grid gap-2">{d.weak_topics.map((w) => (
            <li key={w.subchapter_id} className="flex items-center gap-2">
              <span className="flex-1 text-sm font-bold">{title(w, lang)}</span>
              <span className="text-xs font-black text-rose-500">{Math.round(w.score)}%</span>
              <Link to={`/lesson/${w.subchapter_id}`} className="chip">Review</Link>
              <Link to={`/practice/${w.chapter_id}?sub=${w.subchapter_id}`} className="chip">Practise</Link>
            </li>))}</ul>
        </section>)}

      <section className="card p-4">
        <h2 className="h2">📈 This week</h2>
        <div className="mt-3 flex h-24 items-end gap-2">
          {d.week.map((w) => { const max = Math.max(20, ...d.week.map((x) => x.xp)); return (
            <div key={w.day} className="flex flex-1 flex-col items-center gap-1">
              <motion.div className="w-full rounded-t-lg bg-brand/80" initial={{ height: 0 }} animate={{ height: `${(w.xp / max) * 72}px` }} title={`${w.xp} XP`} />
              <span className="text-[10px] font-bold text-slate-500">{new Date(w.day).toLocaleDateString(lang === 'ms' ? 'ms-MY' : 'en-GB', { weekday: 'narrow' })}</span>
            </div>); })}
        </div>
        <p className="mt-1 text-xs text-slate-500">XP earned per day (real activity only).</p>
      </section>

      {d.recent_achievements.length > 0 && (
        <section className="card p-4">
          <div className="flex items-center justify-between"><h2 className="h2">🏅 {t('achievements')}</h2><Link to="/profile" className="text-sm font-black text-brand">All ›</Link></div>
          <div className="mt-2 flex gap-3 overflow-x-auto">{d.recent_achievements.map((a) => (
            <div key={a.id} className="grid min-w-20 place-items-center rounded-2xl bg-sun/15 p-2 text-center"><span className="text-3xl">{a.icon}</span><span className="text-[11px] font-black">{a.title}</span></div>))}</div>
        </section>)}

      <div className="grid grid-cols-3 gap-3 text-center text-xs font-black">
        <Link to="/notebook" className="card p-3">📒<br />{t('notebook')}</Link>
        <Link to="/plan" className="card p-3">🗓️<br />{t('plan')}</Link>
        <Link to="/browse" className="card p-3">🧭<br />All levels</Link>
      </div>
    </div>
  );
}
