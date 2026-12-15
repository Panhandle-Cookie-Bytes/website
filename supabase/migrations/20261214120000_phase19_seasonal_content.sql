begin;

alter table public.quizzes
    add column competition_season text
        check (
            competition_season is null
            or (
                length(pg_catalog.btrim(competition_season)) between 1 and 80
                and competition_season !~ '[[:cntrl:]]'
            )
        );

grant select (competition_season) on public.quizzes to authenticated;

create table public.quiz_question_sources (
    id uuid primary key default pg_catalog.gen_random_uuid(),
    question_id uuid not null references public.quiz_questions (id) on delete cascade,
    source_title text not null default '' check (length(source_title) <= 160),
    section_reference text not null default '' check (length(section_reference) <= 120),
    page_reference text not null default '' check (length(page_reference) <= 40),
    source_url text not null default '' check (
        length(source_url) <= 2048
        and (source_url = '' or source_url ~ '^https://[^[:space:]/?#]+([/?#][^[:space:]]*)?$')
    ),
    created_at timestamptz not null default now(),
    check (source_title <> '' or source_url <> '')
);

create index quiz_question_sources_question_idx
    on public.quiz_question_sources (question_id);

alter table public.quiz_question_sources enable row level security;
revoke all on public.quiz_question_sources from public, anon, authenticated;

create or replace function public.get_quiz_content_references(_quiz_id uuid)
returns table (
    competition_season text,
    question_position integer,
    source_title text,
    section_reference text,
    page_reference text,
    source_url text
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
    if not exists (
        select 1
        from public.quizzes quiz
        where quiz.id = _quiz_id
            and (
                public.can_edit_quiz(quiz.id)
                or (
                    quiz.status = 'published'
                    and public.can_access_quiz(quiz.id)
                )
            )
    ) then
        raise exception 'This quiz is unavailable to your account';
    end if;

    return query
    select
        quiz.competition_season,
        question.position,
        source.source_title,
        source.section_reference,
        source.page_reference,
        source.source_url
    from public.quizzes quiz
    left join public.quiz_questions question on question.quiz_id = quiz.id
    left join public.quiz_question_sources source on source.question_id = question.id
    where quiz.id = _quiz_id
    order by question.position, source.created_at, source.id;
end;
$$;

create or replace function public.set_quiz_content_references(
    _quiz_id uuid,
    _competition_season text,
    _sources jsonb
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
    source_data jsonb;
    question_position integer;
    question_id uuid;
    source_title text;
    section_reference text;
    page_reference text;
    source_url text;
    source_counts integer[] := array_fill(0, array[50]);
begin
    if not public.can_edit_quiz(_quiz_id) then
        raise exception 'You do not have permission to edit this quiz';
    end if;
    if _competition_season is not null
        and (
            length(pg_catalog.btrim(_competition_season)) not between 1 and 80
            or _competition_season ~ '[[:cntrl:]]'
        ) then
        raise exception 'Competition season must be 80 characters or fewer and contain no control characters';
    end if;
    if pg_catalog.jsonb_typeof(_sources) is distinct from 'array'
        or pg_catalog.jsonb_array_length(_sources) > 250 then
        raise exception 'Quiz sources must be a list of no more than 250 entries';
    end if;

    update public.quizzes
    set competition_season = nullif(pg_catalog.btrim(_competition_season), ''),
        updated_at = now()
    where id = _quiz_id;

    delete from public.quiz_question_sources source
    using public.quiz_questions question
    where source.question_id = question.id
        and question.quiz_id = _quiz_id;

    for source_data in
        select item.value
        from pg_catalog.jsonb_array_elements(_sources) as item(value)
    loop
        if pg_catalog.jsonb_typeof(source_data) <> 'object'
            or pg_catalog.jsonb_typeof(source_data -> 'question_position') <> 'number'
            or source_data ->> 'question_position' !~ '^[1-9][0-9]*$' then
            raise exception 'Each source must identify a valid question position';
        end if;

        question_position := (source_data ->> 'question_position')::integer;
        if question_position > 50 then
            raise exception 'A source refers to an invalid question position';
        end if;

        select question.id into question_id
        from public.quiz_questions question
        where question.quiz_id = _quiz_id
            and question.position = question_position;
        if not found then
            raise exception 'A source refers to a question that does not exist';
        end if;

        source_title := pg_catalog.btrim(coalesce(source_data ->> 'source_title', ''));
        section_reference := pg_catalog.btrim(coalesce(source_data ->> 'section_reference', ''));
        page_reference := pg_catalog.btrim(coalesce(source_data ->> 'page_reference', ''));
        source_url := pg_catalog.btrim(coalesce(source_data ->> 'source_url', ''));

        if (source_data ? 'source_title' and pg_catalog.jsonb_typeof(source_data -> 'source_title') <> 'string')
            or (source_data ? 'section_reference' and pg_catalog.jsonb_typeof(source_data -> 'section_reference') <> 'string')
            or (source_data ? 'page_reference' and pg_catalog.jsonb_typeof(source_data -> 'page_reference') <> 'string')
            or (source_data ? 'source_url' and pg_catalog.jsonb_typeof(source_data -> 'source_url') <> 'string') then
            raise exception 'Source fields must contain text';
        end if;
        if source_title = '' and source_url = ''
            or length(source_title) > 160
            or length(section_reference) > 120
            or length(page_reference) > 40
            or length(source_url) > 2048
            or (source_url <> '' and source_url !~ '^https://[^[:space:]/?#]+([/?#][^[:space:]]*)?$') then
            raise exception 'Check the source title, section, page, or HTTPS link';
        end if;

        source_counts[question_position] := source_counts[question_position] + 1;
        if source_counts[question_position] > 5 then
            raise exception 'A question can have at most five source references';
        end if;

        insert into public.quiz_question_sources (
            question_id, source_title, section_reference, page_reference, source_url
        )
        values (question_id, source_title, section_reference, page_reference, source_url);
    end loop;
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
        id, created_by, title, description, program, category, competition_season,
        difficulty, visibility, status, allow_question_preview, team_id, tags,
        cover_image_path, default_question_time_seconds, randomize_questions,
        randomize_answers, show_explanations, allow_multiple_attempts, show_correct_answers,
        allow_public_duplication, allow_team_editing
    )
    values (
        new_quiz_id, (select auth.uid()), left(source_quiz.title, 112) || ' (Copy)',
        source_quiz.description, source_quiz.program, source_quiz.category,
        source_quiz.competition_season, source_quiz.difficulty,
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

    insert into public.quiz_question_sources (
        question_id, source_title, section_reference, page_reference, source_url
    )
    select
        duplicate_question.id, source.source_title, source.section_reference,
        source.page_reference, source.source_url
    from public.quiz_question_sources source
    join public.quiz_questions original_question on original_question.id = source.question_id
    join public.quiz_questions duplicate_question
        on duplicate_question.quiz_id = new_quiz_id
        and duplicate_question.position = original_question.position
    where original_question.quiz_id = _quiz_id;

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

revoke all on function public.get_quiz_content_references(uuid) from public, anon, authenticated;
revoke all on function public.set_quiz_content_references(uuid, text, jsonb) from public, anon, authenticated;
revoke all on function public.duplicate_quiz(uuid) from public, anon, authenticated;

grant execute on function public.get_quiz_content_references(uuid) to anon, authenticated;
grant execute on function public.set_quiz_content_references(uuid, text, jsonb) to authenticated;
grant execute on function public.duplicate_quiz(uuid) to authenticated;

do $$
begin
    if not exists (
        select 1
        from pg_catalog.pg_class relation
        where relation.oid = pg_catalog.to_regclass('public.quiz_question_sources')
            and relation.relrowsecurity
    ) then
        raise exception 'Row Level Security must be enabled on public.quiz_question_sources';
    end if;
    if pg_catalog.has_table_privilege('authenticated', 'public.quiz_question_sources', 'SELECT')
        or pg_catalog.has_table_privilege('authenticated', 'public.quiz_question_sources', 'INSERT')
        or pg_catalog.has_table_privilege('authenticated', 'public.quiz_question_sources', 'UPDATE')
        or pg_catalog.has_table_privilege('authenticated', 'public.quiz_question_sources', 'DELETE') then
        raise exception 'Quiz source references must only be available through protected RPCs';
    end if;
end;
$$;

notify pgrst, 'reload schema';
commit;
