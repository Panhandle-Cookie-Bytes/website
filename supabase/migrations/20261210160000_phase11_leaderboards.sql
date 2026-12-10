begin;

alter table public.profiles
    add column if not exists public_leaderboard_opt_in boolean not null default false;

grant update (public_leaderboard_opt_in) on public.profiles to authenticated;

create or replace function public.get_my_public_leaderboard_opt_in()
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
    selected_opt_in boolean;
begin
    if (select auth.uid()) is null then
        raise exception 'Sign in to load your leaderboard privacy setting';
    end if;

    select profile.public_leaderboard_opt_in
    into selected_opt_in
    from public.profiles profile
    where profile.id = (select auth.uid());
    if not found then
        raise exception 'Your profile could not be found';
    end if;
    return selected_opt_in;
end;
$$;

create or replace function public.get_public_player_leaderboard(
    _metric text default 'top_scores',
    _period text default 'all_time'
)
returns table (
    rank bigint,
    display_name text,
    avatar_path text,
    metric_value numeric,
    best_score integer,
    completed_count bigint,
    correct_answers bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
    if _metric is null or _metric not in ('top_scores', 'most_correct', 'most_completed') then
        raise exception 'Choose a valid global leaderboard';
    end if;
    if _period is null or _period not in ('all_time', 'this_month', 'this_week') then
        raise exception 'Choose all time, this month, or this week';
    end if;

    return query
    with player_totals as (
        select
            profile.id,
            profile.display_name,
            case when profile.profile_visibility = 'public' then profile.avatar_url else null end as avatar_path,
            pg_catalog.max(attempt.score)::integer as best_score,
            pg_catalog.count(attempt.id)::bigint as completed_count,
            coalesce(pg_catalog.sum(attempt.correct_count), 0)::bigint as correct_answers
        from public.quiz_attempts attempt
        join public.profiles profile on profile.id = attempt.user_id
        join auth.users account on account.id = profile.id and not account.is_anonymous
        where attempt.finished_at is not null
            and attempt.score is not null
            and profile.public_leaderboard_opt_in
            and (
                _period = 'all_time'
                or (_period = 'this_month' and attempt.finished_at >= pg_catalog.date_trunc('month', statement_timestamp()))
                or (_period = 'this_week' and attempt.finished_at >= pg_catalog.date_trunc('week', statement_timestamp()))
            )
        group by profile.id, profile.display_name, profile.avatar_url, profile.profile_visibility
    ),
    ranked_players as (
        select
            player_totals.*,
            case _metric
                when 'top_scores' then player_totals.best_score::numeric
                when 'most_correct' then player_totals.correct_answers::numeric
                else player_totals.completed_count::numeric
            end as metric_value
        from player_totals
    )
    select
        pg_catalog.row_number() over (
            order by ranked_players.metric_value desc,
                ranked_players.best_score desc nulls last,
                ranked_players.completed_count desc,
                ranked_players.display_name
        ),
        ranked_players.display_name,
        ranked_players.avatar_path,
        ranked_players.metric_value,
        ranked_players.best_score,
        ranked_players.completed_count,
        ranked_players.correct_answers
    from ranked_players
    order by ranked_players.metric_value desc,
        ranked_players.best_score desc nulls last,
        ranked_players.completed_count desc,
        ranked_players.display_name
    limit 25;
end;
$$;

create or replace function public.get_public_team_leaderboard(
    _metric text default 'average_score',
    _period text default 'all_time'
)
returns table (
    rank bigint,
    team_name text,
    team_number text,
    program text,
    metric_value numeric,
    completed_count bigint,
    participant_count integer
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
    if _metric is null or _metric not in ('average_score', 'most_completed') then
        raise exception 'Choose a valid team competition ranking';
    end if;
    if _period is null or _period not in ('all_time', 'this_month', 'this_week') then
        raise exception 'Choose all time, this month, or this week';
    end if;

    return query
    with member_totals as (
        select
            team.id as team_id,
            team.name as team_name,
            team.team_number,
            team.program,
            member.user_id,
            pg_catalog.avg(attempt.score)::numeric as average_score,
            pg_catalog.max(attempt.score)::integer as best_score,
            pg_catalog.count(attempt.id)::bigint as completed_count
        from public.teams team
        join public.team_members member on member.team_id = team.id
        join public.profiles profile
            on profile.id = member.user_id
            and profile.public_leaderboard_opt_in
        join auth.users account
            on account.id = profile.id
            and not account.is_anonymous
        join public.quiz_attempts attempt
            on attempt.user_id = member.user_id
            and attempt.finished_at is not null
            and attempt.score is not null
            and (
                _period = 'all_time'
                or (_period = 'this_month' and attempt.finished_at >= pg_catalog.date_trunc('month', statement_timestamp()))
                or (_period = 'this_week' and attempt.finished_at >= pg_catalog.date_trunc('week', statement_timestamp()))
            )
        join public.quizzes quiz
            on quiz.id = attempt.quiz_id
            and quiz.visibility = 'public'
            and quiz.status = 'published'
        where team.visibility = 'public'
        group by team.id, team.name, team.team_number, team.program, member.user_id
    ),
    team_totals as (
        select
            member_totals.team_id,
            member_totals.team_name,
            member_totals.team_number,
            member_totals.program,
            pg_catalog.avg(member_totals.average_score)::numeric as average_score,
            pg_catalog.max(member_totals.best_score)::integer as best_score,
            pg_catalog.sum(member_totals.completed_count)::bigint as completed_count,
            pg_catalog.count(*)::integer as participant_count
        from member_totals
        group by member_totals.team_id, member_totals.team_name, member_totals.team_number, member_totals.program
        having pg_catalog.count(*) >= 3
    ),
    ranked_teams as (
        select
            team_totals.*,
            case _metric
                when 'average_score' then team_totals.average_score
                else team_totals.completed_count::numeric
            end as metric_value
        from team_totals
    )
    select
        pg_catalog.row_number() over (
            order by ranked_teams.metric_value desc,
                ranked_teams.completed_count desc,
                ranked_teams.team_name
        ),
        ranked_teams.team_name,
        ranked_teams.team_number,
        ranked_teams.program,
        ranked_teams.metric_value,
        ranked_teams.completed_count,
        ranked_teams.participant_count
    from ranked_teams
    order by ranked_teams.metric_value desc,
        ranked_teams.completed_count desc,
        ranked_teams.team_name
    limit 25;
end;
$$;

create or replace function public.get_team_rankings(
    _team_id uuid,
    _metric text default 'highest_scores',
    _period text default 'all_time'
)
returns table (
    rank bigint,
    display_name text,
    avatar_path text,
    metric_value numeric,
    best_score integer,
    completed_count bigint,
    correct_answers bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
    if not public.is_team_member(_team_id) then
        raise exception 'Only team members can view this leaderboard';
    end if;
    if _metric is null or _metric not in ('highest_scores', 'most_completed') then
        raise exception 'Choose a valid team member ranking';
    end if;
    if _period is null or _period not in ('all_time', 'this_month', 'this_week') then
        raise exception 'Choose all time, this month, or this week';
    end if;

    return query
    with member_totals as (
        select
            member.user_id,
            member.joined_at,
            profile.display_name,
            case when profile.profile_visibility = 'public' then profile.avatar_url else null end as avatar_path,
            pg_catalog.max(attempt.score)::integer as best_score,
            pg_catalog.count(attempt.id)::bigint as completed_count,
            coalesce(pg_catalog.sum(attempt.correct_count), 0)::bigint as correct_answers
        from public.team_members member
        join public.profiles profile on profile.id = member.user_id
        left join public.team_quiz_assignments assignment on assignment.team_id = member.team_id
        left join public.quiz_attempts attempt
            on attempt.user_id = member.user_id
            and attempt.quiz_id = assignment.quiz_id
            and attempt.finished_at is not null
            and attempt.score is not null
            and (
                _period = 'all_time'
                or (_period = 'this_month' and attempt.finished_at >= pg_catalog.date_trunc('month', statement_timestamp()))
                or (_period = 'this_week' and attempt.finished_at >= pg_catalog.date_trunc('week', statement_timestamp()))
            )
        where member.team_id = _team_id
        group by member.user_id, member.joined_at, profile.display_name, profile.avatar_url, profile.profile_visibility
    ),
    ranked_members as (
        select
            member_totals.*,
            case _metric
                when 'highest_scores' then member_totals.best_score::numeric
                else member_totals.completed_count::numeric
            end as metric_value
        from member_totals
    )
    select
        pg_catalog.row_number() over (
            order by ranked_members.metric_value desc nulls last,
                ranked_members.completed_count desc,
                ranked_members.joined_at
        ),
        ranked_members.display_name,
        ranked_members.avatar_path,
        ranked_members.metric_value,
        ranked_members.best_score,
        ranked_members.completed_count,
        ranked_members.correct_answers
    from ranked_members
    order by ranked_members.metric_value desc nulls last,
        ranked_members.completed_count desc,
        ranked_members.joined_at
    limit 50;
end;
$$;

create or replace function public.get_public_quiz_leaderboard(
    _quiz_id uuid,
    _period text default 'all_time'
)
returns table (
    rank bigint,
    display_name text,
    avatar_path text,
    best_score integer,
    completed_count bigint,
    correct_answers integer
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
    if _period is null or _period not in ('all_time', 'this_month', 'this_week') then
        raise exception 'Choose all time, this month, or this week';
    end if;
    if not exists (
        select 1
        from public.quizzes quiz
        where quiz.id = _quiz_id
            and quiz.status = 'published'
            and quiz.visibility = 'public'
    ) then
        raise exception 'This public quiz leaderboard is unavailable';
    end if;

    return query
    with ranked_attempts as (
        select
            attempt.user_id,
            attempt.score,
            attempt.correct_count,
            pg_catalog.count(*) over (partition by attempt.user_id)::bigint as completed_count,
            pg_catalog.row_number() over (
                partition by attempt.user_id
                order by attempt.score desc, attempt.finished_at desc
            ) as attempt_rank
        from public.quiz_attempts attempt
        where attempt.quiz_id = _quiz_id
            and attempt.finished_at is not null
            and attempt.score is not null
            and (
                _period = 'all_time'
                or (_period = 'this_month' and attempt.finished_at >= pg_catalog.date_trunc('month', statement_timestamp()))
                or (_period = 'this_week' and attempt.finished_at >= pg_catalog.date_trunc('week', statement_timestamp()))
            )
    ),
    quiz_players as (
        select
            profile.display_name,
            case when profile.profile_visibility = 'public' then profile.avatar_url else null end as avatar_path,
            ranked_attempts.score::integer as best_score,
            ranked_attempts.completed_count,
            coalesce(ranked_attempts.correct_count, 0)::integer as correct_answers
        from ranked_attempts
        join public.profiles profile
            on profile.id = ranked_attempts.user_id
            and profile.public_leaderboard_opt_in
        join auth.users account
            on account.id = profile.id
            and not account.is_anonymous
        where ranked_attempts.attempt_rank = 1
    )
    select
        pg_catalog.row_number() over (
            order by quiz_players.best_score desc,
                quiz_players.completed_count desc,
                quiz_players.display_name
        ),
        quiz_players.display_name,
        quiz_players.avatar_path,
        quiz_players.best_score,
        quiz_players.completed_count,
        quiz_players.correct_answers
    from quiz_players
    order by quiz_players.best_score desc,
        quiz_players.completed_count desc,
        quiz_players.display_name
    limit 25;
end;
$$;

revoke all on function public.get_public_player_leaderboard(text, text) from public, anon, authenticated;
revoke all on function public.get_public_team_leaderboard(text, text) from public, anon, authenticated;
revoke all on function public.get_team_rankings(uuid, text, text) from public, anon, authenticated;
revoke all on function public.get_public_quiz_leaderboard(uuid, text) from public, anon, authenticated;
revoke all on function public.get_my_public_leaderboard_opt_in() from public, anon, authenticated;
grant execute on function public.get_public_player_leaderboard(text, text) to anon, authenticated;
grant execute on function public.get_public_team_leaderboard(text, text) to anon, authenticated;
grant execute on function public.get_team_rankings(uuid, text, text) to authenticated;
grant execute on function public.get_public_quiz_leaderboard(uuid, text) to anon, authenticated;
grant execute on function public.get_my_public_leaderboard_opt_in() to authenticated;

notify pgrst, 'reload schema';
commit;
