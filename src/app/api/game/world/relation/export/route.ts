/**
 * POST /api/game/world/relation/export —— 把一段推演记进正文，和正文同一份记忆（v3.75.0）
 *
 * 写进最新一轮 GameState.narrative：主叙事后续回合和退出收尾读的都是它，
 * 导出整章时也会一并带走。再记一条人物来往事件，让不在场的人也听说。
 * 这里不是可选的番外，不设字数上限；上限只属于正文生成，不收走她已经记住的事。
 */

import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { stateWriter } from "@/core/game/state-write";
import { appendEvent } from "@/core/game/world-memory";
import { buildExportBlock, sceneKindLabel } from "@/core/game/relation-scene";

export async function POST(req: Request) {
  try {
    const body = await req.json().catch(() => ({}));
    const sessionId = String(body.sessionId || "").trim();
    const target = String(body.with || body.target || "").trim().slice(0, 30);
    const title = String(body.title || "").trim().slice(0, 60);
    const kind = String(body.kind || "now");
    const prompt = String(body.prompt || "").trim().slice(0, 1200);
    const reply = String(body.reply || "").trim().slice(0, 1600);
    const outcome = String(body.outcome || "").trim().slice(0, 1200);
    if (!sessionId) return NextResponse.json({ ok: false, error: "缺少 sessionId" }, { status: 400 });
    let block = String(body.text || "").trim().slice(0, 6000);
    if (!block) {
      if (!prompt && !reply) return NextResponse.json({ ok: false, error: "没有可收录的推演内容。" }, { status: 400 });
      block = buildExportBlock({ kind, title: title || sceneKindLabel(kind), targetName: target || "她", prompt, reaction: { npcSay: reply || "……", npcBody: "", mood: String(body.mood || "") }, outcome });
    }
    if (!block.startsWith("【推演")) {
      block = buildExportBlock({ kind, title: title || sceneKindLabel(kind), targetName: target || "她", prompt, reaction: { npcSay: reply || block, npcBody: "", mood: String(body.mood || "") }, outcome });
    }

    const session = await prisma.gameSession.findUnique({
      where: { id: sessionId },
      select: {
        id: true, currentRound: true, totalWords: true,
        states: { orderBy: { round: "desc" }, take: 1, select: { id: true, round: true, narrative: true } },
      },
    });
    if (!session) return NextResponse.json({ ok: false, error: "找不到这一局。" }, { status: 404 });
    const last = session.states[0];
    if (!last) {
      return NextResponse.json({ ok: false, error: "这一局还没有落笔的正文。先在主叙事里走一回合，再把推演记进去。" }, { status: 400 });
    }
    if ((last.narrative || "").includes(block)) {
      return NextResponse.json({ ok: true, exported: true, already: true, round: last.round, wordCount: (last.narrative || "").length });
    }
    const nextNarrative = `${last.narrative || ""}${(last.narrative || "").trim() ? "\n\n" : ""}${block}`;
    await prisma.$transaction([
      prisma.gameState.update({ where: { id: last.id }, data: { narrative: nextNarrative, wordCount: nextNarrative.length } }),
      prisma.gameSession.update({ where: { id: sessionId }, data: { totalWords: { increment: block.length } } }),
    ]);

    // 与正文同等权重的人物记忆：不在场的人也会从来往事件里听说；写失败不回滚正文。
    try {
      await stateWriter.updateSession(sessionId, ({ ext, round }) => {
        const who = Array.from(new Set(["主角", ...(target && target !== "主角" ? [target] : [])]));
        const line = `推演入正文 · ${title || sceneKindLabel(kind)}：${String(reply || prompt || block).replace(/\s+/g, " ").slice(0, 110)}`;
        return {
          patch: { npcEvents: appendEvent(ext.npcEvents, { line, kind: "talk", who, knownBy: who, round: round || last.round, weight: "notable", seed: 75 }) },
          result: null,
        };
      });
    } catch (e) {
      console.error("[relation/export] 人物记忆事件没记上:", e);
    }
    return NextResponse.json({ ok: true, exported: true, round: last.round, wordCount: nextNarrative.length });
  } catch (e) {
    console.error("[relation/export] error:", e);
    return NextResponse.json({ ok: false, error: "这段推演没写进正文。" }, { status: 500 });
  }
}
