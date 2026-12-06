import { AnimatePresence, motion } from 'framer-motion';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import { useRegisterSW } from 'virtual:pwa-register/react';
import { useAuth } from '@/lib/auth';
import { useT } from '@/lib/i18n';
import { supabase, rpc } from '@/lib/supabase';
import { flushQueue, pendingCount } from '@/lib/offline';
import { setSoundEnabled, sfx } from '@/lib/sound';
import { CompanionButton, useStage } from '@/characters/Stage';
import { TutorChat } from './TutorChat';
import { useOnline, Confetti } from './ui';

const NAV = [
  { to: '/home', key: 'home', icon: '🏠' }, { to: '/learn', key: 'learn', icon: '📚' }, { to: '/play', key: 'play', icon: '🎮' },
  { to: '/challenge', key: 'challenge', icon: '⚔️' }, { to: '/profile', key: 'profile', icon: '🧑‍🚀' },
] as const;

function BottomNav() {
  const { t } = useT();
  return (
    <nav className="fixed inset-x-0 bottom-0 z-30 mx-auto max-w-lg px-3 pb-[max(env(safe-area-inset-bottom),0.5rem)]" aria-label="Main">
      <div className="flex rounded-3xl bg-white/95 p-1.5 shadow-[0_-4px_30px_-10px_rgba(76,29,149,0.35)] ring-1 ring-slate-900/5 backdrop-blur dark:bg-slate-800/95 dark:ring-white/10">
        {NAV.map((n) => (
          <NavLink key={n.to} to={n.to} className="relative flex-1">
            {({ isActive }) => (
              <div className="relative grid place-items-center py-1.5">
                {isActive && <motion.div layoutId="nav-pill" className="absolute inset-0 rounded-2xl bg-brand-100 dark:bg-brand-700/40" transition={{ type: 'spring', stiffness: 400, damping: 32 }} />}
                <motion.span className="relative text-xl" animate={{ scale: isActive ? 1.15 : 1, y: isActive ? -1 : 0 }}>{n.icon}</motion.span>
                <span className={`relative text-[11px] font-extrabold ${isActive ? 'text-brand-700 dark:text-brand-200' : 'text-slate-500'}`}>{t(n.key)}</span>
              </div>
            )}
          </NavLink>
        ))}
      </div>
    </nav>
  );
}

interface Toast { id: number; icon: string; text: string; action?: { label: string; to: string } }

/** Realtime notifications (achievements, challenges, matches) + offline sync + study-time tracking. */
function useBackgroundServices(push: (t: Omit<Toast, 'id'>) => void, celebrate: () => void) {
  const { session, student } = useAuth();
  const online = useOnline();
  const nav = useNavigate();
  const loc = useLocation();
  const { react } = useStage();

  useEffect(() => { if (online) void flushQueue().then((n) => n && push({ icon: '☁️', text: `Synced ${n} offline answer${n > 1 ? 's' : ''}.` })); }, [online, push]);

  useEffect(() => {
    if (!session) return;
    const ch = supabase.channel(`notif-${session.user.id}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'notifications', filter: `user_id=eq.${session.user.id}` }, (p) => {
        const n = p.new as { kind: string; payload: Record<string, string> };
        if (n.kind === 'achievement') { push({ icon: n.payload.icon, text: `Achievement unlocked: ${n.payload.title}` }); celebrate(); react('achievement'); sfx.levelUp(); }
        if (n.kind === 'challenge') push({ icon: '⚔️', text: `${n.payload.display_name} challenged you!`, action: { label: 'Join', to: `/challenge?join=${n.payload.code}` } });
        if (n.kind === 'match_found') nav(`/room/${n.payload.room_id}`);
        if (n.kind === 'friend_request') push({ icon: '🤝', text: `${n.payload.display_name} sent a friend request.`, action: { label: 'View', to: '/friends' } });
        if (n.kind === 'friend_accepted') push({ icon: '🎉', text: `${n.payload.display_name} accepted your friend request.` });
        if (n.kind === 'guardian_linked') push({ icon: '👪', text: `${n.payload.guardian} is now your guardian.` });
      }).subscribe();
    return () => { void supabase.removeChannel(ch); };
  }, [session, push, celebrate, nav, react]);

  // Study time: count minutes only while the tab is visible on a learning screen and the user interacted recently.
  const active = useRef(Date.now());
  useEffect(() => {
    const bump = () => { active.current = Date.now(); };
    window.addEventListener('pointerdown', bump); window.addEventListener('keydown', bump);
    return () => { window.removeEventListener('pointerdown', bump); window.removeEventListener('keydown', bump); };
  }, []);
  useEffect(() => {
    if (!student) return;
    let minutes = 0;
    const learning = /^\/(lesson|practice|assess|revision|chapter|play|room)/;
    const iv = window.setInterval(() => {
      if (document.visibilityState === 'visible' && learning.test(window.location.pathname) && Date.now() - active.current < 90_000) minutes++;
      if (minutes >= 5 && navigator.onLine) { void rpc('log_study_time', { p_minutes: minutes }).catch(() => {}); minutes = 0; }
    }, 60_000);
    const hb = window.setInterval(() => { if (navigator.onLine) void rpc('heartbeat').catch(() => {}); }, 120_000);
    void rpc('heartbeat').catch(() => {});
    return () => { clearInterval(iv); clearInterval(hb); if (minutes > 0) void rpc('log_study_time', { p_minutes: minutes }).catch(() => {}); };
  }, [student]);

  useEffect(() => { window.scrollTo(0, 0); }, [loc.pathname]);
}

export function AppShell({ children }: { children: ReactNode }) {
  const { student, profile, session } = useAuth();
  const online = useOnline();
  const loc = useLocation();
  const nav = useNavigate();
  const { focus } = useStage();
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [confetti, setConfetti] = useState(0);
  const [pending, setPending] = useState(0);
  const push = useRef((t: Omit<Toast, 'id'>) => {
    const id = Date.now() + Math.random();
    setToasts((x) => [...x.slice(-2), { ...t, id }]);
    setTimeout(() => setToasts((x) => x.filter((y) => y.id !== id)), 5000);
  }).current;
  const celebrate = useRef(() => setConfetti((c) => c + 1)).current;
  useBackgroundServices(push, celebrate);

  const { needRefresh: [needRefresh], updateServiceWorker } = useRegisterSW();
  useEffect(() => { const iv = setInterval(() => void pendingCount().then(setPending), 4000); return () => clearInterval(iv); }, []);

  // Theme, motion, text size and sound follow the student's settings.
  useEffect(() => {
    const s = student?.settings; const root = document.documentElement;
    const dark = s?.theme === 'dark' || ((s?.theme ?? 'system') === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
    root.classList.toggle('dark', dark);
    root.classList.toggle('reduce-motion', !!s?.reducedMotion);
    root.style.setProperty('--text-scale', String(s?.textScale ?? 1));
    setSoundEnabled(s?.sound ?? true);
  }, [student?.settings]);

  const focusRoute = /^\/(lesson|practice|assess|room|onboarding|play\/|bot-match)/.test(loc.pathname);
  const hideNav = focusRoute || !session || /^\/(login|register|forgot)?$/.test(loc.pathname) || profile?.role !== 'student';
  return (
    <div className="bg-quest min-h-dvh">
      <div className={`mx-auto max-w-lg ${hideNav ? 'pb-8' : 'pb-safe'}`}>{children}</div>
      {!online && <div className="fixed left-1/2 top-2 z-[55] -translate-x-1/2 rounded-full bg-slate-800 px-3 py-1 text-xs font-bold text-white shadow">📡 Offline{pending ? ` · ${pending} answers waiting to sync` : ''} · lessons & practice still work</div>}
      {needRefresh && <div className="fixed inset-x-3 top-3 z-[56] mx-auto flex max-w-md items-center gap-3 rounded-2xl bg-brand p-3 text-sm font-bold text-white shadow-xl">
        <span className="flex-1">A new version of StudyQuest is ready.</span><button className="rounded-xl bg-white px-3 py-1 text-brand" onClick={() => updateServiceWorker(true)}>Update</button></div>}
      {!hideNav && <BottomNav />}
      {profile?.role === 'student' && !focus && !/^\/(onboarding|assess)/.test(loc.pathname) && <CompanionButton compact={focusRoute} />}
      <TutorChat />
      <Confetti fire={confetti} />
      <div className="fixed inset-x-3 top-12 z-[57] mx-auto grid max-w-md gap-2">
        <AnimatePresence>{toasts.map((t) => (
          <motion.div key={t.id} initial={{ y: -20, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ opacity: 0 }} className="flex items-center gap-3 rounded-2xl bg-white p-3 text-sm font-bold shadow-xl ring-1 ring-slate-900/10 dark:bg-slate-800">
            <span className="text-2xl">{t.icon}</span><span className="flex-1">{t.text}</span>
            {t.action && <button className="btn-primary px-3 py-1 text-xs" onClick={() => nav(t.action!.to)}>{t.action.label}</button>}
          </motion.div>))}</AnimatePresence>
      </div>
    </div>
  );
}
