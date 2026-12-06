// 30-day study plan generator. Pure function: deterministic for the same inputs, so it can be unit-checked.
// Only chapters that actually have lessons are scheduled for "learn" missions — never unfinished content.
import type { Chapter, Subject } from './types';

export interface PlanInputs {
  subjects: string[];             // subject ids the student takes
  struggles: string[];            // subject ids the student finds hard (scheduled more often)
  dailyMinutes: number;
  weakChapters: string[];         // from the diagnostic / mastery (scheduled first)
  completedChapters: string[];    // already mastered — revision only
  examDate?: string | null;       // ISO date; adds mock exams near it
  hasDiagnostic: boolean;
}
export interface PlanMission { day: number; kind: 'learn' | 'practice' | 'assess' | 'revise' | 'mock' | 'diagnostic' | 'game' | 'report'; subject_id: string | null; chapter_id: string | null; title: string; minutes: number }

export function generatePlan(inputs: PlanInputs, subjects: Subject[], chapters: Chapter[], days = 30): PlanMission[] {
  const subj = subjects.filter((s) => inputs.subjects.includes(s.id));
  const learnable = chapters.filter((c) => c.content_status !== 'structure_only' && subj.some((s) => s.id === c.subject_id));
  const name = (id: string) => subjects.find((s) => s.id === id)?.name_ms ?? id;

  // Queue of chapters to learn: weak ones first, then struggling subjects, interleaved by subject.
  const notDone = learnable.filter((c) => !inputs.completedChapters.includes(c.id));
  const weight = (c: Chapter) => (inputs.weakChapters.includes(c.id) ? 0 : 10) + (inputs.struggles.includes(c.subject_id) ? 0 : 5) + c.number / 100;
  const bySubject = new Map<string, Chapter[]>();
  for (const c of [...notDone].sort((a, b) => weight(a) - weight(b))) (bySubject.get(c.subject_id) ?? bySubject.set(c.subject_id, []).get(c.subject_id)!).push(c);
  const queue: Chapter[] = [];
  while ([...bySubject.values()].some((l) => l.length)) for (const l of bySubject.values()) { const c = l.shift(); if (c) queue.push(c); }

  const m = Math.max(10, Math.min(180, inputs.dailyMinutes));
  const out: PlanMission[] = [];
  const exam = inputs.examDate ? Math.ceil((new Date(inputs.examDate).getTime() - Date.now()) / 86_400_000) : null;
  let qi = 0; let current: Chapter | undefined; let stage = 0; // 0 learn → 1 practice → 2 assess

  for (let day = 1; day <= days; day++) {
    let budget = m;
    const add = (x: Omit<PlanMission, 'day'>) => { out.push({ ...x, day }); budget -= x.minutes; };
    if (day === 1 && !inputs.hasDiagnostic) add({ kind: 'diagnostic', subject_id: null, chapter_id: null, title: 'Diagnostic check (10 questions)', minutes: 10 });
    if (day > 1) add({ kind: 'revise', subject_id: null, chapter_id: null, title: 'Smart revision: due questions', minutes: Math.min(10, Math.round(m * 0.2)) });

    const isMockDay = (exam !== null && exam > 0 && exam <= days && (day === exam - 7 || day === exam - 2)) || ((exam === null || exam > days) && (day === 14 || day === 28) && m >= 30);
    if (isMockDay && subj.length) {
      const s = subj[(day / 14 | 0) % subj.length];
      add({ kind: 'mock', subject_id: s.id, chapter_id: null, title: `Mock exam: ${name(s.id)}`, minutes: Math.min(45, budget) });
    }

    // Learning chain: learn → practise → quick test, then the next chapter.
    let guard = 0;
    while (budget >= 8 && guard++ < 4) {
      if (!current) { current = queue[qi++]; stage = 0; }
      if (!current) {
        // Everything learnable is done: rotate practice over mastered chapters.
        const c = learnable[(day + guard) % Math.max(1, learnable.length)];
        if (!c) break;
        add({ kind: 'practice', subject_id: c.subject_id, chapter_id: c.id, title: `Practise: ${c.title_ms}`, minutes: Math.min(15, budget) });
        break;
      }
      if (stage === 0) { add({ kind: 'learn', subject_id: current.subject_id, chapter_id: current.id, title: `Learn: ${name(current.subject_id)} — Bab ${current.number} ${current.title_ms}`, minutes: Math.min(20, budget) }); stage = 1; }
      else if (stage === 1) { add({ kind: 'practice', subject_id: current.subject_id, chapter_id: current.id, title: `Practise 5+ questions: ${current.title_ms}`, minutes: Math.min(12, budget) }); stage = 2; }
      else { add({ kind: 'assess', subject_id: current.subject_id, chapter_id: current.id, title: `Quick test: ${current.title_ms}`, minutes: Math.min(10, budget) }); current = undefined; }
    }

    if (day % 7 === 6 && budget >= 5) add({ kind: 'game', subject_id: null, chapter_id: null, title: 'Play a learning mini-game', minutes: 5 });
    if (day % 7 === 0) add({ kind: 'report', subject_id: null, chapter_id: null, title: 'Check your weekly progress report', minutes: 2 });
  }
  return out;
}
