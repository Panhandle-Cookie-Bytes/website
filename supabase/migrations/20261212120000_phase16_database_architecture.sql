begin;

create index if not exists team_invitations_created_by_idx
    on public.team_invitations (created_by);
create index if not exists quizzes_team_id_idx
    on public.quizzes (team_id)
    where team_id is not null;
create index if not exists team_quiz_assignments_assigned_by_idx
    on public.team_quiz_assignments (assigned_by);
create index if not exists live_game_players_user_id_idx
    on public.live_game_players (user_id, game_id);
create index if not exists user_achievement_progress_achievement_idx
    on public.user_achievement_progress (achievement_id, user_id);

do $$
declare
    table_name text;
begin
    foreach table_name in array array[
        'profiles',
        'teams',
        'team_members',
        'team_invitations',
        'team_invitation_lookup_limits',
        'quizzes',
        'quiz_questions',
        'team_quiz_assignments',
        'quiz_attempts',
        'quiz_attempt_answers',
        'quiz_attempt_questions',
        'quiz_favorites',
        'quiz_ratings',
        'quiz_media_references',
        'live_games',
        'live_game_secrets',
        'live_game_players',
        'live_game_questions',
        'live_game_answers',
        'live_game_join_rate_limits',
        'achievement_definitions',
        'user_achievement_progress'
    ]
    loop
        if not exists (
            select 1
            from pg_catalog.pg_class relation
            where relation.oid = pg_catalog.to_regclass('public.' || table_name)
                and relation.relrowsecurity
        ) then
            raise exception 'Row Level Security must be enabled on public.%', table_name;
        end if;
    end loop;
end;
$$;

notify pgrst, 'reload schema';
commit;
