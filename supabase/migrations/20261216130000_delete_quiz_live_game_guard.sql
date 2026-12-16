begin;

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
        select 1 from public.live_games game where game.quiz_id = _quiz_id
    ) then
        raise exception 'This quiz has live-game history and cannot be deleted. Unpublish it instead';
    end if;
    if exists (
        select 1 from public.team_quiz_assignments assignment where assignment.quiz_id = _quiz_id
    ) then
        raise exception 'Remove this quiz from team assignments before deleting it';
    end if;

    delete from public.quizzes where id = _quiz_id;
end;
$$;

notify pgrst, 'reload schema';
commit;
