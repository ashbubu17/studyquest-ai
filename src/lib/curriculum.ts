// Curriculum access with offline cache. Network first; falls back to the IndexedDB bundle.
import { supabase } from './supabase';
import { cacheGet, cacheSet } from './offline';
import type { Level, Subject, Chapter, Subchapter, Lesson, Question } from './types';

async function cached<T>(key: string, fetcher: () => Promise<T>): Promise<T> {
  if (navigator.onLine) {
    try { const v = await fetcher(); await cacheSet(key, v); return v; }
    catch (e) { const c = await cacheGet<T>(key); if (c !== undefined) return c; throw e; }
  }
  const c = await cacheGet<T>(key);
  if (c === undefined) throw new Error('This content has not been downloaded for offline use yet.');
  return c;
}
const must = <T,>(r: { data: T | null; error: { message: string } | null }) => { if (r.error) throw new Error(r.error.message); return r.data as T; };

export const getLevels = () => cached('levels', async () => must(await supabase.from('education_levels').select('*').order('sort')) as Level[]);
const ICONS: Record<string, string> = { pen: '✍️', chat: '💬', globe: '🌏', calculator: '🧮', flask: '🧪', scroll: '📜', book: '📘', star: '⭐' };
/** Subject icons are stored as names in the database; show them as emoji. */
export const withIcon = (s: Subject): Subject => ({ ...s, icon: ICONS[s.icon] ?? (s.icon.length <= 3 ? s.icon : '📘') });
export const getSubjects = (levelId: string) => cached(`subjects:${levelId}`, async () =>
  (must(await supabase.from('subjects').select('*').eq('level_id', levelId).order('sort')) as Subject[]).map(withIcon));
export const getSubject = (id: string) => cached(`subject:${id}`, async () => withIcon(must(await supabase.from('subjects').select('*').eq('id', id).single()) as Subject));
export const getChapters = (subjectId: string) => cached(`chapters:${subjectId}`, async () =>
  must(await supabase.from('chapters').select('*').eq('subject_id', subjectId).order('number')) as Chapter[]);
export const getChapter = (chapterId: string) => cached(`chapter:${chapterId}`, async () => {
  const [c, s] = await Promise.all([
    supabase.from('chapters').select('*').eq('id', chapterId).single(),
    supabase.from('subchapters').select('*').eq('chapter_id', chapterId).order('sort'),
  ]);
  return { chapter: must(c) as Chapter, subchapters: must(s) as Subchapter[] };
});
export const getLesson = (subId: string) => cached(`lesson:${subId}`, async () =>
  must(await supabase.from('lessons').select('*').eq('subchapter_id', subId).maybeSingle()) as Lesson | null);

/** Practice questions come with their keys (RLS only exposes practice-pool keys). */
export const getPracticeQuestions = (filter: { chapterId?: string; subjectId?: string; concept?: string; ids?: string[] }) => {
  const key = `pq:${filter.chapterId ?? ''}:${filter.subjectId ?? ''}:${filter.concept ?? ''}:${(filter.ids ?? []).join(',')}`;
  return cached(key, async () => {
    let q = supabase.from('questions').select('*, question_keys(answer)').eq('pool', 'practice');
    if (filter.chapterId) q = q.eq('chapter_id', filter.chapterId);
    if (filter.subjectId) q = q.eq('subject_id', filter.subjectId);
    if (filter.concept) q = q.eq('concept', filter.concept);
    if (filter.ids) q = q.in('id', filter.ids);
    const rows = must(await q) as (Question & { question_keys: { answer: Question['key'] } | null })[];
    return rows.map(({ question_keys, ...r }) => ({ ...r, key: question_keys?.answer }));
  });
};

/** Download everything a student needs to keep learning offline for their level. */
export async function downloadLevelForOffline(levelId: string, onProgress?: (done: number, total: number) => void) {
  const subjects = await getSubjects(levelId);
  const chapterLists = await Promise.all(subjects.map((s) => getChapters(s.id)));
  const chapters = chapterLists.flat().filter((c) => c.content_status !== 'structure_only');
  let done = 0; const total = chapters.length;
  for (const c of chapters) {
    const { subchapters } = await getChapter(c.id);
    await Promise.all([...subchapters.map((s) => getLesson(s.id)), getPracticeQuestions({ chapterId: c.id })]);
    onProgress?.(++done, total);
  }
  await cacheSet(`offline-ready:${levelId}`, new Date().toISOString());
}
export const offlineReadyAt = (levelId: string) => cacheGet<string>(`offline-ready:${levelId}`);

export const subjectName = (s: { name_ms: string; name_en: string }, lang: 'ms' | 'en') => (lang === 'ms' ? s.name_ms : s.name_en);
export const title = (x: { title_ms: string; title_en: string }, lang: 'ms' | 'en') => (lang === 'ms' ? x.title_ms : x.title_en);
