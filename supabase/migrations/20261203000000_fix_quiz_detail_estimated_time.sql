begin;

create or replace function public.get_quiz_detail(_quiz_id uuid)
returns table (
    quiz_id uuid,
    title text,
    description text,
    creator_display_name text,
    creator_username text,
    associated_team text,
    program text,
    category text,
    difficulty text,
    question_count integer,
    estimated_minutes integer,
    play_count bigint,
    favorite_count bigint,
    average_rating numeric,
    rating_count bigint,
    visibility text,
    status text,
    allow_question_preview boolean,
    allow_multiple_attempts boolean,
    created_at timestamptz,
    is_favorited boolean,
    my_rating integer,
    is_creator boolean,
    tags text[],
    cover_image_path text,
    is_editor boolean
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
    if not exists (
        select 1 from public.quizzes quiz
        where quiz.id = _quiz_id
            and (
                quiz.created_by = (select auth.uid())
                or (quiz.status = 'published' and public.can_access_quiz(quiz.id))
            )
    ) then
        raise exception 'This quiz is unavailable to your account';
    end if;

    return query
    select
        quiz.id,
        quiz.title,
        quiz.description,
        case when creator.profile_visibility = 'public'
            then creator.display_name else 'Community creator' end,
        case when creator.profile_visibility = 'public' then creator.username else null end,
        (
            select pg_catalog.string_agg(team.name, ', ' order by team.name)
            from (
                select distinct public_team.name
                from public.teams public_team
                where public_team.id = quiz.team_id and public_team.visibility = 'public'
                union
                select distinct public_team.name
                from public.team_quiz_assignments assignment
                join public.teams public_team on public_team.id = assignment.team_id
                where assignment.quiz_id = quiz.id and public_team.visibility = 'public'
            ) team
        ),
        quiz.program,
        quiz.category,
        quiz.difficulty,
        (select pg_catalog.count(*)::integer from public.quiz_questions question where question.quiz_id = quiz.id),
        greatest(
            1,
            (select pg_catalog.count(*)::integer from public.quiz_questions question where question.quiz_id = quiz.id)
        ),
        (select pg_catalog.count(*) from public.quiz_attempts attempt where attempt.quiz_id = quiz.id),
        (select pg_catalog.count(*) from public.quiz_favorites favorite where favorite.quiz_id = quiz.id),
        (select pg_catalog.round(pg_catalog.avg(rating.rating)::numeric, 1)
            from public.quiz_ratings rating where rating.quiz_id = quiz.id),
        (select pg_catalog.count(*) from public.quiz_ratings rating where rating.quiz_id = quiz.id),
        quiz.visibility,
        quiz.status,
        quiz.allow_question_preview,
        quiz.allow_multiple_attempts,
        quiz.created_at,
        exists (
            select 1 from public.quiz_favorites favorite
            where favorite.quiz_id = quiz.id and favorite.user_id = (select auth.uid())
        ),
        (
            select rating.rating from public.quiz_ratings rating
            where rating.quiz_id = quiz.id and rating.user_id = (select auth.uid())
        ),
        quiz.created_by = (select auth.uid()),
        quiz.tags,
        quiz.cover_image_path,
        public.can_edit_quiz(quiz.id)
    from public.quizzes quiz
    join public.profiles creator on creator.id = quiz.created_by
    where quiz.id = _quiz_id;
end;
$$;

notify pgrst, 'reload schema';
commit;
