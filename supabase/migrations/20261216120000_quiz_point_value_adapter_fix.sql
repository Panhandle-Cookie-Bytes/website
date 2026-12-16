begin;

create or replace function public.map_legacy_quiz_question_points()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
    if new.point_value = 1 then
        new.point_value := 1000;
    end if;
    return new;
end;
$$;

revoke all on function public.map_legacy_quiz_question_points() from public, anon, authenticated;
drop trigger if exists map_legacy_quiz_question_points on public.quiz_questions;
create trigger map_legacy_quiz_question_points
    before insert on public.quiz_questions
    for each row execute function public.map_legacy_quiz_question_points();

create or replace function public.replace_quiz_questions(_quiz_id uuid, _questions jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
    mapped_questions jsonb;
    double_count integer;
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

    select pg_catalog.count(*) filter (where item.value ->> 'point_value' = '2000')::integer,
        pg_catalog.count(*) filter (where item.value ->> 'point_value' <> '0')::integer
    into double_count, positive_count
    from pg_catalog.jsonb_array_elements(_questions) as item(value);
    if double_count > 1 then
        raise exception 'Only one question per quiz can have doubled points';
    end if;
    if positive_count = 0 then
        raise exception 'At least one question must award points';
    end if;
    if exists (
        select 1
        from pg_catalog.jsonb_array_elements(_questions) as item(value)
        where item.value ? 'time_limit_seconds'
            and item.value -> 'time_limit_seconds' <> 'null'::jsonb
            and item.value ->> 'time_limit_seconds' not in ('10', '20', '30', '45', '60')
    ) then
        raise exception 'Choose a question time of 10, 20, 30, 45, or 60 seconds';
    end if;

    select pg_catalog.jsonb_agg(
        item.value || pg_catalog.jsonb_build_object(
            'point_value',
            1,
            'time_limit_seconds',
            coalesce(nullif(item.value ->> 'time_limit_seconds', 'null'), '30')::integer
        )
        order by item.ordinality
    )
    into mapped_questions
    from pg_catalog.jsonb_array_elements(_questions) with ordinality as item(value, ordinality);

    perform public.replace_quiz_questions_legacy(_quiz_id, mapped_questions);

    update public.quiz_questions question
    set point_value = (item.value ->> 'point_value')::integer,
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
