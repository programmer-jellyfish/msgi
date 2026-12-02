-- Stage 5 reliability: keep connection lists live and constrain nested comments.

create or replace function public.validate_comment_parent()
returns trigger language plpgsql security definer set search_path=public as $$
begin
  if new.parent_id is not null and not exists(
    select 1 from public.comments c
    where c.id=new.parent_id and c.post_id=new.post_id and c.status='published'
  ) then
    raise exception 'Reply must reference a published comment on the same post';
  end if;
  return new;
end$$;
revoke all on function public.validate_comment_parent() from public,anon,authenticated;
drop trigger if exists validate_comment_parent on public.comments;
create trigger validate_comment_parent before insert on public.comments
  for each row execute function public.validate_comment_parent();

drop policy if exists cm_i on public.comments;
create policy cm_i on public.comments for insert to authenticated with check(
  author_id=auth.uid()
  and public.is_verified()
  and status='published'
  and exists(
    select 1 from public.posts p
    where p.id=comments.post_id
      and p.status='published'
      and (p.chapter_id is null or public.is_chapter_member(p.chapter_id))
  )
);

create index if not exists connections_requester_status_idx on public.connections(requester_id,status);
create index if not exists connections_addressee_status_idx on public.connections(addressee_id,status);

do $$
begin
  if not exists(
    select 1 from pg_publication_tables
    where pubname='supabase_realtime'
      and schemaname='public'
      and tablename='connections'
  ) then
    alter publication supabase_realtime add table public.connections;
  end if;
end$$;
