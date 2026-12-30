/**
 * 剧情推演（非正史多分支推演）接口（W14）。
 *
 * GET  /api/forecast?projectId=…&nodeId=…   → 列出推演（读时按当前正典指纹标过期）
 * POST /api/forecast { projectId, divergence, nodeId?, branchCount?, horizon? }
 *                                          → 生成一份新的推演并落库（只写推演表，不动正文/事实）
 */
import { NextResponse } from "next/server";
import {
  ForecastInputError,
  ForecastOutputError,
  generateNarrativeForecast,
  listNarrativeForecasts,
} from "@/core/pipeline/forecast-service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    const projectId = url.searchParams.get("projectId");
    if (!projectId) {
      return NextResponse.json({ ok: false, error: "缺少 projectId" }, { status: 400 });
    }
    const nodeId = url.searchParams.get("nodeId") || undefined;
    const forecasts = await listNarrativeForecasts({ projectId, nodeId });
    return NextResponse.json({ ok: true, forecasts });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "读取推演失败" },
      { status: 500 },
    );
  }
}

export async function POST(request: Request) {
  try {
    const body = await request.json().catch(() => ({}));
    const projectId = typeof body.projectId === "string" ? body.projectId : "";
    const divergence = typeof body.divergence === "string" ? body.divergence : "";
    if (!projectId) {
      return NextResponse.json({ ok: false, error: "缺少 projectId" }, { status: 400 });
    }
    if (!divergence.trim()) {
      return NextResponse.json({ ok: false, error: "需要给出分歧点：此刻换一个选择，会怎样？" }, { status: 400 });
    }
    const forecast = await generateNarrativeForecast({
      projectId,
      divergence,
      nodeId: typeof body.nodeId === "string" ? body.nodeId : null,
      branchCount: typeof body.branchCount === "number" ? body.branchCount : undefined,
      horizon: typeof body.horizon === "number" ? body.horizon : undefined,
    });
    return NextResponse.json({ ok: true, forecast });
  } catch (err) {
    if (err instanceof ForecastInputError) {
      return NextResponse.json({ ok: false, error: err.message }, { status: 400 });
    }
    if (err instanceof ForecastOutputError) {
      return NextResponse.json({ ok: false, error: err.message }, { status: 422 });
    }
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "生成推演失败" },
      { status: 500 },
    );
  }
}
