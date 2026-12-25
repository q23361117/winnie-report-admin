import { createHash } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { config, authorized, CHANNEL } from "@/lib/winnie-ai-pilot-core";
import { readPilotEvents } from "@/lib/winnie-ai-pilot";
import { adminDb } from "@/lib/firebase-admin";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const send=(body:object,status=200)=>NextResponse.json(body,{status,headers:{"Cache-Control":"no-store","X-Content-Type-Options":"nosniff"}});
const text=(value:unknown,max=100)=>typeof value==="string"?value.trim().slice(0,max):"";
function picture(value:unknown) {
  try {
    if(typeof value!=="string"||value.length>2048)return "";
    const u=new URL(value);
    return u.protocol==="https:"&&u.hostname==="profile.line-scdn.net"&&!u.username&&!u.password&&!u.port?u.href:"";
  } catch { return ""; }
}
function pictureStatus(v:unknown) { return picture(v)?"available":text(v,2048)?"unsupported":"missing"; }
async function readProfile(user:string) {
  // Same document ID derivation as existing LINE webhook. Read only, no collection scan.
  const key=createHash("sha256").update(user).digest("hex").slice(0,40);
  const d=(await adminDb.collection("pendingLineUsers").doc(key).get()).data();
  if(!d||d.lineUserId!==user)return null;
  const bound=d.bindingStatus==="bound"&&!!text(d.boundCustomerId);
  return {sender:user,displayName:text(d.displayName),pictureUrl:picture(d.pictureUrl),
    pictureStatus:pictureStatus(d.pictureUrl),adminAlias:text(d.adminAlias),customerCode:bound?text(d.boundCustomerCode):"",customerName:bound?text(d.boundCustomerName):""};
}
async function downloadAvatar(url:string) {
  if(!picture(url))return {avatarData:"",avatarFetch:"no-url"};
  try {
    const r=await fetch(url,{redirect:"error",cache:"no-store",signal:AbortSignal.timeout(4500)});
    if(!r.ok||!r.body)return {avatarData:"",avatarFetch:"http-"+r.status};
    const mime=(r.headers.get("content-type")||"").split(";")[0].toLowerCase().trim();
    if(!["image/jpeg","image/png","image/webp","image/gif"].includes(mime))return {avatarData:"",avatarFetch:"unsupported-format"};
    const max=256*1024;
    if(Number(r.headers.get("content-length")||0)>max)return {avatarData:"",avatarFetch:"too-large"};
    const reader=r.body.getReader();let n=0;const chunks:Uint8Array[]=[];
    while(true){const {done,value}=await reader.read();if(done)break;n+=value.byteLength;if(n>max){await reader.cancel();return {avatarData:"",avatarFetch:"too-large"};}chunks.push(value);}
    if(!n)return {avatarData:"",avatarFetch:"empty"};
    return {avatarData:"data:"+mime+";base64,"+Buffer.concat(chunks).toString("base64"),avatarFetch:"ok"};
  } catch { return {avatarData:"",avatarFetch:"unavailable"}; }
}
async function freshProfile(user:string): Promise<{
  status: string;
  displayName?: string;
  pictureUrl?: string;
  pictureStatus?: string;
  avatarData?: string;
  avatarFetch?: string;
  pictureHost?: string;
}> {
  const token=process.env.LINE_CHANNEL_ACCESS_TOKEN;
  if(!token)return {status:"credentials-missing"};
  try {
    const r=await fetch("https://api.line.me/v2/bot/profile/"+encodeURIComponent(user),{
      headers:{Authorization:"Bearer "+token},redirect:"error",cache:"no-store",signal:AbortSignal.timeout(6000)
    });
    if(!r.ok)return {status:"line-http-"+r.status};
    const v=await r.json();
    if(v.userId!==user)return {status:"identity-mismatch"};
    const url=picture(v.pictureUrl);
    let pictureHost="";try{pictureHost=new URL(v.pictureUrl).hostname.slice(0,100)}catch{}
    const image=await downloadAvatar(url);
    return {status:"ok",displayName:text(v.displayName),pictureUrl:url,pictureStatus:pictureStatus(v.pictureUrl),pictureHost,...image};
  } catch { return {status:"line-unavailable"}; }
}
// Explicit, authenticated media access. No URL supplied by the browser is fetched.
async function readMedia(user:string,messageId:string) {
  if(!/^[A-Za-z0-9_-]{1,100}$/.test(messageId))return send({ok:false},404);
  const events=await readPilotEvents(user);
  const m=events.find(e=>e.sender===user&&e.messageId===messageId&&e.mediaAvailable===true&&["image","audio","video"].includes(e.type));
  if(!m)return send({ok:false},404);
  const token=process.env.LINE_CHANNEL_ACCESS_TOKEN;
  if(!token)return send({ok:false,reason:"credentials-missing"},503);
  try {
    const preview=m.type==="video"||m.type==="image";
    const r=await fetch("https://api-data.line.me/v2/bot/message/"+encodeURIComponent(messageId)+"/content"+(preview?"/preview":""),{headers:{Authorization:"Bearer "+token},redirect:"error",cache:"no-store",signal:AbortSignal.timeout(8000)});
    if(!r.ok||!r.body)return send({ok:false,reason:"line-http-"+r.status},502);
    const mime=(r.headers.get("content-type")||"").split(";")[0].toLowerCase().trim();
    const allowed=preview?["image/jpeg","image/png","image/webp","image/gif"]:["audio/mp4","audio/mpeg","audio/aac","audio/wav","audio/x-wav","audio/ogg","audio/webm"];
    const max=1024*1024;
    if(!allowed.includes(mime)||Number(r.headers.get("content-length")||0)>max){await r.body.cancel();return send({ok:false,reason:"unsupported-or-too-large"},415);}
    const reader=r.body.getReader();let n=0;const chunks:Uint8Array[]=[];
    while(true){const {done,value}=await reader.read();if(done)break;n+=value.byteLength;if(n>max){await reader.cancel();return send({ok:false,reason:"too-large"},413);}chunks.push(value);}
    if(!n)return send({ok:false,reason:"empty"},502);
    return send({ok:true,messageId,mime,data:"data:"+mime+";base64,"+Buffer.concat(chunks).toString("base64")});
  }catch{return send({ok:false,reason:"unavailable"},502);}
}
export async function GET(request:NextRequest) {
  const cfg=config();
  if (!cfg || !authorized(request.headers.get("authorization"),cfg.token)) return send({ok:false},404);
  try {
    const media=request.nextUrl?.searchParams.get("media");
    if(media!==null&&media!==undefined)return await readMedia(cfg.user,media);
    const events=await readPilotEvents(cfg.user);
    // A profile lookup failure must not block receipt of already captured test messages.
    let profile: Awaited<ReturnType<typeof readProfile>> | undefined;
    if(events.length) {
      try { profile=await readProfile(cfg.user); }
      catch { console.warn("WINNIE_AI_PILOT_PROFILE_READ_FAILED"); }
    }
    // Manual request only, still restricted to the configured test sender, not a directory scan.
    const refresh=request.nextUrl?.searchParams.get("refreshProfile")==="1";
    const live=refresh&&events.length?await freshProfile(cfg.user):undefined;
    if(live?.status==="ok") profile={sender:cfg.user,displayName:live.displayName||profile?.displayName||"",
      adminAlias:profile?.adminAlias||"",customerCode:profile?.customerCode||"",customerName:profile?.customerName||"",
      pictureUrl:live.pictureUrl||"",pictureStatus:live.pictureStatus||"missing"};
    return send({ok:true,channelId:CHANNEL,events,...(profile===undefined?{}:{profile}),...(live?{profileRefresh:live.status,...(live.status==="ok"?{avatarData:live.avatarData||"",avatarFetch:live.avatarFetch||"unavailable",pictureHost:live.pictureHost||""}:{})}:{})});
  }
  catch { console.warn("WINNIE_AI_PILOT_PULL_FAILED"); return send({ok:false},503); }
}
