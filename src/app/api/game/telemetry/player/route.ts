/**
 * GET /api/game/telemetry/player[?sagaId=...]
 * 玩家行为遥测汇总：选项分布、判定档位分布、流失轮次直方图、重开率等。
 * 与 TurnMetric（系统性能）互补：这里是「玩家在游戏里怎么走」。
 */
import { NextResponse } from "next/server";
import { getPlayerBehaviorSummary } from "@/core/game/player-telemetry";

export async function GET(req: Request) {
  try {
    const url = new URL(req.url);
    const sagaId = url.searchParams.get("sagaId") || undefined;
    const summary = await getPlayerBehaviorSummary(sagaId ? { sagaId } : undefined);
    return NextResponse.json({ ok: true, summary });
  } catch (e: unknown) {
    return NextResponse.json(
      { ok: false, error: e instanceof Error ? e.message : "玩家行为统计失败" },
      { status: 500 }
    );
  }
}
