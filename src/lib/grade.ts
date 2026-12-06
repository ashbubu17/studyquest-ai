// Client-side mirror of public.grade_answer() — used ONLY for instant practice feedback
// (practice keys are public by design). The server re-grades every answer authoritatively.
import type { AnswerKey, Answer, QType } from './types';

const norm = (t: string) => t.trim().toLowerCase().replace(/\s+/g, ' ').replace(/[.!]+$/, '');

export function grade(type: QType, key: AnswerKey | undefined, a: Answer | null): boolean {
  if (!key || !a) return false;
  try {
    switch (type) {
      case 'mcq': return a.choice === (key as { correct: number }).correct;
      case 'tf': return a.value === (key as { correct: boolean }).correct;
      case 'fill': case 'short': return (key as { accept: string[] }).accept.some((x) => norm(x) === norm(a.text ?? ''));
      case 'numeric': {
        const k = key as { value: number; tolerance?: number }; const v = Number(String(a.value ?? '').replace(',', '.'));
        return !Number.isNaN(v) && String(a.value ?? '').trim() !== '' && Math.abs(v - k.value) <= (k.tolerance ?? 0);
      }
      case 'order': return JSON.stringify(a.order) === JSON.stringify((key as { order: string[] }).order);
      case 'match': {
        const k = (key as { pairs: Record<string, string> }).pairs; const p = a.pairs ?? {};
        return Object.keys(k).length === Object.keys(p).length && Object.entries(k).every(([l, r]) => p[l] === r);
      }
    }
  } catch { return false; }
  return false;
}

/** Human-readable correct answer for feedback screens. */
export function describeKey(type: QType, key: AnswerKey | undefined, prompt: { options?: string[]; left?: string[]; right?: string[] }): string {
  if (!key) return '';
  switch (type) {
    case 'mcq': return prompt.options?.[(key as { correct: number }).correct] ?? '';
    case 'tf': return (key as { correct: boolean }).correct ? 'True / Benar' : 'False / Palsu';
    case 'fill': case 'short': return (key as { accept: string[] }).accept[0];
    case 'numeric': return String((key as { value: number }).value);
    case 'order': return (key as { order: string[] }).order.join(' → ');
    case 'match': return Object.entries((key as { pairs: Record<string, string> }).pairs).map(([l, r]) => `${prompt.left?.[+l]} → ${prompt.right?.[+r]}`).join('; ');
  }
  return '';
}
