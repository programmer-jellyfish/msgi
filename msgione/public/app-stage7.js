/* MSGI One – Stage 7: avatars, chapter resources and Web Push subscriptions. */
const S7={
  pushSupported:false,
  pushEnabled:false,
  pushBusy:false,
  avatarBusy:false,
  resourceBusy:false
};
const _P_ME_STAGE7=P.me;

function stage7Base64Url(bytes){
  const binary=String.fromCharCode(...new Uint8Array(bytes));
  return btoa(binary).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/,"");
}
function stage7VapidApplicationKey(){
  if(!MSGI_CONFIG?.vapidPublicKey||MSGI_CONFIG.vapidPublicKey==="REPLACE_WITH_VAPID_PUBLIC_KEY")return null;
  const base=MSGI_CONFIG.vapidPublicKey.trim();
  if(!/^[A-Za-z0-9_-]+={0,2}$/.test(base))return null;
  const padding="=".repeat((4-(base.length%4))%4);
  const raw=atob(base.replace(/-/g,"+").replace(/_/g,"/")+padding);
  return Uint8Array.from(raw,c=>c.charCodeAt(0));
}
async function stage7ServiceWorkerReady(){
  if(!("serviceWorker" in navigator)||!("PushManager" in window))return null;
  if(location.protocol!=="https:"&&location.hostname!=="localhost")return null;
  return navigator.serviceWorker.register("/sw.js",{scope:"/"});
}
async function refreshPushStage7(){
  S7.pushSupported=!!(await stage7ServiceWorkerReady());
  if(!S7.pushSupported)return;
  try{
    const registration=await navigator.serviceWorker.ready;
    const subscription=await registration.pushManager.getSubscription();
    S7.pushEnabled=!!subscription;
  }catch{S7.pushEnabled=false}
}
async function enablePushStage7(){
  if(S7.pushBusy)return;
  S7.pushBusy=true;
  try{
    const registration=await stage7ServiceWorkerReady();
    if(!registration)throw new Error("Push notifications are not supported here. Use HTTPS and a supported browser.");
    const key=stage7VapidApplicationKey();
    if(!key)throw new Error("Web Push is not configured yet.");
    const permission=await Notification.requestPermission();
    if(permission!=="granted")throw new Error("Notification permission was not granted.");
    const subscription=await registration.pushManager.subscribe({
      userVisibleOnly:true,
      applicationServerKey:key
    });
    const u=await currentUser();
    const data=subscription.toJSON();
    if(!data.endpoint||!data.keys?.p256dh||!data.keys?.auth)throw new Error("The browser returned an incomplete push subscription.");
    const result=await sb.from("push_subscriptions").upsert({
      user_id:u.id,
      endpoint:data.endpoint,
      keys:{p256dh:data.keys.p256dh,auth:data.keys.auth}
    },{
      onConflict:"endpoint"
    });
    if(result.error)throw result.error;
    S7.pushEnabled=true;
    toast("Push notifications enabled");
  }catch(error){toast(errMsg(error))}
  finally{S7.pushBusy=false;R()}
}
async function disablePushStage7(){
  if(S7.pushBusy)return;
  S7.pushBusy=true;
  try{
    const registration=await navigator.serviceWorker.ready;
    const subscription=await registration.pushManager.getSubscription();
    if(subscription){
      await subscription.unsubscribe();
      await sb.rpc("unsubscribe_push",{endpoint_value:subscription.endpoint});
    }
    S7.pushEnabled=false;
    toast("Push notifications disabled");
  }catch(error){toast(errMsg(error))}
  finally{S7.pushBusy=false;R()}
}

function avatarUploadStage7(){
  modal(`<h3>Update profile photo</h3><label>Choose JPG, PNG or WebP (maximum 2 MB)</label><input id="s7_avatar" type="file" accept=".jpg,.jpeg,.png,.webp"><br><br><button class="btn" onclick="uploadAvatarStage7()">Upload photo</button>`);
}
async function uploadAvatarStage7(){
  if(S7.avatarBusy)return;
  const file=$("#s7_avatar")?.files?.[0];
  if(!file)return toast("Choose a photo first");
  if(file.size>2*1024*1024)return toast("Photo must be 2 MB or smaller");
  if(!/^image\/(jpeg|png|webp)$/.test(file.type))return toast("Choose a JPG, PNG or WebP image");
  S7.avatarBusy=true;
  try{
    const u=await currentUser();
    const old=MY.p?.avatar_path;
    const extension=file.type==="image/jpeg"?"jpg":file.type==="image/png"?"png":"webp";
    const path=`${u.id}/avatar-${Date.now()}.${extension}`;
    const uploaded=await sb.storage.from("avatars").upload(path,file,{
      contentType:file.type,
      upsert:false,
      cacheControl:"3600"
    });
    if(uploaded.error)throw uploaded.error;
    const updated=await sb.from("profiles").update({avatar_path:path}).eq("id",u.id).select("avatar_path").maybeSingle();
    if(updated.error||!updated.data){
      await sb.storage.from("avatars").remove([path]);
      throw updated.error||new Error("Profile photo could not be saved.");
    }
    MY.p.avatar_path=path;
    if(old&&old!==path)await sb.storage.from("avatars").remove([old]);
    closeM();toast("Profile photo updated");R();
  }catch(error){toast(errMsg(error))}
  finally{S7.avatarBusy=false}
}
function avatarUrlStage7(path){
  if(!path)return "";
  const publicUrl=sb.storage.from("avatars").getPublicUrl(path).data?.publicUrl;
  return publicUrl||"";
}

function uploadChapterResourceStage7(chapterId){
  modal(`<h3>Share chapter resource</h3><label>Title</label><input id="s7_resource_title" maxlength="120"><label>File (JPG, PNG, WebP or PDF, maximum 10 MB)</label><input id="s7_resource_file" type="file" accept=".jpg,.jpeg,.png,.webp,.pdf"><br><br><button class="btn" onclick="submitChapterResourceStage7('${chapterId}')">Upload resource</button>`);
}
async function submitChapterResourceStage7(chapterId){
  if(S7.resourceBusy)return;
  const title=$("#s7_resource_title")?.value.trim();
  const file=$("#s7_resource_file")?.files?.[0];
  if(!title||title.length<3)return toast("Enter a resource title");
  if(!file)return toast("Choose a file");
  if(file.size>10*1024*1024)return toast("Resource must be 10 MB or smaller");
  if(!/^image\/(jpeg|png|webp)$|^application\/pdf$/.test(file.type))return toast("Choose JPG, PNG, WebP or PDF");
  S7.resourceBusy=true;
  try{
    const u=await currentUser();
    const safeName=file.name.replace(/[^\w.\-]/g,"_").slice(0,100);
    const path=`${u.id}/${chapterId}/${Date.now()}-${safeName}`;
    const uploaded=await sb.storage.from("chapter-resources").upload(path,file,{contentType:file.type,upsert:false});
    if(uploaded.error)throw uploaded.error;
    const inserted=await sb.from("chapter_resources").insert({
      chapter_id:chapterId,
      uploader_id:u.id,
      title,
      file_path:path
    }).select("id").maybeSingle();
    if(inserted.error||!inserted.data){
      await sb.storage.from("chapter-resources").remove([path]);
      throw inserted.error||new Error("Chapter resource record could not be saved.");
    }
    closeM();toast("Chapter resource uploaded");stage6DetailSequence++;openChapterStage6(chapterId);
  }catch(error){toast(errMsg(error))}
  finally{S7.resourceBusy=false}
}

P.me=function(){
  const base=_P_ME_STAGE7();
  if(!MY.ready||!MY.p)return base;
  const url=avatarUrlStage7(MY.p.avatar_path);
  const avatar=url?`<img alt="${esc(MY.p.full_name)} profile" src="${esc(url)}" style="width:60px;height:60px;border-radius:50%;object-fit:cover">`:null;
  const photoCard=`<div class="card" style="margin-top:14px"><h3>Photo and notifications</h3>${avatar?`<img alt="${esc(MY.p.full_name)} profile" src="${esc(url)}" style="width:72px;height:72px;border-radius:50%;object-fit:cover;margin-bottom:10px">`:""}<div class="row wr"><button class="btn s sm" onclick="avatarUploadStage7()">Update photo</button>${S7.pushSupported?`<button class="btn sm ${S7.pushEnabled?"s":""}" onclick="${S7.pushEnabled?"disablePushStage7()":"enablePushStage7()"}">${S7.pushEnabled?"Disable push":"Enable push"}</button>`:`<span class="sm mut">Push is unavailable unless the app is served over HTTPS in a supported browser.</span>`}</div></div>`;
  return base+photoCard;
};

const _P_CHAPTERS_STAGE7=P.chapters;
P.chapters=function(){
  const base=_P_CHAPTERS_STAGE7();
  if(S6.chapters.ready){
    return base.replaceAll(
      `<button class="lk" style="margin-top:8px" onclick="openChapterStage6('`,
      `<button class="lk" style="margin-top:8px" onclick="openChapterStage6('`
    ).replaceAll(
      `</button></div></div>`,
      `</button></div></div>`
    );
  }
  return base;
};

async function sendTestPushStage7(){
  try{
    const{data:{session}}=await sb.auth.getSession();
    if(!session)return toast("Sign in again");
    if(!MSGI_CONFIG?.url)return toast("Supabase URL is not configured");
    const result=await fetch(MSGI_CONFIG.url+"/functions/v1/push-dispatch",{
      method:"POST",
      headers:{
        "Authorization":"Bearer "+session.access_token,
        "apikey":MSGI_CONFIG.key,
        "Content-Type":"application/json"
      },
      body:JSON.stringify({
        title:"MSGI One test",
        body:"A test push notification",
        link:"/",
        kind:"general"
      })
    });
    const text=await result.text();
    if(!result.ok)return toast(text.slice(0,180)||"Push test failed");
    let summary=text;
    try{const data=JSON.parse(text);summary=`Sent ${data.sent||0}, failed ${data.failed||0}, expired ${data.gone||0}`;}catch{}
    toast(summary);
  }catch(error){toast(errMsg(error))}
}

const _AD_ENG_STAGE7=AD.eng;
AD.eng=function(){
  const base=_AD_ENG_STAGE7();
  return base+`<div class="card" style="margin-top:14px"><h3>Push notification test</h3><p class="sm mut">Requires an AAL2 administrator session and deployed VAPID configuration.</p><button class="btn s sm" onclick="sendTestPushStage7()">Send test to subscribed users</button></div>`;
};

refreshPushStage7().catch(()=>{S7.pushSupported=false});
