import { NextRequest } from "next/server";
import { adminDb } from "@/lib/firebase-admin";
import { config, authorized, CHANNEL, hash, WINDOW, type PilotMessage } from "@/lib/winnie-ai-pilot-core";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;
export async function GET(request: NextRequest) {
  const cfg = config();
  if (!cfg || !authorized(request.headers.get("authorization"), cfg.token)) return new Response(null,{status:404,headers:{"Cache-Control":"no-store"}});
  const user=cfg.user;
  let cleanup=()=>{};
  const encoder=new TextEncoder();
  const stream=new ReadableStream<Uint8Array>({
    start(controller) {
      let closed=false, unsubscribe: (()=>void)|undefined, heartbeat: ReturnType<typeof setInterval>|undefined, expiry: ReturnType<typeof setTimeout>|undefined;
      const close=()=>{if(closed)return;closed=true;unsubscribe?.();if(heartbeat)clearInterval(heartbeat);if(expiry)clearTimeout(expiry);request.signal.removeEventListener("abort",close);try{controller.close()}catch{}};
      cleanup=close;
      const send=(value:object)=>{if(closed)return;try{if((controller.desiredSize??0)<-8){close();return}controller.enqueue(encoder.encode(JSON.stringify(value)+"\n"))}catch{close()}};
      if(request.signal.aborted){close();return}
      request.signal.addEventListener("abort",close,{once:true});
      heartbeat=setInterval(()=>send({kind:"heartbeat"}),10000);
      expiry=setTimeout(close,48000);
      send({kind:"hello",channelId:CHANNEL});
      try {
        unsubscribe=adminDb.collection("winnieAiPilotV1").doc(hash(user)).collection("events")
          .where("timestamp",">=",Date.now()-WINDOW).orderBy("timestamp","desc").limit(50)
          .onSnapshot(snapshot=>{
            const events=snapshot.docs.map(d=>d.data() as PilotMessage).filter(m=>m.sender===user&&m.timestamp>=Date.now()-WINDOW).reverse();
            send({kind:"snapshot",channelId:CHANNEL,events});
          },()=>{send({kind:"unavailable"});close()});
        if(closed)unsubscribe();
      } catch {send({kind:"unavailable"});close()}
    },
    cancel(){cleanup()}
  });
  return new Response(stream,{headers:{"Content-Type":"application/x-ndjson; charset=utf-8","Cache-Control":"no-store, no-transform","X-Content-Type-Options":"nosniff","X-Accel-Buffering":"no"}});
}
