import { motion } from 'framer-motion';
import { useEffect, useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '@/lib/auth';
import { friendlyError, supabase } from '@/lib/supabase';
import { getLevels } from '@/lib/curriculum';
import { Character, CharacterAvatar } from '@/characters/Character';
import { CHARACTER_IDS, CHARACTERS } from '@/characters/registry';
import type { CharacterId, Level } from '@/lib/types';
import { Logo } from './Welcome';

function Shell({ children, pose = 'wave', char = 'tralalero' as CharacterId }: { children: React.ReactNode; pose?: 'wave' | 'talk' | 'think'; char?: CharacterId }) {
  return (
    <div className="flex min-h-dvh flex-col px-5 pb-8 pt-[max(env(safe-area-inset-top),1.5rem)]">
      <Link to="/" className="self-center"><Logo /></Link>
      <div className="mx-auto -mb-6 mt-2"><Character id={char} pose={pose} size={96} /></div>
      <motion.div initial={{ y: 20, opacity: 0 }} animate={{ y: 0, opacity: 1 }} className="card mx-auto w-full max-w-md p-5 pt-8">{children}</motion.div>
    </div>
  );
}

function PasswordInput({ value, onChange, id, label, autoComplete }: { value: string; onChange: (v: string) => void; id: string; label: string; autoComplete: string }) {
  const [show, setShow] = useState(false);
  return (
    <div>
      <label className="label" htmlFor={id}>{label}</label>
      <div className="relative">
        <input id={id} className="input pr-16" type={show ? 'text' : 'password'} value={value} onChange={(e) => onChange(e.target.value)} autoComplete={autoComplete} required minLength={8} />
        <button type="button" className="absolute right-2 top-1/2 -translate-y-1/2 rounded-xl px-2 py-1 text-xs font-black text-brand" onClick={() => setShow((s) => !s)} aria-label={show ? 'Hide password' : 'Show password'}>{show ? 'Hide' : 'Show'}</button>
      </div>
    </div>
  );
}

export function Login() {
  const { signIn, session } = useAuth();
  const nav = useNavigate(); const loc = useLocation() as { state?: { from?: string } };
  const [username, setUsername] = useState(''); const [password, setPassword] = useState(''); const [remember, setRemember] = useState(true);
  const [error, setError] = useState(''); const [busy, setBusy] = useState(false);
  useEffect(() => { if (session) nav(loc.state?.from ?? '/', { replace: true }); }, [session, nav, loc.state]);
  async function submit(e: FormEvent) {
    e.preventDefault(); setBusy(true); setError('');
    try { await signIn(username, password, remember); } catch (err) { setError(friendlyError(err)); } finally { setBusy(false); }
  }
  return (
    <Shell>
      <h1 className="h1 text-center">Welcome back!</h1>
      <form className="mt-4 grid gap-4" onSubmit={submit}>
        <div><label className="label" htmlFor="u">Username</label>
          <input id="u" className="input" value={username} onChange={(e) => setUsername(e.target.value.toLowerCase().replace(/\s/g, ''))} autoComplete="username" autoCapitalize="none" required /></div>
        <PasswordInput id="p" label="Password" value={password} onChange={setPassword} autoComplete="current-password" />
        <label className="flex items-center gap-2 text-sm font-bold"><input type="checkbox" className="h-5 w-5 accent-brand" checked={remember} onChange={(e) => setRemember(e.target.checked)} /> Remember me on this device</label>
        {error && <p className="rounded-xl bg-rose-50 p-3 text-sm font-bold text-rose-600 dark:bg-rose-900/30" role="alert">{error}</p>}
        <button className="btn-primary py-4 text-lg" disabled={busy}>{busy ? 'Logging in…' : 'Log in'}</button>
      </form>
      <div className="mt-4 flex justify-between text-sm font-bold">
        <Link to="/forgot" className="text-brand">Forgot password?</Link>
        <Link to="/register" className="text-brand">Create account</Link>
      </div>
    </Shell>
  );
}

export function Forgot() {
  return (
    <Shell pose="think" char="patapim">
      <h1 className="h1 text-center">Forgot your password?</h1>
      <div className="mt-3 grid gap-3 text-sm font-semibold">
        <p>StudyQuest student accounts use a <b>username</b>, not an email — so we never ask children for an email address. Recovery is done by a trusted adult:</p>
        <ol className="ml-5 list-decimal space-y-1">
          <li>Ask your <b>parent or guardian</b> to log in to their StudyQuest guardian account.</li>
          <li>In the Guardian dashboard, they tap your name → <b>Reset password</b>, and set a new one.</li>
          <li>Log in with the new password and change it in Settings if you like.</li>
        </ol>
        <p>No guardian account yet? Your guardian can create one (choose "Parent / guardian" when registering), then link to you using a code from your <b>Profile → Link a guardian</b>. If you can't log in at all, ask the StudyQuest administrator at your school or home to reset it.</p>
      </div>
      <Link to="/login" className="btn-secondary mt-5 w-full">Back to login</Link>
    </Shell>
  );
}

const COLORS = ['#EDE9FE', '#E0F2FE', '#D1FAE5', '#FEF3C7', '#FCE7F3', '#FEE2E2'];

export function Register() {
  const { signUp, session } = useAuth();
  const nav = useNavigate();
  const [role, setRole] = useState<'student' | 'guardian'>('student');
  const [displayName, setDisplayName] = useState(''); const [username, setUsername] = useState('');
  const [password, setPassword] = useState(''); const [confirm, setConfirm] = useState('');
  const [levelId, setLevelId] = useState('form2'); const [language, setLanguage] = useState<'ms' | 'en'>('ms');
  const [ageBand, setAgeBand] = useState<'child' | 'teen' | 'adult'>('teen');
  const [character, setCharacter] = useState<CharacterId>('tralalero'); const [color, setColor] = useState(COLORS[0]);
  const [guardianOk, setGuardianOk] = useState(false);
  const [levels, setLevels] = useState<Level[]>([]);
  const [avail, setAvail] = useState<boolean | null>(null);
  const [error, setError] = useState(''); const [busy, setBusy] = useState(false);

  useEffect(() => { if (session) nav('/', { replace: true }); }, [session, nav]);
  useEffect(() => { void supabase.from('education_levels').select('*').order('sort').then(({ data }) => setLevels((data as Level[]) ?? [])); void getLevels; }, []);
  useEffect(() => {
    if (!/^[a-z0-9_]{3,20}$/.test(username)) { setAvail(null); return; }
    const t = setTimeout(async () => { const { data } = await supabase.rpc('username_available', { p_username: username }); setAvail(Boolean(data)); }, 350);
    return () => clearTimeout(t);
  }, [username]);

  const pwOk = password.length >= 8 && password === confirm;
  const needsGuardian = role === 'student' && ageBand === 'child';
  async function submit(e: FormEvent) {
    e.preventDefault(); setError('');
    if (!pwOk) return setError('Passwords must match and be at least 8 characters.');
    if (avail === false) return setError('That username is already taken.');
    if (needsGuardian && !guardianOk) return setError('A parent or guardian needs to tick the approval box.');
    setBusy(true);
    try { await signUp({ username, password, displayName: displayName.trim() || username, role, levelId: role === 'student' ? levelId : undefined, language, avatar: { character, color }, ageBand: role === 'student' ? ageBand : 'adult' }); }
    catch (err) { setError(friendlyError(err)); } finally { setBusy(false); }
  }
  const lvl = levels.find((l) => l.id === levelId);

  return (
    <Shell pose="talk" char={character}>
      <h1 className="h1 text-center">Create your account</h1>
      <form className="mt-4 grid gap-4" onSubmit={submit}>
        <div className="grid grid-cols-2 gap-2 rounded-2xl bg-slate-100 p-1 dark:bg-slate-900">
          {(['student', 'guardian'] as const).map((r) => (
            <button type="button" key={r} onClick={() => setRole(r)} className={`rounded-xl py-2 text-sm font-black ${role === r ? 'bg-white shadow dark:bg-slate-700' : 'text-slate-500'}`}>{r === 'student' ? '🎒 Student' : '👪 Parent / guardian'}</button>))}
        </div>
        <div><label className="label" htmlFor="dn">Nickname (shown to friends)</label>
          <input id="dn" className="input" maxLength={30} value={displayName} onChange={(e) => setDisplayName(e.target.value)} placeholder="e.g. Ally" />
          <p className="mt-1 text-xs text-slate-500">Please don't use your full real name.</p></div>
        <div><label className="label" htmlFor="un">Username (for logging in)</label>
          <input id="un" className="input" value={username} onChange={(e) => setUsername(e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, ''))} maxLength={20} autoCapitalize="none" autoComplete="username" required />
          <p className={`mt-1 text-xs font-bold ${avail === false ? 'text-rose-600' : avail ? 'text-emerald-600' : 'text-slate-500'}`}>
            {avail === false ? '✘ Already taken' : avail ? '✔ Available' : '3–20 lowercase letters, numbers or _'}</p></div>
        <PasswordInput id="pw" label="Password (min 8 characters)" value={password} onChange={setPassword} autoComplete="new-password" />
        <PasswordInput id="pw2" label="Confirm password" value={confirm} onChange={setConfirm} autoComplete="new-password" />
        {confirm && !pwOk && <p className="-mt-2 text-xs font-bold text-rose-600">Passwords don't match yet.</p>}

        {role === 'student' && (<>
          <div><label className="label" htmlFor="lv">Education level</label>
            <select id="lv" className="input" value={levelId} onChange={(e) => setLevelId(e.target.value)}>
              {levels.map((l) => <option key={l.id} value={l.id}>{l.name_en} — {l.name_ms}{l.status === 'coming_soon' ? ' (content coming soon)' : ''}</option>)}
            </select>
            {lvl?.status === 'coming_soon' && <p className="mt-1 text-xs font-bold text-amber-600">Lessons for this level are not available yet. You can still create an account; Form 2 content is ready now.</p>}</div>
          <div><span className="label">I am…</span>
            <div className="grid grid-cols-3 gap-2">{([['child', 'Under 13'], ['teen', '13 – 17'], ['adult', '18+']] as const).map(([v, l]) => (
              <button type="button" key={v} onClick={() => setAgeBand(v)} className={`rounded-xl border-2 py-2 text-sm font-bold ${ageBand === v ? 'border-brand bg-brand-50 dark:bg-brand-700/30' : 'border-slate-200 dark:border-slate-600'}`}>{l}</button>))}</div></div>
          {needsGuardian && (
            <label className="flex gap-2 rounded-2xl bg-amber-50 p-3 text-xs font-bold text-amber-800 dark:bg-amber-900/30 dark:text-amber-200">
              <input type="checkbox" className="mt-0.5 h-5 w-5 accent-brand" checked={guardianOk} onChange={(e) => setGuardianOk(e.target.checked)} />
              I am the parent/guardian and I approve this account. (Friends, multiplayer and public leaderboards stay off until a guardian links and turns them on.)
            </label>)}
        </>)}

        <div><span className="label">Preferred language</span>
          <div className="grid grid-cols-2 gap-2">{([['ms', 'Bahasa Melayu'], ['en', 'English']] as const).map(([v, l]) => (
            <button type="button" key={v} onClick={() => setLanguage(v)} className={`rounded-xl border-2 py-2 text-sm font-bold ${language === v ? 'border-brand bg-brand-50 dark:bg-brand-700/30' : 'border-slate-200 dark:border-slate-600'}`}>{l}</button>))}</div></div>

        <div><span className="label">Choose your avatar</span>
          <div className="grid grid-cols-6 gap-2">{CHARACTER_IDS.map((c) => (
            <button type="button" key={c} onClick={() => setCharacter(c)} aria-label={CHARACTERS[c].name} className={`rounded-full p-0.5 ${character === c ? 'ring-4 ring-brand' : ''}`}><CharacterAvatar id={c} size={44} color={color} /></button>))}</div>
          <div className="mt-2 flex gap-2">{COLORS.map((c) => <button type="button" key={c} onClick={() => setColor(c)} aria-label={`Colour ${c}`} className={`h-7 w-7 rounded-full ring-2 ${color === c ? 'ring-brand' : 'ring-transparent'}`} style={{ background: c }} />)}</div></div>

        {error && <p className="rounded-xl bg-rose-50 p-3 text-sm font-bold text-rose-600 dark:bg-rose-900/30" role="alert">{error}</p>}
        <button className="btn-primary py-4 text-lg" disabled={busy}>{busy ? 'Creating…' : 'Create account'}</button>
        <p className="text-center text-xs text-slate-500">We only store what's needed to run StudyQuest: nickname, username, level, language and learning progress. No email, school or phone number.</p>
      </form>
      <p className="mt-4 text-center text-sm font-bold">Already have an account? <Link to="/login" className="text-brand">Log in</Link></p>
    </Shell>
  );
}
