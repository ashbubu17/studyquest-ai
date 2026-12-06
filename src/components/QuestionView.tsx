// Renders every question type and captures an Answer. Grading happens outside this component.
import { motion } from 'framer-motion';
import { useEffect, useMemo, useState } from 'react';
import type { Answer, Prompt, QType } from '@/lib/types';

function shuffled<T>(xs: T[], seed: string): T[] {
  let h = 0; for (const c of seed) h = (h * 31 + c.charCodeAt(0)) | 0;
  const a = [...xs]; for (let i = a.length - 1; i > 0; i--) { h = (h * 1103515245 + 12345) | 0; const j = Math.abs(h) % (i + 1); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

export function isAnswered(type: QType, a: Answer | null, prompt: Prompt) {
  if (!a) return false;
  if (type === 'mcq') return a.choice !== undefined;
  if (type === 'tf') return a.value !== undefined;
  if (type === 'numeric') return String(a.value ?? '').trim() !== '';
  if (type === 'fill' || type === 'short') return (a.text ?? '').trim() !== '';
  if (type === 'order') return (a.order?.length ?? 0) === (prompt.items?.length ?? 0);
  if (type === 'match') return Object.keys(a.pairs ?? {}).length === (prompt.left?.length ?? 0);
  return false;
}

export function QuestionView({ id, type, prompt, value, onChange, disabled, reveal }: {
  id: string; type: QType; prompt: Prompt; value: Answer | null; onChange: (a: Answer) => void; disabled?: boolean;
  reveal?: { correctChoice?: number; correct?: boolean } | null;
}) {
  const [matchLeft, setMatchLeft] = useState<number | null>(null);
  const items = useMemo(() => shuffled(prompt.items ?? [], id), [prompt.items, id]);
  const rightOrder = useMemo(() => shuffled((prompt.right ?? []).map((_, i) => i), id + 'r'), [prompt.right, id]);
  useEffect(() => setMatchLeft(null), [id]);

  return (
    <div className="grid gap-3">
      {prompt.passage && <div className="rounded-2xl bg-sky/10 p-4 text-sm leading-relaxed ring-1 ring-sky/30">{prompt.passage}</div>}
      <p className="whitespace-pre-line text-lg font-extrabold leading-snug">{prompt.text}</p>

      {type === 'mcq' && prompt.options?.map((o, i) => {
        const chosen = value?.choice === i; const isKey = reveal?.correctChoice === i;
        return (
          <motion.button key={i} data-answer="option" whileTap={{ scale: 0.98 }} disabled={disabled} onClick={() => onChange({ choice: i })}
            className={`flex items-center gap-3 rounded-2xl border-2 p-3 text-left font-bold transition ${isKey ? 'border-mint bg-mint/15' : chosen ? (reveal ? 'border-rose-400 bg-rose-50 dark:bg-rose-900/30' : 'border-brand bg-brand-50 dark:bg-brand-700/30') : 'border-slate-200 bg-white dark:border-slate-600 dark:bg-slate-800'}`}>
            <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-xl text-sm font-black ${chosen ? 'bg-brand text-white' : 'bg-slate-100 dark:bg-slate-700'}`}>{String.fromCharCode(65 + i)}</span>{o}
          </motion.button>
        );
      })}

      {type === 'tf' && (
        <div className="grid grid-cols-2 gap-3">
          {[true, false].map((v) => (
            <button key={String(v)} data-answer="option" disabled={disabled} onClick={() => onChange({ value: v })}
              className={`rounded-2xl border-2 p-4 text-lg font-black ${value?.value === v ? 'border-brand bg-brand-50 dark:bg-brand-700/30' : 'border-slate-200 bg-white dark:border-slate-600 dark:bg-slate-800'}`}>
              {v ? '✔ True / Benar' : '✘ False / Palsu'}
            </button>))}
        </div>
      )}

      {(type === 'fill' || type === 'short') && (
        <input data-answer="input" className="input text-lg" disabled={disabled} placeholder="Type your answer…" value={value?.text ?? ''} onChange={(e) => onChange({ text: e.target.value })} autoComplete="off" autoCapitalize="none" />
      )}

      {type === 'numeric' && (
        <div className="flex items-center gap-2">
          <input data-answer="input" className="input text-lg" inputMode="decimal" disabled={disabled} placeholder="Your answer" value={String(value?.value ?? '')}
            onChange={(e) => onChange({ value: e.target.value.replace(/[^0-9.,\-]/g, '') })} />
          {prompt.unit && <span className="font-black text-slate-500">{prompt.unit}</span>}
        </div>
      )}

      {type === 'order' && (() => {
        const picked = value?.order ?? []; const left = items.filter((x) => !picked.includes(x));
        return (
          <div className="grid gap-3">
            <div className="min-h-14 rounded-2xl border-2 border-dashed border-brand-200 p-2">
              {picked.length === 0 && <p className="p-2 text-sm text-slate-400">Tap the items below in the correct order</p>}
              <div className="flex flex-wrap gap-2">{picked.map((x, i) => (
                <button key={x} disabled={disabled} onClick={() => onChange({ order: picked.filter((y) => y !== x) })} className="rounded-xl bg-brand px-3 py-2 text-sm font-bold text-white">{i + 1}. {x}</button>))}</div>
            </div>
            <div className="flex flex-wrap gap-2">{left.map((x) => (
              <motion.button layout key={x} data-answer="order-item" disabled={disabled} onClick={() => onChange({ order: [...picked, x] })} className="rounded-xl bg-white px-3 py-2 text-sm font-bold ring-2 ring-slate-200 dark:bg-slate-800 dark:ring-slate-600">{x}</motion.button>))}</div>
          </div>
        );
      })()}

      {type === 'match' && (() => {
        const pairs = value?.pairs ?? {};
        const colorFor = (l: number) => ['#7C3AED', '#0EA5E9', '#10B981', '#F59E0B', '#EC4899', '#EF4444'][l % 6];
        return (
          <div className="grid grid-cols-2 gap-3">
            <div className="grid gap-2">{prompt.left?.map((l, i) => (
              <button key={i} data-answer="match-left" disabled={disabled} onClick={() => setMatchLeft(i)}
                className={`rounded-2xl border-2 p-3 text-left text-sm font-bold ${matchLeft === i ? 'border-brand bg-brand-50 dark:bg-brand-700/30' : 'border-slate-200 bg-white dark:border-slate-600 dark:bg-slate-800'}`}
                style={pairs[String(i)] !== undefined ? { borderColor: colorFor(i) } : undefined}>{l}</button>))}</div>
            <div className="grid gap-2">{rightOrder.map((ri) => {
              const owner = Object.entries(pairs).filter(([, r]) => r === String(ri)).map(([l]) => +l);
              return (
                <button key={ri} data-answer="match-right" disabled={disabled || matchLeft === null} onClick={() => { if (matchLeft === null) return; onChange({ pairs: { ...pairs, [String(matchLeft)]: String(ri) } }); setMatchLeft(null); }}
                  className="rounded-2xl border-2 border-slate-200 bg-white p-3 text-left text-sm font-bold dark:border-slate-600 dark:bg-slate-800"
                  style={owner.length ? { borderColor: colorFor(owner[0]) } : undefined}>
                  {prompt.right![ri]}{owner.length > 0 && <span className="ml-1 text-xs" style={{ color: colorFor(owner[0]) }}>●{owner.length > 1 ? owner.length : ''}</span>}
                </button>);
            })}</div>
            <p className="col-span-2 text-xs text-slate-500">Tap an item on the left, then its match on the right. Several items may share the same match.</p>
          </div>
        );
      })()}
    </div>
  );
}
