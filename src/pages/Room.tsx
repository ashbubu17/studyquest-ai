// Live match room. The server owns the clock: question i opens at started_at + i·(T+R) and closes T seconds later.
// Clients only display that timeline (corrected for clock offset); answers are graded and scored server-side.
import { AnimatePresence, motion } from 'framer-motion';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useAuth } from '@/lib/auth';
import { rpc, supabase, friendlyError } from '@/lib/supabase';
import { describeKey } from '@/lib/grade';
import { sfx } from '@/lib/sound';
import type { Answer, AnswerKey, Avatar, Prompt, QType } from '@/lib/types';
import { CharacterAvatar, Character } from '@/characters/Character';
import { useStage } from '@/characters/Stage';
import { QuestionView, isAnswered } from '@/components/QuestionView';
import { ErrorBox, OnlineOnly, Spinner } from '@/components/ui';

interface Player { student_id: string; username: string; display_name: string; avatar: Avatar; ready: boolean; score: number; correct: number; answered: number; left: boolean }
interface RoomView {
  room: { id: string; code: string; name: string; mode: 'group' | 'quick' | 'friend'; host_id: string; subject_id: string | null; chapter_id: string | null; question_count: number; seconds_per_question: number; reveal_seconds: number; max_players: number; status: 'lobby' | 'playing' | 'finished' | 'cancelled'; started_at: string | null };
  server_now: string; players: Player[];
}
interface RoomQ { index: number; id: string; type: QType; prompt: Prompt; open_at: string; close_at: string; server_now: string; mine: { answer: Answer; correct: boolean; points: number } | null; key: AnswerKey | null; explanation: string | null }

export default function RoomPage() { return <OnlineOnly what="Live matches"><Inner /></OnlineOnly>; }

function Inner() {
  const { roomId = '' } = useParams();
  const { session } = useAuth();
  const me = session?.user.id;
  const nav = useNavigate();
  const { setFocus, react } = useStage();
  const [v, setV] = useState<RoomView | null>(null);
  const [error, setError] = useState('');
  const offset = useRef(0);                     // serverTime - clientTime
  const [now, setNow] = useState(Date.now());
  const [q, setQ] = useState<RoomQ | null>(null);
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [mine, setMine] = useState<{ correct: boolean; points: number } | null>(null);
  const [revealed, setRevealed] = useState<RoomQ | null>(null);
  const finishing = useRef(false);

  const applyView = useCallback((x: RoomView) => { offset.current = new Date(x.server_now).getTime() - Date.now(); setV(x); }, []);
  const refresh = useCallback(() => rpc<RoomView>('room_state', { p_room: roomId }).then(applyView).catch((e) => setError(friendlyError(e))), [roomId, applyView]);

  useEffect(() => {
    void refresh();
    const ch = supabase.channel(`room-${roomId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'room_players', filter: `room_id=eq.${roomId}` }, () => void refresh())
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'rooms', filter: `id=eq.${roomId}` }, () => void refresh())
      .subscribe();
    const backup = window.setInterval(() => void refresh(), 8000);   // in case a realtime event is missed on a weak connection
    return () => { void supabase.removeChannel(ch); window.clearInterval(backup); };
  }, [roomId, refresh]);

  useEffect(() => { const iv = window.setInterval(() => setNow(Date.now()), 200); return () => window.clearInterval(iv); }, []);
  useEffect(() => { setFocus(v?.room.status === 'playing'); return () => setFocus(false); }, [v?.room.status, setFocus]);

  // Timeline from the server clock.
  const r = v?.room;
  const serverNow = now + offset.current;
  const T = (r?.seconds_per_question ?? 20) * 1000; const R = (r?.reveal_seconds ?? 4) * 1000;
  const start = r?.started_at ? new Date(r.started_at).getTime() : null;
  const elapsed = start ? serverNow - start : -1;
  const idx = start && elapsed >= 0 ? Math.floor(elapsed / (T + R)) : -1;
  const inSlot = start ? elapsed - idx * (T + R) : 0;
  const answering = idx >= 0 && idx < (r?.question_count ?? 0) && inSlot < T;
  const over = r?.status === 'finished' || (r?.status === 'playing' && idx >= (r?.question_count ?? 0));

  // Load each question when it opens; load the reveal (key + explanation) once it closes.
  useEffect(() => {
    if (r?.status !== 'playing' || idx < 0 || idx >= r.question_count) return;
    if (answering && q?.index !== idx) {
      setAnswer(null); setMine(null); setRevealed(null);
      rpc<RoomQ>('room_question', { p_room: roomId, p_index: idx }).then((x) => { setQ(x); if (x.mine) setMine(x.mine); }).catch(() => {});
    }
    if (!answering && q?.index === idx && !revealed) {
      rpc<RoomQ>('room_question', { p_room: roomId, p_index: idx }).then((x) => { if (x.key) setRevealed(x); }).catch(() => {});
    }
  }, [idx, answering, r?.status, roomId, q?.index, revealed, r?.question_count]);

  useEffect(() => {
    if (!over || finishing.current || r?.status === 'finished') return;
    finishing.current = true;
    const tryFinish = () => rpc<RoomView>('finish_room', { p_room: roomId }).then((x) => { applyView(x); react('results'); }).catch(() => { setTimeout(tryFinish, 1500); });
    setTimeout(tryFinish, 1200);
  }, [over, r?.status, roomId, applyView, react]);

  async function submit() {
    if (!q || mine) return;
    try {
      const res = await rpc<{ duplicate: boolean; correct?: boolean; points?: number }>('submit_room_answer', { p_room: roomId, p_index: q.index, p_answer: answer });
      if (!res.duplicate) { setMine({ correct: !!res.correct, points: res.points ?? 0 }); if (res.correct) sfx.correct(); else sfx.wrong(); }
    } catch (e) { setError(friendlyError(e)); }
  }
  async function leave() { await rpc('leave_room', { p_room: roomId }).catch(() => {}); nav('/challenge'); }

  if (error && !v) return <div className="p-4"><ErrorBox error={error} /><button className="btn-secondary mt-3 w-full" onClick={() => nav('/challenge')}>Back</button></div>;
  if (!v || !r) return <Spinner label="Joining room…" />;
  const players = v.players.filter((p) => !p.left);
  const meP = v.players.find((p) => p.student_id === me);
  const isHost = r.host_id === me;

  // ---------------- lobby
  if (r.status === 'lobby') {
    const allReady = players.length >= 2 && players.every((p) => p.ready);
    return (
      <div className="grid gap-4 p-4">
        <header className="flex items-center gap-2"><button className="btn-ghost px-3" onClick={leave}>‹ Leave</button><h1 className="h1 flex-1 truncate">{r.name}</h1></header>
        <div className="card p-4 text-center">
          <p className="text-xs font-black uppercase text-slate-500">Room code</p>
          <p className="font-mono text-4xl font-black tracking-[0.3em] text-brand">{r.code}</p>
          <button className="chip mt-2" onClick={() => void navigator.clipboard?.writeText(r.code)}>📋 Copy code</button>
          <p className="mt-2 text-xs text-slate-500">{r.question_count} questions · {r.seconds_per_question}s each · up to {r.max_players} players</p>
        </div>
        <div className="card p-4">
          <h2 className="h2">Players ({players.length}/{r.max_players})</h2>
          <ul className="mt-2 grid gap-2">{players.map((p) => (
            <motion.li key={p.student_id} layout initial={{ scale: 0.8, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} className="flex items-center gap-3">
              <CharacterAvatar id={p.avatar?.character ?? 'patapim'} color={p.avatar?.color} costume={p.avatar?.costume} size={40} />
              <span className="flex-1 font-black">{p.display_name}{p.student_id === me && ' (you)'}{p.student_id === r.host_id && ' 👑'}</span>
              <span className={`chip ${p.ready ? 'bg-emerald-500 text-white' : ''}`}>{p.ready ? 'Ready' : 'Not ready'}</span>
            </motion.li>))}</ul>
          {players.length < 2 && <p className="mt-3 text-sm text-slate-500">Waiting for at least one more player to join with the code…</p>}
        </div>
        {meP && <button className={meP.ready ? 'btn-secondary' : 'btn-primary'} onClick={() => rpc('set_ready', { p_room: roomId, p_ready: !meP.ready }).then(refresh).catch((e) => setError(friendlyError(e)))}>{meP.ready ? 'Not ready' : "I'm ready!"}</button>}
        {isHost && <button className="btn-primary py-4" disabled={!allReady} onClick={() => rpc<RoomView>('start_room', { p_room: roomId }).then(applyView).catch((e) => setError(friendlyError(e)))}>{allReady ? 'Start match' : 'Waiting for everyone to be ready'}</button>}
        {error && <ErrorBox error={error} />}
      </div>);
  }

  // ---------------- results
  if (r.status === 'finished' || over) {
    const sorted = [...v.players].sort((a, b) => b.score - a.score);
    const top = sorted[0]?.score ?? 0;
    const iWon = meP && meP.score === top && top > 0;
    return (
      <div className="grid gap-4 p-4">
        <div className="card p-5 text-center">
          <Character id={iWon ? 'cappuccina' : 'tralalero'} pose={iWon ? 'celebrate' : 'encourage'} size={120} className="mx-auto" />
          <h1 className="h1">{r.status !== 'finished' ? 'Calculating results…' : iWon ? 'You won! 🏆' : 'Match complete!'}</h1>
          {meP && <p className="mt-1 text-sm font-bold text-slate-500">{meP.correct}/{r.question_count} correct · {meP.score} points</p>}
        </div>
        <ol className="grid gap-2">{sorted.map((p, k) => (
          <li key={p.student_id} className={`card flex items-center gap-3 p-3 ${p.student_id === me ? 'ring-2 ring-brand' : ''}`}>
            <span className="text-xl font-black">{['🥇', '🥈', '🥉'][k] ?? k + 1}</span><CharacterAvatar id={p.avatar?.character ?? 'patapim'} color={p.avatar?.color} size={36} />
            <span className="flex-1 font-black">{p.display_name}{p.left && ' (left)'}</span><span className="font-black">{p.score}</span></li>))}</ol>
        <p className="text-center text-xs text-slate-500">Questions from this match are now in your learning history.</p>
        <button className="btn-primary" onClick={() => nav('/challenge')}>Play again</button>
      </div>);
  }

  // ---------------- playing
  const countdown = start && elapsed < 0 ? Math.ceil(-elapsed / 1000) : 0;
  const secondsLeft = answering ? Math.ceil((T - inSlot) / 1000) : 0;
  return (
    <div className="flex min-h-dvh flex-col p-4">
      <header className="flex items-center gap-2 text-sm font-black">
        <span className="chip">{r.name}</span><span className="flex-1 text-center">{idx >= 0 ? `Q${Math.min(idx + 1, r.question_count)}/${r.question_count}` : 'Get ready'}</span>
        <span className="chip">⭐ {meP?.score ?? 0}</span>
      </header>
      <div className="mt-2 flex gap-2 overflow-x-auto">{[...players].sort((a, b) => b.score - a.score).map((p) => (
        <div key={p.student_id} className={`flex min-w-max items-center gap-1 rounded-full bg-white px-2 py-1 text-xs font-black shadow dark:bg-slate-800 ${p.student_id === me ? 'ring-2 ring-brand' : ''}`}>
          <CharacterAvatar id={p.avatar?.character ?? 'patapim'} color={p.avatar?.color} size={22} />{p.display_name}: {p.score}</div>))}</div>
      <AnimatePresence mode="wait">
        {countdown > 0 ? (
          <motion.div key="cd" className="grid flex-1 place-items-center" initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
            <motion.p key={countdown} initial={{ scale: 2, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} className="text-8xl font-black text-brand">{countdown}</motion.p>
          </motion.div>
        ) : q && q.index === idx ? (
          <motion.div key={'q' + idx} initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="mt-4 grid gap-3">
            <div className="h-2 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700"><div className="h-full bg-brand transition-all" style={{ width: answering ? `${100 - (inSlot / T) * 100}%` : '0%' }} /></div>
            <div className="card p-5">
              <div className="mb-2 flex justify-between text-xs font-black"><span>{answering ? `${secondsLeft}s left` : "Time's up!"}</span>{mine && <span className={mine.correct ? 'text-emerald-600' : 'text-rose-500'}>{mine.correct ? `+${mine.points}` : '0 points'}</span>}</div>
              <QuestionView id={q.id} type={q.type} prompt={q.prompt} value={answer} onChange={setAnswer} disabled={!!mine || !answering}
                reveal={revealed?.key ? { correct: mine?.correct, correctChoice: q.type === 'mcq' ? (revealed.key as { correct: number }).correct : undefined } : null} />
              {revealed?.key && <p className="mt-3 rounded-2xl bg-slate-50 p-3 text-sm font-bold dark:bg-slate-900/40">Answer: {describeKey(q.type, revealed.key, q.prompt)}. {revealed.explanation}</p>}
            </div>
            {answering && !mine && <button className="btn-primary py-4" disabled={!isAnswered(q.type, answer, q.prompt)} onClick={submit}>Lock in answer</button>}
            {answering && mine && <p className="text-center text-sm font-black text-slate-500">Answer locked. Waiting for the timer…</p>}
          </motion.div>
        ) : <Spinner key="load" label="Next question…" />}
      </AnimatePresence>
      {error && <p className="mt-2 text-center text-xs font-bold text-rose-500">{error}</p>}
      <button className="btn-ghost mt-auto text-sm" onClick={leave}>Leave match</button>
    </div>
  );
}
