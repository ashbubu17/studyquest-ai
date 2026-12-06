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
