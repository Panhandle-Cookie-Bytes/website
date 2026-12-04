begin;

drop function public.get_live_game_snapshot(uuid);

create function public.get_live_game_snapshot(_game_id uuid)
returns table (
    game_id uuid,
    quiz_id uuid,
    quiz_title text,
    host_display_name text,
    is_host boolean,
    join_code text,
    status text,
    current_question_position integer,
    question_count integer,
    question_prompt text,
    question_options text[],
    question_started_at timestamptz,
    question_deadline timestamptz,
    player_display_name text,
    player_score integer,
    player_streak integer,
    is_current_user boolean,
    has_answered_current_question boolean,
    own_selected_option_index integer,
    server_now timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
    if (select auth.uid()) is null or not public.is_live_game_member(_game_id) then
        raise exception 'This game is unavailable to your account';
    end if;

    return query
    select
        g.id,
        g.quiz_id,
        qz.title,
        host_profile.display_name,
        secret.host_user_id = (select auth.uid()),
        case when secret.host_user_id = (select auth.uid()) then secret.join_code else null end,
        g.status,
        g.current_question_position,
        (select pg_catalog.count(*)::integer from public.live_game_questions qcount where qcount.game_id = g.id),
        question.prompt,
        question.options,
        g.question_started_at,
        g.question_deadline,
        player.display_name,
        player.score,
        player.current_streak,
        coalesce(player.user_id = (select auth.uid()), false),
        (answer.player_id is not null),
        case when player.user_id = (select auth.uid()) then answer.selected_option_index else null end,
        statement_timestamp()
    from public.live_games g
    join public.quizzes qz on qz.id = g.quiz_id
    join public.live_game_secrets secret on secret.game_id = g.id
    join public.profiles host_profile on host_profile.id = secret.host_user_id
    left join public.live_game_questions question
        on question.game_id = g.id and question.position = g.current_question_position
    left join public.live_game_players player on player.game_id = g.id
    left join public.live_game_answers answer
        on answer.game_id = g.id
        and answer.player_id = player.id
        and answer.question_id = question.id
    where g.id = _game_id
    order by player.score desc nulls last, player.joined_at asc;
end;
$$;

revoke all on function public.get_live_game_snapshot(uuid) from public, anon, authenticated;
grant execute on function public.get_live_game_snapshot(uuid) to authenticated;

notify pgrst, 'reload schema';
commit;
