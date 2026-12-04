begin;

alter table public.live_game_questions
    add column point_value integer not null default 1
        check (point_value between 1 and 100);

update public.live_game_questions live_question
set point_value = quiz_question.point_value
from public.live_games game
join public.quiz_questions quiz_question
    on quiz_question.quiz_id = game.quiz_id
where game.id = live_question.game_id
    and quiz_question.position = live_question.position;

create or replace function public.set_live_game_question_point_value()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
    source_point_value integer;
begin
    select quiz_question.point_value into source_point_value
    from public.live_games game
    join public.quiz_questions quiz_question
        on quiz_question.quiz_id = game.quiz_id
        and quiz_question.position = new.position
    where game.id = new.game_id;

    if not found then
        raise exception 'The quiz question value could not be loaded';
    end if;
    new.point_value := source_point_value;
    return new;
end;
$$;

revoke all on function public.set_live_game_question_point_value() from public, anon, authenticated;
drop trigger if exists set_live_game_question_point_value on public.live_game_questions;
create trigger set_live_game_question_point_value
    before insert on public.live_game_questions
    for each row execute function public.set_live_game_question_point_value();

alter table public.profiles
    drop constraint if exists profiles_username_format,
    add constraint profiles_username_format
        check (username is null or username ~ '^[a-z0-9@*_.-]{3,24}$');

create or replace function public.create_profile_for_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
    insert into public.profiles (id, username, display_name)
    values (
        new.id,
        case
            when new.raw_user_meta_data ->> 'username' ~ '^[a-z0-9@*_.-]{3,24}$'
                then new.raw_user_meta_data ->> 'username'
            else null
        end,
        left(coalesce(
            nullif(trim(new.raw_user_meta_data ->> 'display_name'), ''),
            nullif(trim(new.raw_user_meta_data ->> 'full_name'), ''),
            nullif(trim(new.raw_user_meta_data ->> 'name'), ''),
            nullif(split_part(new.email, '@', 1), ''),
            'FIRST learner'
        ), 60)
    )
    on conflict (id) do nothing;
    return new;
end;
$$;

revoke all on function public.create_profile_for_new_user() from public, anon, authenticated;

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
                and (game.phase = 'results' or game.status = 'completed')
                then answer.selected_option_index
            else null
        end,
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
                from pg_catalog.generate_series(0, pg_catalog.cardinality(question.options) - 1)
                    as choice_index(option_index)
                order by choice_index.option_index
            )
        else null end,
        case when game.phase = 'results' or game.status = 'completed'
            then question.correct_option_index else null end,
        case when (game.phase = 'results' or game.status = 'completed')
                and answer.player_id is not null
            then answer.is_correct else null end,
        statement_timestamp(),
        case
            when player.user_id = (select auth.uid())
                and (game.phase = 'results' or game.status = 'completed')
                then answer.selected_option_indices
            else null
        end,
        question.question_type,
        case when game.phase = 'results' or game.status = 'completed'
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

create or replace function public.submit_live_game_answer(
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
    where question.game_id = _game_id
        and question.position = _question_position;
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
        where answer.player_id = target_player.id
            and answer.question_id = target_question.id
    ) then
        raise exception 'You have already answered this question';
    end if;

    select pg_catalog.array_agg(correct.option_index order by correct.option_index)
    into correct_indices
    from pg_catalog.unnest(target_question.correct_option_indices) as correct(option_index);
    was_correct := selected_indices = correct_indices;
    awarded_score := case
        when not was_correct then 0
        else greatest(
            1,
            pg_catalog.floor(
                target_question.point_value * greatest(
                    0::numeric,
                    1 - extract(epoch from (answer_submitted_at - target_game.question_started_at))
                        / target_game.timer_seconds
                )
            )::integer
        )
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
