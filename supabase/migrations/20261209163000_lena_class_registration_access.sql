begin;

create table public.class_access_delegate (
  singleton boolean primary key default true check (singleton),
  user_id uuid not null unique references auth.users(id) on delete cascade
);
alter table public.class_access_delegate enable row level security;
revoke all on public.class_access_delegate from public, anon, authenticated;

do $$
declare v_user uuid;
begin
  select u.id into strict v_user
  from auth.users u join public.profiles p on p.id = u.id
  where lower(u.email) = 'communitymanager@kunsanggar.com' and u.email_confirmed_at is not null
    and p.role = 'CONTENT_MANAGER';
  insert into public.class_access_delegate(user_id) values (v_user);
exception when no_data_found or too_many_rows then
  raise exception 'Expected exactly one existing confirmed Lena CONTENT_MANAGER account; nothing changed';
end;
$$;

create table public.delegated_class_access_audit (
  id uuid primary key default gen_random_uuid(),
  registration_id uuid not null,
  authorized_by uuid not null,
  authorized_at timestamptz not null default now(),
  authorization_xid xid8 not null default pg_current_xact_id(),
  action text not null check (action in ('APPROVE_PAID','WAIVE')),
  reason text,
  check ((action = 'WAIVE' and reason is not null and char_length(reason) between 1 and 500)
    or (action = 'APPROVE_PAID' and reason is null))
);
create index delegated_class_access_audit_registration on public.delegated_class_access_audit(registration_id, authorization_xid);
alter table public.delegated_class_access_audit enable row level security;
revoke all on public.delegated_class_access_audit from public, anon, authenticated;

create function public.can_activate_class_registrations()
returns boolean language sql stable security definer set search_path = pg_catalog, public, pg_temp as $$
  select public.is_content_manager() and exists (
    select 1 from public.class_access_delegate d join auth.users u on u.id = d.user_id
    where d.user_id = auth.uid() and lower(u.email) = 'communitymanager@kunsanggar.com'
      and u.email_confirmed_at is not null
  );
$$;
revoke all on function public.can_activate_class_registrations() from public, anon, authenticated;
grant execute on function public.can_activate_class_registrations() to authenticated;

create or replace function public.protect_registration_payment_fields()
returns trigger language plpgsql security definer set search_path = pg_catalog, public, pg_temp as $$
begin
  -- Only the private operation below can create a matching audit row in this transaction.
  if old.status = 'PENDING' and new.status = 'APPROVED'
    and public.can_activate_class_registrations()
    and exists (
      select 1 from public.delegated_class_access_audit a
      where a.registration_id = old.id and a.authorized_by = auth.uid()
        and a.authorization_xid = pg_current_xact_id()
        and (
          (a.action = 'APPROVE_PAID' and old.payment_status = 'CONFIRMED'
            and old.payment_verified_at is not null
            and to_jsonb(new) - array['status','updated_at'] = to_jsonb(old) - array['status','updated_at'])
          or (a.action = 'WAIVE' and old.payment_status in ('UNVERIFIED','REPORTED')
            and new.payment_status = 'WAIVED' and new.payment_method = 'WAIVED'
            and new.payment_reference is null and new.payment_verified_by = a.authorized_by
            and new.payment_verified_at = a.authorized_at and new.payment_waiver_reason = a.reason
            and to_jsonb(new) - array['status','updated_at','payment_status','payment_method','payment_reference','payment_verified_by','payment_verified_at','payment_waiver_reason']
              = to_jsonb(old) - array['status','updated_at','payment_status','payment_method','payment_reference','payment_verified_by','payment_verified_at','payment_waiver_reason'])
        )
    ) then return new; end if;
  if public.is_content_manager() and not public.is_admin() and (
    new.id is distinct from old.id or
    new.event_id is distinct from old.event_id or
    new.user_id is distinct from old.user_id or
    new.created_at is distinct from old.created_at or
    new.payment_status is distinct from old.payment_status or
    new.payment_method is distinct from old.payment_method or
    new.payment_reference is distinct from old.payment_reference or
    new.payment_verified_at is distinct from old.payment_verified_at or
    new.payment_verified_by is distinct from old.payment_verified_by or
    new.stripe_checkout_session_id is distinct from old.stripe_checkout_session_id or
    new.stripe_payment_intent_id is distinct from old.stripe_payment_intent_id or
    new.payment_waiver_reason is distinct from old.payment_waiver_reason
  ) then
    raise exception 'Only administrators may change registration payment verification';
  end if;

  if new.payment_status = 'CONFIRMED' and old.payment_status is distinct from 'CONFIRMED' then
    if auth.role() = 'authenticated' or new.stripe_checkout_session_id is null
      or new.payment_method is distinct from 'STRIPE'
      or new.payment_reference is distinct from new.stripe_checkout_session_id
      or new.payment_verified_at is null then
      raise exception 'Stripe payment confirmation requires verified webhook evidence';
    end if;
  end if;

  if public.is_content_manager() and not public.is_admin()
    and new.status = 'APPROVED' and old.status is distinct from 'APPROVED' then
    raise exception 'Only administrators may approve a paid registration';
  end if;
  return new;
end;
$$;

create function public.delegated_class_registration_actions()
returns table (id uuid, action text)
language sql stable security definer set search_path = pg_catalog, public, pg_temp as $$
  select r.id, case when r.payment_status = 'CONFIRMED' then 'APPROVE_PAID' else 'WAIVE' end
  from public.class_registrations r
  where public.can_activate_class_registrations() and r.status = 'PENDING'
    and ((r.payment_status = 'CONFIRMED' and r.payment_verified_at is not null)
      or r.payment_status in ('UNVERIFIED','REPORTED'));
$$;
revoke all on function public.delegated_class_registration_actions() from public, anon, authenticated;
grant execute on function public.delegated_class_registration_actions() to authenticated;

create function public.delegate_activate_class_registration(p_registration_id uuid, p_action text, p_reason text default null)
returns text language plpgsql security definer set search_path = pg_catalog, public, pg_temp as $$
declare
  v_row public.class_registrations%rowtype;
  v_reason text := nullif(regexp_replace(p_reason, '^[[:space:]]+|[[:space:]]+$', '', 'g'), '');
  v_actor uuid := auth.uid();
  v_when timestamptz := now();
begin
  if public.can_activate_class_registrations() is distinct from true then
    raise exception 'Class access authorization required' using errcode = '42501';
  end if;
  if p_action is null or p_action not in ('APPROVE_PAID','WAIVE')
    or (p_action = 'WAIVE' and coalesce(char_length(v_reason), 0) not between 1 and 500)
    or (p_action = 'APPROVE_PAID' and v_reason is not null) then
    raise exception 'Invalid access action or missing waiver reason' using errcode = '22023';
  end if;
  select * into v_row from public.class_registrations where id = p_registration_id for update;
  if not found or v_row.status <> 'PENDING'
    or (p_action = 'APPROVE_PAID' and (v_row.payment_status <> 'CONFIRMED' or v_row.payment_verified_at is null))
    or (p_action = 'WAIVE' and v_row.payment_status not in ('UNVERIFIED','REPORTED')) then
    raise exception 'The pending registration is not eligible for this action' using errcode = '22023';
  end if;
  insert into public.delegated_class_access_audit(registration_id, authorized_by, authorized_at, action, reason)
  values (v_row.id, v_actor, v_when, p_action, v_reason);
  if p_action = 'APPROVE_PAID' then
    update public.class_registrations set status = 'APPROVED' where id = v_row.id;
  else
    update public.class_registrations set status = 'APPROVED',
      payment_status = 'WAIVED', payment_method = 'WAIVED', payment_reference = null,
      payment_verified_by = v_actor, payment_verified_at = v_when, payment_waiver_reason = v_reason
    where id = v_row.id;
  end if;
  return 'APPROVED';
end;
$$;
revoke all on function public.delegate_activate_class_registration(uuid,text,text) from public, anon, authenticated;
grant execute on function public.delegate_activate_class_registration(uuid,text,text) to authenticated;

commit;
