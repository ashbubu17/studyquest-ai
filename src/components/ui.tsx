import { AnimatePresence, motion } from 'framer-motion';
import { useEffect, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';

export function ProgressRing({ value, size = 64, stroke = 8, color = '#7C3AED', children }: { value: number; size?: number; stroke?: number; color?: string; children?: ReactNode }) {
  const r = (size - stroke) / 2; const c = 2 * Math.PI * r; const v = Math.max(0, Math.min(100, value));
  return (
    <div className="relative grid place-items-center" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} stroke="currentColor" className="text-slate-200 dark:text-slate-700" strokeWidth={stroke} fill="none" />
        <motion.circle cx={size / 2} cy={size / 2} r={r} stroke={color} strokeWidth={stroke} fill="none" strokeLinecap="round"
          strokeDasharray={c} initial={{ strokeDashoffset: c }} animate={{ strokeDashoffset: c - (c * v) / 100 }} transition={{ duration: 0.9, ease: 'easeOut' }} />
      </svg>
      <div className="absolute inset-0 grid place-items-center text-sm font-black">{children}</div>
    </div>
  );
}

export function Bar({ value, color = '#7C3AED', className = '' }: { value: number; color?: string; className?: string }) {
  return (
    <div className={`h-3 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700 ${className}`}>
      <motion.div className="h-full rounded-full" style={{ background: color }} initial={{ width: 0 }} animate={{ width: `${Math.max(0, Math.min(100, value))}%` }} transition={{ duration: 0.7 }} />
    </div>
  );
}

export function Spinner({ label }: { label?: string }) {
  return (
    <div className="grid place-items-center gap-3 py-16 text-slate-500">
      <motion.div className="h-10 w-10 rounded-full border-4 border-brand-200 border-t-brand" animate={{ rotate: 360 }} transition={{ repeat: Infinity, duration: 0.8, ease: 'linear' }} />
      {label && <p className="text-sm font-bold">{label}</p>}
    </div>
  );
}

export function ErrorBox({ error, onRetry }: { error: string; onRetry?: () => void }) {
  return (
    <div className="card m-4 p-5 text-center">
      <p className="font-bold text-rose-600">{error}</p>
      {onRetry && <button className="btn-secondary mt-3" onClick={onRetry}>Try again</button>}
    </div>
  );
}

export function PageHeader({ title, subtitle, back = true, right }: { title: string; subtitle?: string; back?: boolean | string; right?: ReactNode }) {
  const nav = useNavigate();
  return (
    <header className="sticky top-0 z-20 flex items-center gap-2 bg-paper/85 px-4 pb-3 pt-[max(env(safe-area-inset-top),0.75rem)] backdrop-blur dark:bg-ink/85">
      {back && <button aria-label="Back" className="grid h-10 w-10 place-items-center rounded-full bg-white text-xl shadow ring-1 ring-slate-900/5 dark:bg-slate-800" onClick={() => (typeof back === 'string' ? nav(back) : nav(-1))}>‹</button>}
      <div className="min-w-0 flex-1">
        <h1 className="truncate text-lg font-black">{title}</h1>
        {subtitle && <p className="truncate text-xs font-bold text-slate-500 dark:text-slate-400">{subtitle}</p>}
      </div>
      {right}
    </header>
  );
}

export function Modal({ open, onClose, children, title }: { open: boolean; onClose: () => void; children: ReactNode; title?: string }) {
  return (
    <AnimatePresence>
      {open && (
        <motion.div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/50 sm:items-center" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose}>
          <motion.div role="dialog" aria-modal className="max-h-[88vh] w-full max-w-lg overflow-y-auto rounded-t-3xl bg-white p-5 dark:bg-slate-800 sm:rounded-3xl"
            initial={{ y: 80 }} animate={{ y: 0 }} exit={{ y: 80 }} onClick={(e) => e.stopPropagation()}>
            {title && <div className="mb-3 flex items-center justify-between"><h2 className="h2">{title}</h2><button className="btn-ghost px-3 py-1" onClick={onClose} aria-label="Close">✕</button></div>}
            {children}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

const COLORS = ['#7C3AED', '#38BDF8', '#34D399', '#FBBF24', '#F472B6'];
export function Confetti({ fire }: { fire: number }) {
  const [pieces, setPieces] = useState<{ id: number; x: number; c: string; r: number; d: number }[]>([]);
  useEffect(() => {
    if (!fire || document.documentElement.classList.contains('reduce-motion')) return;
    setPieces(Array.from({ length: 60 }, (_, i) => ({ id: fire * 100 + i, x: Math.random() * 100, c: COLORS[i % 5], r: Math.random() * 360, d: 0.8 + Math.random() * 1.2 })));
    const t = setTimeout(() => setPieces([]), 2600); return () => clearTimeout(t);
  }, [fire]);
  return (
    <div className="pointer-events-none fixed inset-0 z-[60] overflow-hidden">
      {pieces.map((p) => (
        <motion.div key={p.id} className="absolute top-0 h-3 w-2 rounded-sm" style={{ left: `${p.x}%`, background: p.c }}
          initial={{ y: -20, rotate: 0 }} animate={{ y: '105vh', rotate: p.r * 4, x: (Math.random() - 0.5) * 200 }} transition={{ duration: p.d + 1, ease: 'easeIn' }} />
      ))}
    </div>
  );
}

export function XpPop({ amount }: { amount: number }) {
  if (!amount) return null;
  return <motion.span className="chip bg-sun text-ink" initial={{ scale: 0.4, y: 8 }} animate={{ scale: 1, y: 0 }}>+{amount} XP</motion.span>;
}

export function Empty({ icon, title, text, action }: { icon: string; title: string; text?: string; action?: ReactNode }) {
  return (
    <div className="card mx-4 grid place-items-center gap-2 p-8 text-center">
      <div className="text-5xl">{icon}</div><h3 className="h2">{title}</h3>{text && <p className="muted text-sm">{text}</p>}{action}
    </div>
  );
}

export function Badge({ status }: { status: string }) {
  const map: Record<string, [string, string]> = {
    full: ['Ready', 'bg-mint/20 text-emerald-700 dark:text-emerald-300'], partial: ['Partial', 'bg-sun/25 text-amber-700 dark:text-amber-300'],
    structure_only: ['Coming soon', 'bg-slate-200 text-slate-600 dark:bg-slate-700 dark:text-slate-300'], coming_soon: ['Coming soon', 'bg-slate-200 text-slate-600 dark:bg-slate-700 dark:text-slate-300'],
    source_corroborated: ['Syllabus-checked', 'bg-sky/20 text-sky-700 dark:text-sky-300'], needs_review: ['Needs review', 'bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300'],
    verified: ['Verified', 'bg-mint/20 text-emerald-700'],
  };
  const [t, c] = map[status] ?? [status, 'bg-slate-100'];
  return <span className={`chip ${c}`}>{t}</span>;
}

export function useOnline() {
  const [online, setOnline] = useState(navigator.onLine);
  useEffect(() => {
    const on = () => setOnline(true); const off = () => setOnline(false);
    window.addEventListener('online', on); window.addEventListener('offline', off);
    return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off); };
  }, []);
  return online;
}

export function OnlineOnly({ children, what }: { children: ReactNode; what: string }) {
  const online = useOnline();
  if (online) return <>{children}</>;
  return <Empty icon="📡" title="You're offline" text={`${what} needs an internet connection. Downloaded lessons and practice still work offline.`} />;
}
