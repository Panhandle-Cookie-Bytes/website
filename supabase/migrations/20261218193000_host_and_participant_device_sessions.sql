begin;

alter table public.live_games
    add column if not exists host_session_id text;

update public.live_games
set host_session_id = 'legacy-' || pg_catalog.replace(id::text, '-', '')
where host_session_id is null;

alter table public.live_game_players
    add column if not exists participant_session_id text;

update public.live_game_players
set participant_session_id = 'legacy-' || pg_catalog.replace(id::text, '-', '')
where participant_session_id is null;

alter table public.live_game_players
    alter column participant_session_id set not null;

alter table public.live_game_players
    drop constraint if exists live_game_players_game_id_user_id_key;

alter table public.live_game_players
    drop constraint if exists live_game_players_game_id_participant_session_id_key;

alter table public.live_game_players
    add constraint live_game_players_game_id_participant_session_id_key
        unique (game_id, participant_session_id);

create index if not exists live_game_players_session_idx
    on public.live_game_players (game_id, participant_session_id);

create or replace function public.create_live_game(
    _quiz_id uuid,
    _timer_seconds integer default 20,
    _auto_advance boolean default false,
    _speed_bonus_enabled boolean default false,
    _host_session_id text default null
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
    if pg_catalog.length(pg_catalog.btrim(coalesce(_host_session_id, ''))) not between 8 and 128 then
        raise exception 'A valid host device session is required';
    end if;
    if not exists (
        select 1
        from public.quizzes quiz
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

    insert into public.live_games (
        id, quiz_id, timer_seconds, auto_advance, speed_bonus_enabled, host_session_id
    ) values (
        new_game_id, _quiz_id, _timer_seconds,
        coalesce(_auto_advance, false), coalesce(_speed_bonus_enabled, false),
        pg_catalog.btrim(_host_session_id)
    );
    insert into public.live_game_secrets (game_id, host_user_id, join_code)
    values (new_game_id, (select auth.uid()), new_join_code);
    insert into public.live_game_questions (
        game_id, position, prompt, options, correct_option_index,
        question_type, correct_option_indices, point_value, time_limit_seconds
    )
    select
        new_game_id,
        question.position,
        question.prompt,
        question.options,
        question.correct_option_index,
        question.question_type,
        question.correct_option_indices,
        case when question.question_type = 'slide' then 0 else question.point_value end,
        question.time_limit_seconds
    from public.quiz_questions question
    where question.quiz_id = _quiz_id
    order by question.position;

    return query select new_game_id, new_join_code;
end;
$$;

create or replace function public.join_live_game(
    _join_code text,
    _display_name text,
    _participant_session_id text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
    target_game public.live_games%rowtype;
    target_player public.live_game_players%rowtype;
    clean_display_name text;
    clean_join_code text;
    clean_session_id text;
    request_user_id uuid := (select auth.uid());
    host_user_id uuid;
begin
    if request_user_id is null then
        raise exception 'Continue as a guest or sign in before joining a game';
    end if;

    clean_session_id := pg_catalog.btrim(coalesce(_participant_session_id, ''));
    if pg_catalog.length(clean_session_id) not between 8 and 128 then
        raise exception 'A valid participant device session is required';
    end if;

    insert into public.live_game_join_rate_limits (user_id, window_started_at, attempts)
    values (request_user_id, now(), 1)
    on conflict (user_id) do update
    set window_started_at = case
            when public.live_game_join_rate_limits.window_started_at <= now() - interval '1 minute'
                then now()
            else public.live_game_join_rate_limits.window_started_at
        end,
        attempts = case
            when public.live_game_join_rate_limits.window_started_at <= now() - interval '1 minute'
                then 1
            else public.live_game_join_rate_limits.attempts + 1
        end
    where public.live_game_join_rate_limits.window_started_at <= now() - interval '1 minute'
        or public.live_game_join_rate_limits.attempts < 20;
    if not found then
        raise exception 'Too many game PIN attempts. Wait a minute and then try again';
    end if;

    clean_display_name := pg_catalog.btrim(
        pg_catalog.regexp_replace(coalesce(_display_name, ''), '[[:cntrl:]]', '', 'g')
    );
    if pg_catalog.length(clean_display_name) not between 2 and 24 then
        raise exception 'Choose a display name between 2 and 24 characters';
    end if;
    clean_join_code := pg_catalog.btrim(coalesce(_join_code, ''));
    if clean_join_code !~ '^[0-9]{6,8}$' then
        raise exception 'Enter a valid 6–8 digit game PIN';
    end if;

    select game.* into target_game
    from public.live_games game
    join public.live_game_secrets secret on secret.game_id = game.id
    where secret.join_code = clean_join_code
    for update of game;
    if not found or target_game.status = 'cancelled'
        or target_game.expires_at <= now() then
        raise exception 'This game PIN is invalid or the room is closed';
    end if;

    select secret.host_user_id into host_user_id
    from public.live_game_secrets secret
    where secret.game_id = target_game.id;

    if host_user_id = request_user_id
        and (
            target_game.host_session_id = clean_session_id
            or pg_catalog.left(target_game.host_session_id, 7) = 'legacy-'
        ) then
        raise exception 'The host device cannot join as a participant';
    end if;

    select player.* into target_player
    from public.live_game_players player
    where player.game_id = target_game.id
        and player.participant_session_id = clean_session_id
    for update;
    if found then
        if target_player.removed_at is not null then
            raise exception 'The host removed you from this game';
        end if;
        if target_player.user_id <> request_user_id then
            raise exception 'This device session belongs to another player';
        end if;
        update public.live_game_players player
        set display_name = clean_display_name
        where player.id = target_player.id;
        update public.live_games game set updated_at = now() where game.id = target_game.id;
        return target_game.id;
    end if;

    if target_game.status <> 'lobby' then
        raise exception 'This game has already started';
    end if;
    if exists (
        select 1
        from public.live_game_players player
        where player.game_id = target_game.id
            and player.removed_at is null
            and pg_catalog.lower(player.display_name) = pg_catalog.lower(clean_display_name)
            and player.user_id <> request_user_id
    ) then
        raise exception 'That display name is already in this game. Choose another';
    end if;

    insert into public.live_game_players (
        game_id, user_id, display_name, participant_session_id
    )
    values (
        target_game.id, request_user_id, clean_display_name, clean_session_id
    );
    update public.live_games game set updated_at = now() where game.id = target_game.id;
    return target_game.id;
end;
$$;

create or replace function public.submit_live_game_answer(
    _game_id uuid,
    _question_position integer,
    _selected_option_indices integer[] default null,
    _selected_option_index integer default null,
    _participant_session_id text default null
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
    clean_session_id text := pg_catalog.btrim(coalesce(_participant_session_id, ''));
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
    if target_game.host_session_id = clean_session_id then
        raise exception 'The host device cannot submit answers';
    end if;
    if pg_catalog.left(target_game.host_session_id, 7) = 'legacy-'
        and exists (
            select 1
            from public.live_game_secrets secret
            where secret.game_id = _game_id
                and secret.host_user_id = (select auth.uid())
        ) then
        raise exception 'The host device cannot submit answers';
    end if;

    select player.* into target_player
    from public.live_game_players player
    where player.game_id = _game_id
        and player.participant_session_id = clean_session_id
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
            raise exception 'Select all applicable answers';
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
        select 1
        from public.live_game_answers answer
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
        game_id, player_id, question_id, selected_option_index,
        selected_option_indices, is_correct, score_awarded
    ) values (
        _game_id, target_player.id, target_question.id,
        case when pg_catalog.cardinality(selected_indices) = 1 then selected_indices[1] else null end,
        selected_indices, was_correct, awarded_score
    );

    if exists (
        select 1
        from public.live_game_players player
        where player.game_id = _game_id
            and player.removed_at is null
    ) and not exists (
        select 1
        from public.live_game_players player
        where player.game_id = _game_id
            and player.removed_at is null
            and not exists (
                select 1
                from public.live_game_answers answer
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
        where player.game_id = _game_id
            and player.removed_at is null;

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

drop function public.get_live_game_snapshot(uuid);
create function public.get_live_game_snapshot(
    _game_id uuid,
    _participant_session_id text
)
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
declare
    clean_session_id text := pg_catalog.btrim(coalesce(_participant_session_id, ''));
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
        secret.host_user_id = (select auth.uid())
            and (
                game.host_session_id is null
                or pg_catalog.left(game.host_session_id, 7) = 'legacy-'
                or game.host_session_id = clean_session_id
            ),
        case
            when secret.host_user_id = (select auth.uid())
                and (
                    game.host_session_id is null
                    or pg_catalog.left(game.host_session_id, 7) = 'legacy-'
                    or game.host_session_id = clean_session_id
                )
            then secret.join_code
            else null
        end,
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
        coalesce(player.participant_session_id = clean_session_id, false),
        answer.player_id is not null,
        case
            when player.participant_session_id = clean_session_id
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
                and player.participant_session_id = clean_session_id
                and answer.player_id is not null
            then answer.is_correct else null end,
        statement_timestamp(),
        case
            when player.participant_session_id = clean_session_id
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
        and player.user_id = (select auth.uid())
        and player.participant_session_id = clean_session_id
        and player.removed_at is null
    left join public.live_game_answers answer
        on answer.game_id = game.id
        and answer.player_id = player.id
        and answer.question_id = question.id
    where game.id = _game_id
    order by player.score desc nulls last, player.joined_at asc;
end;
$$;

revoke all on function public.create_live_game(uuid, integer, boolean, boolean, text) from public, anon, authenticated;
revoke all on function public.join_live_game(text, text, text) from public, anon, authenticated;
revoke all on function public.get_live_game_snapshot(uuid, text) from public, anon, authenticated;
revoke all on function public.submit_live_game_answer(uuid, integer, integer[], integer, text) from public, anon, authenticated;
grant execute on function public.create_live_game(uuid, integer, boolean, boolean, text) to authenticated;
grant execute on function public.join_live_game(text, text, text) to authenticated;
grant execute on function public.get_live_game_snapshot(uuid, text) to authenticated;
grant execute on function public.submit_live_game_answer(uuid, integer, integer[], integer, text) to authenticated;

notify pgrst, 'reload schema';
commit;
