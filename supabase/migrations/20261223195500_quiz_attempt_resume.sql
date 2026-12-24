begin;

create or replace function public.get_quiz_attempt_resume(_attempt_id uuid)
returns table (
    attempt_id uuid,
    quiz_id uuid,
    quiz_title text,
    question_id uuid,
    question_position integer,
    prompt text,
    options text[],
    question_type text,
    image_path text,
    point_value integer,
    time_limit_seconds integer,
    show_explanations boolean,
    show_correct_answers boolean,
    current_question_position integer
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
    if (select auth.uid()) is null then
        raise exception 'Sign in to resume this quiz attempt';
    end if;
    if not exists (
        select 1
        from public.quiz_attempts attempt
        where attempt.id = _attempt_id
            and attempt.user_id = (select auth.uid())
    ) then
        raise exception 'Quiz attempt not found';
    end if;

    return query
    select
        attempt.id,
        attempt.quiz_id,
        attempt.quiz_title_snapshot,
        snapshot.question_id,
        snapshot.question_position,
        snapshot.prompt,
        snapshot.options,
        snapshot.question_type::text,
        snapshot.image_path,
        snapshot.point_value,
        snapshot.time_limit_seconds,
        attempt.show_explanations,
        attempt.show_correct_answers,
        attempt.current_question_position
    from public.quiz_attempts attempt
    join public.quiz_attempt_questions snapshot
        on snapshot.attempt_id = attempt.id
    where attempt.id = _attempt_id
        and attempt.user_id = (select auth.uid())
        and attempt.finished_at is null
    order by snapshot.question_position;
end;
$$;

revoke all on function public.get_quiz_attempt_resume(uuid) from public, anon, authenticated;
grant execute on function public.get_quiz_attempt_resume(uuid) to authenticated;

notify pgrst, 'reload schema';
commit;
