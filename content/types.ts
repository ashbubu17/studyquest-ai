// Shared curriculum content types. Used by the seed builder and by the app renderer.

export type Verification = 'verified' | 'source_corroborated' | 'needs_review';
export type QType = 'mcq' | 'tf' | 'fill' | 'numeric' | 'order' | 'match' | 'short';

/** Visual blocks rendered by src/components/learn/Visual.tsx — no external image assets needed. */
export type Visual =
  | { kind: 'pattern'; items: string[]; next?: string; caption?: string }
  | { kind: 'flow'; steps: string[]; caption?: string }
  | { kind: 'timeline'; events: { when: string; label: string }[]; caption?: string }
  | { kind: 'tree'; root: string; children: { label: string; children?: string[] }[]; caption?: string }
  | { kind: 'table'; head: string[]; rows: string[][]; caption?: string }
  | { kind: 'scale'; ratio: number; mapCm: number; caption?: string }
  | { kind: 'dots'; rows: number[]; caption?: string }
  | { kind: 'boxes'; terms: string[]; caption?: string }
  | { kind: 'emoji'; text: string; caption?: string };

export type LessonCard =
  | { type: 'concept'; title: string; body: string; alt?: string; visual?: Visual }
  | { type: 'term'; term: string; meaning: string; alt?: string }
  | { type: 'example'; title: string; problem: string; steps: string[]; answer: string; alt?: string }
  | { type: 'realworld'; title: string; body: string; alt?: string; visual?: Visual }
  | { type: 'memory'; title: string; body: string; alt?: string }
  | { type: 'check'; qid: string }; // a practice-pool question id (graded by the server)

export interface Prompt {
  text: string;
  options?: string[];            // mcq
  items?: string[];              // order: items shown shuffled; answer is the correct order (strings)
  left?: string[]; right?: string[]; // match: answer pairs left index -> right index (as strings)
  unit?: string;                 // numeric unit label
  passage?: string;              // reading comprehension text
}

export type AnswerKey =
  | { correct: number }                       // mcq (option index)
  | { correct: boolean }                      // tf
  | { accept: string[] }                      // fill / short
  | { value: number; tolerance?: number }     // numeric
  | { order: string[] }                       // order
  | { pairs: Record<string, string> };        // match

export interface QuestionDef {
  id: string;            // unique within chapter, e.g. 'p1'
  sub?: string;          // subchapter number, e.g. '1.1'
  concept: string;       // equivalent questions share a concept key
  type: QType;
  difficulty: 1 | 2 | 3 | 4 | 5;
  pool: 'practice' | 'assessment';
  prompt: Prompt;
  answer: AnswerKey;
  hint?: string;
  explanation: string;
  marks?: number;
}

export interface SubchapterDef {
  number: string;
  title_ms: string;
  title_en: string;
  verification?: Verification;
  lang?: 'ms' | 'en';
  lesson?: LessonCard[];
}

export interface ChapterDef {
  number: number;
  title_ms: string;
  title_en: string;
  theme?: string;
  verification: Verification;
  source_note?: string;
  intro?: { why: string; overview: string; objectives: string[]; keyConcepts: string[]; alt?: string };
  recap?: { summary: string[]; facts: string[]; formulas?: string[]; memory: string[]; mindmap: Visual };
  glossary?: { term: string; meaning: string; meaning_alt?: string }[];
  subchapters: SubchapterDef[];
  questions?: QuestionDef[];
}

export interface SubjectDef {
  code: string;
  name_en: string;
  name_ms: string;
  color: string;
  icon: string;
  instruction_langs: ('ms' | 'en')[];
  structure_basis: string;
  refs: { kind: 'dskp' | 'textbook' | 'scheme' | 'other'; title: string; url?: string; note?: string }[];
  chapters: ChapterDef[];
}
