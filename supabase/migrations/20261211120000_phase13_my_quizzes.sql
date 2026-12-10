begin;

create table public.quiz_media_references (
    quiz_id uuid not null references public.quizzes (id) on delete cascade,
    image_path text not null,
    primary key (quiz_id, image_path)
);
alter table public.quiz_media_references enable row level security;
revoke all on public.quiz_media_references from public, anon, authenticated;

create or replace function public.quiz_can_use_media_path(_quiz_id uuid, _path text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
    select exists (
        select 1
        from public.quiz_media_references reference
        where reference.quiz_id = _quiz_id
            and reference.image_path = _path
    );
$$;

create or replace function public.get_my_favorite_quizzes()
returns setof public.quizzes
language sql
stable
security definer
set search_path = ''
as $$
    select quiz.*
    from public.quiz_favorites favorite
    join public.quizzes quiz on quiz.id = favorite.quiz_id
    where favorite.user_id = (select auth.uid())
        and public.can_access_quiz(quiz.id)
    order by favorite.created_at desc;
$$;

create or replace function public.get_quiz_management_stats(_quiz_id uuid)
returns table (
    attempt_count bigint,
    completed_count bigint,
    average_score numeric,
    best_score integer,
    question_count integer,
    favorite_count bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
    if not public.can_edit_quiz(_quiz_id) then
        raise exception 'You do not have permission to view this quiz''s statistics';
    end if;

    return query
    select
        (select pg_catalog.count(*) from public.quiz_attempts attempt where attempt.quiz_id = _quiz_id),
        (select pg_catalog.count(*) from public.quiz_attempts attempt
            where attempt.quiz_id = _quiz_id and attempt.finished_at is not null),
        (select pg_catalog.round(pg_catalog.avg(attempt.score), 1) from public.quiz_attempts attempt
            where attempt.quiz_id = _quiz_id and attempt.finished_at is not null),
        (select pg_catalog.max(attempt.score) from public.quiz_attempts attempt
            where attempt.quiz_id = _quiz_id and attempt.finished_at is not null),
        (select pg_catalog.count(*)::integer from public.quiz_questions question where question.quiz_id = _quiz_id),
        (select pg_catalog.count(*) from public.quiz_favorites favorite where favorite.quiz_id = _quiz_id);
end;
$$;

create or replace function public.set_quiz_status(_quiz_id uuid, _status text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
    if _status is null or _status not in ('draft', 'published') then
        raise exception 'Choose a valid quiz status';
    end if;
    perform 1 from public.quizzes quiz where quiz.id = _quiz_id for update;
    if not found then
        raise exception 'This quiz could not be found';
    end if;
    if not public.can_edit_quiz(_quiz_id) then
        raise exception 'You do not have permission to change this quiz''s status';
    end if;
    if _status = 'published' and not exists (
        select 1 from public.quiz_questions question where question.quiz_id = _quiz_id
    ) then
        raise exception 'Add at least one question before publishing this quiz';
    end if;
    if _status = 'draft' and exists (
        select 1 from public.team_quiz_assignments assignment where assignment.quiz_id = _quiz_id
    ) then
        raise exception 'Remove this quiz from team assignments before unpublishing it';
    end if;

    update public.quizzes
    set status = _status,
        updated_at = now()
    where id = _quiz_id;
end;
$$;

create or replace function public.duplicate_quiz(_quiz_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
    source_quiz public.quizzes%rowtype;
    new_quiz_id uuid := pg_catalog.gen_random_uuid();
begin
    if (select auth.uid()) is null
        or coalesce((
            select account.is_anonymous
            from auth.users account
            where account.id = (select auth.uid())
        ), true) then
        raise exception 'A personal account is required to duplicate a quiz';
    end if;

    select quiz.* into source_quiz
    from public.quizzes quiz
    where quiz.id = _quiz_id
    for share;
    if not found then
        raise exception 'This quiz could not be found';
    end if;
    if not public.can_edit_quiz(_quiz_id)
        and not (
            source_quiz.status = 'published'
            and source_quiz.visibility = 'public'
            and source_quiz.allow_public_duplication
        ) then
        raise exception 'You do not have permission to duplicate this quiz';
    end if;

    insert into public.quizzes (
        id, created_by, title, description, program, category, difficulty, visibility, status,
        allow_question_preview, team_id, tags, cover_image_path, default_question_time_seconds,
        randomize_questions, randomize_answers, show_explanations, allow_multiple_attempts,
        show_correct_answers, allow_public_duplication, allow_team_editing
    )
    values (
        new_quiz_id, (select auth.uid()), left(source_quiz.title, 112) || ' (Copy)',
        source_quiz.description, source_quiz.program, source_quiz.category, source_quiz.difficulty,
        'private', 'draft', false, null, source_quiz.tags, source_quiz.cover_image_path,
        source_quiz.default_question_time_seconds, source_quiz.randomize_questions,
        source_quiz.randomize_answers, source_quiz.show_explanations,
        source_quiz.allow_multiple_attempts, source_quiz.show_correct_answers, false, false
    );

    insert into public.quiz_questions (
        quiz_id, position, prompt, options, correct_option_index, correct_option_indices,
        explanation, question_type, image_path, point_value, time_limit_seconds
    )
    select
        new_quiz_id, question.position, question.prompt, question.options,
        question.correct_option_index, question.correct_option_indices, question.explanation,
        question.question_type, question.image_path, question.point_value, question.time_limit_seconds
    from public.quiz_questions question
    where question.quiz_id = _quiz_id
    order by question.position;

    insert into public.quiz_media_references (quiz_id, image_path)
    select new_quiz_id, media.image_path
    from (
        select question.image_path
        from public.quiz_questions question
        where question.quiz_id = _quiz_id and question.image_path is not null
        union
        select source_quiz.cover_image_path
        where source_quiz.cover_image_path is not null
    ) media;

    return new_quiz_id;
end;
$$;

create or replace function public.replace_quiz_questions(_quiz_id uuid, _questions jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
    question_record record;
    question_data jsonb;
    question_position integer;
    question_kind text;
    option_count integer;
    correct_indices integer[];
    image_path_value text;
    options_value text[];
begin
    if not public.can_edit_quiz(_quiz_id) then
        raise exception 'You do not have permission to edit this quiz';
    end if;
    if pg_catalog.jsonb_typeof(_questions) is distinct from 'array'
        or pg_catalog.jsonb_array_length(_questions) not between 1 and 50 then
        raise exception 'A quiz must contain between 1 and 50 questions';
    end if;

    delete from public.quiz_questions question where question.quiz_id = _quiz_id;

    for question_record in
        select item.value, item.ordinality
        from pg_catalog.jsonb_array_elements(_questions) with ordinality as item(value, ordinality)
        order by item.ordinality
    loop
        question_data := question_record.value;
        question_position := question_record.ordinality::integer;
        question_kind := coalesce(question_data ->> 'question_type', 'multiple_choice');

        if pg_catalog.jsonb_typeof(question_data) <> 'object'
            or pg_catalog.jsonb_typeof(question_data -> 'prompt') <> 'string'
            or length(pg_catalog.btrim(question_data ->> 'prompt')) not between 1 and 500
            or question_kind not in ('multiple_choice', 'true_false', 'multiple_select', 'image_multiple_choice')
            or pg_catalog.jsonb_typeof(question_data -> 'options') is distinct from 'array'
            or pg_catalog.jsonb_typeof(question_data -> 'correct_indices') is distinct from 'array'
            or pg_catalog.jsonb_typeof(question_data -> 'point_value') is distinct from 'number' then
            raise exception 'Question % has invalid text, type, choices, or point value', question_position;
        end if;

        option_count := pg_catalog.jsonb_array_length(question_data -> 'options');
        if option_count not between 2 and 6
            or exists (
                select 1
                from pg_catalog.jsonb_array_elements(question_data -> 'options') as option_item(value)
                where pg_catalog.jsonb_typeof(option_item.value) <> 'string'
                    or length(pg_catalog.btrim(option_item.value #>> '{}')) not between 1 and 200
            ) then
            raise exception 'Question % must have between 2 and 6 non-empty answer options', question_position;
        end if;
        if question_kind = 'true_false'
            and (question_data -> 'options') <> '["True", "False"]'::jsonb then
            raise exception 'True-or-false questions must use the True and False choices';
        end if;

        select pg_catalog.array_agg(index_value::integer order by index_value::integer)
        into correct_indices
        from pg_catalog.jsonb_array_elements_text(question_data -> 'correct_indices') as answer(index_value);
        if correct_indices is null
            or pg_catalog.cardinality(correct_indices) < 1
            or (select pg_catalog.count(distinct index_value) from pg_catalog.unnest(correct_indices) as values(index_value))
                <> pg_catalog.cardinality(correct_indices)
            or exists (
                select 1 from pg_catalog.unnest(correct_indices) as values(index_value)
                where index_value < 0 or index_value >= option_count
            )
            or (
                question_kind <> 'multiple_select'
                and pg_catalog.cardinality(correct_indices) <> 1
            )
            or exists (
                select 1
                from pg_catalog.jsonb_array_elements(question_data -> 'correct_indices') as answer(value)
                where pg_catalog.jsonb_typeof(answer.value) <> 'number'
                    or answer.value #>> '{}' !~ '^(0|[1-9][0-9]*)$'
            ) then
            raise exception 'Question % has invalid correct choices', question_position;
        end if;

        if (question_data ->> 'point_value') !~ '^[0-9]+$'
            or (question_data ->> 'point_value')::integer not between 1 and 100 then
            raise exception 'Question % must be worth between 1 and 100 points', question_position;
        end if;
        if question_data ? 'explanation'
            and (pg_catalog.jsonb_typeof(question_data -> 'explanation') <> 'string'
                or length(question_data ->> 'explanation') > 1000) then
            raise exception 'Question % has an invalid explanation', question_position;
        end if;
        if question_data ? 'time_limit_seconds'
            and question_data -> 'time_limit_seconds' <> 'null'::jsonb
            and (
                pg_catalog.jsonb_typeof(question_data -> 'time_limit_seconds') <> 'number'
                or (question_data ->> 'time_limit_seconds') !~ '^[0-9]+$'
                or (question_data ->> 'time_limit_seconds')::integer not between 5 and 600
            ) then
            raise exception 'Question % has an invalid time limit', question_position;
        end if;

        image_path_value := nullif(pg_catalog.btrim(question_data ->> 'image_path'), '');
        if image_path_value is not null
            and image_path_value !~ ('^' || (select auth.uid())::text || '/' || _quiz_id::text || '/[0-9a-f-]{36}\.(jpg|png|webp)$')
            and not public.quiz_can_use_media_path(_quiz_id, image_path_value) then
            raise exception 'Question % has an invalid image', question_position;
        end if;
        if question_kind = 'image_multiple_choice' and image_path_value is null then
            raise exception 'Image-based questions need an image';
        end if;

        select pg_catalog.array_agg(pg_catalog.btrim(option_item.value #>> '{}') order by option_item.ordinality)
        into options_value
        from pg_catalog.jsonb_array_elements(question_data -> 'options')
            with ordinality as option_item(value, ordinality);

        insert into public.quiz_questions (
            quiz_id, position, prompt, options, correct_option_index, correct_option_indices,
            explanation, question_type, image_path, point_value, time_limit_seconds
        )
        values (
            _quiz_id,
            question_position,
            pg_catalog.btrim(question_data ->> 'prompt'),
            options_value,
            correct_indices[1],
            correct_indices,
            pg_catalog.btrim(coalesce(question_data ->> 'explanation', '')),
            question_kind,
            image_path_value,
            (question_data ->> 'point_value')::integer,
            case
                when question_data -> 'time_limit_seconds' is null
                    or question_data -> 'time_limit_seconds' = 'null'::jsonb then null
                else (question_data ->> 'time_limit_seconds')::integer
            end
        );
    end loop;
end;
$$;

create or replace function public.update_quiz(
    _quiz_id uuid,
    _title text,
    _description text,
    _program text,
    _category text,
    _visibility text,
    _status text,
    _difficulty text,
    _allow_question_preview boolean,
    _team_id uuid,
    _tags text[],
    _cover_image_path text,
    _default_question_time_seconds integer,
    _randomize_questions boolean,
    _randomize_answers boolean,
    _show_explanations boolean,
    _allow_multiple_attempts boolean,
    _show_correct_answers boolean,
    _allow_public_duplication boolean,
    _allow_team_editing boolean,
    _questions jsonb
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
    normalized_tags text[];
begin
    perform 1 from public.quizzes quiz where quiz.id = _quiz_id for update;
    if not found or not public.can_edit_quiz(_quiz_id) then
        raise exception 'You do not have permission to edit this quiz';
    end if;
    if length(pg_catalog.btrim(coalesce(_title, ''))) not between 1 and 120
        or length(coalesce(_description, '')) > 1000
        or _program not in ('FLL', 'FTC', 'FRC', 'General FIRST')
        or _category not in (
            'Game Rules', 'Robot Missions', 'Engineering', 'Programming', 'CAD',
            'Electronics', 'Mechanical Design', 'Safety', 'Scouting',
            'Team Knowledge', 'Teammate Trivia', 'General Robotics'
        )
        or _visibility not in ('private', 'team', 'public')
        or _status not in ('draft', 'published')
        or _difficulty not in ('Beginner', 'Intermediate', 'Advanced', 'Expert')
        or _default_question_time_seconds not between 0 and 600 then
        raise exception 'Check the quiz details, visibility, difficulty, and default question time';
    end if;
    if _visibility = 'team' and _team_id is null then
        raise exception 'Choose a team for a team-only quiz';
    end if;
    if _team_id is not null and not public.is_team_member(_team_id) then
        raise exception 'You must belong to the selected team';
    end if;
    if coalesce(_allow_public_duplication, false) and _visibility <> 'public' then
        raise exception 'Only public quizzes can allow duplication';
    end if;
    if coalesce(pg_catalog.cardinality(_tags), 0) > 10
        or exists (
            select 1 from pg_catalog.unnest(coalesce(_tags, '{}'::text[])) as tag(value)
            where length(pg_catalog.btrim(tag.value)) not between 1 and 30
        ) then
        raise exception 'Use up to 10 tags, each between 1 and 30 characters';
    end if;

    select coalesce(pg_catalog.array_agg(distinct pg_catalog.btrim(tag.value) order by pg_catalog.btrim(tag.value)), '{}')
    into normalized_tags
    from pg_catalog.unnest(coalesce(_tags, '{}'::text[])) as tag(value);

    if _cover_image_path is not null
        and _cover_image_path !~ ('^' || (select auth.uid())::text || '/' || _quiz_id::text || '/[0-9a-f-]{36}\.(jpg|png|webp)$')
        and not public.quiz_can_use_media_path(_quiz_id, _cover_image_path) then
        raise exception 'The cover image is invalid';
    end if;

    if (_status <> 'published' or _visibility = 'private') and exists (
        select 1 from public.team_quiz_assignments assignment where assignment.quiz_id = _quiz_id
    ) then
        raise exception 'Remove this quiz from team assignments before unpublishing it or making it private';
    end if;

    update public.quizzes
    set title = pg_catalog.btrim(_title),
        description = pg_catalog.btrim(coalesce(_description, '')),
        program = _program,
        category = _category,
        visibility = _visibility,
        status = _status,
        difficulty = _difficulty,
        allow_question_preview = coalesce(_allow_question_preview, false),
        team_id = _team_id,
        tags = normalized_tags,
        cover_image_path = _cover_image_path,
        default_question_time_seconds = _default_question_time_seconds,
        randomize_questions = coalesce(_randomize_questions, false),
        randomize_answers = coalesce(_randomize_answers, false),
        show_explanations = coalesce(_show_explanations, true),
        allow_multiple_attempts = coalesce(_allow_multiple_attempts, true),
        show_correct_answers = coalesce(_show_correct_answers, true),
        allow_public_duplication = coalesce(_allow_public_duplication, false),
        allow_team_editing = coalesce(_allow_team_editing, false),
        updated_at = now()
    where id = _quiz_id;

    perform public.replace_quiz_questions(_quiz_id, _questions);
end;
$$;

create or replace function public.delete_quiz(_quiz_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
    if (select auth.uid()) is null or not exists (
        select 1 from public.quizzes quiz
        where quiz.id = _quiz_id and quiz.created_by = (select auth.uid())
    ) then
        raise exception 'Only the quiz creator can delete this quiz';
    end if;

    perform 1 from public.quizzes quiz where quiz.id = _quiz_id for update;
    if exists (
        select 1 from public.quiz_attempts attempt where attempt.quiz_id = _quiz_id
    ) then
        raise exception 'This quiz has attempt history and cannot be deleted. Unpublish it instead';
    end if;
    if exists (
        select 1 from public.team_quiz_assignments assignment where assignment.quiz_id = _quiz_id
    ) then
        raise exception 'Remove this quiz from team assignments before deleting it';
    end if;

    delete from public.quizzes where id = _quiz_id;
end;
$$;

create or replace function public.can_read_quiz_media(_path text)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
    path_parts text[] := storage.foldername(_path);
    media_quiz_id uuid;
begin
    if path_parts is null or pg_catalog.cardinality(path_parts) < 2 then
        return false;
    end if;
    if path_parts[1] = (select auth.uid())::text then
        return true;
    end if;
    if path_parts[2] !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
        return false;
    end if;

    media_quiz_id := path_parts[2]::uuid;
    return public.can_access_quiz(media_quiz_id)
        or exists (
            select 1
            from public.quiz_questions question
            where question.image_path = _path
                and public.can_access_quiz(question.quiz_id)
        )
        or exists (
            select 1
            from public.quizzes quiz
            where quiz.cover_image_path = _path
                and public.can_access_quiz(quiz.id)
        )
        or exists (
            select 1
            from public.quiz_media_references reference
            join public.quizzes quiz on quiz.id = reference.quiz_id
            where reference.image_path = _path
                and public.can_access_quiz(quiz.id)
        )
        or exists (
            select 1
            from public.quiz_attempt_questions snapshot
            join public.quiz_attempts attempt on attempt.id = snapshot.attempt_id
            where snapshot.image_path = _path
                and attempt.user_id = (select auth.uid())
        );
end;
$$;

revoke all on function public.quiz_can_use_media_path(uuid, text) from public, anon, authenticated;
revoke all on function public.replace_quiz_questions(uuid, jsonb) from public, anon, authenticated;
revoke all on function public.update_quiz(
    uuid, text, text, text, text, text, text, text, boolean, uuid, text[], text, integer,
    boolean, boolean, boolean, boolean, boolean, boolean, boolean, jsonb
) from public, anon, authenticated;
revoke all on function public.get_my_favorite_quizzes() from public, anon, authenticated;
revoke all on function public.get_quiz_management_stats(uuid) from public, anon, authenticated;
revoke all on function public.set_quiz_status(uuid, text) from public, anon, authenticated;
revoke all on function public.duplicate_quiz(uuid) from public, anon, authenticated;
revoke all on function public.delete_quiz(uuid) from public, anon, authenticated;
revoke all on function public.can_read_quiz_media(text) from public, anon;

grant execute on function public.update_quiz(
    uuid, text, text, text, text, text, text, text, boolean, uuid, text[], text, integer,
    boolean, boolean, boolean, boolean, boolean, boolean, boolean, jsonb
) to authenticated;
grant execute on function public.get_my_favorite_quizzes() to authenticated;
grant execute on function public.get_quiz_management_stats(uuid) to authenticated;
grant execute on function public.set_quiz_status(uuid, text) to authenticated;
grant execute on function public.duplicate_quiz(uuid) to authenticated;
grant execute on function public.delete_quiz(uuid) to authenticated;
grant execute on function public.can_read_quiz_media(text) to anon, authenticated;

notify pgrst, 'reload schema';
commit;
