/* MSGI One – Stage 5: community and messaging. */
const CD={ready:false,busy:false,posts:[],comments:{},reactions:{},saved:new Set(),profiles:{},attachments:{}};
const IX={ready:false,busy:false,convs:[],messages:{},current:null,presence:{}};
let stage5Presence=null;
let stage5MessageChannel=null;
let stage5ConnectionChannel=null;
let stage5RealtimeUser=null;
let stage5RealtimeBusy=false;
let stage5RealtimeConnected=false;
let stage5SessionGeneration=0;
const _R_STAGE5=R;

R=function(){
  if(S.v==="app"&&S.role==="alumni"){
    if(!stage5MessageChannel&&!stage5RealtimeBusy)setupStage5Realtime().catch(e=>toast(errMsg(e)));
    if(S.pg==="community"&&!CD.ready&&!CD.busy)loadCommunity();
    if(S.pg==="inbox"&&!IX.ready&&!IX.busy)loadInbox();
  }
  _R_STAGE5();
};

async function dirProfiles(ids){
  if(!ids.length)return{};
  const r=await sb.from("directory").select("id,full_name,organisation,designation").in("id",ids);
  if(r.error)throw r.error;
  const m={};
  (r.data||[]).forEach(p=>m[p.id]=p);
  return m;
}

async function loadCommunity(){
  CD.busy=true;
  const generation=stage5SessionGeneration;
  try{
    const u=await currentUser();
    if(!u)throw new Error("Please sign in again");
    const [posts,save] = await Promise.all([
      sb.from("posts").select("*").eq("status","published").order("created_at",{ascending:false}).limit(100),
      sb.from("saved_items").select("ref_id").eq("kind","post").eq("user_id",u.id)
    ]);
    if(posts.error)throw posts.error;if(save.error)throw save.error;
    if(generation!==stage5SessionGeneration)return;
    CD.posts=posts.data||[];CD.saved=new Set((save.data||[]).map(x=>x.ref_id));
    CD.attachments={};
    const attachmentPaths=[...new Set(CD.posts.flatMap(p=>p.attachment_paths||[]))];
    if(attachmentPaths.length){
      const signed=await sb.storage.from("post-attachments").createSignedUrls(attachmentPaths,3600);
      if(signed.error)throw signed.error;
      if(generation!==stage5SessionGeneration)return;
      (signed.data||[]).forEach((item,i)=>{
        if(item.signedUrl)CD.attachments[attachmentPaths[i]]=item.signedUrl;
      });
    }
    const ids=[...new Set(CD.posts.map(p=>p.author_id))];
    CD.profiles=await dirProfiles(ids);
    if(generation!==stage5SessionGeneration)return;
    const postIds=CD.posts.map(p=>p.id);
    CD.comments={};CD.reactions={};
    if(postIds.length){
      const [comments,reactions]=await Promise.all([
        sb.from("comments").select("*").in("post_id",postIds).eq("status","published").order("created_at"),
        sb.from("reactions").select("post_id,user_id,kind").in("post_id",postIds)
      ]);
      if(comments.error)throw comments.error;if(reactions.error)throw reactions.error;
      if(generation!==stage5SessionGeneration)return;
      (comments.data||[]).forEach(c=>{
        (CD.comments[c.post_id]||(CD.comments[c.post_id]=[])).push(c);
      });
      (reactions.data||[]).forEach(r=>{
        (CD.reactions[r.post_id]||(CD.reactions[r.post_id]={like:[],celebrate:[],insightful:[]}))[r.kind].push(r.user_id);
      });
      const commentIds=[...new Set((comments.data||[]).map(c=>c.author_id))];
      const allIds=[...new Set([...ids,...commentIds])];
      CD.profiles={...CD.profiles,...await dirProfiles(allIds)};
    }
  }catch(e){if(generation===stage5SessionGeneration){toast(errMsg(e));CD.posts=[];}}
  finally{if(generation===stage5SessionGeneration){CD.ready=true;CD.busy=false;_R_STAGE5();}}
}

const CATS5=["All","Alumni discussions","Career advice","Mentorship","Professional achievements","Industry updates","General discussions"];

function refreshCommunity(){CD.ready=false;CD.busy=false;R();}

async function uploadPostAttachments(files){
  const u=await currentUser();
  const paths=[];
  for(const file of [...(files||[])].slice(0,4)){
    if(file.size>10*1024*1024)return toast("Each attachment must be 10 MB or smaller");
    if(!/^image\/(jpeg|png|webp)$|^application\/pdf$/.test(file.type))return toast("Attachments must be JPG, PNG, WebP or PDF");
    const path=`${u.id}/${Date.now()}-${file.name.replace(/[^\w.\-]/g,"_")}`;
    const r=await sb.storage.from("post-attachments").upload(path,file,{contentType:file.type});
    if(r.error)throw r.error;
    paths.push(path);
  }
  return paths;
}

async function addPostAttachmentUrls(paths){
  if(!paths.length)return[];
  const r=await sb.storage.from("post-attachments").createSignedUrls(paths,3600);
  if(r.error)throw r.error;
  return (r.data||[]).map(x=>x.signedUrl).filter(Boolean);
}

function newPostStage5(){
  modal(`<h3>Create a post</h3><textarea id="spx" rows="4" maxlength="5000" placeholder="Share with fellow alumni"></textarea><label>Topic</label><select id="spc">${CATS5.slice(1).map(c=>`<option>${esc(c)}</option>`).join("")}</select><label>Attachments (up to 4)</label><input id="spf" type="file" multiple accept=".jpg,.jpeg,.png,.webp,.pdf"><br><br><button class="btn" onclick="createPostStage5()">Publish</button>`);
}
function newPost(){newPostStage5();}

function createPostStage5(){guard(async()=>{
  const body=$("#spx").value.trim();if(!body)return toast("Write something first");
  const u=await currentUser();
  const paths=await uploadPostAttachments($("#spf").files);
  const r=await sb.from("posts").insert({author_id:u.id,category:$("#spc").value,body,attachment_paths:paths}).select().single();
  if(r.error)return toast(r.error.message);
  closeM();toast("Published");refreshCommunity();
})}

function editPostStage5(id){
  const p=CD.posts.find(x=>x.id===id);if(!p)return;
  modal(`<h3>Edit post</h3><textarea id="sepx" rows="4" maxlength="5000">${esc(p.body)}</textarea><label>Topic</label><select id="sepc">${CATS5.slice(1).map(c=>`<option ${p.category===c?"selected":""}>${esc(c)}</option>`).join("")}</select><br><br><button class="btn" onclick="savePostStage5('${id}')">Save</button>`);
}
function savePostStage5(id){guard(async()=>{
  const body=$("#sepx").value.trim();if(!body)return toast("Write something first");
  const r=await sb.from("posts").update({body,category:$("#sepc").value}).eq("id",id);
  if(r.error)return toast(r.error.message);
  closeM();toast("Post updated");refreshCommunity();
})}
function deletePostStage5(id){guard(async()=>{
  if(!confirm("Delete this post?"))return;
  const p=CD.posts.find(x=>x.id===id);
  const r=await sb.from("posts").delete().eq("id",id);
  if(r.error)return toast(r.error.message);
  if(p?.attachment_paths?.length){
    const removed=await sb.storage.from("post-attachments").remove(p.attachment_paths);
    if(removed.error)toast("Post deleted, but attachment cleanup failed");
  }
  toast("Post deleted");refreshCommunity();
})}
function reactPostStage5(id,kind){guard(async()=>{
  const u=await currentUser();const mine=(CD.reactions[id]?.[kind]||[]);
  const r=mine.includes(u.id)
    ?await sb.from("reactions").delete().eq("post_id",id).eq("user_id",u.id).eq("kind",kind)
    :await sb.from("reactions").insert({post_id:id,user_id:u.id,kind});
  if(r.error)return toast(r.error.message);refreshCommunity();
})}
function toggleSavedStage5(id){guard(async()=>{
  const u=await currentUser();
  const r=CD.saved.has(id)
    ?await sb.from("saved_items").delete().eq("user_id",u.id).eq("kind","post").eq("ref_id",id)
    :await sb.from("saved_items").insert({user_id:u.id,kind:"post",ref_id:id});
  if(r.error)return toast(r.error.message);toast(CD.saved.has(id)?"Removed from saved":"Saved");refreshCommunity();
})}
function sharePostStage5(id){
  const url=location.origin+location.pathname+"#post="+encodeURIComponent(id);
  if(navigator.clipboard)navigator.clipboard.writeText(url).then(()=>toast("Link copied")).catch(()=>toast(url));
  else toast(url);
}
function reportPostStage5(id){guard(async()=>{
  const why=prompt("Why are you reporting this post?");
  if(!why||!why.trim())return;
  const r=await sb.rpc("report_content",{t:"post",tid:id,why:why.trim()});
  if(r.error)return toast(r.error.message);
  toast("Report submitted");
})}
function discussStage5(id){guard(async()=>{
  if(!CD.comments[id])CD.comments[id]=[];
  const p=CD.posts.find(x=>x.id===id);if(!p)return;
  const comments=(CD.comments[id]||[]);
  const tree=(parentId,depth=0)=>comments.filter(c=>c.parent_id===parentId).map(c=>commentHtml(c,depth)+tree(c.id,depth+1)).join("");
  function commentHtml(c,depth=0){const p=CD.profiles[c.author_id];return `<div class="card off" style="margin:8px 0 8px ${depth*24}px"><b>${esc(p?.full_name||"Alumnus")}</b><div class="sm">${esc(c.body)}</div><button class="lk" onclick="discussReplyStage5('${id}','${c.id}')">Reply</button></div>`}
  modal(`<h3>Discussion</h3><p class="mut">${esc(p.body)}</p><div>${tree(null)||"<p class='mut sm'>No replies yet.</p>"}</div><textarea id="scomment" rows="2" maxlength="2000" placeholder="Add a thoughtful reply"></textarea><br><br><button class="btn" onclick="addCommentStage5('${id}')">Reply</button>`);
})}
function discussReplyStage5(postId,parentId){
  const c=(CD.comments[postId]||[]).find(x=>x.id===parentId);
  if(!c)return;
  modal(`<h3>Reply</h3><p class="mut">${esc(c.body)}</p><textarea id="scomment" rows="2" maxlength="2000" placeholder="Write a reply"></textarea><br><br><button class="btn" onclick="addCommentStage5('${postId}','${parentId}')">Reply</button>`);
}
function addCommentStage5(id,parentId){guard(async()=>{
  const body=$("#scomment").value.trim();if(!body)return toast("Write a reply first");
  const u=await currentUser();
  const r=await sb.from("comments").insert({post_id:id,parent_id:parentId||null,author_id:u.id,body});
  if(r.error)return toast(r.error.message);
  closeM();toast("Reply posted");refreshCommunity();
})}
function postCardStage5(p){
  const profile=CD.profiles[p.author_id];
  const comments=CD.comments[p.id]||[];
  const rx=CD.reactions[p.id]||{};
  const mine=CD.saved.has(p.id);
  const attachments=(p.attachment_paths||[]).map(path=>CD.attachments[path]?`<a class="lk" href="${esc(CD.attachments[path])}" target="_blank" rel="noopener">Attachment</a>`:"").join(" ");
  return `<div class="card"><div class="row">${avs(profile?.full_name||"Alumnus")}<div style="flex:1"><b>${esc(profile?.full_name||"Alumnus")}</b><div class="sm mut">${esc(new Date(p.created_at).toLocaleString())}</div></div>${p.author_id===ME.id?`<button class="lk" onclick="editPostStage5('${p.id}')">Edit</button><button class="lk" onclick="deletePostStage5('${p.id}')">Delete</button>`:`<button class="lk" onclick="reportPostStage5('${p.id}')">Report</button>`}</div><p>${esc(p.body)}</p><span class="pill">${esc(p.category)}</span>${attachments?`<div class="row wr" style="margin-top:8px">${attachments}</div>`:""}<div class="row wr" style="margin-top:10px"><button class="lk" onclick="reactPostStage5('${p.id}','like')">♡ ${(rx.like||[]).length}</button><button class="lk" onclick="reactPostStage5('${p.id}','celebrate')">Celebrate ${(rx.celebrate||[]).length}</button><button class="lk" onclick="reactPostStage5('${p.id}','insightful')">Insightful ${(rx.insightful||[]).length}</button><button class="lk" onclick="discussStage5('${p.id}')">💬 ${comments.length}</button><button class="lk" onclick="sharePostStage5('${p.id}')">Share</button><button class="lk" onclick="toggleSavedStage5('${p.id}')">${mine?"Saved":"Save"}</button></div></div>`;
}
P.community=function(){
  if(!CD.ready)return pg("Community","An alumni-only space for discussion")+`<div class="card mut">Loading community…</div>`;
  const cat=S.cat||"All";
  const posts=CD.posts.filter(p=>cat==="All"||p.category===cat);
  return pg("Community","An alumni-only space for discussion",`<button class="btn" onclick="newPostStage5()">＋ Create post</button>`)+`<div class="tabs">${CATS5.map(c=>`<button class="${cat===c?"on":""}" onclick="set({cat:'${c}'})">${esc(c)}</button>`).join("")}</div><div class="g g2"><div class="g" style="align-content:start">${posts.map(postCardStage5).join("")||`<div class="card mut">No posts in this category yet.</div>`}</div><div class="g" style="align-content:start"><div class="card"><h3>Saved posts</h3><button class="lk" onclick="set({pg:'community',cat:'All'})">${CD.saved.size} saved posts</button></div><div class="card"><h3>Guidelines</h3><p class="sm mut">Be constructive. Respect privacy. No unsolicited promotion.</p></div></div></div>`;
}

async function loadInbox(){
  IX.busy=true;
  const generation=stage5SessionGeneration;
  try{
    const u=await currentUser();
    if(!u)throw new Error("Please sign in again");
    const memberships=await sb.from("conversation_members").select("conversation_id,last_read_at").eq("user_id",u.id).order("last_read_at",{ascending:false});
    if(memberships.error)throw memberships.error;
    const ids=(memberships.data||[]).map(x=>x.conversation_id);
    if(generation!==stage5SessionGeneration)return;
    IX.convs=[];IX.messages={};
    if(ids.length){
      const [allMembers,msgs]=await Promise.all([
        sb.from("conversation_members").select("conversation_id,user_id,last_read_at").in("conversation_id",ids),
        sb.from("messages").select("*").in("conversation_id",ids).order("created_at",{ascending:false}).limit(500)
      ]);
      if(allMembers.error)throw allMembers.error;if(msgs.error)throw msgs.error;
      if(generation!==stage5SessionGeneration)return;
      const otherIds=[...new Set((allMembers.data||[]).map(m=>m.user_id).filter(id=>id!==u.id))];
      IX.profiles=await dirProfiles(otherIds);
      if(generation!==stage5SessionGeneration)return;
      (msgs.data||[]).forEach(m=>(IX.messages[m.conversation_id]||(IX.messages[m.conversation_id]=[])).push(m));
      Object.values(IX.messages).forEach(messages=>messages.reverse());
      IX.convs=(memberships.data||[]).map(my=>{
        const members=(allMembers.data||[]).filter(m=>m.conversation_id===my.conversation_id);
        const other=members.find(m=>m.user_id!==u.id);
        const messages=IX.messages[my.conversation_id]||[];
        const latest=messages[messages.length-1];
        const unread=latest&&latest.sender_id!==u.id&&(!my.last_read_at||new Date(latest.created_at)>new Date(my.last_read_at));
        return {id:my.conversation_id,other_id:other?.user_id,last_read_at:my.last_read_at,latest,unread};
      }).sort((a,b)=>new Date(b.latest?.created_at||0)-new Date(a.latest?.created_at||0));
    }
  }catch(e){if(generation===stage5SessionGeneration){toast(errMsg(e));IX.convs=[];}}
  finally{if(generation===stage5SessionGeneration){IX.ready=true;IX.busy=false;_R_STAGE5();}}
}
function refreshInbox(){IX.ready=false;IX.busy=false;R();}

function openConversationStage5(id){IX.current=id;R();markReadStage5(id);}
async function markReadStage5(id){
  const u=await currentUser();
  const r=await sb.from("conversation_members").update({last_read_at:new Date().toISOString()}).eq("conversation_id",id).eq("user_id",u.id);
  if(r.error)toast(r.error.message);
}
function sendMessageStage5(){guard(async()=>{
  const input=$("#mi");if(!input)return;
  const body=input.value.trim();if(!body)return;
  if(body.length>4000)return toast("Message is too long");
  const u=await currentUser();
  const r=await sb.from("messages").insert({conversation_id:IX.current,sender_id:u.id,body});
  if(r.error)return toast(r.error.message);
  input.value="";await markReadStage5(IX.current);refreshInbox();
})}

async function startConversationStage5(id){
  await guard(async()=>{
    const r=await sb.rpc("start_conversation",{other:id});
    if(r.error)return toast(r.error.message);
    IX.ready=false;IX.current=r.data;await loadInbox();S.pg="inbox";R();
  });
}

function clearStage5Session(){
  stage5SessionGeneration++;
  CD.ready=false;CD.busy=false;CD.posts=[];CD.comments={};CD.reactions={};CD.saved.clear();CD.profiles={};CD.attachments={};
  IX.ready=false;IX.busy=false;IX.convs=[];IX.messages={};IX.current=null;IX.presence={};IX.profiles={};
  DD.ready=false;DD.busy=false;DD.rows=[];DD.conn={};DD.facets=null;
  MY.ready=false;MY.busy=false;MY.p=null;
}

async function setupStage5Realtime(){
  if(S.v!=="app"||S.role!=="alumni"||stage5RealtimeBusy)return;
  stage5RealtimeBusy=true;
  try{
    const u=await currentUser();if(!u)return;
    if(stage5RealtimeUser&&stage5RealtimeUser!==u.id)clearStage5Session();
    if(stage5RealtimeUser===u.id&&stage5MessageChannel)return;
    stage5RealtimeUser=u.id;
    stage5RealtimeConnected=false;
    for(const ch of [stage5Presence,stage5MessageChannel,stage5ConnectionChannel])if(ch)await sb.removeChannel(ch);
    stage5Presence=sb.channel("msgi-presence",{config:{presence:{key:u.id}}});
    stage5Presence.on("presence",{event:"sync"},()=>{IX.presence=stage5Presence.presenceState();_R_STAGE5();});
    stage5Presence.subscribe(async status=>{
      if(status==="SUBSCRIBED"){
        const active=await currentUser();
        if(active?.id===u.id)await stage5Presence.track({user_id:u.id,online_at:new Date().toISOString()});
      }
    });
    stage5MessageChannel=sb.channel(`msgi-messages-${u.id}`)
      .on("postgres_changes",{event:"INSERT",schema:"public",table:"messages"},()=>{if(S.pg==="inbox"){IX.ready=false;R()}})
      .on("postgres_changes",{event:"UPDATE",schema:"public",table:"conversation_members"},()=>{if(S.pg==="inbox"){IX.ready=false;R()}});
    stage5MessageChannel.subscribe(status=>{
      if(status==="SUBSCRIBED"){
        if(stage5RealtimeConnected&&S.pg==="inbox"){IX.ready=false;R();}
        stage5RealtimeConnected=true;
      }
    });
    stage5ConnectionChannel=sb.channel(`msgi-connections-${u.id}`)
      .on("postgres_changes",{event:"INSERT",schema:"public",table:"connections",filter:`requester_id=eq.${u.id}`},connectionChangedStage5)
      .on("postgres_changes",{event:"INSERT",schema:"public",table:"connections",filter:`addressee_id=eq.${u.id}`},connectionChangedStage5)
      .on("postgres_changes",{event:"UPDATE",schema:"public",table:"connections",filter:`requester_id=eq.${u.id}`},connectionChangedStage5)
      .on("postgres_changes",{event:"UPDATE",schema:"public",table:"connections",filter:`addressee_id=eq.${u.id}`},connectionChangedStage5)
      .subscribe();
  }finally{stage5RealtimeBusy=false;}
}

function connectionChangedStage5(){
  DD.ready=false;
  if(S.pg==="people")R();
}

function resetStage5Realtime(){
  for(const ch of [stage5Presence,stage5MessageChannel,stage5ConnectionChannel])if(ch)sb.removeChannel(ch);
  stage5Presence=null;stage5MessageChannel=null;stage5ConnectionChannel=null;stage5RealtimeUser=null;
  stage5RealtimeConnected=false;
  clearStage5Session();
}

P.inbox=function(){
  if(!IX.ready)return pg("Inbox","Messages with connected alumni")+`<div class="card mut">Loading conversations…</div>`;
  const active=IX.convs.find(c=>c.id===IX.current);
  return pg("Inbox","Messages with connected alumni")+`<div class="cv ${active?"sel":""}"><div class="card cl">${IX.convs.length?"":'<p class="mut sm">No conversations yet.</p>'}${IX.convs.map(c=>{
    const p=IX.profiles?.[c.other_id];const latest=c.latest?.body||"";
    return `<div class="row" style="padding:10px 0;cursor:pointer" onclick="openConversationStage5('${c.id}')">${avs(p?.full_name||"Alumnus")}<div style="flex:1"><b>${esc(p?.full_name||"Alumnus")}</b><div class="sm mut">${esc(latest)}</div></div>${c.unread?'<span class="pill o">New</span>':""}</div>`;
  }).join("")}</div><div class="card cc">${active?(()=>{
    const p=IX.profiles?.[active.other_id];
    const online=Object.values(IX.presence||{}).some(rows=>rows.some(r=>r.user_id===active.other_id));
    return `<button class="lk" onclick="IX.current=null;R()">← Back</button><b>${esc(p?.full_name||"Alumnus")}</b> <span class="pill ${online?"ok":"w"}">${online?"Online":"Offline"}</span><div style="min-height:160px">${(IX.messages[active.id]||[]).map((x,i)=>{
      const mine=x.sender_id===ME.id;
      return `<p class="card" style="margin:8px 0;${mine?"text-align:right":""}">${esc(x.body)}</p>`;
    }).join("")||'<p class="mut sm">No messages yet.</p>'}</div><div class="row"><input id="mi" maxlength="4000" placeholder="Write a message"><button class="btn" onclick="sendMessageStage5()">Send</button></div>`;
  })():`<p class="mut">Select a conversation.</p>`}</div></div>`;
};

sb.auth.onAuthStateChange(ev=>{
  if(ev==="SIGNED_IN"||ev==="TOKEN_REFRESHED")setTimeout(()=>setupStage5Realtime().catch(e=>toast(errMsg(e))),0);
  if(ev==="SIGNED_OUT")resetStage5Realtime();
});
window.addEventListener("focus",()=>{
  if(S.v==="app"&&S.role==="alumni"&&S.pg==="people"){DD.ready=false;R();}
});
