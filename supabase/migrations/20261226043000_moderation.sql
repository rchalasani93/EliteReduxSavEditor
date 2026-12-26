-- Moderation: moderators can delete any team or comment and read and resolve reports.
-- Every moderator action is written to mod_log by a trigger. Moderators are added only from
-- the Supabase dashboard or SQL; nothing on the site can grant the role:
--   insert into public.moderators (user_id)
--   select id from public.profiles where username = '<community name>';

create table public.moderators (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now()
);
alter table public.moderators enable row level security;
create policy "See your own moderator row" on public.moderators for select to authenticated
  using ((select auth.uid()) = user_id);
revoke insert, update, delete on public.moderators from anon, authenticated;

create function public.is_moderator() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.moderators where user_id = auth.uid());
$$;
revoke all on function public.is_moderator() from public, anon;
grant execute on function public.is_moderator() to authenticated;

create table public.mod_log (
  id bigint generated always as identity primary key,
  moderator_id uuid references public.profiles (id) on delete set null,
  action text not null,
  target_type text not null,
  target_id uuid,
  detail jsonb not null default '{}',
  created_at timestamptz not null default now()
);
create index mod_log_moderator_idx on public.mod_log (moderator_id);
alter table public.mod_log enable row level security;
create policy "Moderators read the log" on public.mod_log for select to authenticated
  using ((select public.is_moderator()));
revoke insert, update, delete on public.mod_log from anon, authenticated;
revoke all on public.mod_log from anon;

create policy "Moderators delete any team" on public.teams for delete to authenticated
  using ((select public.is_moderator()));
create policy "Moderators delete any comment" on public.comments for delete to authenticated
  using ((select public.is_moderator()));
grant select, delete on public.reports to authenticated;
create policy "Moderators read reports" on public.reports for select to authenticated
  using ((select public.is_moderator()));
create policy "Moderators resolve reports" on public.reports for delete to authenticated
  using ((select public.is_moderator()));

-- Logs moderator deletions (not people deleting their own posts). The row is read as JSON so
-- one function serves teams, comments and reports.
create function public.log_moderation() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  r jsonb := to_jsonb(old);
begin
  if actor is null or not exists (select 1 from public.moderators where user_id = actor) then
    return old;
  end if;
  if tg_table_name = 'reports' then
    insert into public.mod_log (moderator_id, action, target_type, target_id, detail)
    values (actor, 'resolve report', 'report', (r ->> 'id')::uuid,
            jsonb_build_object('reason', r -> 'reason', 'team_id', r -> 'team_id', 'comment_id', r -> 'comment_id'));
  elsif (r ->> 'user_id')::uuid is distinct from actor then
    insert into public.mod_log (moderator_id, action, target_type, target_id, detail)
    values (actor, 'delete', tg_table_name, (r ->> 'id')::uuid,
            jsonb_strip_nulls(jsonb_build_object(
              'owner', r -> 'user_id',
              'name', r -> 'name',
              'body', left(r ->> 'body', 300),
              'team_id', r -> 'team_id')));
  end if;
  return old;
end $$;
revoke all on function public.log_moderation() from public, anon, authenticated;
create trigger teams_modlog after delete on public.teams
  for each row execute function public.log_moderation();
create trigger comments_modlog after delete on public.comments
  for each row execute function public.log_moderation();
create trigger reports_modlog after delete on public.reports
  for each row execute function public.log_moderation();
