# Deployment (free tiers only)

Nothing in this project requires a paid service. The setup below uses free plans; check each provider's current limits before launch, as they change.

## 1. Supabase project (backend)

1. Create a free project at supabase.com. Note the **Project URL** and the **anon / publishable key** (Settings → API). The service-role key is never needed in the frontend.
2. **Authentication → Providers → Email:** turn **off "Confirm email"**. Students sign in with a username that maps to an internal address (`username@students.studyquest.app`) which cannot receive mail, so confirmation emails can't work. No email is ever sent.
3. Apply the schema and data:
   ```bash
   npx supabase login
   npx supabase link --project-ref YOUR_REF
   npx supabase db push                     # runs supabase/migrations/*
   npm run seed:build                        # regenerates supabase/seed.sql from /content
   psql "$YOUR_DB_CONNECTION_STRING" -f supabase/seed.sql   # or paste it into the SQL editor
   ```
   The migrations also create the private `curriculum-uploads` storage bucket and add `rooms`, `room_players` and `notifications` to the Realtime publication.
4. Deploy the Edge Functions:
   ```bash
   npx supabase functions deploy tutor
   npx supabase functions deploy account-admin
   ```
   They use only the built-in `SUPABASE_URL`, `SUPABASE_ANON_KEY` and `SUPABASE_SERVICE_ROLE_KEY` secrets (provided automatically by Supabase) and have no npm dependencies.
5. Promote your admin account (after registering it in the app):
   ```sql
   update public.profiles set role = 'admin' where username = 'your_username';
   ```

## 2. Frontend (static hosting)

Build with your project's public values:
```bash
VITE_SUPABASE_URL=https://YOUR_REF.supabase.co VITE_SUPABASE_ANON_KEY=YOUR_ANON_KEY npm run build
```
Deploy `dist/` to any free static host. SPA fallbacks are included:
- **Cloudflare Pages / Netlify:** `public/_redirects` (copied to `dist/`).
- **Vercel:** `vercel.json`.

Then set **Supabase → Authentication → URL configuration → Site URL** to your hosted URL.

A free subdomain from the host (e.g. `*.pages.dev`, `*.netlify.app`, `*.vercel.app`) works; a custom domain is optional and costs money, so none is required.

## 3. Optional: live AI tutor

Without any AI configuration the app uses the **built-in helper**, which answers from stored lessons and is labelled "not live AI". To enable a live model, set Edge Function secrets:

```bash
# Google Gemini (has a free tier)
npx supabase secrets set AI_PROVIDER=gemini AI_API_KEY=... AI_MODEL=gemini-2.0-flash
# or any OpenAI-compatible endpoint
npx supabase secrets set AI_PROVIDER=openai_compatible AI_API_KEY=... AI_MODEL=... AI_BASE_URL=https://.../v1
```
The per-student daily limit is `feature_flags.ai_tutor.value.daily_requests_per_student` (default 40). Turning `feature_flags.ai_tutor.enabled` off disables live AI for everyone.

**Child-privacy warning before enabling a free AI tier.** Some providers' free tiers allow submitted content to be used to improve their products (Google's Gemini API terms have said this for the free tier). StudyQuest never sends names or account details to the model, only the question text and lesson content, but students may still type anything. For an app used by children, read the provider's current data-use terms; a paid tier with no-training terms, or keeping the built-in helper, may be the better choice. This is a decision for the operator, so it is not enabled by default.

## Costs: what is and isn't free

| Item | Cost | Notes |
|---|---|---|
| Supabase Free | RM 0 | 500 MB database, 1 GB storage, Realtime and Edge Functions included. **Free projects pause after about a week of inactivity**; resume from the dashboard. |
| Static hosting | RM 0 | Cloudflare Pages / Netlify / Vercel free plans |
| AI tutor | RM 0 (optional) | Built-in helper by default; a free AI tier is optional (see warning above) |
| Custom domain | Paid (optional) | Not needed |

**Unavoidable costs:** none for the features as built. Growth past free-plan limits (database size, monthly active users, bandwidth) would need a paid plan. The admin Stats tab shows database size so you can watch it.
