begin;

alter table public.profiles
    add column if not exists notify_team_invitations boolean not null default true,
    add column if not exists notify_quiz_activity boolean not null default true,
    add column if not exists notify_achievements boolean not null default true,
    add column if not exists account_deletion_successor_id uuid references public.profiles (id) on delete set null;

do $$
begin
    if exists (
        select 1
        from information_schema.columns
        where table_schema = 'public'
            and table_name = 'profiles'
            and column_name = 'email'
    ) then
        execute 'update public.profiles set email = null';
    end if;
end;
$$;

do $$
declare
    profile_auth_fk record;
begin
    for profile_auth_fk in
        select constraint_row.conname
        from pg_catalog.pg_constraint constraint_row
        where constraint_row.conrelid = 'public.profiles'::regclass
            and constraint_row.confrelid = 'auth.users'::regclass
            and constraint_row.contype = 'f'
    loop
        execute pg_catalog.format(
            'alter table public.profiles drop constraint %I',
            profile_auth_fk.conname
        );
    end loop;
end;
$$;

create or replace function public.get_my_notification_preferences()
returns table (
    notify_team_invitations boolean,
    notify_quiz_activity boolean,
    notify_achievements boolean
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
    if (select auth.uid()) is null or not exists (
        select 1
        from auth.users account
        where account.id = (select auth.uid())
            and not account.is_anonymous
    ) then
        raise exception 'Sign in with a permanent account to view notification settings';
    end if;

    return query
    select profile.notify_team_invitations,
        profile.notify_quiz_activity,
        profile.notify_achievements
    from public.profiles profile
    where profile.id = (select auth.uid());
end;
$$;

create or replace function public.update_my_notification_preferences(
    _notify_team_invitations boolean,
    _notify_quiz_activity boolean,
    _notify_achievements boolean
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
    if (select auth.uid()) is null or not exists (
        select 1
        from auth.users account
        where account.id = (select auth.uid())
            and not account.is_anonymous
    ) then
        raise exception 'Sign in with a permanent account to update notification settings';
    end if;

    update public.profiles
    set notify_team_invitations = _notify_team_invitations,
        notify_quiz_activity = _notify_quiz_activity,
        notify_achievements = _notify_achievements
    where id = (select auth.uid());

    if not found then
        raise exception 'Your profile could not be found';
    end if;
end;
$$;

create or replace function public.prepare_my_account_deletion(_successor_username text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
    current_user_id uuid := (select auth.uid());
    normalized_successor_username text := nullif(pg_catalog.lower(pg_catalog.btrim(_successor_username)), '');
    successor_id uuid;
begin
    if current_user_id is null or not exists (
        select 1
        from auth.users account
        where account.id = current_user_id
            and not account.is_anonymous
    ) then
        raise exception 'Sign in with a permanent account to delete it';
    end if;

    if not exists (
        select 1 from public.profiles profile where profile.id = current_user_id
    ) then
        raise exception 'Your profile could not be found';
    end if;

    if exists (
        select 1 from public.teams team where team.owner_id = current_user_id
    ) then
        raise exception 'Transfer ownership of every team in Team Settings before deleting your account';
    end if;

    if exists (
        select 1 from public.quizzes quiz where quiz.created_by = current_user_id
    ) then
        if normalized_successor_username is null then
            raise exception 'Enter the username of the person who will receive your quizzes';
        end if;

        select profile.id
        into successor_id
        from public.profiles profile
        join auth.users account on account.id = profile.id
        where profile.username = normalized_successor_username
            and profile.id <> current_user_id
            and not account.is_anonymous;

        if successor_id is null then
            raise exception 'The quiz successor username was not found or is not eligible';
        end if;
    elsif normalized_successor_username is not null then
        raise exception 'You do not own any quizzes that need a successor';
    end if;

    update public.profiles
    set account_deletion_successor_id = successor_id
    where id = current_user_id;
end;
$$;

create or replace function public.anonymize_deleted_auth_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
    successor_id uuid;
begin
    select profile.account_deletion_successor_id
    into successor_id
    from public.profiles profile
    where profile.id = old.id
    for update;

    if exists (
        select 1 from public.teams team where team.owner_id = old.id
    ) then
        raise exception 'Transfer ownership of every team before deleting this account';
    end if;

    if exists (
        select 1 from public.quizzes quiz where quiz.created_by = old.id
    ) then
        if successor_id is null or not exists (
            select 1 from auth.users account
            where account.id = successor_id and not account.is_anonymous
        ) then
            raise exception 'Transfer quiz ownership to an active account before deleting this account';
        end if;

        update public.quizzes
        set created_by = successor_id
        where created_by = old.id;
    end if;

    update public.team_invitations
    set is_active = false
    where created_by = old.id and is_active;

    update public.live_game_players
    set display_name = 'Deleted user'
    where user_id = old.id;

    delete from public.quiz_favorites where user_id = old.id;
    delete from public.user_achievement_progress where user_id = old.id;
    delete from public.team_invitation_lookup_limits where user_id = old.id;
    delete from public.team_members where user_id = old.id;

    update public.profiles
    set username = null,
        display_name = 'Deleted user',
        avatar_url = null,
        bio = '',
        preferred_program = null,
        profile_visibility = 'private',
        public_leaderboard_opt_in = false,
        public_stats_opt_in = false,
        public_team_affiliations_opt_in = false,
        notify_team_invitations = false,
        notify_quiz_activity = false,
        notify_achievements = false,
        account_deletion_successor_id = null
    where id = old.id;

    return old;
end;
$$;

drop trigger if exists anonymize_deleted_auth_user on auth.users;
create trigger anonymize_deleted_auth_user
    after delete on auth.users
    for each row execute procedure public.anonymize_deleted_auth_user();

revoke all on function public.get_my_notification_preferences() from public, anon, authenticated;
revoke all on function public.update_my_notification_preferences(boolean, boolean, boolean) from public, anon, authenticated;
revoke all on function public.prepare_my_account_deletion(text) from public, anon, authenticated;
revoke all on function public.anonymize_deleted_auth_user() from public, anon, authenticated;

grant execute on function public.get_my_notification_preferences() to authenticated;
grant execute on function public.update_my_notification_preferences(boolean, boolean, boolean) to authenticated;
grant execute on function public.prepare_my_account_deletion(text) to authenticated;

notify pgrst, 'reload schema';
commit;
