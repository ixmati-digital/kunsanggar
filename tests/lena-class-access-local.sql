-- Run against a disposable fixture only. The confirmed delegate is seeded before the migration.
begin;
insert into auth.users(id,email) values
 ('f0000000-0000-4000-8000-000000000002','editor@example.invalid'),
 ('f0000000-0000-4000-8000-000000000003','learner@example.invalid'),
 ('f0000000-0000-4000-8000-000000000004','another@example.invalid');
update profiles set role='CONTENT_MANAGER' where id='f0000000-0000-4000-8000-000000000002';
insert into programs(id,slug,title,status,access_level,allow_self_enrollment,enrollment_payment_mode) values
 ('f0000000-0000-4000-8000-000000000005','lena-fixture','Lena synthetic program','PUBLISHED','PUBLIC',true,'PAID');
insert into events(id,slug,title,program_id,status) values
 ('f0000000-0000-4000-8000-000000000006','class-fixture','Synthetic class','f0000000-0000-4000-8000-000000000005','PUBLISHED'),
 ('f0000000-0000-4000-8000-000000000009','class-fixture-2','Synthetic class two','f0000000-0000-4000-8000-000000000005','PUBLISHED');
insert into class_registrations(id,event_id,user_id,status,payment_status,payment_reference,payment_verified_at,payment_verified_by) values
 ('f0000000-0000-4000-8000-000000000007','f0000000-0000-4000-8000-000000000006','f0000000-0000-4000-8000-000000000003','PENDING','CONFIRMED','synthetic-reference',now(),'f0000000-0000-4000-8000-000000000004'),
 ('f0000000-0000-4000-8000-000000000008','f0000000-0000-4000-8000-000000000006','f0000000-0000-4000-8000-000000000004','PENDING','UNVERIFIED',null,null,null),
 ('f0000000-0000-4000-8000-000000000011','f0000000-0000-4000-8000-000000000009','f0000000-0000-4000-8000-000000000003','PENDING','WAIVED',null,now(),'f0000000-0000-4000-8000-000000000004'),
 ('f0000000-0000-4000-8000-000000000010','f0000000-0000-4000-8000-000000000009','f0000000-0000-4000-8000-000000000004','PENDING','CONFIRMED','legacy-no-time',null,'f0000000-0000-4000-8000-000000000003');
update class_registrations set payment_waiver_reason='Previously recorded waiver', payment_method='WAIVED' where id='f0000000-0000-4000-8000-000000000011';
set local role authenticated;
select set_config('request.jwt.claim.role','authenticated',true);
select set_config('request.jwt.claim.sub','f0000000-0000-4000-8000-000000000002',true);
do $$
begin
  if exists(select from public.delegated_class_registration_actions()) then raise exception 'Unexpected non-delegate eligibility'; end if;
  begin
    perform public.delegate_activate_class_registration('f0000000-0000-4000-8000-000000000008','WAIVE','Editor denied');
    raise exception 'Unauthorized editor';
  exception when insufficient_privilege then null; end;
end $$;
select set_config('request.jwt.claim.sub','f0000000-0000-4000-8000-000000000001',true);
do $$
declare paid_id uuid := 'f0000000-0000-4000-8000-000000000007'; unpaid_id uuid := 'f0000000-0000-4000-8000-000000000008'; unverified_id uuid := 'f0000000-0000-4000-8000-000000000010';
begin
  if public.is_admin() or not public.is_content_manager()
     or (select count(*) from public.delegated_class_registration_actions()) <> 3 then raise exception 'Wrong delegate access'; end if;
  begin
    update public.class_registrations set status='APPROVED' where id=paid_id;
    raise exception 'Direct approval unexpectedly possible';
  exception when raise_exception then if sqlerrm not like 'Only administrators may approve%' then raise; end if; end;
  begin
    update public.class_registrations set payment_waiver_reason='bypass' where id=unpaid_id;
    raise exception 'Direct note rewrite unexpectedly possible';
  exception when raise_exception then if sqlerrm not like 'Only administrators may change%' then raise; end if; end;
  begin
    update public.events set price_mxn=123 where id='f0000000-0000-4000-8000-000000000006';
    raise exception 'Payment setting modification unexpectedly possible';
  exception when raise_exception then if sqlerrm not like 'Only administrators may change%' then raise; end if; end;
  begin
    perform public.delegate_activate_class_registration(unverified_id,'APPROVE_PAID',null);
    raise exception 'Unverified legacy payment gained access';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.delegate_activate_class_registration(unpaid_id,'APPROVE_PAID',null);
    raise exception 'Unpaid user gained access';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.delegate_activate_class_registration(unpaid_id,'WAIVE',E' \t\n ');
    raise exception 'Empty reason unexpectedly accepted';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.delegate_activate_class_registration(paid_id,'WAIVE','Cannot recode actual payment');
    raise exception 'Existing paid transaction falsely waived';
  exception when invalid_parameter_value then null; end;
  if public.delegate_activate_class_registration(paid_id,'APPROVE_PAID',null) <> 'APPROVED' or
     public.delegate_activate_class_registration(unpaid_id,'WAIVE','Authorized test scholarship') <> 'APPROVED' then raise exception 'Approval failed'; end if;
  if public.delegate_activate_class_registration('f0000000-0000-4000-8000-000000000011','ACTIVATE_WAIVED',null) <> 'APPROVED' then raise exception 'Previously recorded waiver not activated'; end if;
  begin
    perform public.delegate_activate_class_registration(unverified_id,'ACTIVATE_WAIVED',null);
    raise exception 'Unverified row activated';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.delegate_activate_class_registration(unpaid_id,'WAIVE','Duplicate');
    raise exception 'Duplicate waiver unexpectedly accepted';
  exception when invalid_parameter_value then null; end;
end $$;
reset role;
do $$
begin
  if (select count(*) from public.delegated_class_access_audit where authorized_by='f0000000-0000-4000-8000-000000000001') <> 3
    or not exists(select from public.class_registrations where id='f0000000-0000-4000-8000-000000000011' and status='APPROVED' and payment_status='WAIVED' and payment_waiver_reason='Previously recorded waiver' and payment_verified_by='f0000000-0000-4000-8000-000000000004')
    or (select count(*) from public.enrollments where program_id='f0000000-0000-4000-8000-000000000005' and status='ACTIVE') <> 2
    or not exists(select from public.class_registrations where id='f0000000-0000-4000-8000-000000000007' and payment_status='CONFIRMED' and payment_reference='synthetic-reference' and payment_verified_by='f0000000-0000-4000-8000-000000000004')
    or not exists(select from public.class_registrations where id='f0000000-0000-4000-8000-000000000008' and payment_status='WAIVED' and payment_reference is null and payment_waiver_reason='Authorized test scholarship' and payment_verified_by='f0000000-0000-4000-8000-000000000001') then
    raise exception 'Invalid payment retention, linked program activation or audit';
  end if;
end $$;
rollback;
