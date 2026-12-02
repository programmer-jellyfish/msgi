create function pg_temp.as_(u uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub',u::text,false);
  reset role;
  set role authenticated;
end$$;

create function pg_temp.fails(q text) returns boolean language plpgsql as $$
begin execute q; return false; exception when others then return true; end$$;

create function pg_temp.n(q text) returns bigint language plpgsql as $$
declare c bigint; begin execute q into c; return c; end$$;

do $$
declare
  al uuid:=gen_random_uuid();
  bo uuid:=gen_random_uuid();
  ca uuid:=gen_random_uuid();
  ad uuid:=gen_random_uuid();
  pid uuid;
  pid2 uuid;
  cm uuid;
  cid uuid;
begin
  insert into auth.users(id,email) values
    (al,'stage5-alice@x.com'),(bo,'stage5-bob@x.com'),
    (ca,'stage5-carol@x.com'),(ad,'stage5-admin@x.com');
  insert into public.admins(user_id) values(ad);
  insert into public.registrations(user_id,registration_number,department,joining_year,graduation_year,status) values
    (al,'STAGE5-ALICE','CS',2014,2018,'verified'),
    (bo,'STAGE5-BOB','CS',2014,2018,'verified'),
    (ca,'STAGE5-CAROL','CS',2014,2018,'pending');

  perform pg_temp.as_(al);
  insert into public.posts(author_id,category,body) values(al,'Career advice','Stage 5 post') returning id into pid;
  insert into public.comments(post_id,author_id,body) values(pid,al,'Stage 5 comment') returning id into cm;
  insert into public.reactions(post_id,user_id,kind) values(pid,al,'like');

  perform pg_temp.as_(bo);
  assert pg_temp.n('select count(*) from public.posts')=1,'verified peer cannot see community post';
  assert pg_temp.n(format('select count(*) from public.comments where post_id=%L',pid))=1,'verified peer cannot see comment';
  insert into public.posts(author_id,category,body) values(bo,'Career advice','Second post') returning id into pid2;
  assert pg_temp.fails(format($q$insert into public.comments(post_id,parent_id,author_id,body) values(%L,%L,auth.uid(),'cross-post reply')$q$,pid2,cm)),'reply can attach to a comment on a different post';
  insert into public.saved_items(user_id,kind,ref_id) values(bo,'post',pid);

  perform pg_temp.as_(ca);
  assert pg_temp.n('select count(*) from public.posts')=0,'pending user sees community posts';
  assert pg_temp.n('select count(*) from public.comments')=0,'pending user sees comments';
  assert pg_temp.fails(format($q$insert into public.saved_items(user_id,kind,ref_id) values(auth.uid(),'post',%L)$q$,pid)),'pending user can save post';

  perform pg_temp.as_(al);
  insert into public.connections(requester_id,addressee_id,status) values(al,bo,'pending');
  assert pg_temp.n(format($q$with changed as(update public.connections set status='accepted' where requester_id=%L and addressee_id=%L returning 1) select count(*) from changed$q$,al,bo))=0,'requester can accept their own request';
  perform pg_temp.as_(bo);
  update public.connections set status='accepted' where requester_id=al and addressee_id=bo;
  assert pg_temp.n('select count(*) from public.connections where status=''accepted''')=1,'recipient could not accept request';
  select public.start_conversation(al) into cid;
  insert into public.messages(conversation_id,sender_id,body) values(cid,bo,'stage5 private message');
  update public.conversation_members set last_read_at=now() where conversation_id=cid and user_id=bo;

  perform pg_temp.as_(al);
  assert pg_temp.n(format('select count(*) from public.messages where conversation_id=%L',cid))=1,'participant cannot read message';
  perform pg_temp.as_(ca);
  assert pg_temp.n('select count(*) from public.messages')=0,'outsider reads messages';
  assert pg_temp.n('select count(*) from public.conversations')=0,'outsider sees conversations';

  perform pg_temp.as_(ad);
  assert pg_temp.n('select count(*) from public.messages')=0,'admin reads messages';
  assert pg_temp.n('select count(*) from public.conversations')=0,'admin sees conversations';
  assert pg_temp.n('select count(*) from public.saved_items')=0,'admin sees saved items';
  assert pg_temp.n(format('select count(*) from public.reports where target_id=%L',pid))=0,'admin bypasses report snapshot';

  raise notice 'STAGE 5 PRIVACY TESTS PASSED';
end$$;
