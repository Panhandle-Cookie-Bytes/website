begin;

create or replace function public.assign_quiz_to_all_students(
    _team_id uuid,
    _quiz_id uuid,
    _due_at timestamptz default null
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
    caller_role text;
    target_quiz public.quizzes%rowtype;
    assigned_count integer;
begin
    perform 1
    from public.teams team
    where team.id = _team_id
    for update;
    if not found then
        raise exception 'This team could not be found';
    end if;

    caller_role := coalesce(public.get_team_role(_team_id), '');
    if caller_role not in ('owner', 'coach')
        and not exists (
            select 1
            from public.team_members member
            where member.team_id = _team_id
                and member.user_id = (select auth.uid())
                and member.role = 'student'
                and member.can_assign_quizzes
        ) then
        raise exception 'A coach must approve quiz assignment access for your account';
    end if;

    select quiz.* into target_quiz
    from public.quizzes quiz
    where quiz.id = _quiz_id
        and quiz.status = 'published';
    if not found
        or (target_quiz.visibility = 'private' and target_quiz.created_by <> (select auth.uid())) then
        raise exception 'Choose an accessible published quiz';
    end if;
    if target_quiz.visibility = 'team' and target_quiz.team_id is distinct from _team_id then
        raise exception 'This quiz is not available to the selected team';
    end if;
    if _due_at is not null and _due_at <= now() then
        raise exception 'The due date must be in the future';
    end if;

    insert into public.team_quiz_member_assignments (
        team_id,
        quiz_id,
        assigned_to_user_id,
        assigned_by,
        due_at
    )
    select _team_id,
        _quiz_id,
        member.user_id,
        (select auth.uid()),
        _due_at
    from public.team_members member
    join public.teams team on team.id = member.team_id
    where member.team_id = _team_id
        and (
            member.role = 'student'
            or (member.role = 'owner' and team.owner_role = 'student')
        )
    on conflict (team_id, quiz_id, assigned_to_user_id) do update
    set assigned_by = excluded.assigned_by,
        due_at = excluded.due_at,
        assigned_at = now();

    get diagnostics assigned_count = row_count;
    if assigned_count = 0 then
        raise exception 'This team has no students to assign the quiz to';
    end if;

    return assigned_count;
end;
$$;

revoke all on function public.assign_quiz_to_all_students(uuid, uuid, timestamptz) from public, anon, authenticated;
grant execute on function public.assign_quiz_to_all_students(uuid, uuid, timestamptz) to authenticated;

notify pgrst, 'reload schema';
commit;
