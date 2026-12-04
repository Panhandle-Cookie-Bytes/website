begin;

do $$
begin
    if exists (
        select 1
        from public.team_members member
        where member.role in ('administrator', 'coach')
        group by member.team_id
        having pg_catalog.count(*) > 4
    ) then
        raise exception 'Teams over the four-coach cap (coach/admin IDs): %',
            (
                select pg_catalog.string_agg(over_cap.team_id::text, ', ')
                from (
                    select member.team_id
                    from public.team_members member
                    where member.role in ('administrator', 'coach')
                    group by member.team_id
                    having pg_catalog.count(*) > 4
                ) over_cap
            );
    end if;
end;
$$;

update public.team_members
set role = 'coach'
where role = 'administrator';

alter table public.team_members
    drop constraint if exists team_members_role_check;

alter table public.team_members
    add constraint team_members_role_check
    check (role in ('owner', 'coach', 'student'));

drop function if exists public.create_team(text, text, text, text, text, boolean);
drop function if exists public.create_team(text, text, text, text, text);
create function public.create_team(
    _name text,
    _team_number text,
    _program text,
    _description text,
    _visibility text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
    new_team_id uuid;
begin
    if not public.can_create_quizzes() then
        raise exception 'A personal account is required to create a team';
    end if;
    if not exists (
        select 1 from public.profiles profile
        where profile.id = (select auth.uid())
    ) then
        raise exception 'Your profile is not ready yet. Refresh and try again';
    end if;

    insert into public.teams (
        name, team_number, program, description, visibility, owner_id
    )
    values (
        pg_catalog.btrim(_name),
        pg_catalog.upper(pg_catalog.btrim(_team_number)),
        _program,
        pg_catalog.btrim(coalesce(_description, '')),
        _visibility,
        (select auth.uid())
    )
    returning id into new_team_id;

    insert into public.team_members (team_id, user_id, role)
    values (new_team_id, (select auth.uid()), 'owner');

    return new_team_id;
end;
$$;

drop function if exists public.update_team(uuid, text, text, text, text, text, boolean);
drop function if exists public.update_team(uuid, text, text, text, text, text);
create function public.update_team(
    _team_id uuid,
    _name text,
    _team_number text,
    _program text,
    _description text,
    _visibility text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
    perform 1 from public.teams team where team.id = _team_id for update;
    if not found or coalesce(public.get_team_role(_team_id), '') not in ('owner', 'coach') then
        raise exception 'Only the team owner or a coach can edit team settings';
    end if;

    update public.teams
    set name = pg_catalog.btrim(_name),
        team_number = pg_catalog.upper(pg_catalog.btrim(_team_number)),
        program = _program,
        description = pg_catalog.btrim(coalesce(_description, '')),
        visibility = _visibility,
        updated_at = now()
    where id = _team_id;
end;
$$;

create or replace function public.can_create_quizzes()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
    select exists (
        select 1
        from auth.users account
        where account.id = (select auth.uid())
            and not account.is_anonymous
    );
$$;

create or replace function public.create_team_invitation(
    _team_id uuid,
    _role text,
    _expires_at timestamptz default null
)
returns table (invitation_code text, expires_at timestamptz, invited_role text)
language plpgsql
security definer
set search_path = ''
as $$
declare
    v_current_role text;
    new_code text;
    random_bytes bytea;
    alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
begin
    perform 1 from public.teams team where team.id = _team_id for update;
    v_current_role := public.get_team_role(_team_id);
    if v_current_role is null or v_current_role not in ('owner', 'coach') then
        raise exception 'You do not have permission to invite people to this team';
    end if;
    if _role is null or _role not in ('student', 'coach') then
        raise exception 'Invitations can add students or coaches only';
    end if;
    if _expires_at is not null and (_expires_at <= now() or _expires_at > now() + interval '1 year') then
        raise exception 'Invitation expiration must be within the next year';
    end if;

    loop
        random_bytes := pg_catalog.uuid_send(pg_catalog.gen_random_uuid());
        select pg_catalog.string_agg(
            pg_catalog.substr(alphabet, (pg_catalog.get_byte(random_bytes, digit) % pg_catalog.length(alphabet)) + 1, 1),
            ''
        )
        into new_code
        from pg_catalog.generate_series(0, 7) as digits(digit);
        exit when not exists (
            select 1
            from public.team_invitations invitation
            where invitation.invitation_code_hash = pg_catalog.encode(
                pg_catalog.sha256(pg_catalog.convert_to(new_code, 'UTF8')),
                'hex'
            )
        );
    end loop;

    insert into public.team_invitations (team_id, invitation_code_hash, role, created_by, expires_at)
    values (
        _team_id,
        pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(new_code, 'UTF8')), 'hex'),
        _role,
        (select auth.uid()),
        _expires_at
    );

    update public.team_invitations invitation
    set is_active = false
    where invitation.team_id = _team_id
        and invitation.role = _role
        and invitation.is_active
        and invitation.invitation_code_hash <> pg_catalog.encode(
            pg_catalog.sha256(pg_catalog.convert_to(new_code, 'UTF8')),
            'hex'
        );

    return query select new_code, _expires_at, _role;
end;
$$;

create or replace function public.set_team_member_role(
    _team_id uuid,
    _user_id uuid,
    _new_role text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
    v_current_role text;
    existing_role text;
    team_member_count integer;
begin
    perform 1 from public.teams team where team.id = _team_id for update;
    v_current_role := public.get_team_role(_team_id);
    if v_current_role is null or v_current_role not in ('owner', 'coach') then
        raise exception 'Only the team owner or a coach can change team roles';
    end if;
    if _new_role is null or _new_role not in ('coach', 'student') then
        raise exception 'Choose a valid team role';
    end if;
    select member.role into existing_role
    from public.team_members member
    where member.team_id = _team_id and member.user_id = _user_id;
    if existing_role is null or existing_role = 'owner' then
        raise exception 'That team member cannot be changed';
    end if;

    if _new_role <> existing_role then
        select pg_catalog.count(*) into team_member_count
        from public.team_members member
        where member.team_id = _team_id and member.role = _new_role;
        if _new_role = 'student' and team_member_count >= 15 then
            raise exception 'This team has reached its limit of 15 students';
        end if;
        if _new_role = 'coach' and team_member_count >= 4 then
            raise exception 'This team has reached its limit of 4 coaches';
        end if;
    end if;

    update public.team_members
    set role = _new_role
    where team_id = _team_id and user_id = _user_id;
end;
$$;

create or replace function public.remove_team_member(_team_id uuid, _user_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
    v_current_role text;
    removed_role text;
begin
    perform 1 from public.teams team where team.id = _team_id for update;
    v_current_role := public.get_team_role(_team_id);
    select member.role into removed_role
    from public.team_members member
    where member.team_id = _team_id and member.user_id = _user_id;

    if removed_role is null or removed_role = 'owner' then
        raise exception 'The team owner cannot be removed';
    end if;
    if v_current_role is null or v_current_role not in ('owner', 'coach') then
        raise exception 'Only the team owner or a coach can remove team members';
    end if;

    delete from public.team_members
    where team_id = _team_id and user_id = _user_id;
end;
$$;

create or replace function public.transfer_team_ownership(_team_id uuid, _new_owner_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
    new_owner_role text;
    coach_count integer;
begin
    perform 1 from public.teams team where team.id = _team_id for update;
    if public.get_team_role(_team_id) is distinct from 'owner' then
        raise exception 'Only the current team owner can transfer ownership';
    end if;
    select member.role into new_owner_role
    from public.team_members member
    where member.team_id = _team_id
        and member.user_id = _new_owner_id
        and member.user_id <> (select auth.uid())
        and member.role <> 'owner';
    if new_owner_role is null then
        raise exception 'Choose another current team member as the new owner';
    end if;
    if new_owner_role = 'student' then
        select pg_catalog.count(*) into coach_count
        from public.team_members member
        where member.team_id = _team_id and member.role = 'coach';
        if coach_count >= 4 then
            raise exception 'This team has reached its limit of 4 coaches; change a coach role before transferring ownership to a student';
        end if;
    end if;

    update public.team_members
    set role = 'coach'
    where team_id = _team_id and user_id = (select auth.uid());
    update public.team_members
    set role = 'owner'
    where team_id = _team_id and user_id = _new_owner_id;
    update public.teams
    set owner_id = _new_owner_id, updated_at = now()
    where id = _team_id;
end;
$$;

create or replace function public.get_team_dashboard_stats(_team_id uuid)
returns table (
    member_count integer,
    student_count integer,
    coach_count integer,
    leadership_count integer,
    assigned_quiz_count integer,
    completed_attempt_count integer,
    active_learner_count integer
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
    if not public.is_team_member(_team_id) then
        raise exception 'Only team members can view team statistics';
    end if;

    return query
    select
        (select pg_catalog.count(*)::integer from public.team_members member where member.team_id = _team_id),
        (select pg_catalog.count(*)::integer from public.team_members member where member.team_id = _team_id and member.role = 'student'),
        (select pg_catalog.count(*)::integer from public.team_members member where member.team_id = _team_id and member.role = 'coach'),
        (select pg_catalog.count(*)::integer from public.team_members member where member.team_id = _team_id and member.role in ('owner', 'coach')),
        (select pg_catalog.count(*)::integer from public.team_quiz_assignments assignment where assignment.team_id = _team_id),
        (select pg_catalog.count(*)::integer
            from public.quiz_attempts attempt
            where attempt.finished_at is not null
                and attempt.score is not null
                and exists (
                    select 1
                    from public.team_quiz_assignments assignment
                    join public.team_members member on member.team_id = assignment.team_id
                    where assignment.team_id = _team_id
                        and assignment.quiz_id = attempt.quiz_id
                        and member.user_id = attempt.user_id
                )),
        (select pg_catalog.count(distinct attempt.user_id)::integer
            from public.quiz_attempts attempt
            where attempt.finished_at is not null
                and attempt.score is not null
                and exists (
                    select 1
                    from public.team_quiz_assignments assignment
                    join public.team_members member on member.team_id = assignment.team_id
                    where assignment.team_id = _team_id
                        and assignment.quiz_id = attempt.quiz_id
                        and member.user_id = attempt.user_id
                ));
end;
$$;

create or replace function public.set_team_logo(_team_id uuid, _logo_path text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
    if coalesce(public.get_team_role(_team_id), '') not in ('owner', 'coach') then
        raise exception 'Only the team owner or a coach can change the team logo';
    end if;
    if _logo_path is not null and _logo_path !~ (
        '^' || _team_id::text || '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(png|jpg|webp)$'
    ) then
        raise exception 'Choose a valid uploaded team logo';
    end if;

    update public.teams
    set logo_url = _logo_path, updated_at = now()
    where id = _team_id;
end;
$$;

drop policy if exists "Team managers can upload team logos" on storage.objects;
drop policy if exists "Team managers can delete team logos" on storage.objects;

create policy "Team managers can upload team logos"
    on storage.objects for insert to authenticated
    with check (
        bucket_id = 'team-logos'
        and exists (
            select 1 from public.teams team
            where team.id::text = (storage.foldername(name))[1]
                and public.get_team_role(team.id) in ('owner', 'coach')
        )
    );

create policy "Team managers can delete team logos"
    on storage.objects for delete to authenticated
    using (
        bucket_id = 'team-logos'
        and exists (
            select 1 from public.teams team
            where team.id::text = (storage.foldername(name))[1]
                and public.get_team_role(team.id) in ('owner', 'coach')
        )
    );

create or replace function public.create_quiz(
    _quiz_id uuid,
    _title text,
    _description text,
    _program text,
    _category text,
    _visibility text,
    _status text,
    _difficulty text,
    _allow_question_preview boolean,
    _team_id uuid,
    _tags text[],
    _cover_image_path text,
    _default_question_time_seconds integer,
    _randomize_questions boolean,
    _randomize_answers boolean,
    _show_explanations boolean,
    _allow_multiple_attempts boolean,
    _show_correct_answers boolean,
    _allow_public_duplication boolean,
    _allow_team_editing boolean,
    _questions jsonb
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
    normalized_tags text[];
begin
    if (select auth.uid()) is null then
        raise exception 'Sign in before creating a quiz';
    end if;
    if not public.can_create_quizzes() then
        raise exception 'A personal account is required to create quizzes';
    end if;
    if _quiz_id is null
        or length(pg_catalog.btrim(coalesce(_title, ''))) not between 1 and 120
        or length(coalesce(_description, '')) > 1000
        or _program not in ('FLL', 'FTC', 'FRC', 'General FIRST')
        or _category not in (
            'Game Rules', 'Robot Missions', 'Engineering', 'Programming', 'CAD',
            'Electronics', 'Mechanical Design', 'Safety', 'Scouting',
            'Team Knowledge', 'Teammate Trivia', 'General Robotics'
        )
        or _visibility not in ('private', 'team', 'public')
        or _status not in ('draft', 'published')
        or _difficulty not in ('Beginner', 'Intermediate', 'Advanced', 'Expert')
        or _default_question_time_seconds not between 0 and 600 then
        raise exception 'Check the quiz details, visibility, difficulty, and default question time';
    end if;
    if _visibility = 'team' and _team_id is null then
        raise exception 'Choose a team for a team-only quiz';
    end if;
    if _team_id is not null and not public.is_team_member(_team_id) then
        raise exception 'You must belong to the selected team';
    end if;
    if coalesce(_allow_public_duplication, false) and _visibility <> 'public' then
        raise exception 'Only public quizzes can allow duplication';
    end if;
    if coalesce(pg_catalog.cardinality(_tags), 0) > 10
        or exists (
            select 1 from pg_catalog.unnest(coalesce(_tags, '{}'::text[])) as tag(value)
            where length(pg_catalog.btrim(tag.value)) not between 1 and 30
        ) then
        raise exception 'Use up to 10 tags, each between 1 and 30 characters';
    end if;

    select coalesce(pg_catalog.array_agg(distinct pg_catalog.btrim(tag.value) order by pg_catalog.btrim(tag.value)), '{}')
    into normalized_tags
    from pg_catalog.unnest(coalesce(_tags, '{}'::text[])) as tag(value);

    if _cover_image_path is not null and _cover_image_path !~
        ('^' || (select auth.uid())::text || '/' || _quiz_id::text || '/[0-9a-f-]{36}\.(jpg|png|webp)$') then
        raise exception 'The cover image is invalid';
    end if;

    insert into public.quizzes (
        id, created_by, title, description, program, category, visibility, status, difficulty,
        allow_question_preview, team_id, tags, cover_image_path, default_question_time_seconds,
        randomize_questions, randomize_answers, show_explanations, allow_multiple_attempts,
        show_correct_answers, allow_public_duplication, allow_team_editing
    )
    values (
        _quiz_id, (select auth.uid()), pg_catalog.btrim(_title), pg_catalog.btrim(coalesce(_description, '')),
        _program, _category, _visibility, _status, _difficulty, coalesce(_allow_question_preview, false),
        _team_id, normalized_tags, _cover_image_path, _default_question_time_seconds,
        coalesce(_randomize_questions, false), coalesce(_randomize_answers, false),
        coalesce(_show_explanations, true), coalesce(_allow_multiple_attempts, true),
        coalesce(_show_correct_answers, true), coalesce(_allow_public_duplication, false),
        coalesce(_allow_team_editing, false)
    );

    perform public.replace_quiz_questions(_quiz_id, _questions);
    return _quiz_id;
end;
$$;

alter table public.teams
    drop column if exists allow_student_quiz_creation;

revoke all on function public.create_team(text, text, text, text, text)
    from public, anon, authenticated;
revoke all on function public.update_team(uuid, text, text, text, text, text)
    from public, anon, authenticated;
revoke all on function public.can_create_quizzes() from public, anon;
revoke all on function public.create_team_invitation(uuid, text, timestamptz)
    from public, anon, authenticated;
revoke all on function public.create_quiz(uuid, text, text, text, text, text, text, text, boolean, uuid, text[], text, integer, boolean, boolean, boolean, boolean, boolean, boolean, boolean, jsonb)
    from public, anon, authenticated;
revoke all on function public.get_team_dashboard_stats(uuid) from public, anon, authenticated;
revoke all on function public.set_team_logo(uuid, text) from public, anon, authenticated;

grant execute on function public.create_team(text, text, text, text, text) to authenticated;
grant execute on function public.update_team(uuid, text, text, text, text, text) to authenticated;
grant execute on function public.can_create_quizzes() to authenticated;
grant execute on function public.create_team_invitation(uuid, text, timestamptz) to authenticated;
grant execute on function public.create_quiz(uuid, text, text, text, text, text, text, text, boolean, uuid, text[], text, integer, boolean, boolean, boolean, boolean, boolean, boolean, boolean, jsonb) to authenticated;
grant execute on function public.get_team_dashboard_stats(uuid) to authenticated;
grant execute on function public.set_team_logo(uuid, text) to authenticated;

notify pgrst, 'reload schema';
commit;
