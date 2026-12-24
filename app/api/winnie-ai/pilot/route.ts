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
async function readProfile(user:string) {
  // Same document ID derivation as existing LINE webhook. Read only, no collection scan.
  const key=createHash("sha256").update(user).digest("hex").slice(0,40);
  const d=(await adminDb.collection("pendingLineUsers").doc(key).get()).data();
  if(!d||d.lineUserId!==user)return null;
  const bound=d.bindingStatus==="bound"&&!!text(d.boundCustomerId);
  return {sender:user,displayName:text(d.displayName),pictureUrl:picture(d.pictureUrl),
    adminAlias:text(d.adminAlias),customerCode:bound?text(d.boundCustomerCode):"",customerName:bound?text(d.boundCustomerName):""};
}
export async function GET(request:NextRequest) {
  const cfg=config();
  if (!cfg || !authorized(request.headers.get("authorization"),cfg.token)) return send({ok:false},404);
  try {
    const events=await readPilotEvents(cfg.user);
    // A profile lookup failure must not block receipt of already captured test messages.
    let profile: Awaited<ReturnType<typeof readProfile>> | undefined;
    if(events.length) {
      try { profile=await readProfile(cfg.user); }
      catch { console.warn("WINNIE_AI_PILOT_PROFILE_READ_FAILED"); }
    }
    return send({ok:true,channelId:CHANNEL,events,...(profile===undefined?{}:{profile})});
  }
  catch { console.warn("WINNIE_AI_PILOT_PULL_FAILED"); return send({ok:false},503); }
}
