/**
 * 幕后台面（v3.39.0；v3.41.0 收权）：暗中图谋 / 气运 buff —— 给界面看的只读汇总。
 *   GET  /api/game/world/board?sessionId=…
 *   POST → 已停用（403）
 *
 * 斯瑞（2026-12-20）：「宗门也是…不是想加入就可以，想加贡献就可以」「不是想消除就可以消除掉的」
 * 所以 v3.41.0 起：
 *  · 「加入势力」不再点一下就成了——改走 /api/game/world/faction 的投帖（语义裁断，对方点头才算）；
 *  · 「记功 +20」按钮拿掉——贡献只从真实的 NpcEvent / socialLog / 兑现的约定里算（deriveFactionContribution）；
 *  · 图谋的收网与失败由故事里的真事决定，不能由玩家手点销账。
 */
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { parseExtensions } from "@/core/game/session-extensions";
import { normalizePlots, plotsTargeting } from "@/core/game/world-plots";
import { buildUnifiedGrudgeLedger } from "@/core/game/unified-grudge";
import { normalizeAuraBuffs } from "@/core/game/aura-buffs";

export const dynamic = "force-dynamic";

async function load(sessionId: string) {
  return prisma.gameSession.findUnique({
    where: { id: sessionId },
    select: { id: true, extensions: true, currentRound: true, saga: { select: { playAsName: true } } },
  });
}

export async function GET(req: Request) {
  const url = new URL(req.url);
  const sessionId = (url.searchParams.get("sessionId") || "").trim();
  if (!sessionId) return NextResponse.json({ ok: false, error: "缺少 sessionId" }, { status: 400 });
  const session = await load(sessionId);
  if (!session) return NextResponse.json({ ok: false, error: "找不到这个会话" }, { status: 404 });
  const ext = parseExtensions(session.extensions);
  const playerName = session.saga?.playAsName || "";
  const plots = normalizePlots(ext.plots);
  const grudgeLedger = buildUnifiedGrudgeLedger({
    playerName,
    promises: ext.promises,
    events: ext.npcEvents,
    socialLog: ext.socialLog,
    links: ext.links,
    plots,
  });
  return NextResponse.json({
    ok: true,
    playerName,
    round: session.currentRound,
    plots,
    grudgeLedger,
    plotsMine: plotsTargeting(ext.plots, playerName),
    auras: normalizeAuraBuffs(ext.auraBuffs),
  });
}

export async function POST() {
  return NextResponse.json({
    ok: false,
    error: "这些不能手点：加入势力请到「势力」里投帖（由对方裁断）；功绩只认真实作为；图谋的成败也由故事里的真事来定。",
  }, { status: 403 });
}
