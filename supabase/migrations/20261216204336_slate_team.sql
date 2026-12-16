-- One invitation-only team per deployment. Only the revision counter is published.
create schema slate_private;
revoke all on schema slate_private from public, anon, authenticated;
grant usage on schema slate_private to authenticated;

create table slate_private.members (
  email text primary key check(email=lower(email)),
  person_id text not null unique
);
create table slate_private.directory (
  id boolean primary key default true check(id),
  people jsonb not null default '[]',
  projects jsonb not null default '[]'
);
create table slate_private.tasks (
  id text primary key,
  position integer not null,
  body jsonb not null check(body->>'id'=id and jsonb_typeof(body->'title')='string'
    and body->>'status' in ('inbox','todo','doing','done'))
);
create table public.slate_revision (
  id boolean primary key default true check(id),
  revision bigint not null default 0,
  changed_at timestamptz not null default now()
);
create table slate_private.history (
  revision bigint primary key, actor uuid not null, changed_at timestamptz default now(),
  previous_board jsonb not null
);
insert into slate_private.directory default values;
insert into public.slate_revision default values;
alter table slate_private.members enable row level security;
alter table slate_private.directory enable row level security;
alter table slate_private.tasks enable row level security;
alter table slate_private.history enable row level security;
alter table public.slate_revision enable row level security;
revoke all on all tables in schema slate_private from public, anon, authenticated;
revoke all on public.slate_revision from public, anon, authenticated;
grant select on public.slate_revision to authenticated;

-- Check the current verified Auth record, including revocation, on every request.
create function slate_private.person() returns text
language sql stable security definer set search_path='' as $$
  select m.person_id from auth.users u join slate_private.members m on m.email=lower(u.email)
  where u.id=(select auth.uid()) and u.email_confirmed_at is not null
    and u.deleted_at is null and (u.banned_until is null or u.banned_until<now())
    and not coalesce(u.is_anonymous,false)
$$;
create policy team_reads_revision on public.slate_revision for select to authenticated
using ((select slate_private.person()) is not null);
alter publication supabase_realtime add table public.slate_revision;

create function slate_private.snapshot() returns jsonb
language sql stable security definer set search_path='' as $$
  select jsonb_build_object('revision',r.revision,'person',slate_private.person(),
   'board',jsonb_build_object('people',d.people,'projects',d.projects,
   'tasks',coalesce((select jsonb_agg(t.body order by position,id) from slate_private.tasks t),'[]')))
   from public.slate_revision r join slate_private.directory d using(id)
   where (select auth.uid()) is not null and (select slate_private.person()) is not null
$$;

-- Lock the revision before applying the full edit. Stale clients must reload.
create function slate_private.save_board(expected bigint, board jsonb) returns bigint
language plpgsql security definer set search_path='' as $$
declare current_revision bigint;
begin
  if auth.uid() is null or slate_private.person() is null then
    raise insufficient_privilege using message='Team access required';
  end if;
  select revision into current_revision from public.slate_revision where id for update;
  if expected is distinct from current_revision then
    raise exception 'Board changed. Reload before saving.' using errcode='40001';
  end if;
  if jsonb_typeof(board->'tasks') is distinct from 'array'
    or jsonb_typeof(board->'people') is distinct from 'array'
    or jsonb_typeof(board->'projects') is distinct from 'array'
    or exists(select 1 from slate_private.members m where not exists(
       select 1 from jsonb_array_elements(board->'people') p where p->>'id'=m.person_id))
  then raise exception 'Board must retain the profiles of all team members'; end if;
  insert into slate_private.history(revision,actor,previous_board)
    values(current_revision,auth.uid(),slate_private.snapshot()->'board');
  delete from slate_private.history where revision<=current_revision-100;
  update slate_private.directory set people=board->'people',projects=board->'projects' where id;
  delete from slate_private.tasks t where not exists
    (select 1 from jsonb_array_elements(board->'tasks') e where e->>'id'=t.id);
  insert into slate_private.tasks as old(id,position,body)
    select item->>'id',pos,item from jsonb_array_elements(board->'tasks') with ordinality as a(item,pos)
    on conflict(id) do update set position=excluded.position, body=excluded.body
    where (old.position,old.body) is distinct from (excluded.position,excluded.body);
  update public.slate_revision set revision=revision+1,changed_at=now() where id;
  return current_revision+1;
end $$;
revoke execute on all functions in schema slate_private from public, anon, authenticated;
grant execute on all functions in schema slate_private to authenticated;
create function public.slate_read() returns jsonb
language sql stable security invoker set search_path='' as $$ select slate_private.snapshot() $$;
create function public.slate_save(expected bigint,board jsonb) returns bigint
language sql security invoker set search_path='' as $$ select slate_private.save_board(expected,board) $$;
revoke all on function public.slate_read(), public.slate_save(bigint,jsonb) from public, anon, authenticated;
grant execute on function public.slate_read(), public.slate_save(bigint,jsonb) to authenticated;
