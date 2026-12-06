export type { LessonCard, Visual, Prompt, AnswerKey, QType } from '../../content/types.ts';
import type { Prompt, AnswerKey, QType, LessonCard, Visual } from '../../content/types.ts';

export interface Profile { id: string; username: string; display_name: string; role: 'student' | 'guardian' | 'admin'; avatar: Avatar }
export interface Avatar { character: CharacterId; color: string; costume?: string }
export type CharacterId = 'tungtung' | 'tralalero' | 'cappuccina' | 'bombardiro' | 'chimpanzini' | 'patapim';

export interface StudentSettings { theme: 'light' | 'dark' | 'system'; reducedMotion: boolean; sound: boolean; characters: 'on' | 'minimal' | 'off'; textScale: number; tts?: boolean; showAlt?: boolean }
export interface StudentPrivacy { leaderboard: 'friends_family' | 'level' | 'hidden'; allowFriendRequests: boolean; allowQuickMatch: boolean; showOnline: boolean }
export interface StudentProfile {
  id: string; level_id: string; stream: string | null; age_band: 'child' | 'teen' | 'adult'; language: 'ms' | 'en'; dlp: boolean;
  subjects: string[]; struggles: string[]; current_marks: Record<string, number>; target_marks: Record<string, number>;
  daily_minutes: number; preferred_time: string | null; onboarded: boolean; friend_code: string;
  settings: StudentSettings; privacy: StudentPrivacy; guardian_controls: Record<string, boolean>; exam_date: string | null;
}

export interface Level { id: string; stage: string; name_en: string; name_ms: string; sort: number; status: 'available' | 'partial' | 'coming_soon' }
export interface Subject { id: string; level_id: string; code: string; name_en: string; name_ms: string; color: string; icon: string; instruction_langs: string[]; status: string; structure_basis: string | null; sort: number }
export interface Chapter {
  id: string; subject_id: string; number: number; title_ms: string; title_en: string; theme: string | null;
  intro: { why?: string; overview?: string; objectives?: string[]; keyConcepts?: string[]; alt?: string };
  recap: { summary?: string[]; facts?: string[]; formulas?: string[]; memory?: string[]; mindmap?: Visual };
  glossary: { term: string; meaning: string; meaning_alt?: string }[];
  content_status: 'full' | 'partial' | 'structure_only'; verification: 'verified' | 'source_corroborated' | 'needs_review'; source_note: string | null;
}
export interface Subchapter { id: string; chapter_id: string; number: string; title_ms: string; title_en: string; sort: number; verification: string }
export interface Lesson { id: string; subchapter_id: string; lang: string; cards: LessonCard[] }
export interface Question {
  id: string; subject_id: string; chapter_id: string; subchapter_id: string | null; concept: string; type: QType; difficulty: number;
  pool: 'practice' | 'assessment'; marks: number; prompt: Prompt; hint: string | null; explanation: string; key?: AnswerKey;
}
export type Answer = { choice?: number; value?: string | boolean; text?: string; order?: string[]; pairs?: Record<string, string> };

export interface Dashboard {
  xp: number; level: number; level_floor: number; level_next: number; streak: number; character: CharacterId;
  today: { xp: number; questions: number; correct: number; minutes: number } | null;
  week: { day: string; xp: number; minutes: number; questions: number; correct: number }[];
  revision_due: number; subject_mastery: Record<string, number>;
  weak_topics: { subchapter_id: string; title_ms: string; title_en: string; subject_id: string; chapter_id: string; score: number }[];
  continue: { subchapter_id: string; card_index: number; title_ms: string; title_en: string; chapter_id: string; subject_id: string } | null;
  missions: Mission[]; missed_missions: number;
  recent_achievements: { id: string; title: string; icon: string; earned_at: string }[];
  pending_friend_requests: number; has_diagnostic: boolean;
}
export interface Mission { id: string; plan_id: string; day_index: number; date: string; kind: string; subject_id: string | null; chapter_id: string | null; title: string; est_minutes: number; status: 'pending' | 'done' | 'rescheduled'; completed_at: string | null }

export interface AssessmentStart { attempt_id: string; time_limit_s: number | null; server_now: string; questions: Question[] }
export interface AssessmentItem { id: string; type: QType; prompt: Prompt; given: Answer | null; key: AnswerKey; correct: boolean; marks: number; explanation: string; concept: string; subchapter_id: string | null; chapter_id: string }
export interface AssessmentResult { attempt_id: string; kind: string; score: number; max_score: number; percent: number; late: boolean; xp: number; items: AssessmentItem[] }
