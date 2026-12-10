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
