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
