import { motion } from 'framer-motion';
import type { Visual as V } from '@/lib/types';

/** Lightweight built-in diagrams so lessons work offline with no image downloads. */
export function Visual({ v }: { v: V }) {
  const cap = 'caption' in v && v.caption ? <p className="mt-2 text-center text-xs font-bold text-slate-500">{v.caption}</p> : null;
  switch (v.kind) {
    case 'pattern':
      return (<div><div className="flex flex-wrap items-center justify-center gap-2 text-3xl">
        {v.items.map((x, i) => <motion.span key={i} initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ delay: i * 0.12 }}>{x}</motion.span>)}
        {v.next && <motion.span className="grid h-10 w-10 place-items-center rounded-xl border-2 border-dashed border-brand text-base font-black text-brand" animate={{ scale: [1, 1.1, 1] }} transition={{ repeat: Infinity, duration: 1.4 }}>?</motion.span>}
      </div>{cap}</div>);
    case 'flow':
      return (<div><div className="flex flex-wrap items-center justify-center gap-1">
        {v.steps.map((s, i) => (<div key={i} className="flex items-center gap-1">
          <motion.span initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.25 }} className="rounded-xl bg-brand-100 px-3 py-2 text-sm font-extrabold text-brand-700 dark:bg-slate-700 dark:text-brand-200">{s}</motion.span>
          {i < v.steps.length - 1 && <span className="font-black text-brand">→</span>}
        </div>))}
      </div>{cap}</div>);
    case 'boxes':
      return (<div><div className="flex flex-wrap justify-center gap-2">{v.terms.map((t, i) => <motion.span key={i} initial={{ scale: 0.6, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ delay: i * 0.1 }} className="rounded-2xl bg-sky/15 px-3 py-2 text-sm font-extrabold text-sky-700 ring-2 ring-sky/30 dark:text-sky-300">{t}</motion.span>)}</div>{cap}</div>);
    case 'emoji':
      return <div className="text-center text-4xl tracking-widest">{v.text}{cap}</div>;
    case 'dots':
      return (<div className="grid place-items-center gap-1">{v.rows.map((n, r) => (
        <div key={r} className="flex gap-1">{Array.from({ length: n }, (_, i) => <motion.span key={i} className="h-4 w-4 rounded-full bg-bubble" initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ delay: (r * 4 + i) * 0.05 }} />)}</div>))}{cap}</div>);
    case 'table':
      return (<div className="overflow-x-auto"><table className="mx-auto text-sm">
        {v.head.length > 0 && <thead><tr>{v.head.map((h, i) => <th key={i} className="border-b-2 border-brand-200 px-3 py-1 text-left font-black">{h}</th>)}</tr></thead>}
        <tbody>{v.rows.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j} className={`px-3 py-1 font-bold ${v.head.length ? 'border-b border-slate-100 dark:border-slate-700' : 'text-center'}`}>{c}</td>)}</tr>)}</tbody>
      </table>{cap}</div>);
    case 'timeline':
      return (<div className="relative pl-6">
        <div className="absolute bottom-1 left-2 top-1 w-1 rounded bg-brand-200" />
        {v.events.map((e, i) => (<motion.div key={i} className="relative mb-3" initial={{ opacity: 0, x: -10 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: i * 0.2 }}>
          <span className="absolute -left-[1.15rem] top-1 h-3 w-3 rounded-full bg-brand ring-4 ring-brand-100" />
          <div className="text-xs font-black text-brand">{e.when}</div><div className="font-bold">{e.label}</div>
        </motion.div>))}{cap}</div>);
    case 'tree':
      return (<div className="grid gap-2">
        <div className="mx-auto rounded-2xl bg-brand px-4 py-2 text-center font-black text-white">{v.root}</div>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">{v.children.map((c, i) => (
          <motion.div key={i} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.12 }} className="rounded-2xl bg-white p-2 ring-2 ring-brand-100 dark:bg-slate-900 dark:ring-slate-700">
            <div className="text-sm font-black text-brand-700 dark:text-brand-200">{c.label}</div>
            {c.children?.map((x, j) => <div key={j} className="text-xs font-bold text-slate-600 dark:text-slate-300">• {x}</div>)}
          </motion.div>))}</div>{cap}</div>);
    case 'scale': {
      const km = (v.ratio * v.mapCm) / 100000;
      return (<div className="grid gap-2">
        <div className="mx-auto flex w-64 items-end">{Array.from({ length: v.mapCm }, (_, i) => (
          <div key={i} className={`h-4 flex-1 border-2 border-ink ${i % 2 ? 'bg-white' : 'bg-ink'} dark:border-slate-200`} />))}</div>
        <div className="mx-auto flex w-64 justify-between text-xs font-black"><span>0</span><span>{km} km</span></div>
        <p className="text-center text-sm font-bold">1 : {v.ratio.toLocaleString()} → {v.mapCm} cm = {km} km</p>{cap}</div>);
    }
  }
}
