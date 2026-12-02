create function pg_temp.as_(u uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub',u::text,false);
  perform set_config('request.jwt.claims',jsonb_build_object('sub',u::text,'aal','aal2')::text,false);
  reset role;
  set role authenticated;
end$$;

create function pg_temp.fails(q text) returns boolean language plpgsql as $$
begin execute q; return false; exception when others then return true; end$$;

create function pg_temp.n(q text) returns bigint language plpgsql as $$
declare c bigint; begin execute q into c; return c; end$$;

do $$
declare
  mentor uuid:=gen_random_uuid();
  mentee uuid:=gen_random_uuid();
  outsider uuid:=gen_random_uuid();
  admin_id uuid:=gen_random_uuid();
  chapter_id uuid;
  event_id uuid;
  request_id uuid;
begin
  insert into auth.users(id,email) values
    (mentor,'stage6-mentor@example.test'),
    (mentee,'stage6-mentee@example.test'),
    (outsider,'stage6-outsider@example.test'),
    (admin_id,'stage6-admin@example.test');
  insert into public.admins(user_id) values(admin_id);
  insert into public.registrations(user_id,registration_number,department,joining_year,graduation_year,status)
    values
      (mentor,'STAGE6-MENTOR','CS',2010,2014,'verified'),
      (mentee,'STAGE6-MENTEE','CS',2012,2016,'verified'),
      (outsider,'STAGE6-OUTSIDER','CS',2012,2016,'verified');
  insert into public.chapters(name,category,created_by,status)
    values('Stage 6 chapter','Interest',mentor,'approved') returning id into chapter_id;
  insert into public.chapter_members(chapter_id,user_id) values(chapter_id,mentor);
  insert into public.mentor_profiles(user_id,areas,availability)
    values(mentor,array['Career development'],'open');
  insert into public.events(title,kind,starts_at,registration_deadline,capacity,status)
    values('Stage 6 event','Workshop',now()+interval '2 days',now()+interval '1 day',1,'published')
    returning id into event_id;
  insert into public.mentorship_requests(mentor_id,mentee_id,message)
    values(mentor,mentee,'Stage 6 test request') returning id into request_id;

  perform pg_temp.as_(mentee);
  select public.register_for_event(event_id);
  assert pg_temp.fails(format($q$select public.register_for_event(%L)$q$,event_id)),
    'duplicate event registration succeeded';
  assert pg_temp.fails(format(
    $q$insert into public.chapter_members(chapter_id,user_id,role) values(%L,auth.uid(),'admin')$q$,
    chapter_id
  )), 'member self-assigned an admin role';
  assert pg_temp.fails(format(
    $q$update public.mentorship_requests set status='accepted' where id=%L$q$,
    request_id
  )), 'mentee directly updated mentorship status';

  perform pg_temp.as_(outsider);
  assert pg_temp.n('select count(*) from public.chapter_members')=0,
    'non-member can enumerate chapter members';
  assert pg_temp.n(format(
    $q$select count(*) from public.chapter_member_counts() where chapter_id=%L$q$,
    chapter_id
  ))=1, 'safe chapter member count is unavailable';
  assert pg_temp.fails(format($q$select public.register_for_event(%L)$q$,event_id)),
    'event capacity was not enforced';
  assert pg_temp.fails(format(
    $q$insert into public.event_registrations(event_id,user_id) values(%L,auth.uid())$q$,
    event_id
  )), 'direct event registration bypassed the registration RPC';

  perform pg_temp.as_(mentor);
  select public.respond_to_mentorship_request(request_id,'accepted');
  assert pg_temp.n(format(
    $q$select count(*) from public.mentorship_requests where id=%L and status='accepted'$q$,
    request_id
  ))=1, 'mentor could not accept request';

  reset role;
  assert pg_temp.n(format(
    $q$select count(*) from public.notifications where user_id=%L and kind='mentorship' and title='Mentorship request update'$q$,
    mentee
  ))=1, 'mentorship response did not create an in-app notification';
  update public.user_preferences set notif_prefs='{"events":false}' where user_id=mentee;
  insert into public.notifications(user_id,kind,title)
    values(mentee,'events','Preference test');
  assert (select count(*) from public.notifications where user_id=mentee and title='Preference test')=0,
    'disabled event notification preference was ignored';

  perform pg_temp.as_(admin_id);
  assert public.admin_engagement() is not null,'AAL2 admin cannot read aggregate engagement';
  perform set_config('request.jwt.claims',jsonb_build_object('sub',admin_id::text,'aal','aal1')::text,false);
  assert public.admin_engagement() is null,'AAL1 admin reads aggregate engagement';

  raise notice 'STAGE 6 PRIVACY TESTS PASSED';
end$$;
