begin;
create table public.class_attendance_sessions (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events(id) on delete restrict,
  session_date date not null,
  series text not null check (length(series) between 1 and 80),
  updated_at timestamptz not null default clock_timestamp(),
  updated_by uuid references auth.users(id) on delete set null,
  unique(event_id, session_date)
);
create table public.class_attendance_marks (
  session_id uuid not null references public.class_attendance_sessions(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  present boolean not null,
  primary key(session_id,user_id)
);
create index class_attendance_date_idx on public.class_attendance_sessions(session_date,series);
alter table public.class_attendance_sessions enable row level security;
alter table public.class_attendance_marks enable row level security;
revoke all on public.class_attendance_sessions, public.class_attendance_marks from public,anon,authenticated;
grant select on public.class_attendance_sessions to authenticated;
create policy "Admins read attendance sessions" on public.class_attendance_sessions for select to authenticated using (public.is_admin());

create function public.kg_attendance_roster(p_event uuid,p_date date)
returns table(user_id uuid, full_name text, present boolean, series text, revision timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'Administrator required' using errcode='42501'; end if;
  return query
  with s as (select id, a.series,updated_at from public.class_attendance_sessions a where event_id=p_event and session_date=p_date),
  roster as (
    select r.user_id from public.class_registrations r where r.event_id=p_event and r.status='APPROVED'
      and (r.created_at at time zone 'America/Mexico_City')::date <= p_date
    union select m.user_id from public.class_attendance_marks m join s on s.id=m.session_id
  )
  select p.id, coalesce(nullif(trim(p.full_name),''),'—'),m.present,s.series,s.updated_at
  from roster r join public.profiles p on p.id=r.user_id
  left join s on true left join public.class_attendance_marks m on m.session_id=s.id and m.user_id=p.id
  order by p.full_name, p.id;
end $$;

create function public.kg_attendance_save(p_event uuid,p_date date,p_series text,p_marks jsonb,p_revision timestamptz default null)
returns timestamptz language plpgsql security definer set search_path = '' as $$
declare sid uuid; revision timestamptz; saved_at timestamptz; normalized text;
begin
  if not public.is_admin() then raise exception 'Administrator required' using errcode='42501'; end if;
  normalized := regexp_replace(trim(p_series),'[[:space:]]+',' ','g');
  if p_event is null or p_date is null or p_date < date '2000-01-01' or p_date > (now() at time zone 'America/Mexico_City')::date
     or normalized is null or length(normalized) not between 1 and 80
     or jsonb_typeof(p_marks) is distinct from 'array' then
    raise exception 'Invalid attendance session' using errcode='22023';
  end if;
  if jsonb_array_length(p_marks) not between 1 and 5000 or exists(
    select 1 from jsonb_array_elements(p_marks) v where jsonb_typeof(v->'present') is distinct from 'boolean'
      or jsonb_typeof(v->'user_id') is distinct from 'string') then
    raise exception 'Mark each participant present or absent' using errcode='22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_event::text || ':' || p_date::text,0));
  select id,updated_at into sid,revision from public.class_attendance_sessions where event_id=p_event and session_date=p_date;
  if revision is distinct from p_revision then raise exception 'Attendance changed; reload the roster' using errcode='40001'; end if;
  if (select count(distinct m.user_id) from jsonb_to_recordset(p_marks) as m(user_id uuid, present boolean)) <> jsonb_array_length(p_marks)
     or exists(
       with expected as (select r.user_id from public.kg_attendance_roster(p_event,p_date) r),
            supplied as (select m.user_id from jsonb_to_recordset(p_marks) as m(user_id uuid,present boolean))
       select 1 from expected full join supplied using(user_id) where expected.user_id is null or supplied.user_id is null
     ) then raise exception 'Roster changed; reload it' using errcode='22023'; end if;
  saved_at := clock_timestamp();
  insert into public.class_attendance_sessions(event_id,session_date,series,updated_at,updated_by)
  values(p_event,p_date,normalized,saved_at,auth.uid())
  on conflict(event_id,session_date) do update set series=excluded.series,updated_at=excluded.updated_at,updated_by=excluded.updated_by
  returning id into sid;
  insert into public.class_attendance_marks(session_id,user_id,present)
    select sid,m.user_id,m.present from jsonb_to_recordset(p_marks) as m(user_id uuid,present boolean)
    on conflict(session_id,user_id) do update set present=excluded.present;
  return saved_at;
end $$;

create function public.kg_attendance_year(p_year integer,p_series text)
returns table(user_id uuid, full_name text, attended bigint, sessions bigint, qualifies boolean)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'Administrator required' using errcode='42501'; end if;
  if p_year is null or p_year not between 2000 and 2100 or p_series is null then raise exception 'Invalid report' using errcode='22023'; end if;
  return query with s as (
    select a.id from public.class_attendance_sessions a where a.session_date >= make_date(p_year,1,1)
      and a.session_date < make_date(p_year+1,1,1) and lower(a.series)=lower(trim(p_series))
  ), totals as (select count(*) as n from s),
  counts as (select m.user_id,count(*) filter(where m.present) as n from public.class_attendance_marks m join s on m.session_id=s.id group by m.user_id)
  select p.id,coalesce(nullif(trim(p.full_name),''),'—'),c.n,t.n,c.n*4 >= t.n*3
  from counts c join public.profiles p on p.id=c.user_id cross join totals t order by c.n desc,p.full_name,p.id;
end $$;
revoke all on function public.kg_attendance_roster(uuid,date), public.kg_attendance_save(uuid,date,text,jsonb,timestamptz), public.kg_attendance_year(integer,text) from public,anon,authenticated;
grant execute on function public.kg_attendance_roster(uuid,date), public.kg_attendance_save(uuid,date,text,jsonb,timestamptz), public.kg_attendance_year(integer,text) to authenticated;
notify pgrst, 'reload schema';
commit;
