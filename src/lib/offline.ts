// Offline support: a per-level curriculum bundle in IndexedDB, plus a queue of progress events
// that replay through the same server RPCs (deduplicated server-side by client_event_id).
import { get, set, del, keys } from 'idb-keyval';
import { supabase } from './supabase';

export type QueuedEvent =
  | { kind: 'answer'; id: string; args: { p_question: string; p_answer: unknown; p_context: string; p_used_hint: boolean; p_idk: boolean } }
  | { kind: 'position'; id: string; args: { p_sub: string; p_card: number } };

const QUEUE = 'sq-queue';

export async function enqueue(e: QueuedEvent) {
  const q = ((await get(QUEUE)) as QueuedEvent[] | undefined) ?? [];
  q.push(e); await set(QUEUE, q);
}
export async function pendingCount() { return (((await get(QUEUE)) as QueuedEvent[] | undefined) ?? []).length; }

let syncing = false;
export async function flushQueue(): Promise<number> {
  if (syncing || !navigator.onLine) return 0;
  syncing = true; let sent = 0;
  try {
    const q = ((await get(QUEUE)) as QueuedEvent[] | undefined) ?? [];
    const remaining: QueuedEvent[] = [];
    for (const e of q) {
      const { error } = e.kind === 'answer'
        ? await supabase.rpc('record_answer', { ...e.args, p_client_event: e.id })
        : await supabase.rpc('save_lesson_position', e.args);
      if (error && /fetch|network/i.test(error.message)) remaining.push(e); else sent++;
    }
    await set(QUEUE, remaining);
  } finally { syncing = false; }
  return sent;
}

export const cacheGet = <T,>(k: string) => get(`sq-cache:${k}`) as Promise<T | undefined>;
export const cacheSet = (k: string, v: unknown) => set(`sq-cache:${k}`, v);

export async function clearOfflineData() {
  for (const k of await keys()) if (String(k).startsWith('sq-')) await del(k);
}
