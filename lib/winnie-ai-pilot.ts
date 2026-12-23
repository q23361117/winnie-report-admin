import { adminDb } from "@/lib/firebase-admin";
import { config, hash, normalizeEvent, WINDOW, type PilotMessage } from "./winnie-ai-pilot-core";
const queue = (user:string) => adminDb.collection("winnieAiPilotV1").doc(hash(user)).collection("events");
export async function capturePilotEvents(events: Parameters<typeof normalizeEvent>[0][]) {
  const cfg=config(); if (!cfg) return;
  // One test sender only; no group messages, reply tokens, attachments, member/balance writes or API calls.
  for (const event of events.slice(0,50)) {
    const message=normalizeEvent(event,cfg.user);
    if (!message) continue;
    try {
      await queue(cfg.user).doc(hash(message.messageId)).create(message);
    } catch (e) {
      if ((e as {code?:number|string})?.code!==6 && (e as {code?:number|string})?.code!=="already-exists") console.warn("WINNIE_AI_PILOT_CAPTURE_FAILED");
    }
  }
}
export async function readPilotEvents(user:string): Promise<PilotMessage[]> {
  const snapshot=await queue(user).where("timestamp",">=",Date.now()-WINDOW).orderBy("timestamp","desc").limit(50).get();
  return snapshot.docs.map(d=>d.data() as PilotMessage).filter(m=>m.sender===user).reverse();
}
