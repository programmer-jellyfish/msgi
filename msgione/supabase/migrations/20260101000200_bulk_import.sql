-- Bulk alumni import for prototype use. Staging table + one function you run from the SQL Editor.
-- Neither is reachable from the website/API (no grants, RLS on, function not executable by API roles).
create table public.alumni_import(
 id bigint generated always as identity primary key,
 email text not null, full_name text not null, temp_password text,
 registration_number text not null, department text not null, joining_year int not null, graduation_year int not null,
 organisation text, designation text, domain text, skills text, interests text, city text, country text, bio text,
 show_city boolean default true, status text default 'verified',
 processed boolean not null default false, result text);
alter table public.alumni_import enable row level security;
revoke all on public.alumni_import from public, anon, authenticated;

create or replace function public.run_alumni_import() returns text language plpgsql security definer set search_path=public,extensions,auth as $$
declare r record; uid uuid; pw text; st text; ok int:=0; bad int:=0; gen boolean;
begin
 for r in select * from public.alumni_import where not processed order by id loop
  begin
   if r.email !~* '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'invalid email'; end if;
   if exists(select 1 from auth.users where lower(email)=lower(trim(r.email))) then raise exception 'email already registered'; end if;
   if exists(select 1 from public.registrations where registration_number=trim(r.registration_number)) then raise exception 'registration number already used'; end if;
   if r.graduation_year<r.joining_year then raise exception 'graduation year is before joining year'; end if;
   st:=coalesce(nullif(trim(r.status),''),'verified');
   if st not in('pending','under_review','action_required','verified','rejected') then raise exception 'invalid status'; end if;
   gen:=coalesce(trim(r.temp_password),'')='';
   pw:=case when gen then substr(md5(random()::text||clock_timestamp()::text),1,12) else r.temp_password end;
   if length(pw)<8 then raise exception 'temp_password needs 8+ characters'; end if;
   uid:=gen_random_uuid();
   insert into auth.users(instance_id,id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data,created_at,updated_at,confirmation_token,recovery_token,email_change_token_new,email_change)
    values('00000000-0000-0000-0000-000000000000',uid,'authenticated','authenticated',lower(trim(r.email)),crypt(pw,gen_salt('bf')),now(),'{"provider":"email","providers":["email"]}',jsonb_build_object('full_name',trim(r.full_name)),now(),now(),'','','','');
   insert into auth.identities(id,user_id,provider_id,identity_data,provider,last_sign_in_at,created_at,updated_at)
    values(gen_random_uuid(),uid,uid::text,jsonb_build_object('sub',uid::text,'email',lower(trim(r.email)),'email_verified',true),'email',now(),now(),now());
   -- the on_auth_user_created trigger has now created the profile, preferences and private rows
   update public.profiles set organisation=nullif(trim(r.organisation),''),designation=nullif(trim(r.designation),''),domain=nullif(trim(r.domain),''),bio=nullif(trim(r.bio),''),
     department=trim(r.department),joining_year=r.joining_year,graduation_year=r.graduation_year,
     skills=array(select trim(x) from unnest(string_to_array(coalesce(r.skills,''),';')) x where trim(x)<>''),
     interests=array(select trim(x) from unnest(string_to_array(coalesce(r.interests,''),';')) x where trim(x)<>''),
     location_visibility=case when coalesce(r.show_city,true) and nullif(trim(r.city),'') is not null then 'city' else 'hidden' end where id=uid;
   update public.profile_private set city=nullif(trim(r.city),''),country=nullif(trim(r.country),'') where user_id=uid;
   insert into public.registrations(user_id,registration_number,department,joining_year,graduation_year,status)
    values(uid,trim(r.registration_number),trim(r.department),r.joining_year,r.graduation_year,st);
   update public.alumni_import set processed=true,temp_password=null,result=case when gen then 'ok. generated password: '||pw else 'ok' end where id=r.id;
   ok:=ok+1;
  exception when others then
   update public.alumni_import set result='ERROR: '||sqlerrm where id=r.id; bad:=bad+1;
  end;
 end loop;
 return ok||' imported, '||bad||' failed. Check the result column of alumni_import.';
end$$;
revoke all on function public.run_alumni_import() from public, anon, authenticated;
