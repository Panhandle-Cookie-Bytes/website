begin;

alter table public.live_games
    drop constraint if exists live_games_phase_check,
    add constraint live_games_phase_check
        check (phase in ('question', 'results', 'leaderboard'));

drop function public.get_live_game_snapshot(uuid);
create function public.get_live_game_snapshot(_game_id uuid)
returns table (
    game_id uuid,
    quiz_id uuid,
    quiz_title text,
    host_display_name text,
    is_host boolean,
    join_code text,
    status text,
    current_question_position integer,
    question_count integer,
    question_prompt text,
    question_options text[],
    question_started_at timestamptz,
    question_deadline timestamptz,
    player_id uuid,
    player_display_name text,
    player_score integer,
    player_streak integer,
    is_current_user boolean,
    has_answered_current_question boolean,
    own_selected_option_index integer,
    phase text,
    timer_seconds integer,
    auto_advance boolean,
    speed_bonus_enabled boolean,
    results_deadline timestamptz,
    answer_counts integer[],
    correct_option_index integer,
    your_answer_correct boolean,
    server_now timestamptz,
    own_selected_option_indices integer[],
    question_type text,
    correct_option_indices integer[],
    question_point_value integer
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
    if (select auth.uid()) is null or not public.is_live_game_member(_game_id) then
        raise exception 'This game is unavailable to your account';
    end if;

    return query
    select
        game.id,
        game.quiz_id,
        quiz.title,
        host_profile.display_name,
        secret.host_user_id = (select auth.uid()),
        case when secret.host_user_id = (select auth.uid()) then secret.join_code else null end,
        game.status,
        game.current_question_position,
        (select pg_catalog.count(*)::integer
            from public.live_game_questions count_question
            where count_question.game_id = game.id),
        question.prompt,
        question.options,
        game.question_started_at,
        game.question_deadline,
        player.id,
        player.display_name,
        player.score,
        player.current_streak,
        coalesce(player.user_id = (select auth.uid()), false),
        answer.player_id is not null,
        case
            when player.user_id = (select auth.uid())
                and (game.phase in ('results', 'leaderboard') or game.status = 'completed')
                then answer.selected_option_index
            else null
        end,
        game.phase,
        game.timer_seconds,
        game.auto_advance,
        game.speed_bonus_enabled,
        game.results_deadline,
        case when game.phase in ('results', 'leaderboard') or game.status = 'completed' then
            array(
                select (
                    select pg_catalog.count(*)::integer
                    from public.live_game_answers choice_answer
                    join public.live_game_players active_player
                        on active_player.id = choice_answer.player_id
                        and active_player.removed_at is null
                    where choice_answer.game_id = game.id
                        and choice_answer.question_id = question.id
                        and choice_index.option_index = any(choice_answer.selected_option_indices)
                )
                from pg_catalog.generate_series(0, pg_catalog.cardinality(question.options) - 1)
                    as choice_index(option_index)
                order by choice_index.option_index
            )
        else null end,
        case when game.phase in ('results', 'leaderboard') or game.status = 'completed'
            then question.correct_option_index else null end,
        case when (game.phase in ('results', 'leaderboard') or game.status = 'completed')
                and answer.player_id is not null
            then answer.is_correct else null end,
        statement_timestamp(),
        case
            when player.user_id = (select auth.uid())
                and (game.phase in ('results', 'leaderboard') or game.status = 'completed')
                then answer.selected_option_indices
            else null
        end,
        question.question_type,
        case when game.phase in ('results', 'leaderboard') or game.status = 'completed'
            then question.correct_option_indices else null end,
        question.point_value
    from public.live_games game
    join public.quizzes quiz on quiz.id = game.quiz_id
    join public.live_game_secrets secret on secret.game_id = game.id
    join public.profiles host_profile on host_profile.id = secret.host_user_id
    left join public.live_game_questions question
        on question.game_id = game.id
        and question.position = game.current_question_position
    left join public.live_game_players player
        on player.game_id = game.id
        and player.removed_at is null
    left join public.live_game_answers answer
        on answer.game_id = game.id
        and answer.player_id = player.id
        and answer.question_id = question.id
    where game.id = _game_id
    order by player.score desc nulls last, player.joined_at asc;
end;
$$;

create or replace function public.advance_live_game(
    _game_id uuid,
    _expected_question_position integer,
    _expired_only boolean default false
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
    target_game public.live_games%rowtype;
    next_position integer;
    is_host boolean;
    next_question_started_at timestamptz;
begin
    select game.* into target_game
    from public.live_games game
    where game.id = _game_id
    for update;
    if not found or target_game.status <> 'running'
        or target_game.current_question_position <> _expected_question_position then
        return false;
    end if;

    select secret.host_user_id = (select auth.uid()) into is_host
    from public.live_game_secrets secret
    where secret.game_id = _game_id;

    if target_game.phase = 'question' then
        if _expired_only then
            if target_game.question_deadline is null
                or target_game.question_deadline > clock_timestamp() then
                return false;
            end if;
            if not coalesce(is_host, false) and not exists (
                select 1 from public.live_game_players player
                where player.game_id = _game_id
                    and player.user_id = (select auth.uid())
                    and player.removed_at is null
            ) then
                raise exception 'Only a player or the host can advance this game';
            end if;
        elsif not coalesce(is_host, false) then
            raise exception 'Only the host can reveal question results';
        end if;

        update public.live_game_players player
        set score = player.score + coalesce((
                select answer.score_awarded
                from public.live_game_answers answer
                where answer.player_id = player.id
                    and answer.game_id = _game_id
                    and answer.question_id = question.id
                    and answer.is_correct
            ), 0),
            current_streak = case when exists (
                select 1
                from public.live_game_answers answer
                where answer.player_id = player.id
                    and answer.game_id = _game_id
                    and answer.question_id = question.id
                    and answer.is_correct
            ) then player.current_streak + 1 else 0 end
        from public.live_game_questions question
        where player.game_id = _game_id
            and question.game_id = _game_id
            and question.position = _expected_question_position
            and player.removed_at is null;

        update public.live_games
        set phase = 'results',
            question_deadline = null,
            results_deadline = case when auto_advance then clock_timestamp() + interval '5 seconds' else null end,
            updated_at = now()
        where id = _game_id;
        return true;
    end if;

    if target_game.phase = 'results' then
        if _expired_only then
            if not target_game.auto_advance or target_game.results_deadline is null
                or target_game.results_deadline > clock_timestamp() then
                return false;
            end if;
            if not coalesce(is_host, false) and not exists (
                select 1 from public.live_game_players player
                where player.game_id = _game_id
                    and player.user_id = (select auth.uid())
                    and player.removed_at is null
            ) then
                raise exception 'Only a player or the host can continue this game';
            end if;
        elsif not coalesce(is_host, false) then
            raise exception 'Only the host can show the leaderboard';
        end if;

        select pg_catalog.max(question.position) into next_position
        from public.live_game_questions question
        where question.game_id = _game_id;

        if _expected_question_position >= next_position then
            update public.live_games
            set status = 'completed',
                phase = 'results',
                finished_at = now(),
                question_deadline = null,
                results_deadline = null,
                updated_at = now()
            where id = _game_id;
            return true;
        end if;

        update public.live_games
        set phase = 'leaderboard',
            results_deadline = case when auto_advance then clock_timestamp() + interval '5 seconds' else null end,
            updated_at = now()
        where id = _game_id;
        return true;
    end if;

    if _expired_only then
        if not target_game.auto_advance or target_game.results_deadline is null
            or target_game.results_deadline > clock_timestamp() then
            return false;
        end if;
        if not coalesce(is_host, false) and not exists (
            select 1 from public.live_game_players player
            where player.game_id = _game_id
                and player.user_id = (select auth.uid())
                and player.removed_at is null
        ) then
            raise exception 'Only a player or the host can continue this game';
        end if;
    elsif not coalesce(is_host, false) then
        raise exception 'Only the host can start the next question';
    end if;

    select pg_catalog.max(question.position) into next_position
    from public.live_game_questions question
    where question.game_id = _game_id;

    if _expected_question_position >= next_position then
        update public.live_games
        set status = 'completed',
            phase = 'results',
            finished_at = now(),
            question_deadline = null,
            results_deadline = null,
            updated_at = now()
        where id = _game_id;
    else
        next_question_started_at := clock_timestamp();
        update public.live_games
        set phase = 'question',
            current_question_position = _expected_question_position + 1,
            question_started_at = next_question_started_at,
            question_deadline = next_question_started_at + pg_catalog.make_interval(secs => timer_seconds),
            results_deadline = null,
            updated_at = now()
        where id = _game_id;
    end if;

    return true;
end;
$$;

create or replace function public.get_live_game_my_question_score(
    _game_id uuid,
    _question_position integer
)
returns integer
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
    awarded_points integer;
begin
    if not exists (
        select 1
        from public.live_game_players player
        join public.live_games game on game.id = player.game_id
        where player.game_id = _game_id
            and player.user_id = (select auth.uid())
            and player.removed_at is null
            and game.current_question_position = _question_position
            and (game.phase in ('results', 'leaderboard') or game.status = 'completed')
    ) then
        raise exception 'Question results are not available to your account';
    end if;
    select answer.score_awarded
    into awarded_points
    from public.live_game_answers answer
    join public.live_game_players player on player.id = answer.player_id
    join public.live_game_questions question on question.id = answer.question_id
    where answer.game_id = _game_id
        and player.user_id = (select auth.uid())
        and player.removed_at is null
        and question.position = _question_position;
    return awarded_points;
end;
$$;

revoke all on function public.get_live_game_snapshot(uuid) from public, anon, authenticated;
revoke all on function public.advance_live_game(uuid, integer, boolean) from public, anon, authenticated;
revoke all on function public.get_live_game_my_question_score(uuid, integer) from public, anon, authenticated;
grant execute on function public.get_live_game_snapshot(uuid) to authenticated;
grant execute on function public.advance_live_game(uuid, integer, boolean) to authenticated;
grant execute on function public.get_live_game_my_question_score(uuid, integer) to authenticated;

notify pgrst, 'reload schema';
commit;
