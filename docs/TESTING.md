# Testing

All results below were produced by actually running the suites against a local Supabase stack (Docker) and a production build. Nothing is estimated.

## Suites

| Command | What it does |
|---|---|
| `npm run typecheck` | `tsc --noEmit` over the app, content and scripts |
| `npm run build` | Production build + PWA service worker (static assets only) |
| `npm run test:db` | 37 backend checks via supabase-js: two students + a guardian, RLS isolation, server grading, XP anti-farming, key secrecy, offline dedupe, full multiplayer match |
| `npm run test:e2e` | 20 Playwright steps, two independent browser contexts (phone viewport) driving the real built app |

`test:e2e` expects `npm run build` first, a running local Supabase (`npx supabase start`, `npm run db:reset`) and `npx supabase functions serve` (for the guardian password-reset and helper-chat steps). Set `E2E_SHOTS=/some/dir` to save a screenshot + log on failure.

Chromium is launched with `--disable-background-timer-throttling --disable-renderer-backgrounding --disable-backgrounding-occluded-windows`, because two windows act at the same time and a throttled background window freezes animation frames (a test-harness artefact, not an app bug).

## E2E steps (two students)

1. Welcome screen renders with characters and no fake data
2. Student A registers (username + password, no email asked) — in English
3. Student A onboarding: intro → profile → goals → diagnostic (10 Qs) → 30-day plan
4. Student B registers in a separate session (Bahasa Melayu UI) and skips onboarding
5. Both sessions stay independent
6. Chapter hub → intro → lesson cards with checkpoint
7. Quick chapter test graded by the server (response contains no answer keys)
8. Isolation: B sees zero activity; A's dashboard shows real counts
9. Friends: B adds A by friend code, A accepts (real-time notification)
10. Friends leaderboard lists exactly the two real students
11. Multiplayer: A hosts, B joins by code, server-timed match to results
12. Offline: A answers practice offline; answer syncs when back online
13. Guardian links both students and sees the twins comparison
14. Guardian resets A's password (Edge Function); A logs in with the new password
15. Helper chat labelled "built-in helper (not live AI)" when no AI key is set
16. Logging out A does not affect B's session
17. A logs back in and progress is still there
18. Every student screen renders; one Bio Sort game played and its score saved server-side
19. Admin console: stats, review queue and PDF tab load for a promoted admin
20. No uncaught page errors in either session

## Latest results (2026-12-06)

- typecheck: **0 errors**
- build: **succeeds** (32 precached entries, ~1.25 MB)
- test:db: **37/37 passed**
- test:e2e: **20/20 passed on two consecutive runs** (earlier 18-step version: 18/18 twice; 17-step version: 17/17 three times)
- Edge Functions smoke test: `tutor` status → `{"available":false}`, chat → "Live AI is not configured"; `account-admin` → 403 for a student not linked to the caller

## Not tested

- A live AI provider (no key was used)
- Deployment to a real hosted Supabase project / static host
- Real low-end Android hardware (only phone-viewport emulation), iOS Safari
- PDF upload and heading extraction end-to-end (only the PDF tab loading is tested)
- Load / concurrency beyond two students
