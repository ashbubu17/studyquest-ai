// Real leaderboards only: rows come from the database for real accounts. No placeholder students.
import { motion } from 'framer-motion';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '@/lib/auth';
import { rpc, friendlyError } from '@/lib/supabase';
import type { Avatar } from '@/lib/types';
import { CharacterAvatar } from '@/characters/Character';
import { ErrorBox, OnlineOnly, PageHeader, Spinner, Empty } from '@/components/ui';

interface Row { rank: number; rank_change: number; student_id: string; is_me: boolean; username: string; display_name: string; avatar: Avatar; value: number; xp: number; quizzes: number; accuracy: number; chapters: number; unique_correct: number; active_days: number }
const SCOPES = [['family', '👪 Family'], ['friends', '🤝 Friends'], ['level', '🎓 My level']] as const;
const PERIODS = [['daily', 'Today'], ['weekly', 'This week'], ['monthly', 'This month'], ['all', 'All time']] as const;
const METRICS = [['learning', 'Learning score'], ['xp', 'XP'], ['unique_correct', 'Questions mastered'], ['accuracy', 'Accuracy'], ['chapters', 'Chapters done'], ['quizzes', 'Tests taken'], ['active_days', 'Active days']] as const;

export default function Leaderboard() { return <OnlineOnly what="Leaderboards"><Inner /></OnlineOnly>; }

function Inner() {
  const { student } = useAuth();
  const [scope, setScope] = useState<string>('family');
  const [period, setPeriod] = useState<string>('weekly');
  const [metric, setMetric] = useState<string>('learning');
  const [rows, setRows] = useState<Row[] | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    setRows(null); setError('');
    rpc<{ rows: Row[] }>('leaderboard', { p_scope: scope, p_period: period, p_metric: metric }).then((r) => setRows(r.rows)).catch((e) => setError(friendlyError(e)));
  }, [scope, period, metric]);

  const fmt = (r: Row) => metric === 'accuracy' ? `${Math.round(r.value)}%` : Math.round(r.value).toLocaleString();
  const publicOff = scope === 'level' && student && (student.privacy.leaderboard !== 'level' || student.guardian_controls?.leaderboard_public === false || (student.age_band === 'child' && !student.guardian_controls?.leaderboard_public));
  return (
    <div className="p-4">
      <PageHeader title="🏆 Leaderboard" subtitle="Real classmates, friends and family only" />
      <div className="grid grid-cols-3 gap-1 rounded-2xl bg-slate-100 p-1 dark:bg-slate-900">{SCOPES.map(([v, l]) => (
        <button key={v} onClick={() => setScope(v)} className={`rounded-xl py-2 text-xs font-black ${scope === v ? 'bg-white shadow dark:bg-slate-700' : 'text-slate-500'}`}>{l}</button>))}</div>
      <div className="mt-2 flex gap-2 overflow-x-auto pb-1">{PERIODS.map(([v, l]) => <button key={v} onClick={() => setPeriod(v)} className={`chip whitespace-nowrap ${period === v ? 'bg-brand text-white' : ''}`}>{l}</button>)}</div>
      <select className="input mt-2 py-2 text-sm" value={metric} onChange={(e) => setMetric(e.target.value)} aria-label="Ranking metric">{METRICS.map(([v, l]) => <option key={v} value={v}>Rank by: {l}</option>)}</select>
      {metric === 'learning' && <p className="mt-2 text-[11px] text-slate-500">Learning score = chapters × 100 + different questions answered correctly × 5 + active days × 25 + tests × 20. Repeating the same easy question doesn't raise it.</p>}
      {publicOff && <p className="mt-2 rounded-2xl bg-amber-50 p-3 text-xs font-bold text-amber-800 dark:bg-amber-900/30 dark:text-amber-200">You're not shown on the level leaderboard (privacy setting{student?.age_band === 'child' ? ' / guardian control' : ''}). You can only see yourself here. Change it in Settings → Privacy.</p>}
      {error && <div className="mt-3"><ErrorBox error={error} /></div>}
      {!rows && !error && <Spinner />}
      {rows && rows.length <= 1 && (
        <Empty icon={scope === 'family' ? '👪' : '🤝'} title={scope === 'family' ? 'Just you so far' : scope === 'friends' ? 'Add friends to compete' : 'No one else here yet'}
          text={scope === 'family' ? 'Family rankings show students linked to the same guardian (e.g. siblings).' : scope === 'friends' ? 'Share your friend code to see friends here.' : 'Students who choose to appear on the level leaderboard will show here.'}
          action={scope !== 'level' ? <Link className="btn-primary" to={scope === 'family' ? '/settings' : '/friends'}>{scope === 'family' ? 'Link a guardian' : 'Add friends'}</Link> : undefined} />)}
      {rows && rows.length > 0 && (
        <ol className="mt-4 grid gap-2">
          {rows.map((r, k) => (
            <motion.li key={r.student_id} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: k * 0.03 }}
              className={`card flex items-center gap-3 p-3 ${r.is_me ? 'ring-2 ring-brand' : ''}`}>
              <span className={`grid h-9 w-9 place-items-center rounded-xl text-sm font-black ${r.rank === 1 ? 'bg-sun text-ink' : r.rank === 2 ? 'bg-slate-300 text-ink' : r.rank === 3 ? 'bg-amber-600 text-white' : 'bg-slate-100 dark:bg-slate-700'}`}>{r.rank}</span>
              <CharacterAvatar id={r.avatar?.character ?? 'patapim'} color={r.avatar?.color} costume={r.avatar?.costume} size={40} />
              <div className="min-w-0 flex-1"><p className="truncate font-black">{r.display_name}{r.is_me && ' (you)'}</p><p className="truncate text-[11px] text-slate-500">@{r.username} · {r.active_days} active day{r.active_days === 1 ? '' : 's'}</p></div>
              <div className="text-right"><p className="font-black">{fmt(r)}</p>
                {r.rank_change !== 0 && <p className={`text-[11px] font-black ${r.rank_change > 0 ? 'text-emerald-600' : 'text-rose-500'}`}>{r.rank_change > 0 ? `▲${r.rank_change}` : `▼${-r.rank_change}`}</p>}</div>
            </motion.li>))}
        </ol>)}
    </div>
  );
}
