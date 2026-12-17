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
  planned jsonb;
  shifted jsonb:='{}';
  pending text[];
  changed text[];
  candidate jsonb;
  delta integer;
  rounds integer:=0;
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
      if task->'datesLocked'='true'::jsonb then
        return jsonb_build_object('error','Task dates are locked. Unlock them in Slate before rescheduling.');
      end if;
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
      -- Plan the whole chain in memory before writing anything. Revisit joins if
      -- a longer path reaches them later. Only changed tasks trigger another round.
      select jsonb_object_agg(id,body) into planned from slate_private.tasks;
      planned:=planned || jsonb_build_object(target,task);
      pending:=array[target];
      while cardinality(pending)>0 loop
        rounds:=rounds+1;
        if rounds>jsonb_array_length(workspace->'tasks') then
          return jsonb_build_object('error','Review the dependency cycle before rescheduling.');
        end if;
        changed:='{}';
        for candidate in
          select item from jsonb_each(planned) as r(k,item)
          where (rounds=1 and k=target or exists(
              select from jsonb_array_elements(item->'links') l
              where l->'push'='true'::jsonb and l->>'id'=any(pending)))
            and item->'datesLocked' is distinct from 'true'::jsonb
            and item->>'status'<>'done'
            and (g.schedule='team' or item->>'owner'=g.person_id)
        loop
          select max(
            (case left(l->>'type',1) when 'S' then p.first_day else p.last_day end)
            - (case right(l->>'type',1) when 'S' then p.next_start else p.next_due end)
            + (case when l->>'type'='FS' then 1 else 0 end))
            into delta from jsonb_array_elements(candidate->'links') l
            cross join lateral (select planned->(l->>'id') as pred) predecessor
            cross join lateral (select
              coalesce(nullif(pred->>'start',''),nullif(pred->>'due',''))::date first_day,
              coalesce(nullif(pred->>'due',''),nullif(pred->>'start',''))::date last_day,
              coalesce(nullif(candidate->>'start',''),nullif(candidate->>'due',''))::date next_start,
              coalesce(nullif(candidate->>'due',''),nullif(candidate->>'start',''))::date next_due) p
            where l->'push'='true'::jsonb;
          if delta>0 then
            if candidate->>'id'=target then
              return jsonb_build_object('error','The requested dates violate an automatic dependency. Choose later dates.');
            end if;
            if coalesce(nullif(candidate->>'due',''),nullif(candidate->>'start',''))::date + delta > date '9999-12-31' then
              return jsonb_build_object('error','This change would move a task past year 9999.');
            end if;
            if nullif(candidate->>'start','') is not null then
              candidate:=candidate || jsonb_build_object('start',(candidate->>'start')::date+delta);
            end if;
            if nullif(candidate->>'due','') is not null then
              candidate:=candidate || jsonb_build_object('due',(candidate->>'due')::date+delta);
            end if;
            planned:=planned || jsonb_build_object(candidate->>'id',candidate);
            shifted:=shifted || jsonb_build_object(candidate->>'id',candidate);
            changed:=array_append(changed,candidate->>'id');
          end if;
        end loop;
        pending:=changed;
      end loop;
      -- This transaction already holds the board revision lock. The history
      -- snapshot below still contains all original dates for one-step Undo.
      update slate_private.tasks set body=shifted->id where shifted ? id;
      -- Match the Gantt chart's four endpoint checks in both directions.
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
        where (p.id=target or s.id=target or shifted ? p.id or shifted ? s.id) and
          case l->>'type'
            when 'SS' then p.first_day>s.first_day
            when 'SF' then p.first_day>s.last_day
            when 'FF' then p.last_day>s.last_day
            when 'FS' then p.last_day>=s.first_day
          end;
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
    case when op='reschedule_task' then jsonb_build_object('dependency_conflicts',conflicts,
      'shifted_tasks',(select coalesce(jsonb_agg(jsonb_build_object('id',key,'start',value->>'start','due',value->>'due')),'[]')
                       from jsonb_each(shifted))) else '{}'::jsonb end;
end $$;
