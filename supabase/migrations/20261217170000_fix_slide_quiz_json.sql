begin;

alter table public.quiz_questions
    drop constraint if exists quiz_questions_question_type_check,
    add constraint quiz_questions_question_type_check
        check (question_type in ('multiple_choice', 'true_false', 'multiple_select', 'image_multiple_choice', 'slide'));

alter table public.live_game_questions
    drop constraint if exists live_game_questions_question_type_check,
    add constraint live_game_questions_question_type_check
        check (question_type in ('multiple_choice', 'true_false', 'multiple_select', 'image_multiple_choice', 'slide'));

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

    if exists (
        select 1
        from pg_catalog.jsonb_array_elements(_questions) as item(value)
        where item.value ->> 'question_type' = 'slide'
            and (
                pg_catalog.jsonb_typeof(item.value -> 'prompt') <> 'string'
                or pg_catalog.length(pg_catalog.btrim(item.value ->> 'prompt')) not between 1 and 500
                or pg_catalog.jsonb_typeof(item.value -> 'options') <> 'array'
                or pg_catalog.jsonb_array_length(item.value -> 'options') <> 1
                or pg_catalog.length(pg_catalog.btrim(item.value -> 'options' ->> 0)) not between 1 and 2000
            )
    ) then
        raise exception 'A slide must have a title and description';
    end if;

    select pg_catalog.jsonb_agg(
        pg_catalog.jsonb_build_object(
            'question_type',
            'multiple_choice',
            'prompt',
            item.value ->> 'prompt',
            'options',
            case
                when item.value ->> 'question_type' = 'slide'
                    then '["Slide","Slide"]'::jsonb
                else item.value -> 'options'
            end,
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
            '[]'::jsonb
        )
        order by item.ordinality
    )
    into mapped_questions
    from pg_catalog.jsonb_array_elements(_questions) with ordinality as item(value, ordinality);

    perform public.replace_quiz_questions_legacy(_quiz_id, mapped_questions);

    update public.quiz_questions question
    set
        question_type = item.value ->> 'question_type',
        prompt = pg_catalog.btrim(item.value ->> 'prompt'),
        options = case
            when item.value ->> 'question_type' = 'slide'
                then array[
                    pg_catalog.btrim(item.value -> 'options' ->> 0)
                ]
            else
                array(
                    select pg_catalog.btrim(option_value)
                    from pg_catalog.jsonb_array_elements_text(item.value -> 'options') as options(option_value)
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
                    from pg_catalog.jsonb_array_elements_text(item.value -> 'correct_indices') as answers(value)
                )
            else array[(item.value ->> 'correct_index')::integer]
        end,
        point_value = case
            when item.value ->> 'question_type' = 'slide' then 0
            else (item.value ->> 'point_value')::integer
        end,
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
