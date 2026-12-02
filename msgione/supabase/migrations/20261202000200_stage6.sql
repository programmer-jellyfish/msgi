-- Stage 6: secure event registration, mentorship responses, and notification preferences.

drop policy if exists er_i on public.event_registrations;
drop policy if exists er_d on public.event_registrations;
create policy er_d on public.event_registrations for delete to authenticated
  using(
    user_id=auth.uid()
    and exists(
      select 1 from public.events e
      where e.id=event_id
        and e.starts_at>now()
        and (e.registration_deadline is null or e.registration_deadline>now())
    )
  );

drop policy if exists mr_i on public.mentorship_requests;
create policy mr_i on public.mentorship_requests for insert to authenticated
  with check(
    mentee_id=auth.uid()
    and public.is_verified()
    and status='pending'
    and exists(
    select 1 from public.mentor_profiles m
    where m.user_id=mentor_id
      and m.active
      and m.availability in('open','limited')
    )
  );

create or replace function public.register_for_event(eid uuid)
returns void language plpgsql security definer set search_path=public as $$
declare e public.events%rowtype; n integer;
begin
  if not public.is_verified() then raise exception 'Verified alumni only'; end if;
  select * into e from public.events where id=eid for update;
  if not found then raise exception 'Event is not available'; end if;
  if e.status<>'published' then raise exception 'Event is not available'; end if;
  if e.starts_at<=now() or coalesce(e.registration_deadline,e.starts_at)<=now() then
    raise exception 'Registration is closed';
  end if;
  if exists(select 1 from public.event_registrations where event_id=eid and user_id=auth.uid()) then
    raise exception 'Already registered';
  end if;
  if e.capacity is not null then
    select count(*) into n from public.event_registrations where event_id=eid;
    if n>=e.capacity then raise exception 'Event is full'; end if;
  end if;
  insert into public.event_registrations(event_id,user_id) values(eid,auth.uid());
end$$;
revoke all on function public.register_for_event(uuid) from public,anon;
grant execute on function public.register_for_event(uuid) to authenticated;

drop policy if exists mr_u on public.mentorship_requests;
revoke update on public.mentorship_requests from authenticated;
create or replace function public.respond_to_mentorship_request(rid uuid,decision text)
returns void language plpgsql security definer set search_path=public as $$
declare r public.mentorship_requests%rowtype;
begin
  if not public.is_verified() then raise exception 'Verified alumni only'; end if;
  select * into r from public.mentorship_requests where id=rid for update;
  if not found then raise exception 'Request not found'; end if;
  if decision in('accepted','declined') then
    if r.mentor_id<>auth.uid() or r.status<>'pending' then
      raise exception 'Only the mentor can respond to a pending request';
    end if;
  elsif decision='completed' then
    if auth.uid() not in(r.mentor_id,r.mentee_id) or r.status<>'accepted' then
      raise exception 'Only participants can complete an accepted request';
    end if;
  else
    raise exception 'Invalid decision';
  end if;
  update public.mentorship_requests set status=decision where id=rid;
end$$;
revoke all on function public.respond_to_mentorship_request(uuid,text) from public,anon;
grant execute on function public.respond_to_mentorship_request(uuid,text) to authenticated;

create or replace function public.admin_engagement()
returns jsonb language sql stable security definer set search_path=public as $$
select case when not public.is_admin_mfa() then null else jsonb_build_object(
  'posts_7d',(select count(*) from public.posts where created_at>now()-interval '7 days'),
  'event_registrations',(select count(*) from public.event_registrations),
  'chapter_members',(select count(*) from public.chapter_members),
  'event_participation',(
    select coalesce(jsonb_agg(jsonb_build_object('k',k,'v',n)),'[]'::jsonb)
    from(
      select e.title k,count(r.event_id) n
      from public.events e left join public.event_registrations r on r.event_id=e.id
      where e.status='published'
      group by e.id,e.title
      order by count(r.event_id) desc,e.title
      limit 10
    ) x
  )
) end$$;
revoke all on function public.admin_engagement() from public,anon;
grant execute on function public.admin_engagement() to authenticated;

drop policy if exists chm_i on public.chapter_members;
create policy chm_i on public.chapter_members for insert to authenticated
  with check(
    user_id=auth.uid()
    and role='member'
    and public.is_verified()
    and exists(select 1 from public.chapters c where c.id=chapter_id and c.status='approved')
  );
drop policy if exists chm_r on public.chapter_members;
create policy chm_r on public.chapter_members for select to authenticated
  using(
    user_id=auth.uid()
    or public.is_admin_mfa()
    or public.is_chapter_member(chapter_id)
  );

create or replace function public.chapter_member_counts()
returns table(chapter_id uuid,member_count bigint)
language sql stable security definer set search_path=public as $$
  select cm.chapter_id,count(*)
  from public.chapter_members cm
  join public.chapters c on c.id=cm.chapter_id and c.status='approved'
  where public.is_verified() or public.is_admin_mfa()
  group by cm.chapter_id
$$;
revoke all on function public.chapter_member_counts() from public,anon;
grant execute on function public.chapter_member_counts() to authenticated;

create or replace function public.filter_notification_preferences()
returns trigger language plpgsql security definer set search_path=public as $$
declare prefs jsonb;
begin
  select notif_prefs into prefs from public.user_preferences where user_id=new.user_id;
  if found and coalesce(prefs->>new.kind,'true') in('false','0') then
    return null;
  end if;
  return new;
end$$;
revoke all on function public.filter_notification_preferences() from public,anon,authenticated;
drop trigger if exists filter_notification_preferences on public.notifications;
create trigger filter_notification_preferences before insert on public.notifications
  for each row execute function public.filter_notification_preferences();

create or replace function public.trg_ann()
returns trigger language plpgsql security definer set search_path=public as $$
declare became_published boolean;
begin
  if tg_op='INSERT' then
    became_published:=new.status='published';
  else
    became_published:=new.status='published' and old.status is distinct from 'published';
  end if;
  if became_published then
    insert into public.notifications(user_id,kind,title,body,link)
      select r.user_id,'announcements','Official announcement',new.title,'news'
      from public.registrations r where r.status='verified';
  end if;
  return new;
end$$;
revoke all on function public.trg_ann() from public,anon,authenticated;

create or replace function public.trg_event_published()
returns trigger language plpgsql security definer set search_path=public as $$
declare became_published boolean;
begin
  if tg_op='INSERT' then
    became_published:=new.status='published';
  else
    became_published:=new.status='published' and old.status is distinct from 'published';
  end if;
  if became_published then
    insert into public.notifications(user_id,kind,title,body,link)
      select r.user_id,'events','New event',new.title,'events'
      from public.registrations r where r.status='verified';
  end if;
  return new;
end$$;
revoke all on function public.trg_event_published() from public,anon,authenticated;
drop trigger if exists n_event on public.events;
create trigger n_event after insert or update on public.events
  for each row execute function public.trg_event_published();

create or replace function public.trg_opportunity_published()
returns trigger language plpgsql security definer set search_path=public as $$
declare became_published boolean;
begin
  if tg_op='INSERT' then
    became_published:=new.status='published';
  else
    became_published:=new.status='published' and old.status is distinct from 'published';
  end if;
  if became_published then
    insert into public.notifications(user_id,kind,title,body,link)
      select r.user_id,'opportunities','New opportunity',new.title,'jobs'
      from public.registrations r where r.status='verified';
  end if;
  return new;
end$$;
revoke all on function public.trg_opportunity_published() from public,anon,authenticated;
drop trigger if exists n_opportunity on public.opportunities;
create trigger n_opportunity after insert or update on public.opportunities
  for each row execute function public.trg_opportunity_published();

create or replace function public.trg_mentor_response()
returns trigger language plpgsql security definer set search_path=public as $$
declare recipient uuid; label text;
begin
  if new.status is distinct from old.status then
    if new.status in('accepted','declined') then
      recipient:=new.mentee_id;
      label:=case when new.status='accepted' then 'accepted' else 'declined' end;
    elsif new.status='completed' then
      recipient:=case when auth.uid()=new.mentor_id then new.mentee_id else new.mentor_id end;
      label:='marked complete';
    end if;
    if recipient is not null then
      insert into public.notifications(user_id,kind,title,body,link)
        values(recipient,'mentorship','Mentorship request update','A mentorship request was '||label,'mentors');
    end if;
  end if;
  return new;
end$$;
revoke all on function public.trg_mentor_response() from public,anon,authenticated;
drop trigger if exists n_mentor_response on public.mentorship_requests;
create trigger n_mentor_response after update of status on public.mentorship_requests
  for each row execute function public.trg_mentor_response();
