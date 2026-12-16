begin;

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

notify pgrst, 'reload schema';
commit;
