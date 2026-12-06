// Education levels and platform reference data. Only Form 2 has content today;
// every other level is registered so the app can show it honestly as "coming soon".

export const LEVELS = [
  { id: 'kindergarten', stage: 'preschool', name_en: 'Kindergarten', name_ms: 'Prasekolah', sort: 0 },
  ...[1, 2, 3, 4, 5, 6].map((n) => ({ id: `std${n}`, stage: 'primary', name_en: `Standard ${n}`, name_ms: `Tahun ${n}`, sort: n })),
  ...[1, 2, 3, 4, 5].map((n) => ({ id: `form${n}`, stage: 'secondary', name_en: `Form ${n}`, name_ms: `Tingkatan ${n}`, sort: 10 + n })),
  { id: 'form6-s1', stage: 'preu', name_en: 'Form 6 — STPM Semester 1', name_ms: 'Tingkatan 6 — STPM Semester 1', sort: 21 },
  { id: 'form6-s2', stage: 'preu', name_en: 'Form 6 — STPM Semester 2', name_ms: 'Tingkatan 6 — STPM Semester 2', sort: 22 },
  { id: 'form6-s3', stage: 'preu', name_en: 'Form 6 — STPM Semester 3', name_ms: 'Tingkatan 6 — STPM Semester 3', sort: 23 },
] as const;

/** Placeholder subject lists for levels without content (shown as "coming soon", no chapters). */
export const PLACEHOLDER_SUBJECTS: Record<string, [string, string, string][]> = {
  kindergarten: [['lit', 'Early Literacy', 'Literasi Awal'], ['num', 'Early Numeracy', 'Numerasi Awal'], ['shp', 'Shapes & Colours', 'Bentuk & Warna']],
  primary: [['bm', 'Malay Language', 'Bahasa Melayu'], ['en', 'English', 'Bahasa Inggeris'], ['mt', 'Mathematics', 'Matematik'], ['sc', 'Science', 'Sains'], ['sj', 'History', 'Sejarah']],
  secondary: [['bm', 'Malay Language', 'Bahasa Melayu'], ['en', 'English', 'Bahasa Inggeris'], ['mt', 'Mathematics', 'Matematik'], ['sc', 'Science', 'Sains'], ['sj', 'History', 'Sejarah'], ['gg', 'Geography', 'Geografi']],
  upper: [['bm', 'Malay Language', 'Bahasa Melayu'], ['en', 'English', 'Bahasa Inggeris'], ['mt', 'Mathematics', 'Matematik'], ['sj', 'History', 'Sejarah'], ['sc', 'Science', 'Sains'], ['am', 'Additional Mathematics', 'Matematik Tambahan']],
  preu: [['pa', 'General Studies', 'Pengajian Am'], ['mt', 'Mathematics (T)', 'Matematik (T)'], ['ec', 'Economics', 'Ekonomi'], ['bi', 'Biology', 'Biologi']],
};

export const ACHIEVEMENTS = [
  ['first_correct', 'First Spark', 'Answer your first question correctly.', '✨', 20],
  ['first_lesson', 'Lesson Explorer', 'Complete your first subchapter lesson.', '📘', 20],
  ['chapter_master', 'Chapter Master', 'Score 80% or more in a standard or comprehensive chapter assessment.', '🏆', 50],
  ['perfect_score', 'Perfectionist', 'Get full marks in an assessment.', '💯', 50],
  ['quiz_10', 'Quiz Machine', 'Complete 10 assessments.', '⚙️', 50],
  ['streak_3', 'On Fire', 'Study 3 days in a row.', '🔥', 30],
  ['streak_7', 'Unstoppable', 'Study 7 days in a row.', '🌋', 70],
  ['revision_hero', 'Revision Hero', 'Correctly revise 10 weak concepts.', '🧠', 40],
  ['mock_ready', 'Exam Ready', 'Finish your first mock examination.', '📝', 40],
  ['first_friend', 'Study Buddy', 'Make your first friend.', '🤝', 20],
  ['first_battle', 'Battle Ready', 'Finish your first multiplayer match.', '⚔️', 30],
  ['hundred_answers', 'Century', 'Answer 100 questions.', '💪', 50],
  ['brave_asker', 'Brave Asker', 'Use "I Don\'t Know", learn the concept, then get the follow-up right.', '🙋', 20],
] as const;

export const XP_RULES: [string, number, string][] = [
  ['practice_correct', 10, 'Correct practice answer (once per question per week)'],
  ['practice_daily_cap', 300, 'Max practice XP per day (anti-farming)'],
  ['subchapter_complete', 15, 'Completing a subchapter lesson (once)'],
  ['lesson_complete', 20, 'Finishing all lessons + recap of a chapter (once)'],
  ['assessment_complete', 50, 'Completing a chapter assessment (once per chapter per day)'],
  ['chapter_mastered', 100, 'Scoring ≥80% in a standard/comprehensive assessment (once)'],
  ['daily_missions', 100, 'Completing all of today\'s missions'],
  ['mock_complete', 150, 'Completing a mock exam (once per subject per day)'],
  ['revision_success', 15, 'Correctly revising a weak concept (once per concept per day)'],
  ['game_complete', 20, 'Finishing a mini-game (once per game per day)'],
  ['match_complete', 30, 'Finishing a multiplayer match'],
  ['match_win', 20, 'Winning a multiplayer match'],
];

export const FEATURE_FLAGS: [string, boolean, Record<string, unknown>, string][] = [
  ['ai_tutor', true, { daily_requests_per_student: 40 }, 'Live AI tutor (needs AI_PROVIDER secrets; otherwise built-in helper is used)'],
  ['multiplayer', true, {}, 'Real-time multiplayer rooms and quick match'],
  ['mini_games', true, {}, 'Play section'],
  ['leaderboard_level', true, {}, 'Level-wide leaderboards (opt-in per student)'],
];
