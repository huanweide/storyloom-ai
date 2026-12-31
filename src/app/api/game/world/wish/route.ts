/**
 * 心愿板（v3.39.0）
 *   GET  /api/game/world/wish?sessionId=…
 *   POST { sessionId, action: "add" | "toggle" | "status" | "note" | "remove", ... }
 *
 * 只改 GameSession.extensions.wishes 一个键；读写走 parseExtensions / mergeExtensions，
 * 不会把引擎在别处改过的键（clock/plots/…）覆盖回去。
 */
import { NextResponse } from "next/server";
import { createHash } from "node:crypto";
import { stateWriter, StateWriteError } from "@/core/game/state-write";
import { parseWorldWish, wishSystem } from "@/core/game/world-wish";
import { wishAcknowledgment,type WorldWish } from "@/core/game/world-wish-data";
import { completeText } from "@/core/llm/game-client";
import { prisma } from "@/lib/prisma";
import { parseExtensions } from "@/core/game/session-extensions";
import {
  WISH_MAX,
  addWish,
  normalizeWishes,
  removeWish,
  setWishNote,
  setWishStatus,
  toggleMilestone,
  type WishStatus,
} from "@/core/game/wish-board";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const url = new URL(req.url);
  const sessionId = (url.searchParams.get("sessionId") || "").trim();
  if (!sessionId) return NextResponse.json({ ok: false, error: "缺少 sessionId" }, { status: 400 });
  const session = await prisma.gameSession.findUnique({ where: { id: sessionId }, select: { id: true, extensions: true, currentRound: true } });
  if (!session) return NextResponse.json({ ok: false, error: "找不到这个会话" }, { status: 404 });
  const ext = parseExtensions(session.extensions);
  return NextResponse.json({
    ok: true,
    wishes: normalizeWishes(ext.wishes),
    round: session.currentRound,
    day: ext.clock?.day ?? 1,
    wishMax: WISH_MAX,
  });
}

export async function POST(req: Request) {
  let body: any;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ ok: false, error: "请求格式不对" }, { status: 400 });
  }
  const sessionId = String(body?.sessionId || "").trim();
  if (!sessionId) return NextResponse.json({ ok: false, error: "缺少 sessionId" }, { status: 400 });
  const session = await prisma.gameSession.findUnique({ where: { id: sessionId }, select: {
    id: true, extensions: true, currentRound: true, sagaId:true,status:true,saga:{select:{playAsName:true}}
  } });
  if (!session) return NextResponse.json({ ok: false, error: "找不到这个会话" }, { status: 404 });
  const ext = parseExtensions(session.extensions);
  if (body?.action==="entrust") {
    if (!session.sagaId || session.sagaId!==body.sagaId || !session.currentRound || session.status!=="active")
      return NextResponse.json({ok:false,error:"请回到正在进行的章节。"}, {status:400});
    const text=typeof body.text==="string"?body.text.trim():"";
    const files:string[]=Array.isArray(body.files)?body.files.filter((s:unknown)=>typeof s==="string" && s.trim()):[];
    if(!text && !files.length) return NextResponse.json({ok:false,error:"请先写下愿望。"}, {status:400});
    if(files.length>24 || text.length+files.join("").length>80000)
      return NextResponse.json({ok:false,error:"愿笺过长，请分开写。"}, {status:413});
    const id=createHash("sha256").update(JSON.stringify([text,files])).digest("hex");
    const ack=()=>NextResponse.json({ok:true,message:wishAcknowledgment});
    if(ext.worldWishes?.some(w=>w.id===id)) return ack();
    try{
      const wish=await parseWorldWish(text,files,session.saga?.playAsName||"主角",id,
        input=>completeText(wishSystem,input,{json:true,temperature:0.2,maxTokens:6000}));
      const saved=await stateWriter.updateSession(sessionId,({ext:now})=>{
        const pending:WorldWish[]=now.worldWishes||[];
        if(pending.some(w=>w.id===id))return {result:true};
        if(pending.filter(w=>!w.done).length>=24)return {result:false};
        const recent=pending.filter(w=>w.done).slice(-10);
        return {patch:{worldWishes:[...recent,...pending.filter(w=>!w.done),wish]},result:true};
      });
      if(!saved.result)return NextResponse.json({ok:false,error:"尚有太多未了的心愿。"}, {status:409});
      return ack();
    }catch{
      return NextResponse.json({ok:false,error:"愿笺未收妥，请重试。"}, {status:422});
    }
  }
  try {
    const {result} = await stateWriter.updateSession(sessionId, current => {
      const round = current.round;
      const ext = current.ext;
      const day = ext.clock?.day;
      let wishes = normalizeWishes(ext.wishes);
      const action = String(body?.action || "");

      if (action === "add") {
        const res = addWish(wishes, { text: String(body?.text || ""), milestones: Array.isArray(body?.milestones) ? body.milestones : undefined, dueDay: Number(body?.dueDay) || undefined, round, day });
        if (res.error) throw new StateWriteError(res.error);
        wishes = res.wishes;
      } else if (action === "toggle") {
        wishes = toggleMilestone(wishes, String(body?.wishId || ""), String(body?.milestoneId || ""), round);
      } else if (action === "status") {
        const st = String(body?.status || "") as WishStatus;
        if (!["active", "done", "paused"].includes(st)) throw new StateWriteError("不认识的状态");
        wishes = setWishStatus(wishes, String(body?.wishId || ""), st, round);
      } else if (action === "note") {
        wishes = setWishNote(wishes, String(body?.wishId || ""), String(body?.note || ""), round);
      } else if (action === "remove") {
        wishes = removeWish(wishes, String(body?.wishId || ""));
      } else {
        throw new StateWriteError("不认识的动作");
      }

      return {patch:{wishes}, result:{ok:true, wishes, round, day}};
    });
    return NextResponse.json(result);
  } catch (error) {
    if (error instanceof StateWriteError) return NextResponse.json({ok:false,error:error.message},{status:error.status});
    throw error;
  }
}
