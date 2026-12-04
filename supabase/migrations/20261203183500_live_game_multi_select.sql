begin;

alter table public.live_game_questions
    add column question_type text not null default 'multiple_choice',
    add column correct_option_indices integer[] not null default '{}';

update public.live_game_questions question
set correct_option_indices = array[question.correct_option_index];

alter table public.live_game_questions
    add constraint live_game_questions_question_type_check
        check (question_type in ('multiple_choice', 'true_false', 'multiple_select')),
    add constraint live_game_questions_correct_indices_check
        check (pg_catalog.cardinality(correct_option_indices) between 1 and 6);

alter table public.live_game_answers
    add column selected_option_indices integer[];

update public.live_game_answers answer
set selected_option_indices = array[answer.selected_option_index];

alter table public.live_game_answers
    alter column selected_option_index drop not null,
    alter column selected_option_indices set not null,
    add constraint live_game_answers_selected_indices_check
        check (pg_catalog.cardinality(selected_option_indices) between 1 and 6);

create or replace function public.create_live_game(
    _quiz_id uuid,
    _timer_seconds integer default 20,
    _auto_advance boolean default false,
    _speed_bonus_enabled boolean default false
)
returns table (game_id uuid, join_code text)
language plpgsql
security definer
set search_path = ''
as $$
declare
    new_game_id uuid := pg_catalog.gen_random_uuid();
    new_join_code text := public.generate_live_game_join_code();
    question_total integer;
begin
    if (select auth.uid()) is null
        or coalesce((select user_row.is_anonymous from auth.users user_row where user_row.id = (select auth.uid())), true) then
        raise exception 'Sign in with a registered account to host a live game';
    end if;
    if _timer_seconds is null or _timer_seconds not between 5 and 120 then
        raise exception 'Choose a question timer between 5 and 120 seconds';
    end if;
    if not exists (
        select 1 from public.quizzes quiz
        where quiz.id = _quiz_id
            and quiz.status = 'published'
            and public.can_access_quiz(quiz.id)
    ) then
        raise exception 'This published quiz is unavailable to your account';
    end if;

    select pg_catalog.count(*)::integer into question_total
    from public.quiz_questions question
    where question.quiz_id = _quiz_id;
    if question_total < 1 or question_total > 50 then
        raise exception 'Live games require a quiz with 1 to 50 questions';
    end if;
    if exists (
        select 1 from public.quiz_questions question
        where question.quiz_id = _quiz_id
            and question.question_type not in ('multiple_choice', 'true_false', 'multiple_select')
    ) then
        raise exception 'Live games support multiple-choice, select-all-that-apply, and true/false questions';
    end if;

    insert into public.live_games (
        id, quiz_id, timer_seconds, auto_advance, speed_bonus_enabled
    ) values (
        new_game_id, _quiz_id, _timer_seconds, coalesce(_auto_advance, false),
        coalesce(_speed_bonus_enabled, false)
    );

    insert into public.live_game_secrets (game_id, host_user_id, join_code)
    values (new_game_id, (select auth.uid()), new_join_code);

    insert into public.live_game_questions (
        game_id, position, prompt, options, correct_option_index, question_type, correct_option_indices
    )
    select
        new_game_id, question.position, question.prompt, question.options,
        question.correct_option_index, question.question_type, question.correct_option_indices
    from public.quiz_questions question
    where question.quiz_id = _quiz_id
    order by question.position;

    return query select new_game_id, new_join_code;
end;
$$;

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
    correct_option_indices integer[]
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
        (select pg_catalog.count(*)::integer from public.live_game_questions count_question where count_question.game_id = game.id),
        question.prompt,
        question.options,
        game.question_started_at,
        game.question_deadline,
        player.id,
        player.display_name,
        player.score,
        player.current_streak,
        coalesce(player.user_id = (select auth.uid()), false),
        (answer.player_id is not null),
        case when player.user_id = (select auth.uid()) then answer.selected_option_index else null end,
        game.phase,
        game.timer_seconds,
        game.auto_advance,
        game.speed_bonus_enabled,
        game.results_deadline,
        case when game.phase = 'results' or game.status = 'completed' then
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
                from pg_catalog.generate_series(0, pg_catalog.cardinality(question.options) - 1) as choice_index(option_index)
                order by choice_index.option_index
            )
        else null end,
        case when game.phase = 'results' or game.status = 'completed'
            then question.correct_option_index else null end,
        case when (game.phase = 'results' or game.status = 'completed')
                and answer.player_id is not null then answer.is_correct else null end,
        statement_timestamp(),
        case when player.user_id = (select auth.uid()) then answer.selected_option_indices else null end,
        question.question_type,
        case when game.phase = 'results' or game.status = 'completed'
            then question.correct_option_indices else null end
    from public.live_games game
    join public.quizzes quiz on quiz.id = game.quiz_id
    join public.live_game_secrets secret on secret.game_id = game.id
    join public.profiles host_profile on host_profile.id = secret.host_user_id
    left join public.live_game_questions question
        on question.game_id = game.id and question.position = game.current_question_position
    left join public.live_game_players player
        on player.game_id = game.id and player.removed_at is null
    left join public.live_game_answers answer
        on answer.game_id = game.id
        and answer.player_id = player.id
        and answer.question_id = question.id
    where game.id = _game_id
    order by player.score desc nulls last, player.joined_at asc;
end;
$$;

drop function public.submit_live_game_answer(uuid, integer, integer);
create function public.submit_live_game_answer(
    _game_id uuid,
    _question_position integer,
    _selected_option_indices integer[] default null,
    _selected_option_index integer default null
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
    selected_indices integer[];
    correct_indices integer[];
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
    if not found then
        raise exception 'This question is unavailable';
    end if;
    if _selected_option_indices is not null and _selected_option_index is not null then
        raise exception 'Submit either a single answer or a set of answers, not both';
    end if;
    if _selected_option_indices is null then
        if target_question.question_type = 'multiple_select' then
            raise exception 'Select all applicable answers from the updated game client';
        end if;
        if _selected_option_index is null then
            raise exception 'Choose one of the available answers';
        end if;
        selected_indices := array[_selected_option_index];
    else
        if pg_catalog.cardinality(_selected_option_indices) not between 1 and 6 then
            raise exception 'Choose between one and six answers';
        end if;
        select pg_catalog.array_agg(choice.option_index order by choice.option_index)
        into selected_indices
        from (
            select distinct selected.option_index
            from pg_catalog.unnest(_selected_option_indices) as selected(option_index)
        ) choice;
        if pg_catalog.cardinality(selected_indices) <> pg_catalog.cardinality(_selected_option_indices) then
            raise exception 'Choose each answer only once';
        end if;
    end if;
    if pg_catalog.cardinality(selected_indices) not between 1 and 6
        or exists (
            select 1
            from pg_catalog.unnest(selected_indices) as selected(option_index)
            where selected.option_index is null
                or selected.option_index < 0
                or selected.option_index >= pg_catalog.cardinality(target_question.options)
        ) then
        raise exception 'Choose one or more of the available answers';
    end if;
    if target_question.question_type <> 'multiple_select'
        and pg_catalog.cardinality(selected_indices) <> 1 then
        raise exception 'Choose one answer for this question';
    end if;
    if exists (
        select 1 from public.live_game_answers answer
        where answer.player_id = target_player.id and answer.question_id = target_question.id
    ) then
        raise exception 'You have already answered this question';
    end if;

    select pg_catalog.array_agg(correct.option_index order by correct.option_index)
    into correct_indices
    from pg_catalog.unnest(target_question.correct_option_indices) as correct(option_index);
    was_correct := selected_indices = correct_indices;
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
        game_id, player_id, question_id, selected_option_index, selected_option_indices,
        is_correct, score_awarded
    ) values (
        _game_id, target_player.id, target_question.id,
        case when pg_catalog.cardinality(selected_indices) = 1 then selected_indices[1] else null end,
        selected_indices, was_correct, awarded_score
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

revoke all on function public.get_live_game_snapshot(uuid) from public, anon, authenticated;
revoke all on function public.submit_live_game_answer(uuid, integer, integer[], integer) from public, anon, authenticated;
grant execute on function public.get_live_game_snapshot(uuid) to authenticated;
grant execute on function public.submit_live_game_answer(uuid, integer, integer[], integer) to authenticated;

notify pgrst, 'reload schema';
commit;
