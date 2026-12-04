begin;

alter table public.live_games
    add column if not exists timer_seconds integer not null default 20
        check (timer_seconds between 5 and 120),
    add column if not exists auto_advance boolean not null default false,
    add column if not exists speed_bonus_enabled boolean not null default false,
    add column if not exists phase text not null default 'question'
        check (phase in ('question', 'results')),
    add column if not exists results_deadline timestamptz;

alter table public.live_game_players
    add column if not exists removed_at timestamptz;

create table if not exists public.live_game_join_rate_limits (
    user_id uuid primary key references auth.users (id) on delete cascade,
    window_started_at timestamptz not null,
    attempts integer not null check (attempts between 1 and 20)
);
alter table public.live_game_join_rate_limits enable row level security;
revoke all on public.live_game_join_rate_limits from public, anon, authenticated;

alter table public.live_game_secrets
    drop constraint if exists live_game_secrets_join_code_check;

create or replace function public.generate_live_game_join_code()
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
    alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    random_bytes bytea;
    generated_code text;
begin
    loop
        random_bytes := pg_catalog.uuid_send(pg_catalog.gen_random_uuid());
        generated_code := '';
        for random_index in 0..5 loop
            generated_code := generated_code
                || pg_catalog.substr(alphabet, (pg_catalog.get_byte(random_bytes, random_index) & 31) + 1, 1);
        end loop;
        exit when not exists (
            select 1 from public.live_game_secrets secret where secret.join_code = generated_code
        );
    end loop;
    return generated_code;
end;
$$;

do $$
declare
    existing_game record;
begin
    for existing_game in select secret.game_id from public.live_game_secrets secret loop
        update public.live_game_secrets
        set join_code = public.generate_live_game_join_code()
        where game_id = existing_game.game_id;
    end loop;
end;
$$;

alter table public.live_game_secrets
    add constraint live_game_secrets_join_code_check
    check (join_code ~ '^[A-HJ-NP-Z2-9]{6}$');

drop function if exists public.create_live_game(uuid);
create function public.create_live_game(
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
            and question.question_type not in ('multiple_choice', 'true_false')
    ) then
        raise exception 'Live games currently support multiple-choice and true/false questions only';
    end if;

    insert into public.live_games (
        id, quiz_id, timer_seconds, auto_advance, speed_bonus_enabled
    ) values (
        new_game_id, _quiz_id, _timer_seconds, coalesce(_auto_advance, false),
        coalesce(_speed_bonus_enabled, false)
    );

    insert into public.live_game_secrets (game_id, host_user_id, join_code)
    values (new_game_id, (select auth.uid()), new_join_code);

    insert into public.live_game_questions (game_id, position, prompt, options, correct_option_index)
    select new_game_id, question.position, question.prompt, question.options, question.correct_option_index
    from public.quiz_questions question
    where question.quiz_id = _quiz_id
    order by question.position;

    return query select new_game_id, new_join_code;
end;
$$;

drop function if exists public.join_live_game(text);
create function public.join_live_game(_join_code text, _display_name text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
    target_game public.live_games%rowtype;
    target_player public.live_game_players%rowtype;
    clean_display_name text;
    request_user_id uuid := (select auth.uid());
begin
    if request_user_id is null then
        raise exception 'Continue as a guest or sign in before joining a game';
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
        raise exception 'Too many game PIN attempts. Wait a minute and try again';
    end if;

    clean_display_name := pg_catalog.btrim(
        pg_catalog.regexp_replace(coalesce(_display_name, ''), '[[:cntrl:]]', '', 'g')
    );
    if pg_catalog.length(clean_display_name) not between 2 and 24 then
        raise exception 'Choose a display name between 2 and 24 characters';
    end if;
    if _join_code is null or pg_catalog.upper(pg_catalog.btrim(_join_code)) !~ '^[A-HJ-NP-Z2-9]{6}$' then
        raise exception 'Enter a valid 6-character game PIN';
    end if;

    select game.* into target_game
    from public.live_games game
    join public.live_game_secrets secret on secret.game_id = game.id
    where secret.join_code = pg_catalog.upper(pg_catalog.btrim(_join_code))
    for update of game;
    if not found or target_game.status in ('cancelled')
        or target_game.expires_at <= now() then
        raise exception 'This game PIN is invalid or the room is closed';
    end if;

    select player.* into target_player
    from public.live_game_players player
    where player.game_id = target_game.id
        and player.user_id = request_user_id
    for update;
    if found then
        if target_player.removed_at is not null then
            raise exception 'The host removed you from this game';
        end if;
        if exists (
            select 1 from public.live_game_players player
            where player.game_id = target_game.id
                and player.removed_at is null
                and player.user_id <> request_user_id
                and pg_catalog.lower(player.display_name) = pg_catalog.lower(clean_display_name)
        ) then
            raise exception 'That display name is already in this game. Choose another';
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
        select 1 from public.live_game_players player
        where player.game_id = target_game.id
            and player.removed_at is null
            and pg_catalog.lower(player.display_name) = pg_catalog.lower(clean_display_name)
    ) then
        raise exception 'That display name is already in this game. Choose another';
    end if;

    insert into public.live_game_players (game_id, user_id, display_name)
    values (target_game.id, request_user_id, clean_display_name);
    update public.live_games game set updated_at = now() where game.id = target_game.id;
    return target_game.id;
end;
$$;

create or replace function public.is_live_game_member(_game_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
    select exists (
        select 1
        from public.live_games game
        join public.live_game_secrets secret on secret.game_id = game.id
        where game.id = _game_id
            and (
                secret.host_user_id = (select auth.uid())
                or exists (
                    select 1
                    from public.live_game_players player
                    where player.game_id = game.id
                        and player.user_id = (select auth.uid())
                        and player.removed_at is null
                )
            )
    );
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
    server_now timestamptz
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
                        and choice_answer.selected_option_index = choice_index.option_index
                )
                from pg_catalog.generate_series(0, pg_catalog.cardinality(question.options) - 1) as choice_index(option_index)
                order by choice_index.option_index
            )
        else null end,
        case when game.phase = 'results' or game.status = 'completed'
            then question.correct_option_index else null end,
        case when (game.phase = 'results' or game.status = 'completed')
                and answer.player_id is not null then answer.is_correct else null end,
        statement_timestamp()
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

create or replace function public.start_live_game(_game_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
    target_game public.live_games%rowtype;
    game_started_at timestamptz;
begin
    select game.* into target_game
    from public.live_games game
    where game.id = _game_id
    for update;

    if not found or not exists (
        select 1 from public.live_game_secrets secret
        where secret.game_id = _game_id and secret.host_user_id = (select auth.uid())
    ) then
        raise exception 'Only this game’s host can start it';
    end if;
    if target_game.status <> 'lobby' or target_game.expires_at <= now() then
        raise exception 'This lobby is closed';
    end if;
    if not exists (
        select 1 from public.live_game_players player
        where player.game_id = _game_id and player.removed_at is null
    ) then
        raise exception 'At least one player must join before the game starts';
    end if;

    game_started_at := clock_timestamp();
    update public.live_games
    set status = 'running',
        phase = 'question',
        current_question_position = 1,
        question_started_at = game_started_at,
        question_deadline = game_started_at + pg_catalog.make_interval(secs => timer_seconds),
        results_deadline = null,
        updated_at = now()
    where id = _game_id;
end;
$$;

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

    update public.live_games game set updated_at = now() where game.id = _game_id;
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
            if not target_game.auto_advance or target_game.question_deadline > clock_timestamp() then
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

create or replace function public.end_live_game(_game_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
    target_game public.live_games%rowtype;
begin
    select game.* into target_game
    from public.live_games game
    where game.id = _game_id
    for update;
    if not found or target_game.status <> 'running'
        or not exists (
            select 1 from public.live_game_secrets secret
            where secret.game_id = _game_id and secret.host_user_id = (select auth.uid())
        ) then
        raise exception 'Only the host can end a running game';
    end if;

    if target_game.phase = 'question' then
        update public.live_game_players player
        set score = player.score + coalesce((
                select answer.score_awarded
                from public.live_game_answers answer
                join public.live_game_questions question on question.id = answer.question_id
                where answer.player_id = player.id
                    and answer.game_id = _game_id
                    and question.position = target_game.current_question_position
                    and answer.is_correct
            ), 0),
            current_streak = case when exists (
                select 1
                from public.live_game_answers answer
                join public.live_game_questions question on question.id = answer.question_id
                where answer.player_id = player.id
                    and answer.game_id = _game_id
                    and question.position = target_game.current_question_position
                    and answer.is_correct
            ) then player.current_streak + 1 else 0 end
        where player.game_id = _game_id and player.removed_at is null;
    end if;

    update public.live_games
    set status = 'completed',
        phase = 'results',
        finished_at = now(),
        question_deadline = null,
        results_deadline = null,
        updated_at = now()
    where id = _game_id;
end;
$$;

create or replace function public.remove_live_game_player(_game_id uuid, _player_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
    if not exists (
        select 1 from public.live_game_secrets secret
        join public.live_games game on game.id = secret.game_id
        where secret.game_id = _game_id
            and secret.host_user_id = (select auth.uid())
            and game.status in ('lobby', 'running')
    ) then
        raise exception 'Only the host can remove a player from an active game';
    end if;

    update public.live_game_players player
    set removed_at = now()
    where player.id = _player_id
        and player.game_id = _game_id
        and player.removed_at is null;
    if not found then
        raise exception 'This player is no longer in the game';
    end if;

    update public.live_games game set updated_at = now() where game.id = _game_id;
end;
$$;

revoke all on function public.generate_live_game_join_code() from public, anon, authenticated;
revoke all on function public.is_live_game_member(uuid) from public, anon;
revoke all on function public.create_live_game(uuid, integer, boolean, boolean) from public, anon, authenticated;
revoke all on function public.join_live_game(text, text) from public, anon, authenticated;
revoke all on function public.get_live_game_snapshot(uuid) from public, anon, authenticated;
revoke all on function public.start_live_game(uuid) from public, anon, authenticated;
revoke all on function public.submit_live_game_answer(uuid, integer, integer) from public, anon, authenticated;
revoke all on function public.advance_live_game(uuid, integer, boolean) from public, anon, authenticated;
revoke all on function public.end_live_game(uuid) from public, anon, authenticated;
revoke all on function public.remove_live_game_player(uuid, uuid) from public, anon, authenticated;

grant execute on function public.create_live_game(uuid, integer, boolean, boolean) to authenticated;
grant execute on function public.join_live_game(text, text) to authenticated;
grant execute on function public.get_live_game_snapshot(uuid) to authenticated;
grant execute on function public.start_live_game(uuid) to authenticated;
grant execute on function public.submit_live_game_answer(uuid, integer, integer) to authenticated;
grant execute on function public.advance_live_game(uuid, integer, boolean) to authenticated;
grant execute on function public.end_live_game(uuid) to authenticated;
grant execute on function public.remove_live_game_player(uuid, uuid) to authenticated;

notify pgrst, 'reload schema';
commit;
