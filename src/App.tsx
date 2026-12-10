import { lazy, Suspense, type ReactNode } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { useAuth } from './lib/auth';
import { isConfigured } from './lib/supabase';
import { AppShell } from './components/AppShell';
import { Spinner } from './components/ui';
import { Welcome } from './pages/Welcome';
import { Login, Register, Forgot } from './pages/Auth';
import { Home } from './pages/Home';
import { Learn, SubjectPage } from './pages/Learn';
import { ChapterPage } from './pages/Chapter';
import { LessonPage } from './pages/Lesson';
import { PracticePage } from './pages/Practice';

const Onboarding = lazy(() => import('./pages/Onboarding'));
const AssessmentPage = lazy(() => import('./pages/Assessment'));
const Revision = lazy(() => import('./pages/Revision'));
const Play = lazy(() => import('./pages/Play'));
const GamePage = lazy(() => import('./games/GamePage'));
const Challenge = lazy(() => import('./pages/Challenge'));
const RoomPage = lazy(() => import('./pages/Room'));
const BotMatch = lazy(() => import('./pages/BotMatch'));
const Leaderboard = lazy(() => import('./pages/Leaderboard'));
const Friends = lazy(() => import('./pages/Friends'));
const Profile = lazy(() => import('./pages/Profile'));
const Settings = lazy(() => import('./pages/Settings'));
const Analytics = lazy(() => import('./pages/Analytics'));
const Plan = lazy(() => import('./pages/Plan'));
const Notebook = lazy(() => import('./pages/Notebook'));
const Search = lazy(() => import('./pages/Search'));
const Browse = lazy(() => import('./pages/Browse'));
const Guardian = lazy(() => import('./pages/Guardian'));
const Admin = lazy(() => import('./pages/Admin'));

function NotConfigured() {
  return (
    <div className="grid min-h-dvh place-items-center p-6 text-center">
      <div className="card max-w-md p-6">
        <h1 className="h1">StudyQuest AI needs a backend</h1>
        <p className="muted mt-2">Set <code>VITE_SUPABASE_URL</code> and <code>VITE_SUPABASE_ANON_KEY</code> (see README → Deployment). Accounts and progress are stored in Supabase — there is no fake local login.</p>
      </div>
    </div>
  );
}

function ProfileProblem({ message }: { message: string }) {
  const { refresh, signOut } = useAuth();
  return (
    <div className="grid min-h-dvh place-items-center p-6 text-center">
      <div className="card max-w-md p-6">
        <h1 className="h1">We couldn't load your account</h1>
        <p className="muted mt-2">You are signed in, but the server did not return your profile. If you run this site, check that the database setup (including the API grants step in EASY-SETUP.md) was completed.</p>
        <p className="mt-3 break-words rounded-lg bg-slate-100 p-2 text-left font-mono text-xs text-slate-600 dark:bg-slate-800 dark:text-slate-300">{message}</p>
        <div className="mt-4 flex justify-center gap-2">
          <button className="btn btn-primary" onClick={() => void refresh()}>Try again</button>
          <button className="btn btn-ghost" onClick={() => void signOut()}>Log out</button>
        </div>
      </div>
    </div>
  );
}

function Guard({ children, role }: { children: ReactNode; role?: 'student' | 'guardian' | 'admin' }) {
  const { loading, session, profile, student, profileError } = useAuth();
  const loc = useLocation();
  if (!loading && session && !profile && profileError) return <ProfileProblem message={profileError} />;
  if (loading || (session && !profile)) return <Spinner label="Loading your adventure…" />;
  if (!session) return <Navigate to="/login" replace state={{ from: loc.pathname }} />;
  if (role === 'admin' && profile?.role !== 'admin') return <Navigate to="/" replace />;
  if (role === 'guardian' && profile?.role === 'student') return <Navigate to="/home" replace />;
  if (role === 'student') {
    if (profile?.role === 'guardian') return <Navigate to="/guardian" replace />;
    if (student && !student.onboarded && loc.pathname !== '/onboarding') return <Navigate to="/onboarding" replace />;
  }
  return <>{children}</>;
}

function Root() {
  const { loading, session, profile, profileError } = useAuth();
  if (loading) return <Spinner />;
  if (!session) return <Welcome />;
  if (!profile) return profileError ? <ProfileProblem message={profileError} /> : <Spinner />;
  return <Navigate to={profile.role === 'guardian' ? '/guardian' : profile.role === 'admin' ? '/admin' : '/home'} replace />;
}

export function App() {
  if (!isConfigured) return <NotConfigured />;
  const S = (el: ReactNode) => <Guard role="student">{el}</Guard>;
  return (
    <AppShell>
      <Suspense fallback={<Spinner />}>
        <Routes>
          <Route path="/" element={<Root />} />
          <Route path="/login" element={<Login />} />
          <Route path="/register" element={<Register />} />
          <Route path="/forgot" element={<Forgot />} />
          <Route path="/onboarding" element={S(<Onboarding />)} />
          <Route path="/home" element={S(<Home />)} />
          <Route path="/learn" element={S(<Learn />)} />
          <Route path="/learn/:subjectId" element={S(<SubjectPage />)} />
          <Route path="/chapter/:chapterId" element={S(<ChapterPage />)} />
          <Route path="/lesson/:subId" element={S(<LessonPage />)} />
          <Route path="/practice/:chapterId" element={S(<PracticePage />)} />
          <Route path="/assess/:kind/:subjectId/:chapterId?" element={S(<AssessmentPage />)} />
          <Route path="/revision" element={S(<Revision />)} />
          <Route path="/browse" element={S(<Browse />)} />
          <Route path="/play" element={S(<Play />)} />
          <Route path="/play/:gameId" element={S(<GamePage />)} />
          <Route path="/challenge" element={S(<Challenge />)} />
          <Route path="/room/:roomId" element={S(<RoomPage />)} />
          <Route path="/bot-match" element={S(<BotMatch />)} />
          <Route path="/leaderboard" element={S(<Leaderboard />)} />
          <Route path="/friends" element={S(<Friends />)} />
          <Route path="/profile" element={S(<Profile />)} />
          <Route path="/settings" element={S(<Settings />)} />
          <Route path="/analytics" element={S(<Analytics />)} />
          <Route path="/plan" element={S(<Plan />)} />
          <Route path="/notebook" element={S(<Notebook />)} />
          <Route path="/search" element={S(<Search />)} />
          <Route path="/guardian" element={<Guard role="guardian"><Guardian /></Guard>} />
          <Route path="/admin" element={<Guard role="admin"><Admin /></Guard>} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Suspense>
    </AppShell>
  );
}
