// Multiplayer hub: Quick Match (real students only), group rooms, friend challenges, join by code,
// and a clearly-labelled practice bot for when nobody is online.
import { motion } from 'framer-motion';
import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '@/lib/auth';
import { rpc, friendlyError } from '@/lib/supabase';
import { getChapters, getSubjects } from '@/lib/curriculum';
import type { Chapter, Subject } from '@/lib/types';
import { Character } from '@/characters/Character';
import { ErrorBox, OnlineOnly, PageHeader } from '@/components/ui';

interface View { room: { id: string } }

export default function Challenge() { return <OnlineOnly what="Multiplayer battles"><Inner /></OnlineOnly>; }

function Inner() {
  const { student } = useAuth();
  const nav = useNavigate();
  const [sp] = useSearchParams();
  const invite = sp.get('invite'); const joinParam = sp.get('join');
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [chapters, setChapters] = useState<Chapter[]>([]);
  const [subject, setSubject] = useState('');
  const [chapter, setChapter] = useState('');
  const [count, setCount] = useState(10); const [secs, setSecs] = useState(20); const [max, setMax] = useState(6); const [diff, setDiff] = useState<number | ''>('');
  const [name, setName] = useState('');
  const [code, setCode] = useState(joinParam ?? '');
  const [searching, setSearching] = useState(false); const [waitS, setWaitS] = useState(0);
  const [error, setError] = useState(''); const [busy, setBusy] = useState(false);
  const poll = useRef<number | undefined>(undefined);

  useEffect(() => { if (student) getSubjects(student.level_id).then(setSubjects).catch(() => {}); }, [student]);
  useEffect(() => { setChapter(''); if (subject) getChapters(subject).then((c) => setChapters(c.filter((x) => x.content_status !== 'structure_only'))).catch(() => {}); else setChapters([]); }, [subject]);
  useEffect(() => { if (joinParam) void join(joinParam); }, [joinParam]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => { window.clearInterval(poll.current); if (searching) void rpc('cancel_quick_match').catch(() => {}); }, [searching]);

  const mpOff = student && (student.guardian_controls?.multiplayer === false || (student.age_band === 'child' && !student.guardian_controls?.multiplayer));

  async function quick() {
    setError(''); setSearching(true); setWaitS(0);
    const tryMatch = async () => {
      try {
        const r = await rpc<{ status: string; view?: View }>('quick_match', { p_subject: subject || null });
        if (r.status === 'matched' && r.view) { window.clearInterval(poll.current); setSearching(false); nav(`/room/${r.view.room.id}`); }
      } catch (e) { window.clearInterval(poll.current); setSearching(false); setError(friendlyError(e)); }
    };
    await tryMatch();
    poll.current = window.setInterval(() => { setWaitS((s) => s + 3); void tryMatch(); }, 3000);
  }
  async function cancel() { window.clearInterval(poll.current); setSearching(false); await rpc('cancel_quick_match').catch(() => {}); }

  async function create(mode: 'group' | 'friend') {
    setBusy(true); setError('');
    try {
      const v = await rpc<View>('create_room', { p_name: name || (mode === 'friend' ? 'Friend Challenge' : 'Quiz Battle'), p_mode: mode, p_subject: subject || null, p_chapter: chapter || null,
        p_difficulty: diff === '' ? null : diff, p_count: count, p_seconds: secs, p_max: max, p_invite: mode === 'friend' ? invite : null });
      nav(`/room/${v.room.id}`);
    } catch (e) { setError(friendlyError(e)); } finally { setBusy(false); }
  }
  async function join(c = code) {
    setBusy(true); setError('');
    try { const v = await rpc<View>('join_room', { p_code: c.trim().toUpperCase() }); nav(`/room/${v.room.id}`); }
    catch (e) { setError(friendlyError(e)); } finally { setBusy(false); }
  }

  if (mpOff) return (
    <div className="p-4"><PageHeader title="⚔️ Challenge" back={false} />
      <div className="card p-5 text-center"><Character id="chimpanzini" pose="think" size={120} className="mx-auto" />
        <p className="mt-2 font-black">Live battles are turned off by your guardian.</p>
        <p className="mt-1 text-sm text-slate-500">You can still practise against the practice bot.</p>
        <Link to="/bot-match" className="btn-primary mt-4 w-full">🤖 Practice vs bot</Link></div></div>);

  const settings = (
    <div className="grid gap-2">
      <select className="input py-2 text-sm" value={subject} onChange={(e) => setSubject(e.target.value)} aria-label="Subject"><option value="">Any subject (mixed)</option>{subjects.map((s) => <option key={s.id} value={s.id}>{s.icon} {s.name_ms}</option>)}</select>
      {subject && <select className="input py-2 text-sm" value={chapter} onChange={(e) => setChapter(e.target.value)} aria-label="Chapter"><option value="">All chapters</option>{chapters.map((c) => <option key={c.id} value={c.id}>Bab {c.number}: {c.title_ms}</option>)}</select>}
    </div>);

  return (
    <div className="grid gap-4 p-4">
      <PageHeader title="⚔️ Challenge" subtitle="Live quiz battles with real students" back={false} />
      {error && <ErrorBox error={/not_enough_questions|not enough/i.test(error) ? 'Not enough questions for that selection yet — try a different subject or "Any subject".' : error} />}

      <section className="card overflow-hidden p-4">
        <div className="flex items-center gap-3"><Character id="bombardiro" pose="fly" size={84} /><div><h2 className="h2">Quick Match</h2><p className="text-xs text-slate-500">Get paired with a real student at your level who is searching right now.</p></div></div>
        <div className="mt-3">{settings}</div>
        {searching ? (
          <div className="mt-3 grid gap-2 text-center">
            <motion.p animate={{ opacity: [0.4, 1, 0.4] }} transition={{ repeat: Infinity, duration: 1.5 }} className="font-black text-brand">Searching for an opponent… {waitS}s</motion.p>
            {waitS >= 30 && <p className="text-xs text-slate-500">No one else is searching right now. You can keep waiting, invite a friend, or practise with the bot (clearly marked as a bot).</p>}
            <div className="grid grid-cols-2 gap-2"><button className="btn-secondary" onClick={cancel}>Cancel</button><Link to="/bot-match" className="btn-ghost" onClick={cancel}>🤖 Bot practice</Link></div>
          </div>
        ) : <button className="btn-primary mt-3 w-full py-3" onClick={quick}>Find a match</button>}
      </section>

      {invite && (
        <section className="card border-2 border-brand p-4">
          <h2 className="h2">Challenge your friend</h2><p className="text-xs text-slate-500">They'll get a notification with a Join button.</p>
          <div className="mt-3">{settings}</div>
          <button className="btn-primary mt-3 w-full" disabled={busy} onClick={() => create('friend')}>Send challenge</button>
        </section>)}

      <section className="card p-4">
        <h2 className="h2">Join with a code</h2>
        <div className="mt-2 flex gap-2"><input className="input flex-1 font-mono uppercase" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/[^a-z0-9]/gi, ''))} placeholder="ABC123" aria-label="Room code" />
          <button className="btn-primary" disabled={code.length < 6 || busy} onClick={() => join()}>Join</button></div>
      </section>

      <section className="card p-4">
        <h2 className="h2">Create a group room</h2><p className="text-xs text-slate-500">For classmates, siblings or a study group. Share the code.</p>
        <div className="mt-3 grid gap-2">
          <input className="input py-2 text-sm" placeholder="Room name (optional)" maxLength={40} value={name} onChange={(e) => setName(e.target.value)} />
          {settings}
          <div className="grid grid-cols-2 gap-2 text-xs font-bold">
            <label>Questions<select className="input mt-1 py-2" value={count} onChange={(e) => setCount(Number(e.target.value))}>{[5, 7, 10, 15, 20].map((n) => <option key={n}>{n}</option>)}</select></label>
            <label>Seconds each<select className="input mt-1 py-2" value={secs} onChange={(e) => setSecs(Number(e.target.value))}>{[10, 15, 20, 30, 45].map((n) => <option key={n}>{n}</option>)}</select></label>
            <label>Max players<select className="input mt-1 py-2" value={max} onChange={(e) => setMax(Number(e.target.value))}>{[2, 4, 6, 8, 12, 20].map((n) => <option key={n}>{n}</option>)}</select></label>
            <label>Difficulty<select className="input mt-1 py-2" value={diff} onChange={(e) => setDiff(e.target.value === '' ? '' : Number(e.target.value))}><option value="">Mixed</option>{[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{'★'.repeat(n)}</option>)}</select></label>
          </div>
          <button className="btn-primary" disabled={busy} onClick={() => create('group')}>Create room</button>
        </div>
      </section>

      <Link to="/bot-match" className="card flex items-center gap-3 p-4"><span className="text-3xl">🤖</span><div className="flex-1"><p className="font-black">Practice vs StudyBot</p><p className="text-xs text-slate-500">A computer opponent — always labelled as a bot. Works offline.</p></div><span className="text-slate-400">›</span></Link>
      <Link to="/leaderboard" className="card flex items-center gap-3 p-4"><span className="text-3xl">🏆</span><div className="flex-1"><p className="font-black">Leaderboards</p><p className="text-xs text-slate-500">Family, friends and your level</p></div><span className="text-slate-400">›</span></Link>
    </div>
  );
}
