# Admin guide

Sign in with an account whose `profiles.role = 'admin'` (see DEPLOYMENT.md). You land on **/admin**.

## Stats
Real counts from the database: students, guardians, active today, answers recorded, AI usage, database size, 7-day client errors and content coverage (full / partial / structure-only chapters; verification status). Nothing is estimated or simulated.

## Content review workflow
Every chapter, lesson and question has `review_status`: `draft → in_review → published`. Students only see `published` items (enforced by RLS).
- **Review tab:** filter by status, read each question with its answer and explanation, then **Approve & publish**, send back to draft, or submit for review.
- Chapters also have `verification`: `needs_review`, `source_corroborated` (checked against public syllabus sources) or `verified`. Mark a chapter *verified* only after checking it against the official DSKP or textbook. Students see the badge.

## Adding curriculum content
Authoritative content lives in `/content` as typed TypeScript (one file per subject):
1. Edit or add chapters, subchapters, lesson cards and questions (`content/types.ts` documents every field).
2. Run `npm run seed:build`. The generator validates checkpoint references, MCQ option ranges, ordering items and duplicate ids, then writes `supabase/seed.sql`.
3. Load the seed (`npm run db:reset` locally; `psql -f supabase/seed.sql` in production). It is idempotent upserts.

Rules followed in the shipped content:
- Original explanations and questions only. No textbook text is copied.
- Chapter titles were cross-checked against public syllabus sources where reachable. Anything not confirmed is marked `needs_review`, and unconfirmed subchapter lists are left empty rather than guessed.

## Curriculum PDF ingestion (PDF tab)
1. Choose the subject and upload a PDF (textbook or DSKP). It is stored in the **private** `curriculum-uploads` bucket, which only admins can read.
2. The browser reads the PDF text and detects only numbered **headings** ("Bab 3 …", "Chapter 3 …", "3.2 …"). No body text is stored.
3. The detected outline is saved as an `extracted` upload. Review it, then:
   - **Compare & create missing chapters as drafts:** chapters absent from the database are created as `draft`, `structure_only`, `needs_review`, with a source note. Existing chapters are never overwritten; title differences are listed in the upload note for you to resolve.
   - **Reject** if the detection is wrong.
4. Draft chapters stay invisible to students until you write lessons and publish them in the Review tab.

Heading detection is conservative and may miss headings in scanned PDFs (no OCR) or unusual layouts.

## Reports
- **Username reports** from students (block/report menu). Resolve after acting, e.g. by renaming the profile in SQL or removing the account.
- **Client errors:** recent uncaught browser errors (message and route only).

## Feature flags
`public.feature_flags` (editable in SQL): `ai_tutor` (enabled + daily limit) and the others listed in `content/levels.ts`.
