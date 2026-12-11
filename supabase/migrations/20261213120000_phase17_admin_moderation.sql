begin;

create table public.platform_administrators (
    user_id uuid primary key references public.profiles (id) on delete cascade,
    granted_by uuid references public.profiles (id) on delete set null,
    granted_at timestamptz not null default now(),
    grant_reason text not null check (length(pg_catalog.btrim(grant_reason)) between 5 and 500)
);

alter table public.platform_administrators enable row level security;
revoke all on public.platform_administrators from public, anon, authenticated, service_role;

alter table public.quizzes
    add column moderation_status text not null default 'active'
        check (moderation_status in ('active', 'removed')),
    add column moderation_removed_at timestamptz,
    add column moderation_removed_by uuid references public.profiles (id) on delete set null;

create or replace function public.prevent_publishing_moderated_quizzes()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
    if new.moderation_status = 'removed' and new.status = 'published' then
        raise exception 'This quiz was removed by platform moderation and cannot be published';
    end if;
    return new;
end;
$$;

revoke all on function public.prevent_publishing_moderated_quizzes() from public, anon, authenticated;

create trigger prevent_publishing_moderated_quizzes
    before insert or update of status, moderation_status on public.quizzes
    for each row execute function public.prevent_publishing_moderated_quizzes();

create table public.quiz_reports (
    id uuid primary key default pg_catalog.gen_random_uuid(),
    quiz_id uuid references public.quizzes (id) on delete set null,
    quiz_title_snapshot text not null,
    reported_by uuid references public.profiles (id) on delete set null,
    reason text not null check (reason in (
        'inappropriate_content',
        'incorrect_answers',
        'copyright_concern',
        'spam',
        'other'
    )),
    details text not null default '' check (length(details) <= 1200),
    status text not null default 'open'
        check (status in ('open', 'reviewing', 'resolved', 'dismissed')),
    reviewed_by uuid references public.profiles (id) on delete set null,
    reviewed_at timestamptz,
    resolution_note text not null default '' check (length(resolution_note) <= 1200),
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    check (
        (status in ('open', 'reviewing') and reviewed_at is null)
        or (status in ('resolved', 'dismissed') and reviewed_at is not null)
    )
);

create unique index quiz_reports_one_active_per_reporter_idx
    on public.quiz_reports (quiz_id, reported_by)
    where status in ('open', 'reviewing');
create index quiz_reports_status_created_idx
    on public.quiz_reports (status, created_at desc);
create index quiz_reports_reporter_created_idx
    on public.quiz_reports (reported_by, created_at desc);

create table public.quiz_report_rate_limits (
    user_id uuid primary key references public.profiles (id) on delete cascade,
    window_started_at timestamptz not null,
    reports_count integer not null check (reports_count between 1 and 10)
);

create table public.quiz_moderation_actions (
    id uuid primary key default pg_catalog.gen_random_uuid(),
    quiz_id uuid references public.quizzes (id) on delete set null,
    quiz_title_snapshot text not null,
    moderator_id uuid not null references public.profiles (id) on delete restrict,
    action text not null check (action in ('removed', 'restored')),
    reason text not null check (length(pg_catalog.btrim(reason)) between 5 and 1000),
    created_at timestamptz not null default now()
);

create index quiz_moderation_actions_quiz_created_idx
    on public.quiz_moderation_actions (quiz_id, created_at desc);

create table public.account_moderation_actions (
    id uuid primary key default pg_catalog.gen_random_uuid(),
    moderator_id uuid not null references public.profiles (id) on delete restrict,
    target_user_id uuid references public.profiles (id) on delete set null,
    action text not null check (action in ('suspend', 'reinstate')),
    reason text not null check (length(pg_catalog.btrim(reason)) between 5 and 1000),
    outcome text not null default 'pending'
        check (outcome in ('pending', 'succeeded', 'failed')),
    failure_summary text not null default '' check (length(failure_summary) <= 500),
    created_at timestamptz not null default now(),
    completed_at timestamptz
);

create index account_moderation_actions_target_created_idx
    on public.account_moderation_actions (target_user_id, created_at desc);

alter table public.quiz_reports enable row level security;
alter table public.quiz_report_rate_limits enable row level security;
alter table public.quiz_moderation_actions enable row level security;
alter table public.account_moderation_actions enable row level security;
revoke all on public.quiz_reports, public.quiz_report_rate_limits,
    public.quiz_moderation_actions, public.account_moderation_actions
    from public, anon, authenticated;
grant select, insert, update on public.account_moderation_actions to service_role;

create or replace function public.is_platform_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
    select (select auth.uid()) is not null
        and exists (
            select 1
            from public.platform_administrators administrator
            where administrator.user_id = (select auth.uid())
        );
$$;

create or replace function public.platform_admin_is_target_admin(_user_id uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
    if not public.is_platform_admin() then
        raise exception 'Platform administrator access is required';
    end if;

    return exists (
        select 1
        from public.platform_administrators administrator
        where administrator.user_id = _user_id
    );
end;
$$;

create or replace function public.report_public_quiz(
    _quiz_id uuid,
    _reason text,
    _details text default ''
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
    current_user_id uuid := (select auth.uid());
    report_id uuid;
    current_report_count integer;
    quiz_title text;
begin
    if current_user_id is null or coalesce((
        select account.is_anonymous
        from auth.users account
        where account.id = current_user_id
    ), true) then
        raise exception 'Sign in with a registered account to report a quiz';
    end if;
    if _reason is null or _reason not in (
        'inappropriate_content',
        'incorrect_answers',
        'copyright_concern',
        'spam',
        'other'
    ) then
        raise exception 'Choose a valid report reason';
    end if;
    if length(pg_catalog.btrim(coalesce(_details, ''))) > 1200 then
        raise exception 'Report details must be 1200 characters or fewer';
    end if;

    select quiz.title into quiz_title
    from public.quizzes quiz
    where quiz.id = _quiz_id
        and quiz.status = 'published'
        and quiz.visibility = 'public'
        and quiz.created_by <> current_user_id;
    if not found then
        raise exception 'Only another creator’s published public quiz can be reported';
    end if;

    insert into public.quiz_report_rate_limits as stored_limit (
        user_id, window_started_at, reports_count
    )
    values (current_user_id, now(), 1)
    on conflict (user_id) do update
    set window_started_at = case
            when stored_limit.window_started_at <= now() - interval '24 hours' then now()
            else stored_limit.window_started_at
        end,
        reports_count = case
            when stored_limit.window_started_at <= now() - interval '24 hours' then 1
            else stored_limit.reports_count + 1
        end
    where stored_limit.window_started_at <= now() - interval '24 hours'
        or stored_limit.reports_count < 10
    returning reports_count into current_report_count;

    if not found then
        raise exception 'You have reached the daily quiz-report limit';
    end if;

    if exists (
        select 1
        from public.quiz_reports report
        where report.quiz_id = _quiz_id
            and report.reported_by = current_user_id
            and report.status in ('open', 'reviewing')
    ) then
        raise exception 'You already have an active report for this quiz';
    end if;

    insert into public.quiz_reports (
        quiz_id, quiz_title_snapshot, reported_by, reason, details
    )
    values (
        _quiz_id, quiz_title, current_user_id, _reason,
        pg_catalog.btrim(coalesce(_details, ''))
    )
    returning id into report_id;

    return report_id;
end;
$$;

create or replace function public.platform_admin_stats()
returns table (
    registered_users bigint,
    suspended_accounts bigint,
    team_count bigint,
    public_quiz_count bigint,
    open_report_count bigint,
    completed_attempt_count bigint,
    live_game_count bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
    if not public.is_platform_admin() then
        raise exception 'Platform administrator access is required';
    end if;

    return query
    select
        (select pg_catalog.count(*) from auth.users account where not account.is_anonymous),
        (select pg_catalog.count(*) from auth.users account
            where not account.is_anonymous and account.banned_until > now()),
        (select pg_catalog.count(*) from public.teams),
        (select pg_catalog.count(*) from public.quizzes quiz
            where quiz.status = 'published' and quiz.visibility = 'public'),
        (select pg_catalog.count(*) from public.quiz_reports report
            where report.status in ('open', 'reviewing')),
        (select pg_catalog.count(*) from public.quiz_attempts attempt
            where attempt.finished_at is not null),
        (select pg_catalog.count(*) from public.live_games game
            where game.status in ('lobby', 'running'));
end;
$$;

create or replace function public.platform_admin_users(
    _search text default null,
    _limit integer default 50,
    _offset integer default 0
)
returns table (
    user_id uuid,
    email text,
    username text,
    display_name text,
    created_at timestamptz,
    last_sign_in_at timestamptz,
    banned_until timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
    if not public.is_platform_admin() then
        raise exception 'Platform administrator access is required';
    end if;
    if _limit not between 1 and 100 or _offset < 0 then
        raise exception 'Choose a page size from 1 to 100 and a nonnegative offset';
    end if;

    return query
    select account.id, account.email, profile.username, profile.display_name,
        account.created_at, account.last_sign_in_at, account.banned_until
    from auth.users account
    left join public.profiles profile on profile.id = account.id
    where not account.is_anonymous
        and (
            nullif(pg_catalog.btrim(_search), '') is null
            or account.email ilike '%' || pg_catalog.btrim(_search) || '%'
            or profile.username ilike '%' || pg_catalog.btrim(_search) || '%'
            or profile.display_name ilike '%' || pg_catalog.btrim(_search) || '%'
        )
    order by account.created_at desc, account.id
    limit _limit offset _offset;
end;
$$;

create or replace function public.platform_admin_teams(
    _search text default null,
    _limit integer default 50,
    _offset integer default 0
)
returns table (
    team_id uuid,
    name text,
    team_number text,
    program text,
    visibility text,
    owner_display_name text,
    member_count bigint,
    quiz_count bigint,
    created_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
    if not public.is_platform_admin() then
        raise exception 'Platform administrator access is required';
    end if;
    if _limit not between 1 and 100 or _offset < 0 then
        raise exception 'Choose a page size from 1 to 100 and a nonnegative offset';
    end if;

    return query
    select team.id, team.name, team.team_number, team.program, team.visibility,
        coalesce(owner.display_name, 'Deleted user'),
        (select pg_catalog.count(*) from public.team_members member
            where member.team_id = team.id),
        (select pg_catalog.count(*) from public.quizzes quiz
            where quiz.team_id = team.id),
        team.created_at
    from public.teams team
    left join public.profiles owner on owner.id = team.owner_id
    where nullif(pg_catalog.btrim(_search), '') is null
        or team.name ilike '%' || pg_catalog.btrim(_search) || '%'
        or team.team_number ilike '%' || pg_catalog.btrim(_search) || '%'
    order by team.created_at desc, team.id
    limit _limit offset _offset;
end;
$$;

create or replace function public.platform_admin_public_quizzes(
    _search text default null,
    _limit integer default 50,
    _offset integer default 0
)
returns table (
    quiz_id uuid,
    title text,
    status text,
    moderation_status text,
    creator_display_name text,
    creator_username text,
    created_at timestamptz,
    attempt_count bigint,
    open_report_count bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
    if not public.is_platform_admin() then
        raise exception 'Platform administrator access is required';
    end if;
    if _limit not between 1 and 100 or _offset < 0 then
        raise exception 'Choose a page size from 1 to 100 and a nonnegative offset';
    end if;

    return query
    select quiz.id, quiz.title, quiz.status, quiz.moderation_status,
        coalesce(creator.display_name, 'Deleted user'),
        creator.username, quiz.created_at,
        (select pg_catalog.count(*) from public.quiz_attempts attempt
            where attempt.quiz_id = quiz.id),
        (select pg_catalog.count(*) from public.quiz_reports report
            where report.quiz_id = quiz.id and report.status in ('open', 'reviewing'))
    from public.quizzes quiz
    left join public.profiles creator on creator.id = quiz.created_by
    where (
            (quiz.status = 'published' and quiz.visibility = 'public')
            or quiz.moderation_status = 'removed'
        )
        and (
            nullif(pg_catalog.btrim(_search), '') is null
            or quiz.title ilike '%' || pg_catalog.btrim(_search) || '%'
            or creator.display_name ilike '%' || pg_catalog.btrim(_search) || '%'
            or creator.username ilike '%' || pg_catalog.btrim(_search) || '%'
        )
    order by quiz.created_at desc, quiz.id
    limit _limit offset _offset;
end;
$$;

create or replace function public.platform_admin_reports(
    _status text default 'open',
    _limit integer default 50,
    _offset integer default 0
)
returns table (
    report_id uuid,
    quiz_id uuid,
    quiz_title text,
    reason text,
    details text,
    status text,
    reporter_display_name text,
    created_at timestamptz,
    resolution_note text
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
    if not public.is_platform_admin() then
        raise exception 'Platform administrator access is required';
    end if;
    if _status not in ('all', 'open', 'reviewing', 'resolved', 'dismissed')
        or _limit not between 1 and 100
        or _offset < 0 then
        raise exception 'Choose a valid report status, page size, and offset';
    end if;

    return query
    select report.id, report.quiz_id, report.quiz_title_snapshot, report.reason,
        report.details, report.status,
        coalesce(reporter.display_name, 'Deleted user'),
        report.created_at, report.resolution_note
    from public.quiz_reports report
    left join public.profiles reporter on reporter.id = report.reported_by
    where _status = 'all' or report.status = _status
    order by
        case when report.status in ('open', 'reviewing') then 0 else 1 end,
        report.created_at desc,
        report.id
    limit _limit offset _offset;
end;
$$;

create or replace function public.platform_admin_review_quiz_report(
    _report_id uuid,
    _status text,
    _resolution_note text default ''
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
    if not public.is_platform_admin() then
        raise exception 'Platform administrator access is required';
    end if;
    if _status is null or _status not in ('open', 'reviewing', 'resolved', 'dismissed')
        or length(pg_catalog.btrim(coalesce(_resolution_note, ''))) > 1200 then
        raise exception 'Choose a valid report status and a note of 1200 characters or fewer';
    end if;

    update public.quiz_reports
    set status = _status,
        reviewed_by = case when _status = 'open' then null else (select auth.uid()) end,
        reviewed_at = case when _status in ('open', 'reviewing') then null else now() end,
        resolution_note = pg_catalog.btrim(coalesce(_resolution_note, '')),
        updated_at = now()
    where id = _report_id;
    if not found then
        raise exception 'This quiz report could not be found';
    end if;
end;
$$;

create or replace function public.platform_admin_remove_public_quiz(
    _quiz_id uuid,
    _reason text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
    target_quiz public.quizzes%rowtype;
begin
    if not public.is_platform_admin() then
        raise exception 'Platform administrator access is required';
    end if;
    if length(pg_catalog.btrim(coalesce(_reason, ''))) not between 5 and 1000 then
        raise exception 'Provide a moderation reason of 5 to 1000 characters';
    end if;

    select quiz.* into target_quiz
    from public.quizzes quiz
    where quiz.id = _quiz_id
    for update;
    if not found or target_quiz.visibility <> 'public' or target_quiz.status <> 'published' then
        raise exception 'This quiz is not a published public quiz';
    end if;

    insert into public.quiz_moderation_actions (
        quiz_id, quiz_title_snapshot, moderator_id, action, reason
    )
    values (_quiz_id, target_quiz.title, (select auth.uid()), 'removed', pg_catalog.btrim(_reason));

    delete from public.team_quiz_assignments assignment
    where assignment.quiz_id = _quiz_id;

    update public.quizzes
    set status = 'draft',
        visibility = 'private',
        moderation_status = 'removed',
        moderation_removed_at = now(),
        moderation_removed_by = (select auth.uid()),
        updated_at = now()
    where id = _quiz_id;
end;
$$;

create or replace function public.platform_admin_restore_quiz(_quiz_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
    target_quiz public.quizzes%rowtype;
begin
    if not public.is_platform_admin() then
        raise exception 'Platform administrator access is required';
    end if;

    select quiz.* into target_quiz
    from public.quizzes quiz
    where quiz.id = _quiz_id and quiz.moderation_status = 'removed'
    for update;
    if not found then
        raise exception 'This quiz is not under platform moderation';
    end if;

    insert into public.quiz_moderation_actions (
        quiz_id, quiz_title_snapshot, moderator_id, action, reason
    )
    values (_quiz_id, target_quiz.title, (select auth.uid()), 'restored', 'Restored by platform administrator');

    update public.quizzes
    set moderation_status = 'active',
        moderation_removed_at = null,
        moderation_removed_by = null,
        updated_at = now()
    where id = _quiz_id;
end;
$$;

do $$
declare
    table_name text;
begin
    foreach table_name in array array[
        'platform_administrators',
        'quiz_reports',
        'quiz_report_rate_limits',
        'quiz_moderation_actions',
        'account_moderation_actions'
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

    if pg_catalog.has_table_privilege('authenticated', 'public.platform_administrators', 'INSERT')
        or pg_catalog.has_table_privilege('authenticated', 'public.platform_administrators', 'UPDATE')
        or pg_catalog.has_table_privilege('authenticated', 'public.platform_administrators', 'DELETE') then
        raise exception 'Authenticated users must not be able to grant platform administrator access';
    end if;
end;
$$;

do $$
declare
    function_signature text;
begin
    foreach function_signature in array array[
        'public.is_platform_admin()',
        'public.platform_admin_is_target_admin(uuid)',
        'public.report_public_quiz(uuid,text,text)',
        'public.platform_admin_stats()',
        'public.platform_admin_users(text,integer,integer)',
        'public.platform_admin_teams(text,integer,integer)',
        'public.platform_admin_public_quizzes(text,integer,integer)',
        'public.platform_admin_reports(text,integer,integer)',
        'public.platform_admin_review_quiz_report(uuid,text,text)',
        'public.platform_admin_remove_public_quiz(uuid,text)',
        'public.platform_admin_restore_quiz(uuid)'
    ]
    loop
        execute pg_catalog.format('revoke all on function %s from public, anon, authenticated', function_signature);
    end loop;
end;
$$;

grant execute on function public.is_platform_admin() to authenticated;
grant execute on function public.platform_admin_is_target_admin(uuid) to authenticated;
grant execute on function public.report_public_quiz(uuid, text, text) to authenticated;
grant execute on function public.platform_admin_stats() to authenticated;
grant execute on function public.platform_admin_users(text, integer, integer) to authenticated;
grant execute on function public.platform_admin_teams(text, integer, integer) to authenticated;
grant execute on function public.platform_admin_public_quizzes(text, integer, integer) to authenticated;
grant execute on function public.platform_admin_reports(text, integer, integer) to authenticated;
grant execute on function public.platform_admin_review_quiz_report(uuid, text, text) to authenticated;
grant execute on function public.platform_admin_remove_public_quiz(uuid, text) to authenticated;
grant execute on function public.platform_admin_restore_quiz(uuid) to authenticated;

notify pgrst, 'reload schema';
commit;
