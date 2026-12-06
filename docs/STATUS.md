# Project status (honest)

## Done and tested
- Username/password auth (Supabase), remember-me, guardian-assisted reset, multi-device sync, logout clears offline cache
- Onboarding → diagnostic → 30-day plan; dashboard with missions, streaks, weak topics, weekly chart
- 8-stage chapter flow, lessons with checkpoints, TTS, "I Don't Know" path, adaptive practice, 1-3-7-14-30 revision
- Server-graded assessments (5 / 12 / 25 / 30-question timed mock in focus mode)
- XP (server-only, deduplicated), levels, achievements, costumes
- Friends, family/friends/level leaderboards (real accounts only), real-time multiplayer rooms + Quick Match; practice bot always labelled "BOT"
- 7 curriculum-linked mini-games
- Guardian dashboard (twins comparison, controls, password reset); admin console (stats, review workflow, PDF heading extraction → draft chapters, reports)
- PWA install, IndexedDB offline lessons/practice with queued, deduplicated sync
- Six original animated SVG characters; helper chat with optional server-side AI

## Content coverage
- **Form 2:** 6 subjects, 57 chapters registered. **7 chapters have full lessons**: Matematik Bab 1–2, Sains Bab 1, Sejarah Bab 1, Geografi Bab 1, English Module 1, Bahasa Melayu Module 1. The rest are structure-only or partial and show their verification label (`needs_review` / `source_corroborated`). Unconfirmed subchapter lists were left empty rather than guessed.
- Totals: 58 subchapters, 19 lessons, 130 lesson cards, 134 practice and 140 assessment questions — all original writing.
- **All other levels (Kindergarten → STPM):** registered and labelled "coming soon". No content.
- No chapter is marked `verified` against the official DSKP/textbook; that needs a human reviewer with the official documents.

## Partial / limitations
- Live AI is **off by default**; the built-in helper (labelled "not live AI") answers from stored lessons. Enabling a free AI tier has child-privacy implications (see DEPLOYMENT.md).
- PDF ingestion detects headings only; no OCR for scanned PDFs.
- Nickname moderation relies on reports + admin action (no automatic filter).
- Feature flags and role changes are edited in SQL (no admin UI).
- Account deletion is done by a guardian/admin, not self-service.
- Practice answer keys are readable by signed-in students (by design, for offline feedback); assessment/multiplayer keys are protected.
- Main JS bundle is ~760 kB (pdf.js is lazy-loaded and excluded from precache); further code-splitting would help very cheap phones.
- Not deployed anywhere; not tested on real devices or with a live AI provider (see TESTING.md).

## Costs
None for the features as built (Supabase Free + free static hosting). See DEPLOYMENT.md.
