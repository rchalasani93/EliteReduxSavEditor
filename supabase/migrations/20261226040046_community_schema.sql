-- Community for Redux Save Studio: profiles, shared teams, ratings, comments and reports.
-- Every table has row level security: anyone can read shared content, and people can only
-- create, change or delete their own rows. Limits are enforced here, not in the browser.

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  -- ASCII only, lower case, 3-20 characters: no look-alike Unicode names, no padding tricks.
  username text not null unique check (username ~ '^[a-z0-9_]{3,20}$'),
  created_at timestamptz not null default now()
);

create table public.teams (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 40),
  description text not null default '' check (char_length(description) <= 500),
  format text not null default 'singles' check (format in ('singles', 'doubles')),
  game_version text not null default '' check (char_length(game_version) <= 20),
  sets jsonb not null check (
    jsonb_typeof(sets) = 'array'
    and jsonb_array_length(sets) between 1 and 6
    and pg_column_size(sets) < 16000
  ),
  species int[] not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index teams_created_idx on public.teams (created_at desc);
create index teams_user_idx on public.teams (user_id);
create index teams_species_idx on public.teams using gin (species);

create table public.ratings (
  team_id uuid not null references public.teams (id) on delete cascade,
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  stars smallint not null check (stars between 1 and 5),
  created_at timestamptz not null default now(),
  primary key (team_id, user_id)
);
create index ratings_user_idx on public.ratings (user_id);

create table public.comments (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references public.teams (id) on delete cascade,
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  body text not null check (char_length(btrim(body)) between 1 and 1000),
  created_at timestamptz not null default now()
);
create index comments_team_idx on public.comments (team_id, created_at);
create index comments_user_idx on public.comments (user_id);

create table public.reports (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  team_id uuid references public.teams (id) on delete cascade,
  comment_id uuid references public.comments (id) on delete cascade,
  reason text not null check (char_length(reason) between 1 and 500),
  created_at timestamptz not null default now(),
  check (team_id is not null or comment_id is not null)
);
create index reports_user_idx on public.reports (user_id);
create index reports_team_idx on public.reports (team_id);
create index reports_comment_idx on public.reports (comment_id);

-- Owner columns can't be changed after insert, and timestamps come from the server.
create function public.guard_team() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'UPDATE' then
    new.user_id := old.user_id;
    new.created_at := old.created_at;
  else
    new.user_id := auth.uid();
    new.created_at := now();
  end if;
  new.updated_at := now();
  -- Species list for filtering, taken from the sets themselves.
  select coalesce(array_agg(distinct (s ->> 'species')::int), '{}')
    into new.species
    from jsonb_array_elements(new.sets) s
    where (s ->> 'species') ~ '^[0-9]{1,5}$';
  return new;
end $$;
create trigger teams_guard before insert or update on public.teams
  for each row execute function public.guard_team();

create function public.guard_owned() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'UPDATE' then
    new.user_id := old.user_id;
    new.created_at := old.created_at;
  else
    new.user_id := auth.uid();
    new.created_at := now();
  end if;
  return new;
end $$;
create trigger ratings_guard before insert or update on public.ratings
  for each row execute function public.guard_owned();
create trigger comments_guard before insert or update on public.comments
  for each row execute function public.guard_owned();
create trigger reports_guard before insert on public.reports
  for each row execute function public.guard_owned();

create function public.guard_profile() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'UPDATE' then
    new.id := old.id;
    new.created_at := old.created_at;
  else
    new.id := auth.uid();
    new.created_at := now();
  end if;
  return new;
end $$;
create trigger profiles_guard before insert or update on public.profiles
  for each row execute function public.guard_profile();

-- Rate limits per person (replaced in 20261226040700_rate_limit_definer.sql).
create function public.rate_limit() returns trigger
language plpgsql set search_path = '' as $$
declare
  n int;
  max_n int := tg_argv[1]::int;
  win interval := tg_argv[0]::interval;
begin
  execute format('select count(*) from %I.%I where user_id = $1 and created_at > now() - $2',
                 tg_table_schema, tg_table_name)
    into n using auth.uid(), win;
  if n >= max_n then
    raise exception 'Slow down: you can add % of these per %.', max_n, win
      using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger teams_rate before insert on public.teams
  for each row execute function public.rate_limit('1 day', '10');
create trigger comments_rate before insert on public.comments
  for each row execute function public.rate_limit('1 hour', '30');
create trigger reports_rate before insert on public.reports
  for each row execute function public.rate_limit('1 day', '10');

-- No rating your own team.
create function public.no_self_rating() returns trigger
language plpgsql set search_path = '' as $$
begin
  if exists (select 1 from public.teams t where t.id = new.team_id and t.user_id = auth.uid()) then
    raise exception 'You can''t rate your own team.' using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger ratings_self before insert or update on public.ratings
  for each row execute function public.no_self_rating();

-- Row level security.
alter table public.profiles enable row level security;
alter table public.teams enable row level security;
alter table public.ratings enable row level security;
alter table public.comments enable row level security;
alter table public.reports enable row level security;

create policy "Profiles are public" on public.profiles for select using (true);
create policy "Create your own profile" on public.profiles for insert to authenticated
  with check ((select auth.uid()) = id);
create policy "Rename your own profile" on public.profiles for update to authenticated
  using ((select auth.uid()) = id) with check ((select auth.uid()) = id);

create policy "Teams are public" on public.teams for select using (true);
create policy "Share your own teams" on public.teams for insert to authenticated
  with check ((select auth.uid()) = user_id);
create policy "Edit your own teams" on public.teams for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "Delete your own teams" on public.teams for delete to authenticated
  using ((select auth.uid()) = user_id);

create policy "Ratings are public" on public.ratings for select using (true);
create policy "Rate as yourself" on public.ratings for insert to authenticated
  with check ((select auth.uid()) = user_id);
create policy "Change your rating" on public.ratings for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "Remove your rating" on public.ratings for delete to authenticated
  using ((select auth.uid()) = user_id);

create policy "Comments are public" on public.comments for select using (true);
create policy "Comment as yourself" on public.comments for insert to authenticated
  with check ((select auth.uid()) = user_id);
create policy "Delete your own comments" on public.comments for delete to authenticated
  using ((select auth.uid()) = user_id);

-- Reports are write-only for players; they are read in the Supabase dashboard.
create policy "Report as yourself" on public.reports for insert to authenticated
  with check ((select auth.uid()) = user_id);

-- Only the columns players may set are writable.
revoke insert, update on public.teams from anon, authenticated;
grant insert (name, description, format, game_version, sets) on public.teams to authenticated;
grant update (name, description, format, game_version, sets) on public.teams to authenticated;
revoke insert, update on public.profiles from anon, authenticated;
grant insert (username) on public.profiles to authenticated;
grant update (username) on public.profiles to authenticated;
revoke insert, update on public.ratings from anon, authenticated;
grant insert (team_id, stars) on public.ratings to authenticated;
grant update (stars) on public.ratings to authenticated;
revoke insert, update on public.comments from anon, authenticated;
grant insert (team_id, body) on public.comments to authenticated;
revoke all on public.reports from anon;
revoke insert, update, select, delete on public.reports from authenticated;
grant insert (team_id, comment_id, reason) on public.reports to authenticated;
revoke delete on public.profiles from anon, authenticated;

-- Team list with author and scores. security_invoker keeps the tables' RLS in force.
create view public.team_summaries with (security_invoker = true) as
select t.id, t.name, t.description, t.format, t.game_version, t.sets, t.species,
       t.created_at, t.updated_at, t.user_id, p.username,
       coalesce(r.avg_stars, 0)::numeric(3,2) as avg_stars,
       coalesce(r.n, 0) as ratings,
       coalesce(c.n, 0) as comments
from public.teams t
join public.profiles p on p.id = t.user_id
left join (select team_id, avg(stars) as avg_stars, count(*) as n from public.ratings group by team_id) r
  on r.team_id = t.id
left join (select team_id, count(*) as n from public.comments group by team_id) c
  on c.team_id = t.id;
grant select on public.team_summaries to anon, authenticated;

-- Delete your account: removes the sign-in and, through cascades, everything you posted.
create function public.delete_my_account() returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then
    raise exception 'Not signed in.' using errcode = '28000';
  end if;
  delete from auth.users where id = auth.uid();
end $$;
revoke all on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;
revoke all on function public.rate_limit() from public, anon, authenticated;
revoke all on function public.guard_team() from public, anon, authenticated;
revoke all on function public.guard_owned() from public, anon, authenticated;
revoke all on function public.guard_profile() from public, anon, authenticated;
revoke all on function public.no_self_rating() from public, anon, authenticated;
