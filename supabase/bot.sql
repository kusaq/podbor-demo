-- Apply locally after contacts.sql and domain.sql. No public Data API access.
create table if not exists public.bot_supplier_profiles (
 user_id bigint primary key references public.app_users(tg_id) on update cascade on delete cascade,
 brands text[] not null default '{}', active boolean not null default true
);
create table if not exists public.bot_request_specs (
 request_id uuid primary key references public.crm_requests(id),company_id uuid not null references public.app_companies(id),brand text not null,model_at_selection text not null,color text not null default '',trim text not null default ''
);
create index if not exists bot_specs_company on public.bot_request_specs(company_id);
alter table public.bot_request_specs enable row level security;
revoke all on public.bot_request_specs from public,anon,authenticated;
grant select,insert,update on public.bot_request_specs to service_role;
create table if not exists public.bot_jobs (
 id bigint primary key, actor_id bigint not null, payload jsonb not null,
 state text not null default 'pending' check(state in ('pending','running','done','failed')),
 lease_until timestamptz, attempts integer not null default 0, transcript text, error_code text, created_at timestamptz not null default now()
);
create table if not exists public.bot_threads (
 id uuid primary key default gen_random_uuid(), company_id uuid not null references public.app_companies(id),
 request_id uuid not null references public.crm_requests(id), supplier_id bigint not null references public.app_users(tg_id) on update cascade,
 code text not null default substr(replace(gen_random_uuid()::text,'-',''),1,12), unique(request_id,supplier_id),unique(code)
);
create table if not exists public.bot_context (
 user_id bigint primary key references public.app_users(tg_id) on update cascade on delete cascade,
 request_id uuid references public.crm_requests(id), thread_id uuid references public.bot_threads(id),
 company_id uuid references public.app_companies(id), offer_id uuid references public.request_offers(id), dialogue jsonb not null default '[]'
);
create table if not exists public.bot_proposals (
 id uuid primary key default gen_random_uuid(), company_id uuid not null references public.app_companies(id), actor_id bigint not null references public.app_users(tg_id) on update cascade,
 request_id uuid references public.crm_requests(id), request_version integer, job_id bigint unique references public.bot_jobs(id), action text not null,
 data jsonb not null, transcript text not null, preview text not null, state text not null default 'pending',
 expires_at timestamptz not null default now()+interval '30 minutes', result jsonb, created_at timestamptz not null default now()
);
create table if not exists public.bot_messages (
 id uuid primary key default gen_random_uuid(),thread_id uuid not null references public.bot_threads(id), actor_id bigint not null references public.app_users(tg_id) on update cascade,
 job_id bigint unique references public.bot_jobs(id), parsed jsonb, sanitized_text text not null, redactions jsonb not null default '[]',created_at timestamptz not null default now()
);
create table if not exists public.bot_outbox (
 id uuid primary key default gen_random_uuid(), chat_id bigint not null references public.app_users(tg_id) on update cascade,
 actor_id bigint references public.app_users(tg_id) on update cascade, scope_company_id uuid references public.app_companies(id), request_id uuid references public.crm_requests(id), thread_id uuid references public.bot_threads(id), proposal_id uuid references public.bot_proposals(id),
 dedupe_key text unique, body jsonb not null, state text not null default 'pending' check(state in ('pending','sending','sent','failed','uncertain')),
 telegram_message_id bigint, error_code text,created_at timestamptz not null default now()
);
alter table public.bot_outbox add column if not exists message_id uuid references public.bot_messages(id);
create unique index if not exists bot_outbox_message on public.bot_outbox(message_id) where message_id is not null;
create index if not exists bot_jobs_pending on public.bot_jobs(state,lease_until,created_at);
create index if not exists bot_threads_supplier on public.bot_threads(supplier_id);
create index if not exists bot_threads_company on public.bot_threads(company_id);
create index if not exists bot_context_offer on public.bot_context(offer_id);
create index if not exists bot_context_request on public.bot_context(request_id);
create index if not exists bot_context_thread on public.bot_context(thread_id);
create index if not exists bot_proposal_actor on public.bot_proposals(actor_id,created_at);
create index if not exists bot_proposal_request on public.bot_proposals(request_id);
create index if not exists bot_messages_thread on public.bot_messages(thread_id,created_at);
create index if not exists bot_messages_actor on public.bot_messages(actor_id);
create index if not exists bot_outbox_pending on public.bot_outbox(state,created_at);
create index if not exists bot_outbox_thread on public.bot_outbox(thread_id,chat_id,telegram_message_id);
create index if not exists bot_outbox_proposal on public.bot_outbox(proposal_id);
create index if not exists bot_outbox_request on public.bot_outbox(request_id);
create index if not exists bot_outbox_scope on public.bot_outbox(scope_company_id);
create index if not exists bot_outbox_actor on public.bot_outbox(actor_id);
alter table public.bot_supplier_profiles enable row level security;
alter table public.bot_jobs enable row level security;
alter table public.bot_threads enable row level security;
alter table public.bot_context enable row level security;
alter table public.bot_proposals enable row level security;
alter table public.bot_messages enable row level security;
alter table public.bot_outbox enable row level security;
revoke all on public.bot_supplier_profiles,public.bot_jobs,public.bot_threads,public.bot_context,public.bot_proposals,public.bot_messages,public.bot_outbox from public,anon,authenticated;
grant select,insert,update on public.bot_supplier_profiles,public.bot_jobs,public.bot_threads,public.bot_context,public.bot_proposals,public.bot_messages,public.bot_outbox to service_role;

create or replace function public.bot_claim_job()
returns jsonb language plpgsql security invoker set search_path=public,pg_temp as $$
declare j public.bot_jobs%rowtype;
begin
 perform pg_advisory_xact_lock(710230191);
 update public.bot_jobs set state='failed',error_code='attempts_exhausted',lease_until=null where state='running' and lease_until<now() and attempts>=3;
 select * into j from public.bot_jobs where (state='pending' or state='running' and lease_until<now()) and attempts<3 and not exists(select 1 from public.bot_jobs active where active.actor_id=bot_jobs.actor_id and active.id<>bot_jobs.id and active.state='running' and active.lease_until>now()) order by created_at,id for update skip locked limit 1;
 if not found then return null;end if;
 update public.bot_jobs set state='running',lease_until=now()+interval '5 minutes',attempts=attempts+1 where id=j.id returning * into j;
 return to_jsonb(j);
end $$;
create or replace function public.bot_thread_access(p_actor bigint,p_thread uuid)
returns jsonb language plpgsql stable security invoker set search_path=public,pg_temp as $$
declare a public.app_users%rowtype;t public.bot_threads%rowtype;r public.crm_requests%rowtype;
begin
 select * into a from public.app_users where tg_id=p_actor and active;if not found then raise exception 'crm_forbidden';end if;
 select * into t from public.bot_threads where id=p_thread;select * into r from public.crm_requests where id=t.request_id;
 if t.id is null or r.archived_at is not null then raise exception 'crm_not_found';end if;
 if a.role='supplier' then
  if t.supplier_id<>p_actor then raise exception 'crm_not_found';end if;
 else
  perform public.crm_request_detail(p_actor,r.id);
 end if;
 return jsonb_build_object('thread',to_jsonb(t),'model',r.model,'manager',r.assigned_to);
end $$;
create or replace function public.bot_confirm(p_actor bigint,p_id uuid,p_accept boolean)
returns jsonb language plpgsql security invoker set search_path=public,pg_temp as $$
declare a public.app_users%rowtype;q public.bot_proposals%rowtype;r public.crm_requests%rowtype;out jsonb;d jsonb;item jsonb;tid uuid;dest bigint;queued integer:=0;mid uuid;
begin
 select * into a from public.app_users where tg_id=p_actor and active and role in ('admin','owner','manager');if not found then raise exception 'crm_forbidden';end if;
 select * into q from public.bot_proposals where id=p_id and actor_id=p_actor and company_id=a.company_id for update;if not found then raise exception 'crm_not_found';end if;
 if q.request_id is not null then
  perform public.crm_request_detail(p_actor,q.request_id);
  select * into r from public.crm_requests where id=q.request_id for update;
  if r.archived_at is not null then raise exception 'backend_archived';end if;
 end if;
 if q.state='executed' then return q.result;end if;
 if q.state<>'pending' or q.expires_at<now() then raise exception 'crm_conflict';end if;
 if not p_accept then update public.bot_proposals set state='cancelled' where id=q.id;return '{"cancelled":true}';end if;
 if q.request_id is not null and r.version<>q.request_version then raise exception 'crm_conflict';end if;
 d:=q.data;
 if q.action='create_request' then
  if exists(select 1 from jsonb_object_keys(d->'fields') k where k not in ('client_name','phone','model','budget','generation','years','mileage','spec','city','purchase_time')) then raise exception 'crm_bad_data';end if;
  out:=public.crm_save_request(p_actor,null,0,(d->'fields')||jsonb_build_object('consent_at',now(),'source_text',q.transcript));
  update public.bot_proposals set request_id=(out->>'id')::uuid where id=q.id;
  select * into r from public.crm_requests where id=(out->>'id')::uuid;
  insert into public.bot_request_specs(request_id,company_id,brand,model_at_selection,color,trim)values(r.id,a.company_id,d->>'brand',r.model,coalesce(d->'supplier_fields'->>'color',''),coalesce(d->'supplier_fields'->>'trim',''));
 elsif q.action='update_request' then
  if exists(select 1 from jsonb_object_keys(d->'fields') k where k not in ('model','budget','generation','years','mileage','spec','status','reasons','main_reason','note','next_contact_at')) then raise exception 'crm_bad_data';end if;
  out:=public.crm_save_request(p_actor,r.id,r.version,d->'fields');
  if nullif(d->>'brand','') is not null then update public.bot_request_specs set brand=d->>'brand',model_at_selection=out->>'model' where request_id=r.id;end if;
 elsif q.action='add_note' then
  out:=public.crm_add_comment(p_actor,r.id,d->>'text');
 elsif q.action='mark_offer_sent' then
  if not exists(select 1 from public.request_offers where id=(d->>'offer_id')::uuid and request_id=r.id) then raise exception 'crm_not_found';end if;
  out:=public.crm_backend(p_actor,'offer.sent',jsonb_build_object('id',d->>'offer_id'));
 elsif q.action='supplier_option' then
  out:=public.crm_backend(p_actor,'option.save',(d->'option')||jsonb_build_object('request_id',r.id));
 elsif q.action='create_offer' then
  for item in select value from jsonb_array_elements(d->'options') loop
   if not exists(select 1 from public.request_options where id=(item->>'id')::uuid and request_id=r.id and version=(item->>'version')::integer) then raise exception 'crm_conflict';end if;
  end loop;
  out:=public.crm_backend(p_actor,'offer.create',jsonb_build_object('request_id',r.id,'option_ids',(select jsonb_agg(value->'id') from jsonb_array_elements(d->'options'))));
 elsif q.action in ('send_supplier_request','reply_supplier') then out:='{}';
 else raise exception 'backend_bad_action';end if;
 if q.action in ('send_supplier_request','reply_supplier','create_request') and jsonb_array_length(coalesce(d->'deliveries','[]'))>0 then
  for item in select value from jsonb_array_elements(d->'deliveries') loop
   dest:=(item->>'supplier_id')::bigint;
   if q.action<>'reply_supplier' and to_regprocedure('public.workflow_model_routes(uuid,text,text)') is not null then
    if not exists(select 1 from public.workflow_model_routes(r.company_id,d->>'brand',r.model) w where w.supplier=dest) then raise exception 'crm_bad_assignee';end if;
   elsif q.action<>'reply_supplier' and to_regprocedure('public.workflow_routes(uuid,text)') is not null then
    if not exists(select 1 from public.workflow_routes(r.company_id,d->>'brand') w where w.supplier=dest) then raise exception 'crm_bad_assignee';end if;
   elsif not exists(select 1 from public.app_users u join public.bot_supplier_profiles p on p.user_id=u.tg_id where u.tg_id=dest and u.active and u.role='supplier' and p.active and (d->>'brand')=any(p.brands)) then raise exception 'crm_bad_assignee';end if;
   if q.action='reply_supplier' then
    select id into tid from public.bot_threads where request_id=r.id and supplier_id=dest;
    if not found then raise exception 'crm_not_found'; end if;
   else
    insert into public.bot_threads(company_id,request_id,supplier_id,code)
    values(a.company_id,r.id,dest,coalesce(item->>'code',substr(replace(gen_random_uuid()::text,'-',''),1,12)))
    on conflict(request_id,supplier_id) do nothing returning id into tid;
    if not found then continue; end if;
   end if;
   queued:=queued+1;
   insert into public.bot_messages(thread_id,actor_id,sanitized_text,redactions) values(tid,p_actor,item->>'text',coalesce(item->'redactions','[]')) returning id into mid;
   insert into public.bot_outbox(chat_id,actor_id,thread_id,proposal_id,message_id,dedupe_key,body) values(dest,p_actor,tid,q.id,mid,case when q.action='reply_supplier' then 'reply:'||q.id end,case when q.action='reply_supplier' then bot_question_body(r.model,r.created_at,item->>'text') else jsonb_build_object('text',item->>'text','reply_markup',jsonb_build_object('inline_keyboard',jsonb_build_array(jsonb_build_array(jsonb_build_object('text','Открыть диалог','callback_data','thread:'||tid::text))))) end);
  end loop;
  out:=out||jsonb_build_object('queued',queued);
 end if;
 update public.bot_proposals set state='executed',result=out where id=q.id;
 return out;
end $$;
revoke all on function public.bot_claim_job(),public.bot_thread_access(bigint,uuid),public.bot_confirm(bigint,uuid,boolean) from public,anon,authenticated;
grant execute on function public.bot_claim_job(),public.bot_thread_access(bigint,uuid),public.bot_confirm(bigint,uuid,boolean) to service_role;

-- Page dialogs after applying the same role scope as the request card.
-- A supplier reply belongs to a question only when Telegram links the original incoming
-- message to that delivered question. Confirming an older draft later cannot change its target.
create or replace function public.bot_followup_reply(p_thread uuid,p_job bigint)
returns table(question_id uuid,author bigint,question_text text)
language sql stable security invoker set search_path=public,pg_temp as $$
 select b.id,b.actor_id,m.sanitized_text from bot_jobs j
 join bot_threads t on t.id=p_thread and t.supplier_id=j.actor_id
 join bot_outbox anchor on anchor.thread_id=t.id and anchor.chat_id=j.actor_id and anchor.state='sent'
  and anchor.telegram_message_id::text=j.payload#>>'{message,reply_to_message,message_id}'
 join bot_outbox b on b.thread_id=t.id and b.chat_id=j.actor_id and b.state='sent' and b.dedupe_key like 'reply:%'
  and b.id::text=case when anchor.body#>>'{input_target,kind}'='question' then anchor.body#>>'{input_target,question}' else anchor.id::text end
 join bot_messages m on m.id=b.message_id and m.thread_id=t.id
 where j.id=p_job and b.created_at<=j.created_at limit 1
$$;
create or replace function public.bot_pending_followup(p_thread uuid)
returns text language sql stable security invoker set search_path=public,pg_temp as $$
 select b.state from bot_outbox b join bot_threads t on t.id=b.thread_id
 where b.thread_id=p_thread and b.chat_id=t.supplier_id and b.dedupe_key like 'reply:%'
 and not exists(select 1 from bot_messages m join bot_jobs j on j.id=m.job_id
   where m.thread_id=t.id and m.actor_id=t.supplier_id and j.created_at>=b.created_at
   and nullif(m.sanitized_text,'') is not null and exists(select 1 from bot_followup_reply(t.id,j.id) hit where hit.question_id=b.id))
 order by b.created_at desc,b.id limit 1
$$;
revoke all on function public.bot_followup_reply(uuid,bigint),public.bot_pending_followup(uuid) from public,anon,authenticated;
grant execute on function public.bot_followup_reply(uuid,bigint),public.bot_pending_followup(uuid) to service_role;

create or replace function public.bot_dialog_date(p_when timestamptz, p_now timestamptz default now(), p_relative boolean default true)
returns text language sql stable strict security invoker set search_path=public,pg_temp as $$
 select case when p_relative and day=today then 'Сегодня' when p_relative and day=today-1 then 'Вчера'
 else extract(day from day)::int||' '||(array['января','февраля','марта','апреля','мая','июня','июля','августа','сентября','октября','ноября','декабря'])[extract(month from day)::int]
 ||case when day<(today-interval '1 year')::date then ' '||extract(year from day)::int else '' end end
 from (select (p_when at time zone 'Europe/Moscow')::date as day,(p_now at time zone 'Europe/Moscow')::date as today) d
$$;
revoke all on function public.bot_dialog_date(timestamptz,timestamptz,boolean) from public,anon,authenticated;
grant execute on function public.bot_dialog_date(timestamptz,timestamptz,boolean) to service_role;

create or replace function public.bot_question_body(p_model text,p_created timestamptz,p_question text)
returns jsonb language sql stable strict security invoker set search_path=public,pg_temp as $$
 select jsonb_build_object('text','Пришло сообщение по заявке на '||p_model||' от '||bot_dialog_date(p_created,now(),false)||E'\n\n'||p_question,'question_text',p_question)
$$;
revoke all on function public.bot_question_body(text,timestamptz,text) from public,anon,authenticated;
grant execute on function public.bot_question_body(text,timestamptz,text) to service_role;

create or replace function public.bot_list_dialogs(p_actor bigint,p_page integer default 0)
returns table(id uuid, model text, label text)
language sql stable security invoker set search_path=public,pg_temp as $$
 select t.id,r.model,
   case when a.role='supplier' then
     (case when bot_pending_followup(t.id)='sent' then '⏳'
       when exists(select 1 from bot_messages m where m.thread_id=t.id and m.actor_id=t.supplier_id) then '✅'
       else '🆕' end)||' '||bot_dialog_date(coalesce(first_send.created_at,r.created_at))
        when s.company_id=a.company_id then s.name
        else 'Поставщик · '||bot_dialog_date(r.created_at) end
 from app_users a join bot_threads t on
   (a.role='supplier' and t.supplier_id=a.tg_id) or
   (a.role in ('owner','admin','manager') and t.company_id=a.company_id)
 join crm_requests r on r.id=t.request_id and r.company_id=t.company_id
 left join bot_outbox first_send on first_send.dedupe_key='dispatch:'||t.id
 join app_users s on s.tg_id=t.supplier_id
 where a.tg_id=p_actor and a.active and r.archived_at is null and
   (a.role<>'manager' or r.assigned_to=a.tg_id)
 order by case when a.role='supplier' then coalesce(first_send.created_at,r.created_at) else r.updated_at end desc,t.id
 limit 11 offset (10*greatest(0,least(p_page,99999)))
$$;
revoke all on function public.bot_list_dialogs(bigint,integer) from public,anon,authenticated;
grant execute on function public.bot_list_dialogs(bigint,integer) to service_role;
