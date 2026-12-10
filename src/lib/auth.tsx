import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { Session } from '@supabase/supabase-js';
import { supabase, usernameToEmail, setRemember, isConfigured } from './supabase';
import type { Profile, StudentProfile, StudentSettings, Avatar } from './types';
import { clearOfflineData } from './offline';

interface AuthState {
  loading: boolean;
  session: Session | null;
  profile: Profile | null;
  student: StudentProfile | null;
  /** Set when signed in but the profile could not be loaded (e.g. server misconfigured). */
  profileError: string | null;
  refresh: () => Promise<void>;
  signIn: (username: string, password: string, remember: boolean) => Promise<void>;
  signUp: (p: { username: string; password: string; displayName: string; role: 'student' | 'guardian'; levelId?: string; language?: 'ms' | 'en'; avatar: Avatar; ageBand?: string }) => Promise<void>;
  signOut: () => Promise<void>;
  updateStudent: (patch: Partial<StudentProfile>) => Promise<void>;
  updateSettings: (patch: Partial<StudentSettings>) => Promise<void>;
}

const Ctx = createContext<AuthState | null>(null);
export const useAuth = () => { const c = useContext(Ctx); if (!c) throw new Error('AuthProvider missing'); return c; };

const DEFAULT_SETTINGS: StudentSettings = { theme: 'system', reducedMotion: false, sound: true, characters: 'on', textScale: 1, tts: false, showAlt: false };

export function AuthProvider({ children }: { children: ReactNode }) {
  const [loading, setLoading] = useState(true);
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [student, setStudent] = useState<StudentProfile | null>(null);
  const [profileError, setProfileError] = useState<string | null>(null);

  const load = useCallback(async (s: Session | null) => {
    setProfileError(null);
    if (!s) { setProfile(null); setStudent(null); return; }
    const uid = s.user.id;
    let p: unknown = null, sp: unknown = null, err: string | null = null;
    try {
      const [rp, rsp] = await Promise.all([
        supabase.from('profiles').select('*').eq('id', uid).maybeSingle(),
        supabase.from('student_profiles').select('*').eq('id', uid).maybeSingle(),
      ]);
      p = rp.data; sp = rsp.data; err = rp.error?.message ?? null;
      if (!p && !err) err = 'Your account profile was not found on the server.';
    } catch (e) { err = (e as Error).message; }
    if (p) { setProfile(p as Profile); localStorage.setItem('sq-profile-cache', JSON.stringify({ p, sp })); }
    else {
      // Offline start: fall back to the last profile this device saw for this user.
      const cached = JSON.parse(localStorage.getItem('sq-profile-cache') ?? 'null');
      if (cached?.p?.id === uid) { setProfile(cached.p); setStudent(cached.sp ? { ...cached.sp, settings: { ...DEFAULT_SETTINGS, ...cached.sp.settings } } : null); return; }
      setProfileError(err ?? 'Could not load your profile.');
      return;
    }
    setStudent(sp ? { ...(sp as StudentProfile), settings: { ...DEFAULT_SETTINGS, ...(sp as StudentProfile).settings } } : null);
  }, []);

  useEffect(() => {
    if (!isConfigured) { setLoading(false); return; }
    supabase.auth.getSession()
      .then(async ({ data }) => { setSession(data.session); await load(data.session); })
      .catch((e) => setProfileError((e as Error).message))
      .finally(() => setLoading(false));
    const { data: sub } = supabase.auth.onAuthStateChange((event, s) => {
      setSession(s);
      if (event === 'SIGNED_IN' || event === 'SIGNED_OUT' || event === 'USER_UPDATED') void load(s);
    });
    return () => sub.subscription.unsubscribe();
  }, [load]);

  const value = useMemo<AuthState>(() => ({
    loading, session, profile, student, profileError,
    refresh: () => load(session),
    async signIn(username, password, remember) {
      setRemember(remember);
      const { error } = await supabase.auth.signInWithPassword({ email: usernameToEmail(username), password });
      if (error) throw error;
    },
    async signUp({ username, password, displayName, role, levelId, language, avatar, ageBand }) {
      setRemember(true);
      const { data: ok } = await supabase.rpc('username_available', { p_username: username });
      if (ok === false) throw new Error('That username is already taken.');
      const { error } = await supabase.auth.signUp({
        email: usernameToEmail(username), password,
        options: { data: { username: username.toLowerCase(), display_name: displayName, role, level_id: levelId, language, avatar, age_band: ageBand } },
      });
      if (error) throw error;
    },
    async signOut() {
      await supabase.auth.signOut();
      await clearOfflineData();           // private cached progress must not survive logout
      localStorage.removeItem('sq-profile-cache');
    },
    async updateStudent(patch) {
      if (!student) return;
      const { data, error } = await supabase.from('student_profiles').update(patch).eq('id', student.id).select().single();
      if (error) throw error;
      setStudent({ ...(data as StudentProfile), settings: { ...DEFAULT_SETTINGS, ...(data as StudentProfile).settings } });
    },
    async updateSettings(patch) {
      if (!student) return;
      const settings = { ...student.settings, ...patch };
      setStudent({ ...student, settings });   // optimistic: settings apply instantly
      await supabase.from('student_profiles').update({ settings }).eq('id', student.id);
    },
  }), [loading, session, profile, student, profileError, load]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
