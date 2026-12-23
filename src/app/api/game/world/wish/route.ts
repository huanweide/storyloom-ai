/**
 * 心愿板（v3.39.0）
 *   GET  /api/game/world/wish?sessionId=…
 *   POST { sessionId, action: "add" | "toggle" | "status" | "note" | "remove", ... }
 *
 * 只改 GameSession.extensions.wishes 一个键；读写走 parseExtensions / mergeExtensions，
 * 不会把引擎在别处改过的键（clock/plots/…）覆盖回去。
 */
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { mergeExtensions, parseExtensions } from "@/core/game/session-extensions";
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
  const session = await prisma.gameSession.findUnique({ where: { id: sessionId }, select: { id: true, extensions: true, currentRound: true } });
  if (!session) return NextResponse.json({ ok: false, error: "找不到这个会话" }, { status: 404 });
  const ext = parseExtensions(session.extensions);
  const round = session.currentRound;
  const day = ext.clock?.day;
  let wishes = normalizeWishes(ext.wishes);
  const action = String(body?.action || "");

  if (action === "add") {
    const res = addWish(wishes, { text: String(body?.text || ""), milestones: Array.isArray(body?.milestones) ? body.milestones : undefined, dueDay: Number(body?.dueDay) || undefined, round, day });
    if (res.error) return NextResponse.json({ ok: false, error: res.error }, { status: 400 });
    wishes = res.wishes;
  } else if (action === "toggle") {
    wishes = toggleMilestone(wishes, String(body?.wishId || ""), String(body?.milestoneId || ""), round);
  } else if (action === "status") {
    const st = String(body?.status || "") as WishStatus;
    if (!["active", "done", "paused"].includes(st)) return NextResponse.json({ ok: false, error: "不认识的状态" }, { status: 400 });
    wishes = setWishStatus(wishes, String(body?.wishId || ""), st, round);
  } else if (action === "note") {
    wishes = setWishNote(wishes, String(body?.wishId || ""), String(body?.note || ""), round);
  } else if (action === "remove") {
    wishes = removeWish(wishes, String(body?.wishId || ""));
  } else {
    return NextResponse.json({ ok: false, error: "不认识的动作" }, { status: 400 });
  }

  const nextExt = mergeExtensions(session.extensions, { wishes });
  await prisma.gameSession.update({ where: { id: sessionId }, data: { extensions: nextExt as any } });
  return NextResponse.json({ ok: true, wishes: normalizeWishes(wishes), round, day });
}
