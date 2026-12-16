begin;
create or replace function public.admin_student_mobile_directory()
returns table (student_id uuid, mobile_phone text)
language plpgsql stable security definer
set search_path = ''
as $$
begin
  if not coalesce(public.is_admin(), false) then
    raise exception 'Administrator access required' using errcode = '42501';
  end if;
  return query
    select u.id, u.raw_user_meta_data ->> 'mobile_phone'
    from auth.users as u
    join public.profiles as p on p.id = u.id
    where p.role = 'PRACTITIONER'
      and (u.raw_user_meta_data ->> 'mobile_phone') ~ '^[+][1-9][0-9]{6,14}$';
end;
$$;
revoke all on function public.admin_student_mobile_directory() from public, anon, authenticated;
grant execute on function public.admin_student_mobile_directory() to authenticated;
commit;
