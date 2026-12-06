// Tutor layer. Live generative AI runs only server-side (Edge Function `tutor`); when no provider
// is configured, the built-in curriculum helper answers from the lesson database instead and is
// clearly labelled as such.
import { supabase } from './supabase';
import { getChapter, getLesson, getPracticeQuestions } from './curriculum';
import { describeKey } from './grade';
import type { TutorContextData } from '@/characters/Stage';
import type { LessonCard, Question } from './types';

export interface TutorMsg { role: 'user' | 'assistant'; text: string; source?: 'builtin' | 'ai'; question?: Question; cards?: LessonCard[] }

let status: Promise<{ available: boolean; provider?: string }> | null = null;
export function aiStatus() {
  status ??= supabase.functions.invoke('tutor', { body: { action: 'status' } })
    .then(({ data, error }) => (error || !data ? { available: false } : data))
    .catch(() => ({ available: false }));
  return status;
}

export async function askAI(history: TutorMsg[], ctx: TutorContextData, lang: 'ms' | 'en') {
  const { data, error } = await supabase.functions.invoke('tutor', {
    body: { action: 'chat', lang, context: { subjectId: ctx.subjectId, chapterId: ctx.chapterId, subchapterId: ctx.subchapterId, questionId: ctx.question?.id ?? ctx.lastWrong?.id },
            messages: history.slice(-8).map((m) => ({ role: m.role, text: m.text.slice(0, 1200) })) },
  });
  if (error) throw new Error(error.message);
  if (data?.error) throw new Error(data.error);
  return data.text as string;
}

export const QUICK = ['Explain this chapter', 'Make it simpler', 'Give me an example', 'Explain my mistake', 'Give me a hint', 'Test my understanding', 'Create flashcards', 'Help me revise'] as const;

async function lessonCards(ctx: TutorContextData): Promise<LessonCard[]> {
  if (ctx.subchapterId) return (await getLesson(ctx.subchapterId))?.cards ?? [];
  if (ctx.chapterId) {
    const { subchapters } = await getChapter(ctx.chapterId);
    const ls = await Promise.all(subchapters.map((s) => getLesson(s.id)));
    return ls.flatMap((l) => l?.cards ?? []);
  }
  return [];
}

/** Built-in helper: deterministic, grounded in stored lessons. Never pretends to be live AI. */
export async function builtinReply(input: string, ctx: TutorContextData): Promise<TutorMsg> {
  const say = (text: string, extra: Partial<TutorMsg> = {}): TutorMsg => ({ role: 'assistant', source: 'builtin', text, ...extra });
  const q = input.toLowerCase();
  const cards = await lessonCards(ctx).catch(() => [] as LessonCard[]);
  const chapter = ctx.chapterId ? (await getChapter(ctx.chapterId).catch(() => null))?.chapter : null;
  const focusQ = ctx.question ?? ctx.lastWrong ?? null;

  if (q.includes('mistake') || q.includes('salah')) {
    const w = ctx.lastWrong;
    if (!w) return say('I don\'t see a recent mistake on this screen. Answer a question first, then ask me again!');
    return say(`Let's look at it together.\n\nQuestion: ${w.prompt.text}\n\nThe correct answer is **${describeKey(w.type, w.key, w.prompt)}**.\n\nWhy: ${w.explanation}\n\nTip: try a similar question to check you've got it.`);
  }
  if (q.includes('hint') || q.includes('petunjuk')) {
    if (focusQ?.hint) return say(`Here's a hint: **${focusQ.hint}**`);
    const concept = cards.find((c) => c.type === 'concept');
    return say(concept && concept.type === 'concept' ? `Think about this idea: **${concept.title}** — ${concept.body}` : 'Open a question first and I can give a hint for it.');
  }
  if (q.includes('example') || q.includes('contoh')) {
    const ex = cards.filter((c) => c.type === 'example' || c.type === 'realworld');
    if (!ex.length) return say('There is no worked example stored for this topic yet.');
    return say('Here is an example from the lesson:', { cards: [ex[Math.floor(Math.random() * ex.length)]] });
  }
  if (q.includes('simpl') || q.includes('mudah')) {
    const alt = cards.filter((c) => c.type === 'concept').slice(0, 3);
    if (!alt.length) return say('Open a lesson and I\'ll make it simpler.');
    return say('Let\'s break it into small steps:\n\n' + alt.map((c, i) => c.type === 'concept' ? `${i + 1}. **${c.title}** — ${c.body.split('\n')[0]}` : '').join('\n'));
  }
  if (q.includes('test') || q.includes('uji')) {
    const pool = ctx.chapterId ? await getPracticeQuestions({ chapterId: ctx.chapterId }).catch(() => []) : [];
    if (!pool.length) return say('Pick a chapter in Learn first, then I can test you.');
    const pickQ = pool[Math.floor(Math.random() * pool.length)];
    return say('Try this one:', { question: pickQ });
  }
  if (q.includes('revis') || q.includes('ulang')) return say('Your Smart Revision list has the concepts you found tricky, scheduled 1, 3, 7, 14 and 30 days apart. Open **Learn → Smart Revision** to start.');
  if (q.includes('flashcard') || q.includes('kad')) {
    if (!chapter?.glossary?.length) return say('Open a chapter first and I\'ll make flashcards from its key words.');
    return say(`I can save ${chapter.glossary.length} flashcards from "${chapter.title_en}" to your Notebook. Tap **Save flashcards** below.`, { cards: chapter.glossary.map((g) => ({ type: 'term', term: g.term, meaning: g.meaning, alt: g.meaning_alt })) });
  }
  if (q.includes('chapter') || q.includes('bab') || q.includes('explain') || q.includes('terang')) {
    if (!chapter) return say('Open a chapter in Learn and I\'ll explain it.');
    const i = chapter.intro;
    return say(`**${chapter.title_en} (${chapter.title_ms})**\n\n${i.why ?? ''}\n\n${i.overview ?? ''}\n\nKey ideas: ${(i.keyConcepts ?? []).join(', ')}`);
  }
  // Free text: search stored lesson cards and glossary for the best match.
  const words = q.split(/\W+/).filter((w) => w.length > 2);
  const scored = cards.map((c) => { const s = JSON.stringify(c).toLowerCase(); return { c, n: words.filter((w) => s.includes(w)).length }; }).sort((a, b) => b.n - a.n);
  if (scored[0]?.n) return say('Here\'s what the lesson says about that:', { cards: [scored[0].c] });
  return say('I\'m the built-in helper, so I can only answer from the lessons stored in StudyQuest. Try one of the buttons below, or open a lesson so I know what you\'re studying.');
}
