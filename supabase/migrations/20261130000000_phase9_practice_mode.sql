begin;

alter table public.quiz_attempts
    add column if not exists current_question_position integer not null default 1;

create or replace function public.submit_quiz_answer(
    _attempt_id uuid,
    _question_id uuid,
    _selected_option_indices integer[]
)
returns table (
    question_position integer,
    is_correct boolean,
    explanation text
)
language plpgsql
security definer
set search_path = ''
as $$
declare
    selected_attempt public.quiz_attempts%rowtype;
    current_question public.quiz_attempt_questions%rowtype;
    answer_indices integer[];
begin
    if (select auth.uid()) is null then
        raise exception 'Sign in before answering a quiz';
    end if;

    select attempt.* into selected_attempt
    from public.quiz_attempts attempt
    where attempt.id = _attempt_id
        and attempt.user_id = (select auth.uid())
    for update;
    if not found or selected_attempt.finished_at is not null then
        raise exception 'This quiz attempt is unavailable or already finished';
    end if;

    select snapshot.* into current_question
    from public.quiz_attempt_questions snapshot
    where snapshot.attempt_id = _attempt_id
        and snapshot.question_position = selected_attempt.current_question_position
    for update;
    if not found or current_question.question_id <> _question_id then
        raise exception 'Answer the current question before continuing';
    end if;
    if exists (
        select 1 from public.quiz_attempt_answers answer
        where answer.attempt_id = _attempt_id
            and answer.question_id = _question_id
    ) then
        raise exception 'This question has already been answered';
    end if;

    if _selected_option_indices is null
        or pg_catalog.cardinality(_selected_option_indices) < 1
        or exists (
            select 1
            from pg_catalog.unnest(_selected_option_indices) as selected(option_index)
            where selected.option_index < 0
                or selected.option_index >= pg_catalog.cardinality(current_question.options)
        )
        or pg_catalog.cardinality(_selected_option_indices) <> (
            select pg_catalog.count(distinct selected.option_index)::integer
            from pg_catalog.unnest(_selected_option_indices) as selected(option_index)
        )
        or (
            current_question.question_type <> 'multiple_select'
            and pg_catalog.cardinality(_selected_option_indices) <> 1
        ) then
        raise exception 'Choose valid answer options for this question';
    end if;
    select pg_catalog.array_agg(selected.option_index order by selected.option_index)
    into answer_indices
    from pg_catalog.unnest(_selected_option_indices) as selected(option_index);

    insert into public.quiz_attempt_answers (
        attempt_id, question_id, selected_option_index, selected_option_indices, is_correct
    )
    values (
        _attempt_id,
        _question_id,
        answer_indices[1],
        answer_indices,
        answer_indices = current_question.correct_option_indices
    );

    return query
    select current_question.question_position,
        answer_indices = current_question.correct_option_indices,
        case when selected_attempt.show_explanations then current_question.explanation else '' end;
end;
$$;

create or replace function public.advance_quiz_attempt(_attempt_id uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
    selected_attempt public.quiz_attempts%rowtype;
begin
    if (select auth.uid()) is null then
        raise exception 'Sign in before continuing a quiz';
    end if;
    select attempt.* into selected_attempt
    from public.quiz_attempts attempt
    where attempt.id = _attempt_id and attempt.user_id = (select auth.uid())
    for update;
    if not found or selected_attempt.finished_at is not null then
        raise exception 'This quiz attempt is unavailable or already finished';
    end if;
    if not exists (
        select 1
        from public.quiz_attempt_questions snapshot
        join public.quiz_attempt_answers answer
            on answer.attempt_id = snapshot.attempt_id and answer.question_id = snapshot.question_id
        where snapshot.attempt_id = _attempt_id
            and snapshot.question_position = selected_attempt.current_question_position
    ) then
        raise exception 'Submit your answer before continuing';
    end if;
    if selected_attempt.current_question_position >= selected_attempt.total_questions then
        raise exception 'This is the final question. Finish the attempt to view results';
    end if;

    update public.quiz_attempts attempt
    set current_question_position = current_question_position + 1
    where attempt.id = _attempt_id
    returning attempt.current_question_position into selected_attempt.current_question_position;
    return selected_attempt.current_question_position;
end;
$$;

create or replace function public.get_quiz_attempt_progress(_attempt_id uuid)
returns table (
    question_position integer,
    is_answered boolean,
    selected_option_indices integer[],
    is_correct boolean,
    explanation text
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
    return query
    select snapshot.question_position,
        answer.question_id is not null,
        coalesce(answer.selected_option_indices, '{}'::integer[]),
        answer.is_correct,
        case when attempt.show_explanations and answer.question_id is not null then snapshot.explanation else '' end
    from public.quiz_attempts attempt
    join public.quiz_attempt_questions snapshot
        on snapshot.attempt_id = attempt.id
        and snapshot.question_position = attempt.current_question_position
    left join public.quiz_attempt_answers answer
        on answer.attempt_id = snapshot.attempt_id and answer.question_id = snapshot.question_id
    where attempt.id = _attempt_id
        and attempt.user_id = (select auth.uid());
    if not found then
        raise exception 'Quiz attempt not found';
    end if;
end;
$$;

create or replace function public.finalize_quiz_attempt(_attempt_id uuid)
returns table (
    quiz_id uuid,
    score integer,
    correct_count integer,
    total_questions integer,
    finished_at timestamptz,
    time_spent_seconds integer,
    points_earned integer,
    points_available integer
)
language plpgsql
security definer
set search_path = ''
as $$
declare
    selected_attempt public.quiz_attempts%rowtype;
    completed_at timestamptz := now();
    points_earned integer;
    points_available integer;
    answer_count integer;
    correct_total integer;
begin
    if (select auth.uid()) is null then
        raise exception 'Sign in before finishing a quiz';
    end if;

    select attempt.* into selected_attempt
    from public.quiz_attempts attempt
    where attempt.id = _attempt_id
        and attempt.user_id = (select auth.uid())
    for update;
    if not found then
        raise exception 'Quiz attempt not found';
    end if;
    if selected_attempt.finished_at is not null then
        select
            coalesce(pg_catalog.sum(case when answer.is_correct then snapshot.point_value else 0 end), 0)::integer,
            coalesce(pg_catalog.sum(snapshot.point_value), 0)::integer
        into points_earned, points_available
        from public.quiz_attempt_questions snapshot
        join public.quiz_attempt_answers answer
            on answer.attempt_id = snapshot.attempt_id
            and answer.question_id = snapshot.question_id
        where snapshot.attempt_id = _attempt_id;
        return query
        select selected_attempt.quiz_id, selected_attempt.score, selected_attempt.correct_count,
            selected_attempt.total_questions, selected_attempt.finished_at,
            greatest(0, pg_catalog.floor(pg_catalog.date_part('epoch', selected_attempt.finished_at - selected_attempt.started_at))::integer),
            points_earned, points_available;
        return;
    end if;

    select
        pg_catalog.count(answer.question_id)::integer,
        pg_catalog.count(*) filter (where answer.is_correct)::integer,
        coalesce(pg_catalog.sum(case when answer.is_correct then snapshot.point_value else 0 end), 0)::integer,
        pg_catalog.sum(snapshot.point_value)::integer
    into answer_count, correct_total, points_earned, points_available
    from public.quiz_attempt_questions snapshot
    left join public.quiz_attempt_answers answer
        on answer.attempt_id = snapshot.attempt_id
        and answer.question_id = snapshot.question_id
    where snapshot.attempt_id = _attempt_id;

    if answer_count <> selected_attempt.total_questions
        or points_available is null
        or exists (
            select 1
            from public.quiz_attempt_questions snapshot
            where snapshot.attempt_id = _attempt_id
                and not exists (
                    select 1 from public.quiz_attempt_answers answer
                    where answer.attempt_id = snapshot.attempt_id
                        and answer.question_id = snapshot.question_id
                )
        ) then
        raise exception 'Answer every question before finishing the quiz';
    end if;

    update public.quiz_attempts attempt
    set finished_at = completed_at,
        correct_count = correct_total,
        score = pg_catalog.floor(points_earned * 100.0 / points_available)::integer
    where attempt.id = _attempt_id
    returning attempt.* into selected_attempt;

    return query
    select selected_attempt.quiz_id, selected_attempt.score, selected_attempt.correct_count,
        selected_attempt.total_questions, selected_attempt.finished_at,
        greatest(0, pg_catalog.floor(pg_catalog.date_part('epoch', selected_attempt.finished_at - selected_attempt.started_at))::integer),
        points_earned, points_available;
end;
$$;

create or replace function public.get_quiz_attempt_summary(_attempt_id uuid)
returns table (
    quiz_id uuid,
    quiz_title text,
    score integer,
    correct_count integer,
    total_questions integer,
    finished_at timestamptz,
    time_spent_seconds integer,
    points_earned integer,
    points_available integer
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
    return query
    select attempt.quiz_id, attempt.quiz_title_snapshot, attempt.score, attempt.correct_count,
        attempt.total_questions, attempt.finished_at,
        greatest(0, pg_catalog.floor(pg_catalog.date_part('epoch', attempt.finished_at - attempt.started_at))::integer),
        coalesce((select pg_catalog.sum(case when answer.is_correct then snapshot.point_value else 0 end)::integer
            from public.quiz_attempt_questions snapshot
            join public.quiz_attempt_answers answer
                on answer.attempt_id = snapshot.attempt_id and answer.question_id = snapshot.question_id
            where snapshot.attempt_id = attempt.id), 0),
        coalesce((select pg_catalog.sum(snapshot.point_value)::integer
            from public.quiz_attempt_questions snapshot where snapshot.attempt_id = attempt.id), 0)
    from public.quiz_attempts attempt
    where attempt.id = _attempt_id
        and attempt.user_id = (select auth.uid())
        and attempt.finished_at is not null;
    if not found then
        raise exception 'Completed quiz attempt not found';
    end if;
end;
$$;

revoke all on function public.submit_quiz_answer(uuid, uuid, integer[]) from public, anon, authenticated;
revoke all on function public.advance_quiz_attempt(uuid) from public, anon, authenticated;
revoke all on function public.get_quiz_attempt_progress(uuid) from public, anon, authenticated;
revoke all on function public.finalize_quiz_attempt(uuid) from public, anon, authenticated;
revoke all on function public.get_quiz_attempt_summary(uuid) from public, anon, authenticated;
revoke all on function public.submit_quiz_attempt(uuid, jsonb) from public, anon, authenticated;

grant execute on function public.submit_quiz_answer(uuid, uuid, integer[]) to authenticated;
grant execute on function public.advance_quiz_attempt(uuid) to authenticated;
grant execute on function public.get_quiz_attempt_progress(uuid) to authenticated;
grant execute on function public.finalize_quiz_attempt(uuid) to authenticated;
grant execute on function public.get_quiz_attempt_summary(uuid) to authenticated;

notify pgrst, 'reload schema';
commit;
