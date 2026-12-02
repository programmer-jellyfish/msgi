-- Stage 7: secure avatar/chapter uploads and private Web Push subscriptions.

drop policy if exists av_w on storage.objects;
create policy av_w on storage.objects for all to authenticated
  using(
    bucket_id='avatars'
    and (storage.foldername(name))[1]=auth.uid()::text
  )
  with check(
    bucket_id='avatars'
    and (storage.foldername(name))[1]=auth.uid()::text
  );

drop policy if exists cr_w on storage.objects;
create policy cr_w on storage.objects for insert to authenticated
  with check(
    bucket_id='chapter-resources'
    and (storage.foldername(name))[1]=auth.uid()::text
    and public.is_verified()
  );

drop policy if exists own_all on public.push_subscriptions;
create policy push_insert on public.push_subscriptions for insert to authenticated
  with check(user_id=auth.uid());
create policy push_select on public.push_subscriptions for select to authenticated
  using(user_id=auth.uid());
create policy push_update on public.push_subscriptions for update to authenticated
  using(user_id=auth.uid())
  with check(user_id=auth.uid());
create policy push_delete on public.push_subscriptions for delete to authenticated
  using(user_id=auth.uid());

revoke delete,insert,update on public.push_subscriptions from authenticated;
grant insert(user_id,endpoint,keys),select(endpoint,user_id,keys,id,created_at),
      update(endpoint,keys),delete on public.push_subscriptions to authenticated;

create or replace function public.unsubscribe_push(endpoint_value text)
returns void language sql security definer set search_path=public as $$
  delete from public.push_subscriptions
  where user_id=auth.uid() and endpoint=endpoint_value;
$$;
revoke all on function public.unsubscribe_push(text) from public,anon;
grant execute on function public.unsubscribe_push(text) to authenticated;

create table if not exists public.push_dispatch_log(
  id uuid primary key default gen_random_uuid(),
  endpoint text not null,
  status text not null check(status in('sent','failed','gone')),
  error_code text,
  created_at timestamptz not null default now()
);
alter table public.push_dispatch_log enable row level security;
revoke all on public.push_dispatch_log from anon,authenticated;
