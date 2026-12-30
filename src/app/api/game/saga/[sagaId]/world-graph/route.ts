/**
 * 游戏本 · 世界图接口（2026-12-19 · 借鉴 InkOS Play 的时态图）
 *
 * GET /api/game/saga/[sagaId]/world-graph?sessionId=...
 *   → { ok, sagaId, round, graph, projection }
 *   · graph：最新一轮结算后的世界图（entities / edges / slots / events）
 *   · projection：给界面与提示词读的投影（时间、所在、在场、持有、状态、关系、证据、brief）
 *
 * 世界图由回合结算后的权威事实确定性重建并落库（见 world-graph-store.ts）；
 * 这里只读，不写。同一游戏本给了 sessionId 就按该会话取最新一轮，不给则取整个游戏本最新一轮。
 */

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getLatestWorldGraph } from "@/core/game/world-graph-store";

type Params = { params: Promise<{ sagaId: string }> };

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest, { params }: Params) {
  try {
    const { sagaId } = await params;
    const sessionId = request.nextUrl.searchParams.get("sessionId")?.trim() || null;

    if (sessionId) {
      const owned = await prisma.gameSession.findFirst({
        where: { id: sessionId, sagaId },
        select: { id: true },
      });
      if (!owned) {
        return NextResponse.json(
          { ok: false, error: "会话不属于这个游戏本" },
          { status: 404 }
        );
      }
    }

    const result = await getLatestWorldGraph(sagaId, { sessionId });
    if (!result) {
      return NextResponse.json(
        { ok: false, error: "尚未生成世界图（这个游戏本还没有结算过的回合）" },
        { status: 404 }
      );
    }

    return NextResponse.json({
      ok: true,
      sagaId,
      round: result.round,
      graph: result.graph,
      projection: result.projection,
    });
  } catch (error) {
    console.error("[api/game/world-graph] 读取失败", error);
    return NextResponse.json(
      { ok: false, error: error instanceof Error ? error.message : "读取世界图失败" },
      { status: 500 }
    );
  }
}
