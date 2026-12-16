begin;

do $$
begin
    if exists (
        select member.user_id
        from public.team_members member
        group by member.user_id
        having pg_catalog.count(*) > 8
    ) then
        raise exception 'Some accounts already belong to more than 8 teams. Remove excess memberships, then rerun this migration.';
    end if;
end;
$$;

alter table public.teams
    add column if not exists owner_role text not null default 'coach'
        check (owner_role in ('coach', 'student'));

alter table public.team_members
    add column if not exists can_assign_quizzes boolean not null default false;

grant select (owner_role) on public.teams to authenticated;
grant select (can_assign_quizzes) on public.team_members to authenticated;

update public.team_members
set can_assign_quizzes = true
where role in ('owner', 'coach');

alter table public.quiz_questions
    drop constraint if exists quiz_questions_point_value_check;

update public.quiz_questions
set point_value = 1000,
    time_limit_seconds = coalesce(time_limit_seconds, 30);

alter table public.quiz_questions
    add constraint quiz_questions_point_value_check
        check (point_value in (0, 1000, 2000));

alter table public.quiz_attempt_questions
    drop constraint if exists quiz_attempt_questions_point_value_check,
    add constraint quiz_attempt_questions_point_value_check
        check (point_value between 0 and 2000);

alter table public.live_game_questions
    drop constraint if exists live_game_questions_point_value_check,
    add constraint live_game_questions_point_value_check
        check (point_value between 0 and 2000),
    add column if not exists time_limit_seconds integer
        check (time_limit_seconds in (10, 20, 30, 45, 60));

update public.live_game_questions
set point_value = 1000;

alter table public.quiz_questions
    alter column point_value set default 1000,
    alter column time_limit_seconds set default 30;

alter table public.quiz_attempt_questions
    alter column point_value set default 1000,
    alter column time_limit_seconds set default 30;

create table public.team_quiz_member_assignments (
    id uuid primary key default pg_catalog.gen_random_uuid(),
    team_id uuid not null,
    quiz_id uuid not null references public.quizzes (id) on delete cascade,
    assigned_to_user_id uuid not null,
    assigned_by uuid not null references public.profiles (id) on delete cascade,
    due_at timestamptz,
    assigned_at timestamptz not null default now(),
    unique (team_id, quiz_id, assigned_to_user_id),
    foreign key (team_id, assigned_to_user_id)
        references public.team_members (team_id, user_id) on delete cascade,
    check (due_at is null or due_at > assigned_at)
);

create index team_quiz_member_assignments_target_idx
    on public.team_quiz_member_assignments (assigned_to_user_id, assigned_at desc);
create index team_quiz_member_assignments_team_idx
    on public.team_quiz_member_assignments (team_id, assigned_at desc);

alter table public.team_quiz_member_assignments enable row level security;
revoke all on public.team_quiz_member_assignments from public, anon, authenticated;

create or replace function public.enforce_account_team_limit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
    membership_count integer;
begin
    perform 1
    from public.profiles profile
    where profile.id = new.user_id
    for update;
    if not found then
        raise exception 'A valid account is required to join a team';
    end if;

    select pg_catalog.count(*)::integer
    into membership_count
    from public.team_members member
    where member.user_id = new.user_id;
    if membership_count >= 8 then
        raise exception 'Accounts can join up to 8 teams';
    end if;
    return new;
end;
$$;

revoke all on function public.enforce_account_team_limit() from public, anon, authenticated;
drop trigger if exists enforce_account_team_limit on public.team_members;
create trigger enforce_account_team_limit
    before insert on public.team_members
    for each row execute function public.enforce_account_team_limit();

create or replace function public.set_team_owner_role(_team_id uuid, _owner_role text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
    if _owner_role not in ('coach', 'student') then
        raise exception 'Choose coach or student for the team owner role';
    end if;
    update public.teams team
    set owner_role = _owner_role,
        updated_at = now()
    where team.id = _team_id
        and team.owner_id = (select auth.uid());
    if not found then
        raise exception 'Only the team owner can update the owner role';
    end if;
end;
$$;

create or replace function public.create_team(
    _name text,
    _team_number text,
    _program text,
    _description text,
    _visibility text,
    _owner_role text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
    new_team_id uuid;
begin
    if _owner_role not in ('coach', 'student') then
        raise exception 'Choose coach or student for the team owner role';
    end if;
    new_team_id := public.create_team(_name, _team_number, _program, _description, _visibility);
    update public.teams team
    set owner_role = _owner_role
    where team.id = new_team_id and team.owner_id = (select auth.uid());
    return new_team_id;
end;
$$;

create or replace function public.update_team(
    _team_id uuid,
    _name text,
    _team_number text,
    _program text,
    _description text,
    _visibility text,
    _owner_role text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
    if _owner_role not in ('coach', 'student') then
        raise exception 'Choose coach or student for the team owner role';
    end if;
    perform public.update_team(_team_id, _name, _team_number, _program, _description, _visibility);
    if not exists (
        select 1 from public.teams team
        where team.id = _team_id and team.owner_id = (select auth.uid())
    ) then
        raise exception 'Only the team owner can update the owner role';
    end if;
    update public.teams
    set owner_role = _owner_role
    where id = _team_id;
end;
$$;

create or replace function public.sync_team_owner_role()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
    if new.role = 'owner' and old.role in ('coach', 'student') then
        update public.teams
        set owner_role = old.role
        where id = new.team_id;
    end if;
    return new;
end;
$$;

revoke all on function public.sync_team_owner_role() from public, anon, authenticated;
drop trigger if exists sync_team_owner_role on public.team_members;
create trigger sync_team_owner_role
    before update of role on public.team_members
    for each row execute function public.sync_team_owner_role();

create or replace function public.sync_team_assignment_approval()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
    if new.role = 'student' and old.role <> 'student' then
        new.can_assign_quizzes := false;
    elsif new.role in ('owner', 'coach') then
        new.can_assign_quizzes := true;
    end if;
    return new;
end;
$$;

revoke all on function public.sync_team_assignment_approval() from public, anon, authenticated;
drop trigger if exists sync_team_assignment_approval on public.team_members;
create trigger sync_team_assignment_approval
    before update of role on public.team_members
    for each row execute function public.sync_team_assignment_approval();

create or replace function public.set_team_member_quiz_assignment_approval(
    _team_id uuid,
    _user_id uuid,
    _approved boolean
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
    if coalesce(public.get_team_role(_team_id), '') not in ('owner', 'coach') then
        raise exception 'Only a team owner or coach can approve quiz assignment access';
    end if;
    update public.team_members member
    set can_assign_quizzes = coalesce(_approved, false)
    where member.team_id = _team_id
        and member.user_id = _user_id
        and member.role = 'student';
    if not found then
        raise exception 'Choose a student on this team';
    end if;
end;
$$;

create or replace function public.assign_quiz_to_member(
    _team_id uuid,
    _quiz_id uuid,
    _user_id uuid,
    _due_at timestamptz default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
    caller_role text;
    target_quiz public.quizzes%rowtype;
    assignment_id uuid;
begin
    perform 1 from public.teams team where team.id = _team_id for update;
    if not found then
        raise exception 'This team could not be found';
    end if;

    caller_role := coalesce(public.get_team_role(_team_id), '');
    if caller_role not in ('owner', 'coach')
        and not exists (
            select 1 from public.team_members member
            where member.team_id = _team_id
                and member.user_id = (select auth.uid())
                and member.role = 'student'
                and member.can_assign_quizzes
        ) then
        raise exception 'A coach must approve quiz assignment access for your account';
    end if;
    if not exists (
        select 1 from public.team_members member
        where member.team_id = _team_id
            and member.user_id = _user_id
            and member.role = 'student'
    ) then
        raise exception 'Choose a student on this team';
    end if;

    select quiz.* into target_quiz
    from public.quizzes quiz
    where quiz.id = _quiz_id and quiz.status = 'published';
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
        team_id, quiz_id, assigned_to_user_id, assigned_by, due_at
    )
    values (_team_id, _quiz_id, _user_id, (select auth.uid()), _due_at)
    on conflict (team_id, quiz_id, assigned_to_user_id) do update
    set assigned_by = excluded.assigned_by,
        due_at = excluded.due_at,
        assigned_at = now()
    returning id into assignment_id;
    return assignment_id;
end;
$$;

create or replace function public.remove_quiz_member_assignment(_assignment_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
    target_assignment public.team_quiz_member_assignments%rowtype;
begin
    select assignment.* into target_assignment
    from public.team_quiz_member_assignments assignment
    where assignment.id = _assignment_id
    for update;
    if not found then
        return;
    end if;
    if coalesce(public.get_team_role(target_assignment.team_id), '') not in ('owner', 'coach') then
        raise exception 'Only a team owner or coach can remove an assignment';
    end if;
    delete from public.team_quiz_member_assignments where id = _assignment_id;
end;
$$;

create or replace function public.get_team_member_assignment_stats(_team_id uuid)
returns table (
    assignment_id uuid,
    quiz_id uuid,
    quiz_title text,
    program text,
    category text,
    due_at timestamptz,
    assigned_at timestamptz,
    assigned_to_user_id uuid,
    member_display_name text,
    attempt_count bigint,
    average_score numeric,
    best_score integer,
    latest_score integer,
    correct_answers bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
    caller_role text;
begin
    caller_role := coalesce(public.get_team_role(_team_id), '');
    if caller_role not in ('owner', 'coach')
        and not public.is_team_member(_team_id) then
        raise exception 'This team is unavailable to your account';
    end if;

    return query
    select assignment.id,
        quiz.id,
        quiz.title,
        quiz.program,
        quiz.category,
        assignment.due_at,
        assignment.assigned_at,
        assignment.assigned_to_user_id,
        profile.display_name,
        coalesce(stats.attempt_count, 0)::bigint,
        stats.average_score,
        stats.best_score,
        stats.latest_score,
        coalesce(stats.correct_answers, 0)::bigint
    from public.team_quiz_member_assignments assignment
    join public.quizzes quiz on quiz.id = assignment.quiz_id
    join public.profiles profile on profile.id = assignment.assigned_to_user_id
    left join lateral (
        select pg_catalog.count(*) filter (where attempt.finished_at is not null)::bigint as attempt_count,
            pg_catalog.round(pg_catalog.avg(attempt.score) filter (where attempt.finished_at is not null), 1) as average_score,
            pg_catalog.max(attempt.score) filter (where attempt.finished_at is not null)::integer as best_score,
            (array_agg(attempt.score order by attempt.started_at desc)
                filter (where attempt.finished_at is not null))[1] as latest_score,
            pg_catalog.sum(attempt.correct_count)
                filter (where attempt.finished_at is not null)::bigint as correct_answers
        from public.quiz_attempts attempt
        where attempt.quiz_id = assignment.quiz_id
            and attempt.user_id = assignment.assigned_to_user_id
    ) stats on true
    where assignment.team_id = _team_id
        and (
            caller_role in ('owner', 'coach')
            or assignment.assigned_to_user_id = (select auth.uid())
        )
    order by assignment.assigned_at desc, profile.display_name;
end;
$$;

create or replace function public.can_access_quiz(_quiz_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
    select exists (
        select 1
        from public.quizzes quiz
        where quiz.id = _quiz_id
            and (
                quiz.created_by = (select auth.uid())
                or (
                    quiz.allow_team_editing
                    and quiz.team_id is not null
                    and public.get_team_role(quiz.team_id) in ('owner', 'administrator', 'coach')
                )
                or (
                    quiz.status = 'published'
                    and (
                        quiz.visibility = 'public'
                        or (
                            quiz.visibility = 'team'
                            and (
                                exists (
                                    select 1 from public.team_members member
                                    where member.team_id = quiz.team_id
                                        and member.user_id = (select auth.uid())
                                )
                                or exists (
                                    select 1
                                    from public.team_quiz_assignments assignment
                                    join public.team_members member on member.team_id = assignment.team_id
                                    where assignment.quiz_id = quiz.id
                                        and member.user_id = (select auth.uid())
                                )
                            )
                        )
                        or exists (
                            select 1
                            from public.team_quiz_member_assignments assignment
                            where assignment.quiz_id = quiz.id
                                and assignment.assigned_to_user_id = (select auth.uid())
                        )
                    )
                )
            )
    );
$$;

alter table public.live_game_questions
    alter column point_value set default 1000,
    alter column time_limit_seconds set default 30;

create or replace function public.set_live_game_question_point_value()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
    source_point_value integer;
    source_time_limit integer;
begin
    select question.point_value, question.time_limit_seconds
    into source_point_value, source_time_limit
    from public.live_games game
    join public.quiz_questions question
        on question.quiz_id = game.quiz_id
        and question.position = new.position
    where game.id = new.game_id;
    if source_point_value is not null then
        new.point_value := source_point_value;
        new.time_limit_seconds := coalesce(source_time_limit, 30);
    end if;
    return new;
end;
$$;

drop trigger if exists set_live_game_question_point_value on public.live_game_questions;
create trigger set_live_game_question_point_value
    before insert or update of game_id, position, point_value, time_limit_seconds
    on public.live_game_questions
    for each row execute function public.set_live_game_question_point_value();

create or replace function public.set_live_game_question_timer()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
    question_seconds integer;
begin
    if new.current_question_position is distinct from old.current_question_position
        and new.current_question_position > 0 then
        select question.time_limit_seconds
        into question_seconds
        from public.live_game_questions question
        where question.game_id = new.id
            and question.position = new.current_question_position;
        if question_seconds is not null then
            new.timer_seconds := question_seconds;
            if new.status = 'running' and new.question_started_at is not null then
                new.question_deadline := new.question_started_at
                    + pg_catalog.make_interval(secs => question_seconds);
            end if;
        end if;
    end if;
    return new;
end;
$$;

revoke all on function public.set_live_game_question_timer() from public, anon, authenticated;
drop trigger if exists set_live_game_question_timer on public.live_games;
create trigger set_live_game_question_timer
    before update of current_question_position on public.live_games
    for each row execute function public.set_live_game_question_timer();

create or replace function public.award_live_game_question_points()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
    speed_bonus_enabled boolean;
    question_points integer;
    question_started timestamptz;
    question_seconds integer;
begin
    select game.speed_bonus_enabled, question.point_value, game.question_started_at,
        coalesce(question.time_limit_seconds, game.timer_seconds)
    into speed_bonus_enabled, question_points, question_started, question_seconds
    from public.live_games game
    join public.live_game_questions question
        on question.game_id = game.id and question.id = new.question_id
    where game.id = new.game_id;

    if not found then
        raise exception 'The live-game question could not be found';
    end if;
    if not new.is_correct or question_points = 0 then
        new.score_awarded := 0;
    elsif speed_bonus_enabled then
        new.score_awarded := question_points + pg_catalog.floor(
            question_points * 0.5 * greatest(
                0::numeric,
                1 - extract(epoch from (new.answered_at - question_started))
                    / question_seconds
            )
        )::integer;
    else
        new.score_awarded := question_points;
    end if;
    return new;
end;
$$;

revoke all on function public.award_live_game_question_points() from public, anon, authenticated;
drop trigger if exists award_live_game_question_points on public.live_game_answers;
create trigger award_live_game_question_points
    before insert on public.live_game_answers
    for each row execute function public.award_live_game_question_points();

create or replace function public.skip_live_game_question(_game_id uuid, _expected_question_position integer)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
    target_game public.live_games%rowtype;
    next_position integer;
    next_started_at timestamptz;
begin
    select game.* into target_game
    from public.live_games game
    where game.id = _game_id
    for update;
    if not found or target_game.status <> 'running'
        or target_game.current_question_position <> _expected_question_position then
        return false;
    end if;
    if not exists (
        select 1 from public.live_game_secrets secret
        where secret.game_id = _game_id and secret.host_user_id = (select auth.uid())
    ) then
        raise exception 'Only the host can skip a question';
    end if;

    update public.live_game_players
    set current_streak = 0
    where game_id = _game_id and removed_at is null;

    select pg_catalog.max(question.position)
    into next_position
    from public.live_game_questions question
    where question.game_id = _game_id;

    if _expected_question_position >= next_position then
        update public.live_games
        set status = 'completed',
            phase = 'results',
            finished_at = now(),
            question_deadline = null,
            results_deadline = null,
            updated_at = now()
        where id = _game_id;
    else
        next_started_at := clock_timestamp();
        update public.live_games
        set phase = 'question',
            current_question_position = _expected_question_position + 1,
            question_started_at = next_started_at,
            question_deadline = next_started_at + pg_catalog.make_interval(secs => target_game.timer_seconds),
            results_deadline = null,
            updated_at = now()
        where id = _game_id;
    end if;
    return true;
end;
$$;

create or replace function public.get_live_game_my_question_score(
    _game_id uuid,
    _question_position integer
)
returns integer
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
    awarded_points integer;
begin
    if not exists (
        select 1
        from public.live_game_players player
        join public.live_games game on game.id = player.game_id
        where player.game_id = _game_id
            and player.user_id = (select auth.uid())
            and player.removed_at is null
            and game.current_question_position = _question_position
            and (game.phase = 'results' or game.status = 'completed')
    ) then
        raise exception 'Question results are not available to your account';
    end if;
    select answer.score_awarded
    into awarded_points
    from public.live_game_answers answer
    join public.live_game_players player on player.id = answer.player_id
    join public.live_game_questions question on question.id = answer.question_id
    where answer.game_id = _game_id
        and player.user_id = (select auth.uid())
        and player.removed_at is null
        and question.position = _question_position;
    return awarded_points;
end;
$$;

create or replace function public.quiz_public_text_is_safe(_content text)
returns boolean
language sql
immutable
set search_path = ''
as $$
    select coalesce(_content, '') !~* '([[:alnum:]._%+-]+@[[:alnum:].-]+\.[[:alpha:]]{2,})'
        and coalesce(_content, '') !~ '(^|[^0-9])\+?[0-9]([ .()\-]*[0-9]){9,}([^0-9]|$)'
        and coalesce(_content, '') !~* '\m[0-9]{1,6}[[:space:]]+[[:alnum:].-]+[[:space:]]+(street|st|road|rd|avenue|ave|boulevard|blvd|drive|dr|lane|ln|court|ct)\M'
        and coalesce(_content, '') !~* '\m(fuck|fucking|shit|bullshit|bitch|asshole|bastard|cunt|dickhead|idiot|idiots|stupid|moron|morons|loser|losers|dumbass|crap|damn|jerk|wtf)\M'
        and coalesce(_content, '') !~* '\mshut[[:space:]]+up\M';
$$;

do $$
declare
    unsafe_quiz_ids text;
begin
    select pg_catalog.string_agg(quiz.id::text, ', ' order by quiz.id)
    into unsafe_quiz_ids
    from public.quizzes quiz
    where quiz.visibility = 'public'
        and (
            not public.quiz_public_text_is_safe(
                concat_ws(' ', quiz.title, quiz.description, quiz.competition_season, array_to_string(quiz.tags, ' '))
            )
            or exists (
                select 1
                from public.quiz_questions question
                left join public.quiz_question_sources source on source.question_id = question.id
                where question.quiz_id = quiz.id
                    and not public.quiz_public_text_is_safe(
                        concat_ws(
                            ' ',
                            question.prompt,
                            question.explanation,
                            array_to_string(question.options, ' '),
                            source.source_title,
                            source.section_reference,
                            source.page_reference,
                            source.source_url
                        )
                    )
            )
        );
    if unsafe_quiz_ids is not null then
        raise exception 'Existing public quizzes contain text blocked by the Phase 20 screen. Make them private or clean the text, then rerun this migration. Quiz IDs: %', unsafe_quiz_ids;
    end if;
end;
$$;

create or replace function public.guard_public_quiz_content()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
    quiz_visibility text;
    combined_content text;
begin
    select quiz.visibility into quiz_visibility
    from public.quizzes quiz
    where quiz.id = new.quiz_id;
    if quiz_visibility is distinct from 'public' then
        return new;
    end if;
    combined_content := concat_ws(' ', new.prompt, new.explanation, array_to_string(new.options, ' '));
    if not public.quiz_public_text_is_safe(combined_content) then
        raise exception 'Public quiz content cannot include profanity, personal contact details, or street addresses. Team and private quizzes are not affected.';
    end if;
    return new;
end;
$$;

create or replace function public.guard_public_quiz_metadata()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
    question_row record;
begin
    if new.visibility <> 'public' then
        return new;
    end if;
    if not public.quiz_public_text_is_safe(
        concat_ws(' ', new.title, new.description, new.competition_season, array_to_string(new.tags, ' '))
    ) then
        raise exception 'Public quiz metadata cannot include profanity, personal contact details, or street addresses. Team and private quizzes are not affected.';
    end if;

    for question_row in
        select question.prompt, question.explanation, question.options,
            source.source_title, source.section_reference, source.page_reference, source.source_url
        from public.quiz_questions question
        left join public.quiz_question_sources source on source.question_id = question.id
        where question.quiz_id = new.id
    loop
        if not public.quiz_public_text_is_safe(
            concat_ws(
                ' ',
                question_row.prompt,
                question_row.explanation,
                array_to_string(question_row.options, ' '),
                question_row.source_title,
                question_row.section_reference,
                question_row.page_reference,
                question_row.source_url
            )
        ) then
            raise exception 'This public quiz contains profanity, personal contact details, or a street address. Team and private quizzes are not affected.';
        end if;
    end loop;
    return new;
end;
$$;

create or replace function public.guard_public_quiz_source()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
    quiz_visibility text;
    combined_content text;
begin
    select quiz.visibility into quiz_visibility
    from public.quiz_questions question
    join public.quizzes quiz on quiz.id = question.quiz_id
    where question.id = new.question_id;
    if quiz_visibility is distinct from 'public' then
        return new;
    end if;
    combined_content := concat_ws(
        ' ',
        new.source_title,
        new.section_reference,
        new.page_reference,
        new.source_url
    );
    if not public.quiz_public_text_is_safe(combined_content) then
        raise exception 'Public quiz source details cannot include profanity, personal contact details, or street addresses.';
    end if;
    return new;
end;
$$;

revoke all on function public.quiz_public_text_is_safe(text) from public, anon, authenticated;
revoke all on function public.guard_public_quiz_content() from public, anon, authenticated;
revoke all on function public.guard_public_quiz_metadata() from public, anon, authenticated;
revoke all on function public.guard_public_quiz_source() from public, anon, authenticated;
drop trigger if exists guard_public_quiz_content on public.quiz_questions;
create trigger guard_public_quiz_content
    before insert or update of prompt, explanation, options on public.quiz_questions
    for each row execute function public.guard_public_quiz_content();
drop trigger if exists guard_public_quiz_metadata on public.quizzes;
create trigger guard_public_quiz_metadata
    before insert or update of title, description, competition_season, tags, visibility, status on public.quizzes
    for each row execute function public.guard_public_quiz_metadata();
drop trigger if exists guard_public_quiz_source on public.quiz_question_sources;
create trigger guard_public_quiz_source
    before insert or update of source_title, section_reference, page_reference, source_url
    on public.quiz_question_sources
    for each row execute function public.guard_public_quiz_source();

alter function public.replace_quiz_questions(uuid, jsonb)
    rename to replace_quiz_questions_legacy;
revoke all on function public.replace_quiz_questions_legacy(uuid, jsonb)
    from public, anon, authenticated;

create or replace function public.map_legacy_quiz_question_points()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
    if new.point_value = 1 then
        new.point_value := 1000;
    end if;
    return new;
end;
$$;

revoke all on function public.map_legacy_quiz_question_points() from public, anon, authenticated;
drop trigger if exists map_legacy_quiz_question_points on public.quiz_questions;
create trigger map_legacy_quiz_question_points
    before insert on public.quiz_questions
    for each row execute function public.map_legacy_quiz_question_points();

create function public.replace_quiz_questions(_quiz_id uuid, _questions jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
    mapped_questions jsonb;
    double_count integer;
    positive_count integer;
begin
    if pg_catalog.jsonb_typeof(_questions) is distinct from 'array'
        or pg_catalog.jsonb_array_length(_questions) not between 1 and 50 then
        raise exception 'A quiz must contain between 1 and 50 questions';
    end if;
    if exists (
        select 1
        from pg_catalog.jsonb_array_elements(_questions) as item(value)
        where pg_catalog.jsonb_typeof(item.value -> 'point_value') is distinct from 'number'
            or item.value ->> 'point_value' not in ('0', '1000', '2000')
    ) then
        raise exception 'Question points must be standard (1000), doubled (2000), or no points (0)';
    end if;

    select pg_catalog.count(*) filter (where item.value ->> 'point_value' = '2000')::integer,
        pg_catalog.count(*) filter (where item.value ->> 'point_value' <> '0')::integer
    into double_count, positive_count
    from pg_catalog.jsonb_array_elements(_questions) as item(value);
    if double_count > 1 then
        raise exception 'Only one question per quiz can have doubled points';
    end if;
    if positive_count = 0 then
        raise exception 'At least one question must award points';
    end if;
    if exists (
        select 1
        from pg_catalog.jsonb_array_elements(_questions) as item(value)
        where item.value ? 'time_limit_seconds'
            and item.value -> 'time_limit_seconds' <> 'null'::jsonb
            and item.value ->> 'time_limit_seconds' not in ('10', '20', '30', '45', '60')
    ) then
        raise exception 'Choose a question time of 10, 20, 30, 45, or 60 seconds';
    end if;

    select pg_catalog.jsonb_agg(
        item.value || pg_catalog.jsonb_build_object(
            'point_value',
            1,
            'time_limit_seconds',
            coalesce(nullif(item.value ->> 'time_limit_seconds', 'null'), '30')::integer
        )
        order by item.ordinality
    )
    into mapped_questions
    from pg_catalog.jsonb_array_elements(_questions) with ordinality as item(value, ordinality);

    perform public.replace_quiz_questions_legacy(_quiz_id, mapped_questions);

    update public.quiz_questions question
    set point_value = (item.value ->> 'point_value')::integer,
        time_limit_seconds = coalesce(nullif(item.value ->> 'time_limit_seconds', 'null'), '30')::integer
    from pg_catalog.jsonb_array_elements(_questions) with ordinality as item(value, ordinality)
    where question.quiz_id = _quiz_id
        and question.position = item.ordinality::integer;
end;
$$;

revoke all on function public.set_team_owner_role(uuid, text) from public, anon, authenticated;
revoke all on function public.create_team(text, text, text, text, text, text) from public, anon, authenticated;
revoke all on function public.update_team(uuid, text, text, text, text, text, text) from public, anon, authenticated;
revoke all on function public.set_team_member_quiz_assignment_approval(uuid, uuid, boolean) from public, anon, authenticated;
revoke all on function public.assign_quiz_to_member(uuid, uuid, uuid, timestamptz) from public, anon, authenticated;
revoke all on function public.remove_quiz_member_assignment(uuid) from public, anon, authenticated;
revoke all on function public.get_team_member_assignment_stats(uuid) from public, anon, authenticated;
revoke all on function public.replace_quiz_questions(uuid, jsonb) from public, anon, authenticated;
revoke all on function public.skip_live_game_question(uuid, integer) from public, anon, authenticated;
revoke all on function public.get_live_game_my_question_score(uuid, integer) from public, anon, authenticated;

grant execute on function public.set_team_owner_role(uuid, text) to authenticated;
grant execute on function public.create_team(text, text, text, text, text, text) to authenticated;
grant execute on function public.update_team(uuid, text, text, text, text, text, text) to authenticated;
grant execute on function public.set_team_member_quiz_assignment_approval(uuid, uuid, boolean) to authenticated;
grant execute on function public.assign_quiz_to_member(uuid, uuid, uuid, timestamptz) to authenticated;
grant execute on function public.remove_quiz_member_assignment(uuid) to authenticated;
grant execute on function public.get_team_member_assignment_stats(uuid) to authenticated;
grant execute on function public.replace_quiz_questions(uuid, jsonb) to authenticated;
grant execute on function public.skip_live_game_question(uuid, integer) to authenticated;
grant execute on function public.get_live_game_my_question_score(uuid, integer) to authenticated;

notify pgrst, 'reload schema';
commit;
