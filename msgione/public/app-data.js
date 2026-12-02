/* MSGI One – Stage 4: real profile, directory and connections (Supabase). */
const esc=s=>String(s==null?"":s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const avs=(n,z)=>`<span class="av" ${z?`style="width:${z}px;height:${z}px;font-size:${z/3}px"`:""}>${esc((n||"?").split(/\s+/).map(x=>x[0]).join("").slice(0,2).toUpperCase())}</span>`;
const pls=a=>(a||[]).map(t=>`<span class="pill">${esc(t)}</span>`).join(" ");
const ZERO="00000000-0000-0000-0000-000000000000";
const DD={ready:false,busy:false,rows:[],conn:{},facets:null,n:{acc:0,req:0}},MY={ready:false,busy:false};
S.dtab=S.dtab||"all";
const _R=R;
R=function(){if(S.v==="app"&&S.role==="alumni"){if(S.pg==="people"&&!DD.ready&&!DD.busy)loadDir();if(S.pg==="me"&&!MY.ready&&!MY.busy)loadMine()}_R()};
const uniq=a=>[...new Set(a.filter(x=>x!=null&&x!==""))].sort();

/* ---------- directory ---------- */
async function loadDir(){DD.busy=true;try{
  const u=await currentUser();
  const cs=await sb.from("connections").select("*");if(cs.error)throw cs.error;
  DD.conn={};(cs.data||[]).forEach(c=>{const o=c.requester_id===u.id?c.addressee_id:c.requester_id;DD.conn[o]={id:c.id,status:c.status,mine:c.requester_id===u.id}});
  const ids=f=>Object.keys(DD.conn).filter(k=>f(DD.conn[k]));
  DD.n={acc:ids(c=>c.status==="accepted").length,req:ids(c=>c.status==="pending"&&!c.mine).length};
  const F=S.fl||{},t=(S.q||"").replace(/[^\p{L}\p{N}\s.\-]/gu,"").trim();
  const mk=()=>{let b=sb.from("directory").select("*").neq("id",u.id);
    if(S.dtab==="mine")return b.in("id",ids(c=>c.status==="accepted").concat([ZERO]));
    if(S.dtab==="req")return b.in("id",ids(c=>c.status==="pending"&&!c.mine).concat([ZERO]));
    if(F.y)b=b.eq("graduation_year",+F.y);if(F.d)b=b.eq("department",F.d);if(F.c)b=b.eq("country",F.c);if(F.m)b=b.eq("domain",F.m);return b};
  let reqs=[mk().or(t?["full_name","organisation","designation","domain","department"].map(k=>`${k}.ilike.%${t}%`).join(","):"id.neq."+ZERO).order("full_name").limit(60)];
  if(t&&S.dtab==="all"){const cap=t.replace(/\b\p{L}/gu,c=>c.toUpperCase());reqs.push(mk().contains("skills",[t]).limit(60));if(cap!==t)reqs.push(mk().contains("skills",[cap]).limit(60))}
  const rs=await Promise.all(reqs),seen={};DD.rows=[];
  rs.forEach(r=>{if(r.error)throw r.error;(r.data||[]).forEach(p=>{if(!seen[p.id]){seen[p.id]=1;DD.rows.push(p)}})});
  if(!DD.facets){const f=await sb.from("directory").select("graduation_year,department,country,domain").limit(1000);const d=f.data||[];
    DD.facets={y:uniq(d.map(x=>x.graduation_year)),d:uniq(d.map(x=>x.department)),c:uniq(d.map(x=>x.country)),m:uniq(d.map(x=>x.domain))}}
}catch(e){toast(errMsg(e));DD.rows=[]}finally{DD.ready=true;DD.busy=false;_R()}}
const dre=()=>{DD.ready=false;R()};
function dq(v){S.q=v;dre()}function dflt(k,v){S.fl={...S.fl,[k]:v};dre()}function dtab(t){S.dtab=t;S.q="";S.fl={};dre()}
function dcard(p){const c=DD.conn[p.id];let b;
  if(!c)b=`<button class="btn sm s" onclick="conReq('${p.id}')">Connect</button>`;
  else if(c.status==="accepted")b=`<span class="pill ok">Connected</span>`;
  else if(c.mine)b=`<button class="btn sm s" onclick="conCancel('${p.id}')">Requested · Cancel</button>`;
  else b=`<span class="row"><button class="btn sm" onclick="conAccept('${p.id}')">Accept</button><button class="btn sm s" onclick="conDecline('${p.id}')">Decline</button></span>`;
  return `<div class="card"><div class="row">${avs(p.full_name)}<div style="flex:1"><b>${esc(p.full_name)}</b> <span class="pill ok">✓ Verified</span><div class="sm mut">${p.graduation_year?"Class of "+esc(p.graduation_year)+" · ":""}${esc(p.department||"")}</div></div></div>
  <p class="sm" style="margin:10px 0 4px">${p.designation||p.organisation?esc([p.designation,p.organisation].filter(Boolean).join(", ")):"<span class='mut'>Professional details not added yet</span>"}</p>
  <div class="sm mut">${p.city?esc(p.city+(p.country?", "+p.country:"")):"Location not shared"}</div><div class="row wr" style="margin:8px 0">${pls((p.skills||[]).slice(0,4))}</div>
  <div class="row bt"><button class="lk" onclick="dprof('${p.id}')">View profile</button>${b}</div></div>`}
P.people=function(){const F=S.fl||{},f=DD.facets||{y:[],d:[],c:[],m:[]};
  const sel=(k,l,v)=>`<select onchange="dflt('${k}',this.value)"><option value="">${l}</option>${v.map(x=>`<option ${F[k]==x?"selected":""}>${esc(x)}</option>`).join("")}</select>`;
  const tb=(k,l)=>`<button class="${S.dtab===k?"on":""}" onclick="dtab('${k}')">${l}</button>`;
  return pg("Alumni directory","Search and combine filters to find fellow graduates")+`<div class="tabs">${tb("all","All alumni")}${tb("mine","My connections ("+DD.n.acc+")")}${tb("req","Requests ("+DD.n.req+")")}</div>`+
  (S.dtab==="all"?`<div class="card"><input placeholder="Search name, organisation, designation, skill" value="${esc(S.q||"")}" onchange="dq(this.value)"><div class="g g3" style="margin-top:10px">${sel("y","Graduation year",f.y)}${sel("d","Department",f.d)}${sel("c","Country",f.c)}${sel("m","Domain",f.m)}</div><button class="lk" onclick="S.fl={};S.q='';dre()">Reset filters</button></div>`:"")+
  (!DD.ready?`<div class="card mut" style="margin-top:14px">Loading alumni…</div>`:`<p class="mut">${DD.rows.length} alumni found</p><div class="g g2">${DD.rows.map(dcard).join("")||`<div class="card mut">${S.dtab==="all"?"No other verified alumni match yet. Alumni appear here once the college verifies them.":S.dtab==="mine"?"You have no connections yet.":"No pending requests."}</div>`}</div>`)};
async function dprof(id){const p=DD.rows.find(x=>x.id===id);if(!p)return;const c=DD.conn[id];let ct="";
  if(c&&c.status==="accepted"){const r=await sb.rpc("get_contact",{target:id});const d=r.data&&r.data[0];ct=`<tr><th>Email</th><td>${d&&d.email?esc(d.email):"<span class='mut'>Not shared</span>"}</td></tr><tr><th>Mobile</th><td>${d&&d.mobile?esc(d.mobile):"<span class='mut'>Not shared</span>"}</td></tr>`}
  else ct=`<tr><th>Contact</th><td class="mut">Private until you are connected and they choose to share</td></tr>`;
  const msg=`<button class="btn s" onclick="closeM();startConversationStage5('${p.id}')">Message</button>`;
  modal(`<div class="row">${avs(p.full_name,56)}<div><h3>${esc(p.full_name)}</h3><span class="pill ok">✓ Verified alumnus</span></div></div><p>${esc(p.bio||"")}</p><table><tr><th>Academic</th><td>${esc(p.department||"")} · ${esc(p.joining_year||"")}–${esc(p.graduation_year||"")}</td></tr><tr><th>Professional</th><td>${esc([p.designation,p.organisation].filter(Boolean).join(", ")||"Not added")}</td></tr><tr><th>Domain</th><td>${esc(p.domain||"Not added")}</td></tr><tr><th>Location</th><td>${p.city?esc(p.city+", "+(p.country||"")):"Not shared"}</td></tr>${ct}</table><div class="row wr" style="margin:10px 0">${pls(p.skills)} ${pls(p.interests)}</div><div class="row" style="margin-top:12px">${msg}</div>`) }

/* ---------- connections ---------- */
async function conReq(id){await guard(async()=>{const u=await currentUser();
  const r=await sb.from("connections").insert({requester_id:u.id,addressee_id:id}).select().single();if(r.error)return toast(r.error.code==="23505"?"A request already exists":r.error.message);
  DD.conn[id]={id:r.data.id,status:"pending",mine:true};toast("Connection request sent");R()})}
async function conCancel(id){await guard(async()=>{const c=DD.conn[id];if(!c)return toast("Connection request is no longer available");const r=await sb.from("connections").delete().eq("id",c.id).select("id").maybeSingle();if(r.error)return toast(r.error.message);if(!r.data)return toast("Request is no longer available; refresh the directory");toast("Request cancelled");dre()})}
async function conAccept(id){await guard(async()=>{const c=DD.conn[id];if(!c||c.mine)return toast("This connection request can no longer be accepted");const r=await sb.from("connections").update({status:"accepted"}).eq("id",c.id).select("id").maybeSingle();if(r.error)return toast(r.error.message);if(!r.data)return toast("Request is no longer available; refresh the directory");toast("You are now connected");dre()})}
async function conDecline(id){await guard(async()=>{const c=DD.conn[id];if(!c||c.mine)return toast("This connection request can no longer be declined");const r=await sb.from("connections").delete().eq("id",c.id).select("id").maybeSingle();if(r.error)return toast(r.error.message);if(!r.data)return toast("Request is no longer available; refresh the directory");toast("Request declined");dre()})}

/* ---------- my profile ---------- */
async function loadMine(){MY.busy=true;try{const u=await currentUser();
  const[p,pr,pp,cn]=await Promise.all([sb.from("profiles").select("*").eq("id",u.id).single(),sb.from("user_preferences").select("*").eq("user_id",u.id).single(),sb.from("profile_private").select("city,country,nearby_opt_in").eq("user_id",u.id).single(),sb.from("connections").select("id",{count:"exact",head:true}).eq("status","accepted")]);
  [p,pr,pp].forEach(x=>{if(x.error)throw x.error});MY.p=p.data;MY.pr=pr.data;MY.pp=pp.data;MY.cn=cn.count||0;
}catch(e){toast(errMsg(e));MY.p=null}finally{MY.ready=true;MY.busy=false;_R()}}
const tgl=(l,d,on,fn)=>`<div class="tg"><div>${l}<div class="sm mut">${d}</div></div><input type="checkbox" ${on?"checked":""} onchange="${fn}(this.checked)"></div>`;
async function savePref(tbl,key,patch){const u=await currentUser();const r=await sb.from(tbl).update(patch).eq(key,u.id);
  if(r.error){toast(r.error.message);MY.ready=false;return R()}Object.assign(tbl==="profiles"?MY.p:tbl==="user_preferences"?MY.pr:MY.pp,patch);DD.facets=null;toast("Saved")}
const setPV=o=>savePref("profiles","id",{profile_visibility:o?"members":"private"}),setLV=o=>savePref("profiles","id",{location_visibility:o?"city":"hidden"}),
setEm=o=>savePref("user_preferences","user_id",{show_email:o}),setMo=o=>savePref("user_preferences","user_id",{show_mobile:o}),
setMsg=o=>savePref("user_preferences","user_id",{message_policy:o?"everyone":"connections"}),setNear=o=>savePref("profile_private","user_id",{nearby_opt_in:o});
P.me=function(){if(!MY.ready)return pg("Profile")+`<div class="card mut">Loading…</div>`;const m=MY.p;
  if(!m)return pg("Profile")+`<div class="card">Could not load your profile. <button class="lk" onclick="MY.ready=false;R()">Retry</button></div>`;
  const pr=MY.pr,pp=MY.pp;
  return pg(esc(m.full_name),"Verified alumnus",`<button class="btn" onclick="edit()">Edit profile</button>`)+`<div class="g g2"><div class="card"><div class="row">${avs(m.full_name,60)}<div><span class="pill ok">✓ Verified</span><div class="sm mut">${esc([m.designation,m.organisation].filter(Boolean).join(", ")||"Add your professional details")}</div></div></div>
  <p>${esc(m.bio||"Add a short introduction so fellow alumni can get to know you.")}</p><div class="row wr">${pls(m.skills)}</div><table><tr><th>Department</th><td>${esc(m.department||"")}</td></tr><tr><th>Years</th><td>${esc(m.joining_year||"")}–${esc(m.graduation_year||"")}</td></tr><tr><th>Registration no.</th><td>${esc(ME.reg||"")} <span class="pill">Private</span></td></tr><tr><th>Domain</th><td>${esc(m.domain||"Not added")}</td></tr><tr><th>Location</th><td>${esc(pp.city||"")}${pp.country?", "+esc(pp.country):""}</td></tr></table><div class="sm mut">${MY.cn} connections</div></div>
  <div class="card"><h3>Privacy settings</h3>${tgl("Profile visible to verified alumni","Turn off to hide you from the directory",m.profile_visibility==="members","setPV")}${tgl("Show my city","City only. Postcode is never shown",m.location_visibility==="city","setLV")}${tgl("Show email to connections","Hidden by default",pr.show_email,"setEm")}${tgl("Show mobile to connections","Hidden by default",pr.show_mobile,"setMo")}${tgl("Anyone verified can message me","Off = connections only",pr.message_policy==="everyone","setMsg")}${tgl("Nearby alumni discovery","Approximate area only",pp.nearby_opt_in,"setNear")}</div></div>`};
function edit(){const m=MY.p;if(!m)return toast("Open your profile first");
  modal(`<h3>Edit profile</h3><label>Full name</label><input id="en" maxlength="120" value="${esc(m.full_name)}"><label>Introduction</label><textarea id="eb" rows="3" maxlength="1000">${esc(m.bio||"")}</textarea><label>Organisation</label><input id="eo" maxlength="100" value="${esc(m.organisation||"")}"><label>Designation</label><input id="ed" maxlength="100" value="${esc(m.designation||"")}"><label>Domain (for example Technology, Design)</label><input id="em2" maxlength="60" value="${esc(m.domain||"")}"><label>Skills (comma separated)</label><input id="es" value="${esc((m.skills||[]).join(", "))}"><br><br><button class="btn" onclick="saveProfile()">Save</button>`)}
function saveProfile(){guard(async()=>{const g=i=>$("#"+i).value.trim(),n=g("en");if(n.length<2)return toast("Enter your name");
  const skills=g("es").split(",").map(x=>x.trim()).filter(Boolean).slice(0,12).map(x=>x.slice(0,30));
  const patch={full_name:n,bio:g("eb")||null,organisation:g("eo")||null,designation:g("ed")||null,domain:g("em2")||null,skills};
  const u=await currentUser(),r=await sb.from("profiles").update(patch).eq("id",u.id);if(r.error)return toast(r.error.message);
  Object.assign(MY.p,patch);Object.assign(ME,{n:patch.full_name,org:patch.organisation||"Not set",des:patch.designation||"Not set"});DD.facets=null;closeM();toast("Profile updated");R()})}
