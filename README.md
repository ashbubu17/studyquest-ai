# StudyQuest AI

**Learn · Play · Compete · Level Up** — a mobile-first learning platform for Malaysian students, with step-by-step lessons, adaptive practice, spaced revision, real-time quiz battles, mini-games and six original animated companions.

> **New here? Read [EASY-SETUP.md](EASY-SETUP.md) — run it online with no installing.**

> **Status:** working platform with complete Form 2 *structure* and full lessons for the first chapter/module of each Form 2 subject. All other levels are registered and clearly labelled "coming soon". See [docs/STATUS.md](docs/STATUS.md) for an honest list of what is done, partial and not done.

## What's inside

| Area | Highlights |
|---|---|
| Accounts | Real Supabase Auth with **username + password** (no child email), remember-me, guardian-assisted password reset, multi-device sync |
| Learning | Animated onboarding → diagnostic → personalised 30-day plan · 8-stage chapter flow (intro, lessons with checkpoints, recap & mind map, practice, test, review) · "I Don't Know" guided path · adaptive difficulty · 1-3-7-14-30 day spaced revision |
| Tests | Quick (5), standard (12), comprehensive (25), timed mock exam (30, focus mode: no hints, characters or chat) and diagnostic — **graded on the server**, keys never sent before submission |
| Motivation | XP with anti-farming rules, levels, streaks, achievements, costumes unlocked by level |
| Social | Friend codes, family/friends/level leaderboards (several periods and metrics), real-time multiplayer: Quick Match (real students only), friend challenges, group rooms — server-owned clock and scoring. A practice bot exists and is **always labelled as a bot** |
| Games | 7 curriculum-linked mini-games (sequences, factorisation, map scale, peribahasa memory, ordering, tenses, classification) |
| Families | Guardian dashboard with real 30-day activity, twins side-by-side comparison, safety controls, password reset |
| Admin | Real platform stats, content review workflow, **PDF upload → heading extraction → draft outline** (headings only, no textbook text copied) |
| Offline/PWA | Installable; lessons & practice cached in IndexedDB per level; answers queued and synced (deduplicated server-side) |
| AI helper | Optional server-side AI tutor (Gemini or any OpenAI-compatible API) with rate limits and lesson grounding. Without a key, a built-in helper answers from lesson content and is labelled **"not live AI"** |

Tech: React 19 + TypeScript + Vite 7 + Tailwind 4 + Framer Motion · Supabase (Postgres + RLS, Auth, Realtime, Storage, Edge Functions) · idb-keyval · vite-plugin-pwa.

## Quick start (local)

Requirements: Node 20+, Docker, and the Supabase CLI (installed as a dev dependency).

```bash
npm install
npx supabase start                 # local Postgres/Auth/Realtime/Storage/Edge runtime
npm run db:reset                   # applies migrations + generates and loads the curriculum seed
cp .env.example .env.local         # then paste the local URL + anon key printed by `supabase start`
npx supabase functions serve       # (separate terminal) tutor + account-admin Edge Functions
npm run dev                        # http://localhost:5173
```

Create an admin: register normally, then in SQL (`npx supabase db` → psql, or Studio at http://127.0.0.1:54323):
```sql
update public.profiles set role = 'admin' where username = 'your_username';
```

## Tests

```bash
npm run typecheck
npm run test:db      # 37 backend checks: two students + guardian, security/isolation, full realtime match
npm run build && npm run test:e2e   # 20 browser checks with two independent student sessions (Playwright)
```
Details and the latest results: [docs/TESTING.md](docs/TESTING.md).

## Documentation

- [Deployment (free tiers) & costs](docs/DEPLOYMENT.md)
- [Testing](docs/TESTING.md)
- [Security & child privacy](docs/SECURITY.md)
- [Admin guide & curriculum ingestion](docs/ADMIN.md)
- [Project status](docs/STATUS.md)

## Project layout

```
content/              Typed curriculum source (Form 2 subjects, levels, achievements, XP rules)
scripts/build-seed.ts Validates content and generates supabase/seed.sql
supabase/migrations/  Schema, RLS, learning engine RPCs, multiplayer RPCs
supabase/functions/   tutor (AI, server-side) · account-admin (guardian password reset)
src/                  React app (pages, components, characters, games, lib)
tests/e2e/            Two-student Playwright test
```

## Characters

The six companions are **original SVG interpretations** drawn and animated in code (no downloaded media). They appear in weighted, varied contexts, never block studying, can be set to minimal/off, and follow content rules: Tung Tung Tung Sahur is a funny strict coach who never threatens or hits anyone; Bombardiro Crocodilo is a friendly flying messenger with no attack or violent animations.
