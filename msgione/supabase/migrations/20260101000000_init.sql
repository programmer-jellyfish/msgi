-- MSGI One: schema, privacy-preserving RLS, RPCs, storage, realtime.
-- Run in the Supabase SQL editor (or `supabase db push`). Safe to run once on an empty project.
create extension if not exists postgis;
create extension if not exists pg_trgm;

-- ============ HELPERS ============
create table public.admins(user_id uuid primary key references auth.users on delete cascade, created_at timestamptz not null default now());
alter table public.admins enable row level security; -- no policies: unreachable from the API. Provision via SQL only.

create function public.is_admin() returns boolean language sql stable security definer set search_path=public as $$select exists(select 1 from public.admins where user_id=auth.uid())$$;
create function public.touch() returns trigger language plpgsql as $$begin new.updated_at=now();return new;end$$;

-- ============ CORE TABLES ============
create table public.profiles(
 id uuid primary key references auth.users on delete cascade,
 full_name text not null check(char_length(full_name) between 2 and 120),
 bio text check(char_length(bio)<=1000), avatar_path text,
 organisation text, designation text, domain text,
 skills text[] not null default '{}', interests text[] not null default '{}',
 department text, joining_year int check(joining_year between 1950 and 2100), graduation_year int check(graduation_year between 1950 and 2100),
 profile_visibility text not null default 'members' check(profile_visibility in('members','private')),
 location_visibility text not null default 'hidden' check(location_visibility in('city','hidden')),
 created_at timestamptz not null default now(), updated_at timestamptz not null default now());
create index on public.profiles using gin(full_name gin_trgm_ops);
create index on public.profiles using gin(organisation gin_trgm_ops);
create index on public.profiles using gin(skills);
create index on public.profiles(graduation_year,department);

create table public.profile_private( -- owner-only. Never readable by other users or admins.
 user_id uuid primary key references public.profiles on delete cascade,
 mobile text, city text, country text, postcode text,
 location geography(point,4326), nearby_opt_in boolean not null default false, location_consent boolean not null default false,
 updated_at timestamptz not null default now());
create index on public.profile_private using gist(location);
create index on public.profile_private(country);

create table public.user_preferences(
 user_id uuid primary key references public.profiles on delete cascade,
 show_email boolean not null default false, show_mobile boolean not null default false,
 message_policy text not null default 'connections' check(message_policy in('connections','everyone')),
 notif_prefs jsonb not null default '{"connections":true,"messages":true,"events":true,"announcements":true,"opportunities":true,"community":true}',
 updated_at timestamptz not null default now());

create table public.alumni_records( -- official college data used for verification; admin only
 id uuid primary key default gen_random_uuid(), registration_number text not null unique,
 department text not null, joining_year int not null, graduation_year int not null, created_at timestamptz not null default now());

create table public.registrations(
 id uuid primary key default gen_random_uuid(), user_id uuid not null unique references auth.users on delete cascade,
 registration_number text not null unique check(char_length(registration_number) between 4 and 40),
 department text not null, joining_year int not null, graduation_year int not null check(graduation_year>=joining_year),
 status text not null default 'pending' check(status in('pending','under_review','action_required','verified','rejected')),
 admin_note text, document_path text, reviewed_by uuid references auth.users, reviewed_at timestamptz,
 submitted_at timestamptz not null default now());
create index on public.registrations(status);

create table public.verification_log(id bigserial primary key, registration_id uuid not null references public.registrations on delete cascade, admin_id uuid, action text not null, note text, created_at timestamptz not null default now());

create function public.is_verified() returns boolean language sql stable security definer set search_path=public as $$select exists(select 1 from public.registrations where user_id=auth.uid() and status='verified')$$;

create table public.connections(
 id uuid primary key default gen_random_uuid(), requester_id uuid not null references public.profiles on delete cascade, addressee_id uuid not null references public.profiles on delete cascade,
 status text not null default 'pending' check(status in('pending','accepted','declined')), created_at timestamptz not null default now(), check(requester_id<>addressee_id));
create unique index on public.connections(least(requester_id,addressee_id),greatest(requester_id,addressee_id));

create table public.chapters(
 id uuid primary key default gen_random_uuid(), name text not null check(char_length(name) between 3 and 80), category text not null check(category in('Local','Academic','Interest')),
 description text, created_by uuid not null references public.profiles, status text not null default 'pending' check(status in('pending','approved','rejected')), created_at timestamptz not null default now());
create table public.chapter_members(chapter_id uuid references public.chapters on delete cascade, user_id uuid references public.profiles on delete cascade, role text not null default 'member', joined_at timestamptz not null default now(), primary key(chapter_id,user_id));
create table public.chapter_resources(id uuid primary key default gen_random_uuid(), chapter_id uuid not null references public.chapters on delete cascade, uploader_id uuid not null references public.profiles, title text not null, file_path text not null, created_at timestamptz not null default now());

create function public.is_chapter_member(c uuid) returns boolean language sql stable security definer set search_path=public as $$select exists(select 1 from public.chapter_members where chapter_id=c and user_id=auth.uid())$$;

create table public.posts(
 id uuid primary key default gen_random_uuid(), author_id uuid not null references public.profiles on delete cascade, chapter_id uuid references public.chapters on delete cascade,
 category text not null check(category in('Alumni discussions','Career advice','Mentorship','Professional achievements','Industry updates','General discussions')),
 body text not null check(char_length(body) between 1 and 5000), attachment_paths text[] not null default '{}',
 status text not null default 'published' check(status in('published','removed')), created_at timestamptz not null default now(), updated_at timestamptz not null default now());
create index on public.posts(created_at desc); create index on public.posts(chapter_id);
create table public.comments(id uuid primary key default gen_random_uuid(), post_id uuid not null references public.posts on delete cascade, parent_id uuid references public.comments on delete cascade, author_id uuid not null references public.profiles on delete cascade, body text not null check(char_length(body) between 1 and 2000), status text not null default 'published' check(status in('published','removed')), created_at timestamptz not null default now());
create index on public.comments(post_id);
create table public.reactions(post_id uuid references public.posts on delete cascade, user_id uuid references public.profiles on delete cascade, kind text not null default 'like' check(kind in('like','celebrate','insightful')), primary key(post_id,user_id,kind));
create table public.saved_items(user_id uuid references public.profiles on delete cascade, kind text check(kind in('post','announcement','opportunity')), ref_id uuid, created_at timestamptz not null default now(), primary key(user_id,kind,ref_id));

create table public.conversations(id uuid primary key default gen_random_uuid(), created_at timestamptz not null default now());
create table public.conversation_members(conversation_id uuid references public.conversations on delete cascade, user_id uuid references public.profiles on delete cascade, last_read_at timestamptz not null default now(), primary key(conversation_id,user_id));
create index on public.conversation_members(user_id);
create function public.is_member(c uuid) returns boolean language sql stable security definer set search_path=public as $$select exists(select 1 from public.conversation_members where conversation_id=c and user_id=auth.uid())$$;
create table public.messages(id uuid primary key default gen_random_uuid(), conversation_id uuid not null references public.conversations on delete cascade, sender_id uuid not null references public.profiles on delete cascade, body text not null check(char_length(body) between 1 and 4000), attachment_path text, created_at timestamptz not null default now());
create index on public.messages(conversation_id,created_at);

create table public.announcements(id uuid primary key default gen_random_uuid(), title text not null, category text not null, body text not null, status text not null default 'draft' check(status in('draft','scheduled','published','archived')), publish_at timestamptz, created_by uuid references auth.users, created_at timestamptz not null default now(), updated_at timestamptz not null default now());
create table public.events(id uuid primary key default gen_random_uuid(), title text not null, description text, kind text not null, starts_at timestamptz not null, venue text, online_url text, organiser text, registration_deadline timestamptz, capacity int, status text not null default 'draft' check(status in('draft','published','cancelled','archived')), created_by uuid references auth.users, created_at timestamptz not null default now(), updated_at timestamptz not null default now());
create table public.event_registrations(event_id uuid references public.events on delete cascade, user_id uuid references public.profiles on delete cascade, created_at timestamptz not null default now(), primary key(event_id,user_id));
create table public.mentor_profiles(user_id uuid primary key references public.profiles on delete cascade, areas text[] not null default '{}', availability text not null default 'open' check(availability in('open','limited','closed')), note text, active boolean not null default true);
create table public.mentorship_requests(id uuid primary key default gen_random_uuid(), mentor_id uuid not null references public.profiles on delete cascade, mentee_id uuid not null references public.profiles on delete cascade, message text not null, status text not null default 'pending' check(status in('pending','accepted','declined','completed')), created_at timestamptz not null default now(), check(mentor_id<>mentee_id));
create table public.opportunities(id uuid primary key default gen_random_uuid(), title text not null, organisation text not null, category text not null, description text, location text, eligibility text, deadline date, apply_url text, status text not null default 'draft' check(status in('draft','published','archived')), created_by uuid references auth.users, created_at timestamptz not null default now(), updated_at timestamptz not null default now());
create table public.opportunity_interests(opportunity_id uuid references public.opportunities on delete cascade, user_id uuid references public.profiles on delete cascade, note text, created_at timestamptz not null default now(), primary key(opportunity_id,user_id));
create table public.contributions(id uuid primary key default gen_random_uuid(), user_id uuid not null references public.profiles on delete cascade, kind text not null check(kind in('Scholarship','Mentorship','Industry partnership','Volunteering','Knowledge sharing')), title text not null, details text, created_at timestamptz not null default now());
create table public.reports(id uuid primary key default gen_random_uuid(), reporter_id uuid not null references public.profiles on delete cascade, target_type text not null check(target_type in('post','comment','message','chapter')), target_id uuid not null, reason text not null, content_snapshot text not null, status text not null default 'open' check(status in('open','removed','dismissed')), resolved_by uuid references auth.users, created_at timestamptz not null default now());
create table public.notifications(id uuid primary key default gen_random_uuid(), user_id uuid not null references public.profiles on delete cascade, kind text not null, title text not null, body text, link text, read_at timestamptz, created_at timestamptz not null default now());
create index on public.notifications(user_id,created_at desc);
create table public.push_subscriptions(id uuid primary key default gen_random_uuid(), user_id uuid not null references public.profiles on delete cascade, endpoint text not null unique, keys jsonb not null, created_at timestamptz not null default now());

-- updated_at triggers
create trigger t_touch before update on public.profiles for each row execute function public.touch();
create trigger t_touch before update on public.posts for each row execute function public.touch();
create trigger t_touch before update on public.announcements for each row execute function public.touch();
create trigger t_touch before update on public.events for each row execute function public.touch();
create trigger t_touch before update on public.opportunities for each row execute function public.touch();

-- ============ SIGN-UP HOOK ============
create function public.handle_new_user() returns trigger language plpgsql security definer set search_path=public as $$
begin
 insert into public.profiles(id,full_name) values(new.id,coalesce(nullif(trim(new.raw_user_meta_data->>'full_name'),''),'New member'));
 insert into public.user_preferences(user_id) values(new.id); insert into public.profile_private(user_id) values(new.id);
 return new; end$$; -- NOTE: never reads any role from user metadata.
create trigger on_auth_user_created after insert on auth.users for each row execute function public.handle_new_user();

-- ============ RATE LIMITS ============
create function public.rate_limit() returns trigger language plpgsql as $$
declare n int; begin
 execute format('select count(*) from %I.%I where %I=$1 and created_at>now()-$2::interval',tg_table_schema,tg_table_name,tg_argv[2]) into n using (to_jsonb(new)->>tg_argv[2])::uuid,tg_argv[1];
 if n>=tg_argv[0]::int then raise exception 'Rate limit exceeded, please slow down' using errcode='P0001'; end if; return new; end$$;
create trigger rl before insert on public.messages for each row execute function public.rate_limit(40,'1 minute','sender_id');
create trigger rl before insert on public.posts for each row execute function public.rate_limit(10,'10 minutes','author_id');
create trigger rl before insert on public.comments for each row execute function public.rate_limit(30,'10 minutes','author_id');
create trigger rl before insert on public.connections for each row execute function public.rate_limit(30,'1 day','requester_id');

-- ============ NOTIFICATIONS (server-side only) ============
create function public.notify(u uuid,k text,t text,b text,l text) returns void language sql security definer set search_path=public as $$insert into public.notifications(user_id,kind,title,body,link) values(u,k,t,b,l)$$;
revoke all on function public.notify(uuid,text,text,text,text) from public,anon,authenticated;
create function public.trg_conn() returns trigger language plpgsql security definer set search_path=public as $$begin
 if tg_op='INSERT' then perform public.notify(new.addressee_id,'connections','New connection request',(select full_name from profiles where id=new.requester_id),'people');
 elsif new.status='accepted' and old.status<>'accepted' then perform public.notify(new.requester_id,'connections','Connection accepted',(select full_name from profiles where id=new.addressee_id),'people'); end if; return new; end$$;
create trigger n_conn after insert or update on public.connections for each row execute function public.trg_conn();
create function public.trg_msg() returns trigger language plpgsql security definer set search_path=public as $$begin
 insert into notifications(user_id,kind,title,body,link) select user_id,'messages','New message',(select full_name from profiles where id=new.sender_id),'inbox' from conversation_members where conversation_id=new.conversation_id and user_id<>new.sender_id; return new; end$$; -- body is the sender name only, never message text
create trigger n_msg after insert on public.messages for each row execute function public.trg_msg();
create function public.trg_cmt() returns trigger language plpgsql security definer set search_path=public as $$declare a uuid; begin select author_id into a from posts where id=new.post_id; if a<>new.author_id then perform public.notify(a,'community','New comment on your post',(select full_name from profiles where id=new.author_id),'community'); end if; return new; end$$;
create trigger n_cmt after insert on public.comments for each row execute function public.trg_cmt();
create function public.trg_mentor() returns trigger language plpgsql security definer set search_path=public as $$begin perform public.notify(new.mentor_id,'mentorship','New mentorship request',(select full_name from profiles where id=new.mentee_id),'mentors'); return new; end$$;
create trigger n_mentor after insert on public.mentorship_requests for each row execute function public.trg_mentor();
create function public.trg_ann() returns trigger language plpgsql security definer set search_path=public as $$begin
 if new.status='published' and (tg_op='INSERT' or old.status<>'published') then
  insert into notifications(user_id,kind,title,body,link) select user_id,'announcements','Official announcement',new.title,'news' from registrations where status='verified'; end if; return new; end$$;
create trigger n_ann after insert or update on public.announcements for each row execute function public.trg_ann();
create function public.trg_reg() returns trigger language plpgsql security definer set search_path=public as $$begin
 if tg_op='UPDATE' and new.status<>old.status then
  insert into verification_log(registration_id,admin_id,action,note) values(new.id,auth.uid(),new.status,new.admin_note);
  new.reviewed_by:=auth.uid(); new.reviewed_at:=now();
  perform public.notify(new.user_id,'verification','Verification update: '||replace(new.status,'_',' '),new.admin_note,'status'); end if; return new; end$$;
create trigger n_reg before update on public.registrations for each row execute function public.trg_reg();

-- ============ ROW LEVEL SECURITY ============
do $$declare t text; begin for t in select unnest(array['profiles','profile_private','user_preferences','alumni_records','registrations','verification_log','connections','chapters','chapter_members','chapter_resources','posts','comments','reactions','saved_items','conversations','conversation_members','messages','announcements','events','event_registrations','mentor_profiles','mentorship_requests','opportunities','opportunity_interests','contributions','reports','notifications','push_subscriptions']) loop execute format('alter table public.%I enable row level security',t); end loop; end$$;

-- Own-data tables. Admins have NO policy here: profile_private, preferences, push, saves, interests are owner-only.
create policy own_r on public.profiles for select to authenticated using(id=auth.uid());
create policy own_u on public.profiles for update to authenticated using(id=auth.uid()) with check(id=auth.uid());
create policy own_all on public.profile_private for all to authenticated using(user_id=auth.uid()) with check(user_id=auth.uid());
create policy own_all on public.user_preferences for all to authenticated using(user_id=auth.uid()) with check(user_id=auth.uid());
create policy own_all on public.saved_items for all to authenticated using(user_id=auth.uid()) with check(user_id=auth.uid());
create policy own_all on public.push_subscriptions for all to authenticated using(user_id=auth.uid()) with check(user_id=auth.uid());
create policy own_all on public.contributions for all to authenticated using(user_id=auth.uid()) with check(user_id=auth.uid() and public.is_verified());
create policy own_all on public.opportunity_interests for all to authenticated using(user_id=auth.uid()) with check(user_id=auth.uid() and public.is_verified());
create policy own_r on public.notifications for select to authenticated using(user_id=auth.uid());
create policy own_u on public.notifications for update to authenticated using(user_id=auth.uid()) with check(user_id=auth.uid());
create policy own_d on public.notifications for delete to authenticated using(user_id=auth.uid());

-- Registration: user creates/resubmits own; only admin changes status.
create policy reg_r on public.registrations for select to authenticated using(user_id=auth.uid() or public.is_admin());
create policy reg_i on public.registrations for insert to authenticated with check(user_id=auth.uid() and status='pending');
create policy reg_u on public.registrations for update to authenticated using(user_id=auth.uid() and status in('action_required','pending')) with check(user_id=auth.uid() and status='pending');
create policy reg_a on public.registrations for update to authenticated using(public.is_admin()) with check(public.is_admin());
create policy rec_a on public.alumni_records for all to authenticated using(public.is_admin()) with check(public.is_admin());
create policy log_a on public.verification_log for select to authenticated using(public.is_admin());

-- Connections
create policy c_r on public.connections for select to authenticated using(auth.uid() in(requester_id,addressee_id));
create policy c_i on public.connections for insert to authenticated with check(requester_id=auth.uid() and public.is_verified() and status='pending');
create policy c_u on public.connections for update to authenticated using(addressee_id=auth.uid()) with check(addressee_id=auth.uid());
create policy c_d on public.connections for delete to authenticated using(auth.uid() in(requester_id,addressee_id));

-- Community (admins reach reported content only through reports.content_snapshot)
create policy p_r on public.posts for select to authenticated using(author_id=auth.uid() or(public.is_verified() and status='published' and(chapter_id is null or public.is_chapter_member(chapter_id))));
create policy p_i on public.posts for insert to authenticated with check(author_id=auth.uid() and public.is_verified() and status='published' and(chapter_id is null or public.is_chapter_member(chapter_id)));
create policy p_u on public.posts for update to authenticated using(author_id=auth.uid() and status='published') with check(author_id=auth.uid() and status='published');
create policy p_d on public.posts for delete to authenticated using(author_id=auth.uid());
create policy cm_r on public.comments for select to authenticated using(author_id=auth.uid() or(public.is_verified() and status='published' and exists(select 1 from public.posts p where p.id=post_id)));
create policy cm_i on public.comments for insert to authenticated with check(author_id=auth.uid() and public.is_verified() and status='published' and exists(select 1 from public.posts p where p.id=post_id));
create policy cm_u on public.comments for update to authenticated using(author_id=auth.uid()) with check(author_id=auth.uid() and status='published');
create policy cm_d on public.comments for delete to authenticated using(author_id=auth.uid());
create policy rx_r on public.reactions for select to authenticated using(public.is_verified());
create policy rx_w on public.reactions for all to authenticated using(user_id=auth.uid()) with check(user_id=auth.uid() and public.is_verified());

-- Messaging: participants only. No admin policy exists. Conversations are created through start_conversation().
create policy cv_r on public.conversations for select to authenticated using(public.is_member(id));
create policy cmem_r on public.conversation_members for select to authenticated using(public.is_member(conversation_id));
create policy cmem_u on public.conversation_members for update to authenticated using(user_id=auth.uid()) with check(user_id=auth.uid());
create policy ms_r on public.messages for select to authenticated using(public.is_member(conversation_id));
create policy ms_i on public.messages for insert to authenticated with check(sender_id=auth.uid() and public.is_member(conversation_id) and public.is_verified());

-- Chapters
create policy ch_r on public.chapters for select to authenticated using(created_by=auth.uid() or public.is_admin() or(public.is_verified() and status='approved'));
create policy ch_i on public.chapters for insert to authenticated with check(created_by=auth.uid() and public.is_verified() and status='pending');
create policy ch_a on public.chapters for update to authenticated using(public.is_admin()) with check(public.is_admin());
create policy chm_r on public.chapter_members for select to authenticated using(public.is_verified() or public.is_admin());
create policy chm_i on public.chapter_members for insert to authenticated with check(user_id=auth.uid() and public.is_verified() and exists(select 1 from public.chapters c where c.id=chapter_id and c.status='approved'));
create policy chm_d on public.chapter_members for delete to authenticated using(user_id=auth.uid());
create policy chr_r on public.chapter_resources for select to authenticated using(public.is_chapter_member(chapter_id));
create policy chr_i on public.chapter_resources for insert to authenticated with check(uploader_id=auth.uid() and public.is_chapter_member(chapter_id));

-- Official content
create policy an_r on public.announcements for select to authenticated using(public.is_admin() or(public.is_verified() and status='published' and coalesce(publish_at,now())<=now()));
create policy an_a on public.announcements for all to authenticated using(public.is_admin()) with check(public.is_admin());
create policy ev_r on public.events for select to authenticated using(public.is_admin() or(public.is_verified() and status in('published','cancelled')));
create policy ev_a on public.events for all to authenticated using(public.is_admin()) with check(public.is_admin());
create policy er_r on public.event_registrations for select to authenticated using(user_id=auth.uid() or public.is_admin());
create policy er_i on public.event_registrations for insert to authenticated with check(user_id=auth.uid() and public.is_verified() and exists(select 1 from public.events e where e.id=event_id and e.status='published' and coalesce(e.registration_deadline,e.starts_at)>now()));
create policy er_d on public.event_registrations for delete to authenticated using(user_id=auth.uid() and exists(select 1 from public.events e where e.id=event_id and e.starts_at>now()));
create policy op_r on public.opportunities for select to authenticated using(public.is_admin() or(public.is_verified() and status='published'));
create policy op_a on public.opportunities for all to authenticated using(public.is_admin()) with check(public.is_admin());

-- Mentorship
create policy mp_r on public.mentor_profiles for select to authenticated using(public.is_verified() and active or user_id=auth.uid());
create policy mp_w on public.mentor_profiles for all to authenticated using(user_id=auth.uid()) with check(user_id=auth.uid() and public.is_verified());
create policy mr_r on public.mentorship_requests for select to authenticated using(auth.uid() in(mentor_id,mentee_id));
create policy mr_i on public.mentorship_requests for insert to authenticated with check(mentee_id=auth.uid() and public.is_verified() and status='pending');
create policy mr_u on public.mentorship_requests for update to authenticated using(auth.uid() in(mentor_id,mentee_id)) with check(auth.uid() in(mentor_id,mentee_id));

-- Reports: created only via report_content(); admins read the snapshot only.
create policy rp_r on public.reports for select to authenticated using(reporter_id=auth.uid() or public.is_admin());

-- ============ PRIVACY-SAFE VIEWS ============
create view public.directory as -- owner-run on purpose: masks columns the viewer may not see
select p.id,p.full_name,p.bio,p.avatar_path,p.organisation,p.designation,p.domain,p.skills,p.interests,p.department,p.joining_year,p.graduation_year,
 case when p.location_visibility='city' then pp.city end as city, case when p.location_visibility='city' then pp.country end as country
from public.profiles p left join public.profile_private pp on pp.user_id=p.id left join public.registrations r on r.user_id=p.id
where p.id=auth.uid() or(p.profile_visibility='members' and r.status='verified' and(public.is_verified() or public.is_admin()));

create view public.admin_verification_queue as
select r.id,r.user_id,p.full_name,r.registration_number,r.department,r.joining_year,r.graduation_year,r.status,r.admin_note,r.document_path,r.submitted_at,r.reviewed_at,
 ar.department as rec_department,ar.joining_year as rec_joining_year,ar.graduation_year as rec_graduation_year,(ar.id is not null) as rec_found
from public.registrations r join public.profiles p on p.id=r.user_id left join public.alumni_records ar on ar.registration_number=r.registration_number
where public.is_admin();

-- ============ RPCs ============
create function public.start_conversation(other uuid) returns uuid language plpgsql security definer set search_path=public as $$
declare cid uuid; pol text; begin
 if not public.is_verified() or other=auth.uid() then raise exception 'Not allowed'; end if;
 if not exists(select 1 from registrations where user_id=other and status='verified') then raise exception 'Not allowed'; end if;
 select message_policy into pol from user_preferences where user_id=other;
 if pol<>'everyone' and not exists(select 1 from connections where status='accepted' and auth.uid() in(requester_id,addressee_id) and other in(requester_id,addressee_id)) then raise exception 'You can message this person once connected'; end if;
 select a.conversation_id into cid from conversation_members a join conversation_members b on b.conversation_id=a.conversation_id where a.user_id=auth.uid() and b.user_id=other limit 1;
 if cid is null then insert into conversations default values returning id into cid; insert into conversation_members(conversation_id,user_id) values(cid,auth.uid()),(cid,other); end if;
 return cid; end$$;

create function public.report_content(t text,tid uuid,why text) returns uuid language plpgsql security definer set search_path=public as $$
declare snap text; rid uuid; begin
 if not public.is_verified() then raise exception 'Not allowed'; end if;
 if t='post' then select body into snap from posts where id=tid and status='published' and(chapter_id is null or public.is_chapter_member(chapter_id));
 elsif t='comment' then select c.body into snap from comments c join posts p on p.id=c.post_id where c.id=tid and c.status='published' and p.status='published';
 elsif t='message' then select body into snap from messages where id=tid and public.is_member(conversation_id); -- only a message the reporter can already read
 elsif t='chapter' then select name||': '||coalesce(description,'') into snap from chapters where id=tid and status='approved';
 else raise exception 'Invalid target'; end if;
 if snap is null then raise exception 'Content not found'; end if;
 insert into reports(reporter_id,target_type,target_id,reason,content_snapshot) values(auth.uid(),t,tid,left(why,500),snap) returning id into rid; return rid; end$$;

create function public.resolve_report(rid uuid,act text) returns void language plpgsql security definer set search_path=public as $$
declare r reports; begin
 if not public.is_admin() then raise exception 'Not allowed'; end if;
 select * into r from reports where id=rid and status='open'; if not found then raise exception 'Report not found'; end if;
 if act='remove' then
  if r.target_type='post' then update posts set status='removed' where id=r.target_id;
  elsif r.target_type='comment' then update comments set status='removed' where id=r.target_id;
  elsif r.target_type='message' then update messages set body='[Removed by moderator]',attachment_path=null where id=r.target_id; -- touches only the reported message
  elsif r.target_type='chapter' then update chapters set status='rejected' where id=r.target_id; end if;
  update reports set status='removed',resolved_by=auth.uid() where id=rid;
 elsif act='dismiss' then update reports set status='dismissed',resolved_by=auth.uid() where id=rid;
 else raise exception 'Invalid action'; end if; end$$;

create function public.get_contact(target uuid) returns table(email text,mobile text) language sql stable security definer set search_path=public,auth as $$
select case when up.show_email then u.email::text end, case when up.show_mobile then pp.mobile end
from user_preferences up join auth.users u on u.id=up.user_id join profile_private pp on pp.user_id=up.user_id
where up.user_id=target and public.is_verified() and exists(select 1 from connections c where c.status='accepted' and auth.uid() in(c.requester_id,c.addressee_id) and target in(c.requester_id,c.addressee_id))$$;

create function public.set_my_location(lat double precision,lng double precision) returns void language sql security definer set search_path=public,extensions as $$
update profile_private set location=st_setsrid(st_makepoint(lng,lat),4326)::geography,updated_at=now() where user_id=auth.uid() and location_consent$$;

create function public.nearby_alumni(radius_km int default 25) returns table(user_id uuid,full_name text,city text,approx_km int) language sql stable security definer set search_path=public as $$
select o.user_id,p.full_name,case when p.location_visibility='city' then o.city end,(ceil(st_distance(o.location,me.location)/5000.0)*5)::int
from profile_private me join profile_private o on o.user_id<>me.user_id join profiles p on p.id=o.user_id join registrations r on r.user_id=o.user_id and r.status='verified'
where me.user_id=auth.uid() and public.is_verified() and me.nearby_opt_in and me.location_consent and me.location is not null
 and o.nearby_opt_in and o.location_consent and o.location is not null and p.profile_visibility='members' and st_dwithin(o.location,me.location,least(radius_km,200)*1000)
order by 4 limit 50$$;

create function public.map_pins() returns table(lng double precision,lat double precision,n bigint) language sql stable security definer set search_path=public as $$
select st_x(st_snaptogrid(location::geometry,0.1)),st_y(st_snaptogrid(location::geometry,0.1)),count(*) -- ~10 km cells, only cells with 3+ consenting alumni
from profile_private where public.is_verified() and nearby_opt_in and location_consent and location is not null group by 1,2 having count(*)>=3$$;

create function public.admin_stats() returns jsonb language sql stable security definer set search_path=public as $$
select case when not public.is_admin() then null else jsonb_build_object(
 'registered',(select count(*) from registrations),'verified',(select count(*) from registrations where status='verified'),
 'pending',(select count(*) from registrations where status in('pending','under_review','action_required')),'rejected',(select count(*) from registrations where status='rejected'),
 'by_year',(select coalesce(jsonb_agg(jsonb_build_object('k',k,'v',c)),'[]') from(select graduation_year::text k,count(*) c from registrations where status='verified' group by 1 order by 1 desc)x),
 'by_department',(select coalesce(jsonb_agg(jsonb_build_object('k',k,'v',c)),'[]') from(select department k,count(*) c from registrations where status='verified' group by 1 order by 2 desc)x),
 'by_country',(select coalesce(jsonb_agg(jsonb_build_object('k',k,'v',c)),'[]') from(select pp.country k,count(*) c from profile_private pp join registrations r on r.user_id=pp.user_id and r.status='verified' where pp.country is not null group by 1 having count(*)>=3 order by 2 desc)x),
 'posts_7d',(select count(*) from posts where created_at>now()-interval '7 days'),'event_registrations',(select count(*) from event_registrations),'chapter_members',(select count(*) from chapter_members)) end$$;

-- ============ GRANTS ============
revoke all on all tables in schema public from anon;
revoke all on all functions in schema public from public,anon;
grant select on public.directory to authenticated; grant select on public.admin_verification_queue to authenticated;
grant execute on function public.is_admin(),public.is_verified(),public.is_member(uuid),public.is_chapter_member(uuid),public.start_conversation(uuid),public.report_content(text,uuid,text),public.resolve_report(uuid,text),public.get_contact(uuid),public.set_my_location(double precision,double precision),public.nearby_alumni(int),public.map_pins(),public.admin_stats() to authenticated;
revoke insert,update,delete on public.directory,public.admin_verification_queue from authenticated;

-- ============ REALTIME ============
alter publication supabase_realtime add table public.messages,public.notifications; -- Realtime enforces the RLS above

-- ============ STORAGE ============
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types) values
('avatars','avatars',true,2097152,array['image/jpeg','image/png','image/webp']),
('post-attachments','post-attachments',false,10485760,array['image/jpeg','image/png','image/webp','application/pdf']),
('verification-docs','verification-docs',false,5242880,array['image/jpeg','image/png','application/pdf']),
('chapter-resources','chapter-resources',false,10485760,array['image/jpeg','image/png','image/webp','application/pdf'])
on conflict(id) do nothing;
-- Convention: object path = '<user_id>/<file>'
create policy av_w on storage.objects for all to authenticated using(bucket_id='avatars' and (storage.foldername(name))[1]=auth.uid()::text) with check(bucket_id='avatars' and (storage.foldername(name))[1]=auth.uid()::text);
create policy pa_w on storage.objects for insert to authenticated with check(bucket_id='post-attachments' and (storage.foldername(name))[1]=auth.uid()::text and public.is_verified());
create policy pa_r on storage.objects for select to authenticated using(bucket_id='post-attachments' and public.is_verified());
create policy vd_w on storage.objects for insert to authenticated with check(bucket_id='verification-docs' and (storage.foldername(name))[1]=auth.uid()::text);
create policy vd_r on storage.objects for select to authenticated using(bucket_id='verification-docs' and ((storage.foldername(name))[1]=auth.uid()::text or public.is_admin())); -- admin may read documents users submit for verification, nothing else
create policy cr_w on storage.objects for insert to authenticated with check(bucket_id='chapter-resources' and (storage.foldername(name))[1]=auth.uid()::text and public.is_verified());
create policy cr_r on storage.objects for select to authenticated using(bucket_id='chapter-resources' and public.is_verified());

-- ============ ADMIN PROVISIONING (manual, SQL editor only) ============
-- 1) Dashboard > Authentication > Users > Add user (email + strong password, auto-confirm).
-- 2) insert into public.admins(user_id) select id from auth.users where email='admin@your-college.edu';
