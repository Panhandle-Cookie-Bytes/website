begin;

alter table public.team_quiz_member_assignments
    add column if not exists email_sent_at timestamptz,
    add column if not exists email_last_attempt_at timestamptz,
    add column if not exists email_last_error text;

update public.team_quiz_member_assignments
set email_sent_at = assigned_at
where email_sent_at is null;

create or replace function public.reset_team_quiz_assignment_email_tracking()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
    if new.assigned_at is distinct from old.assigned_at then
        new.email_sent_at := null;
        new.email_last_attempt_at := null;
        new.email_last_error := null;
    end if;
    return new;
end;
$$;

revoke all on function public.reset_team_quiz_assignment_email_tracking() from public, anon, authenticated;
drop trigger if exists reset_team_quiz_assignment_email_tracking on public.team_quiz_member_assignments;
create trigger reset_team_quiz_assignment_email_tracking
    before update of assigned_at on public.team_quiz_member_assignments
    for each row execute function public.reset_team_quiz_assignment_email_tracking();

notify pgrst, 'reload schema';
commit;
