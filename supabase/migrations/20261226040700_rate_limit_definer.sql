-- The rate limit counts the caller's own recent rows. Players can't read reports, so the
-- count runs with the function owner's rights; it only ever looks at auth.uid()'s rows.
create or replace function public.rate_limit() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  n int;
  max_n int := tg_argv[1]::int;
  win interval := tg_argv[0]::interval;
begin
  if tg_table_name not in ('teams', 'comments', 'reports') then
    raise exception 'rate_limit: unexpected table';
  end if;
  execute format('select count(*) from public.%I where user_id = $1 and created_at > now() - $2',
                 tg_table_name)
    into n using auth.uid(), win;
  if n >= max_n then
    raise exception 'Slow down: you can add % of these per %.', max_n, win
      using errcode = 'P0001';
  end if;
  return new;
end $$;
revoke all on function public.rate_limit() from public, anon, authenticated;
