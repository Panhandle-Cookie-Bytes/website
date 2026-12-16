begin;

grant select (owner_role) on public.teams to authenticated;
grant select (can_assign_quizzes) on public.team_members to authenticated;

notify pgrst, 'reload schema';
commit;
