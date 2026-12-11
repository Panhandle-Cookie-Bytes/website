begin;

alter table public.profiles
    add column if not exists public_stats_opt_in boolean not null default false,
    add column if not exists public_team_affiliations_opt_in boolean not null default false;

grant update (public_stats_opt_in, public_team_affiliations_opt_in) on public.profiles to authenticated;

create or replace function public.get_my_profile_privacy_preferences()
returns table (
    public_stats_opt_in boolean,
    public_team_affiliations_opt_in boolean
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
    if (select auth.uid()) is null then
        raise exception 'Sign in to load your profile privacy settings';
    end if;
    if not exists (
        select 1 from public.profiles profile
        where profile.id = (select auth.uid())
    ) then
        raise exception 'Your profile privacy settings could not be found';
    end if;

    return query
    select profile.public_stats_opt_in, profile.public_team_affiliations_opt_in
    from public.profiles profile
    where profile.id = (select auth.uid());
end;
$$;

create or replace function public.get_public_profile(_username text)
returns table (
    username text,
    display_name text,
    avatar_url text,
    bio text,
    preferred_program text,
    created_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
    select profile.username,
        profile.display_name,
        profile.avatar_url,
        profile.bio,
        profile.preferred_program,
        profile.created_at
    from public.profiles profile
    join auth.users account
        on account.id = profile.id
        and not account.is_anonymous
    where profile.username = pg_catalog.lower(pg_catalog.btrim(_username))
        and profile.profile_visibility = 'public';
$$;

create or replace function public.get_public_profile_stats(_username text)
returns table (
    public_completed_attempts bigint,
    unique_public_quizzes_completed bigint,
    average_public_score numeric,
    public_correct_answers bigint,
    public_quizzes_created bigint
)
language sql
stable
security definer
set search_path = ''
as $$
    select
        (
            select pg_catalog.count(*)::bigint
            from public.quiz_attempts attempt
            join public.quizzes quiz on quiz.id = attempt.quiz_id
            where attempt.user_id = profile.id
                and attempt.finished_at is not null
                and attempt.score is not null
                and quiz.status = 'published'
                and quiz.visibility = 'public'
        ),
        (
            select pg_catalog.count(distinct attempt.quiz_id)::bigint
            from public.quiz_attempts attempt
            join public.quizzes quiz on quiz.id = attempt.quiz_id
            where attempt.user_id = profile.id
                and attempt.finished_at is not null
                and attempt.score is not null
                and quiz.status = 'published'
                and quiz.visibility = 'public'
        ),
        (
            select pg_catalog.avg(attempt.score)::numeric
            from public.quiz_attempts attempt
            join public.quizzes quiz on quiz.id = attempt.quiz_id
            where attempt.user_id = profile.id
                and attempt.finished_at is not null
                and attempt.score is not null
                and quiz.status = 'published'
                and quiz.visibility = 'public'
        ),
        (
            select coalesce(pg_catalog.sum(attempt.correct_count), 0)::bigint
            from public.quiz_attempts attempt
            join public.quizzes quiz on quiz.id = attempt.quiz_id
            where attempt.user_id = profile.id
                and attempt.finished_at is not null
                and attempt.score is not null
                and quiz.status = 'published'
                and quiz.visibility = 'public'
        ),
        (
            select pg_catalog.count(*)::bigint
            from public.quizzes quiz
            where quiz.created_by = profile.id
                and quiz.status = 'published'
                and quiz.visibility = 'public'
        )
    from public.profiles profile
    join auth.users account
        on account.id = profile.id
        and not account.is_anonymous
    where profile.username = pg_catalog.lower(pg_catalog.btrim(_username))
        and profile.profile_visibility = 'public'
        and profile.public_stats_opt_in;
$$;

create or replace function public.get_public_profile_teams(_username text)
returns table (
    team_name text,
    team_number text,
    program text
)
language sql
stable
security definer
set search_path = ''
as $$
    select team.name, team.team_number, team.program
    from public.profiles profile
    join auth.users account
        on account.id = profile.id
        and not account.is_anonymous
    join public.team_members member on member.user_id = profile.id
    join public.teams team
        on team.id = member.team_id
        and team.visibility = 'public'
    where profile.username = pg_catalog.lower(pg_catalog.btrim(_username))
        and profile.profile_visibility = 'public'
        and profile.public_team_affiliations_opt_in
    order by team.name, team.team_number;
$$;

create or replace function public.get_public_profile_activity(
    _username text,
    _limit integer default 8
)
returns table (
    quiz_id uuid,
    quiz_title text,
    program text,
    score integer,
    occurred_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
    if _limit is null or _limit not between 1 and 20 then
        raise exception 'Choose between 1 and 20 recent activities';
    end if;

    return query
    select quiz.id,
        quiz.title,
        quiz.program,
        attempt.score,
        attempt.finished_at
    from public.profiles profile
    join auth.users account
        on account.id = profile.id
        and not account.is_anonymous
    join public.quiz_attempts attempt
        on attempt.user_id = profile.id
        and attempt.finished_at is not null
        and attempt.score is not null
    join public.quizzes quiz
        on quiz.id = attempt.quiz_id
        and quiz.status = 'published'
        and quiz.visibility = 'public'
    where profile.username = pg_catalog.lower(pg_catalog.btrim(_username))
        and profile.profile_visibility = 'public'
        and profile.public_stats_opt_in
    order by attempt.finished_at desc, attempt.id desc
    limit _limit;
end;
$$;

revoke all on function public.get_my_profile_privacy_preferences() from public, anon, authenticated;
revoke all on function public.get_public_profile(text) from public, anon, authenticated;
revoke all on function public.get_public_profile_stats(text) from public, anon, authenticated;
revoke all on function public.get_public_profile_teams(text) from public, anon, authenticated;
revoke all on function public.get_public_profile_activity(text, integer) from public, anon, authenticated;

grant execute on function public.get_my_profile_privacy_preferences() to authenticated;
grant execute on function public.get_public_profile(text) to anon, authenticated;
grant execute on function public.get_public_profile_stats(text) to anon, authenticated;
grant execute on function public.get_public_profile_teams(text) to anon, authenticated;
grant execute on function public.get_public_profile_activity(text, integer) to anon, authenticated;

notify pgrst, 'reload schema';
commit;
