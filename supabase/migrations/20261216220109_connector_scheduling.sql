-- Schedule access is a separate, member-controlled restriction on tasks:write.
-- Existing connections retain their original permissions.
alter table slate_private.connectors add column schedule text not null default 'off'
  check (schedule='off' or (writable and schedule in ('mine','team')));

-- Browser calls. Grants belong only to the verified, signed-in member.
create or replace function slate_private.integrations(op text, args jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  who uuid:=auth.uid();
  person text:=slate_private.person();
  code text;
  result jsonb;
begin
  if who is null or person is null then raise insufficient_privilege; end if;
  if op='authorize' then
    if coalesce(args->>'challenge','') !~ '^[a-zA-Z0-9_-]{43}$'
      or coalesce(args->>'client','') not in ('claude','chatgpt') then raise exception 'Invalid client'; end if;
    delete from slate_private.connectors where account=who
      and (expires<=now() or (code_hash is not null and created<now()-interval '5 minutes'));
    code:=replace(gen_random_uuid()::text||gen_random_uuid()::text,'-','');
    insert into slate_private.connectors(account,person_id,client,writable,schedule,challenge,code_hash)
    values(who,person,args->>'client',coalesce((args->>'write')::boolean,false),
      coalesce(args->>'schedule','off'),args->>'challenge',
      sha256(convert_to(code,'UTF8')));
    return jsonb_build_object('code',code);
  elsif op='set_schedule' then
    update slate_private.connectors set schedule=args->>'schedule'
      where account=who and person_id=person and id=(args->>'id')::uuid
      and writable and expires>now() and access_hash is not null;
    if not found then raise insufficient_privilege; end if;
    return jsonb_build_object('schedule',args->>'schedule');
  elsif op='revoke' then
    delete from slate_private.connectors where account=who and id=(args->>'id')::uuid;
    return jsonb_build_object('revoked',found);
  elsif op='list' then
    select coalesce(jsonb_agg(jsonb_build_object('id',id,'client',client,'write',writable,'schedule',schedule,
      'created',created,'expires',expires) order by created desc),'[]') into result
      from slate_private.connectors where account=who and expires>now() and access_hash is not null;
    return result;
  elsif op='activity' then
    -- Each version stores the previous state. Pair it with the next version or the live board.
    with versions as (
      select h.*,lead(previous_board,1,slate_private.snapshot()->'board') over(order by revision) as after_board
      from slate_private.history h
    ), events as (
      select v.revision+1 as revision,v.changed_at,v.origin,v.reason,
        coalesce((select p->>'name' from jsonb_array_elements(v.previous_board->'people') p
                  where p->>'id'=m.person_id),'Former member') as actor,
        coalesce(changes.items,'[]') as changes
      from versions v left join auth.users u on u.id=v.actor
      left join slate_private.members m on m.email=lower(u.email)
      cross join lateral (
        select jsonb_agg(jsonb_build_object('id',coalesce(a.item,b.item)->>'id',
          'title',coalesce(b.item,a.item)->>'title',
          'action',case when a.item is null then 'Created' when b.item is null then 'Deleted' else 'Updated' end,
          'fields',case when a.item is not null and b.item is not null then
            (select jsonb_agg(k) from jsonb_object_keys(a.item||b.item) k where a.item->k is distinct from b.item->k) end,
          'before',case when v.origin<>'slate' then a.item end,
          'after',case when v.origin<>'slate' then b.item end)) as items
        from jsonb_array_elements(v.previous_board->'tasks') a(item)
        full join jsonb_array_elements(v.after_board->'tasks') b(item) on a.item->>'id'=b.item->>'id'
        where a.item is distinct from b.item
      ) changes
    ) select coalesce(jsonb_agg(to_jsonb(events) order by revision desc),'[]') into result from events;
    return result;
  end if;
  raise exception 'Unsupported action';
end $$;

-- Service-only adapter. Recheck the verified account, membership and grant in the same
-- transaction as each operation. Caller cannot choose the actor, application or owner.
create or replace function slate_private.agent(op text, secret text, args jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  g slate_private.connectors%rowtype;
  digest bytea:=sha256(convert_to(secret,'UTF8'));
  access_key text;
  refresh_key text;
  rev bigint;
  workspace jsonb;
  target text:=args->>'id';
  task jsonb;
  date_value text;
  conflicts jsonb;
  note text:=args->>'note';
  source text:=args->>'source_url';
begin
  if auth.uid() is not null or auth.role() is distinct from 'service_role' then raise insufficient_privilege; end if;
  select c.* into g from slate_private.connectors c
    join auth.users u on u.id=c.account
    join slate_private.members m on m.person_id=c.person_id and m.email=lower(u.email)
    where c.expires>now() and u.email_confirmed_at is not null and u.deleted_at is null
      and not coalesce(u.is_anonymous,false) and (u.banned_until is null or u.banned_until<now())
      and case op
        when 'exchange' then c.code_hash=digest and c.created>now()-interval '5 minutes' and c.challenge=args->>'challenge' and c.client=args->>'client'
        when 'refresh' then c.refresh_hash=digest and c.client=args->>'client'
        else c.access_hash=digest and c.access_until>now() end
    for update of c;
  if not found then return null; end if;
  if op in ('exchange','refresh') then
    access_key:='sl_at_'||replace(gen_random_uuid()::text||gen_random_uuid()::text,'-','');
    refresh_key:='sl_rt_'||replace(gen_random_uuid()::text||gen_random_uuid()::text,'-','');
    update slate_private.connectors set code_hash=null,
      access_hash=sha256(convert_to(access_key,'UTF8')),refresh_hash=sha256(convert_to(refresh_key,'UTF8')),
      access_until=least(now()+interval '1 hour',g.expires) where id=g.id;
    return jsonb_build_object('access_token',access_key,'refresh_token',refresh_key,'token_type','Bearer',
      'expires_in',least(3600,floor(extract(epoch from g.expires-now()))),
      'scope',case when g.writable then 'tasks:read tasks:write' else 'tasks:read' end);
  end if;
  if op='check' then return jsonb_build_object('write',g.writable,'schedule',g.schedule); end if;
  if op not in ('read','create_task','update_task','reschedule_task') then raise exception 'Unsupported operation'; end if;
  if op<>'read' and not g.writable then raise insufficient_privilege; end if;
  if op='reschedule_task' and g.schedule='off' then raise insufficient_privilege; end if;
  if op<>'reschedule_task' and args ?| array['start','due'] then raise exception 'Use reschedule_task'; end if;
  if op='read' then
    select revision into rev from public.slate_revision where id for share;
  else
    select revision into rev from public.slate_revision where id for update;
  end if;
  select jsonb_build_object('people',people,'projects',projects,'tasks',
    coalesce((select jsonb_agg(body order by position,id) from slate_private.tasks),'[]')) into workspace
    from slate_private.directory where id;
  if op='read' then return workspace||jsonb_build_object('revision',rev,'me',g.person_id,'write',g.writable,'schedule',g.schedule); end if;
  if length(args->>'reason') not between 1 and 300 or args->>'reason' is null
    or (source is not null and (length(source)>2048 or source !~ '^https://'))
    or length(note)>4000 or length(args->>'title')>240 then raise exception 'Invalid task fields'; end if;
  if op='create_task' then
    if coalesce(length(args->>'request_id'),0) not between 8 and 160
       or coalesce(length(btrim(args->>'title')),0)=0 then raise exception 'Invalid task'; end if;
    target:='mcp-'||encode(sha256(convert_to(g.account::text||':'||(args->>'request_id'),'UTF8')),'hex');
    select body into task from slate_private.tasks where id=target;
    if found then return jsonb_build_object('task',task,'revision',rev,'duplicate',true); end if;
    if coalesce(args->>'project','')<>'' and not exists(
      select 1 from jsonb_array_elements(workspace->'projects') p where p->>'id'=args->>'project'
    ) then return jsonb_build_object('error','Unknown project. Call list_projects first.'); end if;
    task:=jsonb_build_object('id',target,'status','inbox','owner',g.person_id,'project',coalesce(args->>'project',''),
      'title',btrim(args->>'title'),'notes',coalesce(note,''),'due','','priority','','cover','','checklist','[]'::jsonb);
  else
    select body into task from slate_private.tasks where id=target;
    if not found then return jsonb_build_object('error','Unknown task.'); end if;
    if (args->>'revision')::bigint is distinct from rev then return jsonb_build_object('error','Board changed. Read the task and review it before retrying.'); end if;
    if op='reschedule_task' then
      if g.schedule='mine' and task->>'owner' is distinct from g.person_id then
        return jsonb_build_object('error','You can only reschedule tasks assigned to the connected person.');
      end if;
      if not (args ?| array['start','due']) or args - array['id','revision','reason','start','due'] <> '{}'::jsonb
         or jsonb_typeof(args->'reason') <> 'string' or btrim(args->>'reason')='' then
        return jsonb_build_object('error','Provide a reason and start or due dates only.');
      end if;
      for date_value in select value from jsonb_each_text(args) where key in ('start','due') loop
        if date_value is null or date_value !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
           or not pg_input_is_valid(date_value,'date') then
          return jsonb_build_object('error','Use real calendar dates in YYYY-MM-DD format.');
        end if;
      end loop;
      if coalesce(args->>'start',task->>'start','') > coalesce(args->>'due',task->>'due','')
         and coalesce(args->>'due',task->>'due','') <> '' then
        return jsonb_build_object('error','Start cannot follow due. Pass both dates to move the whole task.');
      end if;
      if task @> (args - array['id','revision','reason']) then
        return jsonb_build_object('task',task,'revision',rev,'unchanged',true);
      end if;
      task:=task || (args - array['id','revision','reason']);
      -- Match the Gantt chart's finish-to-start and start-to-start checks in both directions.
      with items as (
        select case when id=target then task else body end as item from slate_private.tasks
      ), dated as (
        select item, item->>'id' as id,
          coalesce(nullif(item->>'start',''),nullif(item->>'due','')) as first_day,
          coalesce(nullif(item->>'due',''),nullif(item->>'start','')) as last_day from items
      )
      select coalesce(jsonb_agg(jsonb_build_object('predecessor',p.id,'successor',s.id,'type',l->>'type')),'[]')
        into conflicts from dated s cross join lateral jsonb_array_elements(s.item->'links') l
        join dated p on p.id=l->>'id'
        where (p.id=target or s.id=target) and
          case when l->>'type'='SS' then p.first_day>s.first_day else p.last_day>=s.first_day end;
    end if;
    if args?'title' or args?'priority' or args?'suggest_status' then
      if task->>'owner' is distinct from g.person_id then return jsonb_build_object('error','Only notes and links can be added to other tasks.'); end if;
    end if;
    if args?'title' then task:=task||jsonb_build_object('title',btrim(args->>'title')); end if;
    if args?'priority' then task:=task||jsonb_build_object('priority',args->>'priority'); end if;
    if args?'suggest_status' then task:=task||jsonb_build_object('suggestedStatus',args->>'suggest_status'); end if;
    if note is not null then task:=task||jsonb_build_object('notes',concat_ws(E'\n\n',nullif(task->>'notes',''),note)); end if;
  end if;
  if source is not null and not coalesce(task->'sources','[]') ? source then
    task:=task||jsonb_build_object('sources',coalesce(task->'sources','[]')||jsonb_build_array(source));
  end if;
  if coalesce(length(task->>'title'),0)=0 or (task->>'priority') not in ('','High','Medium','Low')
    or (task->>'suggestedStatus') not in ('inbox','todo','doing','done') then raise exception 'Invalid edit'; end if;
  insert into slate_private.history(revision,actor,previous_board,origin,reason,task_id)
    values(rev,g.account,workspace,g.client,args->>'reason',target);
  delete from slate_private.history where revision<=rev-100;
  insert into slate_private.tasks(id,position,body) values(target,
    (select coalesce(min(position),1)-1 from slate_private.tasks),task)
    on conflict(id) do update set body=excluded.body;
  update public.slate_revision set revision=rev+1,changed_at=now() where id;
  return jsonb_build_object('task',task,'revision',rev+1) ||
    case when op='reschedule_task' then jsonb_build_object('dependency_conflicts',conflicts) else '{}'::jsonb end;
end $$;
