begin;

create or replace function public.submit_live_game_answer(
    _game_id uuid,
    _question_position integer,
    _selected_option_index integer
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
    target_game public.live_games%rowtype;
    target_player public.live_game_players%rowtype;
    target_question public.live_game_questions%rowtype;
    was_correct boolean;
    awarded_score integer;
    answer_submitted_at timestamptz;
begin
    select game.* into target_game
    from public.live_games game
    where game.id = _game_id
    for update;

    answer_submitted_at := clock_timestamp();
    if not found or target_game.status <> 'running'
        or target_game.phase <> 'question'
        or target_game.current_question_position <> _question_position
        or target_game.question_deadline <= answer_submitted_at then
        raise exception 'This question is no longer accepting answers';
    end if;

    select player.* into target_player
    from public.live_game_players player
    where player.game_id = _game_id
        and player.user_id = (select auth.uid())
        and player.removed_at is null
    for update;
    if not found then
        raise exception 'Join this game before answering';
    end if;

    select question.* into target_question
    from public.live_game_questions question
    where question.game_id = _game_id and question.position = _question_position;
    if not found or _selected_option_index < 0
        or _selected_option_index >= pg_catalog.cardinality(target_question.options) then
        raise exception 'Choose one of the available answers';
    end if;
    if exists (
        select 1 from public.live_game_answers answer
        where answer.player_id = target_player.id and answer.question_id = target_question.id
    ) then
        raise exception 'You have already answered this question';
    end if;

    was_correct := _selected_option_index = target_question.correct_option_index;
    awarded_score := case
        when not was_correct then 0
        when target_game.speed_bonus_enabled then
            1000 + greatest(
                0,
                pg_catalog.floor(
                    500 * greatest(
                        0::numeric,
                        1 - extract(epoch from (answer_submitted_at - target_game.question_started_at))
                            / target_game.timer_seconds
                    )
                )::integer
            )
        else 1000
    end;

    insert into public.live_game_answers (
        game_id, player_id, question_id, selected_option_index, is_correct, score_awarded
    ) values (
        _game_id, target_player.id, target_question.id, _selected_option_index, was_correct, awarded_score
    );

    if exists (
        select 1 from public.live_game_players player
        where player.game_id = _game_id and player.removed_at is null
    ) and not exists (
        select 1
        from public.live_game_players player
        where player.game_id = _game_id
            and player.removed_at is null
            and not exists (
                select 1 from public.live_game_answers answer
                where answer.game_id = _game_id
                    and answer.player_id = player.id
                    and answer.question_id = target_question.id
            )
    ) then
        update public.live_game_players player
        set score = player.score + coalesce((
                select answer.score_awarded
                from public.live_game_answers answer
                where answer.player_id = player.id
                    and answer.game_id = _game_id
                    and answer.question_id = target_question.id
                    and answer.is_correct
            ), 0),
            current_streak = case when exists (
                select 1
                from public.live_game_answers answer
                where answer.player_id = player.id
                    and answer.game_id = _game_id
                    and answer.question_id = target_question.id
                    and answer.is_correct
            ) then player.current_streak + 1 else 0 end
        where player.game_id = _game_id and player.removed_at is null;

        update public.live_games game
        set phase = 'results',
            question_deadline = null,
            results_deadline = case
                when game.auto_advance then clock_timestamp() + interval '5 seconds'
                else null
            end,
            updated_at = clock_timestamp()
        where game.id = _game_id;
    else
        update public.live_games game
        set updated_at = clock_timestamp()
        where game.id = _game_id;
    end if;
end;
$$;

notify pgrst, 'reload schema';
commit;
