begin;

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
begin
    if not public.quiz_public_text_is_safe(
        'How many POLLEN are staged on the FIELD in total at the beginning of a MATCH? 24 32 40 48'
    ) then
        raise exception 'The quiz-screen regression check failed: an eight-digit answer sequence was blocked';
    end if;
    if public.quiz_public_text_is_safe('Call 415 555 0133') then
        raise exception 'The quiz-screen regression check failed: a ten-digit phone number was allowed';
    end if;
end;
$$;

notify pgrst, 'reload schema';
commit;
