-- Require an AAL2 session for every administrative read or write.
create or replace function public.is_admin_mfa()
returns boolean language sql stable set search_path=public,auth as $$
  select public.is_admin() and coalesce(auth.jwt()->>'aal'='aal2',false)
$$;
revoke all on function public.is_admin_mfa() from public,anon;
grant execute on function public.is_admin_mfa() to authenticated;

drop policy if exists reg_r on public.registrations;
create policy reg_r on public.registrations for select to authenticated
  using(user_id=auth.uid() or public.is_admin_mfa());
drop policy if exists reg_a on public.registrations;
create policy reg_a on public.registrations for update to authenticated
  using(public.is_admin_mfa()) with check(public.is_admin_mfa());
drop policy if exists rec_a on public.alumni_records;
create policy rec_a on public.alumni_records for all to authenticated
  using(public.is_admin_mfa()) with check(public.is_admin_mfa());
drop policy if exists log_a on public.verification_log;
create policy log_a on public.verification_log for select to authenticated
  using(public.is_admin_mfa());

drop policy if exists ch_r on public.chapters;
create policy ch_r on public.chapters for select to authenticated
  using(created_by=auth.uid() or public.is_admin_mfa() or(public.is_verified() and status='approved'));
drop policy if exists ch_a on public.chapters;
create policy ch_a on public.chapters for update to authenticated
  using(public.is_admin_mfa()) with check(public.is_admin_mfa());
drop policy if exists chm_r on public.chapter_members;
create policy chm_r on public.chapter_members for select to authenticated
  using(public.is_verified() or public.is_admin_mfa());

drop policy if exists an_r on public.announcements;
create policy an_r on public.announcements for select to authenticated
  using(public.is_admin_mfa() or(public.is_verified() and status='published' and coalesce(publish_at,now())<=now()));
drop policy if exists an_a on public.announcements;
create policy an_a on public.announcements for all to authenticated
  using(public.is_admin_mfa()) with check(public.is_admin_mfa());
drop policy if exists ev_r on public.events;
create policy ev_r on public.events for select to authenticated
  using(public.is_admin_mfa() or(public.is_verified() and status in('published','cancelled')));
drop policy if exists ev_a on public.events;
create policy ev_a on public.events for all to authenticated
  using(public.is_admin_mfa()) with check(public.is_admin_mfa());
drop policy if exists er_r on public.event_registrations;
create policy er_r on public.event_registrations for select to authenticated
  using(user_id=auth.uid() or public.is_admin_mfa());
drop policy if exists op_r on public.opportunities;
create policy op_r on public.opportunities for select to authenticated
  using(public.is_admin_mfa() or(public.is_verified() and status='published'));
drop policy if exists op_a on public.opportunities;
create policy op_a on public.opportunities for all to authenticated
  using(public.is_admin_mfa()) with check(public.is_admin_mfa());
drop policy if exists rp_r on public.reports;
create policy rp_r on public.reports for select to authenticated
  using(reporter_id=auth.uid() or public.is_admin_mfa());

create or replace view public.directory as
select p.id,p.full_name,p.bio,p.avatar_path,p.organisation,p.designation,p.domain,p.skills,p.interests,p.department,p.joining_year,p.graduation_year,
 case when p.location_visibility='city' then pp.city end as city, case when p.location_visibility='city' then pp.country end as country
from public.profiles p left join public.profile_private pp on pp.user_id=p.id left join public.registrations r on r.user_id=p.id
where p.id=auth.uid() or(p.profile_visibility='members' and r.status='verified' and(public.is_verified() or public.is_admin_mfa()));

create or replace view public.admin_verification_queue as
select r.id,r.user_id,p.full_name,r.registration_number,r.department,r.joining_year,r.graduation_year,r.status,r.admin_note,r.document_path,r.submitted_at,r.reviewed_at,
 ar.department as rec_department,ar.joining_year as rec_joining_year,ar.graduation_year as rec_graduation_year,(ar.id is not null) as rec_found
from public.registrations r join public.profiles p on p.id=r.user_id left join public.alumni_records ar on ar.registration_number=r.registration_number
where public.is_admin_mfa();

create or replace function public.resolve_report(rid uuid,act text) returns void
language plpgsql security definer set search_path=public as $$
declare r reports; begin
 if not public.is_admin_mfa() then raise exception 'Not allowed'; end if;
 select * into r from reports where id=rid and status='open';
 if not found then raise exception 'Report not found'; end if;
 if act='remove' then
  if r.target_type='post' then update posts set status='removed' where id=r.target_id;
  elsif r.target_type='comment' then update comments set status='removed' where id=r.target_id;
  elsif r.target_type='message' then update messages set body='[Removed by moderator]',attachment_path=null where id=r.target_id;
  elsif r.target_type='chapter' then update chapters set status='rejected' where id=r.target_id; end if;
  update reports set status='removed',resolved_by=auth.uid() where id=rid;
 elsif act='dismiss' then update reports set status='dismissed',resolved_by=auth.uid() where id=rid;
 else raise exception 'Invalid action'; end if;
end$$;

create or replace function public.admin_stats() returns jsonb
language sql stable security definer set search_path=public as $$
select case when not public.is_admin_mfa() then null else jsonb_build_object(
 'registered',(select count(*) from registrations),'verified',(select count(*) from registrations where status='verified'),
 'pending',(select count(*) from registrations where status in('pending','under_review','action_required')),'rejected',(select count(*) from registrations where status='rejected'),
 'by_year',(select coalesce(jsonb_agg(jsonb_build_object('k',k,'v',c)),'[]') from(select graduation_year::text k,count(*) c from registrations where status='verified' group by 1 order by 1 desc)x),
 'by_department',(select coalesce(jsonb_agg(jsonb_build_object('k',k,'v',c)),'[]') from(select department k,count(*) c from registrations where status='verified' group by 1 order by 2 desc)x),
 'by_country',(select coalesce(jsonb_agg(jsonb_build_object('k',k,'v',c)),'[]') from(select pp.country k,count(*) c from profile_private pp join registrations r on r.user_id=pp.user_id and r.status='verified' where pp.country is not null group by 1 having count(*)>=3 order by 2 desc)x),
 'posts_7d',(select count(*) from posts where created_at>now()-interval '7 days'),'event_registrations',(select count(*) from event_registrations),'chapter_members',(select count(*) from chapter_members)) end$$;

drop policy if exists vd_r on storage.objects;
create policy vd_r on storage.objects for select to authenticated
  using(bucket_id='verification-docs' and ((storage.foldername(name))[1]=auth.uid()::text or public.is_admin_mfa()));

drop policy if exists cr_r on storage.objects;
create policy cr_r on storage.objects for select to authenticated using(
  bucket_id='chapter-resources'
  and exists(
    select 1 from public.chapter_resources cr
    where cr.file_path=storage.objects.name
      and public.is_chapter_member(cr.chapter_id)
  )
);
