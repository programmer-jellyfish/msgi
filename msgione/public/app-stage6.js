/* MSGI One – Stage 6: chapters, events, mentorship, opportunities and notifications. */
const S6={
  chapters:{ready:false,busy:false,attempted:false,rows:[],members:[],memberCounts:{},error:""},
  events:{ready:false,busy:false,attempted:false,rows:[],registered:new Set(),error:""},
  mentors:{ready:false,busy:false,attempted:false,rows:[],requests:[],profiles:{},mine:null,error:""},
  opportunities:{ready:false,busy:false,attempted:false,rows:[],interests:new Set(),saved:new Set(),error:""},
  contributions:{ready:false,busy:false,attempted:false,rows:[],error:""},
  notifications:{ready:false,busy:false,attempted:false,rows:[],prefs:{},unreadCount:0,error:""},
  news:{ready:false,busy:false,attempted:false,rows:[],saved:new Set(),error:""},
  admin:{}
};
let stage6User=null,stage6NotificationChannel=null,stage6RealtimeBusy=false,stage6DetailSequence=0;
const _R_STAGE6=R;

function resetStage6State(){
  for(const key of ["chapters","events","mentors","opportunities","contributions","notifications","news"]){
    const state=S6[key];
    state.ready=false;state.busy=false;state.attempted=false;state.error="";
  }
  S6.chapters.rows=[];S6.chapters.members=[];S6.chapters.memberCounts={};
  S6.events.rows=[];S6.events.registered=new Set();
  S6.mentors.rows=[];S6.mentors.requests=[];S6.mentors.profiles={};S6.mentors.mine=null;
  S6.opportunities.rows=[];S6.opportunities.interests=new Set();S6.opportunities.saved=new Set();
  S6.contributions.rows=[];S6.notifications.rows=[];S6.notifications.prefs={};S6.notifications.unreadCount=0;
  S6.news.rows=[];S6.news.saved=new Set();
  S6.activeChapter=null;S6.chapterCategory="All";
  S6.admin={};
}

function loadStage6(key,loader){
  const state=S6[key];
  if(!state||state.ready||state.busy||state.attempted)return;
  state.busy=true;state.attempted=true;state.error="";
  Promise.resolve().then(loader).then(()=>{state.ready=true}).catch(error=>{
    state.error=errMsg(error);toast(state.error);
  }).finally(()=>{state.busy=false;R()});
}
function refreshStage6(key){
  const state=S6[key];if(!state)return;
  state.ready=false;state.busy=false;state.attempted=false;state.error="";
  R();
}
function stage6Status(key,title){
  const state=S6[key];
  if(state.error)return `<div class="card">${esc(state.error)} <button class="lk" onclick="refreshStage6('${key}')">Retry</button></div>`;
  return `<div class="card mut">${state.busy?"Loading "+esc(title)+"…":"Loading "+esc(title)+"…"}</div>`;
}
function checkResult6(result){
  if(result.error)throw result.error;
  return result.data;
}
function dateText6(value){
  if(!value)return "Not specified";
  const date=new Date(value);
  return Number.isNaN(date.getTime())?"Not specified":date.toLocaleString();
}
function dateInput6(value){
  if(!value)return "";
  const date=new Date(value);
  if(Number.isNaN(date.getTime()))return "";
  return new Date(date.getTime()-date.getTimezoneOffset()*60000).toISOString().slice(0,16);
}
function webUrl6(value){
  if(!value)return "";
  try{
    const url=new URL(value);
    return url.protocol==="https:"||url.protocol==="http:"?url.href:"";
  }catch{return ""}
}
function chapterName6(id){
  return S6.chapters.rows.find(ch=>ch.id===id)?.name||"Chapter";
}
function barsSafeStage6(rows,suffix=""){
  const max=Math.max(1,...rows.map(row=>Number(row[1])||0));
  return `<div>${rows.map(([label,value])=>{
    const count=Math.max(0,Number(value)||0);
    return `<div class="sm" style="margin-top:8px">${esc(label)} <b style="float:right">${count}${esc(suffix)}</b><div class="bar"><i style="width:${Math.min(100,count/max*100)}%"></i></div></div>`;
  }).join("")}</div>`;
}

R=function(){
  if(S.v==="app"&&S.role==="alumni"){
    const loads={
      chapters:()=>loadStage6("chapters",loadChaptersStage6),
      events:()=>loadStage6("events",loadEventsStage6),
      mentors:()=>loadStage6("mentors",loadMentorsStage6),
      jobs:()=>loadStage6("opportunities",loadOpportunitiesStage6),
      give:()=>loadStage6("contributions",loadContributionsStage6),
      notes:()=>loadStage6("notifications",loadNotificationsStage6),
      news:()=>loadStage6("news",loadNewsStage6)
    };
    loadStage6("notifications",loadNotificationsStage6);
    if(loads[S.pg])loads[S.pg]();
    setupStage6NotificationRealtime().catch(error=>toast(errMsg(error)));
  }
  if(S.v==="app"&&S.role==="admin"){
    const loaders={dash:"summary",anns:"announcements",evts:"events",opps:"opportunities",mod:"moderation",eng:"engagement"};
    if(loaders[S.pg])loadAdminStage6(loaders[S.pg]);
  }
  _R_STAGE6();
};

async function loadChaptersStage6(){
  const u=await currentUser();
  if(!u)throw new Error("Please sign in again");
  const [chapters,members,counts]=await Promise.all([
    sb.from("chapters").select("*").order("name").limit(500),
    sb.from("chapter_members").select("chapter_id").eq("user_id",u.id),
    sb.rpc("chapter_member_counts")
  ]);
  S6.chapters.rows=checkResult6(chapters)||[];
  S6.chapters.members=checkResult6(members)||[];
  S6.chapters.memberCounts=Object.fromEntries((checkResult6(counts)||[]).map(row=>[row.chapter_id,row.member_count]));
}
async function loadEventsStage6(){
  const u=await currentUser();
  if(!u)throw new Error("Please sign in again");
  const [events,registrations]=await Promise.all([
    sb.from("events").select("*").eq("status","published").order("starts_at"),
    sb.from("event_registrations").select("event_id").eq("user_id",u.id)
  ]);
  S6.events.rows=checkResult6(events)||[];
  S6.events.registered=new Set((checkResult6(registrations)||[]).map(row=>row.event_id));
}
async function loadMentorsStage6(){
  const u=await currentUser();
  if(!u)throw new Error("Please sign in again");
  const [mentors,requests,mine]=await Promise.all([
    sb.from("mentor_profiles").select("*").eq("active",true).order("user_id"),
    sb.from("mentorship_requests").select("*").or(`mentor_id.eq.${u.id},mentee_id.eq.${u.id}`).order("created_at",{ascending:false}),
    sb.from("mentor_profiles").select("*").eq("user_id",u.id).maybeSingle()
  ]);
  S6.mentors.rows=checkResult6(mentors)||[];
  S6.mentors.requests=checkResult6(requests)||[];
  S6.mentors.mine=checkResult6(mine);
  const ids=[...new Set([
    ...S6.mentors.rows.map(row=>row.user_id),
    ...S6.mentors.requests.flatMap(row=>[row.mentor_id,row.mentee_id])
  ])];
  S6.mentors.profiles=await dirProfiles(ids);
}
async function loadOpportunitiesStage6(){
  const u=await currentUser();
  if(!u)throw new Error("Please sign in again");
  const [opportunities,interests,saved]=await Promise.all([
    sb.from("opportunities").select("*").eq("status","published").order("created_at",{ascending:false}),
    sb.from("opportunity_interests").select("opportunity_id").eq("user_id",u.id),
    sb.from("saved_items").select("ref_id").eq("user_id",u.id).eq("kind","opportunity")
  ]);
  S6.opportunities.rows=checkResult6(opportunities)||[];
  S6.opportunities.interests=new Set((checkResult6(interests)||[]).map(row=>row.opportunity_id));
  S6.opportunities.saved=new Set((checkResult6(saved)||[]).map(row=>row.ref_id));
}
async function loadContributionsStage6(){
  const u=await currentUser();
  if(!u)throw new Error("Please sign in again");
  const rows=await sb.from("contributions").select("*").eq("user_id",u.id).order("created_at",{ascending:false});
  S6.contributions.rows=checkResult6(rows)||[];
}
async function loadNotificationsStage6(){
  const u=await currentUser();
  if(!u)throw new Error("Please sign in again");
  const [notifications,prefs,unread]=await Promise.all([
    sb.from("notifications").select("*").eq("user_id",u.id).order("created_at",{ascending:false}).limit(100),
    sb.from("user_preferences").select("notif_prefs").eq("user_id",u.id).single(),
    sb.from("notifications").select("id",{count:"exact",head:true}).eq("user_id",u.id).is("read_at",null)
  ]);
  S6.notifications.rows=checkResult6(notifications)||[];
  S6.notifications.prefs=checkResult6(prefs)?.notif_prefs||{};
  if(unread.error)throw unread.error;
  S6.notifications.unreadCount=unread.count||0;
}
async function loadNewsStage6(){
  const u=await currentUser();
  if(!u)throw new Error("Please sign in again");
  const [announcements,saved]=await Promise.all([
    sb.from("announcements").select("*").eq("status","published").order("publish_at",{ascending:false,nullsFirst:false}).order("created_at",{ascending:false}),
    sb.from("saved_items").select("ref_id").eq("user_id",u.id).eq("kind","announcement")
  ]);
  S6.news.rows=checkResult6(announcements)||[];
  S6.news.saved=new Set((checkResult6(saved)||[]).map(row=>row.ref_id));
}

async function setupStage6NotificationRealtime(){
  if(S.v!=="app"||S.role!=="alumni"||stage6RealtimeBusy)return;
  stage6RealtimeBusy=true;
  try{
    const u=await currentUser();if(!u)return;
    if(stage6User===u.id&&stage6NotificationChannel)return;
    if(stage6NotificationChannel)await sb.removeChannel(stage6NotificationChannel);
    stage6User=u.id;
    const changed=()=>{
      S6.notifications.ready=false;S6.notifications.attempted=false;
      if(S.pg==="notes")R();
      else refreshUnreadCountStage6().catch(error=>toast(errMsg(error)));
    };
    stage6NotificationChannel=sb.channel(`msgi-notifications-${u.id}`)
      .on("postgres_changes",{event:"INSERT",schema:"public",table:"notifications",filter:`user_id=eq.${u.id}`},changed)
      .on("postgres_changes",{event:"UPDATE",schema:"public",table:"notifications",filter:`user_id=eq.${u.id}`},changed)
      .subscribe();
  }finally{stage6RealtimeBusy=false}
}
function resetStage6Realtime(){
  if(stage6NotificationChannel)sb.removeChannel(stage6NotificationChannel);
  stage6NotificationChannel=null;stage6User=null;stage6RealtimeBusy=false;resetStage6State();
}
sb.auth.onAuthStateChange(event=>{
  if(event==="SIGNED_OUT")resetStage6Realtime();
});
function unreadNotificationsStage6(){
  return S6.notifications.unreadCount;
}
async function refreshUnreadCountStage6(){
  const u=await currentUser();if(!u)return;
  const result=await sb.from("notifications").select("id",{count:"exact",head:true}).eq("user_id",u.id).is("read_at",null);
  if(result.error)throw result.error;
  S6.notifications.unreadCount=result.count||0;
  const badge=$("#notification-count");
  if(badge)badge.textContent=String(S6.notifications.unreadCount);
}

async function joinChapterStage6(id){
  await guard(async()=>{
    const u=await currentUser();
    const result=await sb.from("chapter_members").insert({chapter_id:id,user_id:u.id}).select("chapter_id").maybeSingle();
    if(result.error)throw result.error;
    if(!result.data)throw new Error("Could not join this chapter. Refresh and try again.");
    toast("You joined "+chapterName6(id));
    refreshStage6("chapters");
  });
}
async function leaveChapterStage6(id){
  await guard(async()=>{
    const u=await currentUser();
    const result=await sb.from("chapter_members").delete().eq("chapter_id",id).eq("user_id",u.id).select("chapter_id").maybeSingle();
    if(result.error)throw result.error;
    if(!result.data)throw new Error("Membership was not found. Refresh and try again.");
    toast("You left the chapter");
    refreshStage6("chapters");
  });
}
function createChapterStage6(){
  modal(`<h3>Propose a chapter</h3><label>Name</label><input id="s6_ch_name" maxlength="80"><label>Type</label><select id="s6_ch_category"><option>Local</option><option>Academic</option><option>Interest</option></select><label>Description</label><textarea id="s6_ch_description" maxlength="1000" rows="3"></textarea><p class="sm mut">The alumni office reviews proposed chapters before they appear.</p><button class="btn" onclick="submitChapterStage6()">Submit proposal</button>`);
}
function submitChapterStage6(){guard(async()=>{
  const name=$("#s6_ch_name").value.trim(),description=$("#s6_ch_description").value.trim();
  if(name.length<3)return toast("Chapter names must be at least 3 characters");
  const u=await currentUser();
  const result=await sb.from("chapters").insert({name,category:$("#s6_ch_category").value,description:description||null,created_by:u.id,status:"pending"}).select("id").single();
  if(result.error)throw result.error;
  closeM();toast("Chapter proposal submitted for review");refreshStage6("chapters");
})}
async function openChapterStage6(id){
  const sequence=++stage6DetailSequence;
  const isMember=S6.chapters.members.some(row=>row.chapter_id===id);
  modal(`<h3>${esc(chapterName6(id))}</h3><p class="mut">Loading chapter…</p>`);
  try{
    const [chapter,members,resources,posts]=await Promise.all([
      sb.from("chapters").select("*").eq("id",id).single(),
      isMember?sb.from("chapter_members").select("user_id,role,joined_at").eq("chapter_id",id).order("joined_at").limit(100):Promise.resolve({data:[],error:null}),
      isMember?sb.from("chapter_resources").select("id,title,file_path,created_at").eq("chapter_id",id).order("created_at",{ascending:false}).limit(100):Promise.resolve({data:[],error:null}),
      isMember?sb.from("posts").select("id,body,category,author_id,created_at").eq("chapter_id",id).eq("status","published").order("created_at",{ascending:false}).limit(20):Promise.resolve({data:[],error:null})
    ]);
    const ch=checkResult6(chapter),memberRows=checkResult6(members)||[],resourceRows=checkResult6(resources)||[],postRows=checkResult6(posts)||[];
    if(sequence!==stage6DetailSequence||!$("#mb").classList.contains("on")||!$("#md").textContent.includes("Loading chapter"))return;
    const profiles=await dirProfiles([...new Set([...memberRows.map(row=>row.user_id),...postRows.map(row=>row.author_id)])]);
    const links=await Promise.all(resourceRows.map(async resource=>{
      const signed=await sb.storage.from("chapter-resources").createSignedUrl(resource.file_path,3600);
      if(signed.error)throw signed.error;
      return {...resource,url:signed.data?.signedUrl};
    }));
    if(sequence!==stage6DetailSequence||!$("#mb").classList.contains("on")||!$("#md").textContent.includes("Loading chapter"))return;
    const memberCount=S6.chapters.memberCounts[id]||0;
    const memberList=isMember?memberRows.map(row=>`<div class="row">${avs(profiles[row.user_id]?.full_name||"Alumnus")}<span>${esc(profiles[row.user_id]?.full_name||"Alumnus")}</span></div>`).join("")||`<p class="mut sm">No members yet.</p>`:`<p class="mut sm">Join this chapter to see its member list and resources.</p>`;
    const discussionList=isMember?postRows.map(row=>`<div class="card off" style="margin:8px 0"><b>${esc(profiles[row.author_id]?.full_name||"Alumnus")}</b><div class="sm mut">${esc(dateText6(row.created_at))}</div><p>${esc(row.body)}</p></div>`).join("")||`<p class="mut sm">No chapter discussions yet.</p>`:`<p class="mut sm">Join this chapter to see its discussions.</p>`;
    const resourceList=isMember?links.map(row=>row.url?`<div class="row bt"><span>${esc(row.title)}</span><a class="lk" href="${esc(row.url)}" target="_blank" rel="noopener">Open resource</a></div>`:"").join("")||`<p class="mut sm">No resources shared yet.</p>`:`<p class="mut sm">Join this chapter to see its resources.</p>`;
    modal(`<h3>${esc(ch.name)}</h3><span class="pill">${esc(ch.category)}</span><p>${esc(ch.description||"")}</p><h3 style="margin-top:14px">Members (${memberCount})</h3><div class="g">${memberList}</div><h3 style="margin-top:14px">Discussions</h3>${discussionList}<h3 style="margin-top:14px">Resources</h3>${resourceList}<div class="row wr" style="margin-top:14px">${isMember?`<button class="btn" onclick="closeM();S6.activeChapter='${ch.id}';set({pg:'community',cat:'All'})">Open chapter discussions</button><button class="btn s" onclick="closeM();newChapterPostStage6('${ch.id}')">Start a discussion</button>`:`<button class="btn" onclick="closeM();joinChapterStage6('${ch.id}')">Join this chapter</button>`}</div>`);
  }catch(error){if(sequence===stage6DetailSequence){modal(`<h3>Chapter</h3><p class="mut">${esc(errMsg(error))}</p><button class="lk" onclick="closeM()">Close</button>`)}}
}

P.chapters=function(){
  const state=S6.chapters;
  if(!state.ready)return pg("Chapters","Smaller communities by place, academics and interest",`<button class="btn" onclick="createChapterStage6()">＋ Propose a chapter</button>`)+stage6Status("chapters","chapters");
  const category=S6.chapterCategory||"All";
  const rows=state.rows.filter(row=>row.status==="approved"&&(category==="All"||row.category===category));
  const mine=state.members.map(row=>row.chapter_id);
  const categories=["All","Local","Academic","Interest"];
  return pg("Chapters","Smaller communities by place, academics and interest",`<button class="btn" onclick="createChapterStage6()">＋ Propose a chapter</button>`)+
    `<div class="tabs">${categories.map(item=>`<button class="${category===item?"on":""}" onclick="S6.chapterCategory='${item}';R()">${item}</button>`).join("")}</div>
    ${state.rows.some(row=>row.created_by===ME.id&&row.status!=="approved")?`<div class="card" style="margin-bottom:14px"><b>Your proposals</b>${state.rows.filter(row=>row.created_by===ME.id&&row.status!=="approved").map(row=>`<div class="row bt" style="padding-top:8px"><span>${esc(row.name)}</span><span class="pill ${row.status==="rejected"?"b":"w"}">${esc(row.status)}</span></div>`).join("")}</div>`:""}
    <div class="g g3">${rows.map(ch=>{
      const joined=mine.includes(ch.id),count=state.memberCounts[ch.id]||0;
      return `<div class="card"><span class="pill">${esc(ch.category)}</span><h3 style="margin:8px 0">${esc(ch.name)}</h3><p class="sm mut">${esc(ch.description||"")}</p><div class="row bt"><span class="sm">${count} members</span><button class="btn sm ${joined?"s":""}" onclick="${joined?`leaveChapterStage6('${ch.id}')`:`joinChapterStage6('${ch.id}')`}">${joined?"Leave":"Join"}</button></div><div class="row wr" style="margin-top:8px"><button class="lk" onclick="openChapterStage6('${ch.id}')">Open chapter →</button>${joined?`<button class="lk" onclick="uploadChapterResourceStage7('${ch.id}')">Upload resource</button>`:""}</div></div>`;
    }).join("")||`<div class="card mut">No approved chapters found.</div>`}</div>`;
};

function newChapterPostStage6(chapterId){
  modal(`<h3>Start a chapter discussion</h3><textarea id="s6_post_body" rows="4" maxlength="5000" placeholder="Share with chapter members"></textarea><label>Topic</label><select id="s6_post_category">${CATS5.slice(1).map(category=>`<option>${esc(category)}</option>`).join("")}</select><br><br><button class="btn" onclick="submitChapterPostStage6('${chapterId}')">Publish</button>`);
}
function submitChapterPostStage6(chapterId){guard(async()=>{
  const body=$("#s6_post_body").value.trim();if(!body)return toast("Write something first");
  const u=await currentUser();
  const result=await sb.from("posts").insert({author_id:u.id,chapter_id:chapterId,category:$("#s6_post_category").value,body,status:"published"}).select("id").single();
  if(result.error)throw result.error;
  closeM();S6.activeChapter=chapterId;S.pg="community";CD.ready=false;CD.busy=false;R();toast("Discussion published");
})}
const _P_COMMUNITY_STAGE6=P.community;
P.community=function(){
  if(!CD.ready)return _P_COMMUNITY_STAGE6();
  const chapterId=S6.activeChapter||null;
  const category=S.cat||"All";
  const rows=CD.posts.filter(post=>chapterId?post.chapter_id===chapterId:!post.chapter_id).filter(post=>category==="All"||post.category===category);
  const title=chapterId?esc(chapterName6(chapterId)):"Community";
  return pg(title,chapterId?"Discussions for chapter members":"An alumni-only space for discussion",`<button class="btn" onclick="${chapterId?`newChapterPostStage6('${chapterId}')`:"newPostStage5()"}">＋ Create post</button>`)+
    `${chapterId?`<button class="lk" onclick="S6.activeChapter=null;R()">← All community posts</button>`:""}
    <div class="tabs">${CATS5.map(item=>`<button class="${category===item?"on":""}" onclick="set({cat:'${item}'})">${esc(item)}</button>`).join("")}</div>
    <div class="g g2"><div class="g" style="align-content:start">${rows.map(postCardStage5).join("")||`<div class="card mut">No posts in this space yet.</div>`}</div><div class="g" style="align-content:start"><div class="card"><h3>Guidelines</h3><p class="sm mut">Be constructive. Respect privacy. No unsolicited promotion.</p></div></div></div>`;
};

async function registerForEventStage6(id){
  await guard(async()=>{
    const result=await sb.rpc("register_for_event",{eid:id});
    if(result.error)throw result.error;
    toast("Registration confirmed");
    refreshStage6("events");
  });
}
async function cancelEventRegistrationStage6(id){
  await guard(async()=>{
    const u=await currentUser();
    const result=await sb.from("event_registrations").delete().eq("event_id",id).eq("user_id",u.id).select("event_id").maybeSingle();
    if(result.error)throw result.error;
    if(!result.data)throw new Error("Cancellation is closed or registration was not found.");
    toast("Registration cancelled");
    refreshStage6("events");
  });
}
function eventRegistrationOpen6(event){
  const deadline=event.registration_deadline||event.starts_at;
  return new Date(deadline).getTime()>Date.now()&&new Date(event.starts_at).getTime()>Date.now();
}
P.events=function(){
  const state=S6.events;
  if(!state.ready)return pg("Events & workshops","Reunions, lectures and networking")+stage6Status("events","events");
  return pg("Events & workshops","Reunions, lectures and networking")+`<div class="g g2">${state.rows.map(event=>{
    const registered=state.registered.has(event.id),open=eventRegistrationOpen6(event),link=webUrl6(event.online_url);
    return `<div class="card"><span class="pill">${esc(event.kind)}</span><h3 style="margin:8px 0">${esc(event.title)}</h3><p class="sm mut">${esc(dateText6(event.starts_at))}<br>${esc(event.venue||"Venue to be announced")}<br>Organiser: ${esc(event.organiser||"Alumni Office")}<br>Register by ${esc(dateText6(event.registration_deadline||event.starts_at))}</p>${event.description?`<p>${esc(event.description)}</p>`:""}${link?`<a class="lk" href="${esc(link)}" target="_blank" rel="noopener">Event link</a>`:""}<div style="margin-top:10px">${registered?`<span class="pill ok">Registered</span> ${open?`<button class="lk" onclick="cancelEventRegistrationStage6('${event.id}')">Cancel registration</button>`:`<span class="sm mut">Cancellation closed</span>`}`:open?`<button class="btn sm" onclick="registerForEventStage6('${event.id}')">Register</button>`:`<span class="pill w">Registration closed</span>`}</div></div>`;
  }).join("")||`<div class="card mut">No upcoming events are published yet.</div>`}</div>`;
};

function saveMentorProfileStage6(){
  modal(`<h3>Mentor preferences</h3><label>Areas you can help with (comma separated)</label><input id="s6_mentor_areas" maxlength="400" value="${esc((S6.mentors.mine?.areas||[]).join(", "))}"><label>Availability</label><select id="s6_mentor_availability"><option value="open" ${S6.mentors.mine?.availability==="open"?"selected":""}>Open</option><option value="limited" ${S6.mentors.mine?.availability==="limited"?"selected":""}>Limited</option><option value="closed" ${S6.mentors.mine?.availability==="closed"?"selected":""}>Closed</option></select><label>Note</label><textarea id="s6_mentor_note" maxlength="1000" rows="3">${esc(S6.mentors.mine?.note||"")}</textarea><br><br><button class="btn" onclick="submitMentorProfileStage6()">Save preferences</button>`);
}
function submitMentorProfileStage6(){guard(async()=>{
  const u=await currentUser();
  const areas=$("#s6_mentor_areas").value.split(",").map(value=>value.trim()).filter(Boolean).slice(0,12).map(value=>value.slice(0,80));
  const result=await sb.from("mentor_profiles").upsert({user_id:u.id,areas,availability:$("#s6_mentor_availability").value,note:$("#s6_mentor_note").value.trim()||null,active:true},{onConflict:"user_id"});
  if(result.error)throw result.error;
  closeM();toast("Mentor preferences saved");refreshStage6("mentors");
})}
function requestMentorshipStage6(mentorId){
  modal(`<h3>Request mentorship</h3><p class="mut">Share a little about the guidance you are looking for.</p><textarea id="s6_mentorship_message" rows="4" maxlength="2000"></textarea><br><br><button class="btn" onclick="submitMentorshipRequestStage6('${mentorId}')">Send request</button>`);
}
function submitMentorshipRequestStage6(mentorId){guard(async()=>{
  const message=$("#s6_mentorship_message").value.trim();
  if(message.length<3)return toast("Add a short message for the mentor");
  const u=await currentUser();
  const result=await sb.from("mentorship_requests").insert({mentor_id:mentorId,mentee_id:u.id,message,status:"pending"}).select("id").single();
  if(result.error)throw result.error;
  closeM();toast("Mentorship request sent");refreshStage6("mentors");
})}
async function respondMentorshipStage6(id,decision){
  await guard(async()=>{
    const result=await sb.rpc("respond_to_mentorship_request",{rid:id,decision});
    if(result.error)throw result.error;
    toast(decision==="accepted"?"Request accepted":decision==="declined"?"Request declined":"Mentorship marked complete");
    refreshStage6("mentors");
  });
}
P.mentors=function(){
  const state=S6.mentors;
  if(!state.ready)return pg("Mentorship","Find a mentor or volunteer to guide others",`<button class="btn s" onclick="saveMentorProfileStage6()">Volunteer as mentor</button>`)+stage6Status("mentors","mentors");
  const requests=state.requests.map(request=>{
    const otherId=request.mentor_id===ME.id?request.mentee_id:request.mentor_id;
    const other=state.profiles[otherId];
    const mentor=request.mentor_id===ME.id;
    const actions=request.status==="pending"&&mentor?`<button class="btn sm" onclick="respondMentorshipStage6('${request.id}','accepted')">Accept</button> <button class="btn sm s" onclick="respondMentorshipStage6('${request.id}','declined')">Decline</button>`:
      request.status==="accepted"?`<button class="btn sm s" onclick="respondMentorshipStage6('${request.id}','completed')">Mark complete</button>`:"";
    return `<div class="card"><div class="row bt"><b>${esc(other?.full_name||"Alumnus")}</b><span class="pill ${request.status==="accepted"?"ok":request.status==="pending"?"w":""}">${esc(request.status)}</span></div><p class="sm">${esc(request.message)}</p><div class="row wr">${actions}</div></div>`;
  }).join("");
  return pg("Mentorship","Find a mentor or volunteer to guide others",`<button class="btn s" onclick="saveMentorProfileStage6()">Volunteer / edit preferences</button>`)+
    `${state.mine?.active?`<p class="sm mut">Your mentor profile is visible to verified alumni. Availability: ${esc(state.mine.availability)}.</p>`:""}
    <h3 style="margin:16px 0 8px">Mentors</h3><div class="g g2">${state.rows.filter(row=>row.user_id!==ME.id&&row.availability!=="closed").map(row=>{
      const profile=state.profiles[row.user_id];
      return `<div class="card"><div class="row">${avs(profile?.full_name||"Alumnus")}<div style="flex:1"><b>${esc(profile?.full_name||"Alumnus")}</b><div class="sm mut">${esc([profile?.designation,profile?.organisation].filter(Boolean).join(" · "))}</div></div><span class="pill ${row.availability==="open"?"ok":"w"}">${esc(row.availability)}</span></div><p class="sm mut">${esc(row.note||"")}</p><div class="row wr">${pls(row.areas||[])}</div><button class="btn sm" style="margin-top:10px" onclick="requestMentorshipStage6('${row.user_id}')">Request mentorship</button></div>`;
    }).join("")||`<div class="card mut">No mentors are listed yet.</div>`}</div>
    <h3 style="margin:18px 0 8px">Your requests and mentorships</h3><div class="g">${requests||`<div class="card mut">No mentorship requests yet.</div>`}</div>`;
};

function expressOpportunityInterestStage6(id){
  modal(`<h3>Record your interest</h3><p class="mut">This saves a private reminder to your account. Use the opportunity's application link to contact the organisation.</p><textarea id="s6_opportunity_note" maxlength="1000" rows="3" placeholder="Private note (optional)"></textarea><br><br><button class="btn" onclick="submitOpportunityInterestStage6('${id}')">Save interest</button>`);
}
function submitOpportunityInterestStage6(id){guard(async()=>{
  const u=await currentUser();
  const result=await sb.from("opportunity_interests").insert({opportunity_id:id,user_id:u.id,note:$("#s6_opportunity_note").value.trim()||null});
  if(result.error)throw result.error;
  closeM();toast("Interest recorded");refreshStage6("opportunities");
})}
async function saveOpportunityStage6(id){
  await guard(async()=>{
    const u=await currentUser(),saved=S6.opportunities.saved.has(id);
    const result=saved
      ?await sb.from("saved_items").delete().eq("user_id",u.id).eq("kind","opportunity").eq("ref_id",id)
      :await sb.from("saved_items").insert({user_id:u.id,kind:"opportunity",ref_id:id});
    if(result.error)throw result.error;
    toast(saved?"Removed from saved":"Opportunity saved");refreshStage6("opportunities");
  });
}
P.jobs=function(){
  const state=S6.opportunities;
  if(!state.ready)return pg("Opportunities","Jobs, internships, projects and scholarships")+stage6Status("opportunities","opportunities");
  return pg("Opportunities","Jobs, internships, projects and scholarships")+`<div class="g g2">${state.rows.map(row=>{
    const link=webUrl6(row.apply_url),deadline=row.deadline?new Date(`${row.deadline}T23:59:59`):null,expired=deadline&&deadline.getTime()<Date.now();
    const interested=state.interests.has(row.id);
    return `<div class="card"><span class="pill">${esc(row.category)}</span><h3 style="margin:8px 0">${esc(row.title)}</h3><div class="sm mut">${esc(row.organisation)} · ${esc(row.location||"Location not specified")}<br>${esc(row.description||"")}${row.eligibility?`<br>Eligibility: ${esc(row.eligibility)}`:""}${row.deadline?`<br>Apply by ${esc(row.deadline)}`:""}</div><div class="row wr" style="margin-top:10px">${link?`<a class="btn sm" href="${esc(link)}" target="_blank" rel="noopener">View opportunity</a>`:""}${interested?`<span class="pill ok">Interest saved privately</span>`:expired?`<span class="pill w">Deadline passed</span>`:`<button class="btn sm" onclick="expressOpportunityInterestStage6('${row.id}')">Save interest privately</button>`}<button class="btn sm s" onclick="saveOpportunityStage6('${row.id}')">${state.saved.has(row.id)?"Saved":"Save"}</button></div></div>`;
  }).join("")||`<div class="card mut">No opportunities are published yet.</div>`}</div>`;
};

const contributionKinds6=["Scholarship","Mentorship","Industry partnership","Volunteering","Knowledge sharing"];
function createContributionStage6(){
  modal(`<h3>Contribute</h3><label>How would you like to help?</label><select id="s6_contribution_kind">${contributionKinds6.map(kind=>`<option>${esc(kind)}</option>`).join("")}</select><label>Title</label><input id="s6_contribution_title" maxlength="120"><label>Details</label><textarea id="s6_contribution_details" maxlength="2000" rows="3"></textarea><br><br><button class="btn" onclick="submitContributionStage6()">Record interest</button>`);
}
function submitContributionStage6(){guard(async()=>{
  const title=$("#s6_contribution_title").value.trim();
  if(title.length<3)return toast("Add a short title");
  const u=await currentUser();
  const result=await sb.from("contributions").insert({user_id:u.id,kind:$("#s6_contribution_kind").value,title,details:$("#s6_contribution_details").value.trim()||null}).select("id").single();
  if(result.error)throw result.error;
  closeM();toast("Thank you for contributing");refreshStage6("contributions");
})}
P.give=function(){
  const state=S6.contributions;
  if(!state.ready)return pg("Contributions","Give back to the institution",`<button class="btn" onclick="createContributionStage6()">＋ Record your interest</button>`)+stage6Status("contributions","contributions");
  return pg("Contributions","Give back to the institution",`<button class="btn" onclick="createContributionStage6()">＋ Record your interest</button>`)+
    `<p class="sm mut">These entries are private to your account and do not contact the college.</p><div class="g g3">${contributionKinds6.map(kind=>`<div class="card"><h3>${esc(kind)}</h3><p class="sm mut">${kind==="Mentorship"?"Guide recent graduates":kind==="Scholarship"?"Support students":"Share your time and experience with the college community."}</p><button class="btn sm s" onclick="createContributionStage6()">Record interest</button></div>`).join("")}</div>
    <h3 style="margin:18px 0 8px">Your private contribution interests</h3><div class="g">${state.rows.map(row=>`<div class="card"><span class="pill">${esc(row.kind)}</span><h3 style="margin:8px 0">${esc(row.title)}</h3><p class="sm mut">${esc(row.details||"")}</p><span class="sm mut">${esc(dateText6(row.created_at))}</span></div>`).join("")||`<div class="card mut">You have not recorded a contribution interest yet.</div>`}</div>`;
};

async function markNotificationReadStage6(id){
  await guard(async()=>{
    const u=await currentUser();
    const result=await sb.from("notifications").update({read_at:new Date().toISOString()}).eq("id",id).eq("user_id",u.id).select("id").maybeSingle();
    if(result.error)throw result.error;
    if(!result.data)throw new Error("Notification is no longer available.");
    const row=S6.notifications.rows.find(item=>item.id===id);
    if(row&&!row.read_at){row.read_at=new Date().toISOString();S6.notifications.unreadCount=Math.max(0,S6.notifications.unreadCount-1)}
    R();
  });
}
async function markAllNotificationsReadStage6(){
  await guard(async()=>{
    const u=await currentUser(),readAt=new Date().toISOString();
    const result=await sb.from("notifications").update({read_at:readAt}).eq("user_id",u.id).is("read_at",null);
    if(result.error)throw result.error;
    S6.notifications.rows.forEach(row=>{if(!row.read_at)row.read_at=readAt});
    S6.notifications.unreadCount=0;
    R();toast("All notifications marked read");
  });
}
async function setNotificationPreferenceStage6(kind,enabled){
  await guard(async()=>{
    const u=await currentUser(),prefs={...S6.notifications.prefs,[kind]:enabled};
    const result=await sb.from("user_preferences").update({notif_prefs:prefs}).eq("user_id",u.id);
    if(result.error)throw result.error;
    S6.notifications.prefs=prefs;toast("Notification preference saved");R();
  });
}
P.notes=function(){
  const state=S6.notifications;
  if(!state.ready)return pg("Notifications","Your updates and preferences")+stage6Status("notifications","notifications");
  const kinds=[["connections","Connections"],["messages","Messages"],["events","Events"],["announcements","College announcements"],["opportunities","Opportunities"],["community","Community"],["mentorship","Mentorship"]];
  const routeLabels={people:"people",inbox:"inbox",mentors:"mentors",events:"events",news:"news",jobs:"jobs",community:"community",status:"status"};
  return pg("Notifications","Your updates and preferences",`<button class="btn s sm" onclick="markAllNotificationsReadStage6()">Mark all read</button>`)+
    `<div class="card">${state.rows.map(row=>`<div class="row bt" style="padding:10px 0;border-bottom:1px solid var(--line)"><button class="lk" style="text-align:left;flex:1" onclick="${row.read_at?"":"markNotificationReadStage6('"+row.id+"')"}">${row.read_at?"":"<b>"}${esc(row.title)}${row.read_at?"":"</b>"}<div class="sm mut">${esc(row.body||"")} · ${esc(dateText6(row.created_at))}</div></button>${routeLabels[row.link]?`<button class="lk" onclick="set({pg:'${routeLabels[row.link]}'})">Open</button>`:""}${row.read_at?"":`<span class="pill o">New</span>`}</div>`).join("")||`<p class="mut">You are all caught up.</p>`}</div>
    <div class="card" style="margin-top:14px"><h3>Preferences</h3>${kinds.map(([key,label])=>`<div class="tg"><div>${label}</div><input type="checkbox" ${state.prefs[key]!==false?"checked":""} onchange="setNotificationPreferenceStage6('${key}',this.checked)"></div>`).join("")}</div>`;
};
async function saveAnnouncementStage6(id){
  await guard(async()=>{
    const u=await currentUser(),saved=S6.news.saved.has(id);
    const result=saved
      ?await sb.from("saved_items").delete().eq("user_id",u.id).eq("kind","announcement").eq("ref_id",id)
      :await sb.from("saved_items").insert({user_id:u.id,kind:"announcement",ref_id:id});
    if(result.error)throw result.error;
    toast(saved?"Removed from saved":"Announcement saved");
    refreshStage6("news");
  });
}
P.news=function(){
  const state=S6.news;
  if(!state.ready)return pg("Announcements","Official updates from the college")+stage6Status("news","announcements");
  return pg("Announcements","Official updates from the college")+`${state.rows.map(row=>`<div class="card off" style="margin-bottom:12px"><span class="pill o">Official</span> <span class="pill">${esc(row.category)}</span> <span class="sm mut">${esc(dateText6(row.publish_at||row.created_at))}</span><h3 style="margin:8px 0">${esc(row.title)}</h3><p class="mut">${esc(row.body)}</p><button class="lk" onclick="saveAnnouncementStage6('${row.id}')">${state.saved.has(row.id)?"Saved":"Save"}</button></div>`).join("")||`<div class="card mut">No announcements are published yet.</div>`}`;
};

function adminStateStage6(key){
  return S6.admin[key]||(S6.admin[key]={ready:false,busy:false,attempted:false,error:""});
}
function loadAdminStage6(key){
  const state=adminStateStage6(key);
  if(state.ready||state.busy||state.attempted)return;
  state.busy=true;state.attempted=true;state.error="";
  const loaders={
    summary:async()=>{state.stats=checkResult6(await sb.rpc("admin_stats"))},
    announcements:async()=>{state.rows=checkResult6(await sb.from("announcements").select("*").order("created_at",{ascending:false}))||[]},
    events:async()=>{state.rows=checkResult6(await sb.from("events").select("*").order("starts_at",{ascending:false}))||[]},
    opportunities:async()=>{state.rows=checkResult6(await sb.from("opportunities").select("*").order("created_at",{ascending:false}))||[]},
    moderation:async()=>{
      const [reports,chapters]=await Promise.all([
        sb.from("reports").select("*").eq("status","open").order("created_at",{ascending:false}),
        sb.from("chapters").select("*").eq("status","pending").order("created_at",{ascending:false})
      ]);
      state.reports=checkResult6(reports)||[];state.chapters=checkResult6(chapters)||[];
    },
    engagement:async()=>{
      const [stats,activity]=await Promise.all([
        sb.rpc("admin_stats"),
        sb.rpc("admin_engagement")
      ]);
      state.stats=checkResult6(stats);state.activity=checkResult6(activity);
    }
  };
  Promise.resolve().then(()=>loaders[key]()).then(()=>{state.ready=true}).catch(error=>{
    state.error=errMsg(error);toast(state.error);
  }).finally(()=>{state.busy=false;R()});
}
function retryAdminStage6(key){
  const state=adminStateStage6(key);state.ready=false;state.attempted=false;state.error="";loadAdminStage6(key);
}
function adminPanelStage6(key,title){
  const state=adminStateStage6(key);
  return state.error?`<div class="card">${esc(state.error)} <button class="lk" onclick="retryAdminStage6('${key}')">Retry</button></div>`:`<div class="card mut">Loading ${esc(title)}…</div>`;
}
function adminContentMapStage6(kind){
  return {announcements:{table:"announcements",label:"Announcements",singular:"Announcement"},events:{table:"events",label:"Events",singular:"Event"},opportunities:{table:"opportunities",label:"Opportunities",singular:"Opportunity"}}[kind];
}
function openAdminContentFormStage6(kind,id){
  const state=adminStateStage6(kind),item=id?state.rows.find(row=>row.id===id):null;
  const title=item?.title||"",category=item?.category||"",description=item?.description||item?.body||"";
  const statuses=kind==="events"?["draft","published","cancelled","archived"]:["draft","published","archived"];
  let fields="";
  if(kind==="announcements")fields=`<label>Category</label><input id="s6_admin_category" maxlength="80" value="${esc(category||"Institutional news")}"><label>Announcement</label><textarea id="s6_admin_body" maxlength="10000" rows="5">${esc(description)}</textarea>`;
  if(kind==="events")fields=`<label>Type</label><input id="s6_admin_kind" maxlength="80" value="${esc(item?.kind||"Workshop")}"><label>Description</label><textarea id="s6_admin_body" maxlength="10000" rows="4">${esc(description)}</textarea><label>Starts at</label><input id="s6_admin_starts_at" type="datetime-local" value="${dateInput6(item?.starts_at)}"><label>Registration deadline</label><input id="s6_admin_deadline" type="datetime-local" value="${dateInput6(item?.registration_deadline)}"><label>Venue</label><input id="s6_admin_venue" maxlength="200" value="${esc(item?.venue||"")}"><label>Online URL</label><input id="s6_admin_url" maxlength="2000" type="url" value="${esc(item?.online_url||"")}"><label>Organiser</label><input id="s6_admin_organiser" maxlength="120" value="${esc(item?.organiser||"")}"><label>Capacity (optional)</label><input id="s6_admin_capacity" type="number" min="1" value="${esc(item?.capacity||"")}">`;
  if(kind==="opportunities")fields=`<label>Organisation</label><input id="s6_admin_organisation" maxlength="120" value="${esc(item?.organisation||"")}"><label>Category</label><input id="s6_admin_category" maxlength="80" value="${esc(category||"Job")}"><label>Description</label><textarea id="s6_admin_body" maxlength="10000" rows="4">${esc(description)}</textarea><label>Location</label><input id="s6_admin_location" maxlength="120" value="${esc(item?.location||"")}"><label>Eligibility</label><input id="s6_admin_eligibility" maxlength="500" value="${esc(item?.eligibility||"")}"><label>Deadline</label><input id="s6_admin_deadline" type="date" value="${esc(item?.deadline||"")}"><label>Application URL</label><input id="s6_admin_url" maxlength="2000" type="url" value="${esc(item?.apply_url||"")}">`;
  modal(`<h3>${item?"Edit":"Create"} ${esc(adminContentMapStage6(kind).singular)}</h3><label>Title</label><input id="s6_admin_title" maxlength="200" value="${esc(title)}">${fields}<label>Status</label><select id="s6_admin_status">${statuses.map(value=>`<option value="${value}" ${item?.status===value?"selected":""}>${value==="published"?"Publish":esc(value)}</option>`).join("")}</select><br><br><button class="btn" onclick="saveAdminContentStage6('${kind}','${id||""}')">Save</button>`);
}
function saveAdminContentStage6(kind,id){guard(async()=>{
  const title=$("#s6_admin_title").value.trim();
  if(title.length<3)return toast("Title must be at least 3 characters");
  const status=$("#s6_admin_status").value;
  let patch={title,status};
  if(kind==="announcements"){
    patch={...patch,category:$("#s6_admin_category").value.trim()||"General",body:$("#s6_admin_body").value.trim(),publish_at:status==="published"?new Date().toISOString():null};
  }else if(kind==="events"){
    const startsAt=$("#s6_admin_starts_at").value,deadline=$("#s6_admin_deadline").value,capacity=$("#s6_admin_capacity").value;
    if(!startsAt)return toast("Choose an event start time");
    if(deadline&&new Date(deadline)<=new Date())return toast("Registration deadline must be in the future");
    if(deadline&&new Date(deadline)>=new Date(startsAt))return toast("Registration deadline must be before the event starts");
    if(capacity&&(!Number.isInteger(Number(capacity))||Number(capacity)<1))return toast("Capacity must be a positive whole number");
    const online=$("#s6_admin_url").value.trim();
    if(online&&!webUrl6(online))return toast("Use a valid HTTP or HTTPS event link");
    patch={...patch,kind:$("#s6_admin_kind").value.trim()||"Event",description:$("#s6_admin_body").value.trim()||null,starts_at:new Date(startsAt).toISOString(),registration_deadline:deadline?new Date(deadline).toISOString():null,venue:$("#s6_admin_venue").value.trim()||null,online_url:online||null,organiser:$("#s6_admin_organiser").value.trim()||null,capacity:capacity?Number(capacity):null};
  }else{
    const url=$("#s6_admin_url").value.trim();
    if(url&&!webUrl6(url))return toast("Use a valid HTTP or HTTPS application link");
    patch={...patch,organisation:$("#s6_admin_organisation").value.trim(),category:$("#s6_admin_category").value.trim()||"General",description:$("#s6_admin_body").value.trim()||null,location:$("#s6_admin_location").value.trim()||null,eligibility:$("#s6_admin_eligibility").value.trim()||null,deadline:$("#s6_admin_deadline").value||null,apply_url:url||null};
    if(!patch.organisation)return toast("Enter the organisation name");
  }
  const meta=adminContentMapStage6(kind),user=await currentUser(),query=id
    ?sb.from(meta.table).update(patch).eq("id",id).select("id").maybeSingle()
    :sb.from(meta.table).insert({...patch,created_by:user.id}).select("id").single();
  const result=await query;
  if(result.error)throw result.error;
  if(!result.data)throw new Error("Save was not applied. Confirm your admin MFA session and retry.");
  closeM();toast(id?"Changes saved":"Content saved");retryAdminStage6(kind);
})}
function archiveAdminContentStage6(kind,id){
  guard(async()=>{
    const result=await sb.from(adminContentMapStage6(kind).table).update({status:"archived"}).eq("id",id).select("id").maybeSingle();
    if(result.error)throw result.error;
    if(!result.data)throw new Error("Archive was not applied. Confirm your admin MFA session and retry.");
    toast("Content archived");retryAdminStage6(kind);
  });
}
function manageAdminContentStage6(kind){
  const state=adminStateStage6(kind),meta=adminContentMapStage6(kind);
  if(!state.ready)return pg(meta.label,"Manage official "+meta.label.toLowerCase(),`<button class="btn" onclick="openAdminContentFormStage6('${kind}')">＋ Create</button>`)+adminPanelStage6(kind,meta.label.toLowerCase());
  return pg(meta.label,"Manage official "+meta.label.toLowerCase(),`<button class="btn" onclick="openAdminContentFormStage6('${kind}')">＋ Create</button>`)+
    `<div class="card tw"><table><tr><th>Title</th><th>Status</th><th>Published / date</th><th>Actions</th></tr>${state.rows.map(row=>`<tr><td>${esc(row.title)}</td><td><span class="pill ${row.status==="published"?"ok":row.status==="archived"?"b":"w"}">${esc(row.status)}</span></td><td>${esc(dateText6(row.publish_at||row.starts_at||row.created_at))}</td><td><button class="lk" onclick="openAdminContentFormStage6('${kind}','${row.id}')">Edit</button> ${row.status!=="archived"?`<button class="lk" onclick="archiveAdminContentStage6('${kind}','${row.id}')">Archive</button>`:""}</td></tr>`).join("")||`<tr><td colspan="4" class="mut">No content has been created.</td></tr>`}</table></div>`;
}
function adminDashboardStage6(){
  const state=adminStateStage6("summary"),stats=state.stats;
  if(!state.ready)return pg("Admin dashboard","Alumni platform overview")+adminPanelStage6("summary","dashboard");
  if(!stats)return pg("Admin dashboard","Alumni platform overview")+`<div class="card">Admin database access requires a verified MFA (AAL2) session. Sign out and complete TOTP verification, then retry.</div>`;
  const years=(stats.by_year||[]).map(row=>[row.k,row.v]),departments=(stats.by_department||[]).map(row=>[row.k,row.v]),countries=(stats.by_country||[]).map(row=>[row.k,row.v]);
  return pg("Admin dashboard","Alumni platform overview")+`<div class="g g3">${stat(stats.registered||0,"Registered")}${stat(stats.verified||0,"Verified")}${stat(stats.pending||0,"Pending requests")}${stat(stats.rejected||0,"Rejected")}${stat(stats.posts_7d||0,"Posts in the last 7 days")}${stat(stats.event_registrations||0,"Event registrations")}</div><div class="sp"></div><div class="g g2"><div class="card"><h3>By graduation year</h3>${barsSafeStage6(years)}</div><div class="card"><h3>By department</h3>${barsSafeStage6(departments)}</div><div class="card"><h3>By country (groups of 3+)</h3>${barsSafeStage6(countries)}</div><div class="card"><h3>Chapter members</h3><h2>${esc(stats.chapter_members||0)}</h2></div></div>`;
}
async function resolveReportStage6(id,action){
  await guard(async()=>{
    const result=await sb.rpc("resolve_report",{rid:id,act:action});
    if(result.error)throw result.error;
    toast(action==="remove"?"Reported content removed":"Report dismissed");retryAdminStage6("moderation");
  });
}
async function reviewChapterStage6(id,status){
  await guard(async()=>{
    const result=await sb.from("chapters").update({status}).eq("id",id).select("id").maybeSingle();
    if(result.error)throw result.error;
    if(!result.data)throw new Error("Chapter review was not applied. Confirm your admin MFA session and retry.");
    toast(status==="approved"?"Chapter approved":"Chapter rejected");retryAdminStage6("moderation");
  });
}
function moderationAdminStage6(){
  const state=adminStateStage6("moderation");
  if(!state.ready)return pg("Community moderation","Reported content and chapter proposals")+adminPanelStage6("moderation","moderation queue");
  return pg("Community moderation","Reported content and chapter proposals")+
    `<div class="card tw"><h3>Open reports (${state.reports.length})</h3><table><tr><th>Reported content</th><th>Reason</th><th>Submitted</th><th></th></tr>${state.reports.map(row=>`<tr><td>${esc(row.content_snapshot)}</td><td>${esc(row.reason)}</td><td>${esc(dateText6(row.created_at))}</td><td><button class="lk" onclick="resolveReportStage6('${row.id}','remove')">Remove</button> <button class="lk" onclick="resolveReportStage6('${row.id}','dismiss')">Dismiss</button></td></tr>`).join("")||`<tr><td colspan="4" class="mut">No open reports.</td></tr>`}</table></div>
    <div class="card tw" style="margin-top:14px"><h3>Chapter proposals (${state.chapters.length})</h3><table><tr><th>Chapter</th><th>Type</th><th>Description</th><th></th></tr>${state.chapters.map(row=>`<tr><td>${esc(row.name)}</td><td>${esc(row.category)}</td><td>${esc(row.description||"")}</td><td><button class="lk" onclick="reviewChapterStage6('${row.id}','approved')">Approve</button> <button class="lk" onclick="reviewChapterStage6('${row.id}','rejected')">Reject</button></td></tr>`).join("")||`<tr><td colspan="4" class="mut">No pending chapter proposals.</td></tr>`}</table></div>`;
}
function engagementAdminStage6(){
  const state=adminStateStage6("engagement");
  if(!state.ready)return pg("Engagement","Platform activity")+adminPanelStage6("engagement","engagement data");
  const activity=state.activity||{};
  const eventBars=(activity.event_participation||[]).map(row=>[row.k,row.v]);
  return pg("Engagement","Platform activity")+`<div class="g g3">${stat(activity.posts_7d||0,"Posts in the last 7 days")}${stat(activity.event_registrations||0,"Event registrations")}${stat(activity.chapter_members||0,"Chapter memberships")}</div><div class="sp"></div><div class="g g2"><div class="card"><h3>Event participation</h3>${barsSafeStage6(eventBars)}</div><div class="card"><h3>Member distribution</h3>${barsSafeStage6((state.stats?.by_department||[]).map(row=>[row.k,row.v]))}</div></div>`;
}

AD.dash=adminDashboardStage6;
AD.anns=()=>manageAdminContentStage6("announcements");
AD.evts=()=>manageAdminContentStage6("events");
AD.opps=()=>manageAdminContentStage6("opportunities");
AD.mod=moderationAdminStage6;
AD.eng=engagementAdminStage6;

window.addEventListener("focus",()=>{
  if(S.v==="app"&&S.role==="alumni"&&S.pg==="notes"){S6.notifications.ready=false;S6.notifications.attempted=false;R()}
});
