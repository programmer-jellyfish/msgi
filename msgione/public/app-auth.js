/* MSGI One – Stage 2: real authentication, registration and verification status. */
const sb=supabase.createClient(MSGI_CONFIG.url,MSGI_CONFIG.key,{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:true}});
const CFG=Object.assign({emailMode:"link",skipSms:true},MSGI_CONFIG); // emailMode: "link" = default Supabase email, "code" = custom template with {{ .Token }}
const REDIR=location.origin+location.pathname;
const REGMAP={pending:"pending",under_review:"review",action_required:"action",rejected:"rejected",verified:"verified"};
const errMsg=e=>(e&&e.message)||"Something went wrong. Please try again.";
let busy=false;
async function guard(fn){if(busy)return;busy=true;try{await fn()}catch(e){toast(errMsg(e))}finally{busy=false}}
const val=i=>{const e=$("#"+i);return e?e.value.trim():""};
const isExistingSignup=e=>e&&(e.code==="user_already_exists"||/already\s+(registered|exists)/i.test(e.message||""));

/* ---------- session routing ---------- */
const DK="msgi_draft";
function saveDraft(){const{pw,pc,...d}=S.rd;try{localStorage.setItem(DK,JSON.stringify({...d,int:S.int}))}catch(e){}}
function loadDraft(){try{return JSON.parse(localStorage.getItem(DK))}catch(e){return null}}
function clearDraft(){try{localStorage.removeItem(DK)}catch(e){}}
async function currentUser(){const{data:{session}}=await sb.auth.getSession();return session?session.user:null}
async function enter(){
  const u=await currentUser();if(!u)return set({v:"landing"});
  const{data:adm,error:adminError}=await sb.rpc("is_admin");
  if(adminError)throw adminError;
  if(adm){
    S.adm=1;
    const{data:assurance,error}=await sb.auth.mfa.getAuthenticatorAssuranceLevel();
    if(error)throw error;
    if(assurance.currentLevel!=="aal2")return beginAdminMfa();
    return set({v:"app",role:"admin",pg:"dash"});
  }
  const{data:r,error}=await sb.from("registrations").select("*").eq("user_id",u.id).maybeSingle();
  if(error)return toast(errMsg(error));
  if(!r){ // signed in but never finished registration
    const{data:p}=await sb.from("profiles").select("full_name").eq("id",u.id).maybeSingle();
    const dr=loadDraft();S.rd={...S.rd,...(dr||{}),fn:(dr&&dr.fn)||(p?p.full_name:""),em:u.email};if(dr&&dr.int)S.int=dr.int;
    if(dr&&dr.rn){toast("Email confirmed. Let us finish your registration.");return set({v:"reg",rs:3})}
    return set({v:"reg",rs:1});}
  S.reg=REGMAP[r.status];S.note=r.admin_note||"";
  if(r.status==="verified"){await loadMe(u,r);return set({v:"app",role:"alumni",pg:"home"})}
  set({v:"status"});
}
async function loadMe(u,r){
  const{data:d}=await sb.from("directory").select("*").eq("id",u.id).maybeSingle();
  const{data:pp}=await sb.from("profile_private").select("city").eq("user_id",u.id).maybeSingle();
  ME.id=u.id;
  if(d)Object.assign(ME,{n:d.full_name,cls:d.graduation_year,join:d.joining_year,dept:d.department,org:d.organisation||"Not set",des:d.designation||"Not set"});
  ME.reg=r.registration_number;ME.city=pp&&pp.city||"";
}
async function signOut(){await sb.auth.signOut();if(typeof DD!=="undefined"){DD.ready=false;DD.facets=null;DD.rows=[];DD.conn={};MY.ready=false;MY.p=null;S.dtab="all";S.q="";S.fl={}}S.role=null;S.adm=0;S.rd={};S.int=[];S.phoneSent=false;set({v:"landing"})}

/* ---------- login ---------- */
function login(){const a=S.adm;return `<div class="wrap" style="max-width:440px;padding-top:40px"><div class="logo"><span class="mk">M1</span>MSGI One</div><div class="card"><h2>${a?"College admin sign in":"Welcome back"}</h2><label>Email</label><input id="le" type="email" autocomplete="username"><label>Password</label><input id="lp" type="password" autocomplete="current-password"><div class="row bt" style="margin:14px 0"><button class="lk" onclick="forgot()">Forgot password?</button></div><button class="btn" style="width:100%" onclick="doLogin(${a?1:0})">Sign in</button><p class="sm mut" style="text-align:center">${a?`<button class="lk" onclick="set({adm:0})">Alumni sign in</button>`:`New here? <button class="lk" onclick="set({v:'reg',rs:0})">Register</button> · <button class="lk" onclick="set({adm:1})">Admin</button>`}</p></div></div>`}
function doLogin(admin){guard(async()=>{
  const email=val("le"),password=$("#lp").value;if(!email||!password)return toast("Enter email and password");
  const{error}=await sb.auth.signInWithPassword({email,password});
  if(error){
    if(error.code==="email_not_confirmed"){
      S.rd={...S.rd,em:email};S.emailRetry=true;return set({v:"reg",rs:2});
    }
    return toast(error.message);
  }
  const{data:adm,error:adminError}=await sb.rpc("is_admin");if(adminError)throw adminError;
  if(admin&&!adm){await sb.auth.signOut();return toast("This account is not a college administrator")}
  if(!admin&&adm){await sb.auth.signOut();return toast("Administrators: use College admin sign in")}
  if(adm)return beginAdminMfa();
  await enter();})}

async function beginAdminMfa(){
  const{data:assurance,error:assuranceError}=await sb.auth.mfa.getAuthenticatorAssuranceLevel();
  if(assuranceError)throw assuranceError;
  if(assurance.currentLevel==="aal2")return set({v:"app",role:"admin",pg:"dash",adm:1});

  const{data:factors,error:listError}=await sb.auth.mfa.listFactors();
  if(listError)throw listError;
  const verified=(factors.totp||[]).find(f=>f.status==="verified");
  let factorId,qrCode="",secret="";
  if(verified)factorId=verified.id;
  else{
    for(const factor of (factors.totp||[]).filter(f=>f.status!=="verified")){
      const{error}=await sb.auth.mfa.unenroll({factorId:factor.id});
      if(error)throw error;
    }
    const{data:enrolled,error:enrollError}=await sb.auth.mfa.enroll({
      factorType:"totp",
      friendlyName:"MSGI One admin authenticator"
    });
    if(enrollError)throw enrollError;
    factorId=enrolled.id;
    qrCode=enrolled.totp.qr_code;
    secret=enrolled.totp.secret;
  }
  const{data:challenge,error:challengeError}=await sb.auth.mfa.challenge({factorId});
  if(challengeError)throw challengeError;
  S.adminMfa={factorId,challengeId:challenge.id,qrCode,secret};
  set({v:"admin_mfa",role:"admin",adm:1});
}

function adminMfaPage(){
  const m=S.adminMfa||{};
  return `<div class="wrap" style="max-width:520px;padding-top:32px"><div class="logo"><span class="mk">M1</span>MSGI One</div><div class="card"><span class="pill w">College admin · MFA required</span><h2 style="margin:12px 0">Secure administrator sign-in</h2>${m.qrCode?`<p class="mut">Scan this QR code with an authenticator app, then enter its six-digit code.</p><img alt="Authenticator enrollment QR code" src="${esc(m.qrCode)}" style="display:block;width:220px;max-width:100%;margin:16px auto"><p class="sm mut">If scanning is unavailable, enter this setup key in your authenticator app:</p><code>${esc(m.secret)}</code>`:`<p class="mut">Enter the current six-digit code from your authenticator app.</p>`}<label for="admin_mfa_code">Authenticator code</label><input id="admin_mfa_code" inputmode="numeric" autocomplete="one-time-code" maxlength="6" pattern="[0-9]{6}" placeholder="000000"><br><br><button class="btn" onclick="verifyAdminMfa()">Verify and continue</button> <button class="btn s" onclick="signOut()">Cancel</button><p class="sm mut">Administrator access is blocked until this code is verified.</p></div></div>`;
}

function verifyAdminMfa(){guard(async()=>{
  const code=val("admin_mfa_code");
  if(!/^\d{6}$/.test(code))return toast("Enter the six-digit authenticator code");
  const m=S.adminMfa;
  if(!m?.factorId||!m?.challengeId)return toast("MFA challenge expired. Sign in again.");
  const{error}=await sb.auth.mfa.verify({factorId:m.factorId,challengeId:m.challengeId,code});
  if(error)return toast(error.message);
  S.adminMfa=null;
  await enter();
})}
function forgot(){modal(`<h3>Reset password</h3><p class="mut">Enter your email and we will send a reset link.</p><input id="fe" type="email" placeholder="Email"><br><br><button class="btn" onclick="doForgot()">Send reset link</button>`)}
function doForgot(){guard(async()=>{const e=val("fe");if(!e)return toast("Enter your email");
  const{error}=await sb.auth.resetPasswordForEmail(e,{redirectTo:location.origin+location.pathname});
  if(error)return toast(error.message);closeM();toast("If this email is registered, a reset link is on its way")})}
sb.auth.onAuthStateChange(ev=>{if(ev==="SIGNED_IN"&&S.v==="reg"&&S.rs===2)setTimeout(()=>{toast("Email confirmed");set({rs:3})},0);if(ev==="PASSWORD_RECOVERY")setTimeout(()=>modal(`<h3>Set a new password</h3><label>New password</label><input id="np" type="password" autocomplete="new-password"><br><br><button class="btn" onclick="doNewPw()">Save password</button>`),0)});
function doNewPw(){guard(async()=>{const p=$("#np").value;if(p.length<8)return toast("Use at least 8 characters");
  const{error}=await sb.auth.updateUser({password:p});if(error)return toast(error.message);closeM();toast("Password updated");await enter()})}

/* ---------- registration ---------- */
function otp(k){
  if(k==="e"&&S.emailRetry)return `<p class="mut">This email may already have a signup waiting for confirmation. Resend the confirmation email, or sign in if you already confirmed it.</p><button class="btn" onclick="resend()">Resend confirmation email</button> <button class="btn s" onclick="set({v:'login'})">Sign in</button>`;
  if(k==="e"&&CFG.emailMode==="link")return `<p class="mut">We sent a confirmation link to <b>${S.rd.em||"your email"}</b>.</p><p class="mut sm">Open the email, tap <b>Confirm</b>, then come back here and press Continue. Check spam if you do not see it.</p><button class="lk" onclick="resend()">Resend email</button>`;
  if(k==="m"&&CFG.skipSms)return `<p class="mut sm">Mobile verification by SMS is switched off for now. Your number is saved but not verified.</p>`;
  return `<p class="mut">Enter the 6-digit code we sent you.</p><input id="otp" class="ocr" maxlength="6" inputmode="numeric" placeholder="······"><p id="oe" class="sm" style="color:var(--bad)"></p><button class="lk" onclick="resend()">Resend code</button>`}
async function resend(){guard(async()=>{
  if(S.rs===2){const{error}=await sb.auth.resend({type:"signup",email:S.rd.em,options:{emailRedirectTo:REDIR}});if(error)return toast(errMsg(error));S.emailRetry=false;R();toast("Resend requested. Check inbox and spam; delivery is not guaranteed.")}
  else{if(!S.phoneSent)return toast("Send the code first");const{error}=await sb.auth.updateUser({phone:S.phone});if(error)return toast(error.message);toast("New code sent by SMS")}})}

function nx(){guard(async()=>{
  const s=S.rs;["fn","em","pw","pc","jy","gy","dp","rn","mo","cc","ci","co","zp","lv"].forEach(i=>{const e=$("#"+i);if(e)S.rd[i]=e.value});saveDraft();
  if(s===0){const d=S.rd;if(!d.fn||d.fn.length<2)return toast("Enter your full name");if(!/^\S+@\S+\.\S+$/.test(d.em||""))return toast("Enter a valid email");
    if((d.pw||"").length<8)return toast("Password must be at least 8 characters");if(d.pw!==d.pc)return toast("Passwords must match");return set({rs:1})}
  if(s===1){const d=S.rd,j=+d.jy,g=+d.gy;if(!j||!g||j<1950||g<j||g>new Date().getFullYear())return toast("Check your joining and graduation years");
    if(!d.rn||d.rn.length<4)return toast("Enter your registration number");
    const u=await currentUser();if(u)return set({rs:u.phone_confirmed_at?4:3});
    const{data,error}=await sb.auth.signUp({email:d.em,password:d.pw,options:{data:{full_name:d.fn},emailRedirectTo:REDIR}});
    if(error){
      if(isExistingSignup(error)){S.emailRetry=true;return set({rs:2})}
      return toast(error.message);
    }
    if(data.user&&data.user.identities&&data.user.identities.length===0){
      S.emailRetry=true;
      return set({rs:2});
    }
    if(data.session)return set({rs:3});toast(CFG.emailMode==="link"?"Signup started. Check your inbox and spam for the confirmation link.":"Signup started. Check your inbox and spam for the verification code.");return set({rs:2})}
  if(s===2&&CFG.emailMode==="link"){if(await currentUser()){S.emailRetry=false;toast("Email confirmed");return set({rs:3})}return toast("Please open the link in your email first")}
  if(s===2){const t=val("otp");if(t.length<6){$("#oe").textContent="Enter the 6-digit code";return}
    const{error}=await sb.auth.verifyOtp({email:S.rd.em,token:t,type:"signup"});
    if(error){$("#oe").textContent="Incorrect or expired code. Try again or resend.";return}toast("Email verified");return set({rs:3})}
  if(s===3){const u=await currentUser();if(!u)return toast("Session expired. Please sign in again.");
    if(CFG.skipSms){const n=(S.rd.mo||"").replace(/\D/g,"");if(n.length<6)return toast("Enter a valid mobile number");S.phone=(S.rd.cc||"+91")+n;return set({rs:4})}
    if(!S.phoneSent){const n=(S.rd.mo||"").replace(/\D/g,"");if(n.length<6)return toast("Enter a valid mobile number");
      S.phone=(S.rd.cc||"+91")+n;const{error}=await sb.auth.updateUser({phone:S.phone});if(error)return toast(error.message);
      S.phoneSent=true;return toast("Code sent by SMS. Enter it and press Continue.")}
    const t=val("otp");if(t.length<6){$("#oe").textContent="Enter the 6-digit code";return}
    const{error}=await sb.auth.verifyOtp({phone:S.phone,token:t,type:"phone_change"});
    if(error){$("#oe").textContent="Incorrect or expired code. Try again or resend.";return}toast("Mobile verified");return set({rs:4})}
  if(s===4){const d=S.rd;if(!d.ci||!d.co)return toast("Enter your city and country");if(!$("#cs").checked)return toast("Please give consent to continue");
    const u=await currentUser();const nb=$("#nb").checked;
    let r=await sb.from("profile_private").update({mobile:S.phone||null,city:d.ci,country:d.co,postcode:d.zp||null,nearby_opt_in:nb,location_consent:true}).eq("user_id",u.id);if(r.error)return toast(r.error.message);
    r=await sb.from("profiles").update({location_visibility:d.lv==="Hide location completely"?"hidden":"city"}).eq("id",u.id);if(r.error)return toast(r.error.message);
    return set({rs:5})}
  if(s===5)return set({rs:6});
  if(s===6){const d=S.rd,u=await currentUser();if(!u)return toast("Session expired. Please sign in again.");
    let r=await sb.from("profiles").update({full_name:d.fn,department:d.dp,joining_year:+d.jy,graduation_year:+d.gy,interests:S.int}).eq("id",u.id);if(r.error)return toast(r.error.message);
    r=await sb.from("registrations").insert({user_id:u.id,registration_number:d.rn,department:d.dp,joining_year:+d.jy,graduation_year:+d.gy});
    if(r.error)return toast(r.error.code==="23505"?"This registration number or account is already registered. Contact the alumni office.":r.error.message);
    clearDraft();S.rd={};S.phoneSent=false;await enter()}
})}

/* ---------- status ---------- */
function status(){const M={pending:["w","Verification pending","We have received your registration. This usually takes 2–3 working days."],review:["w","Under review","An officer is comparing your details with college records."],action:["w","Action required",S.note||"The college needs more information. Please upload a document or contact the alumni office."],rejected:["b","Registration rejected",S.note||"We could not match your details. You may appeal at the alumni office."],verified:["ok","Verified. Welcome!","Your alumni status is confirmed. You now have full access."]},m=M[S.reg]||M.pending;
return `<div class="wrap" style="max-width:560px;padding-top:30px"><div class="logo"><span class="mk">M1</span>MSGI One</div><div class="card"><span class="pill ${m[0]}">${m[1]}</span><h2 style="margin:12px 0">${m[1]}</h2><p class="mut">${m[2]}</p>
${S.reg==="verified"?`<button class="btn" onclick="enter()">Enter MSGI One</button>`:`<p class="sm mut">Full community access is locked until verification. Contact: alumni office</p>`}
${S.reg==="action"?`<label>Upload degree certificate or ID (PDF, JPG or PNG, max 5 MB)</label><input id="vd" type="file" accept=".pdf,.jpg,.jpeg,.png"><br><br><button class="btn" onclick="upDoc()">Upload and resubmit</button>`:""}
<div class="row wr" style="margin-top:16px"><button class="btn s sm" onclick="guard(enter)">Check status</button><button class="btn s sm" onclick="signOut()">Sign out</button></div></div></div>`}
function upDoc(){guard(async()=>{const f=$("#vd").files[0];if(!f)return toast("Choose a file first");
  if(f.size>5*1024*1024)return toast("File is larger than 5 MB");if(!/^(image\/(jpeg|png)|application\/pdf)$/.test(f.type))return toast("Only PDF, JPG or PNG");
  const u=await currentUser(),path=`${u.id}/${Date.now()}-${f.name.replace(/[^\w.\-]/g,"_")}`;
  let r=await sb.storage.from("verification-docs").upload(path,f,{contentType:f.type});if(r.error)return toast(r.error.message);
  r=await sb.from("registrations").update({document_path:path,status:"pending"}).eq("user_id",u.id);if(r.error)return toast(r.error.message);
  toast("Document submitted");await enter()})}

/* ---------- start ---------- */
(async()=>{try{if(await currentUser())await enter();else R()}catch(e){toast(errMsg(e));R()}})();
