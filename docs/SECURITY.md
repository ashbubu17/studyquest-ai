# Security & child privacy

## Secrets
- The browser only ever gets the Supabase URL and the **anon/publishable** key, which is safe because every table is protected by Row Level Security.
- The **service-role key** and **AI provider keys** exist only as Edge Function secrets (`account-admin`, `tutor`). They never appear in `VITE_*` variables or the bundle.
- `.env*` files are git-ignored; `.env.example` contains placeholders only.

## Authentication
- Real Supabase Auth (bcrypt-hashed passwords, JWT sessions, refresh tokens). There is **no localStorage "fake login"**. "Remember me" only selects persistent storage versus session storage for the Supabase session.
- Usernames map to non-routable internal addresses, so children never provide an email.
- Self-registration can never create an admin: the `handle_new_user` trigger ignores any requested `admin` role.
- Password recovery goes through a linked guardian or an admin, via the `account-admin` function, which verifies the link server-side.
- Logging out clears the IndexedDB offline cache and the cached profile on that device.

## Authorisation (database)
- RLS is enabled on **every** table. Students read only their own progress; guardians read only linked children; admins have explicit policies.
- Clients **cannot write** progress tables (responses, XP, mastery, attempts, rooms…). All changes go through `SECURITY DEFINER` RPCs that derive the user from `auth.uid()` and validate input.
- Column-level grants: students can edit their preferences but not `friend_code`, `guardian_controls` or role.
- Answer keys live in `question_keys`. RLS exposes **practice** keys only (needed for instant offline feedback). Assessment and multiplayer keys are revealed only by the server after submission or reveal time. The E2E test checks that `start_assessment` responses contain no keys.

## Anti-cheat and anti-farming
- XP is awarded only by the server, with `unique(student_id, dedupe_key)`: a practice question gives XP once per ISO week; there is a daily practice cap; lesson, chapter, assessment, match and mission XP is once per item or day.
- Multiplayer: the server owns the question list, the timeline (open/close times) and the scoring. One answer per question per player (unique constraint). Answers outside the window plus a 750 ms grace period are rejected.
- Missions complete only on evidence (e.g. a lesson completed or 5 practice answers that day).
- Offline answers carry a `client_event_id`, so replays are counted once.

## Child safety & privacy
- Collected: nickname, username, level, language, age band, preferences and learning activity. **Not collected:** real name, email, school, address, phone, photos.
- Under-13 accounts (age band "child"): friends, multiplayer, Quick Match and the public leaderboard are **off until a linked guardian turns them on** (`social_allowed()`).
- Leaderboards show only real accounts and nicknames; the level-wide board is opt-in. There are no fake students, and the practice bot is always labelled as a bot and never ranked.
- Users can block and report usernames; reports go to the admin console.
- The AI tutor's system prompt restricts it to school topics, forbids asking for personal data and ignores prompt-injection attempts. It is rate-limited per student per day.
- Client error reports contain only the message and route, tied to the signed-in account (RLS).

## PWA caching
- The service worker precaches **static assets only**. `runtimeCaching` is empty, so no API, auth or private response is cached by the service worker.
- Offline curriculum data and queued answers live in IndexedDB under app control, are scoped to the user and are cleared on logout.

## Known limitations
- Practice-pool answer keys are readable by any signed-in student. This is by design for offline instant feedback; assessment keys are protected.
- Client-reported study minutes are capped and only counted while the tab is visible and the user is active, but they cannot be fully verified.
- Content moderation of nicknames relies on reports plus admin review; there is no automatic filter.
