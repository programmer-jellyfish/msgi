-- mirror Supabase default table grants (RLS then does the filtering)
do $$declare t text;begin for t in select tablename from pg_tables where schemaname='public' loop execute format('grant all on public.%I to authenticated',t);end loop;
grant usage on all sequences in schema public to authenticated;grant select on storage.buckets to authenticated;grant all on storage.objects to authenticated;end$$;
create function pg_temp.as_(u uuid) returns void language plpgsql as $$begin perform set_config('request.jwt.claim.sub',coalesce(u::text,''),false);perform set_config('request.jwt.claims',jsonb_build_object('sub',coalesce(u::text,''),'aal','aal2')::text,false);reset role;set role authenticated;end$$;
create function pg_temp.su() returns void language plpgsql as $$begin reset role;end$$;
create function pg_temp.fails(q text) returns boolean language plpgsql as $$begin execute q;return false;exception when others then return true;end$$;
create function pg_temp.n(q text) returns bigint language plpgsql as $$declare c bigint;begin execute q into c;return c;end$$;
do $$
declare al uuid:=gen_random_uuid();bo uuid:=gen_random_uuid();ca uuid:=gen_random_uuid();ad uuid:=gen_random_uuid();cid uuid;mid uuid;rid uuid;pid uuid;r record;
begin
 insert into auth.users(id,email,raw_user_meta_data) values(al,'alice@x.com','{"full_name":"Alice A","role":"admin"}'),(bo,'bob@x.com','{"full_name":"Bob B"}'),(ca,'carol@x.com','{"full_name":"Carol C"}'),(ad,'admin@college.edu','{"full_name":"Admin"}');
 insert into public.admins values(ad);
 insert into registrations(user_id,registration_number,department,joining_year,graduation_year,status) values(al,'R-ALICE','CS',2014,2018,'verified'),(bo,'R-BOB','EC',2014,2018,'verified'),(ca,'R-CAROL','CS',2016,2020,'pending');
 insert into alumni_records(registration_number,department,joining_year,graduation_year) values('R-CAROL','CS',2016,2021);
 update profile_private set city='Chennai',country='India',postcode='600001',mobile='+919999',nearby_opt_in=true,location_consent=true where user_id in(al,bo);
 update profiles set organisation='Acme',location_visibility='hidden' where id in(al,bo);
 assert not exists(select 1 from admins where user_id=al),'metadata role must not create admin';
 -- 1 pending applicant is locked out
 perform pg_temp.as_(ca);
 assert pg_temp.fails($q$insert into posts(author_id,category,body) values(auth.uid(),'Career advice','hi')$q$),'pending can post';
 assert pg_temp.n('select count(*) from posts')=0 and pg_temp.n('select count(*) from directory')=1,'pending sees only self in directory';
 assert pg_temp.fails($q$insert into registrations(user_id,registration_number,department,joining_year,graduation_year,status) values(auth.uid(),'X','CS',2010,2014,'verified')$q$),'self-verify insert';
 assert pg_temp.fails($q$update registrations set status='verified' where user_id=auth.uid()$q$),'self-verify update';
 assert pg_temp.fails($q$insert into admins values(auth.uid())$q$) and pg_temp.n('select count(*) from admins')=0,'admins table reachable';
 -- 2 community
 perform pg_temp.as_(al);insert into posts(author_id,category,body) values(al,'Career advice','hello alumni') returning id into pid;
 perform pg_temp.as_(bo);assert pg_temp.n('select count(*) from posts')=1,'verified peer must see post';
 -- 3 messaging
 assert pg_temp.fails('select start_conversation('''||al||''')'),'no msg before connection';
 insert into connections(requester_id,addressee_id) values(bo,al);
 perform pg_temp.as_(al);assert pg_temp.n('select count(*) from notifications')>=1,'conn notification';
 update connections set status='accepted';
 perform pg_temp.as_(bo);select start_conversation(al) into cid;insert into messages(conversation_id,sender_id,body) values(cid,bo,'secret message') returning id into mid;
 perform pg_temp.as_(al);assert pg_temp.n('select count(*) from messages')=1,'recipient reads';
 assert not exists(select 1 from notifications where body like '%secret%'),'notification leaks message text';
 perform pg_temp.as_(ca);assert pg_temp.n('select count(*) from messages')=0 and pg_temp.n('select count(*) from conversations')=0,'outsider reads messages';
 perform pg_temp.as_(ad);
 assert pg_temp.n('select count(*) from messages')=0,'ADMIN READS MESSAGES';
 assert pg_temp.n('select count(*) from conversations')+pg_temp.n('select count(*) from conversation_members')=0,'admin sees conversations';
 assert pg_temp.n('select count(*) from profile_private where user_id<>auth.uid()')=0,'ADMIN READS PRIVATE LOCATION/PHONE';
 assert pg_temp.n('select count(*) from user_preferences where user_id<>auth.uid()')=0 and pg_temp.n('select count(*) from posts')=0,'admin sees prefs or posts';
 assert pg_temp.n('select count(*) from directory where city is not null or country is not null')=0,'hidden location in directory';
 assert pg_temp.n('select count(*) from directory where id<>auth.uid()')=2,'admin sees only public verified profiles';
 assert pg_temp.fails('select count(registration_number) from directory'),'registration number exposed in directory';
 assert pg_temp.n('select count(*) from get_contact('''||al||''')')=0,'admin contact reveal';
 -- 4 verification queue (academic data only)
 select * into r from admin_verification_queue where registration_number='R-CAROL';
 assert r.rec_found and r.graduation_year<>r.rec_graduation_year,'queue compare';
 update registrations set status='action_required',admin_note='Year mismatch' where user_id=ca;
 perform pg_temp.as_(ca);assert pg_temp.n($q$select count(*) from notifications where kind='verification'$q$)=1,'verification notice';
 assert pg_temp.n('select count(*) from verification_log')=0,'user reads log';
 -- 5 reporting a message discloses only that message
 perform pg_temp.as_(al);insert into messages(conversation_id,sender_id,body) values(cid,al,'second private msg');
 perform pg_temp.as_(bo);select report_content('message',mid,'abusive') into rid;
 perform pg_temp.as_(ad);select * into r from reports where id=rid;
 assert r.content_snapshot='secret message','snapshot';assert pg_temp.n('select count(*) from messages')=0,'report grants conversation access';
 perform resolve_report(rid,'remove');perform pg_temp.su();
 assert (select body from messages where id=mid)='[Removed by moderator]' and (select body from messages where body like 'second%' limit 1) is not null,'only reported message touched';
 perform pg_temp.as_(al);assert pg_temp.fails($q$select report_content('message',gen_random_uuid(),'x')$q$),'report unseen content';
 assert pg_temp.fails($q$select resolve_report(gen_random_uuid(),'remove')$q$),'non-admin resolve';
 assert pg_temp.n('select count(*) from admin_verification_queue')=0 and pg_temp.n('select count(*) from(select 1 where admin_stats() is null)x')=1,'non-admin queue/stats';
 -- 6 location
 assert pg_temp.n('select count(*) from map_pins()')=0,'pins below k=3';
 perform pg_temp.su();update profile_private set location=st_makepoint(80.27,13.08)::geography where user_id=al;update profile_private set location=st_makepoint(80.30,13.10)::geography where user_id=bo;
 perform pg_temp.as_(al);select * into r from nearby_alumni(25);assert r.full_name='Bob B' and r.city is null and r.approx_km=5,'nearby approx only';
 perform pg_temp.as_(bo);update profile_private set nearby_opt_in=false;perform pg_temp.as_(al);assert pg_temp.n('select count(*) from nearby_alumni(25)')=0,'opt-out respected';
 perform pg_temp.as_(ad);assert (select admin_stats())->>'verified'='2' and (select admin_stats()->'by_country')='[]'::jsonb,'stats/small-cell suppression';
 -- 7 admin content + rate limit
 insert into announcements(title,category,body,status) values('Convocation','Important notices','x','published');
 perform pg_temp.as_(al);assert pg_temp.n('select count(*) from announcements')=1 and pg_temp.n($q$select count(*) from notifications where kind='announcements'$q$)=1,'announcement fan-out';
 assert pg_temp.fails($q$insert into announcements(title,category,body,status) values('fake','x','x','published')$q$),'alumni publish';
 for i in 1..9 loop insert into posts(author_id,category,body) values(al,'Career advice','spam'||i);end loop;
 assert pg_temp.fails($q$insert into posts(author_id,category,body) values(auth.uid(),'Career advice','spam')$q$),'rate limit';
 raise notice 'ALL PRIVACY TESTS PASSED';
end$$;
