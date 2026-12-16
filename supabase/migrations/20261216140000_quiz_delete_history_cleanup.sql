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

    delete from public.quiz_attempts where quiz_id = _quiz_id;
    delete from public.live_games where quiz_id = _quiz_id;
    delete from public.team_quiz_assignments where quiz_id = _quiz_id;
    delete from public.team_quiz_member_assignments where quiz_id = _quiz_id;
    delete from public.quizzes where id = _quiz_id;
end;
$$;

notify pgrst, 'reload schema';
commit;
