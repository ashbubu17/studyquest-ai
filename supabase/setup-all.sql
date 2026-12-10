-- StudyQuest AI: complete database setup (all migrations + curriculum). Paste into Supabase SQL Editor and click Run, once, on a NEW project.

-- ===== supabase/migrations/20261206000001_core_schema.sql =====
-- StudyQuest AI — core schema
-- Conventions:
--   * Curriculum ids are readable slugs (e.g. 'f2-mt-01-1') so seed files stay stable.
--   * Students never write progress tables directly: every score, XP and mastery
--     change goes through SECURITY DEFINER functions in later migrations.
--   * Answer keys for formal assessments/multiplayer are never readable by students.

create extension if not exists pgcrypto with schema extensions;

-- ---------------------------------------------------------------- helpers
create or replace function public.touch_updated_at() returns trigger
language plpgsql as $$ begin new.updated_at := now(); return new; end $$;

-- ---------------------------------------------------------------- curriculum
create table public.education_levels (
  id          text primary key,                 -- 'kindergarten','std1'..'std6','form1'..'form5','form6-s1'..
  stage       text not null check (stage in ('preschool','primary','secondary','preu')),
  name_en     text not null,
  name_ms     text not null,
  sort        int  not null,
  status      text not null default 'coming_soon' check (status in ('available','partial','coming_soon')),
  has_streams boolean not null default false
);

create table public.subjects (
  id               text primary key,             -- 'f2-mt'
  level_id         text not null references public.education_levels(id) on delete cascade,
  code             text not null,                 -- 'mt'
  name_en          text not null,
  name_ms          text not null,
  color            text not null default '#7C3AED',
  icon             text not null default 'book',
  instruction_langs text[] not null default '{ms}',
  status           text not null default 'coming_soon' check (status in ('available','partial','coming_soon')),
  structure_basis  text,                          -- e.g. 'Textbook chapters' / 'DSKP skill strands'
  sort             int not null default 0,
  unique (level_id, code)
);
create index on public.subjects(level_id);

create table public.curriculum_refs (
  id          bigint generated always as identity primary key,
  level_id    text references public.education_levels(id) on delete cascade,
  subject_id  text references public.subjects(id) on delete cascade,
  kind        text not null check (kind in ('dskp','textbook','scheme','other')),
  title       text not null,
  url         text,
  note        text,
  checked_at  date
);

create table public.chapters (
  id              text primary key,               -- 'f2-mt-01'
  subject_id      text not null references public.subjects(id) on delete cascade,
  number          int  not null,
  title_ms        text not null,
  title_en        text not null,
  theme           text,
  intro           jsonb not null default '{}'::jsonb,   -- {why, overview, objectives[], keyConcepts[]}
  recap           jsonb not null default '{}'::jsonb,   -- {summary[], facts[], formulas[], memory[], mindmap}
  glossary        jsonb not null default '[]'::jsonb,   -- [{term, meaning, meaning_alt}]
  content_status  text not null default 'structure_only' check (content_status in ('full','partial','structure_only')),
  verification    text not null default 'needs_review' check (verification in ('verified','source_corroborated','needs_review')),
  source_note     text,
  review_status   text not null default 'published' check (review_status in ('draft','in_review','published')),
  unique (subject_id, number)
);
create index on public.chapters(subject_id);

create table public.subchapters (
  id            text primary key,                 -- 'f2-mt-01-1'
  chapter_id    text not null references public.chapters(id) on delete cascade,
  number        text not null,                    -- '1.1'
  title_ms      text not null,
  title_en      text not null,
  sort          int not null,
  verification  text not null default 'needs_review' check (verification in ('verified','source_corroborated','needs_review')),
  unique (chapter_id, number)
);
create index on public.subchapters(chapter_id);

create table public.lessons (
  id             text primary key,                -- usually same as subchapter id
  subchapter_id  text not null references public.subchapters(id) on delete cascade,
  lang           text not null default 'en',
  cards          jsonb not null,                  -- ordered teaching cards (see src/lib/types.ts LessonCard)
  review_status  text not null default 'published' check (review_status in ('draft','in_review','published')),
  origin         text not null default 'authored' check (origin in ('authored','ai_generated','imported')),
  updated_at     timestamptz not null default now()
);
create index on public.lessons(subchapter_id);
create trigger lessons_touch before update on public.lessons for each row execute function public.touch_updated_at();

create table public.questions (
  id             text primary key,
  level_id       text not null references public.education_levels(id) on delete cascade,
  subject_id     text not null references public.subjects(id) on delete cascade,
  chapter_id     text not null references public.chapters(id) on delete cascade,
  subchapter_id  text references public.subchapters(id) on delete set null,
  concept        text not null,                   -- concept key: equivalent questions share it
  type           text not null check (type in ('mcq','tf','fill','numeric','order','match','short')),
  difficulty     int  not null default 2 check (difficulty between 1 and 5),  -- 1 beginner .. 5 exam
  pool           text not null check (pool in ('practice','assessment')),
  marks          int  not null default 1,
  prompt         jsonb not null,                  -- {text, options?, items?, left?, right?, unit?, image?}
  hint           text,
  explanation    text not null,
  review_status  text not null default 'published' check (review_status in ('draft','in_review','published')),
  origin         text not null default 'authored' check (origin in ('authored','ai_generated','imported')),
  created_at     timestamptz not null default now()
);
create index on public.questions(chapter_id, pool);
create index on public.questions(subject_id, pool);
create index on public.questions(concept);

-- Answer keys are split out so RLS can hide them per pool.
create table public.question_keys (
  question_id  text primary key references public.questions(id) on delete cascade,
  answer       jsonb not null
);

-- ---------------------------------------------------------------- people
create table public.profiles (
  id            uuid primary key references auth.users(id) on delete cascade,
  username      text not null unique check (username ~ '^[a-z0-9_]{3,20}$'),
  display_name  text not null check (char_length(display_name) between 1 and 30),
  role          text not null default 'student' check (role in ('student','guardian','admin')),
  avatar        jsonb not null default '{"character":"tralalero","color":"#7C3AED"}'::jsonb,
  created_at    timestamptz not null default now()
);

create table public.student_profiles (
  id              uuid primary key references public.profiles(id) on delete cascade,
  level_id        text not null references public.education_levels(id),
  stream          text,
  age_band        text not null default 'teen' check (age_band in ('child','teen','adult')),
  language        text not null default 'ms' check (language in ('ms','en')),
  dlp             boolean not null default false,   -- Maths/Science taught in English
  subjects        text[] not null default '{}',
  struggles       text[] not null default '{}',
  current_marks   jsonb not null default '{}'::jsonb,
  target_marks    jsonb not null default '{}'::jsonb,
  daily_minutes   int not null default 30 check (daily_minutes between 5 and 240),
  preferred_time  text,
  onboarded       boolean not null default false,
  friend_code     text not null unique,
  settings        jsonb not null default '{"theme":"system","reducedMotion":false,"sound":true,"characters":"on","textScale":1}'::jsonb,
  privacy         jsonb not null default '{"leaderboard":"friends_family","allowFriendRequests":true,"allowQuickMatch":true,"showOnline":true}'::jsonb,
  guardian_controls jsonb not null default '{}'::jsonb,  -- set by guardian only (via RPC)
  exam_date       date,
  last_active_at  timestamptz
);
create index on public.student_profiles(level_id);

create table public.guardian_links (
  guardian_id  uuid not null references public.profiles(id) on delete cascade,
  student_id   uuid not null references public.profiles(id) on delete cascade,
  created_at   timestamptz not null default now(),
  primary key (guardian_id, student_id)
);
create index on public.guardian_links(student_id);

create table public.link_codes (
  code        text primary key,
  student_id  uuid not null references public.profiles(id) on delete cascade,
  expires_at  timestamptz not null
);

-- ---------------------------------------------------------------- progress
create table public.lesson_progress (
  student_id     uuid not null references public.profiles(id) on delete cascade,
  subchapter_id  text not null references public.subchapters(id) on delete cascade,
  card_index     int not null default 0,
  completed_at   timestamptz,
  updated_at     timestamptz not null default now(),
  primary key (student_id, subchapter_id)
);

create table public.chapter_progress (
  student_id        uuid not null references public.profiles(id) on delete cascade,
  chapter_id        text not null references public.chapters(id) on delete cascade,
  stage             text not null default 'intro',
  intro_done_at     timestamptz,
  recap_done_at     timestamptz,
  practice_done_at  timestamptz,
  best_assessment   numeric,          -- percentage 0..100
  mastered_at       timestamptz,
  updated_at        timestamptz not null default now(),
  primary key (student_id, chapter_id)
);

create table public.responses (
  id               bigint generated always as identity primary key,
  student_id       uuid not null references public.profiles(id) on delete cascade,
  question_id      text not null references public.questions(id) on delete cascade,
  context          text not null check (context in ('practice','checkpoint','revision','diagnostic','assessment','mock','match','idk_followup')),
  answer           jsonb,
  correct          boolean not null,
  used_hint        boolean not null default false,
  idk              boolean not null default false,
  attempt_id       uuid,
  client_event_id  uuid,
  created_at       timestamptz not null default now(),
  unique (student_id, client_event_id)
);
create index on public.responses(student_id, created_at desc);
create index on public.responses(student_id, question_id);

create table public.mastery (
  student_id     uuid not null references public.profiles(id) on delete cascade,
  subchapter_id  text not null references public.subchapters(id) on delete cascade,
  score          numeric not null default 0 check (score between 0 and 100),
  attempts       int not null default 0,
  correct        int not null default 0,
  updated_at     timestamptz not null default now(),
  primary key (student_id, subchapter_id)
);

create table public.revision_items (
  student_id     uuid not null references public.profiles(id) on delete cascade,
  concept        text not null,
  chapter_id     text not null references public.chapters(id) on delete cascade,
  subchapter_id  text references public.subchapters(id) on delete set null,
  last_question  text references public.questions(id) on delete set null,
  step           int not null default 0,        -- index into ladder 1,3,7,14,30 days
  due_at         timestamptz not null,
  lapses         int not null default 0,
  successes      int not null default 0,
  updated_at     timestamptz not null default now(),
  primary key (student_id, concept)
);
create index on public.revision_items(student_id, due_at);

create table public.xp_rules (
  key     text primary key,
  amount  int not null check (amount between 0 and 1000),
  note    text
);

create table public.xp_ledger (
  id          bigint generated always as identity primary key,
  student_id  uuid not null references public.profiles(id) on delete cascade,
  amount      int not null,
  reason      text not null,
  ref         text,
  dedupe_key  text not null,
  created_at  timestamptz not null default now(),
  unique (student_id, dedupe_key)
);
create index on public.xp_ledger(student_id, created_at desc);

create table public.daily_activity (
  student_id     uuid not null references public.profiles(id) on delete cascade,
  day            date not null,
  xp             int not null default 0,
  questions      int not null default 0,
  correct        int not null default 0,
  minutes        int not null default 0,
  primary key (student_id, day)
);

create table public.study_sessions (
  id          bigint generated always as identity primary key,
  student_id  uuid not null references public.profiles(id) on delete cascade,
  subject_id  text references public.subjects(id) on delete set null,
  minutes     int not null check (minutes between 1 and 60),
  created_at  timestamptz not null default now()
);

create table public.achievements (
  id           text primary key,
  title        text not null,
  description  text not null,
  icon         text not null,
  xp           int not null default 0,
  sort         int not null default 0
);

create table public.student_achievements (
  student_id      uuid not null references public.profiles(id) on delete cascade,
  achievement_id  text not null references public.achievements(id) on delete cascade,
  earned_at       timestamptz not null default now(),
  primary key (student_id, achievement_id)
);

create table public.assessment_attempts (
  id            uuid primary key default gen_random_uuid(),
  student_id    uuid not null references public.profiles(id) on delete cascade,
  kind          text not null check (kind in ('quick','standard','comprehensive','mock','diagnostic')),
  subject_id    text not null references public.subjects(id),
  chapter_id    text references public.chapters(id),
  question_ids  text[] not null,
  time_limit_s  int,
  started_at    timestamptz not null default now(),
  submitted_at  timestamptz,
  score         numeric,
  max_score     numeric,
  results       jsonb
);
create index on public.assessment_attempts(student_id, started_at desc);

create table public.study_plans (
  id          uuid primary key default gen_random_uuid(),
  student_id  uuid not null references public.profiles(id) on delete cascade,
  start_date  date not null,
  active      boolean not null default true,
  inputs      jsonb not null default '{}'::jsonb,
  created_at  timestamptz not null default now()
);
create unique index study_plans_one_active on public.study_plans(student_id) where active;

create table public.plan_missions (
  id           uuid primary key default gen_random_uuid(),
  plan_id      uuid not null references public.study_plans(id) on delete cascade,
  student_id   uuid not null references public.profiles(id) on delete cascade,
  day_index    int not null check (day_index between 1 and 60),
  date         date not null,
  kind         text not null check (kind in ('diagnostic','learn','practice','assess','revise','mock','game','report')),
  subject_id   text references public.subjects(id),
  chapter_id   text references public.chapters(id),
  title        text not null,
  est_minutes  int not null default 10,
  status       text not null default 'pending' check (status in ('pending','done','rescheduled')),
  completed_at timestamptz
);
create index on public.plan_missions(student_id, date);

create table public.character_days (
  student_id    uuid not null references public.profiles(id) on delete cascade,
  day           date not null,
  character_id  text not null,
  primary key (student_id, day)
);

create table public.character_unlocks (
  student_id    uuid not null references public.profiles(id) on delete cascade,
  item_id       text not null,     -- e.g. 'tungtung:costume:samping'
  unlocked_at   timestamptz not null default now(),
  primary key (student_id, item_id)
);

create table public.game_scores (
  id          bigint generated always as identity primary key,
  student_id  uuid not null references public.profiles(id) on delete cascade,
  game_id     text not null,
  subject_id  text references public.subjects(id),
  score       int not null check (score >= 0),
  max_score   int not null check (max_score > 0),
  created_at  timestamptz not null default now()
);
create index on public.game_scores(student_id, game_id);

create table public.bookmarks (
  student_id  uuid not null references public.profiles(id) on delete cascade,
  target      text not null,      -- subchapter id / chapter id
  created_at  timestamptz not null default now(),
  primary key (student_id, target)
);

create table public.notes (
  id          uuid primary key default gen_random_uuid(),
  student_id  uuid not null references public.profiles(id) on delete cascade,
  target      text,
  title       text not null default '',
  body        text not null default '' check (char_length(body) <= 20000),
  updated_at  timestamptz not null default now()
);
create trigger notes_touch before update on public.notes for each row execute function public.touch_updated_at();

create table public.flashcards (
  id          uuid primary key default gen_random_uuid(),
  student_id  uuid not null references public.profiles(id) on delete cascade,
  subject_id  text references public.subjects(id) on delete set null,
  front       text not null check (char_length(front) <= 500),
  back        text not null check (char_length(back) <= 1000),
  created_at  timestamptz not null default now()
);

create table public.notifications (
  id          bigint generated always as identity primary key,
  user_id     uuid not null references public.profiles(id) on delete cascade,
  kind        text not null,
  payload     jsonb not null default '{}'::jsonb,
  read_at     timestamptz,
  created_at  timestamptz not null default now()
);
create index on public.notifications(user_id, created_at desc);

-- ---------------------------------------------------------------- social
create table public.friendships (
  id          bigint generated always as identity primary key,
  requester   uuid not null references public.profiles(id) on delete cascade,
  addressee   uuid not null references public.profiles(id) on delete cascade,
  status      text not null default 'pending' check (status in ('pending','accepted','blocked')),
  blocked_by  uuid references public.profiles(id) on delete cascade,
  created_at  timestamptz not null default now(),
  check (requester <> addressee)
);
create unique index friendships_pair on public.friendships (least(requester, addressee), greatest(requester, addressee));

-- ---------------------------------------------------------------- multiplayer
create table public.rooms (
  id                   uuid primary key default gen_random_uuid(),
  code                 text not null unique,
  host_id              uuid not null references public.profiles(id) on delete cascade,
  name                 text not null check (char_length(name) between 1 and 40),
  mode                 text not null check (mode in ('group','quick','friend')),
  level_id             text not null references public.education_levels(id),
  subject_id           text references public.subjects(id),
  chapter_id           text references public.chapters(id),
  difficulty           int,
  question_count       int not null check (question_count between 3 and 20),
  seconds_per_question int not null check (seconds_per_question between 5 and 60),
  max_players          int not null default 8 check (max_players between 2 and 20),
  status               text not null default 'lobby' check (status in ('lobby','playing','finished','cancelled')),
  question_ids         text[],
  started_at           timestamptz,
  finished_at          timestamptz,
  created_at           timestamptz not null default now()
);

create table public.room_players (
  room_id     uuid not null references public.rooms(id) on delete cascade,
  student_id  uuid not null references public.profiles(id) on delete cascade,
  username    text not null,
  display_name text not null,
  avatar      jsonb not null,
  ready       boolean not null default false,
  score       int not null default 0,
  correct     int not null default 0,
  answered    int not null default 0,
  left_at     timestamptz,
  joined_at   timestamptz not null default now(),
  primary key (room_id, student_id)
);
create index on public.room_players(student_id);

create table public.room_answers (
  room_id      uuid not null references public.rooms(id) on delete cascade,
  student_id   uuid not null references public.profiles(id) on delete cascade,
  q_index      int not null,
  answer       jsonb,
  correct      boolean not null,
  points       int not null,
  answered_at  timestamptz not null default now(),
  primary key (room_id, student_id, q_index)
);

create table public.matchmaking_queue (
  student_id  uuid primary key references public.profiles(id) on delete cascade,
  level_id    text not null,
  subject_id  text,
  skill       numeric not null default 50,
  created_at  timestamptz not null default now()
);

-- ---------------------------------------------------------------- platform / admin
create table public.feature_flags (
  key      text primary key,
  enabled  boolean not null default true,
  value    jsonb not null default '{}'::jsonb,
  note     text
);

create table public.ai_usage (
  student_id  uuid not null references public.profiles(id) on delete cascade,
  day         date not null,
  requests    int not null default 0,
  tokens      int not null default 0,
  primary key (student_id, day)
);

create table public.error_reports (
  id          bigint generated always as identity primary key,
  user_id     uuid references public.profiles(id) on delete set null,
  message     text not null check (char_length(message) <= 2000),
  context     jsonb not null default '{}'::jsonb,
  created_at  timestamptz not null default now()
);

create table public.content_uploads (
  id            uuid primary key default gen_random_uuid(),
  uploaded_by   uuid not null references public.profiles(id),
  storage_path  text not null,
  level_id      text references public.education_levels(id),
  subject_id    text references public.subjects(id),
  status        text not null default 'uploaded' check (status in ('uploaded','extracted','reviewed','rejected')),
  extracted     jsonb,           -- detected chapter/subchapter outline (proposed, not published)
  note          text,
  created_at    timestamptz not null default now()
);

create table public.username_reports (
  id          bigint generated always as identity primary key,
  reporter    uuid not null references public.profiles(id) on delete cascade,
  reported    uuid not null references public.profiles(id) on delete cascade,
  reason      text not null check (char_length(reason) <= 300),
  resolved    boolean not null default false,
  created_at  timestamptz not null default now()
);

-- ===== supabase/migrations/20261206000002_auth_and_security.sql =====
-- StudyQuest AI — auth wiring, helper predicates, Row Level Security

-- ---------------------------------------------------------------- helper predicates
create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = auth.uid() and role = 'admin');
$$;

create or replace function public.is_guardian_of(p_student uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.guardian_links where guardian_id = auth.uid() and student_id = p_student);
$$;

-- Students who share at least one guardian with p_student (siblings / twins), including p_student.
create or replace function public.family_of(p_student uuid) returns setof uuid
language sql stable security definer set search_path = public as $$
  select p_student
  union
  select gl2.student_id from public.guardian_links gl1
  join public.guardian_links gl2 on gl2.guardian_id = gl1.guardian_id
  where gl1.student_id = p_student;
$$;

create or replace function public.friends_of(p_student uuid) returns setof uuid
language sql stable security definer set search_path = public as $$
  select case when requester = p_student then addressee else requester end
  from public.friendships
  where status = 'accepted' and (requester = p_student or addressee = p_student);
$$;

create or replace function public.random_code(p_len int) returns text
language sql volatile as $$
  -- unambiguous alphabet (no 0/O/1/I)
  select string_agg(substr('ABCDEFGHJKLMNPQRSTUVWXYZ23456789', (floor(random()*32)+1)::int, 1), '')
  from generate_series(1, p_len);
$$;

-- Effective guardian control, falling back to the default for the student's age band.
create or replace function public.social_allowed(p_student uuid, p_feature text) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(
    (sp.guardian_controls ->> p_feature)::boolean,
    case when sp.age_band = 'child' then false else true end)
  from public.student_profiles sp where sp.id = p_student;
$$;

-- ---------------------------------------------------------------- username availability (pre-check only;
-- the unique constraint is the real guarantee)
create or replace function public.username_available(p_username text) returns boolean
language sql stable security definer set search_path = public as $$
  select lower(p_username) ~ '^[a-z0-9_]{3,20}$'
     and not exists (select 1 from public.profiles where username = lower(p_username));
$$;
grant execute on function public.username_available(text) to anon, authenticated;

-- ---------------------------------------------------------------- new auth user → profile
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  meta     jsonb := coalesce(new.raw_user_meta_data, '{}'::jsonb);
  v_role   text  := coalesce(meta->>'role', 'student');
  v_user   text  := lower(coalesce(meta->>'username', ''));
  v_level  text  := coalesce(meta->>'level_id', 'form2');
  v_code   text;
begin
  if v_role not in ('student','guardian') then
    v_role := 'student';                     -- admin can never be self-assigned
  end if;
  if v_user !~ '^[a-z0-9_]{3,20}$' then
    raise exception 'invalid_username';
  end if;

  insert into public.profiles (id, username, display_name, role, avatar)
  values (new.id, v_user,
          left(coalesce(nullif(trim(meta->>'display_name'), ''), v_user), 30),
          v_role,
          coalesce(meta->'avatar', '{"character":"tralalero","color":"#7C3AED"}'::jsonb));

  if v_role = 'student' then
    if not exists (select 1 from public.education_levels where id = v_level) then
      v_level := 'form2';
    end if;
    loop
      v_code := public.random_code(8);
      exit when not exists (select 1 from public.student_profiles where friend_code = v_code);
    end loop;
    insert into public.student_profiles (id, level_id, language, age_band, friend_code)
    values (new.id, v_level,
            case when meta->>'language' = 'en' then 'en' else 'ms' end,
            case when meta->>'age_band' in ('child','teen','adult') then meta->>'age_band' else 'teen' end,
            v_code);
  end if;
  return new;
end $$;

create trigger on_auth_user_created after insert on auth.users
for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------- RLS: enable everywhere
do $$
declare t text;
begin
  for t in select tablename from pg_tables where schemaname = 'public' loop
    execute format('alter table public.%I enable row level security', t);
    -- Start from zero: no direct writes for client roles unless granted below.
    execute format('revoke insert, update, delete, truncate on public.%I from anon, authenticated', t);
    execute format('revoke select on public.%I from anon', t);
  end loop;
end $$;

-- ---------------------------------------------------------------- curriculum (read: published or admin)
create policy levels_read   on public.education_levels for select to authenticated using (true);
create policy subjects_read on public.subjects         for select to authenticated using (true);
create policy refs_read     on public.curriculum_refs  for select to authenticated using (true);
create policy chapters_read on public.chapters for select to authenticated
  using (review_status = 'published' or public.is_admin());
create policy subch_read    on public.subchapters for select to authenticated using (true);
create policy lessons_read  on public.lessons for select to authenticated
  using (review_status = 'published' or public.is_admin());
create policy questions_read on public.questions for select to authenticated
  using (review_status = 'published' or public.is_admin());
-- Keys: only the practice pool is readable (enables instant offline feedback);
-- assessment-pool keys are revealed exclusively by grading functions after submission.
create policy keys_read on public.question_keys for select to authenticated
  using (public.is_admin() or exists (
    select 1 from public.questions q where q.id = question_id and q.pool = 'practice' and q.review_status = 'published'));

-- The welcome screen shows levels/subjects before login.
grant select on public.education_levels, public.subjects to anon;
create policy levels_read_anon   on public.education_levels for select to anon using (true);
create policy subjects_read_anon on public.subjects for select to anon using (true);

-- Admin content management (writes)
do $$
declare t text;
begin
  foreach t in array array['education_levels','subjects','curriculum_refs','chapters','subchapters','lessons',
                           'questions','question_keys','achievements','xp_rules','feature_flags'] loop
    execute format('grant insert, update, delete on public.%I to authenticated', t);
    execute format('create policy %I on public.%I for all to authenticated using (public.is_admin()) with check (public.is_admin())',
                   t || '_admin_write', t);
  end loop;
end $$;

create policy achievements_read on public.achievements for select to authenticated using (true);
create policy xp_rules_read     on public.xp_rules     for select to authenticated using (true);
create policy flags_read        on public.feature_flags for select to authenticated using (true);

-- ---------------------------------------------------------------- profiles
create policy profiles_self on public.profiles for select to authenticated
  using (id = auth.uid() or public.is_guardian_of(id) or public.is_admin()
         or exists (select 1 from public.guardian_links gl where gl.student_id = auth.uid() and gl.guardian_id = profiles.id));
grant update (display_name, avatar) on public.profiles to authenticated;
create policy profiles_update_self on public.profiles for update to authenticated
  using (id = auth.uid()) with check (id = auth.uid());

create policy sp_read on public.student_profiles for select to authenticated
  using (id = auth.uid() or public.is_guardian_of(id) or public.is_admin());
-- Students may edit their own learning preferences, but never friend_code or guardian_controls.
grant update (level_id, stream, language, dlp, subjects, struggles, current_marks, target_marks,
              daily_minutes, preferred_time, onboarded, settings, privacy, exam_date) on public.student_profiles to authenticated;
create policy sp_update_self on public.student_profiles for update to authenticated
  using (id = auth.uid()) with check (id = auth.uid());

create policy gl_read on public.guardian_links for select to authenticated
  using (guardian_id = auth.uid() or student_id = auth.uid() or public.is_admin());

-- ---------------------------------------------------------------- student-owned read-only data
do $$
declare t text;
begin
  foreach t in array array['lesson_progress','chapter_progress','responses','mastery','revision_items','xp_ledger',
                           'daily_activity','study_sessions','student_achievements','assessment_attempts',
                           'study_plans','plan_missions','character_days','character_unlocks','game_scores'] loop
    execute format('create policy %I on public.%I for select to authenticated using (student_id = auth.uid() or public.is_guardian_of(student_id) or public.is_admin())',
                   t || '_read', t);
  end loop;
end $$;

-- Hide assessment question lists while an attempt is open is unnecessary (ids only), but results
-- contain keys: they are only written after submission by submit_assessment().

-- ---------------------------------------------------------------- student-owned editable data
do $$
declare t text;
begin
  foreach t in array array['bookmarks','notes','flashcards'] loop
    execute format('grant insert, update, delete on public.%I to authenticated', t);
    execute format('create policy %I on public.%I for all to authenticated using (student_id = auth.uid()) with check (student_id = auth.uid())',
                   t || '_own', t);
    execute format('create policy %I on public.%I for select to authenticated using (public.is_guardian_of(student_id))',
                   t || '_guardian', t);
  end loop;
end $$;

create policy notif_read on public.notifications for select to authenticated using (user_id = auth.uid());
grant update (read_at) on public.notifications to authenticated;
create policy notif_update on public.notifications for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- ---------------------------------------------------------------- social
create policy friendships_read on public.friendships for select to authenticated
  using (requester = auth.uid() or addressee = auth.uid() or public.is_admin());

-- ---------------------------------------------------------------- multiplayer (members can read; writes via RPC)
create or replace function public.is_room_member(p_room uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.room_players where room_id = p_room and student_id = auth.uid());
$$;
create policy rooms_read on public.rooms for select to authenticated
  using (public.is_room_member(id) or host_id = auth.uid() or public.is_admin());
create policy rp_read on public.room_players for select to authenticated
  using (public.is_room_member(room_id) or public.is_admin());
create policy ra_read on public.room_answers for select to authenticated
  using (student_id = auth.uid()
         or (public.is_room_member(room_id) and exists (select 1 from public.rooms r where r.id = room_id and r.status = 'finished')));
create policy mq_read on public.matchmaking_queue for select to authenticated using (student_id = auth.uid());

-- ---------------------------------------------------------------- platform
create policy ai_usage_read on public.ai_usage for select to authenticated using (student_id = auth.uid() or public.is_admin());
grant insert on public.error_reports to authenticated;
create policy err_insert on public.error_reports for insert to authenticated with check (user_id = auth.uid());
create policy err_admin on public.error_reports for select to authenticated using (public.is_admin());
create policy uploads_admin on public.content_uploads for all to authenticated using (public.is_admin()) with check (public.is_admin());
grant insert, update, delete on public.content_uploads to authenticated;
grant insert on public.username_reports to authenticated;
create policy ur_insert on public.username_reports for insert to authenticated with check (reporter = auth.uid());
create policy ur_admin on public.username_reports for all to authenticated using (public.is_admin()) with check (public.is_admin());
grant update on public.username_reports to authenticated;

-- ---------------------------------------------------------------- realtime
alter publication supabase_realtime add table public.rooms, public.room_players, public.notifications;

-- ---------------------------------------------------------------- storage bucket for admin textbook uploads
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('curriculum-uploads', 'curriculum-uploads', false, 52428800, array['application/pdf'])
on conflict (id) do nothing;
create policy "admins manage curriculum uploads" on storage.objects for all to authenticated
  using (bucket_id = 'curriculum-uploads' and public.is_admin())
  with check (bucket_id = 'curriculum-uploads' and public.is_admin());

-- ===== supabase/migrations/20261206000003_learning_engine.sql =====
-- StudyQuest AI — authoritative learning engine (grading, XP, mastery, revision, assessments,
-- missions, achievements, leaderboards, friends, guardians). All functions run as SECURITY DEFINER
-- and derive the acting student from auth.uid(); clients cannot pass someone else's id.

-- ---------------------------------------------------------------- time & identity helpers
create or replace function public.today_my() returns date
language sql stable as $$ select (now() at time zone 'Asia/Kuala_Lumpur')::date $$;

create or replace function public.day_start_my(d date) returns timestamptz
language sql immutable as $$ select (d::timestamp at time zone 'Asia/Kuala_Lumpur') $$;

create or replace function public.require_student() returns uuid
language plpgsql stable security definer set search_path = public as $$
declare v uuid := auth.uid();
begin
  if v is null then raise exception 'not_authenticated'; end if;
  if not exists (select 1 from public.student_profiles where id = v) then raise exception 'students_only'; end if;
  return v;
end $$;

-- ---------------------------------------------------------------- grading
create or replace function public.norm_text(t text) returns text
language sql immutable as $$
  select regexp_replace(regexp_replace(lower(trim(coalesce(t,''))), '\s+', ' ', 'g'), '[\.!]+$', '')
$$;

create or replace function public.grade_answer(p_type text, p_key jsonb, p_answer jsonb) returns boolean
language plpgsql immutable as $$
begin
  if p_answer is null or p_answer = 'null'::jsonb then return false; end if;
  case p_type
    when 'mcq' then return (p_answer->>'choice')::int = (p_key->>'correct')::int;
    when 'tf'  then return (p_answer->>'value')::boolean = (p_key->>'correct')::boolean;
    when 'fill', 'short' then
      return exists (select 1 from jsonb_array_elements_text(p_key->'accept') a
                     where public.norm_text(a) = public.norm_text(p_answer->>'text'));
    when 'numeric' then
      return abs(replace(p_answer->>'value', ',', '.')::numeric - (p_key->>'value')::numeric)
             <= coalesce((p_key->>'tolerance')::numeric, 0);
    when 'order' then return (p_answer->'order') = (p_key->'order');
    when 'match' then return (p_answer->'pairs') = (p_key->'pairs');
    else return false;
  end case;
exception when others then
  return false;   -- malformed answer = incorrect, never an error
end $$;

-- ---------------------------------------------------------------- XP
create or replace function public.award_xp(p_student uuid, p_rule text, p_ref text, p_dedupe text, p_override int default null)
returns int language plpgsql security definer set search_path = public as $$
declare v_amt int; v_id bigint;
begin
  v_amt := coalesce(p_override, (select amount from public.xp_rules where key = p_rule), 0);
  if v_amt <= 0 then return 0; end if;
  insert into public.xp_ledger (student_id, amount, reason, ref, dedupe_key)
  values (p_student, v_amt, p_rule, p_ref, p_dedupe)
  on conflict (student_id, dedupe_key) do nothing
  returning id into v_id;
  if v_id is null then return 0; end if;
  insert into public.daily_activity (student_id, day, xp) values (p_student, public.today_my(), v_amt)
  on conflict (student_id, day) do update set xp = daily_activity.xp + excluded.xp;
  return v_amt;
end $$;
revoke execute on function public.award_xp(uuid, text, text, text, int) from public, anon, authenticated;

create or replace function public.xp_total(p_student uuid) returns int
language sql stable security definer set search_path = public as $$
  select coalesce(sum(amount), 0)::int from public.xp_ledger where student_id = p_student;
$$;

-- Level curve: level n needs 50*n*(n-1) XP (L2=100, L3=300, L4=600 ...)
create or replace function public.level_for_xp(p_xp int) returns int
language sql immutable as $$ select floor((1 + sqrt(1 + 4.0 * p_xp / 50.0)) / 2)::int $$;

create or replace function public.current_streak(p_student uuid) returns int
language plpgsql stable security definer set search_path = public as $$
declare d date := public.today_my(); n int := 0;
begin
  if not exists (select 1 from public.daily_activity where student_id = p_student and day = d and (xp > 0 or questions > 0)) then
    d := d - 1;      -- today not started yet: streak still alive from yesterday
  end if;
  while exists (select 1 from public.daily_activity where student_id = p_student and day = d and (xp > 0 or questions > 0)) loop
    n := n + 1; d := d - 1;
  end loop;
  return n;
end $$;

-- ---------------------------------------------------------------- mastery & revision
create or replace function public.update_mastery(p_student uuid, p_sub text, p_correct boolean, p_weight numeric)
returns void language plpgsql security definer set search_path = public as $$
begin
  if p_sub is null then return; end if;
  insert into public.mastery (student_id, subchapter_id, score, attempts, correct)
  values (p_student, p_sub, case when p_correct then 100 * p_weight else 0 end, 1, case when p_correct then 1 else 0 end)
  on conflict (student_id, subchapter_id) do update set
    score    = round(mastery.score * (1 - p_weight) + (case when p_correct then 100 else 0 end) * p_weight, 1),
    attempts = mastery.attempts + 1,
    correct  = mastery.correct + case when p_correct then 1 else 0 end,
    updated_at = now();
end $$;

-- Ladder of intervals (days): 1, 3, 7, 14, 30. Correct → climb; wrong → back to step 0.
create or replace function public.update_revision(p_student uuid, p_q public.questions, p_correct boolean, p_track_new boolean)
returns void language plpgsql security definer set search_path = public as $$
declare ladder int[] := array[1,3,7,14,30]; r public.revision_items;
begin
  select * into r from public.revision_items where student_id = p_student and concept = p_q.concept;
  if not found then
    if p_correct and not p_track_new then return; end if;
    insert into public.revision_items (student_id, concept, chapter_id, subchapter_id, last_question, step, due_at, lapses, successes)
    values (p_student, p_q.concept, p_q.chapter_id, p_q.subchapter_id, p_q.id,
            case when p_correct then 1 else 0 end,
            now() + make_interval(days => case when p_correct then 3 else 1 end),
            case when p_correct then 0 else 1 end, case when p_correct then 1 else 0 end);
    return;
  end if;
  if p_correct then
    update public.revision_items set
      step = least(r.step + 1, 5),
      due_at = now() + make_interval(days => case when r.step + 1 >= 5 then 60 else ladder[r.step + 2] end),
      successes = r.successes + 1, last_question = p_q.id, updated_at = now()
    where student_id = p_student and concept = p_q.concept;
  else
    update public.revision_items set step = 0, due_at = now() + interval '1 day',
      lapses = r.lapses + 1, last_question = p_q.id, updated_at = now()
    where student_id = p_student and concept = p_q.concept;
  end if;
end $$;

-- ---------------------------------------------------------------- achievements
create or replace function public.check_achievements(p_student uuid) returns setof text
language plpgsql security definer set search_path = public as $$
declare a record; ok boolean; v_new text[] := '{}';
begin
  for a in select * from public.achievements where id not in
           (select achievement_id from public.student_achievements where student_id = p_student) loop
    ok := case a.id
      when 'first_correct'   then exists (select 1 from public.responses where student_id = p_student and correct)
      when 'first_lesson'    then exists (select 1 from public.lesson_progress where student_id = p_student and completed_at is not null)
      when 'chapter_master'  then exists (select 1 from public.chapter_progress where student_id = p_student and mastered_at is not null)
      when 'perfect_score'   then exists (select 1 from public.assessment_attempts where student_id = p_student and submitted_at is not null and max_score > 0 and score = max_score)
      when 'quiz_10'         then (select count(*) from public.assessment_attempts where student_id = p_student and submitted_at is not null) >= 10
      when 'streak_3'        then public.current_streak(p_student) >= 3
      when 'streak_7'        then public.current_streak(p_student) >= 7
      when 'revision_hero'   then (select count(*) from public.responses where student_id = p_student and context = 'revision' and correct) >= 10
      when 'mock_ready'      then exists (select 1 from public.assessment_attempts where student_id = p_student and kind = 'mock' and submitted_at is not null)
      when 'first_friend'    then exists (select 1 from public.friendships where status = 'accepted' and (requester = p_student or addressee = p_student))
      when 'first_battle'    then exists (select 1 from public.room_players rp join public.rooms r on r.id = rp.room_id where rp.student_id = p_student and r.status = 'finished')
      when 'hundred_answers' then (select count(*) from public.responses where student_id = p_student) >= 100
      when 'brave_asker'     then exists (select 1 from public.responses where student_id = p_student and context = 'idk_followup' and correct)
      else false end;
    if ok then
      insert into public.student_achievements (student_id, achievement_id) values (p_student, a.id) on conflict do nothing;
      perform public.award_xp(p_student, 'achievement', a.id, 'ach:' || a.id, a.xp);
      insert into public.notifications (user_id, kind, payload)
      values (p_student, 'achievement', jsonb_build_object('id', a.id, 'title', a.title, 'icon', a.icon));
      v_new := v_new || a.id;
    end if;
  end loop;
  return query select unnest(v_new);
end $$;
revoke execute on function public.check_achievements(uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------- practice answers
create or replace function public.record_answer(
  p_question text, p_answer jsonb, p_context text default 'practice',
  p_used_hint boolean default false, p_idk boolean default false, p_client_event uuid default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_student uuid := public.require_student();
  q public.questions; k jsonb; v_correct boolean; v_xp int := 0; v_cap int; v_today_practice int;
  v_prev public.responses; v_new_ach text[];
begin
  if p_context not in ('practice','checkpoint','revision','idk_followup','diagnostic') then
    raise exception 'invalid_context';
  end if;
  select * into q from public.questions where id = p_question and review_status = 'published';
  if not found then raise exception 'question_not_found'; end if;
  if q.pool <> 'practice' then raise exception 'assessment_questions_use_submit_assessment'; end if;
  select answer into k from public.question_keys where question_id = q.id;

  -- Offline replay protection: the same client event is only ever counted once.
  if p_client_event is not null then
    select * into v_prev from public.responses where student_id = v_student and client_event_id = p_client_event;
    if found then
      return jsonb_build_object('correct', v_prev.correct, 'key', k, 'explanation', q.explanation, 'xp', 0, 'duplicate', true);
    end if;
  end if;

  v_correct := public.grade_answer(q.type, k, p_answer) and not p_idk;
  insert into public.responses (student_id, question_id, context, answer, correct, used_hint, idk, client_event_id)
  values (v_student, q.id, p_context, p_answer, v_correct, p_used_hint, p_idk, p_client_event);

  perform public.update_mastery(v_student, q.subchapter_id, v_correct, case when p_used_hint then 0.15 else 0.25 end);
  perform public.update_revision(v_student, q, v_correct, false);

  insert into public.daily_activity (student_id, day, questions, correct)
  values (v_student, public.today_my(), 1, case when v_correct then 1 else 0 end)
  on conflict (student_id, day) do update set questions = daily_activity.questions + 1,
    correct = daily_activity.correct + excluded.correct;

  if v_correct then
    if p_context = 'revision' then
      v_xp := public.award_xp(v_student, 'revision_success', q.concept, 'rev:' || q.concept || ':' || public.today_my());
    else
      -- Anti-farming: XP once per question per ISO week, and a daily practice cap.
      v_cap := coalesce((select amount from public.xp_rules where key = 'practice_daily_cap'), 300);
      select coalesce(sum(amount), 0) into v_today_practice from public.xp_ledger
       where student_id = v_student and reason = 'practice_correct' and created_at >= public.day_start_my(public.today_my());
      if v_today_practice < v_cap then
        v_xp := public.award_xp(v_student, 'practice_correct', q.id,
                 'q:' || q.id || ':' || to_char(now() at time zone 'Asia/Kuala_Lumpur', 'IYYY-IW'),
                 case when p_used_hint then 5 else null end);
      end if;
    end if;
  end if;

  update public.student_profiles set last_active_at = now() where id = v_student;
  select array_agg(x) into v_new_ach from public.check_achievements(v_student) x;
  return jsonb_build_object('correct', v_correct, 'key', k, 'explanation', q.explanation,
                            'xp', v_xp, 'duplicate', false, 'achievements', coalesce(to_jsonb(v_new_ach), '[]'::jsonb));
end $$;

-- ---------------------------------------------------------------- lesson progress
create or replace function public.save_lesson_position(p_sub text, p_card int) returns void
language plpgsql security definer set search_path = public as $$
declare v_student uuid := public.require_student(); v_ch text;
begin
  select chapter_id into v_ch from public.subchapters where id = p_sub;
  if v_ch is null then raise exception 'subchapter_not_found'; end if;
  insert into public.lesson_progress (student_id, subchapter_id, card_index) values (v_student, p_sub, greatest(p_card, 0))
  on conflict (student_id, subchapter_id) do update set card_index = excluded.card_index, updated_at = now();
  insert into public.chapter_progress (student_id, chapter_id, stage) values (v_student, v_ch, p_sub)
  on conflict (student_id, chapter_id) do update set stage = excluded.stage, updated_at = now();
  update public.student_profiles set last_active_at = now() where id = v_student;
end $$;

create or replace function public.complete_subchapter(p_sub text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_student uuid := public.require_student(); v_xp int; v_ch text;
begin
  select chapter_id into v_ch from public.subchapters where id = p_sub;
  if not exists (select 1 from public.lessons where subchapter_id = p_sub and review_status = 'published') then
    raise exception 'no_lesson_for_subchapter';
  end if;
  insert into public.lesson_progress (student_id, subchapter_id, completed_at) values (v_student, p_sub, now())
  on conflict (student_id, subchapter_id) do update set completed_at = coalesce(lesson_progress.completed_at, now()), updated_at = now();
  v_xp := public.award_xp(v_student, 'subchapter_complete', p_sub, 'sub:' || p_sub);
  perform public.check_achievements(v_student);
  return jsonb_build_object('xp', v_xp, 'chapter_id', v_ch);
end $$;

create or replace function public.complete_chapter_stage(p_chapter text, p_stage text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_student uuid := public.require_student(); v_xp int := 0; v_missing int; v_n int;
begin
  if p_stage not in ('intro','recap','practice') then raise exception 'invalid_stage'; end if;
  if not exists (select 1 from public.chapters where id = p_chapter) then raise exception 'chapter_not_found'; end if;
  insert into public.chapter_progress (student_id, chapter_id, stage) values (v_student, p_chapter, p_stage)
  on conflict (student_id, chapter_id) do update set stage = excluded.stage, updated_at = now();

  if p_stage = 'intro' then
    update public.chapter_progress set intro_done_at = coalesce(intro_done_at, now()) where student_id = v_student and chapter_id = p_chapter;
  elsif p_stage = 'recap' then
    select count(*) into v_missing from public.subchapters s
     where s.chapter_id = p_chapter
       and exists (select 1 from public.lessons l where l.subchapter_id = s.id and l.review_status = 'published')
       and not exists (select 1 from public.lesson_progress lp where lp.subchapter_id = s.id and lp.student_id = v_student and lp.completed_at is not null);
    if v_missing > 0 then raise exception 'finish_all_subchapters_first'; end if;
    update public.chapter_progress set recap_done_at = coalesce(recap_done_at, now()) where student_id = v_student and chapter_id = p_chapter;
    v_xp := public.award_xp(v_student, 'lesson_complete', p_chapter, 'lesson:' || p_chapter);
  else
    select count(*) into v_n from public.responses r join public.questions q on q.id = r.question_id
     where r.student_id = v_student and q.chapter_id = p_chapter and r.context = 'practice';
    if v_n < 5 then raise exception 'answer_at_least_5_practice_questions'; end if;
    update public.chapter_progress set practice_done_at = coalesce(practice_done_at, now()) where student_id = v_student and chapter_id = p_chapter;
  end if;
  return jsonb_build_object('xp', v_xp);
end $$;

-- ---------------------------------------------------------------- assessments & mock exams
create or replace function public.start_assessment(p_kind text, p_subject text, p_chapter text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_student uuid := public.require_student();
  v_n int; v_ids text[]; v_attempt uuid; v_limit int; v_qs jsonb;
begin
  v_n := case p_kind when 'quick' then 5 when 'standard' then 12 when 'comprehensive' then 25
                     when 'mock' then 30 when 'diagnostic' then 10 else null end;
  if v_n is null then raise exception 'invalid_kind'; end if;
  if p_kind in ('quick','standard','comprehensive') and p_chapter is null then raise exception 'chapter_required'; end if;

  -- Mix difficulties: shuffle within the pool, then interleave by difficulty bands.
  select array_agg(id order by rn) into v_ids from (
    select id, row_number() over (order by band, r) rn from (
      select id, random() r, row_number() over (partition by difficulty order by random()) band
      from public.questions
      where pool = 'assessment' and review_status = 'published' and subject_id = p_subject
        and (p_chapter is null or chapter_id = p_chapter)
    ) banded
  ) s where rn <= v_n;

  if v_ids is null or array_length(v_ids, 1) < 3 then raise exception 'not_enough_questions'; end if;

  v_limit := case p_kind when 'diagnostic' then null else array_length(v_ids, 1) * case when p_kind = 'mock' then 90 else 75 end end;
  insert into public.assessment_attempts (student_id, kind, subject_id, chapter_id, question_ids, time_limit_s)
  values (v_student, p_kind, p_subject, p_chapter, v_ids, v_limit) returning id into v_attempt;

  select jsonb_agg(jsonb_build_object('id', q.id, 'type', q.type, 'prompt', q.prompt, 'marks', q.marks,
                                      'difficulty', q.difficulty, 'chapter_id', q.chapter_id) order by array_position(v_ids, q.id))
    into v_qs from public.questions q where q.id = any(v_ids);

  return jsonb_build_object('attempt_id', v_attempt, 'time_limit_s', v_limit, 'server_now', now(), 'questions', v_qs);
end $$;

create or replace function public.submit_assessment(p_attempt uuid, p_answers jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_student uuid := public.require_student();
  a public.assessment_attempts; q public.questions; k jsonb; v_ans jsonb; v_ok boolean;
  v_score numeric := 0; v_max numeric := 0; v_items jsonb := '[]'::jsonb; v_pct numeric; v_xp int := 0;
  v_ctx text; v_late boolean;
begin
  select * into a from public.assessment_attempts where id = p_attempt for update;
  if not found or a.student_id <> v_student then raise exception 'attempt_not_found'; end if;
  if a.submitted_at is not null then return a.results; end if;   -- duplicate submission → same result

  v_late := a.time_limit_s is not null and now() > a.started_at + make_interval(secs => a.time_limit_s + 60);
  v_ctx := case a.kind when 'mock' then 'mock' when 'diagnostic' then 'diagnostic' else 'assessment' end;

  for q in select * from public.questions where id = any(a.question_ids) order by array_position(a.question_ids, id) loop
    select answer into k from public.question_keys where question_id = q.id;
    v_ans := p_answers -> q.id;
    v_ok := v_ans is not null and public.grade_answer(q.type, k, v_ans);
    v_max := v_max + q.marks;
    if v_ok then v_score := v_score + q.marks; end if;
    insert into public.responses (student_id, question_id, context, answer, correct, attempt_id)
    values (v_student, q.id, v_ctx, v_ans, v_ok, a.id);
    perform public.update_mastery(v_student, q.subchapter_id, v_ok, 0.35);
    perform public.update_revision(v_student, q, v_ok, true);
    v_items := v_items || jsonb_build_object('id', q.id, 'type', q.type, 'prompt', q.prompt, 'given', v_ans,
               'key', k, 'correct', v_ok, 'marks', q.marks, 'explanation', q.explanation,
               'concept', q.concept, 'subchapter_id', q.subchapter_id, 'chapter_id', q.chapter_id);
  end loop;

  v_pct := case when v_max > 0 then round(100 * v_score / v_max, 1) else 0 end;

  insert into public.daily_activity (student_id, day, questions, correct)
  values (v_student, public.today_my(), array_length(a.question_ids, 1), 0)
  on conflict (student_id, day) do update set questions = daily_activity.questions + excluded.questions;
  update public.daily_activity set correct = correct + (select count(*) from jsonb_array_elements(v_items) e where (e->>'correct')::boolean)
   where student_id = v_student and day = public.today_my();

  if a.chapter_id is not null then
    insert into public.chapter_progress (student_id, chapter_id, stage, best_assessment) values (v_student, a.chapter_id, 'review', v_pct)
    on conflict (student_id, chapter_id) do update set stage = 'review',
      best_assessment = greatest(coalesce(chapter_progress.best_assessment, 0), v_pct), updated_at = now();
    if jsonb_path_exists(p_answers, '$.*') then
      v_xp := v_xp + public.award_xp(v_student, 'assessment_complete', a.chapter_id, 'assess:' || a.chapter_id || ':' || public.today_my());
    end if;
    if v_pct >= 80 and a.kind in ('standard','comprehensive') then
      update public.chapter_progress set mastered_at = coalesce(mastered_at, now()) where student_id = v_student and chapter_id = a.chapter_id;
      v_xp := v_xp + public.award_xp(v_student, 'chapter_mastered', a.chapter_id, 'master:' || a.chapter_id);
    end if;
  elsif a.kind = 'mock' and jsonb_path_exists(p_answers, '$.*') then
    v_xp := v_xp + public.award_xp(v_student, 'mock_complete', a.subject_id, 'mock:' || a.subject_id || ':' || public.today_my());
  end if;

  update public.assessment_attempts set submitted_at = now(), score = v_score, max_score = v_max,
    results = jsonb_build_object('attempt_id', a.id, 'kind', a.kind, 'score', v_score, 'max_score', v_max, 'percent', v_pct,
                                 'late', v_late, 'xp', v_xp, 'items', v_items)
  where id = a.id returning results into v_items;
  perform public.check_achievements(v_student);
  update public.student_profiles set last_active_at = now() where id = v_student;
  return v_items;
end $$;

-- ---------------------------------------------------------------- smart revision
create or replace function public.revision_queue(p_limit int default 10, p_include_upcoming boolean default false)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_student uuid := public.require_student();
begin
  return coalesce((
    select jsonb_agg(row_to_json(x)::jsonb order by x.due_at) from (
      select r.concept, r.chapter_id, r.subchapter_id, r.due_at, r.step, r.lapses,
        -- an *equivalent* question: same concept, preferably not the one seen last time
        (select q.id from public.questions q
          where q.concept = r.concept and q.pool = 'practice' and q.review_status = 'published'
          order by (q.id = r.last_question), random() limit 1) as question_id
      from public.revision_items r
      where r.student_id = v_student and (p_include_upcoming or r.due_at <= now())
      order by r.due_at limit p_limit
    ) x where x.question_id is not null), '[]'::jsonb);
end $$;

-- ---------------------------------------------------------------- characters
create or replace function public.character_of_the_day() returns text
language plpgsql security definer set search_path = public as $$
declare v_student uuid := public.require_student(); v_char text; v_recent text[];
begin
  select character_id into v_char from public.character_days where student_id = v_student and day = public.today_my();
  if found then return v_char; end if;
  select array_agg(character_id) into v_recent from public.character_days
   where student_id = v_student and day >= public.today_my() - 2;
  select c into v_char from unnest(array['tungtung','tralalero','cappuccina','bombardiro','chimpanzini','patapim']) c
   where c <> all(coalesce(v_recent, '{}')) order by random() limit 1;
  insert into public.character_days (student_id, day, character_id) values (v_student, public.today_my(), v_char)
  on conflict do nothing;
  select character_id into v_char from public.character_days where student_id = v_student and day = public.today_my();
  return v_char;
end $$;

-- ---------------------------------------------------------------- study time & games
create or replace function public.log_study_time(p_minutes int, p_subject text default null) returns void
language plpgsql security definer set search_path = public as $$
declare v_student uuid := public.require_student(); v_recent int;
begin
  if p_minutes < 1 or p_minutes > 30 then raise exception 'invalid_minutes'; end if;
  -- cannot report more minutes than wall-clock time allows
  select coalesce(sum(minutes), 0) into v_recent from public.study_sessions
   where student_id = v_student and created_at > now() - interval '30 minutes';
  if v_recent + p_minutes > 31 then return; end if;
  insert into public.study_sessions (student_id, subject_id, minutes) values (v_student, p_subject, p_minutes);
  insert into public.daily_activity (student_id, day, minutes) values (v_student, public.today_my(), p_minutes)
  on conflict (student_id, day) do update set minutes = least(daily_activity.minutes + excluded.minutes, 600);
end $$;

create or replace function public.submit_game_score(p_game text, p_subject text, p_score int, p_max int) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_student uuid := public.require_student(); v_xp int := 0; v_best int;
begin
  if p_max < 1 or p_max > 1000 or p_score < 0 or p_score > p_max then raise exception 'invalid_score'; end if;
  select max(score) into v_best from public.game_scores where student_id = v_student and game_id = p_game;
  insert into public.game_scores (student_id, game_id, subject_id, score, max_score) values (v_student, p_game, p_subject, p_score, p_max);
  if p_score > 0 then
    v_xp := public.award_xp(v_student, 'game_complete', p_game, 'game:' || p_game || ':' || public.today_my());
  end if;
  return jsonb_build_object('xp', v_xp, 'personal_best', p_score > coalesce(v_best, -1), 'previous_best', v_best);
end $$;

-- ---------------------------------------------------------------- study plan & missions
create or replace function public.save_study_plan(p_inputs jsonb, p_missions jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_student uuid := public.require_student(); v_plan uuid; m jsonb; v_level text; v_start date := public.today_my();
begin
  select level_id into v_level from public.student_profiles where id = v_student;
  if jsonb_array_length(p_missions) > 200 then raise exception 'too_many_missions'; end if;
  update public.study_plans set active = false where student_id = v_student and active;
  insert into public.study_plans (student_id, start_date, inputs) values (v_student, v_start, coalesce(p_inputs, '{}')) returning id into v_plan;
  for m in select * from jsonb_array_elements(p_missions) loop
    if (m->>'chapter_id') is not null and not exists (
        select 1 from public.chapters c join public.subjects s on s.id = c.subject_id
        where c.id = m->>'chapter_id' and s.level_id = v_level) then
      raise exception 'mission_chapter_outside_level';
    end if;
    insert into public.plan_missions (plan_id, student_id, day_index, date, kind, subject_id, chapter_id, title, est_minutes)
    values (v_plan, v_student, (m->>'day')::int, v_start + ((m->>'day')::int - 1), m->>'kind',
            nullif(m->>'subject_id', ''), nullif(m->>'chapter_id', ''), left(m->>'title', 120),
            least(greatest(coalesce((m->>'minutes')::int, 10), 3), 120));
  end loop;
  return v_plan;
end $$;

create or replace function public.complete_mission(p_mission uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_student uuid := public.require_student(); m public.plan_missions; v_since timestamptz; ok boolean;
  v_xp int := 0; v_left int;
begin
  select * into m from public.plan_missions where id = p_mission and student_id = v_student for update;
  if not found then raise exception 'mission_not_found'; end if;
  if m.status = 'done' then return jsonb_build_object('done', true, 'xp', 0); end if;
  if m.date > public.today_my() then raise exception 'mission_not_today'; end if;
  v_since := public.day_start_my(m.date);

  -- Missions complete only on real evidence of the activity.
  ok := case m.kind
    when 'learn' then exists (select 1 from public.lesson_progress lp join public.subchapters s on s.id = lp.subchapter_id
                              where lp.student_id = v_student and s.chapter_id = m.chapter_id and lp.completed_at >= v_since)
    when 'practice' then (select count(*) from public.responses r join public.questions q on q.id = r.question_id
                          where r.student_id = v_student and r.created_at >= v_since and r.context in ('practice','checkpoint')
                            and (m.chapter_id is null or q.chapter_id = m.chapter_id)
                            and (m.subject_id is null or q.subject_id = m.subject_id)) >= 5
    when 'assess' then exists (select 1 from public.assessment_attempts where student_id = v_student and submitted_at >= v_since
                               and (m.chapter_id is null or chapter_id = m.chapter_id) and kind in ('quick','standard','comprehensive'))
    when 'revise' then (select count(*) from public.responses where student_id = v_student and context = 'revision' and created_at >= v_since) >= 3
    when 'mock' then exists (select 1 from public.assessment_attempts where student_id = v_student and kind = 'mock' and submitted_at >= v_since
                             and (m.subject_id is null or subject_id = m.subject_id))
    when 'diagnostic' then exists (select 1 from public.assessment_attempts where student_id = v_student and kind = 'diagnostic' and submitted_at is not null)
    when 'game' then exists (select 1 from public.game_scores where student_id = v_student and created_at >= v_since)
    when 'report' then true
    else false end;
  if not ok then return jsonb_build_object('done', false, 'reason', 'activity_not_found'); end if;

  update public.plan_missions set status = 'done', completed_at = now() where id = m.id;
  select count(*) into v_left from public.plan_missions
   where student_id = v_student and plan_id = m.plan_id and date = public.today_my() and status <> 'done';
  if v_left = 0 and m.date = public.today_my() then
    v_xp := public.award_xp(v_student, 'daily_missions', public.today_my()::text, 'missions:' || public.today_my());
  end if;
  return jsonb_build_object('done', true, 'xp', v_xp, 'all_done_today', v_left = 0);
end $$;

create or replace function public.reschedule_mission(p_mission uuid, p_date date) returns void
language plpgsql security definer set search_path = public as $$
declare v_student uuid := public.require_student();
begin
  if p_date < public.today_my() or p_date > public.today_my() + 45 then raise exception 'invalid_date'; end if;
  update public.plan_missions set date = p_date, status = 'pending'
   where id = p_mission and student_id = v_student and status <> 'done';
  if not found then raise exception 'mission_not_found'; end if;
end $$;

-- ---------------------------------------------------------------- dashboard (one round-trip for slow phones)
create or replace function public.dashboard_summary() returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_student uuid := public.require_student(); v_xp int; v_level text;
begin
  select level_id into v_level from public.student_profiles where id = v_student;
  v_xp := public.xp_total(v_student);
  return jsonb_build_object(
    'xp', v_xp,
    'level', public.level_for_xp(v_xp),
    'level_floor', 50 * public.level_for_xp(v_xp) * (public.level_for_xp(v_xp) - 1),
    'level_next', 50 * (public.level_for_xp(v_xp) + 1) * public.level_for_xp(v_xp),
    'streak', public.current_streak(v_student),
    'character', public.character_of_the_day(),
    'today', (select to_jsonb(d) from public.daily_activity d where student_id = v_student and day = public.today_my()),
    'week', (select coalesce(jsonb_agg(jsonb_build_object('day', g::date, 'xp', coalesce(d.xp,0), 'minutes', coalesce(d.minutes,0),
                     'questions', coalesce(d.questions,0), 'correct', coalesce(d.correct,0)) order by g), '[]')
             from generate_series(public.today_my() - 6, public.today_my(), interval '1 day') g
             left join public.daily_activity d on d.student_id = v_student and d.day = g::date),
    'revision_due', (select count(*) from public.revision_items where student_id = v_student and due_at <= now()),
    'subject_mastery', (select coalesce(jsonb_object_agg(subject_id, avg_score), '{}') from (
        select c.subject_id, round(avg(m.score), 0) avg_score from public.mastery m
        join public.subchapters s on s.id = m.subchapter_id join public.chapters c on c.id = s.chapter_id
        where m.student_id = v_student group by c.subject_id) t),
    'weak_topics', (select coalesce(jsonb_agg(t), '[]') from (
        select m.subchapter_id, s.title_ms, s.title_en, c.subject_id, c.id chapter_id, m.score from public.mastery m
        join public.subchapters s on s.id = m.subchapter_id join public.chapters c on c.id = s.chapter_id
        where m.student_id = v_student and m.attempts >= 2 and m.score < 60 order by m.score limit 5) t),
    'continue', (select to_jsonb(t) from (
        select lp.subchapter_id, lp.card_index, s.title_ms, s.title_en, s.chapter_id, c.subject_id
        from public.lesson_progress lp join public.subchapters s on s.id = lp.subchapter_id join public.chapters c on c.id = s.chapter_id
        where lp.student_id = v_student and lp.completed_at is null order by lp.updated_at desc limit 1) t),
    'missions', (select coalesce(jsonb_agg(to_jsonb(pm) order by pm.status desc, pm.est_minutes), '[]') from public.plan_missions pm
                 join public.study_plans sp on sp.id = pm.plan_id and sp.active
                 where pm.student_id = v_student and pm.date = public.today_my()),
    'missed_missions', (select count(*) from public.plan_missions pm join public.study_plans sp on sp.id = pm.plan_id and sp.active
                        where pm.student_id = v_student and pm.date < public.today_my() and pm.status = 'pending'),
    'recent_achievements', (select coalesce(jsonb_agg(t), '[]') from (
        select a.id, a.title, a.icon, sa.earned_at from public.student_achievements sa join public.achievements a on a.id = sa.achievement_id
        where sa.student_id = v_student order by sa.earned_at desc limit 3) t),
    'pending_friend_requests', (select count(*) from public.friendships where addressee = v_student and status = 'pending'),
    'has_diagnostic', exists (select 1 from public.assessment_attempts where student_id = v_student and kind = 'diagnostic' and submitted_at is not null)
  );
end $$;

-- ---------------------------------------------------------------- leaderboards
create or replace function public.lb_values(p_ids uuid[], p_from timestamptz, p_to timestamptz)
returns table (student_id uuid, xp int, quizzes int, unique_correct int, accuracy numeric, chapters int,
               active_days int, exam numeric, improvement numeric, learning int)
language sql stable security definer set search_path = public as $$
  with ids as (select unnest(p_ids) id),
  x as (select l.student_id, sum(amount)::int xp from public.xp_ledger l where l.student_id = any(p_ids) and l.created_at >= p_from and l.created_at < p_to group by 1),
  q as (select a.student_id, count(*)::int n, avg(case when a.kind = 'mock' and a.max_score > 0 then 100*a.score/a.max_score end) exam
        from public.assessment_attempts a where a.student_id = any(p_ids) and a.submitted_at >= p_from and a.submitted_at < p_to group by 1),
  r as (select r.student_id, count(distinct r.question_id) filter (where r.correct)::int uc,
               round(100.0 * count(*) filter (where r.correct) / nullif(count(*),0), 1) acc
        from public.responses r where r.student_id = any(p_ids) and r.created_at >= p_from and r.created_at < p_to group by 1),
  c as (select cp.student_id, count(*)::int n from public.chapter_progress cp where cp.student_id = any(p_ids)
          and coalesce(cp.recap_done_at, cp.updated_at) >= p_from and coalesce(cp.recap_done_at, cp.updated_at) < p_to
          and (cp.recap_done_at is not null or cp.best_assessment is not null) group by 1),
  d as (select da.student_id, count(*)::int n from public.daily_activity da where da.student_id = any(p_ids)
          and public.day_start_my(da.day) >= p_from and public.day_start_my(da.day) < p_to and (da.xp > 0 or da.questions > 0) group by 1),
  imp as (select a.student_id,
            (select avg(100*b.score/b.max_score) from (select * from public.assessment_attempts b0 where b0.student_id = a.student_id and b0.submitted_at is not null and b0.max_score > 0 and b0.kind <> 'diagnostic' order by b0.submitted_at desc limit 3) b)
            - (select 100*f.score/f.max_score from public.assessment_attempts f where f.student_id = a.student_id and f.submitted_at is not null and f.max_score > 0 order by f.submitted_at limit 1) v
          from ids a(student_id))
  select ids.id, coalesce(x.xp,0), coalesce(q.n,0), coalesce(r.uc,0), coalesce(r.acc,0), coalesce(c.n,0), coalesce(d.n,0),
         round(coalesce(q.exam,0),1), round(coalesce(imp.v,0),1),
         -- Default "learning score": rewards breadth & consistency, not repetition.
         (coalesce(c.n,0)*100 + coalesce(r.uc,0)*5 + coalesce(d.n,0)*25 + coalesce(q.n,0)*20)::int
  from ids left join x on x.student_id = ids.id left join q on q.student_id = ids.id left join r on r.student_id = ids.id
  left join c on c.student_id = ids.id left join d on d.student_id = ids.id left join imp on imp.student_id = ids.id;
$$;
revoke execute on function public.lb_values(uuid[], timestamptz, timestamptz) from public, anon, authenticated;

create or replace function public.leaderboard(p_scope text default 'family', p_period text default 'weekly', p_metric text default 'learning', p_subject text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_me uuid := public.require_student(); v_ids uuid[]; v_from timestamptz; v_to timestamptz := now() + interval '1 minute';
  v_level text; v_today date := public.today_my(); v_rows jsonb;
begin
  if p_metric not in ('learning','xp','quizzes','unique_correct','accuracy','chapters','active_days','exam','improvement') then
    raise exception 'invalid_metric';
  end if;
  select level_id into v_level from public.student_profiles where id = v_me;
  v_from := case p_period
    when 'daily'   then public.day_start_my(v_today)
    when 'weekly'  then public.day_start_my(date_trunc('week', v_today)::date)
    when 'monthly' then public.day_start_my(date_trunc('month', v_today)::date)
    else '-infinity'::timestamptz end;

  v_ids := case p_scope
    when 'family'  then array(select public.family_of(v_me))
    when 'friends' then array(select v_me union select public.friends_of(v_me))
    when 'level'   then array(select sp.id from public.student_profiles sp where sp.level_id = v_level
                              and (sp.id = v_me or (sp.privacy->>'leaderboard' = 'level' and public.social_allowed(sp.id, 'leaderboard_public'))))
    else null end;
  if v_ids is null then raise exception 'invalid_scope'; end if;
  if p_scope = 'level' and not public.social_allowed(v_me, 'leaderboard_public') then
    v_ids := array[v_me];
  end if;

  with cur as (select * from public.lb_values(v_ids, v_from, v_to)),
       prev as (select * from public.lb_values(v_ids, v_from, public.day_start_my(v_today))),
       metric as (
         select c.*, (to_jsonb(c) ->> p_metric)::numeric val, (to_jsonb(p) ->> p_metric)::numeric pval
         from cur c left join prev p on p.student_id = c.student_id),
       ranked as (
         select m.*, rank() over (order by val desc) rnk, rank() over (order by coalesce(pval,0) desc) prnk from metric m)
  select jsonb_agg(jsonb_build_object(
           'rank', rnk, 'rank_change', case when v_from < public.day_start_my(v_today) then prnk - rnk else 0 end,
           'student_id', r.student_id, 'is_me', r.student_id = v_me,
           'username', p.username, 'display_name', p.display_name, 'avatar', p.avatar,
           'value', r.val, 'xp', r.xp, 'quizzes', r.quizzes, 'accuracy', r.accuracy, 'chapters', r.chapters,
           'unique_correct', r.unique_correct, 'active_days', r.active_days) order by rnk, p.username)
    into v_rows
  from ranked r join public.profiles p on p.id = r.student_id;
  return jsonb_build_object('scope', p_scope, 'period', p_period, 'metric', p_metric, 'rows', coalesce(v_rows, '[]'::jsonb));
end $$;

-- ---------------------------------------------------------------- friends
create or replace function public.send_friend_request(p_code text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_me uuid := public.require_student(); v_target uuid; v_priv jsonb;
begin
  if not public.social_allowed(v_me, 'friends') then raise exception 'friends_disabled_by_guardian'; end if;
  select id, privacy into v_target, v_priv from public.student_profiles where friend_code = upper(trim(p_code));
  if v_target is null or v_target = v_me then raise exception 'friend_code_not_found'; end if;
  if not public.social_allowed(v_target, 'friends') or coalesce((v_priv->>'allowFriendRequests')::boolean, true) = false then
    raise exception 'friend_code_not_found';     -- do not reveal why
  end if;
  if exists (select 1 from public.friendships where least(requester,addressee) = least(v_me,v_target) and greatest(requester,addressee) = greatest(v_me,v_target)) then
    raise exception 'request_exists';
  end if;
  insert into public.friendships (requester, addressee) values (v_me, v_target);
  insert into public.notifications (user_id, kind, payload)
  select v_target, 'friend_request', jsonb_build_object('from', username, 'display_name', display_name) from public.profiles where id = v_me;
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.respond_friend_request(p_id bigint, p_accept boolean) returns void
language plpgsql security definer set search_path = public as $$
declare v_me uuid := public.require_student(); f public.friendships;
begin
  select * into f from public.friendships where id = p_id and addressee = v_me and status = 'pending';
  if not found then raise exception 'request_not_found'; end if;
  if p_accept then
    update public.friendships set status = 'accepted' where id = p_id;
    insert into public.notifications (user_id, kind, payload)
    select f.requester, 'friend_accepted', jsonb_build_object('from', username, 'display_name', display_name) from public.profiles where id = v_me;
    perform public.check_achievements(v_me); perform public.check_achievements(f.requester);
  else
    delete from public.friendships where id = p_id;
  end if;
end $$;

create or replace function public.remove_friend(p_other uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v_me uuid := public.require_student();
begin
  delete from public.friendships where status <> 'blocked'
    and least(requester,addressee) = least(v_me,p_other) and greatest(requester,addressee) = greatest(v_me,p_other);
end $$;

create or replace function public.block_user(p_other uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v_me uuid := public.require_student();
begin
  delete from public.friendships where least(requester,addressee) = least(v_me,p_other) and greatest(requester,addressee) = greatest(v_me,p_other);
  insert into public.friendships (requester, addressee, status, blocked_by) values (v_me, p_other, 'blocked', v_me);
end $$;

create or replace function public.my_friends() returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_me uuid := public.require_student();
begin
  return coalesce((select jsonb_agg(jsonb_build_object(
      'id', f.id, 'status', f.status, 'incoming', f.addressee = v_me,
      'student_id', p.id, 'username', p.username, 'display_name', p.display_name, 'avatar', p.avatar,
      'level_id', sp.level_id,
      'online', f.status = 'accepted' and coalesce((sp.privacy->>'showOnline')::boolean, true)
                and sp.last_active_at > now() - interval '5 minutes') order by f.status, p.username)
    from public.friendships f
    join public.profiles p on p.id = case when f.requester = v_me then f.addressee else f.requester end
    join public.student_profiles sp on sp.id = p.id
    where (f.requester = v_me or f.addressee = v_me) and (f.status <> 'blocked' or f.blocked_by = v_me)), '[]'::jsonb);
end $$;

create or replace function public.heartbeat() returns void
language sql security definer set search_path = public as $$
  update public.student_profiles set last_active_at = now() where id = auth.uid();
$$;

-- ---------------------------------------------------------------- guardians
create or replace function public.create_link_code() returns text
language plpgsql security definer set search_path = public as $$
declare v_me uuid := public.require_student(); v_code text;
begin
  delete from public.link_codes where student_id = v_me or expires_at < now();
  v_code := public.random_code(6);
  insert into public.link_codes (code, student_id, expires_at) values (v_code, v_me, now() + interval '24 hours');
  return v_code;
end $$;

create or replace function public.redeem_link_code(p_code text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_me uuid := auth.uid(); v_student uuid;
begin
  if not exists (select 1 from public.profiles where id = v_me and role in ('guardian','admin')) then raise exception 'guardians_only'; end if;
  select student_id into v_student from public.link_codes where code = upper(trim(p_code)) and expires_at > now();
  if v_student is null then raise exception 'invalid_or_expired_code'; end if;
  insert into public.guardian_links (guardian_id, student_id) values (v_me, v_student) on conflict do nothing;
  delete from public.link_codes where code = upper(trim(p_code));
  insert into public.notifications (user_id, kind, payload)
  select v_student, 'guardian_linked', jsonb_build_object('guardian', display_name) from public.profiles where id = v_me;
  return jsonb_build_object('student_id', v_student);
end $$;

create or replace function public.guardian_set_controls(p_student uuid, p_controls jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare v_clean jsonb := '{}'; k text;
begin
  if not public.is_guardian_of(p_student) then raise exception 'not_your_student'; end if;
  foreach k in array array['friends','multiplayer','quick_match','leaderboard_public','sibling_compare'] loop
    if p_controls ? k then v_clean := v_clean || jsonb_build_object(k, (p_controls->>k)::boolean); end if;
  end loop;
  update public.student_profiles set guardian_controls = guardian_controls || v_clean,
    daily_minutes = coalesce(least(greatest((p_controls->>'daily_minutes')::int, 5), 240), daily_minutes),
    subjects = coalesce((select array_agg(x) from jsonb_array_elements_text(p_controls->'subject_priorities') x), subjects)
  where id = p_student;
end $$;

create or replace function public.guardian_overview() returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_me uuid := auth.uid();
begin
  if not exists (select 1 from public.profiles where id = v_me and role in ('guardian','admin')) then raise exception 'guardians_only'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object(
    'student_id', p.id, 'username', p.username, 'display_name', p.display_name, 'avatar', p.avatar,
    'level_id', sp.level_id, 'daily_minutes', sp.daily_minutes, 'subjects', sp.subjects,
    'controls', sp.guardian_controls, 'age_band', sp.age_band, 'last_active_at', sp.last_active_at,
    'xp', public.xp_total(p.id), 'streak', public.current_streak(p.id),
    'days', (select coalesce(jsonb_agg(jsonb_build_object('day', g::date, 'minutes', coalesce(d.minutes,0), 'questions', coalesce(d.questions,0),
                    'correct', coalesce(d.correct,0), 'xp', coalesce(d.xp,0)) order by g), '[]')
             from generate_series(public.today_my() - 29, public.today_my(), interval '1 day') g
             left join public.daily_activity d on d.student_id = p.id and d.day = g::date),
    'subject_mastery', (select coalesce(jsonb_object_agg(subject_id, s), '{}') from (
        select c.subject_id, round(avg(m.score)) s from public.mastery m join public.subchapters sc on sc.id = m.subchapter_id
        join public.chapters c on c.id = sc.chapter_id where m.student_id = p.id group by 1) t),
    'weak_topics', (select coalesce(jsonb_agg(t), '[]') from (
        select sc.title_ms, sc.title_en, c.subject_id, m.score from public.mastery m join public.subchapters sc on sc.id = m.subchapter_id
        join public.chapters c on c.id = sc.chapter_id where m.student_id = p.id and m.attempts >= 2 and m.score < 60 order by m.score limit 5) t),
    'assessments', (select coalesce(jsonb_agg(t order by t.submitted_at desc), '[]') from (
        select a.kind, a.subject_id, a.chapter_id, a.score, a.max_score, a.submitted_at from public.assessment_attempts a
        where a.student_id = p.id and a.submitted_at is not null order by a.submitted_at desc limit 20) t),
    'missions', (select jsonb_build_object('done', count(*) filter (where status = 'done'), 'total', count(*))
                 from public.plan_missions pm where pm.student_id = p.id and pm.date between public.today_my() - 6 and public.today_my())
    ) order by p.display_name)
    from public.guardian_links gl join public.profiles p on p.id = gl.student_id join public.student_profiles sp on sp.id = p.id
    where gl.guardian_id = v_me), '[]'::jsonb);
end $$;

-- ---------------------------------------------------------------- admin
create or replace function public.admin_stats() returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'admins_only'; end if;
  return jsonb_build_object(
    'students', (select count(*) from public.student_profiles),
    'guardians', (select count(*) from public.profiles where role = 'guardian'),
    'active_today', (select count(*) from public.daily_activity where day = public.today_my()),
    'responses', (select count(*) from public.responses),
    'questions', (select jsonb_object_agg(review_status, n) from (select review_status, count(*) n from public.questions group by 1) t),
    'ai_requests_today', (select coalesce(sum(requests),0) from public.ai_usage where day = public.today_my()),
    'ai_tokens_month', (select coalesce(sum(tokens),0) from public.ai_usage where day >= date_trunc('month', public.today_my())),
    'db_size', pg_size_pretty(pg_database_size(current_database())),
    'errors_7d', (select count(*) from public.error_reports where created_at > now() - interval '7 days'),
    'open_reports', (select count(*) from public.username_reports where not resolved));
end $$;

-- ---------------------------------------------------------------- AI usage metering (called by the tutor Edge Function with the user's JWT)
create or replace function public.ai_consume(p_tokens int default 0) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_me uuid := public.require_student(); v_limit int; v_used int;
begin
  select coalesce((value->>'daily_requests_per_student')::int, 40) into v_limit from public.feature_flags where key = 'ai_tutor';
  v_limit := coalesce(v_limit, 40);
  insert into public.ai_usage (student_id, day, requests, tokens) values (v_me, public.today_my(), 0, 0) on conflict do nothing;
  select requests into v_used from public.ai_usage where student_id = v_me and day = public.today_my() for update;
  if p_tokens = 0 and v_used >= v_limit then return jsonb_build_object('allowed', false, 'limit', v_limit); end if;
  update public.ai_usage set requests = requests + case when p_tokens = 0 then 1 else 0 end, tokens = tokens + greatest(p_tokens, 0)
   where student_id = v_me and day = public.today_my();
  return jsonb_build_object('allowed', true, 'used', v_used + 1, 'limit', v_limit);
end $$;

-- ---------------------------------------------------------------- grants
do $$
declare f text;
begin
  foreach f in array array[
    'record_answer(text,jsonb,text,boolean,boolean,uuid)','save_lesson_position(text,int)','complete_subchapter(text)',
    'complete_chapter_stage(text,text)','start_assessment(text,text,text)','submit_assessment(uuid,jsonb)',
    'revision_queue(int,boolean)','character_of_the_day()','log_study_time(int,text)','submit_game_score(text,text,int,int)',
    'save_study_plan(jsonb,jsonb)','complete_mission(uuid)','reschedule_mission(uuid,date)','dashboard_summary()',
    'leaderboard(text,text,text,text)','send_friend_request(text)','respond_friend_request(bigint,boolean)',
    'remove_friend(uuid)','block_user(uuid)','my_friends()','heartbeat()','create_link_code()','redeem_link_code(text)',
    'guardian_set_controls(uuid,jsonb)','guardian_overview()','admin_stats()','ai_consume(int)'] loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
-- Internal helpers that accept a student id are not callable by clients.
revoke execute on function public.xp_total(uuid) from public, anon, authenticated;
revoke execute on function public.current_streak(uuid) from public, anon, authenticated;
revoke execute on function public.update_mastery(uuid,text,boolean,numeric) from public, anon, authenticated;
revoke execute on function public.update_revision(uuid,public.questions,boolean,boolean) from public, anon, authenticated;
revoke execute on function public.family_of(uuid) from public, anon, authenticated;
revoke execute on function public.friends_of(uuid) from public, anon, authenticated;
revoke execute on function public.social_allowed(uuid,text) from public, anon, authenticated;

-- ===== supabase/migrations/20261206000004_multiplayer.sql =====
-- StudyQuest AI — real-time multiplayer. The server owns the clock, the questions and the score.
-- Timeline: the match starts at rooms.started_at (a few seconds after "start" for the countdown).
-- Question i is open from started_at + i*(T+R) for T seconds, then its answer is revealed for R seconds.

create or replace function public.mp_reveal_seconds() returns int language sql immutable as $$ select 4 $$;

create or replace function public.mp_open_at(r public.rooms, i int) returns timestamptz
language sql immutable as $$
  select r.started_at + make_interval(secs => i * (r.seconds_per_question + public.mp_reveal_seconds()))
$$;

create or replace function public.mp_room_view(p_room uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r public.rooms;
begin
  select * into r from public.rooms where id = p_room;
  return jsonb_build_object(
    'room', jsonb_build_object('id', r.id, 'code', r.code, 'name', r.name, 'mode', r.mode, 'host_id', r.host_id,
      'level_id', r.level_id, 'subject_id', r.subject_id, 'chapter_id', r.chapter_id, 'difficulty', r.difficulty,
      'question_count', coalesce(array_length(r.question_ids, 1), r.question_count),
      'seconds_per_question', r.seconds_per_question, 'reveal_seconds', public.mp_reveal_seconds(),
      'max_players', r.max_players, 'status', r.status, 'started_at', r.started_at, 'finished_at', r.finished_at),
    'server_now', now(),
    'players', (select coalesce(jsonb_agg(jsonb_build_object('student_id', student_id, 'username', username, 'display_name', display_name,
                  'avatar', avatar, 'ready', ready, 'score', score, 'correct', correct, 'answered', answered, 'left', left_at is not null)
                  order by score desc, joined_at), '[]') from public.room_players where room_id = p_room));
end $$;
revoke execute on function public.mp_room_view(uuid) from public, anon, authenticated;

create or replace function public.mp_add_player(p_room uuid, p_student uuid) returns void
language sql security definer set search_path = public as $$
  insert into public.room_players (room_id, student_id, username, display_name, avatar)
  select p_room, p.id, p.username, p.display_name, p.avatar from public.profiles p where p.id = p_student
  on conflict (room_id, student_id) do update set left_at = null;
$$;
revoke execute on function public.mp_add_player(uuid, uuid) from public, anon, authenticated;

create or replace function public.mp_pick_questions(p_level text, p_subject text, p_chapter text, p_difficulty int, p_n int) returns text[]
language sql volatile security definer set search_path = public as $$
  select array_agg(id) from (
    select q.id from public.questions q join public.subjects s on s.id = q.subject_id
    where q.pool = 'assessment' and q.review_status = 'published' and s.level_id = p_level
      and q.type in ('mcq','tf','numeric','fill')              -- fast formats suit live play
      and (p_subject is null or q.subject_id = p_subject)
      and (p_chapter is null or q.chapter_id = p_chapter)
    order by (p_difficulty is not null and abs(q.difficulty - p_difficulty) > 1), random()
    limit p_n) t;
$$;
revoke execute on function public.mp_pick_questions(text, text, text, int, int) from public, anon, authenticated;

create or replace function public.create_room(
  p_name text, p_mode text default 'group', p_subject text default null, p_chapter text default null,
  p_difficulty int default null, p_count int default 10, p_seconds int default 20, p_max int default 8, p_invite uuid default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_me uuid := public.require_student(); v_level text; v_code text; v_id uuid;
begin
  if not public.social_allowed(v_me, 'multiplayer') then raise exception 'multiplayer_disabled_by_guardian'; end if;
  if p_mode not in ('group','friend') then raise exception 'invalid_mode'; end if;
  select level_id into v_level from public.student_profiles where id = v_me;
  if p_subject is not null and not exists (select 1 from public.subjects where id = p_subject and level_id = v_level) then
    raise exception 'subject_outside_level';
  end if;
  if p_invite is not null and p_invite not in (select public.friends_of(v_me)) then raise exception 'not_a_friend'; end if;
  loop
    v_code := public.random_code(6);
    exit when not exists (select 1 from public.rooms where code = v_code and status in ('lobby','playing'));
  end loop;
  insert into public.rooms (code, host_id, name, mode, level_id, subject_id, chapter_id, difficulty, question_count, seconds_per_question, max_players)
  values (v_code, v_me, left(coalesce(nullif(trim(p_name), ''), 'Quiz Battle'), 40), p_mode, v_level, p_subject, p_chapter, p_difficulty,
          least(greatest(p_count, 3), 20), least(greatest(p_seconds, 5), 60), case when p_mode = 'friend' then 2 else least(greatest(p_max, 2), 20) end)
  returning id into v_id;
  perform public.mp_add_player(v_id, v_me);
  update public.room_players set ready = true where room_id = v_id and student_id = v_me;
  if p_invite is not null then
    insert into public.notifications (user_id, kind, payload)
    select p_invite, 'challenge', jsonb_build_object('room_id', v_id, 'code', v_code, 'from', username, 'display_name', display_name, 'subject_id', p_subject)
    from public.profiles where id = v_me;
  end if;
  return public.mp_room_view(v_id);
end $$;

create or replace function public.join_room(p_code text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_me uuid := public.require_student(); r public.rooms; v_n int;
begin
  if not public.social_allowed(v_me, 'multiplayer') then raise exception 'multiplayer_disabled_by_guardian'; end if;
  select * into r from public.rooms where code = upper(trim(p_code)) and status in ('lobby','playing') order by created_at desc limit 1 for update;
  if not found then raise exception 'room_not_found'; end if;
  if exists (select 1 from public.room_players where room_id = r.id and student_id = v_me) then
    update public.room_players set left_at = null where room_id = r.id and student_id = v_me;   -- reconnect
    return public.mp_room_view(r.id);
  end if;
  if r.status <> 'lobby' then raise exception 'match_already_started'; end if;
  if exists (select 1 from public.friendships f where f.status = 'blocked'
             and least(f.requester,f.addressee) = least(v_me, r.host_id) and greatest(f.requester,f.addressee) = greatest(v_me, r.host_id)) then
    raise exception 'room_not_found';
  end if;
  select count(*) into v_n from public.room_players where room_id = r.id and left_at is null;
  if v_n >= r.max_players then raise exception 'room_full'; end if;
  perform public.mp_add_player(r.id, v_me);
  return public.mp_room_view(r.id);
end $$;

create or replace function public.room_state(p_room uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_room_member(p_room) then raise exception 'not_in_room'; end if;
  return public.mp_room_view(p_room);
end $$;

create or replace function public.set_ready(p_room uuid, p_ready boolean) returns void
language plpgsql security definer set search_path = public as $$
declare v_me uuid := public.require_student();
begin
  update public.room_players set ready = p_ready where room_id = p_room and student_id = v_me
    and exists (select 1 from public.rooms where id = p_room and status = 'lobby');
end $$;

create or replace function public.leave_room(p_room uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v_me uuid := public.require_student(); r public.rooms;
begin
  select * into r from public.rooms where id = p_room for update;
  if not found then return; end if;
  update public.room_players set left_at = now(), ready = false where room_id = p_room and student_id = v_me;
  if r.status = 'lobby' then
    if r.host_id = v_me then
      update public.rooms set status = 'cancelled' where id = p_room;
    end if;
  end if;
end $$;

create or replace function public.start_room(p_room uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_me uuid := public.require_student(); r public.rooms; v_n int; v_ids text[];
begin
  select * into r from public.rooms where id = p_room for update;
  if not found or r.host_id <> v_me then raise exception 'host_only'; end if;
  if r.status <> 'lobby' then raise exception 'already_started'; end if;
  select count(*) into v_n from public.room_players where room_id = p_room and left_at is null;
  if v_n < 2 then raise exception 'need_two_players'; end if;
  if exists (select 1 from public.room_players where room_id = p_room and left_at is null and not ready) then
    raise exception 'players_not_ready';
  end if;
  v_ids := public.mp_pick_questions(r.level_id, r.subject_id, r.chapter_id, r.difficulty, r.question_count);
  if v_ids is null or array_length(v_ids, 1) < 3 then raise exception 'not_enough_questions'; end if;
  -- Everyone gets the identical question list and the identical server clock.
  update public.rooms set status = 'playing', question_ids = v_ids, started_at = now() + interval '5 seconds' where id = p_room;
  return public.mp_room_view(p_room);
end $$;

create or replace function public.room_question(p_room uuid, p_index int) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r public.rooms; q public.questions; v_open timestamptz; v_close timestamptz; v_reveal boolean; v_mine jsonb;
begin
  if not public.is_room_member(p_room) then raise exception 'not_in_room'; end if;
  select * into r from public.rooms where id = p_room;
  if r.status not in ('playing','finished') or p_index < 0 or p_index >= array_length(r.question_ids, 1) then
    raise exception 'no_such_question';
  end if;
  v_open := public.mp_open_at(r, p_index);
  if now() < v_open - interval '300 milliseconds' then raise exception 'question_not_open_yet'; end if;
  v_close := v_open + make_interval(secs => r.seconds_per_question);
  v_reveal := now() >= v_close or r.status = 'finished';
  select * into q from public.questions where id = r.question_ids[p_index + 1];
  select jsonb_build_object('answer', answer, 'correct', correct, 'points', points) into v_mine
    from public.room_answers where room_id = p_room and student_id = auth.uid() and q_index = p_index;
  return jsonb_build_object('index', p_index, 'id', q.id, 'type', q.type, 'prompt', q.prompt,
    'open_at', v_open, 'close_at', v_close, 'server_now', now(), 'mine', v_mine,
    'key', case when v_reveal then (select answer from public.question_keys where question_id = q.id) end,
    'explanation', case when v_reveal then q.explanation end);
end $$;

create or replace function public.submit_room_answer(p_room uuid, p_index int, p_answer jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_me uuid := public.require_student(); r public.rooms; q public.questions; k jsonb;
  v_open timestamptz; v_close timestamptz; v_ok boolean; v_pts int; v_frac numeric;
begin
  select * into r from public.rooms where id = p_room;
  if not found or r.status <> 'playing' then raise exception 'match_not_running'; end if;
  if not exists (select 1 from public.room_players where room_id = p_room and student_id = v_me and left_at is null) then
    raise exception 'not_in_room';
  end if;
  if p_index < 0 or p_index >= array_length(r.question_ids, 1) then raise exception 'no_such_question'; end if;
  v_open := public.mp_open_at(r, p_index);
  v_close := v_open + make_interval(secs => r.seconds_per_question);
  -- 750 ms latency grace after the deadline; nothing before the question opens.
  if now() < v_open or now() > v_close + interval '750 milliseconds' then raise exception 'outside_answer_window'; end if;

  select * into q from public.questions where id = r.question_ids[p_index + 1];
  select answer into k from public.question_keys where question_id = q.id;
  v_ok := public.grade_answer(q.type, k, p_answer);
  v_frac := greatest(0, least(1, extract(epoch from (v_close - now())) / r.seconds_per_question));
  v_pts := case when v_ok then 500 + round(500 * v_frac)::int else 0 end;

  insert into public.room_answers (room_id, student_id, q_index, answer, correct, points)
  values (p_room, v_me, p_index, p_answer, v_ok, v_pts)
  on conflict do nothing;
  if not found then
    return jsonb_build_object('duplicate', true);
  end if;
  update public.room_players set score = score + v_pts, correct = correct + case when v_ok then 1 else 0 end, answered = answered + 1
   where room_id = p_room and student_id = v_me;
  return jsonb_build_object('duplicate', false, 'correct', v_ok, 'points', v_pts);
end $$;

create or replace function public.finish_room(p_room uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r public.rooms; v_end timestamptz; v_top int; p record;
begin
  if not public.is_room_member(p_room) then raise exception 'not_in_room'; end if;
  select * into r from public.rooms where id = p_room for update;
  if r.status = 'playing' then
    v_end := public.mp_open_at(r, array_length(r.question_ids, 1) - 1) + make_interval(secs => r.seconds_per_question + 1);
    if now() < v_end then raise exception 'match_still_running'; end if;
    update public.rooms set status = 'finished', finished_at = now() where id = p_room;
    -- Record answers as responses (analytics/mastery) and award participation/win XP once per match.
    insert into public.responses (student_id, question_id, context, answer, correct)
    select ra.student_id, r.question_ids[ra.q_index + 1], 'match', ra.answer, ra.correct from public.room_answers ra where ra.room_id = p_room;
    select max(score) into v_top from public.room_players where room_id = p_room;
    for p in select * from public.room_players where room_id = p_room and answered > 0 loop
      perform public.award_xp(p.student_id, 'match_complete', p_room::text, 'match:' || p_room);
      if p.score = v_top and v_top > 0 then
        perform public.award_xp(p.student_id, 'match_win', p_room::text, 'matchwin:' || p_room);
      end if;
      perform public.check_achievements(p.student_id);
    end loop;
  end if;
  return public.mp_room_view(p_room);
end $$;

-- Quick Match: pairs two compatible students who are both searching. Never invents an opponent.
create or replace function public.quick_match(p_subject text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_me uuid := public.require_student(); v_level text; v_other uuid; v_room uuid; v_code text; v_skill numeric; v_priv jsonb;
begin
  if not public.social_allowed(v_me, 'multiplayer') or not public.social_allowed(v_me, 'quick_match') then
    raise exception 'quick_match_disabled_by_guardian';
  end if;
  select level_id, privacy into v_level, v_priv from public.student_profiles where id = v_me;
  if coalesce((v_priv->>'allowQuickMatch')::boolean, true) = false then raise exception 'quick_match_disabled_in_privacy'; end if;
  select coalesce(avg(score), 50) into v_skill from public.mastery where student_id = v_me;

  -- Already matched by someone else while we were waiting?
  select rp.room_id into v_room from public.room_players rp join public.rooms r on r.id = rp.room_id
   where rp.student_id = v_me and r.mode = 'quick' and r.status = 'playing' and r.started_at > now() - interval '2 minutes'
   order by r.started_at desc limit 1;
  if v_room is not null then
    delete from public.matchmaking_queue where student_id = v_me;
    return jsonb_build_object('status', 'matched', 'view', public.mp_room_view(v_room));
  end if;

  delete from public.matchmaking_queue where created_at < now() - interval '2 minutes';
  select mq.student_id into v_other from public.matchmaking_queue mq
   where mq.student_id <> v_me and mq.level_id = v_level
     and (mq.subject_id is not distinct from p_subject or mq.subject_id is null or p_subject is null)
     and not exists (select 1 from public.friendships f where f.status = 'blocked'
                     and least(f.requester,f.addressee) = least(v_me, mq.student_id) and greatest(f.requester,f.addressee) = greatest(v_me, mq.student_id))
   order by abs(mq.skill - v_skill), mq.created_at
   limit 1 for update skip locked;

  if v_other is null then
    insert into public.matchmaking_queue (student_id, level_id, subject_id, skill) values (v_me, v_level, p_subject, v_skill)
    on conflict (student_id) do update set subject_id = excluded.subject_id, skill = excluded.skill,
      created_at = case when matchmaking_queue.created_at < now() - interval '90 seconds' then now() else matchmaking_queue.created_at end;
    return jsonb_build_object('status', 'waiting');
  end if;

  delete from public.matchmaking_queue where student_id in (v_me, v_other);
  loop
    v_code := public.random_code(6);
    exit when not exists (select 1 from public.rooms where code = v_code and status in ('lobby','playing'));
  end loop;
  insert into public.rooms (code, host_id, name, mode, level_id, subject_id, question_count, seconds_per_question, max_players, status)
  values (v_code, v_me, 'Quick Match', 'quick', v_level, p_subject, 7, 20, 2, 'lobby') returning id into v_room;
  perform public.mp_add_player(v_room, v_me);
  perform public.mp_add_player(v_room, v_other);
  update public.rooms set status = 'playing', started_at = now() + interval '6 seconds',
    question_ids = public.mp_pick_questions(v_level, p_subject, null, null, 7) where id = v_room;
  if (select coalesce(array_length(question_ids, 1), 0) from public.rooms where id = v_room) < 3 then
    raise exception 'not_enough_questions';
  end if;
  insert into public.notifications (user_id, kind, payload) values (v_other, 'match_found', jsonb_build_object('room_id', v_room));
  return jsonb_build_object('status', 'matched', 'view', public.mp_room_view(v_room));
end $$;

create or replace function public.cancel_quick_match() returns void
language sql security definer set search_path = public as $$
  delete from public.matchmaking_queue where student_id = auth.uid();
$$;

do $$
declare f text;
begin
  foreach f in array array['create_room(text,text,text,text,int,int,int,int,uuid)','join_room(text)','room_state(uuid)',
    'set_ready(uuid,boolean)','leave_room(uuid)','start_room(uuid)','room_question(uuid,int)',
    'submit_room_answer(uuid,int,jsonb)','finish_room(uuid)','quick_match(text)','cancel_quick_match()'] loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;

-- ===== supabase/migrations/20261210000005_explicit_api_grants.sql =====
-- StudyQuest AI — explicit Data API grants.
-- Newer hosted Supabase projects no longer grant table/function access to the API roles by default.
-- Row Level Security still decides WHICH rows each user can see; these grants only let the API reach the tables.
-- Safe to run more than once.
grant usage on schema public to anon, authenticated;
grant select on all tables in schema public to authenticated;
grant usage, select on all sequences in schema public to authenticated;
grant select on public.education_levels, public.subjects to anon;
grant execute on all functions in schema public to authenticated;
grant execute on function public.username_available(text) to anon;
-- Internal helpers stay private (same list as the original migrations).
revoke execute on function public.award_xp(uuid, text, text, text, int) from public, anon, authenticated;
revoke execute on function public.check_achievements(uuid) from public, anon, authenticated;
revoke execute on function public.lb_values(uuid[], timestamptz, timestamptz) from public, anon, authenticated;
revoke execute on function public.xp_total(uuid) from public, anon, authenticated;
revoke execute on function public.current_streak(uuid) from public, anon, authenticated;
revoke execute on function public.update_mastery(uuid,text,boolean,numeric) from public, anon, authenticated;
revoke execute on function public.update_revision(uuid,public.questions,boolean,boolean) from public, anon, authenticated;
revoke execute on function public.family_of(uuid) from public, anon, authenticated;
revoke execute on function public.friends_of(uuid) from public, anon, authenticated;
revoke execute on function public.social_allowed(uuid,text) from public, anon, authenticated;
revoke execute on function public.mp_room_view(uuid) from public, anon, authenticated;
revoke execute on function public.mp_add_player(uuid, uuid) from public, anon, authenticated;
revoke execute on function public.mp_pick_questions(text, text, text, int, int) from public, anon, authenticated;

-- ===== supabase/seed.sql =====
-- GENERATED by scripts/build-seed.ts — do not edit by hand.
begin;
insert into public.education_levels (id, stage, name_en, name_ms, sort, status, has_streams) values
('kindergarten', 'preschool', 'Kindergarten', 'Prasekolah', 0, 'coming_soon', false),
('std1', 'primary', 'Standard 1', 'Tahun 1', 1, 'coming_soon', false),
('std2', 'primary', 'Standard 2', 'Tahun 2', 2, 'coming_soon', false),
('std3', 'primary', 'Standard 3', 'Tahun 3', 3, 'coming_soon', false),
('std4', 'primary', 'Standard 4', 'Tahun 4', 4, 'coming_soon', false),
('std5', 'primary', 'Standard 5', 'Tahun 5', 5, 'coming_soon', false),
('std6', 'primary', 'Standard 6', 'Tahun 6', 6, 'coming_soon', false),
('form1', 'secondary', 'Form 1', 'Tingkatan 1', 11, 'coming_soon', false),
('form2', 'secondary', 'Form 2', 'Tingkatan 2', 12, 'partial', false),
('form3', 'secondary', 'Form 3', 'Tingkatan 3', 13, 'coming_soon', false),
('form4', 'secondary', 'Form 4', 'Tingkatan 4', 14, 'coming_soon', true),
('form5', 'secondary', 'Form 5', 'Tingkatan 5', 15, 'coming_soon', true),
('form6-s1', 'preu', 'Form 6 — STPM Semester 1', 'Tingkatan 6 — STPM Semester 1', 21, 'coming_soon', true),
('form6-s2', 'preu', 'Form 6 — STPM Semester 2', 'Tingkatan 6 — STPM Semester 2', 22, 'coming_soon', true),
('form6-s3', 'preu', 'Form 6 — STPM Semester 3', 'Tingkatan 6 — STPM Semester 3', 23, 'coming_soon', true)
on conflict (id) do update set stage = excluded.stage, name_en = excluded.name_en, name_ms = excluded.name_ms, sort = excluded.sort, status = excluded.status, has_streams = excluded.has_streams;

insert into public.subjects (id, level_id, code, name_en, name_ms, color, icon, instruction_langs, status, structure_basis, sort) values
('kindergarten-lit', 'kindergarten', 'lit', 'Early Literacy', 'Literasi Awal', '#94A3B8', 'book', array['ms']::text[], 'coming_soon', 'Not yet available', 0),
('kindergarten-num', 'kindergarten', 'num', 'Early Numeracy', 'Numerasi Awal', '#94A3B8', 'book', array['ms']::text[], 'coming_soon', 'Not yet available', 1),
('kindergarten-shp', 'kindergarten', 'shp', 'Shapes & Colours', 'Bentuk & Warna', '#94A3B8', 'book', array['ms']::text[], 'coming_soon', 'Not yet available', 2),
('std1-bm', 'std1', 'bm', 'Malay Language', 'Bahasa Melayu', '#94A3B8', 'book', array['ms']::text[], 'coming_soon', 'Not yet available', 0),
('std1-en', 'std1', 'en', 'English', 'Bahasa Inggeris', '#94A3B8', 'book', array['ms']::text[], 'coming_soon', 'Not yet available', 1),
('std1-mt', 'std1', 'mt', 'Mathematics', 'Matematik', '#94A3B8', 'book', array['ms']::text[], 'coming_soon', 'Not yet available', 2),
('std1-sc', 'std1', 'sc', 'Science', 'Sains', '#94A3B8', 'book', array['ms']::text[], 'coming_soon', 'Not yet available', 3),
('std1-sj', 'std1', 'sj', 'History', 'Sejarah', '#94A3B8', 'book', array['ms']::text[], 'coming_soon', 'Not yet available', 4),
('std2-bm', 'std2', 'bm', 'Malay Language', 'Bahasa Melayu', '#94A3B8', 'book', array['ms']::text[], 'coming_soon', 'Not yet available', 0),
('std2-en', 'std2', 'en', 'English', 'Bahasa Inggeris', '#94A3B8', 'book', array['ms']::text[], 'coming_soon', 'Not yet available', 1),
('std2-mt', 'std2', 'mt', 'Mathematics', 'Matematik', '#94A3B8', 'book', array['ms']::text[], 'coming_soon', 'Not yet available', 2),
('std2-sc', 'std2', 'sc', 'Science', 'Sains', '#94A3B8', 'book', array['ms']::text[], 'coming_soon', 'Not yet available', 3),
('std2-sj', 'std2', 'sj', 'History', 'Sejarah', '#94A3B8', 'book', array['ms']::text[], 'coming_soon', 'Not yet available', 4),
('std3-bm', 'std3', 'bm', 'Malay Language', 'Bahasa Melayu', '#94A3B8', 'book', array['ms']::text[], 'coming_soon', 'Not yet available', 0),
('std3-en', 'std3', 'en', 'English', 'Bahasa Inggeris', '#94A3B8', 'book', array['ms']::text[], 'coming_soon', 'Not yet available', 1),
('std3-mt', 'std3', 'mt', 'Mathematics', 'Matematik', '#94A3B8', 'book', array['ms']::text[], 'coming_soon', 'Not yet available', 2),
('std3-sc', 'std3', 'sc', 'Science', 'Sains', '#94A3B8', 'book', array['ms']::text[], 'coming_soon', 'Not yet available', 3),
('std3-sj', 'std3', 'sj', 'History', 'Sejarah', '#94A3B8', 'book', array['ms']::text[], 'coming_soon', 'Not yet available', 4),
('std4-bm', 'std4', 'bm', 'Malay Language', 'Bahasa Melayu', '#94A3B8', 'book', array['ms']::text[], 'coming_soon', 'Not yet available', 0),
('std4-en', 'std4', 'en', 'English', 'Bahasa Inggeris', '#94A3B8', 'book', array['ms']::text[], 'coming_soon', 'Not yet available', 1),
('std4-mt', 'std4', 'mt', 'Mathematics', 'Matematik', '#94A3B8', 'book', array['ms']::text[], 'coming_soon', 'Not yet available', 2),
('std4-sc', 'std4', 'sc', 'Science', 'Sains', '#94A3B8', 'book', array['ms']::text[], 'coming_soon', 'Not yet available', 3),
('std4-sj', 'std4', 'sj', 'History', 'Sejarah', '#94A3B8', 'book', array['ms']::text[], 'coming_soon', 'Not yet available', 4),
('std5-bm', 'std5', 'bm', 'Malay Language', 'Bahasa Melayu', '#94A3B8', 'book', array['ms']::text[], 'coming_soon', 'Not yet available', 0),
('std5-en', 'std5', 'en', 'English', 'Bahasa Inggeris', '#94A3B8', 'book', array['ms']::text[], 'coming_soon', 'Not yet available', 1),
('std5-mt', 'std5', 'mt', 'Mathematics', 'Matematik', '#94A3B8', 'book', array['ms']::text[], 'coming_soon', 'Not yet available', 2),
('std5-sc', 'std5', 'sc', 'Science', 'Sains', '#94A3B8', 'book', array['ms']::text[], 'coming_soon', 'Not yet available', 3),
('std5-sj', 'std5', 'sj', 'History', 'Sejarah', '#94A3B8', 'book', array['ms']::text[], 'coming_soon', 'Not yet available', 4),
('std6-bm', 'std6', 'bm', 'Malay Language', 'Bahasa Melayu', '#94A3B8', 'book', array['ms']::text[], 'coming_soon', 'Not yet available', 0),
('std6-en', 'std6', 'en', 'English', 'Bahasa Inggeris', '#94A3B8', 'book', array['ms']::text[], 'coming_soon', 'Not yet available', 1),
('std6-mt', 'std6', 'mt', 'Mathematics', 'Matematik', '#94A3B8', 'book', array['ms']::text[], 'coming_soon', 'Not yet available', 2),
('std6-sc', 'std6', 'sc', 'Science', 'Sains', '#94A3B8', 'book', array['ms']::text[], 'coming_soon', 'Not yet available', 3),
('std6-sj', 'std6', 'sj', 'History', 'Sejarah', '#94A3B8', 'book', array['ms']::text[], 'coming_soon', 'Not yet available', 4),
('form1-bm', 'form1', 'bm', 'Malay Language', 'Bahasa Melayu', '#94A3B8', 'book', array['ms']::text[], 'coming_soon', 'Not yet available', 0),
('form1-en', 'form1', 'en', 'English', 'Bahasa Inggeris', '#94A3B8', 'book', array['ms']::text[], 'coming_soon', 'Not yet available', 1),
('form1-mt', 'form1', 'mt', 'Mathematics', 'Matematik', '#94A3B8', 'book', array['ms']::text[], 'coming_soon', 'Not yet available', 2),
('form1-sc', 'form1', 'sc', 'Science', 'Sains', '#94A3B8', 'book', array['ms']::text[], 'coming_soon', 'Not yet available', 3),
('form1-sj', 'form1', 'sj', 'History', 'Sejarah', '#94A3B8', 'book', array['ms']::text[], 'coming_soon', 'Not yet available', 4),
('form1-gg', 'form1', 'gg', 'Geography', 'Geografi', '#94A3B8', 'book', array['ms']::text[], 'coming_soon', 'Not yet available', 5),
('form3-bm', 'form3', 'bm', 'Malay Language', 'Bahasa Melayu', '#94A3B8', 'book', array['ms']::text[], 'coming_soon', 'Not yet available', 0),
('form3-en', 'form3', 'en', 'English', 'Bahasa Inggeris', '#94A3B8', 'book', array['ms']::text[], 'coming_soon', 'Not yet available', 1),
('form3-mt', 'form3', 'mt', 'Mathematics', 'Matematik', '#94A3B8', 'book', array['ms']::text[], 'coming_soon', 'Not yet available', 2),
('form3-sc', 'form3', 'sc', 'Science', 'Sains', '#94A3B8', 'book', array['ms']::text[], 'coming_soon', 'Not yet available', 3),
('form3-sj', 'form3', 'sj', 'History', 'Sejarah', '#94A3B8', 'book', array['ms']::text[], 'coming_soon', 'Not yet available', 4),
('form3-gg', 'form3', 'gg', 'Geography', 'Geografi', '#94A3B8', 'book', array['ms']::text[], 'coming_soon', 'Not yet available', 5),
('form4-bm', 'form4', 'bm', 'Malay Language', 'Bahasa Melayu', '#94A3B8', 'book', array['ms']::text[], 'coming_soon', 'Not yet available', 0),
('form4-en', 'form4', 'en', 'English', 'Bahasa Inggeris', '#94A3B8', 'book', array['ms']::text[], 'coming_soon', 'Not yet available', 1),
('form4-mt', 'form4', 'mt', 'Mathematics', 'Matematik', '#94A3B8', 'book', array['ms']::text[], 'coming_soon', 'Not yet available', 2),
('form4-sj', 'form4', 'sj', 'History', 'Sejarah', '#94A3B8', 'book', array['ms']::text[], 'coming_soon', 'Not yet available', 3),
('form4-sc', 'form4', 'sc', 'Science', 'Sains', '#94A3B8', 'book', array['ms']::text[], 'coming_soon', 'Not yet available', 4),
('form4-am', 'form4', 'am', 'Additional Mathematics', 'Matematik Tambahan', '#94A3B8', 'book', array['ms']::text[], 'coming_soon', 'Not yet available', 5),
('form5-bm', 'form5', 'bm', 'Malay Language', 'Bahasa Melayu', '#94A3B8', 'book', array['ms']::text[], 'coming_soon', 'Not yet available', 0),
('form5-en', 'form5', 'en', 'English', 'Bahasa Inggeris', '#94A3B8', 'book', array['ms']::text[], 'coming_soon', 'Not yet available', 1),
('form5-mt', 'form5', 'mt', 'Mathematics', 'Matematik', '#94A3B8', 'book', array['ms']::text[], 'coming_soon', 'Not yet available', 2),
('form5-sj', 'form5', 'sj', 'History', 'Sejarah', '#94A3B8', 'book', array['ms']::text[], 'coming_soon', 'Not yet available', 3),
('form5-sc', 'form5', 'sc', 'Science', 'Sains', '#94A3B8', 'book', array['ms']::text[], 'coming_soon', 'Not yet available', 4),
('form5-am', 'form5', 'am', 'Additional Mathematics', 'Matematik Tambahan', '#94A3B8', 'book', array['ms']::text[], 'coming_soon', 'Not yet available', 5),
('form6-s1-pa', 'form6-s1', 'pa', 'General Studies', 'Pengajian Am', '#94A3B8', 'book', array['ms']::text[], 'coming_soon', 'Not yet available', 0),
('form6-s1-mt', 'form6-s1', 'mt', 'Mathematics (T)', 'Matematik (T)', '#94A3B8', 'book', array['ms']::text[], 'coming_soon', 'Not yet available', 1),
('form6-s1-ec', 'form6-s1', 'ec', 'Economics', 'Ekonomi', '#94A3B8', 'book', array['ms']::text[], 'coming_soon', 'Not yet available', 2),
('form6-s1-bi', 'form6-s1', 'bi', 'Biology', 'Biologi', '#94A3B8', 'book', array['ms']::text[], 'coming_soon', 'Not yet available', 3),
('form6-s2-pa', 'form6-s2', 'pa', 'General Studies', 'Pengajian Am', '#94A3B8', 'book', array['ms']::text[], 'coming_soon', 'Not yet available', 0),
('form6-s2-mt', 'form6-s2', 'mt', 'Mathematics (T)', 'Matematik (T)', '#94A3B8', 'book', array['ms']::text[], 'coming_soon', 'Not yet available', 1),
('form6-s2-ec', 'form6-s2', 'ec', 'Economics', 'Ekonomi', '#94A3B8', 'book', array['ms']::text[], 'coming_soon', 'Not yet available', 2),
('form6-s2-bi', 'form6-s2', 'bi', 'Biology', 'Biologi', '#94A3B8', 'book', array['ms']::text[], 'coming_soon', 'Not yet available', 3),
('form6-s3-pa', 'form6-s3', 'pa', 'General Studies', 'Pengajian Am', '#94A3B8', 'book', array['ms']::text[], 'coming_soon', 'Not yet available', 0),
('form6-s3-mt', 'form6-s3', 'mt', 'Mathematics (T)', 'Matematik (T)', '#94A3B8', 'book', array['ms']::text[], 'coming_soon', 'Not yet available', 1),
('form6-s3-ec', 'form6-s3', 'ec', 'Economics', 'Ekonomi', '#94A3B8', 'book', array['ms']::text[], 'coming_soon', 'Not yet available', 2),
('form6-s3-bi', 'form6-s3', 'bi', 'Biology', 'Biologi', '#94A3B8', 'book', array['ms']::text[], 'coming_soon', 'Not yet available', 3),
('f2-bm', 'form2', 'bm', 'Malay Language', 'Bahasa Melayu', '#EF4444', 'pen', array['ms']::text[], 'partial', 'DSKP aspect modules (not textbook units)', 0),
('f2-en', 'form2', 'en', 'English', 'Bahasa Inggeris', '#F472B6', 'chat', array['en']::text[], 'partial', 'DSKP skill modules (not textbook units)', 1),
('f2-mt', 'form2', 'mt', 'Mathematics', 'Matematik', '#7C3AED', 'calculator', array['ms','en']::text[], 'partial', 'KSSM textbook chapters (13)', 2),
('f2-sc', 'form2', 'sc', 'Science', 'Sains', '#34D399', 'flask', array['ms','en']::text[], 'partial', 'KSSM textbook chapters (13)', 3),
('f2-sj', 'form2', 'sj', 'History', 'Sejarah', '#F59E0B', 'scroll', array['ms']::text[], 'partial', 'KSSM textbook chapters (10)', 4),
('f2-gg', 'form2', 'gg', 'Geography', 'Geografi', '#38BDF8', 'globe', array['ms']::text[], 'partial', 'KSSM textbook chapters (11)', 5)
on conflict (id) do update set level_id = excluded.level_id, code = excluded.code, name_en = excluded.name_en, name_ms = excluded.name_ms, color = excluded.color, icon = excluded.icon, instruction_langs = excluded.instruction_langs, status = excluded.status, structure_basis = excluded.structure_basis, sort = excluded.sort;

delete from public.curriculum_refs where level_id = 'form2';
insert into public.curriculum_refs (level_id, subject_id, kind, title, url, note) values
('form2', 'f2-bm', 'dskp', 'DSKP KSSM Bahasa Melayu Tingkatan 2 (BPK, KPM, 2016)', null, 'Standards: Kemahiran Mendengar dan Bertutur, Membaca, Menulis, Aspek Seni Bahasa, Aspek Tatabahasa.'),
('form2', 'f2-bm', 'textbook', 'Buku Teks Bahasa Melayu Tingkatan 2 KSSM (KPM)', null, 'Textbook unit list not yet verified.'),
('form2', 'f2-en', 'dskp', 'DSKP KSSM English Language Form 2 (CEFR-aligned)', null, 'Skills: Listening, Speaking, Reading, Writing, Literature in Action.'),
('form2', 'f2-en', 'scheme', 'Form 2 Scheme of Work', null, 'Form 2 textbook: Pulse 2, Units 6–9 (CEFR A2). Textbook content is copyrighted and not reproduced.'),
('form2', 'f2-mt', 'dskp', 'DSKP KSSM Matematik Tingkatan 2 (Bahagian Pembangunan Kurikulum, KPM)', null, 'Chapter sequence checked via search listings; full document not reachable from build environment.'),
('form2', 'f2-mt', 'textbook', 'Buku Teks Matematik Tingkatan 2 KSSM (KPM)', null, '13 chapters: Pola dan Jujukan … Kebarangkalian Mudah.'),
('form2', 'f2-sc', 'dskp', 'DSKP KSSM Sains Tingkatan 2 (KPM)', null, 'English (DLP) edition also published.'),
('form2', 'f2-sc', 'textbook', 'Buku Teks Sains Tingkatan 2 KSSM (KPM)', null, 'Chapter list corroborated via publisher tables of contents.'),
('form2', 'f2-sj', 'dskp', 'DSKP KSSM Sejarah Tingkatan 2 (KPM)', null, 'Theme: Warisan Negara.'),
('form2', 'f2-sj', 'textbook', 'Buku Teks Sejarah Tingkatan 2 KSSM (KPM)', null, null),
('form2', 'f2-gg', 'dskp', 'DSKP KSSM Geografi Tingkatan 2 (KPM)', null, null),
('form2', 'f2-gg', 'textbook', 'Buku Teks Geografi Tingkatan 2 KSSM (KPM)', null, '11 chapters across Kemahiran Geografi, Geografi Fizikal, Geografi Manusia, Geografi Kawasan, Isu Alam Sekitar, Kerja Lapangan.');

insert into public.chapters (id, subject_id, number, title_ms, title_en, theme, intro, recap, glossary, content_status, verification, source_note, review_status) values
('f2-bm-01', 'f2-bm', 1, 'Seni Bahasa: Simpulan Bahasa dan Peribahasa', 'Language Arts: Idioms and Proverbs', 'Aspek Seni Bahasa / Peribahasa', '{"why":"Peribahasa menjadikan karangan dan pertuturan lebih indah dan bermakna. Dalam peperiksaan, penggunaan peribahasa yang tepat boleh menambah markah.","overview":"Anda akan memahami simpulan bahasa, perumpamaan dan pepatah, serta menggunakannya dalam ayat dan situasi yang betul.","objectives":["Memahami maksud simpulan bahasa","Membezakan jenis peribahasa","Menggunakan peribahasa mengikut situasi"],"keyConcepts":["Simpulan bahasa","Perumpamaan","Pepatah","Maksud kiasan"],"alt":"Idioms and proverbs make writing richer and can earn extra marks."}'::jsonb, '{"summary":["Simpulan bahasa: ungkapan ringkas 2–3 perkataan (ringan tulang).","Perumpamaan: perbandingan dengan bagai/seperti (bagai aur dengan tebing).","Pepatah: ungkapan nasihat (melentur buluh biarlah dari rebungnya)."],"facts":["Gunakan peribahasa yang sesuai dengan situasi, bukan sekadar menghafal.","Tulis maksud dalam ayat sendiri semasa latihan."],"memory":["Bagai/Seperti → Perumpamaan","Dua perkataan → Simpulan bahasa","Nasihat → Pepatah"],"mindmap":{"kind":"tree","root":"Peribahasa","children":[{"label":"Simpulan bahasa","children":["ringan tulang","buah tangan","cakar ayam"]},{"label":"Perumpamaan","children":["Bagai aur dengan tebing","Seperti katak di bawah tempurung"]},{"label":"Pepatah","children":["Melentur buluh…","Sedikit-sedikit…"]}]}}'::jsonb, '[{"term":"Maksud kiasan","meaning":"Maksud tersirat yang berbeza daripada maksud harfiah perkataan.","meaning_alt":"Figurative meaning"}]'::jsonb, 'full', 'needs_review', 'StudyQuest module organised by DSKP aspect (peribahasa within Aspek Seni Bahasa/Tatabahasa). Not mapped to a specific textbook unit yet; Form 2 peribahasa list to be checked against the textbook appendix.', 'published'),
('f2-bm-02', 'f2-bm', 2, 'Tatabahasa: Golongan Kata', 'Grammar: Word Classes', null, '{}'::jsonb, '{}'::jsonb, '[]'::jsonb, 'structure_only', 'needs_review', 'Planned module (Aspek Tatabahasa). Content not yet written.', 'published'),
('f2-bm-03', 'f2-bm', 3, 'Tatabahasa: Ayat dan Imbuhan', 'Grammar: Sentences and Affixes', null, '{}'::jsonb, '{}'::jsonb, '[]'::jsonb, 'structure_only', 'needs_review', 'Planned module (Aspek Tatabahasa). Content not yet written.', 'published'),
('f2-bm-04', 'f2-bm', 4, 'Pemahaman', 'Comprehension', null, '{}'::jsonb, '{}'::jsonb, '[]'::jsonb, 'structure_only', 'needs_review', 'Planned module (Kemahiran Membaca). Content not yet written.', 'published'),
('f2-bm-05', 'f2-bm', 5, 'Penulisan dan Karangan', 'Writing and Essays', null, '{}'::jsonb, '{}'::jsonb, '[]'::jsonb, 'structure_only', 'needs_review', 'Planned module (Kemahiran Menulis). Content not yet written.', 'published'),
('f2-en-01', 'f2-en', 1, 'Tatabahasa: Kala (Tenses)', 'Grammar Focus: Talking about Time (Tenses)', 'Language Awareness / Grammar', '{"why":"Using the right tense makes your writing and speaking clear: readers know whether something already happened, is happening now, or will happen.","overview":"You will review present simple and continuous, past simple and continuous, and two ways to talk about the future.","objectives":["Use present simple for habits and facts","Use present continuous for actions happening now","Use past simple and past continuous to tell stories","Use will and going to for the future"],"keyConcepts":["Present simple","Present continuous","Past simple","Past continuous","will / going to"],"alt":"Modul tatabahasa kala: kini, lampau dan masa depan."}'::jsonb, '{"summary":["Present simple: habits & facts (She goes).","Present continuous: now (She is going).","Past simple: finished actions (She went).","Past continuous: action in progress in the past (She was going).","Future: will (instant decision / opinion), going to (plans / evidence)."],"facts":["He/she/it + verb-s in present simple.","didn''t + base verb (not \"didn''t went\").","Time words help: every day, now, yesterday, while, tomorrow."],"memory":["Signal words: \"Every → Simple\", \"Now/Look → -ing\", \"Yesterday → -ed/irregular\", \"While → was/were -ing\"","Going to = Got a plan"],"mindmap":{"kind":"tree","root":"Tenses","children":[{"label":"Present","children":["Simple: habits, facts","Continuous: now"]},{"label":"Past","children":["Simple: finished","Continuous: in progress"]},{"label":"Future","children":["will: decide now","going to: plan/evidence"]}]}}'::jsonb, '[{"term":"Base verb","meaning":"The simplest form of a verb, e.g. go, eat, play.","meaning_alt":"Kata kerja dasar"},{"term":"Irregular verb","meaning":"A verb that does not add -ed in the past, e.g. go → went.","meaning_alt":"Kata kerja tak sekata"}]'::jsonb, 'full', 'needs_review', 'StudyQuest skill module aligned to the CEFR-aligned Form 2 English DSKP grammar focus (A2/B1 level). Form 2 classes use the Pulse 2 textbook (Units 6–9); this module does not reproduce textbook units.', 'published'),
('f2-en-02', 'f2-en', 2, 'Kosa Kata', 'Vocabulary Builder', null, '{}'::jsonb, '{}'::jsonb, '[]'::jsonb, 'structure_only', 'needs_review', 'Planned module (DSKP Reading/Language Awareness). Content not yet written.', 'published'),
('f2-en-03', 'f2-en', 3, 'Pemahaman', 'Reading Comprehension', null, '{}'::jsonb, '{}'::jsonb, '[]'::jsonb, 'structure_only', 'needs_review', 'Planned module (DSKP Reading). Content not yet written.', 'published'),
('f2-en-04', 'f2-en', 4, 'Penulisan', 'Writing: Emails, Stories and Articles', null, '{}'::jsonb, '{}'::jsonb, '[]'::jsonb, 'structure_only', 'needs_review', 'Planned module (DSKP Writing). Content not yet written.', 'published'),
('f2-en-05', 'f2-en', 5, 'Sastera', 'Literature in Action', null, '{}'::jsonb, '{}'::jsonb, '[]'::jsonb, 'structure_only', 'needs_review', 'Planned module. Literature text titles must be confirmed with the current school list.', 'published'),
('f2-mt-01', 'f2-mt', 1, 'Pola dan Jujukan', 'Patterns and Sequences', null, '{"why":"Patterns are everywhere — in floor tiles, music beats, savings plans and even sunflower seeds. Spotting a pattern lets you predict what comes next without counting everything one by one.","overview":"You will learn to recognise patterns, describe sequences in words and numbers, and write a general rule (the nth term) to find any term quickly.","objectives":["Recognise and describe patterns of number sets and objects","Explain the meaning of a sequence","Identify and describe the pattern of a sequence","Complete and extend sequences","Make generalisations about patterns using numbers, words and algebraic expressions","Determine specific terms of a sequence"],"keyConcepts":["Pattern (pola)","Sequence (jujukan)","Term (sebutan)","Common difference","nth term Tₙ"],"alt":"Pola ada di mana-mana. Dalam bab ini, anda akan mengenal pasti pola, memahami jujukan dan menulis rumus umum sebutan ke-n."}'::jsonb, '{"summary":["A pattern is a list of numbers or objects arranged by a rule.","A sequence is a set of numbers or objects that follow a certain pattern.","An arithmetic pattern adds/subtracts the same number; a geometric pattern multiplies/divides by the same number.","For \"add d\" sequences: Tₙ = a + (n − 1)d."],"facts":["Pascal''s Triangle: each number = sum of the two above.","Fibonacci: each number = sum of the two before (1, 1, 2, 3, 5, 8 …).","Check your rule by substituting n = 1 and n = 2."],"formulas":["Tₙ = a + (n − 1)d","Odd numbers: Tₙ = 2n − 1","Square numbers: Tₙ = n²"],"memory":["\"A Dog Never Lies\": Tₙ = A + (n − 1)D","Fibonacci = \"Friends Add the Two Before\""],"mindmap":{"kind":"tree","root":"Patterns & Sequences","children":[{"label":"Patterns","children":["Odd/even numbers","Pascal''s Triangle","Fibonacci","Shape patterns"]},{"label":"Sequences","children":["Add/subtract","Multiply/divide","Complete & extend"]},{"label":"Generalisation","children":["Words","Tₙ = a + (n − 1)d","Find specific terms"]}]}}'::jsonb, '[{"term":"Pattern","meaning":"An arrangement of numbers or objects that follows a rule.","meaning_alt":"Pola"},{"term":"Sequence","meaning":"A set of numbers or objects arranged following a certain pattern.","meaning_alt":"Jujukan"},{"term":"Term","meaning":"Each number in a sequence.","meaning_alt":"Sebutan"},{"term":"Common difference","meaning":"The fixed amount added each time in an arithmetic sequence.","meaning_alt":"Beza sepunya"}]'::jsonb, 'full', 'source_corroborated', 'Chapter title corroborated by KSSM Matematik Tingkatan 2 textbook listings and DSKP. Subchapter wording to be checked against the printed textbook.', 'published'),
('f2-mt-02', 'f2-mt', 2, 'Pemfaktoran dan Pecahan Algebra', 'Factorisation and Algebraic Fractions', null, '{"why":"Expanding and factorising are the \"undo\" buttons of algebra. They make complicated expressions simpler, and you will use them in every algebra chapter until SPM.","overview":"You will expand brackets, factorise expressions in several ways, and add, subtract, multiply and divide algebraic fractions.","objectives":["Explain the meaning of expansion of two algebraic expressions","Expand two algebraic expressions","Explain the meaning of factorisation","Factorise algebraic expressions using various methods","Perform addition, subtraction, multiplication and division of algebraic expressions involving fractions"],"keyConcepts":["Expansion (kembangan)","Factor (faktor)","HCF","Difference of two squares","Algebraic fraction"],"alt":"Kembangan dan pemfaktoran ialah proses songsang. Anda juga akan mempermudahkan pecahan algebra."}'::jsonb, '{"summary":["Expansion multiplies out brackets.","Factorisation writes an expression as a product of factors — the reverse of expansion.","Algebraic fractions follow the same rules as number fractions."],"facts":["(a + b)² = a² + 2ab + b² (don''t forget the middle term!)","a² − b² = (a + b)(a − b)","Always take out the HCF first."],"formulas":["a(b + c) = ab + ac","(a + b)(c + d) = ac + ad + bc + bd","(a + b)² = a² + 2ab + b²","(a − b)² = a² − 2ab + b²","a² − b² = (a + b)(a − b)"],"memory":["FOIL = First, Outer, Inner, Last","Factorising order: HCF → difference of squares → trinomial → grouping"],"mindmap":{"kind":"tree","root":"Factorisation & Algebraic Fractions","children":[{"label":"Expansion","children":["Single bracket","Two brackets (FOIL)","Perfect squares"]},{"label":"Factorisation","children":["HCF","a² − b²","x² + bx + c","Grouping"]},{"label":"Algebraic fractions","children":["+ − (common denominator)","× ÷ (cancel first)"]}]}}'::jsonb, '[{"term":"Expansion","meaning":"Multiplying out an expression to remove the brackets.","meaning_alt":"Kembangan"},{"term":"Factorisation","meaning":"Writing an expression as a product of its factors.","meaning_alt":"Pemfaktoran"},{"term":"HCF","meaning":"Highest common factor — the biggest factor shared by all terms.","meaning_alt":"FSTB (faktor sepunya terbesar)"}]'::jsonb, 'full', 'source_corroborated', 'Chapter title corroborated by DSKP/textbook listings. Subchapter titles are from the KSSM structure as commonly published and need checking against the printed textbook.', 'published'),
('f2-mt-03', 'f2-mt', 3, 'Rumus Algebra', 'Algebraic Formulae', null, '{}'::jsonb, '{}'::jsonb, '[]'::jsonb, 'structure_only', 'source_corroborated', null, 'published'),
('f2-mt-04', 'f2-mt', 4, 'Poligon', 'Polygons', null, '{}'::jsonb, '{}'::jsonb, '[]'::jsonb, 'structure_only', 'source_corroborated', null, 'published'),
('f2-mt-05', 'f2-mt', 5, 'Bulatan', 'Circles', null, '{}'::jsonb, '{}'::jsonb, '[]'::jsonb, 'structure_only', 'source_corroborated', null, 'published'),
('f2-mt-06', 'f2-mt', 6, 'Bentuk Geometri Tiga Dimensi', 'Three-Dimensional Geometrical Shapes', null, '{}'::jsonb, '{}'::jsonb, '[]'::jsonb, 'structure_only', 'source_corroborated', null, 'published'),
('f2-mt-07', 'f2-mt', 7, 'Koordinat', 'Coordinates', null, '{}'::jsonb, '{}'::jsonb, '[]'::jsonb, 'structure_only', 'source_corroborated', null, 'published'),
('f2-mt-08', 'f2-mt', 8, 'Graf Fungsi', 'Graphs of Functions', null, '{}'::jsonb, '{}'::jsonb, '[]'::jsonb, 'structure_only', 'source_corroborated', null, 'published'),
('f2-mt-09', 'f2-mt', 9, 'Laju dan Pecutan', 'Speed and Acceleration', null, '{}'::jsonb, '{}'::jsonb, '[]'::jsonb, 'structure_only', 'source_corroborated', null, 'published'),
('f2-mt-10', 'f2-mt', 10, 'Kecerunan Garis Lurus', 'Gradient of a Straight Line', null, '{}'::jsonb, '{}'::jsonb, '[]'::jsonb, 'structure_only', 'source_corroborated', null, 'published'),
('f2-mt-11', 'f2-mt', 11, 'Transformasi Isometri', 'Isometric Transformations', null, '{}'::jsonb, '{}'::jsonb, '[]'::jsonb, 'structure_only', 'source_corroborated', null, 'published'),
('f2-mt-12', 'f2-mt', 12, 'Sukatan Kecenderungan Memusat', 'Measures of Central Tendencies', null, '{}'::jsonb, '{}'::jsonb, '[]'::jsonb, 'structure_only', 'source_corroborated', null, 'published'),
('f2-mt-13', 'f2-mt', 13, 'Kebarangkalian Mudah', 'Simple Probability', null, '{}'::jsonb, '{}'::jsonb, '[]'::jsonb, 'structure_only', 'source_corroborated', null, 'published'),
('f2-sc-01', 'f2-sc', 1, 'Biodiversiti', 'Biodiversity', 'Penyenggaraan dan Kesinambungan Hidup', '{"why":"Malaysia is one of the world''s 17 \"megadiverse\" countries. Knowing how organisms are grouped helps us protect them — and helps scientists find new food and medicine.","overview":"You will discover what biodiversity is, why it matters, and how scientists classify organisms using shared features and dichotomous keys.","objectives":["Explain the diversity of organisms in an ecosystem","Describe the importance of biodiversity","Classify organisms based on common characteristics","Construct and use a simple dichotomous key"],"keyConcepts":["Biodiversity (biodiversiti)","Classification (pengelasan)","Vertebrate / invertebrate","Monocot / dicot","Dichotomous key"],"alt":"Malaysia kaya dengan biodiversiti. Bab ini menerangkan kepelbagaian organisma dan cara mengelaskannya."}'::jsonb, '{"summary":["Biodiversity is the variety of organisms on Earth.","It provides food, medicine, raw materials and balance in nature.","Organisms are classified by common characteristics.","A dichotomous key identifies organisms using pairs of contrasting features."],"facts":["Vertebrates: fish, amphibians, reptiles, birds, mammals.","Monocots: parallel veins, fibrous roots. Dicots: network veins, tap root.","Insects have 6 legs; spiders have 8."],"memory":["Vertebrate groups: \"Fat Alligators Run Badly, Mostly\" → Fish, Amphibians, Reptiles, Birds, Mammals","MONO = one seed leaf, Parallel lines like a ruler; DI = two seed leaves, Network like a map"],"mindmap":{"kind":"tree","root":"Biodiversity","children":[{"label":"Diversity","children":["Variety of organisms","Importance","Threats","Conservation"]},{"label":"Animals","children":["Vertebrates (5 groups)","Invertebrates"]},{"label":"Plants","children":["Flowering: monocot / dicot","Non-flowering"]},{"label":"Tools","children":["Dichotomous key"]}]}}'::jsonb, '[{"term":"Biodiversity","meaning":"The variety of living organisms on Earth.","meaning_alt":"Biodiversiti"},{"term":"Classification","meaning":"Grouping organisms based on common characteristics.","meaning_alt":"Pengelasan"},{"term":"Vertebrate","meaning":"An animal with a backbone.","meaning_alt":"Vertebrata"},{"term":"Dichotomous key","meaning":"A tool that identifies organisms using pairs of contrasting features.","meaning_alt":"Kekunci dikotomi"}]'::jsonb, 'full', 'source_corroborated', 'Chapter and both subchapter titles corroborated by textbook content listings (Kepelbagaian Organisma; Pengelasan Organisma).', 'published'),
('f2-sc-02', 'f2-sc', 2, 'Ekosistem', 'Ecosystem', 'Penyenggaraan dan Kesinambungan Hidup', '{}'::jsonb, '{}'::jsonb, '[]'::jsonb, 'structure_only', 'source_corroborated', 'Chapter title corroborated by publisher table of contents. Subchapter list awaiting verification against the KPM textbook — not shown until confirmed.', 'published'),
('f2-sc-03', 'f2-sc', 3, 'Nutrisi', 'Nutrition', 'Penyenggaraan dan Kesinambungan Hidup', '{}'::jsonb, '{}'::jsonb, '[]'::jsonb, 'structure_only', 'source_corroborated', 'Chapter title corroborated by publisher table of contents. Subchapter list awaiting verification against the KPM textbook — not shown until confirmed.', 'published'),
('f2-sc-04', 'f2-sc', 4, 'Kesihatan Manusia', 'Human Health', 'Penyenggaraan dan Kesinambungan Hidup', '{}'::jsonb, '{}'::jsonb, '[]'::jsonb, 'structure_only', 'source_corroborated', 'Chapter title corroborated by publisher table of contents. Subchapter list awaiting verification against the KPM textbook — not shown until confirmed.', 'published'),
('f2-sc-05', 'f2-sc', 5, 'Air dan Larutan', 'Water and Solution', null, '{}'::jsonb, '{}'::jsonb, '[]'::jsonb, 'structure_only', 'source_corroborated', 'Subchapters 5.2 and 5.3 corroborated by publisher listings; 5.1 pending.', 'published'),
('f2-sc-06', 'f2-sc', 6, 'Asid dan Alkali', 'Acid and Alkali', null, '{}'::jsonb, '{}'::jsonb, '[]'::jsonb, 'structure_only', 'source_corroborated', 'Chapter title corroborated by publisher table of contents. Subchapter list awaiting verification against the KPM textbook — not shown until confirmed.', 'published'),
('f2-sc-07', 'f2-sc', 7, 'Keelektrikan dan Kemagnetan', 'Electricity and Magnetism', null, '{}'::jsonb, '{}'::jsonb, '[]'::jsonb, 'structure_only', 'source_corroborated', 'Chapter title corroborated by publisher table of contents. Subchapter list awaiting verification against the KPM textbook — not shown until confirmed.', 'published'),
('f2-sc-08', 'f2-sc', 8, 'Daya dan Gerakan', 'Force and Motion', null, '{}'::jsonb, '{}'::jsonb, '[]'::jsonb, 'structure_only', 'source_corroborated', 'Subchapters corroborated by publisher listings.', 'published'),
('f2-sc-09', 'f2-sc', 9, 'Haba', 'Heat', null, '{}'::jsonb, '{}'::jsonb, '[]'::jsonb, 'structure_only', 'source_corroborated', 'Subchapters corroborated by publisher listings.', 'published'),
('f2-sc-10', 'f2-sc', 10, 'Gelombang Bunyi', 'Sound Waves', null, '{}'::jsonb, '{}'::jsonb, '[]'::jsonb, 'structure_only', 'source_corroborated', 'Subchapters corroborated by publisher listings.', 'published'),
('f2-sc-11', 'f2-sc', 11, 'Bintang dan Galaksi dalam Alam Semesta', 'Stars and Galaxies in the Universe', null, '{}'::jsonb, '{}'::jsonb, '[]'::jsonb, 'structure_only', 'source_corroborated', 'Chapter title corroborated by publisher table of contents. Subchapter list awaiting verification against the KPM textbook — not shown until confirmed.', 'published'),
('f2-sc-12', 'f2-sc', 12, 'Sistem Suria', 'Solar System', null, '{}'::jsonb, '{}'::jsonb, '[]'::jsonb, 'structure_only', 'source_corroborated', 'Chapter title corroborated by publisher table of contents. Subchapter list awaiting verification against the KPM textbook — not shown until confirmed.', 'published'),
('f2-sc-13', 'f2-sc', 13, 'Meteoroid, Asteroid, Komet', 'Meteoroids, Asteroids, Comets', null, '{}'::jsonb, '{}'::jsonb, '[]'::jsonb, 'structure_only', 'source_corroborated', 'Chapter title corroborated by publisher table of contents. Subchapter list awaiting verification against the KPM textbook — not shown until confirmed.', 'published'),
('f2-sj-01', 'f2-sj', 1, 'Kerajaan Alam Melayu', 'Kingdoms of the Malay World', 'Warisan Negara', '{"why":"Sebelum Kesultanan Melayu Melaka, sudah wujud kerajaan-kerajaan hebat di Alam Melayu. Memahami mereka membantu kita menghargai warisan negara.","overview":"Anda akan mengenali konsep Alam Melayu, kerajaan awal seperti Funan dan Kedah Tua, kerajaan masyhur seperti Srivijaya, Angkor dan Majapahit, serta hubungan mereka dengan kerajaan luar.","objectives":["Menerangkan konsep Alam Melayu","Menjelaskan kewujudan kerajaan awal di Alam Melayu","Menghuraikan kerajaan yang masyhur di Alam Melayu","Menjelaskan hubungan kerajaan Alam Melayu dengan kerajaan luar"],"keyConcepts":["Alam Melayu","Kerajaan maritim","Kerajaan agraria","Entrepot","Hubungan diplomatik"],"alt":"Before the Melaka Sultanate, great kingdoms already existed in the Malay World."}'::jsonb, '{"summary":["Alam Melayu ialah kawasan luas di Asia Tenggara yang strategik di antara China dan India.","Kerajaan awal: Funan, Champa, Kedah Tua, Gangga Nagara.","Kerajaan masyhur: Srivijaya (maritim), Angkor (agraria), Majapahit.","Hubungan dengan China, India, Arab dan Parsi membawa perdagangan dan pengaruh budaya."],"facts":["Srivijaya berpusat di Palembang.","Angkor Wat dibina oleh kerajaan Angkor.","Majapahit diasaskan di Jawa Timur (1293).","Lembah Bujang & Sungai Batu = Kedah Tua."],"memory":["\"Fun Sri Angkat Maja\" → Funan, Srivijaya, Angkor, Majapahit (kronologi)","Maritim = Laut (Srivijaya); Agraria = Sawah (Angkor)"],"mindmap":{"kind":"tree","root":"Kerajaan Alam Melayu","children":[{"label":"Konsep","children":["Kawasan luas","Laluan China–India","Angin monsun"]},{"label":"Kerajaan awal","children":["Funan","Champa","Kedah Tua","Gangga Nagara"]},{"label":"Kerajaan masyhur","children":["Srivijaya","Angkor","Majapahit"]},{"label":"Hubungan luar","children":["China","India","Arab & Parsi"]}]}}'::jsonb, '[{"term":"Entrepot","meaning":"Pelabuhan persinggahan tempat barang dikumpul dan diedarkan semula.","meaning_alt":"Entrepôt / transit port"},{"term":"Kerajaan maritim","meaning":"Kerajaan yang ekonominya bergantung pada laut dan perdagangan.","meaning_alt":"Maritime kingdom"},{"term":"Kerajaan agraria","meaning":"Kerajaan yang ekonominya bergantung pada pertanian.","meaning_alt":"Agrarian kingdom"}]'::jsonb, 'full', 'source_corroborated', 'Chapter title corroborated by DSKP/textbook listings. DSKP content focus: konsep Alam Melayu, kerajaan awal, kerajaan masyhur, hubungan dengan kerajaan luar. Exact subchapter wording needs textbook check.', 'published'),
('f2-sj-02', 'f2-sj', 2, 'Sistem Pemerintahan dan Kegiatan Ekonomi Masyarakat Kerajaan Alam Melayu', 'Government System and Economic Activities of the Malay World Kingdoms', null, '{}'::jsonb, '{}'::jsonb, '[]'::jsonb, 'structure_only', 'source_corroborated', 'Chapter title corroborated by search listings of the DSKP/textbook; subchapter list awaiting verification.', 'published'),
('f2-sj-03', 'f2-sj', 3, 'Sosiobudaya Masyarakat Kerajaan Alam Melayu', 'Socio-culture of the Malay World Kingdoms', null, '{}'::jsonb, '{}'::jsonb, '[]'::jsonb, 'structure_only', 'source_corroborated', 'Chapter title corroborated by search listings of the DSKP/textbook; subchapter list awaiting verification.', 'published'),
('f2-sj-04', 'f2-sj', 4, 'Agama, Kepercayaan dan Keunikan Warisan Masyarakat Kerajaan Alam Melayu', 'Religion, Beliefs and Unique Heritage of the Malay World', null, '{}'::jsonb, '{}'::jsonb, '[]'::jsonb, 'structure_only', 'source_corroborated', 'Chapter title corroborated by search listings of the DSKP/textbook; subchapter list awaiting verification.', 'published'),
('f2-sj-05', 'f2-sj', 5, 'Kesultanan Melayu Melaka', 'The Melaka Malay Sultanate', null, '{}'::jsonb, '{}'::jsonb, '[]'::jsonb, 'structure_only', 'source_corroborated', 'Chapter title corroborated by search listings of the DSKP/textbook; subchapter list awaiting verification.', 'published'),
('f2-sj-06', 'f2-sj', 6, 'Kesultanan Johor Riau', 'The Johor-Riau Sultanate', null, '{}'::jsonb, '{}'::jsonb, '[]'::jsonb, 'structure_only', 'source_corroborated', 'Chapter title corroborated by search listings of the DSKP/textbook; subchapter list awaiting verification.', 'published'),
('f2-sj-07', 'f2-sj', 7, 'Kesultanan Pahang, Perak, Terengganu dan Selangor', 'The Sultanates of Pahang, Perak, Terengganu and Selangor', null, '{}'::jsonb, '{}'::jsonb, '[]'::jsonb, 'structure_only', 'needs_review', 'Title from a secondary listing; needs textbook check.', 'published'),
('f2-sj-08', 'f2-sj', 8, 'Kerajaan Kedah, Kelantan, Negeri Sembilan dan Perlis', 'The Kingdoms of Kedah, Kelantan, Negeri Sembilan and Perlis', null, '{}'::jsonb, '{}'::jsonb, '[]'::jsonb, 'structure_only', 'source_corroborated', 'Chapter title corroborated by search listings of the DSKP/textbook; subchapter list awaiting verification.', 'published'),
('f2-sj-09', 'f2-sj', 9, 'Warisan Kerajaan Kedah, Kelantan, Negeri Sembilan dan Perlis', 'Heritage of Kedah, Kelantan, Negeri Sembilan and Perlis', null, '{}'::jsonb, '{}'::jsonb, '[]'::jsonb, 'structure_only', 'needs_review', 'Title inferred from DSKP outline heading; needs textbook check.', 'published'),
('f2-sj-10', 'f2-sj', 10, 'Sarawak dan Sabah', 'Sarawak and Sabah', null, '{}'::jsonb, '{}'::jsonb, '[]'::jsonb, 'structure_only', 'source_corroborated', 'Chapter title corroborated by search listings of the DSKP/textbook; subchapter list awaiting verification.', 'published'),
('f2-gg-01', 'f2-gg', 1, 'Skala dan Jarak', 'Scale and Distance', 'Kemahiran Geografi', '{"why":"Peta membantu kita merancang perjalanan, mencari lokasi dan memahami kawasan. Tanpa skala, kita tidak tahu sejauh mana sesuatu tempat sebenarnya.","overview":"Anda akan belajar jenis-jenis skala, menukar skala, dan mengukur jarak lurus serta jarak tidak lurus di peta.","objectives":["Menyatakan maksud skala","Mengenal pasti jenis-jenis skala","Menukar skala dari satu bentuk ke bentuk lain","Mengukur dan mengira jarak lurus dan jarak tidak lurus"],"keyConcepts":["Skala pecahan wakilan","Skala penyataan","Skala lurus","Jarak lurus","Jarak tidak lurus"],"alt":"Maps help us plan journeys. This chapter covers types of scale and measuring distances."}'::jsonb, '{"summary":["Skala = nisbah jarak di peta kepada jarak sebenar.","Tiga jenis: pecahan wakilan, penyataan, lurus.","Jarak lurus: pembaris. Jarak tidak lurus: benang/jalur kertas."],"facts":["1 km = 100 000 cm","1 : 50 000 → 1 cm mewakili 0.5 km","Skala besar = lebih terperinci, kawasan kecil"],"formulas":["Jarak sebenar = jarak di peta × penyebut skala","km = cm ÷ 100 000"],"memory":["\"Lima kosong, buang lima\" → bahagi 100 000 untuk dapat km","Penyebut KECIL = skala BESAR = butiran BANYAK"],"mindmap":{"kind":"tree","root":"Skala dan Jarak","children":[{"label":"Skala","children":["Pecahan wakilan","Penyataan","Lurus","Penukaran"]},{"label":"Jarak","children":["Lurus (pembaris)","Tidak lurus (benang)","Kira jarak sebenar"]}]}}'::jsonb, '[{"term":"Skala","meaning":"Nisbah antara jarak di peta dengan jarak sebenar.","meaning_alt":"Scale"},{"term":"Pecahan wakilan","meaning":"Skala dalam bentuk nisbah seperti 1 : 50 000.","meaning_alt":"Representative fraction"}]'::jsonb, 'full', 'source_corroborated', 'Chapter title corroborated by multiple textbook listings. Subchapter titles need textbook check.', 'published'),
('f2-gg-02', 'f2-gg', 2, 'Peta Topografi', 'Topographic Maps', 'Kemahiran Geografi', '{}'::jsonb, '{}'::jsonb, '[]'::jsonb, 'structure_only', 'source_corroborated', 'Chapter title corroborated by multiple listings; subchapters awaiting verification.', 'published'),
('f2-gg-03', 'f2-gg', 3, 'Pergerakan Bumi dan Kesannya terhadap Cuaca dan Iklim', 'Earth''s Movements and Their Effects on Weather and Climate', 'Geografi Fizikal', '{}'::jsonb, '{}'::jsonb, '[]'::jsonb, 'structure_only', 'needs_review', 'Title paraphrased from a search summary; exact wording needs textbook check.', 'published'),
('f2-gg-04', 'f2-gg', 4, 'Cuaca dan Iklim di Malaysia', 'Weather and Climate in Malaysia', 'Geografi Fizikal', '{}'::jsonb, '{}'::jsonb, '[]'::jsonb, 'structure_only', 'source_corroborated', 'Chapter title corroborated by multiple listings; subchapters awaiting verification.', 'published'),
('f2-gg-05', 'f2-gg', 5, 'Pengangkutan di Malaysia', 'Transportation in Malaysia', 'Geografi Manusia', '{}'::jsonb, '{}'::jsonb, '[]'::jsonb, 'structure_only', 'source_corroborated', 'Chapter title corroborated by multiple listings; subchapters awaiting verification.', 'published'),
('f2-gg-06', 'f2-gg', 6, 'Telekomunikasi di Malaysia', 'Telecommunication in Malaysia', 'Geografi Manusia', '{}'::jsonb, '{}'::jsonb, '[]'::jsonb, 'structure_only', 'source_corroborated', 'Chapter title corroborated by multiple listings; subchapters awaiting verification.', 'published'),
('f2-gg-07', 'f2-gg', 7, 'Kepelbagaian Iklim dan Pengaruhnya terhadap Kegiatan Manusia di Asia', 'Climate Diversity and Its Influence on Human Activities in Asia', 'Geografi Kawasan', '{}'::jsonb, '{}'::jsonb, '[]'::jsonb, 'structure_only', 'source_corroborated', 'Chapter title corroborated by multiple listings; subchapters awaiting verification.', 'published'),
('f2-gg-08', 'f2-gg', 8, 'Jenis dan Kemajuan Pengangkutan di Asia', 'Types and Development of Transportation in Asia', 'Geografi Kawasan', '{}'::jsonb, '{}'::jsonb, '[]'::jsonb, 'structure_only', 'source_corroborated', 'Chapter title corroborated by multiple listings; subchapters awaiting verification.', 'published'),
('f2-gg-09', 'f2-gg', 9, 'Pemanasan Global', 'Global Warming', 'Isu dan Pengurusan Alam Sekitar', '{}'::jsonb, '{}'::jsonb, '[]'::jsonb, 'structure_only', 'source_corroborated', 'Chapter title corroborated by multiple listings; subchapters awaiting verification.', 'published'),
('f2-gg-10', 'f2-gg', 10, 'Teknologi Hijau', 'Green Technology', 'Isu dan Pengurusan Alam Sekitar', '{}'::jsonb, '{}'::jsonb, '[]'::jsonb, 'structure_only', 'source_corroborated', 'Chapter title corroborated by multiple listings; subchapters awaiting verification.', 'published'),
('f2-gg-11', 'f2-gg', 11, 'Panduan Kerja Lapangan', 'Fieldwork Guide', 'Kerja Lapangan', '{}'::jsonb, '{}'::jsonb, '[]'::jsonb, 'structure_only', 'source_corroborated', 'Chapter title corroborated by multiple listings; subchapters awaiting verification.', 'published')
on conflict (id) do update set subject_id = excluded.subject_id, number = excluded.number, title_ms = excluded.title_ms, title_en = excluded.title_en, theme = excluded.theme, intro = excluded.intro, recap = excluded.recap, glossary = excluded.glossary, content_status = excluded.content_status, verification = excluded.verification, source_note = excluded.source_note, review_status = excluded.review_status;

insert into public.subchapters (id, chapter_id, number, title_ms, title_en, sort, verification) values
('f2-bm-01-1', 'f2-bm-01', '1.1', 'Simpulan Bahasa', 'Idioms (Simpulan Bahasa)', 0, 'needs_review'),
('f2-bm-01-2', 'f2-bm-01', '1.2', 'Perumpamaan dan Pepatah', 'Similes and Proverbs', 1, 'needs_review'),
('f2-en-01-1', 'f2-en-01', '1.1', 'Kala Kini', 'Present Simple and Present Continuous', 0, 'needs_review'),
('f2-en-01-2', 'f2-en-01', '1.2', 'Kala Lampau', 'Past Simple and Past Continuous', 1, 'needs_review'),
('f2-en-01-3', 'f2-en-01', '1.3', 'Masa Depan', 'Talking about the Future', 2, 'needs_review'),
('f2-mt-01-1', 'f2-mt-01', '1.1', 'Pola', 'Patterns', 0, 'source_corroborated'),
('f2-mt-01-2', 'f2-mt-01', '1.2', 'Jujukan', 'Sequences', 1, 'source_corroborated'),
('f2-mt-01-3', 'f2-mt-01', '1.3', 'Pola dan Jujukan', 'Patterns and Sequences', 2, 'needs_review'),
('f2-mt-02-1', 'f2-mt-02', '2.1', 'Kembangan', 'Expansion', 0, 'needs_review'),
('f2-mt-02-2', 'f2-mt-02', '2.2', 'Pemfaktoran', 'Factorisation', 1, 'needs_review'),
('f2-mt-02-3', 'f2-mt-02', '2.3', 'Ungkapan Algebra dan Hukum Operasi Asas Aritmetik', 'Algebraic Expressions and Laws of Basic Arithmetic Operations', 2, 'needs_review'),
('f2-mt-03-1', 'f2-mt-03', '3.1', 'Rumus Algebra', 'Algebraic Formulae', 0, 'needs_review'),
('f2-mt-04-1', 'f2-mt-04', '4.1', 'Poligon Sekata', 'Regular Polygons', 0, 'needs_review'),
('f2-mt-04-2', 'f2-mt-04', '4.2', 'Sudut Pedalaman dan Sudut Peluaran Poligon', 'Interior Angles and Exterior Angles of Polygons', 1, 'needs_review'),
('f2-mt-05-1', 'f2-mt-05', '5.1', 'Sifat-sifat Bulatan', 'Properties of Circles', 0, 'needs_review'),
('f2-mt-05-2', 'f2-mt-05', '5.2', 'Sifat Simetri Perentas', 'Symmetry and Chords', 1, 'needs_review'),
('f2-mt-05-3', 'f2-mt-05', '5.3', 'Lilitan dan Luas Bulatan', 'Circumference and Area of a Circle', 2, 'needs_review'),
('f2-mt-06-1', 'f2-mt-06', '6.1', 'Sifat Geometri Bentuk Tiga Dimensi', 'Geometric Properties of Three-Dimensional Shapes', 0, 'needs_review'),
('f2-mt-06-2', 'f2-mt-06', '6.2', 'Bentangan Bentuk Tiga Dimensi', 'Nets of Three-Dimensional Shapes', 1, 'needs_review'),
('f2-mt-06-3', 'f2-mt-06', '6.3', 'Luas Permukaan Bentuk Tiga Dimensi', 'Surface Area of Three-Dimensional Shapes', 2, 'needs_review'),
('f2-mt-06-4', 'f2-mt-06', '6.4', 'Isi Padu Bentuk Tiga Dimensi', 'Volume of Three-Dimensional Shapes', 3, 'needs_review'),
('f2-mt-07-1', 'f2-mt-07', '7.1', 'Jarak dalam Sistem Koordinat Cartes', 'Distance in the Cartesian Coordinate System', 0, 'needs_review'),
('f2-mt-07-2', 'f2-mt-07', '7.2', 'Titik Tengah dalam Sistem Koordinat Cartes', 'Midpoint in the Cartesian Coordinate System', 1, 'needs_review'),
('f2-mt-07-3', 'f2-mt-07', '7.3', 'Sistem Koordinat Cartes', 'The Cartesian Coordinate System', 2, 'needs_review'),
('f2-mt-08-1', 'f2-mt-08', '8.1', 'Fungsi', 'Functions', 0, 'needs_review'),
('f2-mt-08-2', 'f2-mt-08', '8.2', 'Graf Fungsi', 'Graphs of Functions', 1, 'needs_review'),
('f2-mt-09-1', 'f2-mt-09', '9.1', 'Laju', 'Speed', 0, 'needs_review'),
('f2-mt-09-2', 'f2-mt-09', '9.2', 'Pecutan', 'Acceleration', 1, 'needs_review'),
('f2-mt-10-1', 'f2-mt-10', '10.1', 'Kecerunan', 'Gradient', 0, 'needs_review'),
('f2-mt-11-1', 'f2-mt-11', '11.1', 'Transformasi', 'Transformations', 0, 'needs_review'),
('f2-mt-11-2', 'f2-mt-11', '11.2', 'Translasi', 'Translation', 1, 'needs_review'),
('f2-mt-11-3', 'f2-mt-11', '11.3', 'Pantulan', 'Reflection', 2, 'needs_review'),
('f2-mt-11-4', 'f2-mt-11', '11.4', 'Putaran', 'Rotation', 3, 'needs_review'),
('f2-mt-11-5', 'f2-mt-11', '11.5', 'Translasi, Pantulan dan Putaran sebagai Isometri', 'Translation, Reflection and Rotation as an Isometry', 4, 'needs_review'),
('f2-mt-11-6', 'f2-mt-11', '11.6', 'Simetri Putaran', 'Rotational Symmetry', 5, 'needs_review'),
('f2-mt-12-1', 'f2-mt-12', '12.1', 'Sukatan Kecenderungan Memusat', 'Measures of Central Tendencies', 0, 'needs_review'),
('f2-mt-13-1', 'f2-mt-13', '13.1', 'Kebarangkalian Eksperimen', 'Experimental Probability', 0, 'needs_review'),
('f2-mt-13-2', 'f2-mt-13', '13.2', 'Kebarangkalian Teori yang Melibatkan Kesudahan Sama Boleh Jadi', 'Probability Theory Involving Equally Likely Outcomes', 1, 'needs_review'),
('f2-mt-13-3', 'f2-mt-13', '13.3', 'Kebarangkalian Peristiwa Pelengkap', 'Probability of the Complement of an Event', 2, 'needs_review'),
('f2-mt-13-4', 'f2-mt-13', '13.4', 'Kebarangkalian Mudah', 'Simple Probability', 3, 'needs_review'),
('f2-sc-01-1', 'f2-sc-01', '1.1', 'Kepelbagaian Organisma', 'Diversity of Organisms', 0, 'source_corroborated'),
('f2-sc-01-2', 'f2-sc-01', '1.2', 'Pengelasan Organisma', 'Classification of Organisms', 1, 'source_corroborated'),
('f2-sc-05-2', 'f2-sc-05', '5.2', 'Larutan dan Kadar Keterlarutan', 'Solution and Rate of Solubility', 0, 'source_corroborated'),
('f2-sc-05-3', 'f2-sc-05', '5.3', 'Kaedah Pembersihan dan Sistem Bekalan Air', 'Water Purification and Water Supply', 1, 'needs_review'),
('f2-sc-08-1', 'f2-sc-08', '8.1', 'Daya', 'Force', 0, 'source_corroborated'),
('f2-sc-08-2', 'f2-sc-08', '8.2', 'Kesan Daya', 'Effects of Force', 1, 'source_corroborated'),
('f2-sc-09-1', 'f2-sc-09', '9.1', 'Hubungan antara Suhu dengan Haba', 'Relationship between Temperature and Heat', 0, 'source_corroborated'),
('f2-sc-09-2', 'f2-sc-09', '9.2', 'Pengaliran Haba dan Keseimbangan Terma', 'Heat Flow and Thermal Equilibrium', 1, 'source_corroborated'),
('f2-sc-09-3', 'f2-sc-09', '9.3', 'Pengembangan dan Pengecutan Jirim', 'Expansion and Contraction of Matter', 2, 'source_corroborated'),
('f2-sc-10-1', 'f2-sc-10', '10.1', 'Ciri Gelombang Bunyi', 'Characteristics of Sound Waves', 0, 'source_corroborated'),
('f2-sc-10-2', 'f2-sc-10', '10.2', 'Kekuatan dan Ketangsingan Bunyi', 'Loudness and Pitch of Sound', 1, 'source_corroborated'),
('f2-sc-10-3', 'f2-sc-10', '10.3', 'Fenomena dan Aplikasi Pantulan Gelombang Bunyi', 'Phenomena and Applications of Reflection of Sound Waves', 2, 'source_corroborated'),
('f2-sj-01-1', 'f2-sj-01', '1.1', 'Konsep Alam Melayu', 'The Concept of the Malay World', 0, 'source_corroborated'),
('f2-sj-01-2', 'f2-sj-01', '1.2', 'Kerajaan Awal di Alam Melayu', 'Early Kingdoms in the Malay World', 1, 'source_corroborated'),
('f2-sj-01-3', 'f2-sj-01', '1.3', 'Kerajaan Alam Melayu yang Masyhur', 'Renowned Kingdoms of the Malay World', 2, 'source_corroborated'),
('f2-sj-01-4', 'f2-sj-01', '1.4', 'Hubungan Kerajaan Alam Melayu dengan Kerajaan Luar', 'Relations with Foreign Kingdoms', 3, 'source_corroborated'),
('f2-gg-01-1', 'f2-gg-01', '1.1', 'Skala', 'Scale', 0, 'needs_review'),
('f2-gg-01-2', 'f2-gg-01', '1.2', 'Mengukur Jarak', 'Measuring Distance', 1, 'needs_review')
on conflict (id) do update set chapter_id = excluded.chapter_id, number = excluded.number, title_ms = excluded.title_ms, title_en = excluded.title_en, sort = excluded.sort, verification = excluded.verification;

insert into public.lessons (id, subchapter_id, lang, cards, review_status, origin) values
('f2-bm-01-1', 'f2-bm-01-1', 'ms', '[{"type":"concept","title":"Apakah simpulan bahasa?","body":"**Simpulan bahasa** ialah **ungkapan ringkas** (biasanya dua atau tiga perkataan) yang mempunyai **maksud kiasan**.","alt":"An idiom is a short fixed phrase with a figurative meaning.","visual":{"kind":"boxes","terms":["ringan tulang","buah tangan","mulut murai"]}},{"type":"term","term":"ringan tulang","meaning":"rajin bekerja","alt":"hardworking"},{"type":"term","term":"panjang tangan","meaning":"suka mencuri","alt":"likes to steal"},{"type":"example","title":"Dalam ayat","problem":"Bina ayat dengan \"kaki bangku\".","steps":["Maksud: tidak pandai bermain bola","Pastikan konteks ayat menunjukkan maksud itu"],"answer":"Walaupun Hafiz kaki bangku, dia tetap bersemangat menyertai latihan bola sepak."},{"type":"check","qid":"f2-bm-01-q-sb-def"},{"type":"check","qid":"f2-bm-01-q-sb-ctx-1"},{"type":"memory","title":"Helah","body":"Bayangkan gambarnya: **ringan tulang** — tulang ringan, mudah bergerak, jadi **rajin**!"}]'::jsonb, 'published', 'authored'),
('f2-bm-01-2', 'f2-bm-01-2', 'ms', '[{"type":"concept","title":"Perumpamaan","body":"**Perumpamaan** membandingkan sesuatu menggunakan perkataan **bagai, seperti, umpama, laksana**.\nContoh: **Bagai aur dengan tebing** — hidup saling tolong-menolong."},{"type":"concept","title":"Pepatah","body":"**Pepatah** ialah ungkapan yang mengandungi **nasihat atau pengajaran**.\nContoh: **Melentur buluh biarlah dari rebungnya** — mendidik biarlah sejak kecil."},{"type":"realworld","title":"Dalam karangan","body":"Karangan tentang **perpaduan**? Gunakan \"**Bulat air kerana pembetung, bulat manusia kerana muafakat**\". Tentang **menabung**? \"**Sedikit-sedikit, lama-lama jadi bukit**\"."},{"type":"check","qid":"f2-bm-01-q-pb-def"},{"type":"check","qid":"f2-bm-01-q-pb-ctx-1"},{"type":"memory","title":"Ingat","body":"**Bagai/Seperti → Perumpamaan. Nasihat → Pepatah.**"}]'::jsonb, 'published', 'authored'),
('f2-en-01-1', 'f2-en-01-1', 'en', '[{"type":"concept","title":"Present simple","body":"Use it for **habits**, **routines** and **facts**.\nI **walk** to school. She **walks** to school. Water **boils** at 100 °C.","alt":"Kala kini mudah: tabiat dan fakta.","visual":{"kind":"boxes","terms":["every day","usually","always","on Mondays"]}},{"type":"concept","title":"Present continuous","body":"Use **am/is/are + verb-ing** for actions happening **now** or **around now**.\nShe **is reading** a novel at the moment.","visual":{"kind":"boxes","terms":["now","Look!","at the moment","this week"]}},{"type":"example","title":"Spot the difference","problem":"I usually ___ (eat) roti canai, but today I ___ (eat) mee goreng.","steps":["\"usually\" → habit → present simple: eat","\"today\" → temporary → present continuous: am eating"],"answer":"eat / am eating"},{"type":"check","qid":"f2-en-01-q-ps-1"},{"type":"check","qid":"f2-en-01-q-pc-1"},{"type":"memory","title":"Signal words","body":"**Every / usually → Simple**. **Now / Look! → -ing**."}]'::jsonb, 'published', 'authored'),
('f2-en-01-2', 'f2-en-01-2', 'en', '[{"type":"concept","title":"Past simple","body":"Use it for **finished actions** in the past. Regular verbs add **-ed** (played). Irregular verbs change (go → **went**, eat → **ate**)."},{"type":"concept","title":"Past continuous","body":"**was/were + verb-ing** shows an action **in progress** in the past. It is often interrupted by a past simple action.","visual":{"kind":"flow","steps":["I was cooking…","…when the phone rang."]}},{"type":"term","term":"Irregular verb","meaning":"A verb that does not add -ed in the past: go → went, buy → bought, write → wrote.","alt":"Kata kerja tak sekata."},{"type":"check","qid":"f2-en-01-q-pa-1"},{"type":"check","qid":"f2-en-01-q-pa-5"},{"type":"memory","title":"Story tip","body":"Set the scene with **was/were -ing**, then move the story with **past simple**."}]'::jsonb, 'published', 'authored'),
('f2-en-01-3', 'f2-en-01-3', 'en', '[{"type":"concept","title":"will","body":"Use **will + base verb** for **decisions made now**, **promises** and **opinions/predictions** (\"I think…\").\nI''ll help you!"},{"type":"concept","title":"going to","body":"Use **am/is/are going to + base verb** for **plans already made** and predictions from **evidence you can see**.\nLook at the clouds — it''s **going to** rain."},{"type":"check","qid":"f2-en-01-q-fu-1"},{"type":"check","qid":"f2-en-01-q-fu-2"},{"type":"memory","title":"Remember","body":"**Going to = Got a plan** (or got evidence)."}]'::jsonb, 'published', 'authored'),
('f2-mt-01-1', 'f2-mt-01-1', 'en', '[{"type":"concept","title":"What is a pattern?","body":"A **pattern** is a list of numbers or objects that follows a **rule**. If you know the rule, you can predict what comes next.","alt":"**Pola** ialah susunan nombor atau objek yang mengikut suatu **peraturan**.","visual":{"kind":"pattern","items":["🔺","🔵","🔺","🔵","🔺"],"next":"🔵","caption":"Rule: triangle, circle, repeat"}},{"type":"concept","title":"Number patterns","body":"Odd numbers **1, 3, 5, 7, …** follow the rule \"**add 2**\". Even numbers **2, 4, 6, 8, …** also \"add 2\", but start at 2.","alt":"Nombor ganjil: tambah 2. Nombor genap: tambah 2 bermula dengan 2.","visual":{"kind":"flow","steps":["1","+2 → 3","+2 → 5","+2 → 7"]}},{"type":"concept","title":"Pascal''s Triangle","body":"Start with 1 at the top. Every inside number is the **sum of the two numbers directly above it**. The edges are always 1.","alt":"Segi Tiga Pascal: setiap nombor ialah hasil tambah dua nombor di atasnya.","visual":{"kind":"table","head":[],"rows":[["","","","1","","",""],["","","1","","1","",""],["","1","","2","","1",""],["1","","3","","3","","1"]],"caption":"1 + 2 = 3"}},{"type":"concept","title":"Fibonacci numbers","body":"**1, 1, 2, 3, 5, 8, 13, …** Each number is the **sum of the two numbers before it**: 5 + 8 = 13.","alt":"Nombor Fibonacci: setiap nombor ialah hasil tambah dua nombor sebelumnya."},{"type":"realworld","title":"Patterns in nature","body":"Count the petals on many flowers or the spirals on a pineapple — you often get Fibonacci numbers like 5, 8 or 13!","alt":"Kelopak bunga dan lingkaran nanas sering menunjukkan nombor Fibonacci.","visual":{"kind":"emoji","text":"🌻 🍍 🐚"}},{"type":"concept","title":"Shape patterns","body":"Dot patterns can grow too. Triangular numbers **1, 3, 6, 10** grow by +2, +3, +4 …","visual":{"kind":"dots","rows":[1,2,3,4],"caption":"10 dots in the 4th triangle"}},{"type":"check","qid":"f2-mt-01-q-pas-1"},{"type":"check","qid":"f2-mt-01-q-dots-1"},{"type":"memory","title":"Memory trick","body":"Fibonacci = **\"Friends Add the Two Before\"**. Pascal = **\"Parents Add the Two Above\"**."}]'::jsonb, 'published', 'authored'),
('f2-mt-01-2', 'f2-mt-01-2', 'en', '[{"type":"concept","title":"What is a sequence?","body":"A **sequence** is a set of numbers or objects arranged according to a **pattern**. Each number in it is called a **term**.","alt":"**Jujukan** ialah set nombor atau objek yang disusun mengikut suatu pola. Setiap nombor dipanggil **sebutan**.","visual":{"kind":"boxes","terms":["T₁ = 4","T₂ = 7","T₃ = 10","T₄ = 13"]}},{"type":"term","term":"Term (sebutan)","meaning":"One number in a sequence. T₁ is the first term, T₂ the second, and so on.","alt":"Sebutan pertama ditulis T₁."},{"type":"concept","title":"Describing the pattern","body":"Find the change between neighbouring terms.\n• Same difference each time → **add/subtract** pattern.\n• Same ratio each time → **multiply/divide** pattern.","visual":{"kind":"flow","steps":["3","×2 → 6","×2 → 12","×2 → 24"],"caption":"A multiply-by-2 sequence"}},{"type":"example","title":"Worked example","problem":"Complete the sequence: 45, 38, 31, ___, ___","steps":["Find the difference: 38 − 45 = −7, 31 − 38 = −7.","The pattern is \"subtract 7\".","31 − 7 = 24, then 24 − 7 = 17."],"answer":"45, 38, 31, 24, 17","alt":"Pola: tolak 7."},{"type":"check","qid":"f2-mt-01-q-seq-next-0"},{"type":"check","qid":"f2-mt-01-q-seqdef-1"},{"type":"realworld","title":"Saving pocket money","body":"Aina saves RM5 every week, starting with RM20. Her savings form the sequence 20, 25, 30, 35, … — an \"add 5\" sequence.","alt":"Simpanan Aina: 20, 25, 30, 35 — tambah 5."}]'::jsonb, 'published', 'authored'),
('f2-mt-01-3', 'f2-mt-01-3', 'en', '[{"type":"concept","title":"Making a generalisation","body":"Instead of listing every term, we write a **rule** that works for **any** term number n. This is called a **generalisation**.","alt":"Generalisasi ialah rumus yang boleh digunakan untuk mana-mana sebutan."},{"type":"concept","title":"The nth term","body":"For a sequence that adds the same number **d** each time and starts with **a**:\n**Tₙ = a + (n − 1)d**","alt":"Sebutan ke-n: Tₙ = a + (n − 1)d","visual":{"kind":"table","head":["n","1","2","3","n"],"rows":[["Tₙ","a","a + d","a + 2d","a + (n − 1)d"]]}},{"type":"example","title":"Find the 20th term","problem":"Sequence: 5, 8, 11, 14, … Find T₂₀.","steps":["a = 5, d = 8 − 5 = 3","Tₙ = 5 + (n − 1)(3) = 3n + 2","T₂₀ = 3(20) + 2 = 62","Check: n = 1 gives 5 ✓"],"answer":"T₂₀ = 62"},{"type":"example","title":"Which term is it?","problem":"In 5, 8, 11, 14, …, which term equals 50?","steps":["3n + 2 = 50","3n = 48","n = 16"],"answer":"The 16th term"},{"type":"check","qid":"f2-mt-01-q-seq-nth-0"},{"type":"check","qid":"f2-mt-01-q-gen-alg-1"},{"type":"memory","title":"Remember","body":"**\"A Dog Never Lies\"** → Tₙ = **A** + (**n** − 1)**D**. Always test your rule with n = 1."}]'::jsonb, 'published', 'authored'),
('f2-mt-02-1', 'f2-mt-02-1', 'en', '[{"type":"concept","title":"What is expansion?","body":"**Expansion** means multiplying out the brackets. Multiply the term outside by **every** term inside.","alt":"**Kembangan** bermaksud mendarab setiap sebutan dalam kurungan.","visual":{"kind":"flow","steps":["3(x + 4)","3 × x + 3 × 4","3x + 12"]}},{"type":"example","title":"Single bracket","problem":"Expand −2(5x − 3)","steps":["−2 × 5x = −10x","−2 × (−3) = +6","Negative × negative = positive!"],"answer":"−10x + 6"},{"type":"concept","title":"Two brackets: FOIL","body":"(a + b)(c + d): multiply **F**irst, **O**uter, **I**nner, **L**ast, then collect like terms.","visual":{"kind":"table","head":["×","x","+3"],"rows":[["x","x²","3x"],["+2","2x","6"]],"caption":"(x + 2)(x + 3) = x² + 5x + 6"}},{"type":"example","title":"Perfect square","problem":"Expand (x − 5)²","steps":["(x − 5)(x − 5)","x² − 5x − 5x + 25","Collect: x² − 10x + 25"],"answer":"x² − 10x + 25"},{"type":"check","qid":"f2-mt-02-q-exp1-0"},{"type":"check","qid":"f2-mt-02-q-kw-1"},{"type":"realworld","title":"Area of a bigger garden","body":"A square garden of side x m is extended by 2 m on each side direction. New area = (x + 2)² = x² + 4x + 4 m²."},{"type":"memory","title":"Don''t fall into the trap","body":"(x + 3)² is **NOT** x² + 9. Always write it as two brackets first."}]'::jsonb, 'published', 'authored'),
('f2-mt-02-2', 'f2-mt-02-2', 'en', '[{"type":"concept","title":"What is factorisation?","body":"**Factorisation** is the **reverse of expansion**: we write an expression as a product of factors.","alt":"**Pemfaktoran** ialah proses songsang kembangan.","visual":{"kind":"flow","steps":["3x + 12","HCF = 3","3(x + 4)"]}},{"type":"concept","title":"Method 1: HCF","body":"Find the **highest common factor** of all terms and take it outside the bracket."},{"type":"example","title":"Using HCF","problem":"Factorise 6xy + 9y","steps":["HCF of 6xy and 9y is 3y","6xy ÷ 3y = 2x, 9y ÷ 3y = 3"],"answer":"3y(2x + 3)"},{"type":"concept","title":"Method 2: difference of two squares","body":"**a² − b² = (a + b)(a − b)**. Look for two perfect squares with a minus sign between them.","visual":{"kind":"flow","steps":["x² − 49","x² − 7²","(x + 7)(x − 7)"]}},{"type":"concept","title":"Method 3: x² + bx + c","body":"Find two numbers that **multiply to c** and **add to b**. Example: x² + 7x + 12 → 3 × 4 = 12, 3 + 4 = 7 → (x + 3)(x + 4)."},{"type":"concept","title":"Method 4: grouping","body":"With four terms, group in pairs: ax + ay + bx + by = a(x + y) + b(x + y) = (a + b)(x + y)."},{"type":"check","qid":"f2-mt-02-q-fac1-0"},{"type":"check","qid":"f2-mt-02-q-fac2-0"},{"type":"memory","title":"Checklist","body":"**H**ow **D**o **T**wins **G**ame? → **H**CF, **D**ifference of squares, **T**rinomial, **G**rouping. Always check by expanding back."}]'::jsonb, 'published', 'authored'),
('f2-mt-02-3', 'f2-mt-02-3', 'en', '[{"type":"concept","title":"Algebraic fractions","body":"An **algebraic fraction** has an algebraic expression in the numerator or denominator, like **3/x** or **(x + 1)/4**. The rules are the same as for number fractions."},{"type":"concept","title":"Adding and subtracting","body":"**Same denominator:** add the numerators.\n**Different denominators:** make a common denominator first.","visual":{"kind":"flow","steps":["1/2 + 1/x","x/2x + 2/2x","(x + 2)/2x"]}},{"type":"example","title":"Subtracting","problem":"Simplify 5/3p − 1/6p","steps":["Common denominator: 6p","5/3p = 10/6p","10/6p − 1/6p = 9/6p","Simplify: 3/2p"],"answer":"3/2p"},{"type":"concept","title":"Multiplying and dividing","body":"**Multiply:** cancel common factors, then multiply.\n**Divide:** multiply by the **reciprocal** (flip the second fraction)."},{"type":"example","title":"Factorise, then cancel","problem":"Simplify (x² − 9)/(x + 3)","steps":["x² − 9 = (x + 3)(x − 3)","Cancel (x + 3)"],"answer":"x − 3"},{"type":"check","qid":"f2-mt-02-q-frac1-0"},{"type":"check","qid":"f2-mt-02-q-fdiv-1"},{"type":"memory","title":"Remember","body":"You can only cancel **factors** (things multiplied), never terms that are added. (x + 3)/3 ≠ x!"}]'::jsonb, 'published', 'authored'),
('f2-sc-01-1', 'f2-sc-01-1', 'en', '[{"type":"concept","title":"What is biodiversity?","body":"**Biodiversity** is the **variety of living things** on Earth — plants, animals and microorganisms living in different habitats.","alt":"**Biodiversiti** ialah kepelbagaian organisma hidup di Bumi.","visual":{"kind":"emoji","text":"🐅 🦜 🌴 🍄 🐠 🦋"}},{"type":"realworld","title":"Malaysia is megadiverse","body":"Malaysia''s rainforests are among the oldest in the world. They are home to the **Malayan tiger, orang utan, Rafflesia** and thousands of plant species.","alt":"Hutan hujan Malaysia antara yang tertua di dunia."},{"type":"concept","title":"Why biodiversity matters","body":"Biodiversity gives us **food**, **medicine**, **raw materials** (timber, rubber), **clean air and water**, and keeps nature **balanced** because organisms depend on each other.","visual":{"kind":"tree","root":"Importance","children":[{"label":"Food"},{"label":"Medicine"},{"label":"Raw materials"},{"label":"Balance of nature"}]}},{"type":"check","qid":"f2-sc-01-q-div-1"},{"type":"concept","title":"Threats to biodiversity","body":"**Uncontrolled logging, pollution, open burning, illegal hunting** and **land clearing** destroy habitats. Some species may become **extinct (pupus)**.","visual":{"kind":"flow","steps":["Logging","Habitat lost","No food/shelter","Extinction risk"]}},{"type":"concept","title":"Conserving biodiversity","body":"We can **gazette forest reserves and national parks**, enforce laws against hunting, **replant forests**, and practise **reduce, reuse, recycle**.","alt":"Pemuliharaan: taman negara, undang-undang, penanaman semula hutan."},{"type":"check","qid":"f2-sc-01-q-div-5"},{"type":"memory","title":"Remember","body":"Biodiversity gives us **F-M-R-B**: **F**ood, **M**edicine, **R**aw materials, **B**alance."}]'::jsonb, 'published', 'authored'),
('f2-sc-01-2', 'f2-sc-01-2', 'en', '[{"type":"concept","title":"Why classify?","body":"There are millions of organisms. **Classification** groups them by **common characteristics**, making them easier to study, identify and remember.","alt":"Pengelasan mengumpulkan organisma mengikut ciri sepunya."},{"type":"concept","title":"Animals: backbone or not?","body":"**Vertebrates** have a backbone. **Invertebrates** do not (e.g. earthworm, snail, butterfly).","visual":{"kind":"tree","root":"Animals","children":[{"label":"Vertebrates","children":["Fish","Amphibians","Reptiles","Birds","Mammals"]},{"label":"Invertebrates","children":["Insects","Worms","Snails","Spiders"]}]}},{"type":"concept","title":"The five vertebrate groups","body":"Each group has key features.","visual":{"kind":"table","head":["Group","Key feature","Example"],"rows":[["Fish","Gills, fins, scales","Ikan keli"],["Amphibian","Moist skin, land & water","Frog"],["Reptile","Dry scaly skin","Crocodile"],["Bird","Feathers, beak","Hornbill"],["Mammal","Hair/fur, milk","Tapir"]]}},{"type":"check","qid":"f2-sc-01-q-cls-2"},{"type":"concept","title":"Plants","body":"Flowering plants are **monocotyledons** (one seed leaf, parallel veins, fibrous roots — e.g. paddy) or **dicotyledons** (two seed leaves, network veins, tap root — e.g. rambutan).","visual":{"kind":"table","head":["","Monocot","Dicot"],"rows":[["Seed leaves","1","2"],["Leaf veins","Parallel","Network"],["Roots","Fibrous","Tap root"]]}},{"type":"concept","title":"Dichotomous key","body":"A **dichotomous key** asks **two-choice questions** step by step until the organism is identified.","visual":{"kind":"flow","steps":["Has backbone?","Yes → Has feathers?","No → Cat"]}},{"type":"example","title":"Using a key","problem":"Identify an animal with no backbone and 6 legs.","steps":["1: Backbone? No → invertebrate branch","2: 6 legs? Yes → insect","Answer: e.g. butterfly"],"answer":"Insect (e.g. butterfly)"},{"type":"check","qid":"f2-sc-01-q-cls-11"},{"type":"memory","title":"Mnemonic","body":"**\"Fat Alligators Run Badly, Mostly\"** → Fish, Amphibians, Reptiles, Birds, Mammals."}]'::jsonb, 'published', 'authored'),
('f2-sj-01-1', 'f2-sj-01-1', 'ms', '[{"type":"concept","title":"Apakah Alam Melayu?","body":"**Alam Melayu** ialah kawasan luas di Asia Tenggara yang meliputi **Semenanjung Tanah Melayu, Sumatera, Jawa, Borneo, selatan Filipina** dan pulau-pulau sekitarnya.","alt":"The Malay World covers the Malay Peninsula, Sumatra, Java, Borneo, southern Philippines and nearby islands.","visual":{"kind":"boxes","terms":["Semenanjung","Sumatera","Jawa","Borneo","Selatan Filipina"]}},{"type":"concept","title":"Kedudukan yang strategik","body":"Alam Melayu terletak **di tengah-tengah laluan laut antara China dengan India**. Kapal pedagang singgah di pelabuhannya.","visual":{"kind":"flow","steps":["China","Alam Melayu","India"],"caption":"Laluan perdagangan"}},{"type":"concept","title":"Angin monsun","body":"Kapal layar bergantung pada **angin monsun**. Pedagang **menunggu pertukaran angin** di pelabuhan Alam Melayu, menjadikan pelabuhan sibuk dan makmur.","alt":"Traders waited for the monsoon winds to change, so ports grew busy."},{"type":"check","qid":"f2-sj-01-q-am-1"},{"type":"memory","title":"Ingat","body":"Alam Melayu = **\"Persimpangan Laut\"** antara China dan India."}]'::jsonb, 'published', 'authored'),
('f2-sj-01-2', 'f2-sj-01-2', 'ms', '[{"type":"concept","title":"Funan","body":"**Funan** muncul sekitar **abad pertama Masihi** di **Lembah Sungai Mekong**. Pelabuhannya, **Oc Eo**, menjadi pusat perdagangan antara China dan India.","visual":{"kind":"emoji","text":"🚢 ⚓ 🏺"}},{"type":"concept","title":"Champa","body":"**Champa** terletak di **pantai tengah Vietnam**. Ia terkenal sebagai kerajaan maritim yang berdagang hasil hutan."},{"type":"concept","title":"Kedah Tua","body":"**Kedah Tua** dibuktikan oleh tapak arkeologi di **Lembah Bujang**, termasuk **Sungai Batu** yang mempunyai **tapak peleburan besi** dan **jeti purba**.","alt":"Kedah Tua: archaeological sites at Lembah Bujang and Sungai Batu show iron smelting and ancient jetties."},{"type":"concept","title":"Gangga Nagara","body":"**Gangga Nagara** dikaitkan dengan kawasan **Beruas dan Dinding di Perak**."},{"type":"check","qid":"f2-sj-01-q-ka-1"},{"type":"check","qid":"f2-sj-01-q-ka-3"}]'::jsonb, 'published', 'authored'),
('f2-sj-01-3', 'f2-sj-01-3', 'ms', '[{"type":"concept","title":"Srivijaya — kuasa laut","body":"**Srivijaya** berpusat di **Palembang, Sumatera** (abad ke-7). Ia **menguasai Selat Melaka** dan menjadi **pusat pengajian agama Buddha**.","visual":{"kind":"emoji","text":"⛵ 🌊 📜"}},{"type":"concept","title":"Angkor — kuasa sawah","body":"**Angkor** di **Kemboja** ialah kerajaan **agraria**. Sistem **pengairan** yang cekap membolehkan padi ditanam besar-besaran. Binaan terkenalnya ialah **Angkor Wat**."},{"type":"concept","title":"Majapahit","body":"**Majapahit** diasaskan di **Jawa Timur** pada **1293**. Patihnya, **Gajah Mada**, terkenal dengan Sumpah Palapa untuk meluaskan pengaruh."},{"type":"concept","title":"Garis masa","body":"Susunan kemunculan kerajaan:","visual":{"kind":"timeline","events":[{"when":"Abad ke-1","label":"Funan"},{"when":"Abad ke-7","label":"Srivijaya"},{"when":"Abad ke-9","label":"Angkor"},{"when":"1293","label":"Majapahit"}]}},{"type":"check","qid":"f2-sj-01-q-km-1"},{"type":"check","qid":"f2-sj-01-q-km-9"},{"type":"memory","title":"Mnemonik","body":"**\"Fun Sri Angkat Maja\"** → **Fun**an, **Sri**vijaya, **Angk**or, **Maja**pahit."}]'::jsonb, 'published', 'authored'),
('f2-sj-01-4', 'f2-sj-01-4', 'ms', '[{"type":"concept","title":"Hubungan dengan China","body":"Kerajaan Alam Melayu menghantar **utusan dan ufti ke China** untuk menjalin **hubungan diplomatik** serta mendapat **perlindungan dan peluang perdagangan**."},{"type":"concept","title":"Hubungan dengan India","body":"Pedagang dan pendeta India membawa **pengaruh Hindu-Buddha**, contohnya dalam seni bina candi dan sistem pemerintahan."},{"type":"concept","title":"Arab dan Parsi","body":"Pedagang **Arab dan Parsi** juga berdagang di pelabuhan Alam Melayu, membawa barang dagangan dan kemudiannya pengaruh **Islam**."},{"type":"realworld","title":"Kaitan dengan hari ini","body":"Seperti kerajaan dahulu, **Malaysia hari ini** menjalin hubungan baik dengan banyak negara untuk keamanan dan ekonomi."},{"type":"check","qid":"f2-sj-01-q-hl-1"}]'::jsonb, 'published', 'authored'),
('f2-gg-01-1', 'f2-gg-01-1', 'ms', '[{"type":"concept","title":"Apakah skala?","body":"**Skala** ialah **nisbah antara jarak di peta dengan jarak sebenar** di permukaan bumi.","alt":"Scale is the ratio of map distance to real distance.","visual":{"kind":"scale","ratio":50000,"mapCm":4,"caption":"4 cm di peta = 2 km sebenar"}},{"type":"concept","title":"Tiga jenis skala","body":"Skala boleh ditulis dalam tiga bentuk:","visual":{"kind":"table","head":["Jenis","Contoh"],"rows":[["Pecahan wakilan","1 : 50 000"],["Penyataan","1 cm mewakili 0.5 km"],["Lurus","Garis berbahagi 0 — 1 — 2 km"]]}},{"type":"example","title":"Menukar skala","problem":"Tukar 1 : 50 000 kepada skala penyataan.","steps":["1 cm di peta = 50 000 cm sebenar","50 000 cm ÷ 100 000 = 0.5 km"],"answer":"1 cm mewakili 0.5 km"},{"type":"example","title":"Mengira jarak sebenar","problem":"Peta 1 : 25 000. Jarak di peta 6 cm. Jarak sebenar?","steps":["6 × 25 000 = 150 000 cm","150 000 ÷ 100 000 = 1.5 km"],"answer":"1.5 km"},{"type":"check","qid":"f2-gg-01-q-sk-1"},{"type":"check","qid":"f2-gg-01-q-sk-calc-0"},{"type":"concept","title":"Skala besar vs skala kecil","body":"**Skala besar** (contoh 1 : 10 000) → kawasan kecil, **butiran banyak**. **Skala kecil** (contoh 1 : 1 000 000) → kawasan luas, butiran sedikit."},{"type":"memory","title":"Helah","body":"Untuk tukar cm ke km, **buang lima sifar** (bahagi 100 000)."}]'::jsonb, 'published', 'authored'),
('f2-gg-01-2', 'f2-gg-01-2', 'ms', '[{"type":"concept","title":"Jarak lurus","body":"**Jarak lurus** ialah jarak terpendek antara dua tempat (\"burung terbang\"). Ukur terus menggunakan **pembaris**."},{"type":"concept","title":"Jarak tidak lurus","body":"Jalan raya, sungai dan landasan kereta api **berliku**. Gunakan **benang** atau **jalur kertas** untuk mengikut setiap selekoh.","visual":{"kind":"flow","steps":["Ikut liku dengan benang","Tanda titik akhir","Ukur dengan pembaris","Darab dengan skala"]}},{"type":"realworld","title":"Merancang perjalanan","body":"Aplikasi navigasi telefon mengira jarak jalan raya (tidak lurus), bukan jarak lurus — sebab itu jarak jalan biasanya lebih jauh."},{"type":"check","qid":"f2-gg-01-q-jr-2"}]'::jsonb, 'published', 'authored')
on conflict (id) do update set subchapter_id = excluded.subchapter_id, lang = excluded.lang, cards = excluded.cards, review_status = excluded.review_status, origin = excluded.origin;

insert into public.questions (id, level_id, subject_id, chapter_id, subchapter_id, concept, type, difficulty, pool, marks, prompt, hint, explanation, review_status, origin) values
('f2-bm-01-q-sb-def', 'form2', 'f2-bm', 'f2-bm-01', 'f2-bm-01-1', 'bm.f2.1.simpulan_def', 'mcq', 1, 'practice', 1, '{"text":"Simpulan bahasa ialah…","options":["ungkapan yang terdiri daripada dua atau tiga perkataan dengan maksud tertentu","ayat yang sangat panjang","puisi empat baris","perkataan pinjaman bahasa Inggeris"]}'::jsonb, null, 'Simpulan bahasa ialah ungkapan ringkas (biasanya dua atau tiga perkataan) yang membawa maksud kiasan.', 'published', 'authored'),
('f2-bm-01-q-sb-ctx-1', 'form2', 'f2-bm', 'f2-bm-01', 'f2-bm-01-1', 'bm.f2.1.simpulan_ayat', 'mcq', 3, 'practice', 1, '{"text":"Pilih simpulan bahasa yang sesuai: Aiman sangat ___; dia selalu membantu ibu mengemas rumah tanpa disuruh.","options":["ringan tulang","berat tulang","panjang tangan","kaki bangku"]}'::jsonb, null, 'Membantu tanpa disuruh = rajin → ringan tulang.', 'published', 'authored'),
('f2-bm-01-q-sb-ctx-2', 'form2', 'f2-bm', 'f2-bm-01', 'f2-bm-01-1', 'bm.f2.1.simpulan_ayat', 'mcq', 3, 'assessment', 1, '{"text":"Pilih simpulan bahasa yang sesuai: Tulisan Danial seperti ___ sehingga guru sukar membacanya.","options":["cakar ayam","buah tangan","anak emas","cahaya mata"]}'::jsonb, null, 'Tulisan buruk = cakar ayam.', 'published', 'authored'),
('f2-bm-01-q-sb-ctx-3', 'form2', 'f2-bm', 'f2-bm-01', 'f2-bm-01-1', 'bm.f2.1.simpulan_ayat', 'fill', 4, 'assessment', 1, '{"text":"Lengkapkan dengan simpulan bahasa: Nenek membawa kuih bahulu sebagai ___ ketika melawat kami."}'::jsonb, null, 'Hadiah semasa melawat = buah tangan.', 'published', 'authored'),
('f2-bm-01-q-pb-def', 'form2', 'f2-bm', 'f2-bm-01', 'f2-bm-01-2', 'bm.f2.1.peribahasa_jenis', 'match', 2, 'practice', 1, '{"text":"Padankan jenis peribahasa dengan contohnya.","left":["Perumpamaan","Pepatah","Simpulan bahasa"],"right":["Bagai aur dengan tebing","Melentur buluh biarlah dari rebungnya","Ringan tulang"]}'::jsonb, null, 'Perumpamaan menggunakan perkataan bagai/seperti; pepatah ialah ungkapan nasihat; simpulan bahasa ialah ungkapan ringkas.', 'published', 'authored'),
('f2-bm-01-q-pb-ctx-1', 'form2', 'f2-bm', 'f2-bm-01', 'f2-bm-01-2', 'bm.f2.1.peribahasa_situasi', 'mcq', 4, 'practice', 1, '{"text":"Penduduk kampung bergotong-royong membina semula rumah Pak Ali yang terbakar. Peribahasa yang paling sesuai ialah…","options":["Berat sama dipikul, ringan sama dijinjing","Seperti katak di bawah tempurung","Seperti kacang lupakan kulit","Alah bisa tegal biasa"]}'::jsonb, null, 'Bersama-sama membantu dalam kesusahan → berat sama dipikul, ringan sama dijinjing.', 'published', 'authored'),
('f2-bm-01-q-pb-ctx-2', 'form2', 'f2-bm', 'f2-bm-01', 'f2-bm-01-2', 'bm.f2.1.peribahasa_situasi', 'mcq', 4, 'assessment', 2, '{"text":"Mei Ling menyimpan RM1 setiap hari. Selepas setahun, simpanannya lebih RM300. Peribahasa yang sesuai ialah…","options":["Sedikit-sedikit, lama-lama jadi bukit","Bagai menatang minyak yang penuh","Di mana bumi dipijak, di situ langit dijunjung","Seperti katak di bawah tempurung"]}'::jsonb, null, 'Simpanan sedikit demi sedikit menjadi banyak.', 'published', 'authored'),
('f2-bm-01-q-pb-ctx-3', 'form2', 'f2-bm', 'f2-bm-01', 'f2-bm-01-2', 'bm.f2.1.peribahasa_situasi', 'mcq', 4, 'assessment', 2, '{"text":"Semasa melawat Sabah, Kumar mengikut adat tempatan dan menghormati budaya penduduk di situ. Peribahasa yang sesuai ialah…","options":["Di mana bumi dipijak, di situ langit dijunjung","Seperti kacang lupakan kulit","Alah bisa tegal biasa","Bagai aur dengan tebing"]}'::jsonb, null, 'Menghormati adat tempat yang didiami.', 'published', 'authored'),
('f2-bm-01-q-pb-tf', 'form2', 'f2-bm', 'f2-bm-01', 'f2-bm-01-2', 'bm.f2.1.peribahasa_jenis', 'tf', 2, 'assessment', 1, '{"text":"Benar atau palsu: perumpamaan biasanya menggunakan perkataan \"bagai\", \"seperti\" atau \"laksana\"."}'::jsonb, null, 'Perumpamaan membuat perbandingan menggunakan kata bagai, seperti, umpama, laksana.', 'published', 'authored'),
('f2-bm-01-q-sbm-0', 'form2', 'f2-bm', 'f2-bm-01', 'f2-bm-01-1', 'bm.f2.1.simpulan_maksud.0', 'mcq', 2, 'practice', 1, '{"text":"Apakah maksud simpulan bahasa \"buah tangan\"?","options":["rajin bekerja","hadiah atau oleh-oleh","orang yang meminjamkan wang dengan bunga yang tinggi","menerima rasuah"]}'::jsonb, 'Fikirkan gambaran yang digunakan dalam ungkapan itu.', '"buah tangan" bermaksud hadiah atau oleh-oleh.', 'published', 'authored'),
('f2-bm-01-q-sbm-1', 'form2', 'f2-bm', 'f2-bm-01', 'f2-bm-01-1', 'bm.f2.1.simpulan_maksud.1', 'mcq', 2, 'assessment', 1, '{"text":"Apakah maksud simpulan bahasa \"ringan tulang\"?","options":["kekasih / orang yang disayangi","rajin bekerja","sombong","orang yang paling disayangi"]}'::jsonb, 'Fikirkan gambaran yang digunakan dalam ungkapan itu.', '"ringan tulang" bermaksud rajin bekerja.', 'published', 'authored'),
('f2-bm-01-q-sbm-2', 'form2', 'f2-bm', 'f2-bm-01', 'f2-bm-01-1', 'bm.f2.1.simpulan_maksud.2', 'mcq', 2, 'practice', 1, '{"text":"Apakah maksud simpulan bahasa \"berat tulang\"?","options":["malas bekerja","bodoh","suka mencuri","orang yang paling disayangi"]}'::jsonb, 'Fikirkan gambaran yang digunakan dalam ungkapan itu.', '"berat tulang" bermaksud malas bekerja.', 'published', 'authored'),
('f2-bm-01-q-sbm-3', 'form2', 'f2-bm', 'f2-bm-01', 'f2-bm-01-1', 'bm.f2.1.simpulan_maksud.3', 'mcq', 2, 'assessment', 1, '{"text":"Apakah maksud simpulan bahasa \"panjang tangan\"?","options":["suka mencuri","bodoh","kekasih / orang yang disayangi","malas bekerja"]}'::jsonb, 'Fikirkan gambaran yang digunakan dalam ungkapan itu.', '"panjang tangan" bermaksud suka mencuri.', 'published', 'authored'),
('f2-bm-01-q-sbm-4', 'form2', 'f2-bm', 'f2-bm-01', 'f2-bm-01-1', 'bm.f2.1.simpulan_maksud.0', 'mcq', 2, 'practice', 1, '{"text":"Apakah maksud simpulan bahasa \"kaki bangku\"?","options":["orang yang paling disayangi","orang yang meminjamkan wang dengan bunga yang tinggi","tidak pandai bermain bola","bodoh"]}'::jsonb, 'Fikirkan gambaran yang digunakan dalam ungkapan itu.', '"kaki bangku" bermaksud tidak pandai bermain bola.', 'published', 'authored'),
('f2-bm-01-q-sbm-5', 'form2', 'f2-bm', 'f2-bm-01', 'f2-bm-01-1', 'bm.f2.1.simpulan_maksud.1', 'mcq', 3, 'assessment', 1, '{"text":"Apakah maksud simpulan bahasa \"mulut murai\"?","options":["hadiah atau oleh-oleh","orang yang meminjamkan wang dengan bunga yang tinggi","suka bercakap / kecoh","malas bekerja"]}'::jsonb, 'Fikirkan gambaran yang digunakan dalam ungkapan itu.', '"mulut murai" bermaksud suka bercakap / kecoh.', 'published', 'authored'),
('f2-bm-01-q-sbm-6', 'form2', 'f2-bm', 'f2-bm-01', 'f2-bm-01-1', 'bm.f2.1.simpulan_maksud.2', 'mcq', 3, 'practice', 1, '{"text":"Apakah maksud simpulan bahasa \"cakar ayam\"?","options":["tidak pandai bermain bola","tulisan yang buruk","bodoh","anak"]}'::jsonb, 'Fikirkan gambaran yang digunakan dalam ungkapan itu.', '"cakar ayam" bermaksud tulisan yang buruk.', 'published', 'authored'),
('f2-bm-01-q-sbm-7', 'form2', 'f2-bm', 'f2-bm-01', 'f2-bm-01-1', 'bm.f2.1.simpulan_maksud.3', 'mcq', 3, 'assessment', 1, '{"text":"Apakah maksud simpulan bahasa \"hidung tinggi\"?","options":["sombong","kekasih / orang yang disayangi","suka mencuri","bodoh"]}'::jsonb, 'Fikirkan gambaran yang digunakan dalam ungkapan itu.', '"hidung tinggi" bermaksud sombong.', 'published', 'authored'),
('f2-bm-01-q-sbm-8', 'form2', 'f2-bm', 'f2-bm-01', 'f2-bm-01-1', 'bm.f2.1.simpulan_maksud.0', 'mcq', 3, 'practice', 1, '{"text":"Apakah maksud simpulan bahasa \"anak emas\"?","options":["orang yang paling disayangi","kekasih / orang yang disayangi","hadiah atau oleh-oleh","bodoh"]}'::jsonb, 'Fikirkan gambaran yang digunakan dalam ungkapan itu.', '"anak emas" bermaksud orang yang paling disayangi.', 'published', 'authored'),
('f2-bm-01-q-sbm-9', 'form2', 'f2-bm', 'f2-bm-01', 'f2-bm-01-1', 'bm.f2.1.simpulan_maksud.1', 'mcq', 3, 'assessment', 1, '{"text":"Apakah maksud simpulan bahasa \"lintah darat\"?","options":["tidak pandai bermain bola","hadiah atau oleh-oleh","malas bekerja","orang yang meminjamkan wang dengan bunga yang tinggi"]}'::jsonb, 'Fikirkan gambaran yang digunakan dalam ungkapan itu.', '"lintah darat" bermaksud orang yang meminjamkan wang dengan bunga yang tinggi.', 'published', 'authored'),
('f2-bm-01-q-sbm-10', 'form2', 'f2-bm', 'f2-bm-01', 'f2-bm-01-1', 'bm.f2.1.simpulan_maksud.2', 'mcq', 3, 'practice', 1, '{"text":"Apakah maksud simpulan bahasa \"makan suap\"?","options":["anak","suka mencuri","tidak pandai bermain bola","menerima rasuah"]}'::jsonb, 'Fikirkan gambaran yang digunakan dalam ungkapan itu.', '"makan suap" bermaksud menerima rasuah.', 'published', 'authored'),
('f2-bm-01-q-sbm-11', 'form2', 'f2-bm', 'f2-bm-01', 'f2-bm-01-1', 'bm.f2.1.simpulan_maksud.3', 'mcq', 3, 'assessment', 1, '{"text":"Apakah maksud simpulan bahasa \"cahaya mata\"?","options":["orang yang paling disayangi","malas bekerja","suka mencuri","anak"]}'::jsonb, 'Fikirkan gambaran yang digunakan dalam ungkapan itu.', '"cahaya mata" bermaksud anak.', 'published', 'authored'),
('f2-bm-01-q-sbm-12', 'form2', 'f2-bm', 'f2-bm-01', 'f2-bm-01-1', 'bm.f2.1.simpulan_maksud.0', 'mcq', 3, 'practice', 1, '{"text":"Apakah maksud simpulan bahasa \"otak udang\"?","options":["tulisan yang buruk","kekasih / orang yang disayangi","suka mencuri","bodoh"]}'::jsonb, 'Fikirkan gambaran yang digunakan dalam ungkapan itu.', '"otak udang" bermaksud bodoh.', 'published', 'authored'),
('f2-bm-01-q-sbm-13', 'form2', 'f2-bm', 'f2-bm-01', 'f2-bm-01-1', 'bm.f2.1.simpulan_maksud.1', 'mcq', 3, 'assessment', 1, '{"text":"Apakah maksud simpulan bahasa \"buah hati\"?","options":["orang yang meminjamkan wang dengan bunga yang tinggi","tulisan yang buruk","malas bekerja","kekasih / orang yang disayangi"]}'::jsonb, 'Fikirkan gambaran yang digunakan dalam ungkapan itu.', '"buah hati" bermaksud kekasih / orang yang disayangi.', 'published', 'authored'),
('f2-bm-01-q-pbm-0', 'form2', 'f2-bm', 'f2-bm-01', 'f2-bm-01-2', 'bm.f2.1.peribahasa_maksud.0', 'mcq', 2, 'practice', 1, '{"text":"Apakah maksud peribahasa \"Bagai aur dengan tebing\"?","options":["menghormati adat resam tempat yang didiami","hidup saling tolong-menolong","bekerjasama dalam susah dan senang","orang yang pengetahuannya sempit / tidak tahu dunia luar"]}'::jsonb, 'Fikirkan gambaran yang digunakan dalam ungkapan itu.', '"Bagai aur dengan tebing" bermaksud hidup saling tolong-menolong.', 'published', 'authored'),
('f2-bm-01-q-pbm-1', 'form2', 'f2-bm', 'f2-bm-01', 'f2-bm-01-2', 'bm.f2.1.peribahasa_maksud.1', 'mcq', 2, 'assessment', 1, '{"text":"Apakah maksud peribahasa \"Seperti katak di bawah tempurung\"?","options":["mendidik anak biarlah sejak kecil","orang yang pengetahuannya sempit / tidak tahu dunia luar","menghormati adat resam tempat yang didiami","sesuatu yang sukar menjadi mudah apabila sudah biasa"]}'::jsonb, 'Fikirkan gambaran yang digunakan dalam ungkapan itu.', '"Seperti katak di bawah tempurung" bermaksud orang yang pengetahuannya sempit / tidak tahu dunia luar.', 'published', 'authored'),
('f2-bm-01-q-pbm-2', 'form2', 'f2-bm', 'f2-bm-01', 'f2-bm-01-2', 'bm.f2.1.peribahasa_maksud.2', 'mcq', 2, 'practice', 1, '{"text":"Apakah maksud peribahasa \"Seperti kacang lupakan kulit\"?","options":["orang yang lupa asal usul atau tidak mengenang budi","hidup saling tolong-menolong","kesepakatan dicapai melalui perbincangan / muafakat","bekerjasama dalam susah dan senang"]}'::jsonb, 'Fikirkan gambaran yang digunakan dalam ungkapan itu.', '"Seperti kacang lupakan kulit" bermaksud orang yang lupa asal usul atau tidak mengenang budi.', 'published', 'authored'),
('f2-bm-01-q-pbm-3', 'form2', 'f2-bm', 'f2-bm-01', 'f2-bm-01-2', 'bm.f2.1.peribahasa_maksud.3', 'mcq', 2, 'assessment', 1, '{"text":"Apakah maksud peribahasa \"Melentur buluh biarlah dari rebungnya\"?","options":["mendidik anak biarlah sejak kecil","sesuatu yang sukar menjadi mudah apabila sudah biasa","menjaga dengan penuh kasih sayang","usaha atau simpanan yang sedikit lama-kelamaan menjadi banyak"]}'::jsonb, 'Fikirkan gambaran yang digunakan dalam ungkapan itu.', '"Melentur buluh biarlah dari rebungnya" bermaksud mendidik anak biarlah sejak kecil.', 'published', 'authored'),
('f2-bm-01-q-pbm-4', 'form2', 'f2-bm', 'f2-bm-01', 'f2-bm-01-2', 'bm.f2.1.peribahasa_maksud.0', 'mcq', 2, 'practice', 1, '{"text":"Apakah maksud peribahasa \"Sedikit-sedikit, lama-lama jadi bukit\"?","options":["mendidik anak biarlah sejak kecil","bekerjasama dalam susah dan senang","usaha atau simpanan yang sedikit lama-kelamaan menjadi banyak","kesepakatan dicapai melalui perbincangan / muafakat"]}'::jsonb, 'Fikirkan gambaran yang digunakan dalam ungkapan itu.', '"Sedikit-sedikit, lama-lama jadi bukit" bermaksud usaha atau simpanan yang sedikit lama-kelamaan menjadi banyak.', 'published', 'authored'),
('f2-bm-01-q-pbm-5', 'form2', 'f2-bm', 'f2-bm-01', 'f2-bm-01-2', 'bm.f2.1.peribahasa_maksud.1', 'mcq', 3, 'assessment', 1, '{"text":"Apakah maksud peribahasa \"Di mana bumi dipijak, di situ langit dijunjung\"?","options":["hidup saling tolong-menolong","sesuatu yang sukar menjadi mudah apabila sudah biasa","menghormati adat resam tempat yang didiami","menjaga dengan penuh kasih sayang"]}'::jsonb, 'Fikirkan gambaran yang digunakan dalam ungkapan itu.', '"Di mana bumi dipijak, di situ langit dijunjung" bermaksud menghormati adat resam tempat yang didiami.', 'published', 'authored'),
('f2-bm-01-q-pbm-6', 'form2', 'f2-bm', 'f2-bm-01', 'f2-bm-01-2', 'bm.f2.1.peribahasa_maksud.2', 'mcq', 3, 'practice', 1, '{"text":"Apakah maksud peribahasa \"Berat sama dipikul, ringan sama dijinjing\"?","options":["mendidik anak biarlah sejak kecil","bekerjasama dalam susah dan senang","menjaga dengan penuh kasih sayang","hidup saling tolong-menolong"]}'::jsonb, 'Fikirkan gambaran yang digunakan dalam ungkapan itu.', '"Berat sama dipikul, ringan sama dijinjing" bermaksud bekerjasama dalam susah dan senang.', 'published', 'authored'),
('f2-bm-01-q-pbm-7', 'form2', 'f2-bm', 'f2-bm-01', 'f2-bm-01-2', 'bm.f2.1.peribahasa_maksud.3', 'mcq', 3, 'assessment', 1, '{"text":"Apakah maksud peribahasa \"Bulat air kerana pembetung, bulat manusia kerana muafakat\"?","options":["kesepakatan dicapai melalui perbincangan / muafakat","bekerjasama dalam susah dan senang","sesuatu yang sukar menjadi mudah apabila sudah biasa","usaha atau simpanan yang sedikit lama-kelamaan menjadi banyak"]}'::jsonb, 'Fikirkan gambaran yang digunakan dalam ungkapan itu.', '"Bulat air kerana pembetung, bulat manusia kerana muafakat" bermaksud kesepakatan dicapai melalui perbincangan / muafakat.', 'published', 'authored'),
('f2-bm-01-q-pbm-8', 'form2', 'f2-bm', 'f2-bm-01', 'f2-bm-01-2', 'bm.f2.1.peribahasa_maksud.0', 'mcq', 3, 'practice', 1, '{"text":"Apakah maksud peribahasa \"Alah bisa tegal biasa\"?","options":["sesuatu yang sukar menjadi mudah apabila sudah biasa","bekerjasama dalam susah dan senang","usaha atau simpanan yang sedikit lama-kelamaan menjadi banyak","menjaga dengan penuh kasih sayang"]}'::jsonb, 'Fikirkan gambaran yang digunakan dalam ungkapan itu.', '"Alah bisa tegal biasa" bermaksud sesuatu yang sukar menjadi mudah apabila sudah biasa.', 'published', 'authored'),
('f2-bm-01-q-pbm-9', 'form2', 'f2-bm', 'f2-bm-01', 'f2-bm-01-2', 'bm.f2.1.peribahasa_maksud.1', 'mcq', 3, 'assessment', 1, '{"text":"Apakah maksud peribahasa \"Bagai menatang minyak yang penuh\"?","options":["usaha atau simpanan yang sedikit lama-kelamaan menjadi banyak","orang yang lupa asal usul atau tidak mengenang budi","kesepakatan dicapai melalui perbincangan / muafakat","menjaga dengan penuh kasih sayang"]}'::jsonb, 'Fikirkan gambaran yang digunakan dalam ungkapan itu.', '"Bagai menatang minyak yang penuh" bermaksud menjaga dengan penuh kasih sayang.', 'published', 'authored'),
('f2-en-01-q-ps-1', 'form2', 'f2-en', 'f2-en-01', 'f2-en-01-1', 'en.f2.1.present_simple', 'mcq', 1, 'practice', 1, '{"text":"Choose the correct word: My sister ___ to school by bus every day.","options":["goes","go","going","is go"]}'::jsonb, '"Every day" = a habit. He/she/it takes -s.', '"Every day" shows a habit → present simple. With "my sister" (she), add -es: goes.', 'published', 'authored'),
('f2-en-01-q-ps-2', 'form2', 'f2-en', 'f2-en-01', 'f2-en-01-1', 'en.f2.1.present_simple', 'fill', 2, 'assessment', 1, '{"text":"Fill in the blank with the correct form of \"watch\": Amir ___ football on Saturdays."}'::jsonb, null, 'Habit (on Saturdays) + he → watches (-es after "ch").', 'published', 'authored'),
('f2-en-01-q-ps-3', 'form2', 'f2-en', 'f2-en-01', 'f2-en-01-1', 'en.f2.1.present_simple', 'mcq', 2, 'practice', 1, '{"text":"Which sentence is correct?","options":["She doesn''t like durian.","She don''t like durian.","She doesn''t likes durian.","She not like durian."]}'::jsonb, null, 'Negative present simple with she: does not (doesn''t) + base verb "like".', 'published', 'authored'),
('f2-en-01-q-pc-1', 'form2', 'f2-en', 'f2-en-01', 'f2-en-01-1', 'en.f2.1.present_continuous', 'mcq', 1, 'practice', 1, '{"text":"Look! The twins ___ in the rain.","options":["are playing","play","plays","is playing"]}'::jsonb, '"Look!" means it is happening now.', 'Happening now → present continuous: are (twins = they) + playing.', 'published', 'authored'),
('f2-en-01-q-pc-2', 'form2', 'f2-en', 'f2-en-01', 'f2-en-01-1', 'en.f2.1.present_continuous', 'fill', 2, 'assessment', 1, '{"text":"Complete: Please be quiet. The baby ___ (sleep)."}'::jsonb, null, 'Happening right now → is + sleeping.', 'published', 'authored'),
('f2-en-01-q-pc-3', 'form2', 'f2-en', 'f2-en-01', 'f2-en-01-1', 'en.f2.1.simple_vs_continuous', 'mcq', 3, 'assessment', 1, '{"text":"Choose the best option: Usually I walk to school, but today I ___ a lift from my father.","options":["am getting","get","got","gets"]}'::jsonb, null, '"Usually" → simple (walk); "today" (temporary, now) → continuous: am getting.', 'published', 'authored'),
('f2-en-01-q-pc-4', 'form2', 'f2-en', 'f2-en-01', 'f2-en-01-1', 'en.f2.1.simple_vs_continuous', 'mcq', 3, 'practice', 1, '{"text":"Which sentence uses the present continuous correctly?","options":["I am revising for my test this week.","I am knowing the answer.","I am liking this song.","Water is boiling at 100 °C always."]}'::jsonb, null, 'Verbs like know and like are not normally used in continuous form. Facts use present simple.', 'published', 'authored'),
('f2-en-01-q-pc-5', 'form2', 'f2-en', 'f2-en-01', 'f2-en-01-1', 'en.f2.1.simple_vs_continuous', 'tf', 3, 'assessment', 1, '{"text":"True or false: \"The sun rises in the east\" uses the present simple because it is a general fact."}'::jsonb, null, 'General truths and facts use the present simple.', 'published', 'authored'),
('f2-en-01-q-pa-1', 'form2', 'f2-en', 'f2-en-01', 'f2-en-01-2', 'en.f2.1.past_simple', 'mcq', 1, 'practice', 1, '{"text":"Yesterday, we ___ nasi lemak for breakfast.","options":["ate","eat","eaten","eating"]}'::jsonb, '"Yesterday" = finished past time.', 'Finished past action → past simple. Eat is irregular: ate.', 'published', 'authored'),
('f2-en-01-q-pa-2', 'form2', 'f2-en', 'f2-en-01', 'f2-en-01-2', 'en.f2.1.past_simple', 'fill', 2, 'assessment', 1, '{"text":"Write the past simple of \"buy\": Last week, Mum ___ a new bag."}'::jsonb, null, 'Buy → bought (irregular).', 'published', 'authored'),
('f2-en-01-q-pa-3', 'form2', 'f2-en', 'f2-en-01', 'f2-en-01-2', 'en.f2.1.irregular', 'match', 3, 'practice', 1, '{"text":"Match the verb to its past simple form.","left":["go","write","take","think"],"right":["went","wrote","took","thought"]}'::jsonb, null, 'go–went, write–wrote, take–took, think–thought.', 'published', 'authored'),
('f2-en-01-q-pa-4', 'form2', 'f2-en', 'f2-en-01', 'f2-en-01-2', 'en.f2.1.irregular', 'match', 3, 'assessment', 2, '{"text":"Match the verb to its past simple form.","left":["catch","teach","swim","bring"],"right":["caught","taught","swam","brought"]}'::jsonb, null, 'catch–caught, teach–taught, swim–swam, bring–brought.', 'published', 'authored'),
('f2-en-01-q-pa-5', 'form2', 'f2-en', 'f2-en-01', 'f2-en-01-2', 'en.f2.1.past_continuous', 'mcq', 3, 'practice', 1, '{"text":"I ___ my homework when the lights went out.","options":["was doing","did","am doing","were doing"]}'::jsonb, null, 'Longer action in progress (was doing) interrupted by a short action (went out).', 'published', 'authored'),
('f2-en-01-q-pa-6', 'form2', 'f2-en', 'f2-en-01', 'f2-en-01-2', 'en.f2.1.past_continuous', 'mcq', 4, 'assessment', 1, '{"text":"While the teacher ___, the students listened carefully.","options":["was explaining","explains","explained was","is explaining"]}'::jsonb, null, '"While" + action in progress in the past → past continuous: was explaining.', 'published', 'authored'),
('f2-en-01-q-pa-7', 'form2', 'f2-en', 'f2-en-01', 'f2-en-01-2', 'en.f2.1.past_negative', 'mcq', 2, 'assessment', 1, '{"text":"Choose the correct negative: They ___ the match last night.","options":["didn''t watch","didn''t watched","not watched","don''t watched"]}'::jsonb, null, 'Past negative: did not (didn''t) + base verb.', 'published', 'authored'),
('f2-en-01-q-fu-1', 'form2', 'f2-en', 'f2-en-01', 'f2-en-01-3', 'en.f2.1.future_will', 'mcq', 2, 'practice', 1, '{"text":"The phone is ringing. — Don''t worry, I ___ answer it.","options":["will","am going to","answered","am answer"]}'::jsonb, 'Is it a quick decision made now?', 'A decision made at the moment of speaking → will.', 'published', 'authored'),
('f2-en-01-q-fu-2', 'form2', 'f2-en', 'f2-en-01', 'f2-en-01-3', 'en.f2.1.future_going_to', 'mcq', 2, 'practice', 1, '{"text":"Look at those dark clouds! It ___ rain.","options":["is going to","will be","rains","rained"]}'::jsonb, null, 'Prediction based on evidence you can see now → going to.', 'published', 'authored'),
('f2-en-01-q-fu-3', 'form2', 'f2-en', 'f2-en-01', 'f2-en-01-3', 'en.f2.1.future_going_to', 'mcq', 3, 'assessment', 1, '{"text":"We have bought the tickets. We ___ visit Langkawi in December.","options":["are going to","will","visited","visit"]}'::jsonb, null, 'A plan already decided → going to.', 'published', 'authored'),
('f2-en-01-q-fu-4', 'form2', 'f2-en', 'f2-en-01', 'f2-en-01-3', 'en.f2.1.future_will', 'fill', 3, 'assessment', 1, '{"text":"Complete with will + verb: I think Malaysia ___ (win) the match tomorrow."}'::jsonb, null, 'Opinion/prediction with "I think" → will + base verb.', 'published', 'authored'),
('f2-en-01-q-mix-1', 'form2', 'f2-en', 'f2-en-01', 'f2-en-01-3', 'en.f2.1.tense_mix', 'order', 4, 'practice', 1, '{"text":"Arrange the words to make a correct sentence.","items":["She","is going to","join","the debate club"]}'::jsonb, null, 'Subject + is going to + base verb + object.', 'published', 'authored'),
('f2-en-01-q-mix-2', 'form2', 'f2-en', 'f2-en-01', 'f2-en-01-3', 'en.f2.1.tense_mix', 'mcq', 5, 'assessment', 2, '{"text":"Choose the correct sequence of verbs: Last year I ___ in Ipoh. Now I ___ in Kuching, and next year I ___ to Kota Kinabalu.","options":["lived / live / am going to move","live / lived / moved","was living / live / move","lived / am live / will moving"]}'::jsonb, null, 'Past (last year) → lived; present fact (now) → live; plan → am going to move.', 'published', 'authored'),
('f2-en-01-q-mix-3', 'form2', 'f2-en', 'f2-en-01', 'f2-en-01-2', 'en.f2.1.reading', 'mcq', 3, 'assessment', 1, '{"passage":"Mei Ling woke up late on Monday. She was brushing her teeth when her friend called. They usually cycle to school together, but that day Mei Ling''s father drove them because it was raining.","text":"Why did Mei Ling''s father drive them to school?","options":["Because it was raining","Because Mei Ling woke up late","Because her friend called","Because they usually drive"]}'::jsonb, null, 'The passage says "because it was raining".', 'published', 'authored'),
('f2-en-01-q-mix-4', 'form2', 'f2-en', 'f2-en-01', 'f2-en-01-2', 'en.f2.1.reading', 'mcq', 3, 'practice', 1, '{"passage":"Mei Ling woke up late on Monday. She was brushing her teeth when her friend called. They usually cycle to school together, but that day Mei Ling''s father drove them because it was raining.","text":"What was Mei Ling doing when her friend called?","options":["Brushing her teeth","Cycling to school","Eating breakfast","Sleeping"]}'::jsonb, null, '"She was brushing her teeth when her friend called."', 'published', 'authored'),
('f2-mt-01-q-pas-1', 'form2', 'f2-mt', 'f2-mt-01', 'f2-mt-01-1', 'mt.f2.1.pascal', 'mcq', 2, 'practice', 1, '{"text":"In Pascal''s Triangle, each number is found by…","options":["adding the two numbers directly above it","multiplying the two numbers above it","doubling the number on its left","adding 1 to the number above it"]}'::jsonb, 'Look at row 1 2 1 and row 1 3 3 1.', 'Each inside number is the sum of the two numbers just above it, e.g. 1 + 2 = 3.', 'published', 'authored'),
('f2-mt-01-q-pas-2', 'form2', 'f2-mt', 'f2-mt-01', 'f2-mt-01-1', 'mt.f2.1.pascal', 'fill', 3, 'assessment', 1, '{"text":"Complete the next row of Pascal''s Triangle after 1 4 6 4 1. Write the numbers separated by spaces."}'::jsonb, null, '1, 1+4=5, 4+6=10, 6+4=10, 4+1=5, 1 → 1 5 10 10 5 1.', 'published', 'authored'),
('f2-mt-01-q-fib-1', 'form2', 'f2-mt', 'f2-mt-01', 'f2-mt-01-1', 'mt.f2.1.fibonacci', 'numeric', 2, 'practice', 1, '{"text":"Fibonacci numbers: 1, 1, 2, 3, 5, 8, 13, … What is the next number?"}'::jsonb, 'Add the two numbers before it.', '8 + 13 = 21. Each Fibonacci number is the sum of the two before it.', 'published', 'authored'),
('f2-mt-01-q-fib-2', 'form2', 'f2-mt', 'f2-mt-01', 'f2-mt-01-1', 'mt.f2.1.fibonacci', 'numeric', 3, 'assessment', 1, '{"text":"In a Fibonacci sequence 2, 3, 5, 8, x, 21, … find x."}'::jsonb, null, '5 + 8 = 13, and 8 + 13 = 21 ✓.', 'published', 'authored'),
('f2-mt-01-q-fib-3', 'form2', 'f2-mt', 'f2-mt-01', 'f2-mt-01-1', 'mt.f2.1.fibonacci', 'numeric', 3, 'assessment', 1, '{"text":"Fibonacci: 1, 1, 2, 3, 5, 8, 13, 21, 34, … What is the 11th number?"}'::jsonb, null, '10th = 21 + 34 = 55, 11th = 34 + 55 = 89.', 'published', 'authored'),
('f2-mt-01-q-odd-1', 'form2', 'f2-mt', 'f2-mt-01', 'f2-mt-01-1', 'mt.f2.1.number_sets', 'tf', 1, 'practice', 1, '{"text":"True or false: the pattern of odd numbers 1, 3, 5, 7, … is \"add 2\"."}'::jsonb, null, 'Each odd number is 2 more than the one before it.', 'published', 'authored'),
('f2-mt-01-q-odd-2', 'form2', 'f2-mt', 'f2-mt-01', 'f2-mt-01-1', 'mt.f2.1.number_sets', 'tf', 1, 'assessment', 1, '{"text":"True or false: the even numbers 2, 4, 6, 8, … form a pattern \"multiply by 2\"."}'::jsonb, null, '2 × 2 = 4 but 4 × 2 = 8, not 6. The pattern is "add 2".', 'published', 'authored'),
('f2-mt-01-q-dots-1', 'form2', 'f2-mt', 'f2-mt-01', 'f2-mt-01-1', 'mt.f2.1.shape_pattern', 'numeric', 2, 'practice', 1, '{"text":"A dot pattern has 1, 3, 6, 10 dots in its first four diagrams (triangular numbers). How many dots in diagram 5?"}'::jsonb, 'The increases are +2, +3, +4, …', 'The increase grows by 1 each time: +2, +3, +4, so next is +5. 10 + 5 = 15.', 'published', 'authored'),
('f2-mt-01-q-dots-2', 'form2', 'f2-mt', 'f2-mt-01', 'f2-mt-01-1', 'mt.f2.1.shape_pattern', 'numeric', 3, 'assessment', 1, '{"text":"Square numbers: 1, 4, 9, 16, … What is the 7th square number?"}'::jsonb, null, 'The nth square number is n × n, so 7 × 7 = 49.', 'published', 'authored'),
('f2-mt-01-q-seqdef-1', 'form2', 'f2-mt', 'f2-mt-01', 'f2-mt-01-2', 'mt.f2.1.sequence_def', 'mcq', 1, 'practice', 1, '{"text":"Which of these is a sequence?","options":["5, 9, 13, 17, …","3, 8, 2, 11, …","7, 1, 9, 4, …","2, 9, 5, 5, …"]}'::jsonb, null, 'A sequence is a set of numbers arranged by a pattern. 5, 9, 13, 17 follows "add 4".', 'published', 'authored'),
('f2-mt-01-q-seqdef-2', 'form2', 'f2-mt', 'f2-mt-01', 'f2-mt-01-2', 'mt.f2.1.sequence_def', 'mcq', 2, 'assessment', 1, '{"text":"Which list is NOT a sequence?","options":["4, 7, 10, 13","40, 20, 10, 5","6, 2, 9, 1","1, 4, 9, 16"]}'::jsonb, null, '6, 2, 9, 1 has no consistent pattern, so it is not a sequence.', 'published', 'authored'),
('f2-mt-01-q-order-1', 'form2', 'f2-mt', 'f2-mt-01', 'f2-mt-01-2', 'mt.f2.1.arith_next', 'order', 2, 'practice', 1, '{"text":"Arrange these numbers to form a sequence with pattern \"subtract 6\", starting from the largest.","items":["30","18","24","12","6"]}'::jsonb, null, '30 − 6 = 24, 24 − 6 = 18, 18 − 6 = 12, 12 − 6 = 6.', 'published', 'authored'),
('f2-mt-01-q-gen-alg-1', 'form2', 'f2-mt', 'f2-mt-01', 'f2-mt-01-3', 'mt.f2.1.nth_rule', 'mcq', 4, 'practice', 1, '{"text":"Which expression gives the nth term of 3, 7, 11, 15, …?","options":["4n − 1","4n + 3","3n + 4","n + 4"]}'::jsonb, 'Test n = 1: which expression gives 3?', 'd = 4, a = 3. Tₙ = 3 + (n − 1)(4) = 4n − 1. Check: n = 2 → 7 ✓.', 'published', 'authored'),
('f2-mt-01-q-gen-alg-2', 'form2', 'f2-mt', 'f2-mt-01', 'f2-mt-01-3', 'mt.f2.1.nth_rule', 'mcq', 4, 'assessment', 1, '{"text":"The nth term of a sequence is 5n + 2. What are its first three terms?","options":["7, 12, 17","5, 10, 15","2, 7, 12","7, 9, 11"]}'::jsonb, null, 'n = 1: 5 + 2 = 7; n = 2: 12; n = 3: 17.', 'published', 'authored'),
('f2-mt-01-q-gen-alg-3', 'form2', 'f2-mt', 'f2-mt-01', 'f2-mt-01-3', 'mt.f2.1.nth_rule', 'mcq', 5, 'assessment', 2, '{"text":"Which expression gives the nth term of 20, 17, 14, 11, …?","options":["23 − 3n","20 − 3n","3n + 17","17 − 3n"]}'::jsonb, null, 'a = 20, d = −3. Tₙ = 20 + (n − 1)(−3) = 23 − 3n. Check n = 1 → 20 ✓.', 'published', 'authored'),
('f2-mt-01-q-gen-alg-4', 'form2', 'f2-mt', 'f2-mt-01', 'f2-mt-01-3', 'mt.f2.1.nth_rule', 'mcq', 4, 'practice', 1, '{"text":"Which expression gives the nth term of 6, 11, 16, 21, …?","options":["5n + 1","6n","5n + 6","n + 5"]}'::jsonb, null, 'd = 5, so Tₙ = 6 + (n − 1)(5) = 5n + 1.', 'published', 'authored'),
('f2-mt-01-q-seq-next-0', 'form2', 'f2-mt', 'f2-mt-01', 'f2-mt-01-2', 'mt.f2.1.arith_next', 'numeric', 1, 'practice', 1, '{"text":"What is the next number in the sequence?\n-5, 3, 11, 19, …"}'::jsonb, 'Find the difference between two neighbouring numbers. Is it the same each time?', 'Each term increases by 8. So the next term is 19 + 8 = 27.', 'published', 'authored'),
('f2-mt-01-q-seq-next-1', 'form2', 'f2-mt', 'f2-mt-01', 'f2-mt-01-2', 'mt.f2.1.arith_next', 'numeric', 1, 'assessment', 1, '{"text":"What is the next number in the sequence?\n12, 17, 22, 27, …"}'::jsonb, 'Find the difference between two neighbouring numbers. Is it the same each time?', 'Each term increases by 5. So the next term is 27 + 5 = 32.', 'published', 'authored'),
('f2-mt-01-q-seq-next-2', 'form2', 'f2-mt', 'f2-mt-01', 'f2-mt-01-2', 'mt.f2.1.arith_next', 'numeric', 1, 'practice', 1, '{"text":"What is the next number in the sequence?\n5, 11, 17, 23, …"}'::jsonb, 'Find the difference between two neighbouring numbers. Is it the same each time?', 'Each term increases by 6. So the next term is 23 + 6 = 29.', 'published', 'authored'),
('f2-mt-01-q-seq-next-3', 'form2', 'f2-mt', 'f2-mt-01', 'f2-mt-01-2', 'mt.f2.1.arith_next', 'numeric', 1, 'assessment', 1, '{"text":"What is the next number in the sequence?\n14, 25, 36, 47, …"}'::jsonb, 'Find the difference between two neighbouring numbers. Is it the same each time?', 'Each term increases by 11. So the next term is 47 + 11 = 58.', 'published', 'authored'),
('f2-mt-01-q-seq-next-4', 'form2', 'f2-mt', 'f2-mt-01', 'f2-mt-01-2', 'mt.f2.1.arith_next', 'numeric', 1, 'practice', 1, '{"text":"What is the next number in the sequence?\n-1, -8, -15, -22, …"}'::jsonb, 'Find the difference between two neighbouring numbers. Is it the same each time?', 'Each term decreases by 7. So the next term is -22 − 7 = -29.', 'published', 'authored'),
('f2-mt-01-q-seq-next-5', 'form2', 'f2-mt', 'f2-mt-01', 'f2-mt-01-2', 'mt.f2.1.arith_next', 'numeric', 2, 'assessment', 1, '{"text":"What is the next number in the sequence?\n5, 13, 21, 29, …"}'::jsonb, 'Find the difference between two neighbouring numbers. Is it the same each time?', 'Each term increases by 8. So the next term is 29 + 8 = 37.', 'published', 'authored'),
('f2-mt-01-q-seq-next-6', 'form2', 'f2-mt', 'f2-mt-01', 'f2-mt-01-2', 'mt.f2.1.arith_next', 'numeric', 2, 'practice', 1, '{"text":"What is the next number in the sequence?\n6, 15, 24, 33, …"}'::jsonb, 'Find the difference between two neighbouring numbers. Is it the same each time?', 'Each term increases by 9. So the next term is 33 + 9 = 42.', 'published', 'authored'),
('f2-mt-01-q-seq-next-7', 'form2', 'f2-mt', 'f2-mt-01', 'f2-mt-01-2', 'mt.f2.1.arith_next', 'numeric', 2, 'assessment', 1, '{"text":"What is the next number in the sequence?\n9, 4, -1, -6, …"}'::jsonb, 'Find the difference between two neighbouring numbers. Is it the same each time?', 'Each term decreases by 5. So the next term is -6 − 5 = -11.', 'published', 'authored'),
('f2-mt-01-q-seq-next-8', 'form2', 'f2-mt', 'f2-mt-01', 'f2-mt-01-2', 'mt.f2.1.arith_next', 'numeric', 2, 'practice', 1, '{"text":"What is the next number in the sequence?\n-8, -5, -2, 1, …"}'::jsonb, 'Find the difference between two neighbouring numbers. Is it the same each time?', 'Each term increases by 3. So the next term is 1 + 3 = 4.', 'published', 'authored'),
('f2-mt-01-q-seq-next-9', 'form2', 'f2-mt', 'f2-mt-01', 'f2-mt-01-2', 'mt.f2.1.arith_next', 'numeric', 2, 'assessment', 1, '{"text":"What is the next number in the sequence?\n-9, -13, -17, -21, …"}'::jsonb, 'Find the difference between two neighbouring numbers. Is it the same each time?', 'Each term decreases by 4. So the next term is -21 − 4 = -25.', 'published', 'authored'),
('f2-mt-01-q-seq-next-10', 'form2', 'f2-mt', 'f2-mt-01', 'f2-mt-01-2', 'mt.f2.1.arith_next', 'numeric', 2, 'practice', 1, '{"text":"What is the next number in the sequence?\n21, 18, 15, 12, …"}'::jsonb, 'Find the difference between two neighbouring numbers. Is it the same each time?', 'Each term decreases by 3. So the next term is 12 − 3 = 9.', 'published', 'authored'),
('f2-mt-01-q-seq-next-11', 'form2', 'f2-mt', 'f2-mt-01', 'f2-mt-01-2', 'mt.f2.1.arith_next', 'numeric', 2, 'assessment', 1, '{"text":"What is the next number in the sequence?\n-8, -3, 2, 7, …"}'::jsonb, 'Find the difference between two neighbouring numbers. Is it the same each time?', 'Each term increases by 5. So the next term is 7 + 5 = 12.', 'published', 'authored'),
('f2-mt-01-q-seq-next-12', 'form2', 'f2-mt', 'f2-mt-01', 'f2-mt-01-2', 'mt.f2.1.arith_next', 'numeric', 2, 'practice', 1, '{"text":"What is the next number in the sequence?\n-9, -4, 1, 6, …"}'::jsonb, 'Find the difference between two neighbouring numbers. Is it the same each time?', 'Each term increases by 5. So the next term is 6 + 5 = 11.', 'published', 'authored'),
('f2-mt-01-q-seq-next-13', 'form2', 'f2-mt', 'f2-mt-01', 'f2-mt-01-2', 'mt.f2.1.arith_next', 'numeric', 2, 'assessment', 1, '{"text":"What is the next number in the sequence?\n-8, -5, -2, 1, …"}'::jsonb, 'Find the difference between two neighbouring numbers. Is it the same each time?', 'Each term increases by 3. So the next term is 1 + 3 = 4.', 'published', 'authored'),
('f2-mt-01-q-seq-geo-0', 'form2', 'f2-mt', 'f2-mt-01', 'f2-mt-01-2', 'mt.f2.1.geo_next', 'numeric', 3, 'practice', 1, '{"text":"Find the next term: 128, 64, 32, 16, …"}'::jsonb, 'The differences are not equal. Try dividing a term by the one before it.', 'Each term is divided by 2. Next: 16 ÷ 2 = 8.', 'published', 'authored'),
('f2-mt-01-q-seq-geo-1', 'form2', 'f2-mt', 'f2-mt-01', 'f2-mt-01-2', 'mt.f2.1.geo_next', 'numeric', 3, 'assessment', 1, '{"text":"Find the next term: 81, 40.5, 20.25, 10.13, …"}'::jsonb, 'The differences are not equal. Try dividing a term by the one before it.', 'Each term is divided by 2. Next: 10.13 ÷ 2 = 5.06.', 'published', 'authored'),
('f2-mt-01-q-seq-geo-2', 'form2', 'f2-mt', 'f2-mt-01', 'f2-mt-01-2', 'mt.f2.1.geo_next', 'numeric', 3, 'practice', 1, '{"text":"Find the next term: 64, 32, 16, 8, …"}'::jsonb, 'The differences are not equal. Try dividing a term by the one before it.', 'Each term is divided by 2. Next: 8 ÷ 2 = 4.', 'published', 'authored'),
('f2-mt-01-q-seq-geo-3', 'form2', 'f2-mt', 'f2-mt-01', 'f2-mt-01-2', 'mt.f2.1.geo_next', 'numeric', 3, 'assessment', 1, '{"text":"Find the next term: 2, 4, 8, 16, …"}'::jsonb, 'The differences are not equal. Try dividing a term by the one before it.', 'Each term is multiplied by 2. Next: 16 × 2 = 32.', 'published', 'authored'),
('f2-mt-01-q-seq-geo-4', 'form2', 'f2-mt', 'f2-mt-01', 'f2-mt-01-2', 'mt.f2.1.geo_next', 'numeric', 3, 'practice', 1, '{"text":"Find the next term: 5, 10, 20, 40, …"}'::jsonb, 'The differences are not equal. Try dividing a term by the one before it.', 'Each term is multiplied by 2. Next: 40 × 2 = 80.', 'published', 'authored'),
('f2-mt-01-q-seq-geo-5', 'form2', 'f2-mt', 'f2-mt-01', 'f2-mt-01-2', 'mt.f2.1.geo_next', 'numeric', 3, 'assessment', 1, '{"text":"Find the next term: 64, 32, 16, 8, …"}'::jsonb, 'The differences are not equal. Try dividing a term by the one before it.', 'Each term is divided by 2. Next: 8 ÷ 2 = 4.', 'published', 'authored'),
('f2-mt-01-q-seq-geo-6', 'form2', 'f2-mt', 'f2-mt-01', 'f2-mt-01-2', 'mt.f2.1.geo_next', 'numeric', 3, 'practice', 1, '{"text":"Find the next term: 2, 4, 8, 16, …"}'::jsonb, 'The differences are not equal. Try dividing a term by the one before it.', 'Each term is multiplied by 2. Next: 16 × 2 = 32.', 'published', 'authored'),
('f2-mt-01-q-seq-geo-7', 'form2', 'f2-mt', 'f2-mt-01', 'f2-mt-01-2', 'mt.f2.1.geo_next', 'numeric', 3, 'assessment', 1, '{"text":"Find the next term: 128, 64, 32, 16, …"}'::jsonb, 'The differences are not equal. Try dividing a term by the one before it.', 'Each term is divided by 2. Next: 16 ÷ 2 = 8.', 'published', 'authored'),
('f2-mt-01-q-seq-nth-0', 'form2', 'f2-mt', 'f2-mt-01', 'f2-mt-01-3', 'mt.f2.1.nth_term', 'numeric', 3, 'practice', 2, '{"text":"The sequence 3, 9, 15, 21, … follows a pattern.\nFind the 14th term, T₁₄."}'::jsonb, 'Write the rule as Tₙ = first term + (n − 1) × difference.', 'First term a = 3, difference d = 6.
Tₙ = 3 + (n − 1)(6)
T₁₄ = 3 + (14 − 1)(6) = 3 + 78 = 81.', 'published', 'authored'),
('f2-mt-01-q-seq-nth-1', 'form2', 'f2-mt', 'f2-mt-01', 'f2-mt-01-3', 'mt.f2.1.nth_term', 'numeric', 3, 'assessment', 2, '{"text":"The sequence 12, 15, 18, 21, … follows a pattern.\nFind the 16th term, T₁₆."}'::jsonb, 'Write the rule as Tₙ = first term + (n − 1) × difference.', 'First term a = 12, difference d = 3.
Tₙ = 12 + (n − 1)(3)
T₁₆ = 12 + (16 − 1)(3) = 12 + 45 = 57.', 'published', 'authored'),
('f2-mt-01-q-seq-nth-2', 'form2', 'f2-mt', 'f2-mt-01', 'f2-mt-01-3', 'mt.f2.1.nth_term', 'numeric', 3, 'practice', 2, '{"text":"The sequence 14, 16, 18, 20, … follows a pattern.\nFind the 13th term, T₁₃."}'::jsonb, 'Write the rule as Tₙ = first term + (n − 1) × difference.', 'First term a = 14, difference d = 2.
Tₙ = 14 + (n − 1)(2)
T₁₃ = 14 + (13 − 1)(2) = 14 + 24 = 38.', 'published', 'authored'),
('f2-mt-01-q-seq-nth-3', 'form2', 'f2-mt', 'f2-mt-01', 'f2-mt-01-3', 'mt.f2.1.nth_term', 'numeric', 3, 'assessment', 2, '{"text":"The sequence 10, 17, 24, 31, … follows a pattern.\nFind the 15th term, T₁₅."}'::jsonb, 'Write the rule as Tₙ = first term + (n − 1) × difference.', 'First term a = 10, difference d = 7.
Tₙ = 10 + (n − 1)(7)
T₁₅ = 10 + (15 − 1)(7) = 10 + 98 = 108.', 'published', 'authored'),
('f2-mt-01-q-seq-nth-4', 'form2', 'f2-mt', 'f2-mt-01', 'f2-mt-01-3', 'mt.f2.1.nth_term', 'numeric', 3, 'practice', 2, '{"text":"The sequence 6, 12, 18, 24, … follows a pattern.\nFind the 10th term, T₁₀."}'::jsonb, 'Write the rule as Tₙ = first term + (n − 1) × difference.', 'First term a = 6, difference d = 6.
Tₙ = 6 + (n − 1)(6)
T₁₀ = 6 + (10 − 1)(6) = 6 + 54 = 60.', 'published', 'authored'),
('f2-mt-01-q-seq-nth-5', 'form2', 'f2-mt', 'f2-mt-01', 'f2-mt-01-3', 'mt.f2.1.nth_term', 'numeric', 3, 'assessment', 2, '{"text":"The sequence 13, 18, 23, 28, … follows a pattern.\nFind the 18th term, T₁₈."}'::jsonb, 'Write the rule as Tₙ = first term + (n − 1) × difference.', 'First term a = 13, difference d = 5.
Tₙ = 13 + (n − 1)(5)
T₁₈ = 13 + (18 − 1)(5) = 13 + 85 = 98.', 'published', 'authored'),
('f2-mt-01-q-seq-nth-6', 'form2', 'f2-mt', 'f2-mt-01', 'f2-mt-01-3', 'mt.f2.1.nth_term', 'numeric', 4, 'practice', 2, '{"text":"The sequence 7, 14, 21, 28, … follows a pattern.\nFind the 14th term, T₁₄."}'::jsonb, 'Write the rule as Tₙ = first term + (n − 1) × difference.', 'First term a = 7, difference d = 7.
Tₙ = 7 + (n − 1)(7)
T₁₄ = 7 + (14 − 1)(7) = 7 + 91 = 98.', 'published', 'authored'),
('f2-mt-01-q-seq-nth-7', 'form2', 'f2-mt', 'f2-mt-01', 'f2-mt-01-3', 'mt.f2.1.nth_term', 'numeric', 4, 'assessment', 2, '{"text":"The sequence 4, 6, 8, 10, … follows a pattern.\nFind the 14th term, T₁₄."}'::jsonb, 'Write the rule as Tₙ = first term + (n − 1) × difference.', 'First term a = 4, difference d = 2.
Tₙ = 4 + (n − 1)(2)
T₁₄ = 4 + (14 − 1)(2) = 4 + 26 = 30.', 'published', 'authored'),
('f2-mt-01-q-seq-nth-8', 'form2', 'f2-mt', 'f2-mt-01', 'f2-mt-01-3', 'mt.f2.1.nth_term', 'numeric', 4, 'practice', 2, '{"text":"The sequence 10, 15, 20, 25, … follows a pattern.\nFind the 9th term, T₉."}'::jsonb, 'Write the rule as Tₙ = first term + (n − 1) × difference.', 'First term a = 10, difference d = 5.
Tₙ = 10 + (n − 1)(5)
T₉ = 10 + (9 − 1)(5) = 10 + 40 = 50.', 'published', 'authored'),
('f2-mt-01-q-seq-nth-9', 'form2', 'f2-mt', 'f2-mt-01', 'f2-mt-01-3', 'mt.f2.1.nth_term', 'numeric', 4, 'assessment', 2, '{"text":"The sequence 2, 8, 14, 20, … follows a pattern.\nFind the 10th term, T₁₀."}'::jsonb, 'Write the rule as Tₙ = first term + (n − 1) × difference.', 'First term a = 2, difference d = 6.
Tₙ = 2 + (n − 1)(6)
T₁₀ = 2 + (10 − 1)(6) = 2 + 54 = 56.', 'published', 'authored'),
('f2-mt-01-q-seq-nth-10', 'form2', 'f2-mt', 'f2-mt-01', 'f2-mt-01-3', 'mt.f2.1.nth_term', 'numeric', 4, 'practice', 2, '{"text":"The sequence 11, 16, 21, 26, … follows a pattern.\nFind the 18th term, T₁₈."}'::jsonb, 'Write the rule as Tₙ = first term + (n − 1) × difference.', 'First term a = 11, difference d = 5.
Tₙ = 11 + (n − 1)(5)
T₁₈ = 11 + (18 − 1)(5) = 11 + 85 = 96.', 'published', 'authored'),
('f2-mt-01-q-seq-nth-11', 'form2', 'f2-mt', 'f2-mt-01', 'f2-mt-01-3', 'mt.f2.1.nth_term', 'numeric', 4, 'assessment', 2, '{"text":"The sequence 4, 9, 14, 19, … follows a pattern.\nFind the 20th term, T₂₀."}'::jsonb, 'Write the rule as Tₙ = first term + (n − 1) × difference.', 'First term a = 4, difference d = 5.
Tₙ = 4 + (n − 1)(5)
T₂₀ = 4 + (20 − 1)(5) = 4 + 95 = 99.', 'published', 'authored'),
('f2-mt-01-q-seq-nth-12', 'form2', 'f2-mt', 'f2-mt-01', 'f2-mt-01-3', 'mt.f2.1.nth_term', 'numeric', 4, 'practice', 2, '{"text":"The sequence 11, 17, 23, 29, … follows a pattern.\nFind the 11th term, T₁₁."}'::jsonb, 'Write the rule as Tₙ = first term + (n − 1) × difference.', 'First term a = 11, difference d = 6.
Tₙ = 11 + (n − 1)(6)
T₁₁ = 11 + (11 − 1)(6) = 11 + 60 = 71.', 'published', 'authored'),
('f2-mt-01-q-seq-nth-13', 'form2', 'f2-mt', 'f2-mt-01', 'f2-mt-01-3', 'mt.f2.1.nth_term', 'numeric', 4, 'assessment', 2, '{"text":"The sequence 14, 21, 28, 35, … follows a pattern.\nFind the 19th term, T₁₉."}'::jsonb, 'Write the rule as Tₙ = first term + (n − 1) × difference.', 'First term a = 14, difference d = 7.
Tₙ = 14 + (n − 1)(7)
T₁₉ = 14 + (19 − 1)(7) = 14 + 126 = 140.', 'published', 'authored'),
('f2-mt-01-q-seq-rule-0', 'form2', 'f2-mt', 'f2-mt-01', 'f2-mt-01-1', 'mt.f2.1.pattern_rule', 'mcq', 1, 'practice', 1, '{"text":"Which statement describes the pattern of 13, 18, 23, 28, …?","options":["Subtract 5 from the previous number","Multiply the previous number by 5","Add 6 to the previous number","Add 5 to the previous number"]}'::jsonb, 'Subtract the first number from the second number.', '18 − 13 = 5, 23 − 18 = 5. The pattern is "add 5".', 'published', 'authored'),
('f2-mt-01-q-seq-rule-1', 'form2', 'f2-mt', 'f2-mt-01', 'f2-mt-01-1', 'mt.f2.1.pattern_rule', 'mcq', 1, 'assessment', 1, '{"text":"Which statement describes the pattern of 5, 10, 15, 20, …?","options":["Add 5 to the previous number","Add 6 to the previous number","Multiply the previous number by 5","Subtract 5 from the previous number"]}'::jsonb, 'Subtract the first number from the second number.', '10 − 5 = 5, 15 − 10 = 5. The pattern is "add 5".', 'published', 'authored'),
('f2-mt-01-q-seq-rule-2', 'form2', 'f2-mt', 'f2-mt-01', 'f2-mt-01-1', 'mt.f2.1.pattern_rule', 'mcq', 1, 'practice', 1, '{"text":"Which statement describes the pattern of 5, 8, 11, 14, …?","options":["Add 4 to the previous number","Add 3 to the previous number","Subtract 3 from the previous number","Multiply the previous number by 3"]}'::jsonb, 'Subtract the first number from the second number.', '8 − 5 = 3, 11 − 8 = 3. The pattern is "add 3".', 'published', 'authored'),
('f2-mt-01-q-seq-rule-3', 'form2', 'f2-mt', 'f2-mt-01', 'f2-mt-01-1', 'mt.f2.1.pattern_rule', 'mcq', 1, 'assessment', 1, '{"text":"Which statement describes the pattern of 9, 15, 21, 27, …?","options":["Multiply the previous number by 6","Subtract 6 from the previous number","Add 6 to the previous number","Add 7 to the previous number"]}'::jsonb, 'Subtract the first number from the second number.', '15 − 9 = 6, 21 − 15 = 6. The pattern is "add 6".', 'published', 'authored'),
('f2-mt-01-q-seq-rule-4', 'form2', 'f2-mt', 'f2-mt-01', 'f2-mt-01-1', 'mt.f2.1.pattern_rule', 'mcq', 1, 'practice', 1, '{"text":"Which statement describes the pattern of 3, 10, 17, 24, …?","options":["Add 8 to the previous number","Add 7 to the previous number","Subtract 7 from the previous number","Multiply the previous number by 7"]}'::jsonb, 'Subtract the first number from the second number.', '10 − 3 = 7, 17 − 10 = 7. The pattern is "add 7".', 'published', 'authored'),
('f2-mt-01-q-seq-rule-5', 'form2', 'f2-mt', 'f2-mt-01', 'f2-mt-01-1', 'mt.f2.1.pattern_rule', 'mcq', 1, 'assessment', 1, '{"text":"Which statement describes the pattern of 9, 14, 19, 24, …?","options":["Multiply the previous number by 5","Add 5 to the previous number","Subtract 5 from the previous number","Add 6 to the previous number"]}'::jsonb, 'Subtract the first number from the second number.', '14 − 9 = 5, 19 − 14 = 5. The pattern is "add 5".', 'published', 'authored'),
('f2-mt-01-q-seq-rule-6', 'form2', 'f2-mt', 'f2-mt-01', 'f2-mt-01-1', 'mt.f2.1.pattern_rule', 'mcq', 1, 'practice', 1, '{"text":"Which statement describes the pattern of 10, 16, 22, 28, …?","options":["Add 6 to the previous number","Multiply the previous number by 6","Subtract 6 from the previous number","Add 7 to the previous number"]}'::jsonb, 'Subtract the first number from the second number.', '16 − 10 = 6, 22 − 16 = 6. The pattern is "add 6".', 'published', 'authored'),
('f2-mt-01-q-seq-rule-7', 'form2', 'f2-mt', 'f2-mt-01', 'f2-mt-01-1', 'mt.f2.1.pattern_rule', 'mcq', 1, 'assessment', 1, '{"text":"Which statement describes the pattern of 11, 15, 19, 23, …?","options":["Multiply the previous number by 4","Add 4 to the previous number","Subtract 4 from the previous number","Add 5 to the previous number"]}'::jsonb, 'Subtract the first number from the second number.', '15 − 11 = 4, 19 − 15 = 4. The pattern is "add 4".', 'published', 'authored'),
('f2-mt-01-q-seq-which-0', 'form2', 'f2-mt', 'f2-mt-01', 'f2-mt-01-3', 'mt.f2.1.term_position', 'numeric', 4, 'practice', 2, '{"text":"In the sequence 2, 7, 12, 17, …, which term has the value 137?"}'::jsonb, 'Solve 2 + (n − 1)(5) = 137 for n.', '2 + (n − 1)(5) = 137
(n − 1)(5) = 135
n − 1 = 27
n = 28. It is the 28th term.', 'published', 'authored'),
('f2-mt-01-q-seq-which-1', 'form2', 'f2-mt', 'f2-mt-01', 'f2-mt-01-3', 'mt.f2.1.term_position', 'numeric', 4, 'assessment', 2, '{"text":"In the sequence 8, 12, 16, 20, …, which term has the value 60?"}'::jsonb, 'Solve 8 + (n − 1)(4) = 60 for n.', '8 + (n − 1)(4) = 60
(n − 1)(4) = 52
n − 1 = 13
n = 14. It is the 14th term.', 'published', 'authored'),
('f2-mt-01-q-seq-which-2', 'form2', 'f2-mt', 'f2-mt-01', 'f2-mt-01-3', 'mt.f2.1.term_position', 'numeric', 4, 'practice', 2, '{"text":"In the sequence 3, 6, 9, 12, …, which term has the value 48?"}'::jsonb, 'Solve 3 + (n − 1)(3) = 48 for n.', '3 + (n − 1)(3) = 48
(n − 1)(3) = 45
n − 1 = 15
n = 16. It is the 16th term.', 'published', 'authored'),
('f2-mt-01-q-seq-which-3', 'form2', 'f2-mt', 'f2-mt-01', 'f2-mt-01-3', 'mt.f2.1.term_position', 'numeric', 4, 'assessment', 2, '{"text":"In the sequence 3, 6, 9, 12, …, which term has the value 90?"}'::jsonb, 'Solve 3 + (n − 1)(3) = 90 for n.', '3 + (n − 1)(3) = 90
(n − 1)(3) = 87
n − 1 = 29
n = 30. It is the 30th term.', 'published', 'authored'),
('f2-mt-01-q-seq-which-4', 'form2', 'f2-mt', 'f2-mt-01', 'f2-mt-01-3', 'mt.f2.1.term_position', 'numeric', 4, 'practice', 2, '{"text":"In the sequence 9, 14, 19, 24, …, which term has the value 119?"}'::jsonb, 'Solve 9 + (n − 1)(5) = 119 for n.', '9 + (n − 1)(5) = 119
(n − 1)(5) = 110
n − 1 = 22
n = 23. It is the 23th term.', 'published', 'authored'),
('f2-mt-01-q-seq-which-5', 'form2', 'f2-mt', 'f2-mt-01', 'f2-mt-01-3', 'mt.f2.1.term_position', 'numeric', 4, 'assessment', 2, '{"text":"In the sequence 8, 12, 16, 20, …, which term has the value 124?"}'::jsonb, 'Solve 8 + (n − 1)(4) = 124 for n.', '8 + (n − 1)(4) = 124
(n − 1)(4) = 116
n − 1 = 29
n = 30. It is the 30th term.', 'published', 'authored'),
('f2-mt-02-q-kw-1', 'form2', 'f2-mt', 'f2-mt-02', 'f2-mt-02-1', 'mt.f2.2.expand_square', 'mcq', 3, 'practice', 1, '{"text":"Expand (x + 3)².","options":["x² + 6x + 9","x² + 9","x² + 3x + 9","2x + 6"]}'::jsonb, '(x + 3)² means (x + 3)(x + 3).', '(x + 3)(x + 3) = x² + 3x + 3x + 9 = x² + 6x + 9. Common mistake: x² + 9 forgets the middle term.', 'published', 'authored'),
('f2-mt-02-q-kw-2', 'form2', 'f2-mt', 'f2-mt-02', 'f2-mt-02-1', 'mt.f2.2.expand_square', 'mcq', 3, 'assessment', 1, '{"text":"Expand (2x − 1)².","options":["4x² − 4x + 1","4x² + 1","4x² − 2x + 1","2x² − 4x + 1"]}'::jsonb, null, '(2x − 1)(2x − 1) = 4x² − 2x − 2x + 1 = 4x² − 4x + 1.', 'published', 'authored'),
('f2-mt-02-q-kw-3', 'form2', 'f2-mt', 'f2-mt-02', 'f2-mt-02-1', 'mt.f2.2.expand_square', 'mcq', 4, 'assessment', 2, '{"text":"Expand and simplify: (x + 4)² − (x + 2)(x − 2)","options":["8x + 20","8x + 12","2x² + 8x + 12","8x + 16"]}'::jsonb, null, '(x + 4)² = x² + 8x + 16. (x + 2)(x − 2) = x² − 4. Subtract: x² + 8x + 16 − x² + 4 = 8x + 20.', 'published', 'authored'),
('f2-mt-02-q-grp-1', 'form2', 'f2-mt', 'f2-mt-02', 'f2-mt-02-2', 'mt.f2.2.grouping', 'mcq', 5, 'assessment', 2, '{"text":"Factorise: ax + ay + bx + by","options":["(a + b)(x + y)","(a + x)(b + y)","ab(x + y)","(a + y)(b + x)"]}'::jsonb, null, 'Group: a(x + y) + b(x + y) = (a + b)(x + y).', 'published', 'authored'),
('f2-mt-02-q-grp-2', 'form2', 'f2-mt', 'f2-mt-02', 'f2-mt-02-2', 'mt.f2.2.grouping', 'mcq', 5, 'practice', 1, '{"text":"Factorise: 2p + 2q + rp + rq","options":["(2 + r)(p + q)","2r(p + q)","(2 + p)(r + q)","(p + q)²"]}'::jsonb, 'Group the first two terms and the last two terms.', '2(p + q) + r(p + q) = (2 + r)(p + q).', 'published', 'authored'),
('f2-mt-02-q-fdef-1', 'form2', 'f2-mt', 'f2-mt-02', 'f2-mt-02-2', 'mt.f2.2.factor_def', 'tf', 1, 'practice', 1, '{"text":"True or false: factorisation is the reverse process of expansion."}'::jsonb, null, 'Expansion removes brackets; factorisation writes an expression as a product of factors (puts brackets back).', 'published', 'authored'),
('f2-mt-02-q-fdef-2', 'form2', 'f2-mt', 'f2-mt-02', 'f2-mt-02-2', 'mt.f2.2.factor_def', 'tf', 2, 'assessment', 1, '{"text":"True or false: 3(x + 2) is the complete factorisation of 3x + 6."}'::jsonb, null, '3 is the HCF of 3x and 6, and x + 2 has no further common factor.', 'published', 'authored'),
('f2-mt-02-q-fdiv-1', 'form2', 'f2-mt', 'f2-mt-02', 'f2-mt-02-3', 'mt.f2.2.frac_multiply', 'mcq', 4, 'practice', 1, '{"text":"Simplify: (3x/4) × (8/9x)","options":["2/3","24x/36x","3/2","2x/3"]}'::jsonb, 'Cancel common factors before multiplying.', '(3x × 8)/(4 × 9x) = 24x/36x = 2/3 (x cancels; 24/36 = 2/3).', 'published', 'authored'),
('f2-mt-02-q-fdiv-2', 'form2', 'f2-mt', 'f2-mt-02', 'f2-mt-02-3', 'mt.f2.2.frac_multiply', 'mcq', 4, 'assessment', 1, '{"text":"Simplify: (5/x) ÷ (10/x²)","options":["x/2","2/x","50/x³","x²/2"]}'::jsonb, null, 'Dividing = multiply by the reciprocal: 5/x × x²/10 = 5x²/10x = x/2.', 'published', 'authored'),
('f2-mt-02-q-fdiff-1', 'form2', 'f2-mt', 'f2-mt-02', 'f2-mt-02-3', 'mt.f2.2.frac_diff_den', 'mcq', 4, 'practice', 1, '{"text":"Simplify: 1/2 + 1/x","options":["(x + 2)/2x","2/(2 + x)","1/(2 + x)","(x + 1)/2x"]}'::jsonb, 'Use a common denominator 2x.', '1/2 = x/2x and 1/x = 2/2x. Sum = (x + 2)/2x.', 'published', 'authored'),
('f2-mt-02-q-fdiff-2', 'form2', 'f2-mt', 'f2-mt-02', 'f2-mt-02-3', 'mt.f2.2.frac_diff_den', 'mcq', 5, 'assessment', 2, '{"text":"Simplify: 3/a − 2/b","options":["(3b − 2a)/ab","1/(a − b)","(3a − 2b)/ab","1/ab"]}'::jsonb, null, 'Common denominator ab: 3b/ab − 2a/ab = (3b − 2a)/ab.', 'published', 'authored'),
('f2-mt-02-q-exp1-0', 'form2', 'f2-mt', 'f2-mt-02', 'f2-mt-02-1', 'mt.f2.2.expand_single', 'mcq', 1, 'practice', 1, '{"text":"Expand: 2(5x − 4)","options":["5x − 8","10x − 8","10x + 8","10x − 4"]}'::jsonb, 'Multiply the number outside by EACH term inside the bracket.', '2 × 5x = 10x and 2 × (-4) = -8.
Answer: 10x − 8.', 'published', 'authored'),
('f2-mt-02-q-exp1-1', 'form2', 'f2-mt', 'f2-mt-02', 'f2-mt-02-1', 'mt.f2.2.expand_single', 'mcq', 1, 'assessment', 1, '{"text":"Expand: 4(2x − 4)","options":["2x − 16","8x − 4","8x + 16","8x − 16"]}'::jsonb, 'Multiply the number outside by EACH term inside the bracket.', '4 × 2x = 8x and 4 × (-4) = -16.
Answer: 8x − 16.', 'published', 'authored'),
('f2-mt-02-q-exp1-2', 'form2', 'f2-mt', 'f2-mt-02', 'f2-mt-02-1', 'mt.f2.2.expand_single', 'mcq', 1, 'practice', 1, '{"text":"Expand: 5(3x − 4)","options":["15x + 20","15x − 4","15x − 20","3x − 20"]}'::jsonb, 'Multiply the number outside by EACH term inside the bracket.', '5 × 3x = 15x and 5 × (-4) = -20.
Answer: 15x − 20.', 'published', 'authored'),
('f2-mt-02-q-exp1-3', 'form2', 'f2-mt', 'f2-mt-02', 'f2-mt-02-1', 'mt.f2.2.expand_single', 'mcq', 1, 'assessment', 1, '{"text":"Expand: 4(x + 3)","options":["x + 12","4x − 12","4x + 3","4x + 12"]}'::jsonb, 'Multiply the number outside by EACH term inside the bracket.', '4 × x = 4x and 4 × (3) = 12.
Answer: 4x + 12.', 'published', 'authored'),
('f2-mt-02-q-exp1-4', 'form2', 'f2-mt', 'f2-mt-02', 'f2-mt-02-1', 'mt.f2.2.expand_single', 'mcq', 2, 'practice', 1, '{"text":"Expand: -2(x + 7)","options":["-2x − 14","x − 14","-2x + 7","-2x + 14"]}'::jsonb, 'Multiply the number outside by EACH term inside the bracket.', '-2 × x = -2x and -2 × (7) = -14.
Answer: -2x − 14.', 'published', 'authored'),
('f2-mt-02-q-exp1-5', 'form2', 'f2-mt', 'f2-mt-02', 'f2-mt-02-1', 'mt.f2.2.expand_single', 'mcq', 2, 'assessment', 1, '{"text":"Expand: 2(3x − 4)","options":["6x − 4","3x − 8","6x − 8","6x + 8"]}'::jsonb, 'Multiply the number outside by EACH term inside the bracket.', '2 × 3x = 6x and 2 × (-4) = -8.
Answer: 6x − 8.', 'published', 'authored'),
('f2-mt-02-q-exp1-6', 'form2', 'f2-mt', 'f2-mt-02', 'f2-mt-02-1', 'mt.f2.2.expand_single', 'mcq', 2, 'practice', 1, '{"text":"Expand: 4(5x + 3)","options":["20x + 12","20x + 3","20x − 12","5x + 12"]}'::jsonb, 'Multiply the number outside by EACH term inside the bracket.', '4 × 5x = 20x and 4 × (3) = 12.
Answer: 20x + 12.', 'published', 'authored'),
('f2-mt-02-q-exp1-7', 'form2', 'f2-mt', 'f2-mt-02', 'f2-mt-02-1', 'mt.f2.2.expand_single', 'mcq', 2, 'assessment', 1, '{"text":"Expand: 3(x + 3)","options":["3x + 9","3x + 3","3x − 9","x + 9"]}'::jsonb, 'Multiply the number outside by EACH term inside the bracket.', '3 × x = 3x and 3 × (3) = 9.
Answer: 3x + 9.', 'published', 'authored'),
('f2-mt-02-q-exp1-8', 'form2', 'f2-mt', 'f2-mt-02', 'f2-mt-02-1', 'mt.f2.2.expand_single', 'mcq', 2, 'practice', 1, '{"text":"Expand: 2(5x − 6)","options":["5x − 12","10x − 12","10x − 6","10x + 12"]}'::jsonb, 'Multiply the number outside by EACH term inside the bracket.', '2 × 5x = 10x and 2 × (-6) = -12.
Answer: 10x − 12.', 'published', 'authored'),
('f2-mt-02-q-exp1-9', 'form2', 'f2-mt', 'f2-mt-02', 'f2-mt-02-1', 'mt.f2.2.expand_single', 'mcq', 2, 'assessment', 1, '{"text":"Expand: 5(5x + 7)","options":["5x + 35","25x + 35","25x + 7","25x − 35"]}'::jsonb, 'Multiply the number outside by EACH term inside the bracket.', '5 × 5x = 25x and 5 × (7) = 35.
Answer: 25x + 35.', 'published', 'authored'),
('f2-mt-02-q-exp2-0', 'form2', 'f2-mt', 'f2-mt-02', 'f2-mt-02-1', 'mt.f2.2.expand_double', 'mcq', 2, 'practice', 1, '{"text":"Expand: (x − 1)(x + 5)","options":["x² − 4x − 5","x² + 4x − 5","x² − 5x + 4","x² + 4x + 4"]}'::jsonb, 'Use FOIL: First, Outer, Inner, Last.', 'First: x × x = x²
Outer + Inner: 5x + -1x = 4x
Last: (-1) × (5) = -5
Answer: x² + 4x − 5.', 'published', 'authored'),
('f2-mt-02-q-exp2-1', 'form2', 'f2-mt', 'f2-mt-02', 'f2-mt-02-1', 'mt.f2.2.expand_double', 'mcq', 2, 'assessment', 1, '{"text":"Expand: (x + 4)(x + 3)","options":["x² + 7x + 12","x² + 7x + 7","x² + 12x + 7","x² − 7x + 12"]}'::jsonb, 'Use FOIL: First, Outer, Inner, Last.', 'First: x × x = x²
Outer + Inner: 3x + 4x = 7x
Last: (4) × (3) = 12
Answer: x² + 7x + 12.', 'published', 'authored'),
('f2-mt-02-q-exp2-2', 'form2', 'f2-mt', 'f2-mt-02', 'f2-mt-02-1', 'mt.f2.2.expand_double', 'mcq', 2, 'practice', 1, '{"text":"Expand: (x + 4)(x + 5)","options":["x² − 9x + 20","x² + 9x + 9","x² + 9x + 20","x² + 20x + 9"]}'::jsonb, 'Use FOIL: First, Outer, Inner, Last.', 'First: x × x = x²
Outer + Inner: 5x + 4x = 9x
Last: (4) × (5) = 20
Answer: x² + 9x + 20.', 'published', 'authored'),
('f2-mt-02-q-exp2-3', 'form2', 'f2-mt', 'f2-mt-02', 'f2-mt-02-1', 'mt.f2.2.expand_double', 'mcq', 2, 'assessment', 1, '{"text":"Expand: (x + 2)(x + 7)","options":["x² − 9x + 14","x² + 9x + 14","x² + 14x + 9","x² + 9x + 9"]}'::jsonb, 'Use FOIL: First, Outer, Inner, Last.', 'First: x × x = x²
Outer + Inner: 7x + 2x = 9x
Last: (2) × (7) = 14
Answer: x² + 9x + 14.', 'published', 'authored'),
('f2-mt-02-q-exp2-4', 'form2', 'f2-mt', 'f2-mt-02', 'f2-mt-02-1', 'mt.f2.2.expand_double', 'mcq', 2, 'practice', 1, '{"text":"Expand: (x + 3)(x + 7)","options":["x² + 21x + 10","x² + 10x + 10","x² + 10x + 21","x² − 10x + 21"]}'::jsonb, 'Use FOIL: First, Outer, Inner, Last.', 'First: x × x = x²
Outer + Inner: 7x + 3x = 10x
Last: (3) × (7) = 21
Answer: x² + 10x + 21.', 'published', 'authored'),
('f2-mt-02-q-exp2-5', 'form2', 'f2-mt', 'f2-mt-02', 'f2-mt-02-1', 'mt.f2.2.expand_double', 'mcq', 3, 'assessment', 1, '{"text":"Expand: (x − 5)(x − 2)","options":["x² − 7x − 7","x² + 10x − 7","x² + 7x + 10","x² − 7x + 10"]}'::jsonb, 'Use FOIL: First, Outer, Inner, Last.', 'First: x × x = x²
Outer + Inner: -2x + -5x = -7x
Last: (-5) × (-2) = 10
Answer: x² − 7x + 10.', 'published', 'authored'),
('f2-mt-02-q-exp2-6', 'form2', 'f2-mt', 'f2-mt-02', 'f2-mt-02-1', 'mt.f2.2.expand_double', 'mcq', 3, 'practice', 1, '{"text":"Expand: (x + 2)(x + 7)","options":["x² + 14x + 9","x² − 9x + 14","x² + 9x + 9","x² + 9x + 14"]}'::jsonb, 'Use FOIL: First, Outer, Inner, Last.', 'First: x × x = x²
Outer + Inner: 7x + 2x = 9x
Last: (2) × (7) = 14
Answer: x² + 9x + 14.', 'published', 'authored'),
('f2-mt-02-q-exp2-7', 'form2', 'f2-mt', 'f2-mt-02', 'f2-mt-02-1', 'mt.f2.2.expand_double', 'mcq', 3, 'assessment', 1, '{"text":"Expand: (x − 1)(x − 4)","options":["x² + 5x + 4","x² + 4x − 5","x² − 5x − 5","x² − 5x + 4"]}'::jsonb, 'Use FOIL: First, Outer, Inner, Last.', 'First: x × x = x²
Outer + Inner: -4x + -1x = -5x
Last: (-1) × (-4) = 4
Answer: x² − 5x + 4.', 'published', 'authored'),
('f2-mt-02-q-exp2-8', 'form2', 'f2-mt', 'f2-mt-02', 'f2-mt-02-1', 'mt.f2.2.expand_double', 'mcq', 3, 'practice', 1, '{"text":"Expand: (x − 1)(x + 5)","options":["x² − 5x + 4","x² + 4x − 5","x² − 4x − 5","x² + 4x + 4"]}'::jsonb, 'Use FOIL: First, Outer, Inner, Last.', 'First: x × x = x²
Outer + Inner: 5x + -1x = 4x
Last: (-1) × (5) = -5
Answer: x² + 4x − 5.', 'published', 'authored'),
('f2-mt-02-q-exp2-9', 'form2', 'f2-mt', 'f2-mt-02', 'f2-mt-02-1', 'mt.f2.2.expand_double', 'mcq', 3, 'assessment', 1, '{"text":"Expand: (x + 2)(x + 1)","options":["x² + 2x + 3","x² + 3x + 2","x² − 3x + 2","x² + 3x + 3"]}'::jsonb, 'Use FOIL: First, Outer, Inner, Last.', 'First: x × x = x²
Outer + Inner: 1x + 2x = 3x
Last: (2) × (1) = 2
Answer: x² + 3x + 2.', 'published', 'authored'),
('f2-mt-02-q-fac1-0', 'form2', 'f2-mt', 'f2-mt-02', 'f2-mt-02-2', 'mt.f2.2.common_factor', 'mcq', 2, 'practice', 1, '{"text":"Factorise completely: 14x + 4y","options":["x(14 + 4y)","2(7x + 2y)","2(14x + 2y)","14(x + 2y)"]}'::jsonb, 'What is the highest number that divides both terms?', 'HCF of 14 and 4 is 2. 14x + 4y = 2(7x + 2y).', 'published', 'authored'),
('f2-mt-02-q-fac1-1', 'form2', 'f2-mt', 'f2-mt-02', 'f2-mt-02-2', 'mt.f2.2.common_factor', 'mcq', 2, 'assessment', 1, '{"text":"Factorise completely: 6x + 2y","options":["2(6x + y)","6(x + y)","x(6 + 2y)","2(3x + y)"]}'::jsonb, 'What is the highest number that divides both terms?', 'HCF of 6 and 2 is 2. 6x + 2y = 2(3x + y).', 'published', 'authored'),
('f2-mt-02-q-fac1-3', 'form2', 'f2-mt', 'f2-mt-02', 'f2-mt-02-2', 'mt.f2.2.common_factor', 'mcq', 2, 'assessment', 1, '{"text":"Factorise completely: 21x + 9y","options":["3(7x + 3y)","x(21 + 9y)","3(21x + 3y)","21(x + 3y)"]}'::jsonb, 'What is the highest number that divides both terms?', 'HCF of 21 and 9 is 3. 21x + 9y = 3(7x + 3y).', 'published', 'authored'),
('f2-mt-02-q-fac1-4', 'form2', 'f2-mt', 'f2-mt-02', 'f2-mt-02-2', 'mt.f2.2.common_factor', 'mcq', 2, 'practice', 1, '{"text":"Factorise completely: 30x + 18y","options":["x(30 + 18y)","30(x + 3y)","6(30x + 3y)","6(5x + 3y)"]}'::jsonb, 'What is the highest number that divides both terms?', 'HCF of 30 and 18 is 6. 30x + 18y = 6(5x + 3y).', 'published', 'authored'),
('f2-mt-02-q-fac1-5', 'form2', 'f2-mt', 'f2-mt-02', 'f2-mt-02-2', 'mt.f2.2.common_factor', 'mcq', 2, 'assessment', 1, '{"text":"Factorise completely: 5x + 15y","options":["5(x + 3y)","5(5x + 3y)","x(5 + 15y)"]}'::jsonb, 'What is the highest number that divides both terms?', 'HCF of 5 and 15 is 5. 5x + 15y = 5(x + 3y).', 'published', 'authored'),
('f2-mt-02-q-fac1-6', 'form2', 'f2-mt', 'f2-mt-02', 'f2-mt-02-2', 'mt.f2.2.common_factor', 'mcq', 2, 'practice', 1, '{"text":"Factorise completely: 12x + 18y","options":["x(12 + 18y)","12(x + 3y)","6(2x + 3y)","6(12x + 3y)"]}'::jsonb, 'What is the highest number that divides both terms?', 'HCF of 12 and 18 is 6. 12x + 18y = 6(2x + 3y).', 'published', 'authored'),
('f2-mt-02-q-fac1-7', 'form2', 'f2-mt', 'f2-mt-02', 'f2-mt-02-2', 'mt.f2.2.common_factor', 'mcq', 2, 'assessment', 1, '{"text":"Factorise completely: 15x + 25y","options":["5(3x + 5y)","5(15x + 5y)","15(x + 5y)","x(15 + 25y)"]}'::jsonb, 'What is the highest number that divides both terms?', 'HCF of 15 and 25 is 5. 15x + 25y = 5(3x + 5y).', 'published', 'authored'),
('f2-mt-02-q-fac1-8', 'form2', 'f2-mt', 'f2-mt-02', 'f2-mt-02-2', 'mt.f2.2.common_factor', 'mcq', 2, 'practice', 1, '{"text":"Factorise completely: 6x + 18y","options":["6(6x + 3y)","x(6 + 18y)","6(x + 3y)"]}'::jsonb, 'What is the highest number that divides both terms?', 'HCF of 6 and 18 is 6. 6x + 18y = 6(x + 3y).', 'published', 'authored'),
('f2-mt-02-q-fac1-9', 'form2', 'f2-mt', 'f2-mt-02', 'f2-mt-02-2', 'mt.f2.2.common_factor', 'mcq', 2, 'assessment', 1, '{"text":"Factorise completely: 10x + 6y","options":["2(10x + 3y)","x(10 + 6y)","10(x + 3y)","2(5x + 3y)"]}'::jsonb, 'What is the highest number that divides both terms?', 'HCF of 10 and 6 is 2. 10x + 6y = 2(5x + 3y).', 'published', 'authored'),
('f2-mt-02-q-fac2-0', 'form2', 'f2-mt', 'f2-mt-02', 'f2-mt-02-2', 'mt.f2.2.diff_squares', 'mcq', 3, 'practice', 1, '{"text":"Factorise: 4x² − 81","options":["(2x − 9)²","(2x + 9)(2x − 9)","(2x − 81)(2x + 1)","(2x + 9)²"]}'::jsonb, 'a² − b² = (a + b)(a − b).', '4x² = (2x)² and 81 = 9². Using a² − b² = (a + b)(a − b): (2x + 9)(2x − 9).', 'published', 'authored'),
('f2-mt-02-q-fac2-1', 'form2', 'f2-mt', 'f2-mt-02', 'f2-mt-02-2', 'mt.f2.2.diff_squares', 'mcq', 3, 'assessment', 1, '{"text":"Factorise: 25x² − 4","options":["(5x − 4)(5x + 1)","(5x − 2)²","(5x + 2)²","(5x + 2)(5x − 2)"]}'::jsonb, 'a² − b² = (a + b)(a − b).', '25x² = (5x)² and 4 = 2². Using a² − b² = (a + b)(a − b): (5x + 2)(5x − 2).', 'published', 'authored'),
('f2-mt-02-q-fac2-2', 'form2', 'f2-mt', 'f2-mt-02', 'f2-mt-02-2', 'mt.f2.2.diff_squares', 'mcq', 3, 'practice', 1, '{"text":"Factorise: 16x² − 25","options":["(4x + 5)²","(4x − 25)(4x + 1)","(4x + 5)(4x − 5)","(4x − 5)²"]}'::jsonb, 'a² − b² = (a + b)(a − b).', '16x² = (4x)² and 25 = 5². Using a² − b² = (a + b)(a − b): (4x + 5)(4x − 5).', 'published', 'authored'),
('f2-mt-02-q-fac2-3', 'form2', 'f2-mt', 'f2-mt-02', 'f2-mt-02-2', 'mt.f2.2.diff_squares', 'mcq', 3, 'assessment', 1, '{"text":"Factorise: 9x² − 36","options":["(3x + 6)²","(3x + 6)(3x − 6)","(3x − 36)(3x + 1)","(3x − 6)²"]}'::jsonb, 'a² − b² = (a + b)(a − b).', '9x² = (3x)² and 36 = 6². Using a² − b² = (a + b)(a − b): (3x + 6)(3x − 6).', 'published', 'authored'),
('f2-mt-02-q-fac2-4', 'form2', 'f2-mt', 'f2-mt-02', 'f2-mt-02-2', 'mt.f2.2.diff_squares', 'mcq', 3, 'practice', 1, '{"text":"Factorise: 16x² − 1","options":["(4x + 1)²","(4x − 1)²","(4x + 1)(4x − 1)","(4x − 1)(4x + 1)"]}'::jsonb, 'a² − b² = (a + b)(a − b).', '16x² = (4x)² and 1 = 1². Using a² − b² = (a + b)(a − b): (4x + 1)(4x − 1).', 'published', 'authored'),
('f2-mt-02-q-fac2-5', 'form2', 'f2-mt', 'f2-mt-02', 'f2-mt-02-2', 'mt.f2.2.diff_squares', 'mcq', 3, 'assessment', 1, '{"text":"Factorise: 25x² − 49","options":["(5x − 49)(5x + 1)","(5x + 7)²","(5x + 7)(5x − 7)","(5x − 7)²"]}'::jsonb, 'a² − b² = (a + b)(a − b).', '25x² = (5x)² and 49 = 7². Using a² − b² = (a + b)(a − b): (5x + 7)(5x − 7).', 'published', 'authored'),
('f2-mt-02-q-fac2-6', 'form2', 'f2-mt', 'f2-mt-02', 'f2-mt-02-2', 'mt.f2.2.diff_squares', 'mcq', 3, 'practice', 1, '{"text":"Factorise: 9x² − 36","options":["(3x − 36)(3x + 1)","(3x + 6)²","(3x − 6)²","(3x + 6)(3x − 6)"]}'::jsonb, 'a² − b² = (a + b)(a − b).', '9x² = (3x)² and 36 = 6². Using a² − b² = (a + b)(a − b): (3x + 6)(3x − 6).', 'published', 'authored'),
('f2-mt-02-q-fac2-7', 'form2', 'f2-mt', 'f2-mt-02', 'f2-mt-02-2', 'mt.f2.2.diff_squares', 'mcq', 3, 'assessment', 1, '{"text":"Factorise: 25x² − 49","options":["(5x + 7)(5x − 7)","(5x − 7)²","(5x + 7)²","(5x − 49)(5x + 1)"]}'::jsonb, 'a² − b² = (a + b)(a − b).', '25x² = (5x)² and 49 = 7². Using a² − b² = (a + b)(a − b): (5x + 7)(5x − 7).', 'published', 'authored'),
('f2-mt-02-q-fac3-0', 'form2', 'f2-mt', 'f2-mt-02', 'f2-mt-02-2', 'mt.f2.2.trinomial', 'mcq', 4, 'practice', 2, '{"text":"Factorise: x² + 7x + 10","options":["(x + 5)(x + 2)","(x − 5)(x − 2)","(x + 10)(x + 1)","(x + 7)(x + 5)"]}'::jsonb, 'Find two numbers that multiply to 10 and add to 7.', '5 × 2 = 10 and 5 + 2 = 7. So x² + 7x + 10 = (x + 5)(x + 2).', 'published', 'authored'),
('f2-mt-02-q-fac3-1', 'form2', 'f2-mt', 'f2-mt-02', 'f2-mt-02-2', 'mt.f2.2.trinomial', 'mcq', 4, 'assessment', 2, '{"text":"Factorise: x² + 9x + 18","options":["(x + 3)(x + 6)","(x + 18)(x + 1)","(x + 9)(x + 3)","(x − 3)(x − 6)"]}'::jsonb, 'Find two numbers that multiply to 18 and add to 9.', '3 × 6 = 18 and 3 + 6 = 9. So x² + 9x + 18 = (x + 3)(x + 6).', 'published', 'authored'),
('f2-mt-02-q-fac3-2', 'form2', 'f2-mt', 'f2-mt-02', 'f2-mt-02-2', 'mt.f2.2.trinomial', 'mcq', 4, 'practice', 2, '{"text":"Factorise: x² + 5x + 6","options":["(x + 5)(x + 2)","(x + 6)(x + 1)","(x + 2)(x + 3)","(x − 2)(x − 3)"]}'::jsonb, 'Find two numbers that multiply to 6 and add to 5.', '2 × 3 = 6 and 2 + 3 = 5. So x² + 5x + 6 = (x + 2)(x + 3).', 'published', 'authored'),
('f2-mt-02-q-fac3-3', 'form2', 'f2-mt', 'f2-mt-02', 'f2-mt-02-2', 'mt.f2.2.trinomial', 'mcq', 4, 'assessment', 2, '{"text":"Factorise: x² + 7x + 12","options":["(x − 4)(x − 3)","(x + 12)(x + 1)","(x + 7)(x + 4)","(x + 4)(x + 3)"]}'::jsonb, 'Find two numbers that multiply to 12 and add to 7.', '4 × 3 = 12 and 4 + 3 = 7. So x² + 7x + 12 = (x + 4)(x + 3).', 'published', 'authored'),
('f2-mt-02-q-fac3-4', 'form2', 'f2-mt', 'f2-mt-02', 'f2-mt-02-2', 'mt.f2.2.trinomial', 'mcq', 4, 'practice', 2, '{"text":"Factorise: x² + 12x + 35","options":["(x − 5)(x − 7)","(x + 5)(x + 7)","(x + 12)(x + 5)","(x + 35)(x + 1)"]}'::jsonb, 'Find two numbers that multiply to 35 and add to 12.', '5 × 7 = 35 and 5 + 7 = 12. So x² + 12x + 35 = (x + 5)(x + 7).', 'published', 'authored'),
('f2-mt-02-q-fac3-5', 'form2', 'f2-mt', 'f2-mt-02', 'f2-mt-02-2', 'mt.f2.2.trinomial', 'mcq', 4, 'assessment', 2, '{"text":"Factorise: x² + 3x + 2","options":["(x + 3)(x + 1)","(x + 2)(x + 1)","(x − 1)(x − 2)","(x + 1)(x + 2)"]}'::jsonb, 'Find two numbers that multiply to 2 and add to 3.', '1 × 2 = 2 and 1 + 2 = 3. So x² + 3x + 2 = (x + 1)(x + 2).', 'published', 'authored'),
('f2-mt-02-q-fac3-6', 'form2', 'f2-mt', 'f2-mt-02', 'f2-mt-02-2', 'mt.f2.2.trinomial', 'mcq', 4, 'practice', 2, '{"text":"Factorise: x² + 11x + 30","options":["(x + 30)(x + 1)","(x + 11)(x + 5)","(x − 5)(x − 6)","(x + 5)(x + 6)"]}'::jsonb, 'Find two numbers that multiply to 30 and add to 11.', '5 × 6 = 30 and 5 + 6 = 11. So x² + 11x + 30 = (x + 5)(x + 6).', 'published', 'authored'),
('f2-mt-02-q-fac3-7', 'form2', 'f2-mt', 'f2-mt-02', 'f2-mt-02-2', 'mt.f2.2.trinomial', 'mcq', 4, 'assessment', 2, '{"text":"Factorise: x² + 10x + 24","options":["(x + 10)(x + 4)","(x + 4)(x + 6)","(x + 24)(x + 1)","(x − 4)(x − 6)"]}'::jsonb, 'Find two numbers that multiply to 24 and add to 10.', '4 × 6 = 24 and 4 + 6 = 10. So x² + 10x + 24 = (x + 4)(x + 6).', 'published', 'authored'),
('f2-mt-02-q-frac1-0', 'form2', 'f2-mt', 'f2-mt-02', 'f2-mt-02-3', 'mt.f2.2.frac_same_den', 'mcq', 2, 'practice', 1, '{"text":"Simplify: 1x/5 + 5x/5","options":["5x/5","6x/5","6x²/5","6x/10"]}'::jsonb, null, 'Same denominator: add the numerators. 1x + 5x = 6x, so the answer is 6x/5.', 'published', 'authored'),
('f2-mt-02-q-frac1-1', 'form2', 'f2-mt', 'f2-mt-02', 'f2-mt-02-3', 'mt.f2.2.frac_same_den', 'mcq', 2, 'assessment', 1, '{"text":"Simplify: 4x/3 + 4x/3","options":["8x/6","16x/3","8x/3","8x²/3"]}'::jsonb, null, 'Same denominator: add the numerators. 4x + 4x = 8x, so the answer is 8x/3.', 'published', 'authored'),
('f2-mt-02-q-frac1-2', 'form2', 'f2-mt', 'f2-mt-02', 'f2-mt-02-3', 'mt.f2.2.frac_same_den', 'mcq', 2, 'practice', 1, '{"text":"Simplify: 5x/3 + 4x/3","options":["9x/6","20x/3","9x²/3","9x/3"]}'::jsonb, null, 'Same denominator: add the numerators. 5x + 4x = 9x, so the answer is 9x/3.', 'published', 'authored'),
('f2-mt-02-q-frac1-3', 'form2', 'f2-mt', 'f2-mt-02', 'f2-mt-02-3', 'mt.f2.2.frac_same_den', 'mcq', 2, 'assessment', 1, '{"text":"Simplify: 2x/9 + 2x/9","options":["4x²/9","4x/18","4x/9"]}'::jsonb, null, 'Same denominator: add the numerators. 2x + 2x = 4x, so the answer is 4x/9.', 'published', 'authored'),
('f2-mt-02-q-frac1-4', 'form2', 'f2-mt', 'f2-mt-02', 'f2-mt-02-3', 'mt.f2.2.frac_same_den', 'mcq', 2, 'practice', 1, '{"text":"Simplify: 2x/9 + 2x/9","options":["4x²/9","4x/18","4x/9"]}'::jsonb, null, 'Same denominator: add the numerators. 2x + 2x = 4x, so the answer is 4x/9.', 'published', 'authored'),
('f2-mt-02-q-frac1-5', 'form2', 'f2-mt', 'f2-mt-02', 'f2-mt-02-3', 'mt.f2.2.frac_same_den', 'mcq', 2, 'assessment', 1, '{"text":"Simplify: 4x/7 + 1x/7","options":["5x²/7","5x/14","4x/7","5x/7"]}'::jsonb, null, 'Same denominator: add the numerators. 4x + 1x = 5x, so the answer is 5x/7.', 'published', 'authored'),
('f2-mt-02-q-frac1-6', 'form2', 'f2-mt', 'f2-mt-02', 'f2-mt-02-3', 'mt.f2.2.frac_same_den', 'mcq', 2, 'practice', 1, '{"text":"Simplify: 4x/7 + 6x/7","options":["10x/14","10x²/7","10x/7","24x/7"]}'::jsonb, null, 'Same denominator: add the numerators. 4x + 6x = 10x, so the answer is 10x/7.', 'published', 'authored'),
('f2-mt-02-q-frac1-7', 'form2', 'f2-mt', 'f2-mt-02', 'f2-mt-02-3', 'mt.f2.2.frac_same_den', 'mcq', 2, 'assessment', 1, '{"text":"Simplify: 4x/7 + 3x/7","options":["7x/7","7x²/7","12x/7","7x/14"]}'::jsonb, null, 'Same denominator: add the numerators. 4x + 3x = 7x, so the answer is 7x/7.', 'published', 'authored'),
('f2-mt-02-q-frac2-0', 'form2', 'f2-mt', 'f2-mt-02', 'f2-mt-02-3', 'mt.f2.2.frac_cancel', 'mcq', 4, 'practice', 2, '{"text":"Simplify: (3x + 6) / (x + 2)","options":["5","3","3x","x + 2"]}'::jsonb, 'Factorise the numerator first, then cancel the common bracket.', '3x + 6 = 3(x + 2). So 3(x + 2) / (x + 2) = 3.', 'published', 'authored'),
('f2-mt-02-q-frac2-1', 'form2', 'f2-mt', 'f2-mt-02', 'f2-mt-02-3', 'mt.f2.2.frac_cancel', 'mcq', 4, 'assessment', 2, '{"text":"Simplify: (3x + 3) / (x + 1)","options":["4","3x","x + 1","3"]}'::jsonb, 'Factorise the numerator first, then cancel the common bracket.', '3x + 3 = 3(x + 1). So 3(x + 1) / (x + 1) = 3.', 'published', 'authored'),
('f2-mt-02-q-frac2-2', 'form2', 'f2-mt', 'f2-mt-02', 'f2-mt-02-3', 'mt.f2.2.frac_cancel', 'mcq', 4, 'practice', 2, '{"text":"Simplify: (2x + 2) / (x + 1)","options":["2","2x","3","x + 1"]}'::jsonb, 'Factorise the numerator first, then cancel the common bracket.', '2x + 2 = 2(x + 1). So 2(x + 1) / (x + 1) = 2.', 'published', 'authored'),
('f2-mt-02-q-frac2-3', 'form2', 'f2-mt', 'f2-mt-02', 'f2-mt-02-3', 'mt.f2.2.frac_cancel', 'mcq', 4, 'assessment', 2, '{"text":"Simplify: (3x + 3) / (x + 1)","options":["x + 1","4","3x","3"]}'::jsonb, 'Factorise the numerator first, then cancel the common bracket.', '3x + 3 = 3(x + 1). So 3(x + 1) / (x + 1) = 3.', 'published', 'authored'),
('f2-mt-02-q-frac2-4', 'form2', 'f2-mt', 'f2-mt-02', 'f2-mt-02-3', 'mt.f2.2.frac_cancel', 'mcq', 4, 'practice', 2, '{"text":"Simplify: (5x + 5) / (x + 1)","options":["5x","6","x + 1","5"]}'::jsonb, 'Factorise the numerator first, then cancel the common bracket.', '5x + 5 = 5(x + 1). So 5(x + 1) / (x + 1) = 5.', 'published', 'authored'),
('f2-mt-02-q-frac2-5', 'form2', 'f2-mt', 'f2-mt-02', 'f2-mt-02-3', 'mt.f2.2.frac_cancel', 'mcq', 4, 'assessment', 2, '{"text":"Simplify: (4x + 4) / (x + 1)","options":["4x","x + 1","5","4"]}'::jsonb, 'Factorise the numerator first, then cancel the common bracket.', '4x + 4 = 4(x + 1). So 4(x + 1) / (x + 1) = 4.', 'published', 'authored'),
('f2-sc-01-q-div-1', 'form2', 'f2-sc', 'f2-sc-01', 'f2-sc-01-1', 'sc.f2.1.biodiversity_def', 'mcq', 1, 'practice', 1, '{"text":"What does biodiversity mean?","options":["The variety of living things on Earth","The number of animals in a zoo","The study of plants only","The weather in a habitat"]}'::jsonb, '"Bio" = life, "diversity" = variety.', 'Biodiversity (biodiversiti) is the variety of organisms — plants, animals and microorganisms — living on Earth.', 'published', 'authored'),
('f2-sc-01-q-div-2', 'form2', 'f2-sc', 'f2-sc-01', 'f2-sc-01-1', 'sc.f2.1.biodiversity_def', 'tf', 1, 'assessment', 1, '{"text":"True or false: biodiversity includes microorganisms such as bacteria and fungi."}'::jsonb, null, 'Biodiversity covers all organisms, including microorganisms.', 'published', 'authored'),
('f2-sc-01-q-div-3', 'form2', 'f2-sc', 'f2-sc-01', 'f2-sc-01-1', 'sc.f2.1.importance', 'mcq', 2, 'practice', 1, '{"text":"Which is an importance of biodiversity to humans?","options":["Source of medicine, food and raw materials","It makes the weather hotter","It reduces the number of habitats","It stops all diseases"]}'::jsonb, null, 'Many medicines, foods and materials (e.g. timber, rubber) come from the variety of organisms.', 'published', 'authored'),
('f2-sc-01-q-div-4', 'form2', 'f2-sc', 'f2-sc-01', 'f2-sc-01-1', 'sc.f2.1.importance', 'mcq', 2, 'assessment', 1, '{"text":"The bark of the cinchona tree is used to make quinine to treat malaria. This shows biodiversity is important as a source of…","options":["medicine","shelter","recreation","fuel"]}'::jsonb, null, 'Quinine is a medicine obtained from a plant — biodiversity provides medicines.', 'published', 'authored'),
('f2-sc-01-q-div-5', 'form2', 'f2-sc', 'f2-sc-01', 'f2-sc-01-1', 'sc.f2.1.threat', 'mcq', 2, 'practice', 1, '{"text":"Which human activity is the biggest threat to biodiversity in Malaysian rainforests?","options":["Uncontrolled logging","Planting trees","Building eco-parks","Recycling"]}'::jsonb, null, 'Uncontrolled logging destroys habitats, so many species lose their homes and food.', 'published', 'authored'),
('f2-sc-01-q-div-6', 'form2', 'f2-sc', 'f2-sc-01', 'f2-sc-01-1', 'sc.f2.1.threat', 'tf', 2, 'assessment', 1, '{"text":"True or false: when a habitat is destroyed, the organisms living there may become extinct."}'::jsonb, null, 'Organisms that cannot find a new habitat may die out completely (pupus).', 'published', 'authored'),
('f2-sc-01-q-div-7', 'form2', 'f2-sc', 'f2-sc-01', 'f2-sc-01-1', 'sc.f2.1.conservation', 'mcq', 3, 'assessment', 1, '{"text":"Which action helps to conserve biodiversity?","options":["Gazetting forest reserves and national parks","Hunting endangered animals","Open burning","Draining wetlands"]}'::jsonb, null, 'Protecting areas such as Taman Negara keeps habitats safe for many species.', 'published', 'authored'),
('f2-sc-01-q-div-8', 'form2', 'f2-sc', 'f2-sc-01', 'f2-sc-01-1', 'sc.f2.1.conservation', 'order', 3, 'practice', 1, '{"text":"Put the consequences of deforestation in order (cause → effect).","items":["Trees are cut down","Habitats are lost","Animals cannot find food or shelter","Species population falls"]}'::jsonb, null, 'Cutting trees removes habitats; without food/shelter, populations decline.', 'published', 'authored'),
('f2-sc-01-q-div-9', 'form2', 'f2-sc', 'f2-sc-01', 'f2-sc-01-1', 'sc.f2.1.biodiversity_def', 'fill', 2, 'practice', 1, '{"text":"Fill in the blank: The variety of living organisms on Earth is called ______."}'::jsonb, null, 'This is the definition of biodiversity.', 'published', 'authored'),
('f2-sc-01-q-cls-1', 'form2', 'f2-sc', 'f2-sc-01', 'f2-sc-01-2', 'sc.f2.1.classification_why', 'mcq', 1, 'practice', 1, '{"text":"Why do scientists classify organisms?","options":["To make them easier to study and identify","To make organisms grow faster","To change their habitats","To give them colours"]}'::jsonb, null, 'Grouping organisms with common characteristics makes them easier to study, identify and remember.', 'published', 'authored'),
('f2-sc-01-q-cls-2', 'form2', 'f2-sc', 'f2-sc-01', 'f2-sc-01-2', 'sc.f2.1.vertebrate', 'mcq', 1, 'practice', 1, '{"text":"Animals with a backbone are called…","options":["vertebrates","invertebrates","fungi","protozoa"]}'::jsonb, '"Vertebra" is a bone in the backbone.', 'Vertebrates (vertebrata) have a backbone; invertebrates do not.', 'published', 'authored'),
('f2-sc-01-q-cls-3', 'form2', 'f2-sc', 'f2-sc-01', 'f2-sc-01-2', 'sc.f2.1.vertebrate', 'mcq', 2, 'assessment', 1, '{"text":"Which animal is an invertebrate?","options":["Earthworm","Frog","Eagle","Tiger"]}'::jsonb, null, 'An earthworm has no backbone, so it is an invertebrate.', 'published', 'authored'),
('f2-sc-01-q-cls-4', 'form2', 'f2-sc', 'f2-sc-01', 'f2-sc-01-2', 'sc.f2.1.vertebrate_groups', 'match', 3, 'practice', 1, '{"text":"Match each vertebrate group to its characteristic.","left":["Fish","Amphibian","Reptile","Bird","Mammal"],"right":["Breathes with gills, has fins","Moist skin, lives on land and in water","Dry scaly skin","Has feathers","Has hair or fur, feeds young with milk"]}'::jsonb, null, 'Fish: gills & fins. Amphibians: moist skin, two habitats. Reptiles: dry scales. Birds: feathers. Mammals: hair & milk.', 'published', 'authored'),
('f2-sc-01-q-cls-5', 'form2', 'f2-sc', 'f2-sc-01', 'f2-sc-01-2', 'sc.f2.1.vertebrate_groups', 'mcq', 3, 'assessment', 1, '{"text":"A whale breathes with lungs and feeds its young with milk. It belongs to which group?","options":["Mammal","Fish","Amphibian","Reptile"]}'::jsonb, null, 'Feeding young with milk and breathing with lungs are mammal features, even though whales live in water.', 'published', 'authored'),
('f2-sc-01-q-cls-6', 'form2', 'f2-sc', 'f2-sc-01', 'f2-sc-01-2', 'sc.f2.1.vertebrate_groups', 'mcq', 3, 'assessment', 1, '{"text":"Which animal has moist skin and lives both on land and in water?","options":["Frog","Crocodile","Penguin","Shark"]}'::jsonb, null, 'Frogs are amphibians: moist skin and two habitats. Crocodiles are reptiles with dry scaly skin.', 'published', 'authored'),
('f2-sc-01-q-cls-7', 'form2', 'f2-sc', 'f2-sc-01', 'f2-sc-01-2', 'sc.f2.1.plants', 'mcq', 2, 'practice', 1, '{"text":"Plants can be classified into flowering plants and…","options":["non-flowering plants","vertebrate plants","mammal plants","invertebrate plants"]}'::jsonb, null, 'A common first split for plants is flowering vs non-flowering (e.g. ferns, mosses).', 'published', 'authored'),
('f2-sc-01-q-cls-8', 'form2', 'f2-sc', 'f2-sc-01', 'f2-sc-01-2', 'sc.f2.1.monocot_dicot', 'match', 4, 'assessment', 1, '{"text":"Match the feature to monocotyledon or dicotyledon.","left":["Parallel leaf veins","Network leaf veins","Fibrous roots","Tap root"],"right":["Monocotyledon","Dicotyledon"]}'::jsonb, null, 'Monocots: one seed leaf, parallel veins, fibrous roots (e.g. paddy, maize). Dicots: two seed leaves, network veins, tap root (e.g. hibiscus, rambutan).', 'published', 'authored'),
('f2-sc-01-q-cls-9', 'form2', 'f2-sc', 'f2-sc-01', 'f2-sc-01-2', 'sc.f2.1.monocot_dicot', 'mcq', 3, 'practice', 1, '{"text":"Paddy has parallel leaf veins and fibrous roots. It is a…","options":["monocotyledon","dicotyledon","non-flowering plant","fern"]}'::jsonb, null, 'Parallel veins + fibrous roots = monocotyledon.', 'published', 'authored'),
('f2-sc-01-q-cls-10', 'form2', 'f2-sc', 'f2-sc-01', 'f2-sc-01-2', 'sc.f2.1.monocot_dicot', 'mcq', 3, 'assessment', 1, '{"text":"Which plant is a dicotyledon?","options":["Hibiscus","Maize","Paddy","Grass"]}'::jsonb, null, 'Hibiscus (bunga raya) has network veins and a tap root — a dicot.', 'published', 'authored'),
('f2-sc-01-q-cls-11', 'form2', 'f2-sc', 'f2-sc-01', 'f2-sc-01-2', 'sc.f2.1.dichotomous_key', 'mcq', 4, 'practice', 1, '{"text":"A dichotomous key works by…","options":["asking pairs of questions with two choices at each step","listing organisms alphabetically","measuring organism weights","counting cells"]}'::jsonb, '"Di" means two.', 'A dichotomous key splits organisms into two groups at each step using a yes/no or contrasting feature.', 'published', 'authored'),
('f2-sc-01-q-cls-12', 'form2', 'f2-sc', 'f2-sc-01', 'f2-sc-01-2', 'sc.f2.1.dichotomous_key', 'mcq', 4, 'assessment', 2, '{"text":"Key: 1a Has backbone → go to 2; 1b No backbone → Snail. 2a Has feathers → Chicken; 2b No feathers → Cat.\nWhich organism has a backbone but no feathers?","options":["Cat","Snail","Chicken","None of them"]}'::jsonb, null, 'Backbone → step 2. No feathers → 2b → Cat.', 'published', 'authored'),
('f2-sc-01-q-cls-13', 'form2', 'f2-sc', 'f2-sc-01', 'f2-sc-01-2', 'sc.f2.1.dichotomous_key', 'tf', 3, 'assessment', 1, '{"text":"True or false: a dichotomous key uses characteristics that can be observed, such as body covering or number of legs."}'::jsonb, null, 'Keys rely on observable features so anyone can use them.', 'published', 'authored'),
('f2-sc-01-q-cls-14', 'form2', 'f2-sc', 'f2-sc-01', 'f2-sc-01-2', 'sc.f2.1.invertebrates', 'mcq', 3, 'assessment', 1, '{"text":"Insects such as butterflies have…","options":["three pairs of legs","four pairs of legs","no legs","feathers"]}'::jsonb, null, 'Insects have 3 pairs (6) of legs; spiders have 4 pairs.', 'published', 'authored'),
('f2-sc-01-q-cls-15', 'form2', 'f2-sc', 'f2-sc-01', 'f2-sc-01-2', 'sc.f2.1.invertebrates', 'mcq', 3, 'practice', 1, '{"text":"A spider has 8 legs. Is it an insect?","options":["No — insects have 6 legs","Yes — all small animals are insects","Yes — it has a backbone","No — it is a mammal"]}'::jsonb, null, 'Insects have 6 legs. Spiders (8 legs) are arachnids, another invertebrate group.', 'published', 'authored'),
('f2-sc-01-q-div-10', 'form2', 'f2-sc', 'f2-sc-01', 'f2-sc-01-1', 'sc.f2.1.importance', 'mcq', 3, 'assessment', 1, '{"text":"Bees pollinate durian flowers. If bees disappeared, what would most likely happen?","options":["Fewer durian fruits would form","More durians would grow","Durian trees would grow taller","Nothing would change"]}'::jsonb, null, 'Organisms depend on each other: without pollinators, fewer flowers become fruits.', 'published', 'authored'),
('f2-sj-01-q-am-1', 'form2', 'f2-sj', 'f2-sj-01', 'f2-sj-01-1', 'sj.f2.1.alam_melayu', 'mcq', 1, 'practice', 1, '{"text":"Alam Melayu merujuk kepada…","options":["kawasan kepulauan dan semenanjung yang didiami masyarakat Melayu dan bahasa serumpun","negeri Melaka sahaja","kawasan di India Selatan","benua Eropah"]}'::jsonb, 'Fikirkan kawasan yang luas, bukan satu negeri.', 'Alam Melayu ialah kawasan luas di Asia Tenggara meliputi Semenanjung Tanah Melayu, Sumatera, Jawa, Borneo, selatan Filipina dan kawasan sekitarnya.', 'published', 'authored'),
('f2-sj-01-q-am-2', 'form2', 'f2-sj', 'f2-sj-01', 'f2-sj-01-1', 'sj.f2.1.alam_melayu', 'tf', 1, 'assessment', 1, '{"text":"Benar atau palsu: Pulau Borneo termasuk dalam kawasan Alam Melayu."}'::jsonb, null, 'Borneo (termasuk Sabah, Sarawak, Brunei dan Kalimantan) ialah sebahagian Alam Melayu.', 'published', 'authored'),
('f2-sj-01-q-am-3', 'form2', 'f2-sj', 'f2-sj-01', 'f2-sj-01-1', 'sj.f2.1.kedudukan', 'mcq', 2, 'practice', 1, '{"text":"Mengapakah kedudukan Alam Melayu penting dalam perdagangan?","options":["Terletak di laluan perdagangan antara China dengan India","Terletak di kutub utara","Tiada laut di sekitarnya","Jauh daripada semua laluan kapal"]}'::jsonb, null, 'Alam Melayu berada di tengah-tengah laluan laut antara China dan India, jadi pelabuhannya menjadi tempat persinggahan pedagang.', 'published', 'authored'),
('f2-sj-01-q-am-4', 'form2', 'f2-sj', 'f2-sj-01', 'f2-sj-01-1', 'sj.f2.1.kedudukan', 'mcq', 2, 'assessment', 1, '{"text":"Angin monsun penting kepada pelabuhan di Alam Melayu kerana…","options":["pedagang menunggu pertukaran angin di pelabuhan","angin monsun menghalang kapal belayar","angin monsun hanya bertiup di Eropah","pelabuhan ditutup semasa monsun"]}'::jsonb, null, 'Kapal layar bergantung pada angin monsun. Pedagang singgah dan menunggu pertukaran angin, lalu pelabuhan berkembang.', 'published', 'authored'),
('f2-sj-01-q-ka-1', 'form2', 'f2-sj', 'f2-sj-01', 'f2-sj-01-2', 'sj.f2.1.funan', 'mcq', 2, 'practice', 1, '{"text":"Kerajaan Funan terletak di kawasan…","options":["Lembah Sungai Mekong","Lembah Bujang","Palembang","Jawa Timur"]}'::jsonb, null, 'Funan berkembang di lembah dan delta Sungai Mekong (kini Kemboja dan selatan Vietnam).', 'published', 'authored'),
('f2-sj-01-q-ka-2', 'form2', 'f2-sj', 'f2-sj-01', 'f2-sj-01-2', 'sj.f2.1.funan', 'mcq', 3, 'assessment', 1, '{"text":"Oc Eo ialah pelabuhan penting bagi kerajaan…","options":["Funan","Majapahit","Srivijaya","Angkor"]}'::jsonb, null, 'Oc Eo ialah pelabuhan Funan yang menjadi pusat perdagangan antara China dan India.', 'published', 'authored'),
('f2-sj-01-q-ka-3', 'form2', 'f2-sj', 'f2-sj-01', 'f2-sj-01-2', 'sj.f2.1.kedah_tua', 'mcq', 2, 'practice', 1, '{"text":"Tapak arkeologi Lembah Bujang dikaitkan dengan kerajaan…","options":["Kedah Tua","Champa","Funan","Majapahit"]}'::jsonb, 'Lembah Bujang berada di negeri Kedah.', 'Lembah Bujang (termasuk Sungai Batu) ialah bukti kewujudan Kedah Tua sebagai pusat perdagangan dan pelabuhan.', 'published', 'authored'),
('f2-sj-01-q-ka-4', 'form2', 'f2-sj', 'f2-sj-01', 'f2-sj-01-2', 'sj.f2.1.kedah_tua', 'tf', 3, 'assessment', 1, '{"text":"Benar atau palsu: penemuan tapak peleburan besi di Sungai Batu menunjukkan Kedah Tua mempunyai kegiatan ekonomi yang maju."}'::jsonb, null, 'Tapak peleburan besi dan jeti purba di Sungai Batu membuktikan kegiatan perusahaan dan perdagangan.', 'published', 'authored'),
('f2-sj-01-q-ka-5', 'form2', 'f2-sj', 'f2-sj-01', 'f2-sj-01-2', 'sj.f2.1.champa', 'mcq', 3, 'assessment', 1, '{"text":"Kerajaan Champa terletak di…","options":["pantai tengah Vietnam","Sumatera Selatan","Perak","Jawa Tengah"]}'::jsonb, null, 'Champa terletak di kawasan pantai tengah Vietnam hari ini.', 'published', 'authored'),
('f2-sj-01-q-km-1', 'form2', 'f2-sj', 'f2-sj-01', 'f2-sj-01-3', 'sj.f2.1.srivijaya', 'mcq', 2, 'practice', 1, '{"text":"Pusat kerajaan Srivijaya terletak di…","options":["Palembang, Sumatera","Jawa Timur","Lembah Mekong","Beruas, Perak"]}'::jsonb, null, 'Srivijaya berpusat di Palembang dan menguasai Selat Melaka.', 'published', 'authored'),
('f2-sj-01-q-km-2', 'form2', 'f2-sj', 'f2-sj-01', 'f2-sj-01-3', 'sj.f2.1.srivijaya', 'mcq', 3, 'assessment', 1, '{"text":"Srivijaya terkenal sebagai pusat perdagangan dan juga pusat…","options":["pengajian agama Buddha","perindustrian kereta","penerokaan angkasa","perlombongan emas Eropah"]}'::jsonb, null, 'Pengembara China, I-Tsing, mencatatkan Srivijaya sebagai pusat pengajian agama Buddha.', 'published', 'authored'),
('f2-sj-01-q-km-3', 'form2', 'f2-sj', 'f2-sj-01', 'f2-sj-01-3', 'sj.f2.1.angkor', 'mcq', 3, 'practice', 1, '{"text":"Kerajaan Angkor terkenal dengan binaan…","options":["Angkor Wat","Candi Borobudur","Kota A Famosa","Candi Lembah Bujang"]}'::jsonb, null, 'Angkor Wat di Kemboja ialah binaan agung kerajaan Angkor.', 'published', 'authored'),
('f2-sj-01-q-km-4', 'form2', 'f2-sj', 'f2-sj-01', 'f2-sj-01-3', 'sj.f2.1.angkor', 'mcq', 4, 'assessment', 1, '{"text":"Kerajaan Angkor menjalankan pertanian padi secara besar-besaran kerana mempunyai…","options":["sistem pengairan yang cekap","pelabuhan antarabangsa","lombong bijih timah","kilang moden"]}'::jsonb, null, 'Angkor membina takungan air dan terusan (baray) untuk mengairi sawah padi — ekonominya berasaskan pertanian.', 'published', 'authored'),
('f2-sj-01-q-km-5', 'form2', 'f2-sj', 'f2-sj-01', 'f2-sj-01-3', 'sj.f2.1.majapahit', 'mcq', 3, 'practice', 1, '{"text":"Kerajaan Majapahit berpusat di…","options":["Jawa Timur","Sumatera","Kemboja","Kedah"]}'::jsonb, null, 'Majapahit diasaskan di Jawa Timur pada akhir abad ke-13.', 'published', 'authored'),
('f2-sj-01-q-km-6', 'form2', 'f2-sj', 'f2-sj-01', 'f2-sj-01-3', 'sj.f2.1.majapahit', 'mcq', 4, 'assessment', 1, '{"text":"Siapakah tokoh Patih Majapahit yang terkenal dengan usaha meluaskan pengaruh kerajaan tersebut?","options":["Gajah Mada","Parameswara","I-Tsing","Raden Patah"]}'::jsonb, null, 'Gajah Mada terkenal dengan Sumpah Palapa untuk menyatukan Nusantara di bawah Majapahit.', 'published', 'authored'),
('f2-sj-01-q-km-7', 'form2', 'f2-sj', 'f2-sj-01', 'f2-sj-01-3', 'sj.f2.1.kerajaan_masyhur', 'match', 4, 'practice', 1, '{"text":"Padankan kerajaan dengan lokasinya.","left":["Funan","Srivijaya","Angkor","Majapahit"],"right":["Lembah Mekong","Palembang","Kemboja (Tonle Sap)","Jawa Timur"]}'::jsonb, null, 'Funan–Mekong, Srivijaya–Palembang, Angkor–Kemboja, Majapahit–Jawa Timur.', 'published', 'authored'),
('f2-sj-01-q-km-8', 'form2', 'f2-sj', 'f2-sj-01', 'f2-sj-01-3', 'sj.f2.1.kerajaan_masyhur', 'match', 4, 'assessment', 2, '{"text":"Padankan kerajaan dengan asas ekonominya.","left":["Srivijaya","Angkor"],"right":["Perdagangan maritim (kerajaan maritim)","Pertanian padi (kerajaan agraria)"]}'::jsonb, null, 'Srivijaya menguasai laluan laut (maritim); Angkor bergantung pada pertanian (agraria).', 'published', 'authored'),
('f2-sj-01-q-km-9', 'form2', 'f2-sj', 'f2-sj-01', 'f2-sj-01-3', 'sj.f2.1.kronologi', 'order', 4, 'practice', 1, '{"text":"Susun kerajaan mengikut kronologi kemunculan (paling awal dahulu).","items":["Funan","Srivijaya","Angkor","Majapahit"]}'::jsonb, null, 'Funan (abad ke-1 M) → Srivijaya (abad ke-7) → Angkor (abad ke-9) → Majapahit (abad ke-13).', 'published', 'authored'),
('f2-sj-01-q-km-10', 'form2', 'f2-sj', 'f2-sj-01', 'f2-sj-01-3', 'sj.f2.1.kronologi', 'order', 5, 'assessment', 2, '{"text":"Susun mengikut kronologi (paling awal dahulu).","items":["Kemunculan Funan","Kegemilangan Srivijaya","Pembinaan Angkor Wat","Pengasasan Majapahit"]}'::jsonb, null, 'Funan (abad ke-1) → Srivijaya (abad ke-7 hingga 13) → Angkor Wat (abad ke-12) → Majapahit (1293).', 'published', 'authored'),
('f2-sj-01-q-hl-1', 'form2', 'f2-sj', 'f2-sj-01', 'f2-sj-01-4', 'sj.f2.1.hubungan_luar', 'mcq', 2, 'practice', 1, '{"text":"Kerajaan Alam Melayu menghantar utusan ke China untuk…","options":["menjalin hubungan diplomatik dan perdagangan","mengisytiharkan perang","memindahkan ibu kota","menutup pelabuhan"]}'::jsonb, null, 'Hubungan diplomatik dengan China membawa perlindungan dan peluang perdagangan.', 'published', 'authored'),
('f2-sj-01-q-hl-2', 'form2', 'f2-sj', 'f2-sj-01', 'f2-sj-01-4', 'sj.f2.1.hubungan_luar', 'mcq', 3, 'assessment', 1, '{"text":"Pengaruh agama Hindu-Buddha di Alam Melayu banyak dibawa melalui hubungan dengan…","options":["India","Eropah","Amerika","Australia"]}'::jsonb, null, 'Pedagang dan pendeta dari India membawa pengaruh Hindu-Buddha ke Alam Melayu.', 'published', 'authored'),
('f2-sj-01-q-hl-3', 'form2', 'f2-sj', 'f2-sj-01', 'f2-sj-01-4', 'sj.f2.1.hubungan_luar', 'tf', 2, 'assessment', 1, '{"text":"Benar atau palsu: pedagang Arab dan Parsi turut berdagang di pelabuhan Alam Melayu."}'::jsonb, null, 'Pelabuhan Alam Melayu menjadi tumpuan pedagang dari China, India, Arab dan Parsi.', 'published', 'authored'),
('f2-sj-01-q-hl-4', 'form2', 'f2-sj', 'f2-sj-01', 'f2-sj-01-4', 'sj.f2.1.kesan_hubungan', 'mcq', 4, 'practice', 1, '{"text":"Apakah kesan hubungan dengan kerajaan luar kepada kerajaan Alam Melayu?","options":["Perdagangan berkembang dan kerajaan menjadi makmur","Semua pelabuhan ditutup","Bahasa Melayu hilang","Pertanian dihentikan"]}'::jsonb, null, 'Hubungan luar meningkatkan perdagangan, membawa kemakmuran dan pertukaran budaya.', 'published', 'authored'),
('f2-sj-01-q-hl-5', 'form2', 'f2-sj', 'f2-sj-01', 'f2-sj-01-4', 'sj.f2.1.kesan_hubungan', 'mcq', 4, 'assessment', 2, '{"text":"Apakah iktibar daripada hubungan kerajaan Alam Melayu dengan kerajaan luar?","options":["Hubungan baik antara negara membawa keamanan dan kemakmuran","Negara perlu mengasingkan diri","Perdagangan tidak penting","Hubungan luar hanya membawa keburukan"]}'::jsonb, null, 'Seperti kerajaan dahulu, Malaysia hari ini menjalin hubungan baik untuk keamanan dan ekonomi.', 'published', 'authored'),
('f2-sj-01-q-am-5', 'form2', 'f2-sj', 'f2-sj-01', 'f2-sj-01-1', 'sj.f2.1.kedudukan', 'fill', 3, 'practice', 1, '{"text":"Selat yang menjadi laluan utama perdagangan di antara Semenanjung Tanah Melayu dan Sumatera ialah Selat ______."}'::jsonb, null, 'Selat Melaka ialah laluan laut yang strategik.', 'published', 'authored'),
('f2-gg-01-q-sk-1', 'form2', 'f2-gg', 'f2-gg-01', 'f2-gg-01-1', 'gg.f2.1.scale_def', 'mcq', 1, 'practice', 1, '{"text":"Skala peta ialah…","options":["nisbah antara jarak di peta dengan jarak sebenar di permukaan bumi","arah utara pada peta","warna yang digunakan pada peta","tajuk sesebuah peta"]}'::jsonb, null, 'Skala menunjukkan hubungan jarak di peta dengan jarak sebenar.', 'published', 'authored'),
('f2-gg-01-q-sk-2', 'form2', 'f2-gg', 'f2-gg-01', 'f2-gg-01-1', 'gg.f2.1.scale_types', 'match', 2, 'practice', 1, '{"text":"Padankan jenis skala dengan contohnya.","left":["Skala pecahan wakilan","Skala penyataan","Skala lurus"],"right":["1 : 50 000","1 cm mewakili 0.5 km","Garis berbahagi bertanda 0, 1, 2 km"]}'::jsonb, null, 'Pecahan wakilan = nisbah; penyataan = ayat; lurus = garis berbahagi.', 'published', 'authored'),
('f2-gg-01-q-sk-3', 'form2', 'f2-gg', 'f2-gg-01', 'f2-gg-01-1', 'gg.f2.1.scale_types', 'mcq', 2, 'assessment', 1, '{"text":"\"1 cm mewakili 2 km\" ialah contoh skala…","options":["penyataan","pecahan wakilan","lurus","kontur"]}'::jsonb, null, 'Skala yang ditulis dalam bentuk ayat dipanggil skala penyataan.', 'published', 'authored'),
('f2-gg-01-q-sk-4', 'form2', 'f2-gg', 'f2-gg-01', 'f2-gg-01-1', 'gg.f2.1.scale_convert', 'mcq', 3, 'practice', 1, '{"text":"Skala 1 : 50 000 sama dengan…","options":["1 cm mewakili 0.5 km","1 cm mewakili 5 km","1 cm mewakili 50 km","1 cm mewakili 0.05 km"]}'::jsonb, '50 000 cm ÷ 100 000 = ? km', '50 000 cm = 0.5 km, jadi 1 cm mewakili 0.5 km.', 'published', 'authored'),
('f2-gg-01-q-sk-5', 'form2', 'f2-gg', 'f2-gg-01', 'f2-gg-01-1', 'gg.f2.1.scale_convert', 'mcq', 3, 'assessment', 1, '{"text":"Skala 1 : 200 000 sama dengan…","options":["1 cm mewakili 2 km","1 cm mewakili 20 km","1 cm mewakili 0.2 km","1 cm mewakili 200 km"]}'::jsonb, null, '200 000 cm ÷ 100 000 = 2 km.', 'published', 'authored'),
('f2-gg-01-q-sk-6', 'form2', 'f2-gg', 'f2-gg-01', 'f2-gg-01-1', 'gg.f2.1.scale_compare', 'mcq', 4, 'assessment', 2, '{"text":"Peta manakah menunjukkan butiran (perincian) yang paling banyak?","options":["1 : 10 000","1 : 50 000","1 : 250 000","1 : 1 000 000"]}'::jsonb, null, 'Skala besar (nombor penyebut kecil) seperti 1 : 10 000 menunjukkan kawasan kecil dengan lebih terperinci.', 'published', 'authored'),
('f2-gg-01-q-sk-7', 'form2', 'f2-gg', 'f2-gg-01', 'f2-gg-01-1', 'gg.f2.1.scale_compare', 'tf', 4, 'practice', 1, '{"text":"Benar atau palsu: peta berskala 1 : 1 000 000 sesuai untuk menunjukkan seluruh negara."}'::jsonb, null, 'Skala kecil meliputi kawasan luas seperti negara, tetapi kurang terperinci.', 'published', 'authored'),
('f2-gg-01-q-jr-1', 'form2', 'f2-gg', 'f2-gg-01', 'f2-gg-01-2', 'gg.f2.1.distance_straight', 'mcq', 1, 'practice', 1, '{"text":"Alat yang paling sesuai untuk mengukur jarak lurus di peta ialah…","options":["pembaris","jangka sudut","termometer","kompas"]}'::jsonb, null, 'Jarak lurus diukur terus dengan pembaris.', 'published', 'authored'),
('f2-gg-01-q-jr-2', 'form2', 'f2-gg', 'f2-gg-01', 'f2-gg-01-2', 'gg.f2.1.distance_curved', 'mcq', 2, 'practice', 1, '{"text":"Bagaimanakah cara mengukur jarak jalan raya yang bengkang-bengkok di peta?","options":["Gunakan benang atau jalur kertas mengikut liku jalan, kemudian ukur dengan pembaris","Ukur garis lurus dari hujung ke hujung","Kira bilangan petak grid","Gunakan kompas"]}'::jsonb, null, 'Benang/jalur kertas mengikut setiap selekoh, kemudian panjangnya diukur dan ditukar menggunakan skala.', 'published', 'authored'),
('f2-gg-01-q-jr-3', 'form2', 'f2-gg', 'f2-gg-01', 'f2-gg-01-2', 'gg.f2.1.distance_curved', 'order', 3, 'assessment', 1, '{"text":"Susun langkah mengukur jarak tidak lurus di peta.","items":["Letakkan benang mengikut liku jalan","Tandakan titik akhir pada benang","Luruskan benang dan ukur dengan pembaris","Tukar ukuran kepada jarak sebenar menggunakan skala"]}'::jsonb, null, 'Ikut liku → tanda → ukur → tukar dengan skala.', 'published', 'authored'),
('f2-gg-01-q-jr-4', 'form2', 'f2-gg', 'f2-gg-01', 'f2-gg-01-2', 'gg.f2.1.distance_straight', 'tf', 2, 'assessment', 1, '{"text":"Benar atau palsu: jarak sebenar jalan yang berliku selalunya lebih panjang daripada jarak lurus antara dua tempat yang sama."}'::jsonb, null, 'Garis lurus ialah jarak terpendek antara dua titik.', 'published', 'authored'),
('f2-gg-01-q-jr-5', 'form2', 'f2-gg', 'f2-gg-01', 'f2-gg-01-2', 'gg.f2.1.distance_straight', 'mcq', 3, 'assessment', 1, '{"text":"Jarak lurus antara dua tempat dipanggil juga…","options":["jarak sesat burung terbang","jarak jalan raya","jarak kontur","jarak bearing"]}'::jsonb, null, 'Jarak lurus = jarak "burung terbang", tanpa mengikut jalan.', 'published', 'authored'),
('f2-gg-01-q-sk-calc-0', 'form2', 'f2-gg', 'f2-gg-01', 'f2-gg-01-1', 'gg.f2.1.scale_calc', 'numeric', 2, 'practice', 2, '{"text":"Sebuah peta berskala 1 : 100 000. Jarak di peta ialah 7.5 cm. Berapakah jarak sebenar dalam kilometer?","unit":"km"}'::jsonb, '1 cm di peta = (nombor skala) cm di bumi. 100 000 cm = 1 km.', '7.5 cm × 100000 = 750000 cm.
750000 cm ÷ 100 000 = 7.5 km.', 'published', 'authored'),
('f2-gg-01-q-sk-calc-1', 'form2', 'f2-gg', 'f2-gg-01', 'f2-gg-01-1', 'gg.f2.1.scale_calc', 'numeric', 2, 'assessment', 2, '{"text":"Sebuah peta berskala 1 : 250 000. Jarak di peta ialah 6 cm. Berapakah jarak sebenar dalam kilometer?","unit":"km"}'::jsonb, '1 cm di peta = (nombor skala) cm di bumi. 100 000 cm = 1 km.', '6 cm × 250000 = 1500000 cm.
1500000 cm ÷ 100 000 = 15 km.', 'published', 'authored'),
('f2-gg-01-q-sk-calc-2', 'form2', 'f2-gg', 'f2-gg-01', 'f2-gg-01-1', 'gg.f2.1.scale_calc', 'numeric', 2, 'practice', 2, '{"text":"Sebuah peta berskala 1 : 200 000. Jarak di peta ialah 5 cm. Berapakah jarak sebenar dalam kilometer?","unit":"km"}'::jsonb, '1 cm di peta = (nombor skala) cm di bumi. 100 000 cm = 1 km.', '5 cm × 200000 = 1000000 cm.
1000000 cm ÷ 100 000 = 10 km.', 'published', 'authored'),
('f2-gg-01-q-sk-calc-3', 'form2', 'f2-gg', 'f2-gg-01', 'f2-gg-01-1', 'gg.f2.1.scale_calc', 'numeric', 2, 'assessment', 2, '{"text":"Sebuah peta berskala 1 : 200 000. Jarak di peta ialah 2 cm. Berapakah jarak sebenar dalam kilometer?","unit":"km"}'::jsonb, '1 cm di peta = (nombor skala) cm di bumi. 100 000 cm = 1 km.', '2 cm × 200000 = 400000 cm.
400000 cm ÷ 100 000 = 4 km.', 'published', 'authored'),
('f2-gg-01-q-sk-calc-4', 'form2', 'f2-gg', 'f2-gg-01', 'f2-gg-01-1', 'gg.f2.1.scale_calc', 'numeric', 3, 'practice', 2, '{"text":"Sebuah peta berskala 1 : 63 360. Jarak di peta ialah 5 cm. Berapakah jarak sebenar dalam kilometer?","unit":"km"}'::jsonb, '1 cm di peta = (nombor skala) cm di bumi. 100 000 cm = 1 km.', '5 cm × 63360 = 316800 cm.
316800 cm ÷ 100 000 = 3.168 km.', 'published', 'authored'),
('f2-gg-01-q-sk-calc-5', 'form2', 'f2-gg', 'f2-gg-01', 'f2-gg-01-1', 'gg.f2.1.scale_calc', 'numeric', 3, 'assessment', 2, '{"text":"Sebuah peta berskala 1 : 250 000. Jarak di peta ialah 5 cm. Berapakah jarak sebenar dalam kilometer?","unit":"km"}'::jsonb, '1 cm di peta = (nombor skala) cm di bumi. 100 000 cm = 1 km.', '5 cm × 250000 = 1250000 cm.
1250000 cm ÷ 100 000 = 12.5 km.', 'published', 'authored'),
('f2-gg-01-q-sk-calc-6', 'form2', 'f2-gg', 'f2-gg-01', 'f2-gg-01-1', 'gg.f2.1.scale_calc', 'numeric', 3, 'practice', 2, '{"text":"Sebuah peta berskala 1 : 200 000. Jarak di peta ialah 6 cm. Berapakah jarak sebenar dalam kilometer?","unit":"km"}'::jsonb, '1 cm di peta = (nombor skala) cm di bumi. 100 000 cm = 1 km.', '6 cm × 200000 = 1200000 cm.
1200000 cm ÷ 100 000 = 12 km.', 'published', 'authored'),
('f2-gg-01-q-sk-calc-7', 'form2', 'f2-gg', 'f2-gg-01', 'f2-gg-01-1', 'gg.f2.1.scale_calc', 'numeric', 3, 'assessment', 2, '{"text":"Sebuah peta berskala 1 : 100 000. Jarak di peta ialah 3 cm. Berapakah jarak sebenar dalam kilometer?","unit":"km"}'::jsonb, '1 cm di peta = (nombor skala) cm di bumi. 100 000 cm = 1 km.', '3 cm × 100000 = 300000 cm.
300000 cm ÷ 100 000 = 3 km.', 'published', 'authored'),
('f2-gg-01-q-sk-calc-8', 'form2', 'f2-gg', 'f2-gg-01', 'f2-gg-01-1', 'gg.f2.1.scale_calc', 'numeric', 3, 'practice', 2, '{"text":"Sebuah peta berskala 1 : 63 360. Jarak di peta ialah 3 cm. Berapakah jarak sebenar dalam kilometer?","unit":"km"}'::jsonb, '1 cm di peta = (nombor skala) cm di bumi. 100 000 cm = 1 km.', '3 cm × 63360 = 190080 cm.
190080 cm ÷ 100 000 = 1.901 km.', 'published', 'authored'),
('f2-gg-01-q-sk-calc-9', 'form2', 'f2-gg', 'f2-gg-01', 'f2-gg-01-1', 'gg.f2.1.scale_calc', 'numeric', 3, 'assessment', 2, '{"text":"Sebuah peta berskala 1 : 63 360. Jarak di peta ialah 3 cm. Berapakah jarak sebenar dalam kilometer?","unit":"km"}'::jsonb, '1 cm di peta = (nombor skala) cm di bumi. 100 000 cm = 1 km.', '3 cm × 63360 = 190080 cm.
190080 cm ÷ 100 000 = 1.901 km.', 'published', 'authored'),
('f2-gg-01-q-sk-calc-10', 'form2', 'f2-gg', 'f2-gg-01', 'f2-gg-01-1', 'gg.f2.1.scale_calc', 'numeric', 3, 'practice', 2, '{"text":"Sebuah peta berskala 1 : 63 360. Jarak di peta ialah 6 cm. Berapakah jarak sebenar dalam kilometer?","unit":"km"}'::jsonb, '1 cm di peta = (nombor skala) cm di bumi. 100 000 cm = 1 km.', '6 cm × 63360 = 380160 cm.
380160 cm ÷ 100 000 = 3.802 km.', 'published', 'authored'),
('f2-gg-01-q-sk-calc-11', 'form2', 'f2-gg', 'f2-gg-01', 'f2-gg-01-1', 'gg.f2.1.scale_calc', 'numeric', 3, 'assessment', 2, '{"text":"Sebuah peta berskala 1 : 200 000. Jarak di peta ialah 7.5 cm. Berapakah jarak sebenar dalam kilometer?","unit":"km"}'::jsonb, '1 cm di peta = (nombor skala) cm di bumi. 100 000 cm = 1 km.', '7.5 cm × 200000 = 1500000 cm.
1500000 cm ÷ 100 000 = 15 km.', 'published', 'authored'),
('f2-gg-01-q-sk-inv-0', 'form2', 'f2-gg', 'f2-gg-01', 'f2-gg-01-1', 'gg.f2.1.scale_inverse', 'numeric', 4, 'practice', 2, '{"text":"Jarak sebenar antara dua bandar ialah 1 km. Pada peta berskala 1 : 50 000, berapakah jarak di peta dalam cm?","unit":"cm"}'::jsonb, 'Tukar km kepada cm dahulu (× 100 000), kemudian bahagi dengan nombor skala.', '1 km = 100000 cm.
100000 ÷ 50000 = 2 cm.', 'published', 'authored'),
('f2-gg-01-q-sk-inv-1', 'form2', 'f2-gg', 'f2-gg-01', 'f2-gg-01-1', 'gg.f2.1.scale_inverse', 'numeric', 4, 'assessment', 2, '{"text":"Jarak sebenar antara dua bandar ialah 1 km. Pada peta berskala 1 : 100 000, berapakah jarak di peta dalam cm?","unit":"cm"}'::jsonb, 'Tukar km kepada cm dahulu (× 100 000), kemudian bahagi dengan nombor skala.', '1 km = 100000 cm.
100000 ÷ 100000 = 1 cm.', 'published', 'authored'),
('f2-gg-01-q-sk-inv-2', 'form2', 'f2-gg', 'f2-gg-01', 'f2-gg-01-1', 'gg.f2.1.scale_inverse', 'numeric', 4, 'practice', 2, '{"text":"Jarak sebenar antara dua bandar ialah 2 km. Pada peta berskala 1 : 50 000, berapakah jarak di peta dalam cm?","unit":"cm"}'::jsonb, 'Tukar km kepada cm dahulu (× 100 000), kemudian bahagi dengan nombor skala.', '2 km = 200000 cm.
200000 ÷ 50000 = 4 cm.', 'published', 'authored'),
('f2-gg-01-q-sk-inv-3', 'form2', 'f2-gg', 'f2-gg-01', 'f2-gg-01-1', 'gg.f2.1.scale_inverse', 'numeric', 4, 'assessment', 2, '{"text":"Jarak sebenar antara dua bandar ialah 4 km. Pada peta berskala 1 : 100 000, berapakah jarak di peta dalam cm?","unit":"cm"}'::jsonb, 'Tukar km kepada cm dahulu (× 100 000), kemudian bahagi dengan nombor skala.', '4 km = 400000 cm.
400000 ÷ 100000 = 4 cm.', 'published', 'authored'),
('f2-gg-01-q-sk-inv-4', 'form2', 'f2-gg', 'f2-gg-01', 'f2-gg-01-1', 'gg.f2.1.scale_inverse', 'numeric', 4, 'practice', 2, '{"text":"Jarak sebenar antara dua bandar ialah 1 km. Pada peta berskala 1 : 50 000, berapakah jarak di peta dalam cm?","unit":"cm"}'::jsonb, 'Tukar km kepada cm dahulu (× 100 000), kemudian bahagi dengan nombor skala.', '1 km = 100000 cm.
100000 ÷ 50000 = 2 cm.', 'published', 'authored'),
('f2-gg-01-q-sk-inv-5', 'form2', 'f2-gg', 'f2-gg-01', 'f2-gg-01-1', 'gg.f2.1.scale_inverse', 'numeric', 4, 'assessment', 2, '{"text":"Jarak sebenar antara dua bandar ialah 1 km. Pada peta berskala 1 : 100 000, berapakah jarak di peta dalam cm?","unit":"cm"}'::jsonb, 'Tukar km kepada cm dahulu (× 100 000), kemudian bahagi dengan nombor skala.', '1 km = 100000 cm.
100000 ÷ 100000 = 1 cm.', 'published', 'authored'),
('f2-gg-01-q-sk-inv-6', 'form2', 'f2-gg', 'f2-gg-01', 'f2-gg-01-1', 'gg.f2.1.scale_inverse', 'numeric', 4, 'practice', 2, '{"text":"Jarak sebenar antara dua bandar ialah 2.5 km. Pada peta berskala 1 : 25 000, berapakah jarak di peta dalam cm?","unit":"cm"}'::jsonb, 'Tukar km kepada cm dahulu (× 100 000), kemudian bahagi dengan nombor skala.', '2.5 km = 250000 cm.
250000 ÷ 25000 = 10 cm.', 'published', 'authored'),
('f2-gg-01-q-sk-inv-7', 'form2', 'f2-gg', 'f2-gg-01', 'f2-gg-01-1', 'gg.f2.1.scale_inverse', 'numeric', 4, 'assessment', 2, '{"text":"Jarak sebenar antara dua bandar ialah 1 km. Pada peta berskala 1 : 25 000, berapakah jarak di peta dalam cm?","unit":"cm"}'::jsonb, 'Tukar km kepada cm dahulu (× 100 000), kemudian bahagi dengan nombor skala.', '1 km = 100000 cm.
100000 ÷ 25000 = 4 cm.', 'published', 'authored')
on conflict (id) do update set level_id = excluded.level_id, subject_id = excluded.subject_id, chapter_id = excluded.chapter_id, subchapter_id = excluded.subchapter_id, concept = excluded.concept, type = excluded.type, difficulty = excluded.difficulty, pool = excluded.pool, marks = excluded.marks, prompt = excluded.prompt, hint = excluded.hint, explanation = excluded.explanation, review_status = excluded.review_status, origin = excluded.origin;

insert into public.question_keys (question_id, answer) values
('f2-bm-01-q-sb-def', '{"correct":0}'::jsonb),
('f2-bm-01-q-sb-ctx-1', '{"correct":0}'::jsonb),
('f2-bm-01-q-sb-ctx-2', '{"correct":0}'::jsonb),
('f2-bm-01-q-sb-ctx-3', '{"accept":["buah tangan"]}'::jsonb),
('f2-bm-01-q-pb-def', '{"pairs":{"0":"0","1":"1","2":"2"}}'::jsonb),
('f2-bm-01-q-pb-ctx-1', '{"correct":0}'::jsonb),
('f2-bm-01-q-pb-ctx-2', '{"correct":0}'::jsonb),
('f2-bm-01-q-pb-ctx-3', '{"correct":0}'::jsonb),
('f2-bm-01-q-pb-tf', '{"correct":true}'::jsonb),
('f2-bm-01-q-sbm-0', '{"correct":1}'::jsonb),
('f2-bm-01-q-sbm-1', '{"correct":1}'::jsonb),
('f2-bm-01-q-sbm-2', '{"correct":0}'::jsonb),
('f2-bm-01-q-sbm-3', '{"correct":0}'::jsonb),
('f2-bm-01-q-sbm-4', '{"correct":2}'::jsonb),
('f2-bm-01-q-sbm-5', '{"correct":2}'::jsonb),
('f2-bm-01-q-sbm-6', '{"correct":1}'::jsonb),
('f2-bm-01-q-sbm-7', '{"correct":0}'::jsonb),
('f2-bm-01-q-sbm-8', '{"correct":0}'::jsonb),
('f2-bm-01-q-sbm-9', '{"correct":3}'::jsonb),
('f2-bm-01-q-sbm-10', '{"correct":3}'::jsonb),
('f2-bm-01-q-sbm-11', '{"correct":3}'::jsonb),
('f2-bm-01-q-sbm-12', '{"correct":3}'::jsonb),
('f2-bm-01-q-sbm-13', '{"correct":3}'::jsonb),
('f2-bm-01-q-pbm-0', '{"correct":1}'::jsonb),
('f2-bm-01-q-pbm-1', '{"correct":1}'::jsonb),
('f2-bm-01-q-pbm-2', '{"correct":0}'::jsonb),
('f2-bm-01-q-pbm-3', '{"correct":0}'::jsonb),
('f2-bm-01-q-pbm-4', '{"correct":2}'::jsonb),
('f2-bm-01-q-pbm-5', '{"correct":2}'::jsonb),
('f2-bm-01-q-pbm-6', '{"correct":1}'::jsonb),
('f2-bm-01-q-pbm-7', '{"correct":0}'::jsonb),
('f2-bm-01-q-pbm-8', '{"correct":0}'::jsonb),
('f2-bm-01-q-pbm-9', '{"correct":3}'::jsonb),
('f2-en-01-q-ps-1', '{"correct":0}'::jsonb),
('f2-en-01-q-ps-2', '{"accept":["watches"]}'::jsonb),
('f2-en-01-q-ps-3', '{"correct":0}'::jsonb),
('f2-en-01-q-pc-1', '{"correct":0}'::jsonb),
('f2-en-01-q-pc-2', '{"accept":["is sleeping","''s sleeping"]}'::jsonb),
('f2-en-01-q-pc-3', '{"correct":0}'::jsonb),
('f2-en-01-q-pc-4', '{"correct":0}'::jsonb),
('f2-en-01-q-pc-5', '{"correct":true}'::jsonb),
('f2-en-01-q-pa-1', '{"correct":0}'::jsonb),
('f2-en-01-q-pa-2', '{"accept":["bought"]}'::jsonb),
('f2-en-01-q-pa-3', '{"pairs":{"0":"0","1":"1","2":"2","3":"3"}}'::jsonb),
('f2-en-01-q-pa-4', '{"pairs":{"0":"0","1":"1","2":"2","3":"3"}}'::jsonb),
('f2-en-01-q-pa-5', '{"correct":0}'::jsonb),
('f2-en-01-q-pa-6', '{"correct":0}'::jsonb),
('f2-en-01-q-pa-7', '{"correct":0}'::jsonb),
('f2-en-01-q-fu-1', '{"correct":0}'::jsonb),
('f2-en-01-q-fu-2', '{"correct":0}'::jsonb),
('f2-en-01-q-fu-3', '{"correct":0}'::jsonb),
('f2-en-01-q-fu-4', '{"accept":["will win","''ll win"]}'::jsonb),
('f2-en-01-q-mix-1', '{"order":["She","is going to","join","the debate club"]}'::jsonb),
('f2-en-01-q-mix-2', '{"correct":0}'::jsonb),
('f2-en-01-q-mix-3', '{"correct":0}'::jsonb),
('f2-en-01-q-mix-4', '{"correct":0}'::jsonb),
('f2-mt-01-q-pas-1', '{"correct":0}'::jsonb),
('f2-mt-01-q-pas-2', '{"accept":["1 5 10 10 5 1","1,5,10,10,5,1","1, 5, 10, 10, 5, 1"]}'::jsonb),
('f2-mt-01-q-fib-1', '{"value":21}'::jsonb),
('f2-mt-01-q-fib-2', '{"value":13}'::jsonb),
('f2-mt-01-q-fib-3', '{"value":89}'::jsonb),
('f2-mt-01-q-odd-1', '{"correct":true}'::jsonb),
('f2-mt-01-q-odd-2', '{"correct":false}'::jsonb),
('f2-mt-01-q-dots-1', '{"value":15}'::jsonb),
('f2-mt-01-q-dots-2', '{"value":49}'::jsonb),
('f2-mt-01-q-seqdef-1', '{"correct":0}'::jsonb),
('f2-mt-01-q-seqdef-2', '{"correct":2}'::jsonb),
('f2-mt-01-q-order-1', '{"order":["30","24","18","12","6"]}'::jsonb),
('f2-mt-01-q-gen-alg-1', '{"correct":0}'::jsonb),
('f2-mt-01-q-gen-alg-2', '{"correct":0}'::jsonb),
('f2-mt-01-q-gen-alg-3', '{"correct":0}'::jsonb),
('f2-mt-01-q-gen-alg-4', '{"correct":0}'::jsonb),
('f2-mt-01-q-seq-next-0', '{"value":27}'::jsonb),
('f2-mt-01-q-seq-next-1', '{"value":32}'::jsonb),
('f2-mt-01-q-seq-next-2', '{"value":29}'::jsonb),
('f2-mt-01-q-seq-next-3', '{"value":58}'::jsonb),
('f2-mt-01-q-seq-next-4', '{"value":-29}'::jsonb),
('f2-mt-01-q-seq-next-5', '{"value":37}'::jsonb),
('f2-mt-01-q-seq-next-6', '{"value":42}'::jsonb),
('f2-mt-01-q-seq-next-7', '{"value":-11}'::jsonb),
('f2-mt-01-q-seq-next-8', '{"value":4}'::jsonb),
('f2-mt-01-q-seq-next-9', '{"value":-25}'::jsonb),
('f2-mt-01-q-seq-next-10', '{"value":9}'::jsonb),
('f2-mt-01-q-seq-next-11', '{"value":12}'::jsonb),
('f2-mt-01-q-seq-next-12', '{"value":11}'::jsonb),
('f2-mt-01-q-seq-next-13', '{"value":4}'::jsonb),
('f2-mt-01-q-seq-geo-0', '{"value":8}'::jsonb),
('f2-mt-01-q-seq-geo-1', '{"value":5.06}'::jsonb),
('f2-mt-01-q-seq-geo-2', '{"value":4}'::jsonb),
('f2-mt-01-q-seq-geo-3', '{"value":32}'::jsonb),
('f2-mt-01-q-seq-geo-4', '{"value":80}'::jsonb),
('f2-mt-01-q-seq-geo-5', '{"value":4}'::jsonb),
('f2-mt-01-q-seq-geo-6', '{"value":32}'::jsonb),
('f2-mt-01-q-seq-geo-7', '{"value":8}'::jsonb),
('f2-mt-01-q-seq-nth-0', '{"value":81}'::jsonb),
('f2-mt-01-q-seq-nth-1', '{"value":57}'::jsonb),
('f2-mt-01-q-seq-nth-2', '{"value":38}'::jsonb),
('f2-mt-01-q-seq-nth-3', '{"value":108}'::jsonb),
('f2-mt-01-q-seq-nth-4', '{"value":60}'::jsonb),
('f2-mt-01-q-seq-nth-5', '{"value":98}'::jsonb),
('f2-mt-01-q-seq-nth-6', '{"value":98}'::jsonb),
('f2-mt-01-q-seq-nth-7', '{"value":30}'::jsonb),
('f2-mt-01-q-seq-nth-8', '{"value":50}'::jsonb),
('f2-mt-01-q-seq-nth-9', '{"value":56}'::jsonb),
('f2-mt-01-q-seq-nth-10', '{"value":96}'::jsonb),
('f2-mt-01-q-seq-nth-11', '{"value":99}'::jsonb),
('f2-mt-01-q-seq-nth-12', '{"value":71}'::jsonb),
('f2-mt-01-q-seq-nth-13', '{"value":140}'::jsonb),
('f2-mt-01-q-seq-rule-0', '{"correct":3}'::jsonb),
('f2-mt-01-q-seq-rule-1', '{"correct":0}'::jsonb),
('f2-mt-01-q-seq-rule-2', '{"correct":1}'::jsonb),
('f2-mt-01-q-seq-rule-3', '{"correct":2}'::jsonb),
('f2-mt-01-q-seq-rule-4', '{"correct":1}'::jsonb),
('f2-mt-01-q-seq-rule-5', '{"correct":1}'::jsonb),
('f2-mt-01-q-seq-rule-6', '{"correct":0}'::jsonb),
('f2-mt-01-q-seq-rule-7', '{"correct":1}'::jsonb),
('f2-mt-01-q-seq-which-0', '{"value":28}'::jsonb),
('f2-mt-01-q-seq-which-1', '{"value":14}'::jsonb),
('f2-mt-01-q-seq-which-2', '{"value":16}'::jsonb),
('f2-mt-01-q-seq-which-3', '{"value":30}'::jsonb),
('f2-mt-01-q-seq-which-4', '{"value":23}'::jsonb),
('f2-mt-01-q-seq-which-5', '{"value":30}'::jsonb),
('f2-mt-02-q-kw-1', '{"correct":0}'::jsonb),
('f2-mt-02-q-kw-2', '{"correct":0}'::jsonb),
('f2-mt-02-q-kw-3', '{"correct":0}'::jsonb),
('f2-mt-02-q-grp-1', '{"correct":0}'::jsonb),
('f2-mt-02-q-grp-2', '{"correct":0}'::jsonb),
('f2-mt-02-q-fdef-1', '{"correct":true}'::jsonb),
('f2-mt-02-q-fdef-2', '{"correct":true}'::jsonb),
('f2-mt-02-q-fdiv-1', '{"correct":0}'::jsonb),
('f2-mt-02-q-fdiv-2', '{"correct":0}'::jsonb),
('f2-mt-02-q-fdiff-1', '{"correct":0}'::jsonb),
('f2-mt-02-q-fdiff-2', '{"correct":0}'::jsonb),
('f2-mt-02-q-exp1-0', '{"correct":1}'::jsonb),
('f2-mt-02-q-exp1-1', '{"correct":3}'::jsonb),
('f2-mt-02-q-exp1-2', '{"correct":2}'::jsonb),
('f2-mt-02-q-exp1-3', '{"correct":3}'::jsonb),
('f2-mt-02-q-exp1-4', '{"correct":0}'::jsonb),
('f2-mt-02-q-exp1-5', '{"correct":2}'::jsonb),
('f2-mt-02-q-exp1-6', '{"correct":0}'::jsonb),
('f2-mt-02-q-exp1-7', '{"correct":0}'::jsonb),
('f2-mt-02-q-exp1-8', '{"correct":1}'::jsonb),
('f2-mt-02-q-exp1-9', '{"correct":1}'::jsonb),
('f2-mt-02-q-exp2-0', '{"correct":1}'::jsonb),
('f2-mt-02-q-exp2-1', '{"correct":0}'::jsonb),
('f2-mt-02-q-exp2-2', '{"correct":2}'::jsonb),
('f2-mt-02-q-exp2-3', '{"correct":1}'::jsonb),
('f2-mt-02-q-exp2-4', '{"correct":2}'::jsonb),
('f2-mt-02-q-exp2-5', '{"correct":3}'::jsonb),
('f2-mt-02-q-exp2-6', '{"correct":3}'::jsonb),
('f2-mt-02-q-exp2-7', '{"correct":3}'::jsonb),
('f2-mt-02-q-exp2-8', '{"correct":1}'::jsonb),
('f2-mt-02-q-exp2-9', '{"correct":1}'::jsonb),
('f2-mt-02-q-fac1-0', '{"correct":1}'::jsonb),
('f2-mt-02-q-fac1-1', '{"correct":3}'::jsonb),
('f2-mt-02-q-fac1-3', '{"correct":0}'::jsonb),
('f2-mt-02-q-fac1-4', '{"correct":3}'::jsonb),
('f2-mt-02-q-fac1-5', '{"correct":0}'::jsonb),
('f2-mt-02-q-fac1-6', '{"correct":2}'::jsonb),
('f2-mt-02-q-fac1-7', '{"correct":0}'::jsonb),
('f2-mt-02-q-fac1-8', '{"correct":2}'::jsonb),
('f2-mt-02-q-fac1-9', '{"correct":3}'::jsonb),
('f2-mt-02-q-fac2-0', '{"correct":1}'::jsonb),
('f2-mt-02-q-fac2-1', '{"correct":3}'::jsonb),
('f2-mt-02-q-fac2-2', '{"correct":2}'::jsonb),
('f2-mt-02-q-fac2-3', '{"correct":1}'::jsonb),
('f2-mt-02-q-fac2-4', '{"correct":2}'::jsonb),
('f2-mt-02-q-fac2-5', '{"correct":2}'::jsonb),
('f2-mt-02-q-fac2-6', '{"correct":3}'::jsonb),
('f2-mt-02-q-fac2-7', '{"correct":0}'::jsonb),
('f2-mt-02-q-fac3-0', '{"correct":0}'::jsonb),
('f2-mt-02-q-fac3-1', '{"correct":0}'::jsonb),
('f2-mt-02-q-fac3-2', '{"correct":2}'::jsonb),
('f2-mt-02-q-fac3-3', '{"correct":3}'::jsonb),
('f2-mt-02-q-fac3-4', '{"correct":1}'::jsonb),
('f2-mt-02-q-fac3-5', '{"correct":3}'::jsonb),
('f2-mt-02-q-fac3-6', '{"correct":3}'::jsonb),
('f2-mt-02-q-fac3-7', '{"correct":1}'::jsonb),
('f2-mt-02-q-frac1-0', '{"correct":1}'::jsonb),
('f2-mt-02-q-frac1-1', '{"correct":2}'::jsonb),
('f2-mt-02-q-frac1-2', '{"correct":3}'::jsonb),
('f2-mt-02-q-frac1-3', '{"correct":2}'::jsonb),
('f2-mt-02-q-frac1-4', '{"correct":2}'::jsonb),
('f2-mt-02-q-frac1-5', '{"correct":3}'::jsonb),
('f2-mt-02-q-frac1-6', '{"correct":2}'::jsonb),
('f2-mt-02-q-frac1-7', '{"correct":0}'::jsonb),
('f2-mt-02-q-frac2-0', '{"correct":1}'::jsonb),
('f2-mt-02-q-frac2-1', '{"correct":3}'::jsonb),
('f2-mt-02-q-frac2-2', '{"correct":0}'::jsonb),
('f2-mt-02-q-frac2-3', '{"correct":3}'::jsonb),
('f2-mt-02-q-frac2-4', '{"correct":3}'::jsonb),
('f2-mt-02-q-frac2-5', '{"correct":3}'::jsonb),
('f2-sc-01-q-div-1', '{"correct":0}'::jsonb),
('f2-sc-01-q-div-2', '{"correct":true}'::jsonb),
('f2-sc-01-q-div-3', '{"correct":0}'::jsonb),
('f2-sc-01-q-div-4', '{"correct":0}'::jsonb),
('f2-sc-01-q-div-5', '{"correct":0}'::jsonb),
('f2-sc-01-q-div-6', '{"correct":true}'::jsonb),
('f2-sc-01-q-div-7', '{"correct":0}'::jsonb),
('f2-sc-01-q-div-8', '{"order":["Trees are cut down","Habitats are lost","Animals cannot find food or shelter","Species population falls"]}'::jsonb),
('f2-sc-01-q-div-9', '{"accept":["biodiversity","biodiversiti"]}'::jsonb),
('f2-sc-01-q-cls-1', '{"correct":0}'::jsonb),
('f2-sc-01-q-cls-2', '{"correct":0}'::jsonb),
('f2-sc-01-q-cls-3', '{"correct":0}'::jsonb),
('f2-sc-01-q-cls-4', '{"pairs":{"0":"0","1":"1","2":"2","3":"3","4":"4"}}'::jsonb),
('f2-sc-01-q-cls-5', '{"correct":0}'::jsonb),
('f2-sc-01-q-cls-6', '{"correct":0}'::jsonb),
('f2-sc-01-q-cls-7', '{"correct":0}'::jsonb),
('f2-sc-01-q-cls-8', '{"pairs":{"0":"0","1":"1","2":"0","3":"1"}}'::jsonb),
('f2-sc-01-q-cls-9', '{"correct":0}'::jsonb),
('f2-sc-01-q-cls-10', '{"correct":0}'::jsonb),
('f2-sc-01-q-cls-11', '{"correct":0}'::jsonb),
('f2-sc-01-q-cls-12', '{"correct":0}'::jsonb),
('f2-sc-01-q-cls-13', '{"correct":true}'::jsonb),
('f2-sc-01-q-cls-14', '{"correct":0}'::jsonb),
('f2-sc-01-q-cls-15', '{"correct":0}'::jsonb),
('f2-sc-01-q-div-10', '{"correct":0}'::jsonb),
('f2-sj-01-q-am-1', '{"correct":0}'::jsonb),
('f2-sj-01-q-am-2', '{"correct":true}'::jsonb),
('f2-sj-01-q-am-3', '{"correct":0}'::jsonb),
('f2-sj-01-q-am-4', '{"correct":0}'::jsonb),
('f2-sj-01-q-ka-1', '{"correct":0}'::jsonb),
('f2-sj-01-q-ka-2', '{"correct":0}'::jsonb),
('f2-sj-01-q-ka-3', '{"correct":0}'::jsonb),
('f2-sj-01-q-ka-4', '{"correct":true}'::jsonb),
('f2-sj-01-q-ka-5', '{"correct":0}'::jsonb),
('f2-sj-01-q-km-1', '{"correct":0}'::jsonb),
('f2-sj-01-q-km-2', '{"correct":0}'::jsonb),
('f2-sj-01-q-km-3', '{"correct":0}'::jsonb),
('f2-sj-01-q-km-4', '{"correct":0}'::jsonb),
('f2-sj-01-q-km-5', '{"correct":0}'::jsonb),
('f2-sj-01-q-km-6', '{"correct":0}'::jsonb),
('f2-sj-01-q-km-7', '{"pairs":{"0":"0","1":"1","2":"2","3":"3"}}'::jsonb),
('f2-sj-01-q-km-8', '{"pairs":{"0":"0","1":"1"}}'::jsonb),
('f2-sj-01-q-km-9', '{"order":["Funan","Srivijaya","Angkor","Majapahit"]}'::jsonb),
('f2-sj-01-q-km-10', '{"order":["Kemunculan Funan","Kegemilangan Srivijaya","Pembinaan Angkor Wat","Pengasasan Majapahit"]}'::jsonb),
('f2-sj-01-q-hl-1', '{"correct":0}'::jsonb),
('f2-sj-01-q-hl-2', '{"correct":0}'::jsonb),
('f2-sj-01-q-hl-3', '{"correct":true}'::jsonb),
('f2-sj-01-q-hl-4', '{"correct":0}'::jsonb),
('f2-sj-01-q-hl-5', '{"correct":0}'::jsonb),
('f2-sj-01-q-am-5', '{"accept":["melaka","selat melaka"]}'::jsonb),
('f2-gg-01-q-sk-1', '{"correct":0}'::jsonb),
('f2-gg-01-q-sk-2', '{"pairs":{"0":"0","1":"1","2":"2"}}'::jsonb),
('f2-gg-01-q-sk-3', '{"correct":0}'::jsonb),
('f2-gg-01-q-sk-4', '{"correct":0}'::jsonb),
('f2-gg-01-q-sk-5', '{"correct":0}'::jsonb),
('f2-gg-01-q-sk-6', '{"correct":0}'::jsonb),
('f2-gg-01-q-sk-7', '{"correct":true}'::jsonb),
('f2-gg-01-q-jr-1', '{"correct":0}'::jsonb),
('f2-gg-01-q-jr-2', '{"correct":0}'::jsonb),
('f2-gg-01-q-jr-3', '{"order":["Letakkan benang mengikut liku jalan","Tandakan titik akhir pada benang","Luruskan benang dan ukur dengan pembaris","Tukar ukuran kepada jarak sebenar menggunakan skala"]}'::jsonb),
('f2-gg-01-q-jr-4', '{"correct":true}'::jsonb),
('f2-gg-01-q-jr-5', '{"correct":0}'::jsonb),
('f2-gg-01-q-sk-calc-0', '{"value":7.5,"tolerance":0.01}'::jsonb),
('f2-gg-01-q-sk-calc-1', '{"value":15,"tolerance":0.01}'::jsonb),
('f2-gg-01-q-sk-calc-2', '{"value":10,"tolerance":0.01}'::jsonb),
('f2-gg-01-q-sk-calc-3', '{"value":4,"tolerance":0.01}'::jsonb),
('f2-gg-01-q-sk-calc-4', '{"value":3.168,"tolerance":0.01}'::jsonb),
('f2-gg-01-q-sk-calc-5', '{"value":12.5,"tolerance":0.01}'::jsonb),
('f2-gg-01-q-sk-calc-6', '{"value":12,"tolerance":0.01}'::jsonb),
('f2-gg-01-q-sk-calc-7', '{"value":3,"tolerance":0.01}'::jsonb),
('f2-gg-01-q-sk-calc-8', '{"value":1.901,"tolerance":0.01}'::jsonb),
('f2-gg-01-q-sk-calc-9', '{"value":1.901,"tolerance":0.01}'::jsonb),
('f2-gg-01-q-sk-calc-10', '{"value":3.802,"tolerance":0.01}'::jsonb),
('f2-gg-01-q-sk-calc-11', '{"value":15,"tolerance":0.01}'::jsonb),
('f2-gg-01-q-sk-inv-0', '{"value":2,"tolerance":0.01}'::jsonb),
('f2-gg-01-q-sk-inv-1', '{"value":1,"tolerance":0.01}'::jsonb),
('f2-gg-01-q-sk-inv-2', '{"value":4,"tolerance":0.01}'::jsonb),
('f2-gg-01-q-sk-inv-3', '{"value":4,"tolerance":0.01}'::jsonb),
('f2-gg-01-q-sk-inv-4', '{"value":2,"tolerance":0.01}'::jsonb),
('f2-gg-01-q-sk-inv-5', '{"value":1,"tolerance":0.01}'::jsonb),
('f2-gg-01-q-sk-inv-6', '{"value":10,"tolerance":0.01}'::jsonb),
('f2-gg-01-q-sk-inv-7', '{"value":4,"tolerance":0.01}'::jsonb)
on conflict (question_id) do update set answer = excluded.answer;

insert into public.achievements (id, title, description, icon, xp, sort) values
('first_correct', 'First Spark', 'Answer your first question correctly.', '✨', 20, 0),
('first_lesson', 'Lesson Explorer', 'Complete your first subchapter lesson.', '📘', 20, 1),
('chapter_master', 'Chapter Master', 'Score 80% or more in a standard or comprehensive chapter assessment.', '🏆', 50, 2),
('perfect_score', 'Perfectionist', 'Get full marks in an assessment.', '💯', 50, 3),
('quiz_10', 'Quiz Machine', 'Complete 10 assessments.', '⚙️', 50, 4),
('streak_3', 'On Fire', 'Study 3 days in a row.', '🔥', 30, 5),
('streak_7', 'Unstoppable', 'Study 7 days in a row.', '🌋', 70, 6),
('revision_hero', 'Revision Hero', 'Correctly revise 10 weak concepts.', '🧠', 40, 7),
('mock_ready', 'Exam Ready', 'Finish your first mock examination.', '📝', 40, 8),
('first_friend', 'Study Buddy', 'Make your first friend.', '🤝', 20, 9),
('first_battle', 'Battle Ready', 'Finish your first multiplayer match.', '⚔️', 30, 10),
('hundred_answers', 'Century', 'Answer 100 questions.', '💪', 50, 11),
('brave_asker', 'Brave Asker', 'Use "I Don''t Know", learn the concept, then get the follow-up right.', '🙋', 20, 12)
on conflict (id) do update set title = excluded.title, description = excluded.description, icon = excluded.icon, xp = excluded.xp, sort = excluded.sort;

insert into public.xp_rules (key, amount, note) values
('practice_correct', 10, 'Correct practice answer (once per question per week)'),
('practice_daily_cap', 300, 'Max practice XP per day (anti-farming)'),
('subchapter_complete', 15, 'Completing a subchapter lesson (once)'),
('lesson_complete', 20, 'Finishing all lessons + recap of a chapter (once)'),
('assessment_complete', 50, 'Completing a chapter assessment (once per chapter per day)'),
('chapter_mastered', 100, 'Scoring ≥80% in a standard/comprehensive assessment (once)'),
('daily_missions', 100, 'Completing all of today''s missions'),
('mock_complete', 150, 'Completing a mock exam (once per subject per day)'),
('revision_success', 15, 'Correctly revising a weak concept (once per concept per day)'),
('game_complete', 20, 'Finishing a mini-game (once per game per day)'),
('match_complete', 30, 'Finishing a multiplayer match'),
('match_win', 20, 'Winning a multiplayer match')
on conflict (key) do nothing;

insert into public.feature_flags (key, enabled, value, note) values
('ai_tutor', true, '{"daily_requests_per_student":40}'::jsonb, 'Live AI tutor (needs AI_PROVIDER secrets; otherwise built-in helper is used)'),
('multiplayer', true, '{}'::jsonb, 'Real-time multiplayer rooms and quick match'),
('mini_games', true, '{}'::jsonb, 'Play section'),
('leaderboard_level', true, '{}'::jsonb, 'Level-wide leaderboards (opt-in per student)')
on conflict (key) do nothing;

commit;
