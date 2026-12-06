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
