import { motion } from 'framer-motion';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '@/lib/auth';
import { useT } from '@/lib/i18n';
import { rpc, supabase, friendlyError } from '@/lib/supabase';
import type { CharacterId, Dashboard } from '@/lib/types';
import { Character, CharacterAvatar } from '@/characters/Character';
import { CHARACTER_IDS, CHARACTERS, COSTUMES } from '@/characters/registry';
import { Modal, PageHeader, Spinner } from '@/components/ui';

interface Ach { id: string; title: string; description: string; icon: string; xp: number; earned_at?: string }

export default function Profile() {
  const { profile, student, signOut, refresh } = useAuth();
  const { t } = useT();
  const [d, setD] = useState<Dashboard | null>(null);
  const [achs, setAchs] = useState<Ach[]>([]);
  const [edit, setEdit] = useState(false);
  const [name, setName] = useState(''); const [char, setChar] = useState<CharacterId>('patapim'); const [costume, setCostume] = useState<string | undefined>();
  const [msg, setMsg] = useState('');
  const [bio, setBio] = useState<CharacterId | null>(null);

  useEffect(() => {
    void rpc<Dashboard>('dashboard_summary').then(setD).catch(() => {});
    if (student) void Promise.all([supabase.from('achievements').select('*').order('sort'), supabase.from('student_achievements').select('achievement_id, earned_at').eq('student_id', student.id)]).then(([a, s]) => {
      const earned = new Map(((s.data ?? []) as { achievement_id: string; earned_at: string }[]).map((x) => [x.achievement_id, x.earned_at]));
      setAchs(((a.data ?? []) as Ach[]).map((x) => ({ ...x, earned_at: earned.get(x.id) })));
    });
  }, [student]);
  useEffect(() => { if (profile) { setName(profile.display_name); setChar(profile.avatar.character); setCostume(profile.avatar.costume); } }, [profile]);

  async function save() {
    if (!profile) return;
    const { error } = await supabase.from('profiles').update({ display_name: name.trim().slice(0, 30) || profile.display_name, avatar: { ...profile.avatar, character: char, costume } }).eq('id', profile.id);
    if (error) setMsg(friendlyError(error)); else { setEdit(false); await refresh(); }
  }

  if (!profile || !student) return <Spinner />;
  const level = d?.level ?? 1;
  const unlockedCostumes = COSTUMES.filter((c) => c.level <= level);
  return (
    <div className="grid gap-4 p-4">
      <PageHeader title={t('profile')} back={false} right={<Link to="/settings" className="chip">⚙️ {t('settings')}</Link>} />
      <div className="card flex items-center gap-4 p-4">
        <CharacterAvatar id={profile.avatar.character} color={profile.avatar.color} costume={profile.avatar.costume} size={72} />
        <div className="flex-1"><p className="text-xl font-black">{profile.display_name}</p><p className="text-sm text-slate-500">@{profile.username}</p>
          <p className="text-xs font-bold text-brand">{t('level')} {level} · {d?.xp ?? 0} XP · 🔥 {d?.streak ?? 0}</p></div>
        <button className="chip" onClick={() => setEdit(true)}>Edit</button>
      </div>

      <div className="grid grid-cols-3 gap-2 text-center text-xs font-black">
        <Link to="/analytics" className="card p-3">📊<br />{t('analytics')}</Link>
        <Link to="/friends" className="card p-3">🤝<br />{t('friends')}</Link>
        <Link to="/leaderboard" className="card p-3">🏆<br />{t('leaderboard')}</Link>
        <Link to="/notebook" className="card p-3">📒<br />{t('notebook')}</Link>
        <Link to="/plan" className="card p-3">🗓️<br />{t('plan')}</Link>
        <Link to="/revision" className="card p-3">🔁<br />{t('revision')}</Link>
      </div>

      <section className="card p-4">
        <h2 className="h2">🏅 {t('achievements')} ({achs.filter((a) => a.earned_at).length}/{achs.length})</h2>
        <div className="mt-3 grid grid-cols-3 gap-2">{achs.map((a) => (
          <div key={a.id} className={`grid place-items-center rounded-2xl p-2 text-center ${a.earned_at ? 'bg-sun/15' : 'bg-slate-100 opacity-60 grayscale dark:bg-slate-900'}`} title={a.description}>
            <span className="text-3xl">{a.icon}</span><span className="text-[11px] font-black leading-tight">{a.title}</span><span className="text-[9px] text-slate-500">{a.description}</span></div>))}</div>
      </section>

      <section className="card p-4">
        <h2 className="h2">🎭 Character collection</h2>
        <p className="text-xs text-slate-500">Tap a character to read about them. Costumes unlock as you level up.</p>
        <div className="mt-3 grid grid-cols-3 gap-2">{CHARACTER_IDS.map((c) => (
          <button key={c} onClick={() => setBio(c)} className="grid place-items-center rounded-2xl bg-slate-50 p-2 dark:bg-slate-900/40"><Character id={c} size={70} still pose="idle" /><span className="text-[10px] font-black">{CHARACTERS[c].name}</span></button>))}</div>
        <p className="mt-3 text-xs font-black">Costumes unlocked: {unlockedCostumes.length}/{COSTUMES.length}</p>
        <div className="mt-1 flex flex-wrap gap-1">{COSTUMES.map((c) => <span key={c.id} className={`chip ${c.level <= level ? 'bg-emerald-100 text-emerald-700' : 'opacity-50'}`}>{c.level <= level ? '✔' : `🔒 L${c.level}`} {c.name}</span>)}</div>
      </section>

      <button className="btn-secondary" onClick={() => void signOut()}>{t('logout')}</button>

      <Modal open={edit} onClose={() => setEdit(false)} title="Edit profile">
        <label className="label" htmlFor="nm">Nickname</label><input id="nm" className="input" maxLength={30} value={name} onChange={(e) => setName(e.target.value)} />
        <p className="label mt-3">Avatar</p>
        <div className="grid grid-cols-6 gap-1">{CHARACTER_IDS.map((c) => <button key={c} onClick={() => { setChar(c); setCostume(undefined); }} className={`rounded-full p-0.5 ${char === c ? 'ring-4 ring-brand' : ''}`} aria-label={CHARACTERS[c].name}><CharacterAvatar id={c} size={40} color={profile.avatar.color} /></button>)}</div>
        <p className="label mt-3">Costume</p>
        <div className="flex flex-wrap gap-1"><button className={`chip ${!costume ? 'bg-brand text-white' : ''}`} onClick={() => setCostume(undefined)}>None</button>
          {unlockedCostumes.filter((c) => c.character === char).map((c) => <button key={c.id} className={`chip ${costume === c.id ? 'bg-brand text-white' : ''}`} onClick={() => setCostume(c.id)}>{c.name}</button>)}</div>
        <motion.div className="mt-3 grid place-items-center"><Character id={char} costume={costume} size={110} pose="wave" /></motion.div>
        {msg && <p className="text-sm font-bold text-rose-600">{msg}</p>}
        <button className="btn-primary mt-3 w-full" onClick={save}>Save</button>
      </Modal>
      <Modal open={!!bio} onClose={() => setBio(null)} title={bio ? CHARACTERS[bio].name : ''}>
        {bio && <div className="grid place-items-center gap-2 text-center"><Character id={bio} pose="dance" size={140} /><p className="text-sm font-bold">{CHARACTERS[bio].personality}</p><p className="text-xs text-slate-500">Role: {CHARACTERS[bio].role}</p></div>}
      </Modal>
    </div>
  );
}
