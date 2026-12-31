-- Additive, isolated from the existing app catalog. Apply explicitly in the target Supabase project.
-- JSONB contains versionable domain payloads; generated columns enforce relational integrity.
begin;
create table public.discovery_songs (id text primary key, data jsonb not null, revision bigint not null default 1, created_at timestamptz not null default now(), updated_at timestamptz not null default now(), slug text generated always as (data->>'slug') stored unique);
create table public.discovery_settings (id text primary key, data jsonb not null, revision bigint not null default 1, created_at timestamptz not null default now(), updated_at timestamptz not null default now());
create table public.discovery_contacts (id text primary key, data jsonb not null, revision bigint not null default 1, created_at timestamptz not null default now(), updated_at timestamptz not null default now());
create table public.discovery_sessions (id text primary key, data jsonb not null, revision bigint not null default 1, created_at timestamptz not null default now(), updated_at timestamptz not null default now());
create table public.discovery_acquisitions (id text primary key, data jsonb not null, revision bigint not null default 1, created_at timestamptz not null default now(), updated_at timestamptz not null default now(), session_id text generated always as (data->>'sessionId') stored references public.discovery_sessions(id) on delete cascade, song_id text generated always as (data->>'songId') stored references public.discovery_songs(id) on delete cascade, unique(session_id,song_id));
create table public.discovery_events (id text primary key, data jsonb not null, revision bigint not null default 1, created_at timestamptz not null default now(), updated_at timestamptz not null default now(), session_id text generated always as (data->>'sessionId') stored references public.discovery_sessions(id) on delete cascade, song_id text generated always as (data->>'songId') stored references public.discovery_songs(id) on delete cascade, event_name text generated always as (data->>'name') stored);
create table public.discovery_feedback (id text primary key, data jsonb not null, revision bigint not null default 1, created_at timestamptz not null default now(), updated_at timestamptz not null default now(), session_id text generated always as (data->>'sessionId') stored references public.discovery_sessions(id) on delete cascade, song_id text generated always as (data->>'songId') stored references public.discovery_songs(id) on delete cascade, unique(session_id,song_id));
create table public.discovery_consents (id text primary key, data jsonb not null, revision bigint not null default 1, created_at timestamptz not null default now(), updated_at timestamptz not null default now(), session_id text generated always as (data->>'sessionId') stored, contact_id text generated always as (data->>'contactId') stored references public.discovery_contacts(id) on delete cascade);
create table public.discovery_sms (id text primary key, data jsonb not null, revision bigint not null default 1, created_at timestamptz not null default now(), updated_at timestamptz not null default now(), session_id text generated always as (data->>'sessionId') stored references public.discovery_sessions(id) on delete cascade, song_id text generated always as (data->>'songId') stored references public.discovery_songs(id) on delete cascade, contact_id text generated always as (data->>'contactId') stored references public.discovery_contacts(id) on delete cascade, provider_id text generated always as (data->>'providerId') stored unique);
create table public.discovery_links (id text primary key, data jsonb not null, revision bigint not null default 1, created_at timestamptz not null default now(), updated_at timestamptz not null default now(), session_id text generated always as (data->>'sessionId') stored references public.discovery_sessions(id) on delete cascade, song_id text generated always as (data->>'songId') stored references public.discovery_songs(id) on delete cascade, contact_id text generated always as (data->>'contactId') stored references public.discovery_contacts(id) on delete cascade, sms_id text generated always as (data->>'smsId') stored references public.discovery_sms(id) on delete cascade);
create table public.discovery_deliveries (id text primary key, data jsonb not null, revision bigint not null default 1, created_at timestamptz not null default now(), updated_at timestamptz not null default now(), event_id text generated always as (data->>'eventId') stored references public.discovery_events(id) on delete cascade);
create table public.discovery_spend (id text primary key, data jsonb not null, revision bigint not null default 1, created_at timestamptz not null default now(), updated_at timestamptz not null default now());
create table public.discovery_rates (id text primary key, data jsonb not null, revision bigint not null default 1, created_at timestamptz not null default now(), updated_at timestamptz not null default now());

do $$ declare t text; begin
  foreach t in array array['songs','settings','contacts','sessions','acquisitions','events','feedback','consents','sms','links','deliveries','spend','rates'] loop
    execute format('alter table public.discovery_%I enable row level security', t);
    execute format('revoke all on public.discovery_%I from anon, authenticated', t);
    execute format('grant select,insert,update,delete on public.discovery_%I to service_role', t);
    execute format('create index on public.discovery_%I using gin(data jsonb_path_ops)', t);
    execute format('create index on public.discovery_%I(updated_at)', t);
  end loop;
end $$;
create index on public.discovery_events(session_id,song_id,event_name,created_at);
create index on public.discovery_acquisitions(song_id,session_id);
create index on public.discovery_sms(contact_id,song_id);
create index on public.discovery_consents(contact_id,created_at);

-- Atomic per-record CAS protects claims and counters across Vercel processes.
create function public.discovery_write(p_table text,p_id text,p_data jsonb,p_expected bigint) returns boolean language plpgsql security definer set search_path = public,pg_temp as $$
declare current_revision bigint;
begin
  if p_table <> all(array['songs','settings','contacts','sessions','acquisitions','events','feedback','consents','sms','links','deliveries','spend','rates']) then raise exception 'Invalid table'; end if;
  if p_data->>'id' is distinct from p_id or octet_length(p_data::text)>32768 then raise exception 'Invalid record'; end if;
  perform pg_advisory_xact_lock(hashtextextended('discovery:'||p_table||':'||p_id,0));
  execute format('select revision from public.discovery_%I where id=$1 for update',p_table) into current_revision using p_id;
  if coalesce(current_revision,0) <> p_expected then return false; end if;
  if current_revision is null then execute format('insert into public.discovery_%I(id,data,revision) values($1,$2,1)',p_table) using p_id,p_data;
  else execute format('update public.discovery_%I set data=$2,revision=revision+1,updated_at=now() where id=$1',p_table) using p_id,p_data; end if;
  return true;
end $$;
revoke all on function public.discovery_write(text,text,jsonb,bigint) from public,anon,authenticated;
grant execute on function public.discovery_write(text,text,jsonb,bigint) to service_role;

create function public.discovery_rate_limit(p_id text,p_limit integer,p_seconds integer) returns boolean language plpgsql security definer set search_path = public,pg_temp as $$
declare bucket text; n integer;
begin
 if p_seconds < 1 or p_seconds > 86400 or p_limit < 1 then raise exception 'Invalid limit'; end if;
 bucket:=p_id||':'||floor(extract(epoch from now())/p_seconds)::text;
 insert into public.discovery_rates(id,data) values(bucket,jsonb_build_object('id',bucket,'count',1,'expires',now()+make_interval(secs=>p_seconds)))
 on conflict(id) do update set data=jsonb_set(discovery_rates.data,'{count}',to_jsonb((discovery_rates.data->>'count')::int+1)),updated_at=now()
 returning (data->>'count')::int into n;
 return n<=p_limit;
end $$;
revoke all on function public.discovery_rate_limit(text,integer,integer) from public,anon,authenticated;
grant execute on function public.discovery_rate_limit(text,integer,integer) to service_role;

-- Explicitly call via a secured scheduled worker; consent retention is independent of analytics.
create function public.discovery_retention() returns void language plpgsql security definer set search_path = public,pg_temp as $$
begin
 delete from public.discovery_rates where (data->>'expires')::timestamptz < now();
 delete from public.discovery_consents where contact_id is null and session_id in (select id from public.discovery_sessions where (data->>'lastSeen')::timestamptz < now()-interval '180 days');
 delete from public.discovery_sessions where (data->>'lastSeen')::timestamptz < now()-interval '180 days';
 delete from public.discovery_contacts c where (c.data->>'marketing')::boolean=false and (c.data->>'stopped')::boolean=false and (c.data->>'lastEngagement')::timestamptz < now()-interval '180 days';
 -- Suppressed contacts retain only the encrypted opt-out record until a reviewed deletion request.
end $$;
revoke all on function public.discovery_retention() from public,anon,authenticated;
grant execute on function public.discovery_retention() to service_role;
alter table public.discovery_sessions add column contact_id text generated always as (data->>'contactId') stored references public.discovery_contacts(id) on delete cascade;
alter table public.discovery_acquisitions add column contact_id text generated always as (data->>'contactId') stored references public.discovery_contacts(id) on delete cascade;
alter table public.discovery_events add column contact_id text generated always as (data->>'contactId') stored references public.discovery_contacts(id) on delete cascade;

-- No anonymous writes. Signed upload targets are issued only to authenticated owner actions.
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('discovery-media','discovery-media',true,12582912,array['image/jpeg','image/png','image/webp','audio/mpeg','audio/mp4','audio/wav','audio/x-wav','audio/ogg'])
on conflict(id) do nothing;

commit;
