import { createClient } from '@supabase/supabase-js';

export const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const SUPABASE_ANON_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;
export const isConfigured = Boolean(SUPABASE_URL && SUPABASE_ANON_KEY);

/** Students sign in with a username. Supabase Auth needs an email-shaped identifier, so we map
 *  usernames onto a reserved domain we never send mail to. Recovery is guardian/admin-assisted. */
export const USERNAME_DOMAIN = 'students.studyquest.app';
export const usernameToEmail = (u: string) => `${u.trim().toLowerCase()}@${USERNAME_DOMAIN}`;

// "Remember me": persist the session in localStorage, otherwise only for this browser tab.
const REMEMBER_KEY = 'sq-remember';
export const setRemember = (v: boolean) => localStorage.setItem(REMEMBER_KEY, v ? '1' : '0');
const remember = () => localStorage.getItem(REMEMBER_KEY) !== '0';
const storage = {
  getItem: (k: string) => (remember() ? localStorage : sessionStorage).getItem(k) ?? sessionStorage.getItem(k) ?? localStorage.getItem(k),
  setItem: (k: string, v: string) => { (remember() ? localStorage : sessionStorage).setItem(k, v); (remember() ? sessionStorage : localStorage).removeItem(k); },
  removeItem: (k: string) => { localStorage.removeItem(k); sessionStorage.removeItem(k); },
};

export const supabase = createClient(SUPABASE_URL ?? 'http://localhost', SUPABASE_ANON_KEY ?? 'missing', {
  auth: { persistSession: true, autoRefreshToken: true, storage, storageKey: 'sq-auth' },
  realtime: { params: { eventsPerSecond: 5 } },
});

/** Friendly messages for server error codes raised in SQL functions. */
const MESSAGES: Record<string, string> = {
  not_authenticated: 'Please log in again.',
  friend_code_not_found: 'No student found with that friend code.',
  request_exists: 'You already have a friend request or friendship with this student.',
  friends_disabled_by_guardian: 'Friends are turned off by your guardian.',
  multiplayer_disabled_by_guardian: 'Multiplayer is turned off by your guardian.',
  quick_match_disabled_by_guardian: 'Quick Match is turned off by your guardian.',
  quick_match_disabled_in_privacy: 'Turn on Quick Match in your privacy settings first.',
  room_not_found: 'Room not found. Check the code.',
  room_full: 'This room is full.',
  match_already_started: 'This match has already started.',
  need_two_players: 'You need at least 2 players to start.',
  players_not_ready: 'Wait until everyone is ready.',
  not_enough_questions: 'There are not enough questions for this selection yet. Try another subject or chapter.',
  finish_all_subchapters_first: 'Finish every subchapter lesson first.',
  answer_at_least_5_practice_questions: 'Answer at least 5 practice questions first.',
  invalid_or_expired_code: 'That code is invalid or has expired.',
  guardians_only: 'Only guardian accounts can do this.',
  outside_answer_window: 'Too late — time was up for that question.',
  invalid_username: 'Usernames use 3–20 lowercase letters, numbers or underscores.',
  mission_not_today: 'This mission is scheduled for a later day.',
};
export function friendlyError(e: unknown): string {
  const msg = (e as { message?: string })?.message ?? String(e);
  for (const [k, v] of Object.entries(MESSAGES)) if (msg.includes(k)) return v;
  if (msg.includes('Database error saving new user')) return 'That username is already taken.';
  if (msg.includes('User already registered')) return 'That username is already taken.';
  if (msg.includes('Invalid login credentials')) return 'Wrong username or password.';
  if (msg.includes('Failed to fetch') || msg.includes('NetworkError')) return 'No internet connection. Please try again when you are online.';
  return msg;
}

export async function rpc<T = unknown>(fn: string, args?: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.rpc(fn, args);
  if (error) throw new Error(error.message);
  return data as T;
}
