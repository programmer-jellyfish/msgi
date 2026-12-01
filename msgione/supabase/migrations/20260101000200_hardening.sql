-- Hardening: users may only change the columns they legitimately own.
-- Without this, an addressee could re-point a connection at a third person, or a mentee could accept their own mentorship request.
revoke update on public.connections from authenticated;            grant update(status) on public.connections to authenticated;
revoke update on public.notifications from authenticated;          grant update(read_at) on public.notifications to authenticated;
revoke update on public.conversation_members from authenticated;   grant update(last_read_at) on public.conversation_members to authenticated;
revoke update on public.posts from authenticated;                  grant update(category,body,attachment_paths) on public.posts to authenticated;
revoke update on public.comments from authenticated;               grant update(body) on public.comments to authenticated;
revoke insert on public.chapter_members from authenticated;        grant insert(chapter_id,user_id) on public.chapter_members to authenticated; -- no self-assigned chapter roles
drop policy if exists mr_u on public.mentorship_requests;
create policy mr_u on public.mentorship_requests for update to authenticated using(mentor_id=auth.uid()) with check(mentor_id=auth.uid()); -- only the mentor decides
revoke update on public.mentorship_requests from authenticated;    grant update(status) on public.mentorship_requests to authenticated;
