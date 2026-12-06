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
