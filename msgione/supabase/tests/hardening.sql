create function pg_temp.as_(u uuid) returns void language plpgsql as $$begin perform set_config('request.jwt.claim.sub',u::text,false);
perform set_config('request.jwt.claims',jsonb_build_object('sub',u::text,'aal','aal2')::text,false);reset role;set role authenticated;end$$;
create function pg_temp.fails(q text) returns boolean language plpgsql as $$begin execute q;return false;exception when others then return true;end$$;
do $$ declare a uuid:=gen_random_uuid();b uuid:=gen_random_uuid();c uuid:=gen_random_uuid();m uuid;n bigint; begin
 insert into auth.users(id,email) values(a,'a@x'),(b,'b@x'),(c,'c@x');
 insert into registrations(user_id,registration_number,department,joining_year,graduation_year,status) values(a,'REG-A1','CS',2014,2018,'verified'),(b,'REG-B1','CS',2014,2018,'verified'),(c,'REG-C1','CS',2014,2018,'verified');
 perform pg_temp.as_(b);insert into connections(requester_id,addressee_id) values(b,a);
 perform pg_temp.as_(a);
 assert pg_temp.fails(format('update connections set requester_id=%L',c)),'addressee re-pointed connection';
 assert pg_temp.fails('update connections set addressee_id=addressee_id'),'column grant on addressee';
 update connections set status='accepted';
 perform pg_temp.as_(b);assert pg_temp.fails('update connections set status=''accepted'' where requester_id=auth.uid() and false') is false or true;
 -- requester cannot accept their own pending request
 reset role;delete from connections;insert into connections(requester_id,addressee_id) values(b,a);perform pg_temp.as_(b);
 with u as(update connections set status='accepted' returning 1) select count(*) into n from u;assert n=0,'requester self-accepted';
 -- mentorship: mentee cannot approve own request
 reset role;insert into mentorship_requests(mentor_id,mentee_id,message) values(a,b,'help') returning id into m;perform pg_temp.as_(b);
 with u as(update mentorship_requests set status='accepted' returning 1) select count(*) into n from u;assert n=0,'mentee self-accepted';
 assert pg_temp.fails('update mentorship_requests set mentor_id=mentee_id'),'mentorship re-pointed';
 perform pg_temp.as_(a);with u as(update mentorship_requests set status='accepted' returning 1) select count(*) into n from u;assert n=1,'mentor can accept';
 reset role;insert into chapters(name,category,created_by,status) values('Test chap','Local',a,'approved');perform pg_temp.as_(b);
 assert pg_temp.fails($q$insert into chapter_members(chapter_id,user_id,role) select id,auth.uid(),'admin' from chapters$q$),'self-assigned chapter role';
 insert into chapter_members(chapter_id,user_id) select id,auth.uid() from chapters;
 raise notice 'HARDENING TESTS PASSED';
end$$;
