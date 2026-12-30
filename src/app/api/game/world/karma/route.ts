/**
 * 因果账（v3.41.0 改）
 *   GET  /api/game/world/karma?sessionId=…   → 只读：从 promises / npcEvents / socialLog / links 真实派生
 *   POST                                     → 已停用（403）
 *
 * 斯瑞（2026-12-20）：「注意因果，这是有真实作为承托的，你因果想清就可以清？」「不是想消除就可以消除掉的」
 * 因果账是「别人记在心里的账」，不是玩家的待办清单：
 *  · 你点了「已清」——对方心里未必清；你点了「未了」——事情过去了就是过去了。
 *  · 只有真实的作为能改它：约定被履行（promise_kept → 自动 settled）、约定被违背（promise_broken → broken）、
 *    新的恩/仇真实发生（help / gift / betray / fight / sever…）——这些都由正文与传音里的实际经过生成。
 * 所以这里不再接受玩家手标状态；旧的 karmaSettled 覆盖一律忽略。
 */
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { parseExtensions } from "@/core/game/session-extensions";
import { deriveKarmaLedger, karmaDue } from "@/core/game/karma-ledger";
import { buildUnifiedGrudgeLedger } from "@/core/game/unified-grudge";
import { buildUnifiedPromises, promisesForKarma } from "@/core/game/promise-sync";
import { loadCapsules } from "@/core/game/capsule-memory";
import { normalizePartyBuffs, normalizePartyMembers } from "@/core/game/town-gameplay";
import { normalizeShopBuffs } from "@/core/game/world-status";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  try {
    const url = new URL(req.url);
    const sessionId = (url.searchParams.get("sessionId") || "").trim();
    if (!sessionId) return NextResponse.json({ ok: false, error: "缺少 sessionId" }, { status: 400 });
    const session = await prisma.gameSession.findUnique({
      where: { id: sessionId },
      select: { id: true, sagaId: true, extensions: true, currentRound: true, saga: { select: { playAsName: true } } },
    });
    if (!session) return NextResponse.json({ ok: false, error: "找不到这个会话" }, { status: 404 });
    const ext = parseExtensions(session.extensions);
    const playerName = session.saga?.playAsName || "";
    // v3.92.0（P2）：因果账同时认对话约定与商铺/任务约定（统一镜像，同 id 不重复记）。
    const promises = promisesForKarma({ promises: ext.promises, tradeContracts: ext.tradeContracts, playerName });
    const ledger = deriveKarmaLedger({ promises, events: ext.npcEvents, socialLog: ext.socialLog, links: ext.links });
    const grudgeLedger = buildUnifiedGrudgeLedger({
      playerName,
      promises,
      events: ext.npcEvents,
      socialLog: ext.socialLog,
      links: ext.links,
      plots: ext.plots,
    });
    const capsules = session.sagaId ? loadCapsules(session.sagaId, { sessionId: session.id, limit: 30 }) : [];
    const extRec = ext as unknown as Record<string, unknown>;
    return NextResponse.json({
      ok: true,
      ledger,
      grudgeLedger,
      /** 统一约定视图：active / fulfilled / broken（对话约定 + 商铺/任务契约） */
      promises: buildUnifiedPromises({ promises: ext.promises, tradeContracts: ext.tradeContracts, playerName }),
      capsules,
      partyMembers: normalizePartyMembers(extRec.partyMembers),
      partyBuffs: normalizePartyBuffs(extRec.partyBuffs),
      shopBuffs: normalizeShopBuffs(extRec.shopBuffs),
      due: karmaDue(ledger, session.currentRound).map((e) => e.id),
      settled: {},
      round: session.currentRound,
      playerName,
      note: "这本账是别人记在心里的：恩、怨、应下的、欠下的、背弃的——都由真事记上，也由真事了清。这里只给你看，不能手改。",
    });
  } catch (e: any) {
    return NextResponse.json({ ok: false, error: String(e?.message || e).slice(0, 200) }, { status: 500 });
  }
}

export async function POST() {
  return NextResponse.json({
    ok: false,
    error: "因果账不能手改。清不清、了没了，要由故事里真实发生的事说了算——把欠的还上、把应下的做到、把仇怨解开，账自然会变。",
  }, { status: 403 });
}
