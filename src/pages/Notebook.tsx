// Notes, flashcards (with a simple flip-review mode) and bookmarks. All private to the student (RLS: own rows only).
import { AnimatePresence, motion } from 'framer-motion';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '@/lib/auth';
import { supabase, friendlyError } from '@/lib/supabase';
import { Empty, OnlineOnly, PageHeader, Spinner, Modal } from '@/components/ui';

interface Note { id: string; title: string; body: string; target: string | null; updated_at: string }
interface Card { id: string; front: string; back: string; subject_id: string | null }
interface BM { target: string; created_at: string; chapters: { title_ms: string; number: number } | null }

export default function Notebook() { return <OnlineOnly what="Your notebook"><Inner /></OnlineOnly>; }

function Inner() {
  const { student } = useAuth();
  const [tab, setTab] = useState<'notes' | 'cards' | 'saved'>('notes');
  const [notes, setNotes] = useState<Note[] | null>(null);
  const [cards, setCards] = useState<Card[]>([]);
  const [saved, setSaved] = useState<BM[]>([]);
  const [edit, setEdit] = useState<Partial<Note> | null>(null);
  const [newCard, setNewCard] = useState<{ front: string; back: string } | null>(null);
  const [review, setReview] = useState<number | null>(null); const [flip, setFlip] = useState(false);
  const [error, setError] = useState('');

  async function load() {
    if (!student) return;
    const [n, c, b] = await Promise.all([
      supabase.from('notes').select('*').eq('student_id', student.id).order('updated_at', { ascending: false }),
      supabase.from('flashcards').select('*').eq('student_id', student.id).order('created_at', { ascending: false }),
      supabase.from('bookmarks').select('target, created_at').eq('student_id', student.id),
    ]);
    setNotes((n.data ?? []) as Note[]); setCards((c.data ?? []) as Card[]);
    const bms = (b.data ?? []) as { target: string; created_at: string }[];
    const { data: chs } = bms.length ? await supabase.from('chapters').select('id, title_ms, number').in('id', bms.map((x) => x.target)) : { data: [] };
    const byId = new Map(((chs ?? []) as { id: string; title_ms: string; number: number }[]).map((c) => [c.id, c]));
    setSaved(bms.map((x) => ({ ...x, chapters: byId.get(x.target) ?? null })));
  }
  useEffect(() => { void load(); }, [student?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  async function saveNote() {
    if (!student || !edit) return;
    const row = { title: (edit.title ?? '').slice(0, 120), body: edit.body ?? '' };
    const r = edit.id ? await supabase.from('notes').update(row).eq('id', edit.id) : await supabase.from('notes').insert({ ...row, student_id: student.id });
    if (r.error) setError(friendlyError(r.error)); else { setEdit(null); void load(); }
  }
  async function del(table: 'notes' | 'flashcards', id: string) { await supabase.from(table).delete().eq('id', id); void load(); }
  async function addCard() {
    if (!student || !newCard) return;
    const { error: e } = await supabase.from('flashcards').insert({ student_id: student.id, front: newCard.front.slice(0, 500), back: newCard.back.slice(0, 1000) });
    if (e) setError(friendlyError(e)); else { setNewCard(null); void load(); }
  }

  if (!notes) return <Spinner />;
  return (
    <div className="p-4">
      <PageHeader title="📒 Notebook" subtitle="Private to you" />
      <div className="grid grid-cols-3 gap-1 rounded-2xl bg-slate-100 p-1 dark:bg-slate-900">{([['notes', `📝 Notes (${notes.length})`], ['cards', `🃏 Cards (${cards.length})`], ['saved', `🔖 Saved (${saved.length})`]] as const).map(([v, l]) => (
        <button key={v} onClick={() => setTab(v)} className={`rounded-xl py-2 text-xs font-black ${tab === v ? 'bg-white shadow dark:bg-slate-700' : 'text-slate-500'}`}>{l}</button>))}</div>
      {error && <p className="mt-2 text-sm font-bold text-rose-600">{error}</p>}

      {tab === 'notes' && (<div className="mt-4 grid gap-2">
        <button className="btn-primary" onClick={() => setEdit({ title: '', body: '' })}>+ New note</button>
        {notes.length === 0 && <Empty icon="📝" title="No notes yet" text="Write down things you want to remember." />}
        {notes.map((n) => (
          <button key={n.id} className="card p-3 text-left" onClick={() => setEdit(n)}><p className="font-black">{n.title || 'Untitled'}</p><p className="line-clamp-2 text-sm text-slate-500">{n.body}</p><p className="mt-1 text-[10px] text-slate-400">{new Date(n.updated_at).toLocaleString()}</p></button>))}
      </div>)}

      {tab === 'cards' && (<div className="mt-4 grid gap-2">
        <div className="grid grid-cols-2 gap-2"><button className="btn-primary" onClick={() => setNewCard({ front: '', back: '' })}>+ New card</button><button className="btn-secondary" disabled={!cards.length} onClick={() => { setReview(0); setFlip(false); }}>▶ Review</button></div>
        {cards.length === 0 && <Empty icon="🃏" title="No flashcards yet" text="Make your own, or ask the helper chat to “Create flashcards” and save them." />}
        {cards.map((c) => (<div key={c.id} className="card flex items-start gap-2 p-3"><div className="flex-1"><p className="font-black">{c.front}</p><p className="text-sm text-slate-500">{c.back}</p></div><button className="chip" onClick={() => del('flashcards', c.id)} aria-label="Delete card">🗑</button></div>))}
      </div>)}

      {tab === 'saved' && (<div className="mt-4 grid gap-2">
        {saved.length === 0 && <Empty icon="🔖" title="Nothing saved" text="Tap 🔖 Save on a chapter to keep it here." />}
        {saved.map((b) => <Link key={b.target} to={`/chapter/${b.target}`} className="card p-3 font-black">🔖 {b.chapters ? `Bab ${b.chapters.number}: ${b.chapters.title_ms}` : b.target}</Link>)}
      </div>)}

      <Modal open={!!edit} onClose={() => setEdit(null)} title={edit?.id ? 'Edit note' : 'New note'}>
        <input className="input" placeholder="Title" value={edit?.title ?? ''} onChange={(e) => setEdit({ ...edit, title: e.target.value })} />
        <textarea className="input mt-2 min-h-40" placeholder="Write your note…" value={edit?.body ?? ''} onChange={(e) => setEdit({ ...edit, body: e.target.value })} maxLength={20000} />
        <div className="mt-3 grid grid-cols-2 gap-2">{edit?.id ? <button className="btn-ghost text-rose-600" onClick={() => { void del('notes', edit.id!); setEdit(null); }}>Delete</button> : <span />}<button className="btn-primary" onClick={saveNote}>Save</button></div>
      </Modal>
      <Modal open={!!newCard} onClose={() => setNewCard(null)} title="New flashcard">
        <input className="input" placeholder="Front (question or term)" value={newCard?.front ?? ''} onChange={(e) => setNewCard({ front: e.target.value, back: newCard?.back ?? '' })} />
        <textarea className="input mt-2" placeholder="Back (answer or meaning)" value={newCard?.back ?? ''} onChange={(e) => setNewCard({ back: e.target.value, front: newCard?.front ?? '' })} />
        <button className="btn-primary mt-3 w-full" disabled={!newCard?.front || !newCard?.back} onClick={addCard}>Save card</button>
      </Modal>
      <Modal open={review !== null} onClose={() => setReview(null)} title={review !== null ? `Card ${review + 1}/${cards.length}` : ''}>
        {review !== null && cards[review] && (<>
          <AnimatePresence mode="wait"><motion.button key={review + String(flip)} initial={{ rotateY: 90 }} animate={{ rotateY: 0 }} exit={{ rotateY: -90 }} transition={{ duration: 0.2 }} onClick={() => setFlip(!flip)}
            className={`grid min-h-40 w-full place-items-center rounded-3xl p-5 text-center text-lg font-black ${flip ? 'bg-emerald-50 dark:bg-emerald-900/30' : 'bg-brand-50 dark:bg-slate-900'}`}>{flip ? cards[review].back : cards[review].front}<span className="mt-2 block text-xs font-bold text-slate-400">tap to flip</span></motion.button></AnimatePresence>
          <div className="mt-3 grid grid-cols-2 gap-2"><button className="btn-secondary" disabled={review === 0} onClick={() => { setReview(review - 1); setFlip(false); }}>‹ Prev</button>
            <button className="btn-primary" onClick={() => { if (review + 1 >= cards.length) setReview(null); else { setReview(review + 1); setFlip(false); } }}>{review + 1 >= cards.length ? 'Done' : 'Next ›'}</button></div>
        </>)}
      </Modal>
    </div>
  );
}
