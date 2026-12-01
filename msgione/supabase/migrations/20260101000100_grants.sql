-- Newer Supabase projects do not auto-grant table access to the API roles.
-- RLS (see init migration) still decides which rows each user can touch.
grant usage on schema public to authenticated;
do $$ declare t text; begin
 for t in select tablename from pg_tables where schemaname='public' and tablename<>'admins' loop
  execute format('grant select,insert,update,delete on public.%I to authenticated',t);
 end loop; end $$;
grant usage,select on all sequences in schema public to authenticated;
-- 'admins' stays ungranted on purpose: it is only readable through is_admin().
