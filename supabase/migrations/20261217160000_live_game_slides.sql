begin;

alter table public.quiz_questions
    drop constraint if exists quiz_questions_question_type_check,
    add constraint quiz_questions_question_type_check
        check (question_type in ('multiple_choice', 'true_false', 'multiple_select', 'image_multiple_choice', 'slide'));

alter table public.live_game_questions
    drop constraint if exists live_game_questions_question_type_check,
    add constraint live_game_questions_question_type_check
        check (question_type in (
            'multiple_choice', 'true_false', 'multiple_select',
            'image_multiple_choice', 'slide'
        ));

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
            and question.question_type not in (
                'multiple_choice', 'true_false', 'multiple_select',
                'image_multiple_choice', 'slide'
            )
    ) then
        raise exception 'Live games contain an unsupported question type';
    end if;

    insert into public.live_games (
        id, quiz_id, timer_seconds, auto_advance, speed_bonus_enabled
    ) values (
        new_game_id, _quiz_id, _timer_seconds,
        coalesce(_auto_advance, false), coalesce(_speed_bonus_enabled, false)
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

revoke all on function public.create_live_game(uuid, integer, boolean, boolean) from public, anon, authenticated;
grant execute on function public.create_live_game(uuid, integer, boolean, boolean) to authenticated;

create or replace function public.replace_quiz_questions(_quiz_id uuid, _questions jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
    mapped_questions jsonb;
    positive_count integer;
begin
    if pg_catalog.jsonb_typeof(_questions) is distinct from 'array'
        or pg_catalog.jsonb_array_length(_questions) not between 1 and 50 then
        raise exception 'A quiz must contain between 1 and 50 questions';
    end if;
    if exists (
        select 1
        from pg_catalog.jsonb_array_elements(_questions) as item(value)
        where pg_catalog.jsonb_typeof(item.value -> 'point_value') is distinct from 'number'
            or item.value ->> 'point_value' not in ('0', '1000', '2000')
    ) then
        raise exception 'Question points must be standard (1000), doubled (2000), or no points (0)';
    end if;
    select pg_catalog.count(*) filter (where item.value ->> 'point_value' <> '0')::integer
    into positive_count
    from pg_catalog.jsonb_array_elements(_questions) as item(value);
    if positive_count = 0 then
        raise exception 'At least one question must award points';
    end if;

    select pg_catalog.jsonb_agg(
        pg_catalog.jsonb_build_object(
            'question_type',
            case when item.value ->> 'question_type' = 'slide' then 'multiple_choice' else item.value ->> 'question_type' end,
            'prompt',
            item.value ->> 'prompt',
            'options',
            case when item.value ->> 'question_type' = 'slide'
                then '["Slide","Slide"]'::jsonb
                else item.value -> 'options' end,
            'correct_index',
            0,
            'correct_indices',
            '[0]'::jsonb,
            'explanation',
            coalesce(item.value ->> 'explanation', ''),
            'image_path',
            null,
            'point_value',
            1,
            'time_limit_seconds',
            coalesce(nullif(item.value ->> 'time_limit_seconds', 'null'), '30')::integer,
            'source_references',
            coalesce(item.value -> 'source_references', '[]'::jsonb)
        )
        order by item.ordinality
    )
    into mapped_questions
    from pg_catalog.jsonb_array_elements(_questions) with ordinality as item(value, ordinality);

    perform public.replace_quiz_questions_legacy(_quiz_id, mapped_questions);

    update public.quiz_questions question
    set
        question_type = item.value ->> 'question_type',
        prompt = item.value ->> 'prompt',
        options = case
            when item.value ->> 'question_type' = 'slide'
                then array[item.value -> 'options' ->> 0]
            else
                array(
                    select value
                    from pg_catalog.jsonb_array_elements_text(item.value -> 'options')
                )
        end,
        correct_option_index = case
            when item.value ->> 'question_type' = 'slide' then 0
            else (item.value ->> 'correct_index')::integer
        end,
        correct_option_indices = case
            when item.value ->> 'question_type' = 'slide' then array[]::integer[]
            when pg_catalog.jsonb_typeof(item.value -> 'correct_indices') = 'array'
                then array(
                    select (value)::integer
                    from pg_catalog.jsonb_array_elements_text(item.value -> 'correct_indices') as value
                )
            else array[(item.value ->> 'correct_index')::integer]
        end,
        point_value = case when item.value ->> 'question_type' = 'slide'
            then 0 else (item.value ->> 'point_value')::integer end,
        time_limit_seconds = coalesce(nullif(item.value ->> 'time_limit_seconds', 'null'), '30')::integer
    from pg_catalog.jsonb_array_elements(_questions) with ordinality as item(value, ordinality)
    where question.quiz_id = _quiz_id
        and question.position = item.ordinality::integer;
end;
$$;

revoke all on function public.replace_quiz_questions(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.replace_quiz_questions(uuid, jsonb) to authenticated;

notify pgrst, 'reload schema';
commit;
