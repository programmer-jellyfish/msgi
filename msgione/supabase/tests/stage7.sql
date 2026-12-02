create function pg_temp.as_(u uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub',u::text,false);
  perform set_config('request.jwt.claims',jsonb_build_object('sub',u::text,'aal','aal2')::text,false);
  reset role;
  set role authenticated;
end$$;

create function pg_temp.fails(q text) returns boolean language plpgsql as $$
begin execute q; return false; exception when others then return true; end$$;

do $$
declare
  alice uuid:=gen_random_uuid();
  bob uuid:=gen_random_uuid();
  chapter_id uuid;
begin
  insert into auth.users(id,email) values
    (alice,'stage7-alice@example.test'),
    (bob,'stage7-bob@example.test');
  insert into public.registrations(user_id,registration_number,department,joining_year,graduation_year,status)
    values
      (alice,'STAGE7-ALICE','CS',2014,2018,'verified'),
      (bob,'STAGE7-BOB','CS',2014,2018,'verified');
  insert into public.chapters(name,category,created_by,status)
    values('Stage 7 chapter','Interest',alice,'approved') returning id into chapter_id;
  insert into public.chapter_members(chapter_id,user_id) values(chapter_id,alice);

  perform pg_temp.as_(alice);
  insert into public.push_subscriptions(user_id,endpoint,keys)
    values(alice,'https://push.example.test/alice','{"p256dh":"test","auth":"test"}');
  insert into storage.objects(bucket_id,name)
    values('avatars',alice::text||'/avatar.webp');
  assert pg_temp.fails(format(
    $q$insert into public.push_subscriptions(user_id,endpoint,keys) values(%L,'https://push.example.test/bob','{"p256dh":"test","auth":"test"}')$q$,
    bob
  )), 'user subscribed another account';

  perform pg_temp.as_(bob);
  assert pg_temp.fails(format(
    $q$select * from public.push_subscriptions where user_id=%L$q$,
    alice
  )), 'push subscription query was not privacy-restricted';
  assert pg_temp.fails(format(
    $q$insert into storage.objects(bucket_id,name) values('avatars',%L||'/avatar.webp')$q$,
    alice
  )), 'user wrote another user avatar path';

  perform pg_temp.as_(alice);
  perform public.unsubscribe_push('https://push.example.test/alice');
  assert not exists(select 1 from public.push_subscriptions where user_id=alice),
    'push unsubscribe left a subscription';

  raise notice 'STAGE 7 PRIVACY TESTS PASSED';
end$$;
