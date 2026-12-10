begin;

-- A program waiver authorizes one enrollment, not its price or any payment.
create table public.program_enrollment_waiver_audit (
  id uuid primary key default gen_random_uuid(),
  enrollment_id uuid not null,
  student_id uuid not null,
  program_id uuid not null,
  authorized_by uuid not null,
  authorized_at timestamptz not null default now(),
  authorization_xid bigint not null default txid_current(),
  reason text not null check (char_length(btrim(reason)) between 1 and 500),
  consumed boolean not null default false
);
alter table public.program_enrollment_waiver_audit enable row level security;
alter table public.enrollments add column program_waiver_id uuid references public.program_enrollment_waiver_audit(id);
revoke all on table public.program_enrollment_waiver_audit from public, anon, authenticated;

create or replace function public.protect_program_enrollment_access()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  new.program_waiver_id := null;
  if new.status <> 'ACTIVE' then return new; end if;
  if tg_op = 'UPDATE' and old.status = 'ACTIVE'
    and old.id = new.id and old.user_id = new.user_id and old.program_id = new.program_id then
    new.program_waiver_id := old.program_waiver_id;
    return new;
  end if;

  if exists (select 1 from public.programs p where p.id = new.program_id and p.enrollment_payment_mode = 'FREE')
    or exists (
      select 1 from public.class_registrations cr join public.events ev on ev.id = cr.event_id
      where cr.user_id = new.user_id and ev.program_id = new.program_id
        and cr.status = 'APPROVED' and cr.payment_status in ('CONFIRMED', 'WAIVED')
    ) then
    return new;
  end if;

  -- A decision recorded in an earlier transaction cannot be replayed after revocation.
  if tg_op = 'UPDATE' and old.status = 'PENDING' then
    update public.program_enrollment_waiver_audit w set consumed = true
    where w.enrollment_id = new.id and w.student_id = new.user_id and w.program_id = new.program_id
      and w.authorized_by = auth.uid() and w.authorization_xid = txid_current() and not w.consumed
    returning w.id into new.program_waiver_id;
    if new.program_waiver_id is not null then return new; end if;
  end if;
  raise exception 'Program access requires a free program, a verified payment or an authorized waiver';
end;
$$;

create function public.admin_waive_program_enrollment(p_enrollment_id uuid, p_reason text)
returns text
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor uuid := auth.uid();
  v_reason text := regexp_replace(coalesce(p_reason, ''), '^[[:space:]]+|[[:space:]]+$', '', 'g');
  v_enrollment public.enrollments%rowtype;
  v_mode text;
begin
  if v_actor is null or not coalesce(public.is_admin(), false) then
    raise exception 'Administrator access required' using errcode = '42501';
  end if;
  if char_length(v_reason) not between 1 and 500 then
    raise exception 'A waiver reason of 1 to 500 characters is required' using errcode = '22023';
  end if;

  select e.* into v_enrollment from public.enrollments e
    where e.id = p_enrollment_id
    for update;
  if not found or v_enrollment.status <> 'PENDING' then
    raise exception 'Enrollment is no longer pending' using errcode = '22023';
  end if;

  select p.enrollment_payment_mode into v_mode
    from public.programs p
    where p.id = v_enrollment.program_id and p.status = 'PUBLISHED'
    for share;
  if not found or v_mode = 'FREE' or exists (
    select 1 from public.class_registrations cr join public.events ev on ev.id = cr.event_id
    where cr.user_id = v_enrollment.user_id and ev.program_id = v_enrollment.program_id
      and cr.status = 'APPROVED' and cr.payment_status in ('CONFIRMED','WAIVED')
  ) then
    raise exception 'This enrollment is not eligible for a program waiver' using errcode = '22023';
  end if;

  insert into public.program_enrollment_waiver_audit (enrollment_id, student_id, program_id, authorized_by, reason)
    values (v_enrollment.id, v_enrollment.user_id, v_enrollment.program_id, v_actor, v_reason);
  update public.enrollments set status = 'ACTIVE' where id = v_enrollment.id and status = 'PENDING';
  if not found then raise exception 'Enrollment changed during waiver'; end if;
  return 'ACTIVE';
end;
$$;
revoke all on function public.admin_waive_program_enrollment(uuid, text) from public, anon, authenticated;
grant execute on function public.admin_waive_program_enrollment(uuid, text) to authenticated;

create function public.admin_program_waiver_states()
returns table (enrollment_id uuid, waiver_state text)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
begin
  if not coalesce(public.is_admin(), false) then
    raise exception 'Administrator access required' using errcode = '42501';
  end if;
  return query
    select e.id, 'WAIVED'::text
    from public.enrollments e
    join public.program_enrollment_waiver_audit w
      on w.id = e.program_waiver_id and w.enrollment_id = e.id
      and w.student_id = e.user_id and w.program_id = e.program_id
    where e.status = 'ACTIVE'
    union all
    select e.id, 'ELIGIBLE'::text
    from public.enrollments e join public.programs p on p.id = e.program_id
    where e.status = 'PENDING' and p.status = 'PUBLISHED' and p.enrollment_payment_mode <> 'FREE'
      and not exists (
        select 1 from public.class_registrations cr join public.events ev on ev.id = cr.event_id
        where cr.user_id = e.user_id and ev.program_id = e.program_id
          and cr.status = 'APPROVED' and cr.payment_status in ('CONFIRMED','WAIVED')
      );
end;
$$;
revoke all on function public.admin_program_waiver_states() from public, anon, authenticated;
grant execute on function public.admin_program_waiver_states() to authenticated;

commit;
