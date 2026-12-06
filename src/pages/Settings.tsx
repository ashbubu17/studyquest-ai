import { useEffect, useState } from 'react';
import { useAuth } from '@/lib/auth';
import { rpc, supabase, friendlyError } from '@/lib/supabase';
import { downloadLevelForOffline, getLevels, offlineReadyAt } from '@/lib/curriculum';
import type { Level, StudentPrivacy } from '@/lib/types';
import { PageHeader, Spinner } from '@/components/ui';

function Toggle({ label, desc, checked, onChange, disabled }: { label: string; desc?: string; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <label className={`flex items-center gap-3 py-2 ${disabled ? 'opacity-50' : ''}`}>
      <span className="flex-1"><span className="block text-sm font-black">{label}</span>{desc && <span className="block text-xs text-slate-500">{desc}</span>}</span>
      <input type="checkbox" role="switch" className="h-6 w-11 cursor-pointer appearance-none rounded-full bg-slate-300 transition before:block before:h-5 before:w-5 before:translate-x-0.5 before:rounded-full before:bg-white before:shadow before:transition checked:bg-brand checked:before:translate-x-5 dark:bg-slate-600"
        checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
    </label>
  );
}

export default function Settings() {
  const { student, profile, updateSettings, updateStudent, signOut } = useAuth();
  const [levels, setLevels] = useState<Level[]>([]);
  const [code, setCode] = useState<string | null>(null);
  const [dl, setDl] = useState<string>(''); const [ready, setReady] = useState<string | undefined>();
  const [pw, setPw] = useState(''); const [pw2, setPw2] = useState(''); const [msg, setMsg] = useState(''); const [err, setErr] = useState('');
  const [guardians, setGuardians] = useState<{ display_name: string }[]>([]);

  useEffect(() => {
    void getLevels().then(setLevels).catch(() => {});
    if (student) {
      void offlineReadyAt(student.level_id).then(setReady);
      void supabase.from('guardian_links').select('guardian:profiles!guardian_links_guardian_id_fkey(display_name)').eq('student_id', student.id).then(({ data }) =>
        setGuardians(((data ?? []) as unknown as { guardian: { display_name: string } }[]).map((g) => g.guardian).filter(Boolean)));
    }
  }, [student]);

  if (!student || !profile) return <Spinner />;
  const s = student.settings; const p = student.privacy;
  const child = student.age_band === 'child';
  const setPrivacy = (patch: Partial<StudentPrivacy>) => updateStudent({ privacy: { ...p, ...patch } }).catch((e) => setErr(friendlyError(e)));

  async function changePassword() {
    setMsg(''); setErr('');
    if (pw.length < 8 || pw !== pw2) return setErr('Passwords must match and be at least 8 characters.');
    const { error } = await supabase.auth.updateUser({ password: pw });
    if (error) setErr(friendlyError(error)); else { setMsg('Password changed.'); setPw(''); setPw2(''); }
  }
  async function download() {
    setDl('Starting…');
    try { await downloadLevelForOffline(student!.level_id, (d, t) => setDl(`Downloading ${d}/${t} chapters…`)); setDl('Done! Lessons and practice now work offline.'); setReady(new Date().toISOString()); }
    catch (e) { setDl(friendlyError(e)); }
  }

  return (
    <div className="grid gap-4 p-4">
      <PageHeader title="⚙️ Settings" />
      <section className="card p-4">
        <h2 className="h2">Appearance & accessibility</h2>
        <div className="mt-2 grid grid-cols-3 gap-2">{(['light', 'dark', 'system'] as const).map((t) => (
          <button key={t} onClick={() => updateSettings({ theme: t })} className={`rounded-xl border-2 py-2 text-sm font-bold capitalize ${s.theme === t ? 'border-brand bg-brand-50 dark:bg-brand-700/30' : 'border-slate-200 dark:border-slate-600'}`}>{t === 'light' ? '☀️' : t === 'dark' ? '🌙' : '📱'} {t}</button>))}</div>
        <div className="mt-3"><p className="text-sm font-black">Text size</p>
          <div className="mt-1 grid grid-cols-4 gap-2">{[0.9, 1, 1.15, 1.3].map((v) => <button key={v} onClick={() => updateSettings({ textScale: v })} className={`rounded-xl border-2 py-1 font-black ${s.textScale === v ? 'border-brand' : 'border-slate-200 dark:border-slate-600'}`} style={{ fontSize: `${v}rem` }}>A</button>)}</div></div>
        <Toggle label="Reduce motion" desc="Fewer animations; characters stay still" checked={s.reducedMotion} onChange={(v) => updateSettings({ reducedMotion: v })} />
        <Toggle label="Sound effects" checked={s.sound} onChange={(v) => updateSettings({ sound: v })} />
        <Toggle label="Read lessons aloud automatically" desc="Uses your phone's built-in voice" checked={!!s.tts} onChange={(v) => updateSettings({ tts: v })} />
        <Toggle label={student.language === 'ms' ? 'Show English help in lessons' : 'Show BM help in lessons'} checked={!!s.showAlt} onChange={(v) => updateSettings({ showAlt: v })} />
        <div className="mt-2"><p className="text-sm font-black">Characters</p>
          <div className="mt-1 grid grid-cols-3 gap-2">{([['on', 'Full'], ['minimal', 'Minimal'], ['off', 'Off']] as const).map(([v, l]) => (
            <button key={v} onClick={() => updateSettings({ characters: v })} className={`rounded-xl border-2 py-2 text-sm font-bold ${s.characters === v ? 'border-brand bg-brand-50 dark:bg-brand-700/30' : 'border-slate-200 dark:border-slate-600'}`}>{l}</button>))}</div></div>
      </section>

      <section className="card p-4">
        <h2 className="h2">Learning</h2>
        <label className="mt-2 block text-sm font-black">Language
          <select className="input mt-1" value={student.language} onChange={(e) => updateStudent({ language: e.target.value as 'ms' | 'en' })}><option value="ms">Bahasa Melayu</option><option value="en">English</option></select></label>
        <label className="mt-3 block text-sm font-black">Education level
          <select className="input mt-1" value={student.level_id} onChange={(e) => updateStudent({ level_id: e.target.value })}>{levels.map((l) => <option key={l.id} value={l.id}>{l.name_en}{l.status === 'coming_soon' ? ' (coming soon)' : ''}</option>)}</select></label>
        <label className="mt-3 block text-sm font-black">Daily goal: {student.daily_minutes} min
          <input type="range" min={10} max={120} step={5} className="w-full accent-brand" value={student.daily_minutes} onChange={(e) => updateStudent({ daily_minutes: Number(e.target.value) })} /></label>
      </section>

      <section className="card p-4">
        <h2 className="h2">Offline</h2>
        <p className="text-xs text-slate-500">Download lessons and practice for your level so you can learn without internet. Your answers sync when you're back online.</p>
        {ready && <p className="mt-1 text-xs font-bold text-emerald-600">Last downloaded {new Date(ready).toLocaleString()}</p>}
        <button className="btn-secondary mt-2 w-full" onClick={download}>📥 Download for offline</button>
        {dl && <p className="mt-1 text-xs font-bold">{dl}</p>}
      </section>

      <section className="card p-4">
        <h2 className="h2">Privacy</h2>
        {child && <p className="mt-1 rounded-xl bg-amber-50 p-2 text-xs font-bold text-amber-800 dark:bg-amber-900/30 dark:text-amber-200">Because you're under 13, friends, live battles and public leaderboards stay off unless your linked guardian turns them on.</p>}
        <label className="mt-2 block text-sm font-black">Leaderboards
          <select className="input mt-1" value={p.leaderboard} onChange={(e) => setPrivacy({ leaderboard: e.target.value as StudentPrivacy['leaderboard'] })}>
            <option value="friends_family">Friends & family only</option><option value="level">Also on my level's leaderboard</option><option value="hidden">Hidden</option></select></label>
        <Toggle label="Allow friend requests" checked={p.allowFriendRequests} onChange={(v) => setPrivacy({ allowFriendRequests: v })} />
        <Toggle label="Allow Quick Match with other students" checked={p.allowQuickMatch} onChange={(v) => setPrivacy({ allowQuickMatch: v })} />
        <Toggle label="Show when I'm online to friends" checked={p.showOnline} onChange={(v) => setPrivacy({ showOnline: v })} />
      </section>

      <section className="card p-4">
        <h2 className="h2">Guardian</h2>
        {guardians.length > 0 ? <p className="mt-1 text-sm">Linked guardian{guardians.length > 1 ? 's' : ''}: <b>{guardians.map((g) => g.display_name).join(', ')}</b></p> : <p className="mt-1 text-sm text-slate-500">No guardian linked yet.</p>}
        <p className="mt-1 text-xs text-slate-500">A guardian can see your progress, set safety controls and reset your password if you forget it.</p>
        {code ? <div className="mt-2 rounded-2xl bg-brand-50 p-3 text-center dark:bg-slate-900"><p className="text-xs font-bold">Give this code to your guardian (valid 24 hours):</p><p className="font-mono text-3xl font-black tracking-widest text-brand">{code}</p></div>
          : <button className="btn-secondary mt-2 w-full" onClick={() => rpc<string>('create_link_code').then(setCode).catch((e) => setErr(friendlyError(e)))}>👪 Create a guardian link code</button>}
      </section>

      <section className="card p-4">
        <h2 className="h2">Account</h2>
        <p className="text-sm text-slate-500">Username: <b>@{profile.username}</b> · Friend code: <b className="font-mono">{student.friend_code}</b></p>
        <div className="mt-2 grid gap-2">
          <input type="password" className="input" placeholder="New password (min 8)" autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} />
          <input type="password" className="input" placeholder="Confirm new password" autoComplete="new-password" value={pw2} onChange={(e) => setPw2(e.target.value)} />
          <button className="btn-secondary" onClick={changePassword}>Change password</button>
        </div>
        {msg && <p className="mt-2 text-sm font-bold text-emerald-600">{msg}</p>}
        {err && <p className="mt-2 text-sm font-bold text-rose-600">{err}</p>}
        <p className="mt-3 text-xs text-slate-500">What we store: nickname, username, level, language, settings and learning progress. No email, school, address or phone number. To delete your account and data, ask your guardian or the StudyQuest administrator.</p>
        <button className="btn-ghost mt-2 w-full text-rose-600" onClick={() => void signOut()}>Log out</button>
      </section>
    </div>
  );
}
