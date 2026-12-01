-- Stage 5: tighten community visibility and add indexes for feed/chat queries.

drop policy if exists cm_r on public.comments;
drop policy if exists cm_i on public.comments;
drop policy if exists own_all on public.saved_items;

create policy cm_r on public.comments for select to authenticated using(
  author_id=auth.uid()
  or (
    public.is_verified()
    and status='published'
    and exists(
      select 1 from public.posts p
      where p.id=post_id
        and p.status='published'
        and (p.chapter_id is null or public.is_chapter_member(p.chapter_id))
    )
  )
);

create policy cm_i on public.comments for insert to authenticated with check(
  author_id=auth.uid()
  and public.is_verified()
  and status='published'
  and exists(
    select 1 from public.posts p
    where p.id=post_id
      and p.status='published'
      and (p.chapter_id is null or public.is_chapter_member(p.chapter_id))
  )
);

create policy own_all on public.saved_items for all to authenticated
  using(user_id=auth.uid() and public.is_verified())
  with check(user_id=auth.uid() and public.is_verified());

create index if not exists comments_parent_idx on public.comments(parent_id);
create index if not exists reactions_post_kind_idx on public.reactions(post_id,kind);
create index if not exists saved_items_user_created_idx on public.saved_items(user_id,created_at desc);
create index if not exists conversations_created_idx on public.conversations(created_at desc);

drop policy if exists pa_d on storage.objects;
create policy pa_d on storage.objects for delete to authenticated using(
  bucket_id='post-attachments'
  and (storage.foldername(name))[1]=auth.uid()::text
);

do $$
begin
  if not exists(
    select 1 from pg_publication_tables
    where pubname='supabase_realtime'
      and schemaname='public'
      and tablename='conversation_members'
  ) then
    alter publication supabase_realtime add table public.conversation_members;
  end if;
end$$;

