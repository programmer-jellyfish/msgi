insert into alumni_import(email,full_name,temp_password,registration_number,department,joining_year,graduation_year,organisation,designation,domain,skills,city,country,show_city) values
('a@x.com','Test One','ChangeMe-123','TEST1','Computer Science',2015,2019,'Org A','Engineer','Technology','Python; SQL','Chennai','India',true),
('b@x.com','Test Two',null,'TEST2','Electronics',2014,2018,null,null,null,null,'London','United Kingdom',false),
('a@x.com','Dup Email',null,'TEST3','CS',2015,2019,null,null,null,null,null,null,true),
('c@x.com','Dup Reg',null,'TEST1','CS',2015,2019,null,null,null,null,null,null,true),
('bad-email','Bad',null,'TEST4','CS',2015,2019,null,null,null,null,null,null,true),
('d@x.com','Bad Years','pass1234','TEST5','CS',2020,2019,null,null,null,null,null,null,true);
select run_alumni_import();
do $$ declare c int; begin
 assert (select count(*) from registrations where status='verified')=2,'two verified registrations';
 assert (select count(*) from auth.users)=2 and (select count(*) from auth.identities)=2,'two users with identities';
 assert (select encrypted_password=extensions.crypt('ChangeMe-123',encrypted_password) from auth.users where email='a@x.com'),'password hash verifies';
 assert (select skills from profiles where full_name='Test One')=array['Python','SQL'],'skills split';
 assert (select location_visibility from profiles where full_name='Test One')='city' and (select location_visibility from profiles where full_name='Test Two')='hidden','location visibility';
 assert (select city from profile_private where user_id=(select id from auth.users where email='a@x.com'))='Chennai','private city stored';
 assert (select count(*) from alumni_import where result like 'ERROR%')=4,'four bad rows reported';
 assert (select result from alumni_import where email='a@x.com' and registration_number='TEST3') like '%already registered%','duplicate email message';
 assert (select result from alumni_import where full_name='Test Two') like 'ok. generated password:%','generated password recorded';
 assert (select count(*) from alumni_import where temp_password is not null)=1,'supplied password wiped after import (only unprocessed bad row keeps its own)';
 raise notice 'BULK IMPORT TESTS PASSED';
end$$;
-- visible in the directory to a verified peer, and API roles cannot touch the staging table or function
set role authenticated; select set_config('request.jwt.claim.sub',(select id::text from auth.users where email='a@x.com'),false);
do $$ begin
 assert (select count(*) from directory where id<>auth.uid())=1,'peer visible in directory';
 begin perform 1 from alumni_import; assert false,'staging readable'; exception when insufficient_privilege then null; end;
 begin perform run_alumni_import(); assert false,'function callable'; exception when insufficient_privilege then null; end;
 raise notice 'API LOCKOUT OK';
end$$;
