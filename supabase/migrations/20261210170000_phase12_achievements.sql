begin;

create table if not exists public.achievement_definitions (
    achievement_id text primary key check (achievement_id in (
        'first_quiz',
        'knowledge_seeker',
        'perfect_score',
        'quick_thinker',
        'quiz_creator',
        'team_player',
        'robotics_expert',
        'game_manual_master'
    )),
    title text not null,
    description text not null,
    target_progress integer not null check (target_progress > 0),
    sort_order integer not null unique
);

insert into public.achievement_definitions (
    achievement_id, title, description, target_progress, sort_order
) values
    ('first_quiz', 'First Quiz', 'Complete your first quiz.', 1, 1),
    ('knowledge_seeker', 'Knowledge Seeker', 'Complete 10 different quizzes.', 10, 2),
    ('perfect_score', 'Perfect Score', 'Earn a 100% score on a quiz.', 1, 3),
    ('quick_thinker', 'Quick Thinker', 'Answer a timed live-game question correctly.', 1, 4),
    ('quiz_creator', 'Quiz Creator', 'Publish your first quiz.', 1, 5),
    ('team_player', 'Team Player', 'Answer a question in a completed game using a quiz assigned to your team.', 1, 6),
    ('robotics_expert', 'Robotics Expert', 'Complete an Advanced or Expert quiz for FLL, FTC, or FRC.', 1, 7),
    ('game_manual_master', 'Game Manual Master', 'Score at least 90% on a Game Rules quiz.', 1, 8)
on conflict (achievement_id) do update
set title = excluded.title,
    description = excluded.description,
    target_progress = excluded.target_progress,
    sort_order = excluded.sort_order;

create table if not exists public.user_achievement_progress (
    user_id uuid not null references public.profiles (id) on delete cascade,
    achievement_id text not null references public.achievement_definitions (achievement_id) on delete cascade,
    progress integer not null default 0 check (progress >= 0),
    earned_at timestamptz,
    primary key (user_id, achievement_id),
    check (earned_at is null or progress > 0)
);

create index if not exists user_achievement_progress_earned_idx
    on public.user_achievement_progress (user_id, earned_at desc);

alter table public.achievement_definitions enable row level security;
alter table public.user_achievement_progress enable row level security;
revoke all on public.achievement_definitions, public.user_achievement_progress from public, anon, authenticated;

create or replace function public.record_achievement_progress(
    _user_id uuid,
    _achievement_id text,
    _progress_delta integer,
    _occurred_at timestamptz
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
    target_value integer;
    updated_progress integer;
begin
    if _user_id is null or _progress_delta is null or _progress_delta < 1 then
        raise exception 'Achievement progress must include a user and a positive increment';
    end if;
    if not exists (
        select 1
        from auth.users account
        where account.id = _user_id
            and not account.is_anonymous
    ) then
        return;
    end if;

    select definition.target_progress
    into target_value
    from public.achievement_definitions definition
    where definition.achievement_id = _achievement_id;
    if not found then
        raise exception 'Unknown achievement';
    end if;

    insert into public.user_achievement_progress as stored_progress (user_id, achievement_id, progress)
    values (_user_id, _achievement_id, least(target_value, _progress_delta))
    on conflict (user_id, achievement_id) do update
    set progress = least(target_value, stored_progress.progress + excluded.progress)
    returning progress into updated_progress;

    if updated_progress >= target_value then
        update public.user_achievement_progress
        set earned_at = coalesce(earned_at, _occurred_at, statement_timestamp())
        where user_id = _user_id
            and achievement_id = _achievement_id;
    end if;
end;
$$;

create or replace function public.track_quiz_achievement_progress()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
    selected_quiz public.quizzes%rowtype;
begin
    if old.finished_at is not null or new.finished_at is null or new.score is null then
        return new;
    end if;

    perform 1
    from public.profiles profile
    where profile.id = new.user_id
    for update;

    perform public.record_achievement_progress(new.user_id, 'first_quiz', 1, new.finished_at);

    if not exists (
        select 1
        from public.quiz_attempts attempt
        where attempt.user_id = new.user_id
            and attempt.quiz_id = new.quiz_id
            and attempt.id <> new.id
            and attempt.finished_at is not null
    ) then
        perform public.record_achievement_progress(new.user_id, 'knowledge_seeker', 1, new.finished_at);
    end if;

    if new.score = 100 then
        perform public.record_achievement_progress(new.user_id, 'perfect_score', 1, new.finished_at);
    end if;

    select quiz.* into selected_quiz
    from public.quizzes quiz
    where quiz.id = new.quiz_id;
    if not found then
        return new;
    end if;

    if selected_quiz.difficulty in ('Advanced', 'Expert')
        and selected_quiz.program in ('FLL', 'FTC', 'FRC') then
        perform public.record_achievement_progress(new.user_id, 'robotics_expert', 1, new.finished_at);
    end if;
    if selected_quiz.category = 'Game Rules' and new.score >= 90 then
        perform public.record_achievement_progress(new.user_id, 'game_manual_master', 1, new.finished_at);
    end if;

    return new;
end;
$$;

create or replace function public.track_quiz_creator_achievement()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
    if new.status <> 'published' then
        return new;
    end if;
    if tg_op = 'UPDATE' then
        if old.status = 'published' then
            return new;
        end if;
    end if;

    perform public.record_achievement_progress(new.created_by, 'quiz_creator', 1, new.updated_at);
    return new;
end;
$$;

create or replace function public.track_live_game_achievement_progress()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
    player_user_id uuid;
begin
    if not new.is_correct then
        return new;
    end if;

    select player.user_id into player_user_id
    from public.live_game_players player
    where player.id = new.player_id;
    if found then
        perform public.record_achievement_progress(player_user_id, 'quick_thinker', 1, new.answered_at);
    end if;
    return new;
end;
$$;

create or replace function public.track_team_game_achievement()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
    participant record;
begin
    if old.status = 'completed' or new.status <> 'completed' then
        return new;
    end if;

    for participant in
        select distinct player.user_id
        from public.live_game_players player
        join public.live_game_answers answer
            on answer.game_id = player.game_id
            and answer.player_id = player.id
        join public.team_members member on member.user_id = player.user_id
        join public.team_quiz_assignments assignment
            on assignment.team_id = member.team_id
            and assignment.quiz_id = new.quiz_id
        where player.game_id = new.id
            and member.joined_at <= new.created_at
            and assignment.assigned_at <= new.created_at
    loop
        perform public.record_achievement_progress(participant.user_id, 'team_player', 1, new.finished_at);
    end loop;

    return new;
end;
$$;

revoke all on function public.record_achievement_progress(uuid, text, integer, timestamptz) from public, anon, authenticated;
revoke all on function public.track_quiz_achievement_progress() from public, anon, authenticated;
revoke all on function public.track_quiz_creator_achievement() from public, anon, authenticated;
revoke all on function public.track_live_game_achievement_progress() from public, anon, authenticated;
revoke all on function public.track_team_game_achievement() from public, anon, authenticated;

do $$
declare
    activity record;
begin
    for activity in
        with unique_completions as (
            select attempt.user_id, attempt.quiz_id, min(attempt.finished_at) as first_completed_at
            from public.quiz_attempts attempt
            where attempt.finished_at is not null
            group by attempt.user_id, attempt.quiz_id
        ),
        ordered_completions as (
            select
                completion.user_id,
                completion.first_completed_at,
                pg_catalog.row_number() over (
                    partition by completion.user_id
                    order by completion.first_completed_at, completion.quiz_id
                ) as completion_number,
                pg_catalog.count(*) over (partition by completion.user_id) as completion_count
            from unique_completions completion
        )
        select
            completion.user_id,
            pg_catalog.min(completion.first_completed_at) as first_completed_at,
            pg_catalog.max(completion.completion_count)::integer as completion_count,
            pg_catalog.max(completion.first_completed_at)
                filter (where completion.completion_number = 10) as tenth_quiz_at
        from ordered_completions completion
        group by completion.user_id
    loop
        perform public.record_achievement_progress(activity.user_id, 'first_quiz', 1, activity.first_completed_at);
        insert into public.user_achievement_progress as stored_progress (
            user_id, achievement_id, progress, earned_at
        ) values (
            activity.user_id,
            'knowledge_seeker',
            least(activity.completion_count, 10),
            case when activity.completion_count >= 10 then activity.tenth_quiz_at else null end
        )
        on conflict (user_id, achievement_id) do update
        set progress = greatest(
                stored_progress.progress,
                excluded.progress
            ),
            earned_at = coalesce(
                stored_progress.earned_at,
                excluded.earned_at
            );
    end loop;

    for activity in
        select attempt.user_id, min(attempt.finished_at) as occurred_at
        from public.quiz_attempts attempt
        where attempt.finished_at is not null
            and attempt.score = 100
        group by attempt.user_id
    loop
        perform public.record_achievement_progress(activity.user_id, 'perfect_score', 1, activity.occurred_at);
    end loop;

    for activity in
        select attempt.user_id, min(attempt.finished_at) as occurred_at
        from public.quiz_attempts attempt
        join public.quizzes quiz on quiz.id = attempt.quiz_id
        where attempt.finished_at is not null
            and quiz.difficulty in ('Advanced', 'Expert')
            and quiz.program in ('FLL', 'FTC', 'FRC')
            and quiz.updated_at <= attempt.finished_at
        group by attempt.user_id
    loop
        perform public.record_achievement_progress(activity.user_id, 'robotics_expert', 1, activity.occurred_at);
    end loop;

    for activity in
        select attempt.user_id, min(attempt.finished_at) as occurred_at
        from public.quiz_attempts attempt
        join public.quizzes quiz on quiz.id = attempt.quiz_id
        where attempt.finished_at is not null
            and attempt.score >= 90
            and quiz.category = 'Game Rules'
            and quiz.updated_at <= attempt.finished_at
        group by attempt.user_id
    loop
        perform public.record_achievement_progress(activity.user_id, 'game_manual_master', 1, activity.occurred_at);
    end loop;

    for activity in
        select player.user_id, min(answer.answered_at) as occurred_at
        from public.live_game_answers answer
        join public.live_game_players player on player.id = answer.player_id
        where answer.is_correct
        group by player.user_id
    loop
        perform public.record_achievement_progress(activity.user_id, 'quick_thinker', 1, activity.occurred_at);
    end loop;

    for activity in
        select quiz.created_by as user_id, min(quiz.updated_at) as occurred_at
        from public.quizzes quiz
        where quiz.status = 'published'
        group by quiz.created_by
    loop
        perform public.record_achievement_progress(activity.user_id, 'quiz_creator', 1, activity.occurred_at);
    end loop;

    for activity in
        select player.user_id, min(game.finished_at) as occurred_at
        from public.live_games game
        join public.live_game_players player on player.game_id = game.id
        join public.live_game_answers answer
            on answer.game_id = game.id
            and answer.player_id = player.id
        join public.team_members member on member.user_id = player.user_id
        join public.team_quiz_assignments assignment
            on assignment.team_id = member.team_id
            and assignment.quiz_id = game.quiz_id
        where game.status = 'completed'
            and game.finished_at is not null
            and member.joined_at <= game.created_at
            and assignment.assigned_at <= game.created_at
        group by player.user_id
    loop
        perform public.record_achievement_progress(activity.user_id, 'team_player', 1, activity.occurred_at);
    end loop;
end;
$$;

create or replace function public.get_my_achievement_progress()
returns table (
    achievement_id text,
    title text,
    description text,
    target_progress integer,
    progress integer,
    earned_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
    if (select auth.uid()) is null
        or coalesce((
            select account.is_anonymous
            from auth.users account
            where account.id = (select auth.uid())
        ), true) then
        raise exception 'Sign in with a registered account to view achievements';
    end if;

    return query
    select definition.achievement_id,
        definition.title,
        definition.description,
        definition.target_progress,
        coalesce(progress.progress, 0),
        progress.earned_at
    from public.achievement_definitions definition
    left join public.user_achievement_progress progress
        on progress.achievement_id = definition.achievement_id
        and progress.user_id = (select auth.uid())
    order by definition.sort_order;
end;
$$;

create or replace function public.get_public_profile_achievements(_username text)
returns table (
    achievement_id text,
    title text,
    description text,
    target_progress integer,
    progress integer,
    earned_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
    select definition.achievement_id,
        definition.title,
        definition.description,
        definition.target_progress,
        progress.progress,
        progress.earned_at
    from public.profiles profile
    join auth.users account
        on account.id = profile.id
        and not account.is_anonymous
    join public.user_achievement_progress progress
        on progress.user_id = profile.id
        and progress.earned_at is not null
    join public.achievement_definitions definition
        on definition.achievement_id = progress.achievement_id
    where profile.username = pg_catalog.lower(pg_catalog.btrim(_username))
        and profile.profile_visibility = 'public'
        and profile.public_leaderboard_opt_in
    order by definition.sort_order;
$$;

drop trigger if exists award_achievements_after_quiz_completion on public.quiz_attempts;
create trigger award_achievements_after_quiz_completion
    after update of finished_at on public.quiz_attempts
    for each row
    when (old.finished_at is null and new.finished_at is not null)
    execute function public.track_quiz_achievement_progress();

drop trigger if exists award_achievement_after_quiz_publish on public.quizzes;
create trigger award_achievement_after_quiz_publish
    after insert or update of status on public.quizzes
    for each row
    execute function public.track_quiz_creator_achievement();

drop trigger if exists award_quick_thinker_after_live_answer on public.live_game_answers;
create trigger award_quick_thinker_after_live_answer
    after insert on public.live_game_answers
    for each row
    when (new.is_correct)
    execute function public.track_live_game_achievement_progress();

drop trigger if exists award_team_player_after_game_completion on public.live_games;
create trigger award_team_player_after_game_completion
    after update of status on public.live_games
    for each row
    when (old.status is distinct from new.status and new.status = 'completed')
    execute function public.track_team_game_achievement();

revoke all on function public.get_my_achievement_progress() from public, anon, authenticated;
revoke all on function public.get_public_profile_achievements(text) from public, anon, authenticated;
grant execute on function public.get_my_achievement_progress() to authenticated;
grant execute on function public.get_public_profile_achievements(text) to anon, authenticated;

notify pgrst, 'reload schema';
commit;
