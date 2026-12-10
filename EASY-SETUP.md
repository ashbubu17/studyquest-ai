# Easy setup — no installing, just a website

You don't need to install anything. You'll use two free websites, and at the end you get a link that works on any phone or computer.

**Time:** about 20 minutes. **Cost:** free.

---

## Part A — Database (Supabase)

1. Go to **supabase.com** → **Start your project** → sign in with GitHub.
2. Click **New project**. Give it a name (e.g. `studyquest`), make up a database password (save it somewhere), pick region **Singapore**, click **Create**. Wait ~2 minutes.
3. Left menu → **SQL Editor** → **New query**.
4. Open this file on GitHub: `supabase/setup-all.sql` → click the **Copy raw file** button (two-squares icon, top right of the file).
5. Paste it into the SQL Editor and click **Run**. If a "Potential issues detected" box appears, click **Run without RLS** — the script enables Row Level Security on every table itself. Wait until it says **Success**.
6. Left menu → **Authentication** → **Sign In / Providers** → **Email** → turn **OFF "Confirm email"** → **Save**.
7. Left menu → **Project Settings** → **API** (or **Data API**). Keep this tab open — you need two values:
   - **Project URL** (looks like `https://abcdxyz.supabase.co`)
   - **anon / public key** (a long text starting with `eyJ...`, or `sb_publishable_...`)

   ⚠️ Never use the **service_role / secret** key here.

## Part B — Website (Vercel)

1. Go to **vercel.com** → **Sign up** → **Continue with GitHub**.
2. Click **Add New… → Project** → find **studyquest-ai** → **Import**.
3. Open **Environment Variables** and add two:
   | Name | Value |
   |---|---|
   | `VITE_SUPABASE_URL` | your Project URL |
   | `VITE_SUPABASE_ANON_KEY` | your anon / public key |
4. Click **Deploy**. Wait ~1 minute. You get a link like `https://studyquest-ai-xxxx.vercel.app`. **That's your app.** 🎉

## Part C — Finish

1. Back in Supabase → **Authentication** → **URL Configuration** → set **Site URL** to your Vercel link → **Save**.
2. Open your app link and **register** an account.
3. To make that account the **admin**: Supabase → **SQL Editor** → new query → run (change the name):
   ```sql
   update public.profiles set role = 'admin' where username = 'yourname';
   ```
4. On a phone, open the link and choose **Add to Home Screen** to install it like an app.

---

### The app just keeps loading after I log in
Your database was set up with an older version of `setup-all.sql`. In Supabase → **SQL Editor** → **New query**, paste the contents of `supabase/fix-api-grants.sql` from GitHub, click **Run**, then refresh the app. (Newer Supabase projects don't give signed-in users table access automatically; this file grants it. Row Level Security still controls which rows each user sees.)

### What doesn't work yet with this easy setup
- **Guardian password reset** and the **helper chat server** need one extra step (deploying "Edge Functions" with a terminal — see `docs/DEPLOYMENT.md`). Everything else works: lessons, tests, games, friends, leaderboards, multiplayer, guardian dashboard, admin.
- Free Supabase projects **pause after ~1 week without use**. If the app stops logging in, open supabase.com and click **Restore project**.

### Updating later
When new code is pushed to GitHub, Vercel updates the site by itself. If the update includes database changes, you'll be told which SQL to run.
