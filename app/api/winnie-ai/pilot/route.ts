import { NextRequest, NextResponse } from "next/server";
import { config, authorized, CHANNEL } from "@/lib/winnie-ai-pilot-core";
import { readPilotEvents } from "@/lib/winnie-ai-pilot";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const send=(body:object,status=200)=>NextResponse.json(body,{status,headers:{"Cache-Control":"no-store","X-Content-Type-Options":"nosniff"}});
export async function GET(request:NextRequest) {
  const cfg=config();
  if (!cfg || !authorized(request.headers.get("authorization"),cfg.token)) return send({ok:false},404);
  try { return send({ok:true,channelId:CHANNEL,events:await readPilotEvents(cfg.user)}); }
  catch { console.warn("WINNIE_AI_PILOT_PULL_FAILED"); return send({ok:false},503); }
}
