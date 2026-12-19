begin;

alter table public.live_game_secrets
    drop constraint if exists live_game_secrets_join_code_check;

create or replace function public.generate_live_game_join_code()
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
    pin_length integer;
    generated_code text;
begin
    loop
        pin_length := 6 + pg_catalog.floor(pg_catalog.random() * 3)::integer;
        generated_code := '';
        for digit_index in 1..pin_length loop
            generated_code := generated_code
                || ((pg_catalog.floor(pg_catalog.random() * 10)::integer)::text);
        end loop;
        exit when not exists (
            select 1
            from public.live_game_secrets secret
            where secret.join_code = generated_code
        );
    end loop;
    return generated_code;
end;
$$;

do $$
declare
    existing_game record;
begin
    for existing_game in
        select secret.game_id
        from public.live_game_secrets secret
    loop
        update public.live_game_secrets
        set join_code = public.generate_live_game_join_code()
        where game_id = existing_game.game_id;
    end loop;
end;
$$;

alter table public.live_game_secrets
    add constraint live_game_secrets_join_code_check
        check (join_code ~ '^[0-9]{6,8}$');

create or replace function public.join_live_game(_join_code text, _display_name text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
    target_game public.live_games%rowtype;
    target_player public.live_game_players%rowtype;
    clean_display_name text;
    clean_join_code text;
    request_user_id uuid := (select auth.uid());
begin
    if request_user_id is null then
        raise exception 'Continue as a guest or sign in before joining a game';
    end if;

    insert into public.live_game_join_rate_limits (user_id, window_started_at, attempts)
    values (request_user_id, now(), 1)
    on conflict (user_id) do update
    set window_started_at = case
            when public.live_game_join_rate_limits.window_started_at <= now() - interval '1 minute'
                then now()
            else public.live_game_join_rate_limits.window_started_at
        end,
        attempts = case
            when public.live_game_join_rate_limits.window_started_at <= now() - interval '1 minute'
                then 1
            else public.live_game_join_rate_limits.attempts + 1
        end
    where public.live_game_join_rate_limits.window_started_at <= now() - interval '1 minute'
        or public.live_game_join_rate_limits.attempts < 20;
    if not found then
        raise exception 'Too many game PIN attempts. Wait a minute and then try again';
    end if;

    clean_display_name := pg_catalog.btrim(
        pg_catalog.regexp_replace(coalesce(_display_name, ''), '[[:cntrl:]]', '', 'g')
    );
    if pg_catalog.length(clean_display_name) not between 2 and 24 then
        raise exception 'Choose a display name between 2 and 24 characters';
    end if;

    clean_join_code := pg_catalog.btrim(coalesce(_join_code, ''));
    if clean_join_code !~ '^[0-9]{6,8}$' then
        raise exception 'Enter a valid 6–8 digit game PIN';
    end if;

    select game.* into target_game
    from public.live_games game
    join public.live_game_secrets secret on secret.game_id = game.id
    where secret.join_code = clean_join_code
    for update of game;
    if not found or target_game.status = 'cancelled'
        or target_game.expires_at <= now() then
        raise exception 'This game PIN is invalid or the room is closed';
    end if;

    select player.* into target_player
    from public.live_game_players player
    where player.game_id = target_game.id
        and player.user_id = request_user_id
    for update;
    if found then
        if target_player.removed_at is not null then
            raise exception 'The host removed you from this game';
        end if;
        if exists (
            select 1
            from public.live_game_players player
            where player.game_id = target_game.id
                and player.removed_at is null
                and player.user_id <> request_user_id
                and pg_catalog.lower(player.display_name) = pg_catalog.lower(clean_display_name)
        ) then
            raise exception 'That display name is already in this game. Choose another';
        end if;
        update public.live_game_players player
        set display_name = clean_display_name
        where player.id = target_player.id;
        update public.live_games game set updated_at = now() where game.id = target_game.id;
        return target_game.id;
    end if;

    if target_game.status <> 'lobby' then
        raise exception 'This game has already started';
    end if;
    if exists (
        select 1
        from public.live_game_players player
        where player.game_id = target_game.id
            and player.removed_at is null
            and pg_catalog.lower(player.display_name) = pg_catalog.lower(clean_display_name)
    ) then
        raise exception 'That display name is already in this game. Choose another';
    end if;

    insert into public.live_game_players (game_id, user_id, display_name)
    values (target_game.id, request_user_id, clean_display_name);
    update public.live_games game set updated_at = now() where game.id = target_game.id;
    return target_game.id;
end;
$$;

revoke all on function public.generate_live_game_join_code() from public, anon, authenticated;
revoke all on function public.join_live_game(text, text) from public, anon, authenticated;
grant execute on function public.generate_live_game_join_code() to authenticated;
grant execute on function public.join_live_game(text, text) to authenticated;

notify pgrst, 'reload schema';
commit;