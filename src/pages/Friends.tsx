import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '@/lib/auth';
import { rpc, friendlyError, supabase } from '@/lib/supabase';
import type { Avatar } from '@/lib/types';
import { CharacterAvatar } from '@/characters/Character';
import { ErrorBox, OnlineOnly, PageHeader, Spinner, Modal } from '@/components/ui';

interface F { id: number; status: 'pending' | 'accepted' | 'blocked'; incoming: boolean; student_id: string; username: string; display_name: string; avatar: Avatar; level_id: string; online: boolean }

export default function Friends() { return <OnlineOnly what="Friends"><Inner /></OnlineOnly>; }

function Inner() {
  const { student } = useAuth();
  const nav = useNavigate();
  const [list, setList] = useState<F[] | null>(null);
  const [code, setCode] = useState(''); const [msg, setMsg] = useState(''); const [error, setError] = useState('');
  const [menu, setMenu] = useState<F | null>(null);
  const [reportReason, setReportReason] = useState('');
  const load = () => rpc<F[]>('my_friends').then(setList).catch((e) => setError(friendlyError(e)));
  useEffect(() => { void load(); }, []);
  const blocked = student && (student.guardian_controls?.friends === false || (student.age_band === 'child' && !student.guardian_controls?.friends));

  async function add() {
    setMsg(''); setError('');
    try { await rpc('send_friend_request', { p_code: code.trim().toUpperCase() }); setMsg('Friend request sent! 🎉'); setCode(''); void load(); }
    catch (e) { setError(friendlyError(e)); }
  }
  async function act(fn: () => Promise<unknown>) { try { await fn(); setMenu(null); void load(); } catch (e) { setError(friendlyError(e)); } }

  if (!student) return <Spinner />;
  const incoming = list?.filter((f) => f.status === 'pending' && f.incoming) ?? [];
  const outgoing = list?.filter((f) => f.status === 'pending' && !f.incoming) ?? [];
  const friends = list?.filter((f) => f.status === 'accepted') ?? [];
  const blockedList = list?.filter((f) => f.status === 'blocked') ?? [];

  return (
    <div className="p-4">
      <PageHeader title="🤝 Friends" subtitle="Add friends with their friend code — no phone numbers or emails" />
      <div className="card p-4 text-center">
        <p className="text-xs font-black uppercase text-slate-500">Your friend code</p>
        <p className="mt-1 font-mono text-3xl font-black tracking-widest text-brand">{student.friend_code}</p>
        <button className="chip mt-2" onClick={() => { void navigator.clipboard?.writeText(student.friend_code); setMsg('Code copied'); }}>📋 Copy</button>
        <p className="mt-2 text-[11px] text-slate-500">Only share it with people you know in real life.</p>
      </div>
      {blocked ? (
        <p className="mt-4 rounded-2xl bg-amber-50 p-3 text-sm font-bold text-amber-800 dark:bg-amber-900/30 dark:text-amber-200">👪 Adding friends is turned off by your guardian. Ask them to turn on "Friends" in their guardian dashboard.</p>
      ) : (
        <div className="card mt-4 flex gap-2 p-3">
          <input className="input flex-1 font-mono uppercase" placeholder="Enter a friend code" value={code} maxLength={8} onChange={(e) => setCode(e.target.value.replace(/[^a-z0-9]/gi, ''))} aria-label="Friend code" />
          <button className="btn-primary" disabled={code.length < 6} onClick={add}>Add</button>
        </div>)}
      {msg && <p className="mt-2 text-sm font-bold text-emerald-600">{msg}</p>}
      {error && <div className="mt-2"><ErrorBox error={error} /></div>}
      {!list ? <Spinner /> : (
        <div className="mt-4 grid gap-4">
          {incoming.length > 0 && <section><h2 className="h2 mb-2">Requests</h2><ul className="grid gap-2">{incoming.map((f) => (
            <li key={f.id} className="card flex items-center gap-3 p-3"><CharacterAvatar id={f.avatar?.character ?? 'patapim'} color={f.avatar?.color} size={40} />
              <div className="flex-1"><p className="font-black">{f.display_name}</p><p className="text-xs text-slate-500">@{f.username}</p></div>
              <button className="btn-primary px-3 py-2 text-sm" onClick={() => act(() => rpc('respond_friend_request', { p_id: f.id, p_accept: true }))}>Accept</button>
              <button className="btn-ghost px-3 py-2 text-sm" onClick={() => act(() => rpc('respond_friend_request', { p_id: f.id, p_accept: false }))}>Decline</button></li>))}</ul></section>}
          <section><h2 className="h2 mb-2">Friends ({friends.length})</h2>
            {friends.length === 0 ? <p className="text-sm text-slate-500">No friends yet. Share your code with a classmate or sibling.</p> :
              <ul className="grid gap-2">{friends.map((f) => (
                <li key={f.id} className="card flex items-center gap-3 p-3">
                  <div className="relative"><CharacterAvatar id={f.avatar?.character ?? 'patapim'} color={f.avatar?.color} costume={f.avatar?.costume} size={44} />{f.online && <span className="absolute -bottom-0.5 -right-0.5 h-3.5 w-3.5 rounded-full bg-emerald-500 ring-2 ring-white" aria-label="online" />}</div>
                  <div className="flex-1"><p className="font-black">{f.display_name}</p><p className="text-xs text-slate-500">@{f.username} · {f.online ? 'online now' : 'offline'}</p></div>
                  <button className="btn-primary px-3 py-2 text-sm" onClick={() => nav(`/challenge?invite=${f.student_id}`)}>⚔️ Challenge</button>
                  <button className="btn-ghost px-2 py-2" onClick={() => setMenu(f)} aria-label={`More options for ${f.display_name}`}>⋯</button>
                </li>))}</ul>}
          </section>
          {outgoing.length > 0 && <section><h2 className="h2 mb-2">Sent</h2><ul className="grid gap-1 text-sm">{outgoing.map((f) => <li key={f.id} className="flex justify-between rounded-xl bg-white/60 p-2 dark:bg-slate-800/60"><span className="font-bold">{f.display_name} (@{f.username})</span><span className="text-slate-500">pending</span></li>)}</ul></section>}
          {blockedList.length > 0 && <section><h2 className="h2 mb-2">Blocked</h2><ul className="grid gap-1 text-sm">{blockedList.map((f) => <li key={f.id} className="flex items-center justify-between rounded-xl bg-white/60 p-2 dark:bg-slate-800/60"><span className="font-bold">@{f.username}</span><button className="chip" onClick={() => act(() => rpc('remove_friend', { p_other: f.student_id }))}>Unblock</button></li>)}</ul></section>}
        </div>)}
      <Modal open={!!menu} onClose={() => setMenu(null)} title={menu?.display_name}>
        {menu && <div className="grid gap-2">
          <button className="btn-secondary" onClick={() => act(() => rpc('remove_friend', { p_other: menu.student_id }))}>Remove friend</button>
          <button className="btn-secondary text-rose-600" onClick={() => act(() => rpc('block_user', { p_other: menu.student_id }))}>Block</button>
          <div className="mt-2 grid gap-2 rounded-2xl bg-slate-50 p-3 dark:bg-slate-900/40">
            <p className="text-sm font-black">Report username</p>
            <input className="input text-sm" placeholder="What's wrong? (optional)" value={reportReason} onChange={(e) => setReportReason(e.target.value)} maxLength={200} />
            <button className="btn-ghost text-sm" onClick={() => act(async () => { const { error } = await supabase.from('username_reports').insert({ reporter: student.id, reported: menu.student_id, reason: reportReason || 'inappropriate username' }); if (error) throw error; setMsg('Report sent to the administrator. Thank you.'); })}>Send report</button>
          </div>
        </div>}
      </Modal>
    </div>
  );
}
