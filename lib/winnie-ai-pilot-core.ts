import { createHash, timingSafeEqual } from "node:crypto";
export const CHANNEL = "2010746043";
export const WINDOW = 24 * 60 * 60 * 1000;
const uid = (v: unknown): v is string => typeof v === "string" && /^U[0-9a-f]{32}$/i.test(v);
const id = (v: unknown): v is string => typeof v === "string" && /^[A-Za-z0-9_-]{1,100}$/.test(v);
export const hash = (v: string) => createHash("sha256").update(v).digest("hex");
export function config(env = process.env) {
  const user = env.WINNIE_AI_TEST_USER_ID?.trim();
  const token = env.WINNIE_AI_PULL_TOKEN?.trim();
  if (env.WINNIE_AI_CAPTURE_MODE !== "pilot" || !uid(user) || !token || !/^[a-f0-9]{64}$/i.test(token)) return null;
  return { user, token };
}
export function authorized(header: string | null, token: string) {
  const given = Buffer.from(header || "");
  const expected = Buffer.from("Bearer " + token);
  return given.length === expected.length && timingSafeEqual(given, expected);
}
type EventLike = {
  type?: string; mode?: string; webhookEventId?: string; timestamp?: number;
  source?: {type?: string; userId?: string};
  message?: {id?: string; type?: string; text?: string; title?: string; address?: string; latitude?: number; longitude?: number; stickerId?: string; packageId?: string; stickerResourceType?: string; duration?: number; fileName?: string; fileSize?: number; contentProvider?: {type?: string}};
};
export type PilotMessage = { eventId: string; messageId: string; sender: string; timestamp: number; type: string; text?: string; address?: string; title?: string; latitude?: number; longitude?: number; stickerId?: string; packageId?: string; stickerResourceType?: string; duration?: number; fileName?: string; fileSize?: number; mediaAvailable?: boolean };
export function normalizeEvent(e: EventLike, user: string, now = Date.now()): PilotMessage | null {
  if (!uid(user) || e?.type !== "message" || e.mode === "standby" || e.source?.type !== "user" || e.source.userId !== user) return null;
  const m = e.message;
  if (!m || !id(e.webhookEventId) || !id(m.id) || !Number.isSafeInteger(e.timestamp) || e.timestamp! < now-WINDOW || e.timestamp! > now+60000) return null;
  const base = {eventId:e.webhookEventId,messageId:m.id,sender:user,timestamp:e.timestamp!,type:m.type || ""};
  if (m.type==="text") return typeof m.text==="string" && m.text.trim() && m.text.length<=1000 ? {...base,text:m.text} : null;
  if (m.type==="location") {
    if (typeof m.latitude!=="number" || typeof m.longitude!=="number" || !Number.isFinite(m.latitude) || !Number.isFinite(m.longitude) || Math.abs(m.latitude)>90 || Math.abs(m.longitude)>180) return null;
    return {...base,address:typeof m.address==="string"?m.address.slice(0,200):"",title:typeof m.title==="string"?m.title.slice(0,100):"",latitude:m.latitude,longitude:m.longitude};
  }
  if (m.type==="sticker") {
    if (!id(m.stickerId) || !id(m.packageId)) return null;
    return {...base,stickerId:m.stickerId,packageId:m.packageId,stickerResourceType:typeof m.stickerResourceType==="string"?m.stickerResourceType.slice(0,40):""};
  }
  if (["image","audio","video","file"].includes(m.type || "")) {
    const mediaAvailable=m.contentProvider?.type==="line" || (m.contentProvider===undefined && m.type==="file");
    return {...base,mediaAvailable,...(typeof m.duration==="number"&&Number.isSafeInteger(m.duration)&&m.duration>=0?{duration:m.duration}:{}),
      ...(m.type==="file"&&typeof m.fileName==="string"?{fileName:m.fileName.slice(0,200)}:{}),
      ...(m.type==="file"&&typeof m.fileSize==="number"&&Number.isSafeInteger(m.fileSize)&&m.fileSize>=0?{fileSize:m.fileSize}:{})};
  }
  return null;
}
