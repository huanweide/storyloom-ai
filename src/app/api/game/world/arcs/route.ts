/**
 * /api/game/world/arcs —— 故事弧（长期事件 / 长期资源渠道 / 随机事件）
 *
 * GET  ?sessionId=...
 *   首次进入按会话 + 轮次确定性地播下三条弧（长期事件 / 长期资源渠道 / 随机事件各一），
 *   推一拍阶段，把新出的事写进「世界事实簿」（worldFacts），返回玩家视图。
 * POST { sessionId, action: "advance" | "enter", arcId? }
 *   advance：轮次 +1 再推一拍，并新起一条随机事件；
 *   enter：玩家入局（stage → active），且真的动身去那处地方（地点账 current 改过去）。
 *
 * 推进逻辑在 core/game/world-arcs-turn.ts（与引擎回合收尾共用一份），这里只管读写。
 */
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { mergeExtensions, parseExtensions } from "@/core/game/session-extensions";
import { normalizeClock } from "@/core/game/world-clock";
import { normalizePlaces, travelTo } from "@/core/game/place-ledger";
import { factsKnownBy, normalizeFacts, playerFacts } from "@/core/game/world-facts";
import { ARC_STANCE_LABEL, arcView, readArcs, type WorldArc } from "@/core/game/world-arcs";
import { advanceWorldArcs, type ArcTurnResult } from "@/core/game/world-arcs-turn";

export const dynamic = "force-dynamic";

async function load(sessionId: string) {
  return prisma.gameSession.findUnique({
    where: { id: sessionId },
    select: {
      id: true,
      currentRound: true,
      extensions: true,
      saga: { select: { playAsName: true, characterSheets: true } },
    },
  });
}

function sheetsOf(raw: unknown): Record<string, { faction?: string }> {
  try {
    const parsed = typeof raw === "string" ? JSON.parse(raw) : raw;
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, { faction?: string }>)
      : {};
  } catch {
    return {};
  }
}

type Ext = ReturnType<typeof parseExtensions>;

async function persist(sessionId: string, rawExtensions: unknown, next: Pick<Ext, "worldArcs" | "worldFacts" | "places">) {
  const merged = mergeExtensions(rawExtensions, next as Partial<Ext>);
  await prisma.gameSession.update({ where: { id: sessionId }, data: { extensions: merged as any } });
}

function runTurn(
  ext: Ext,
  input: { sessionId: string; round: number; player: string; sheets: Record<string, { faction?: string }>; spawnSpark?: boolean; enterId?: string; enterPlace?: string },
): ArcTurnResult {
  const places0 = normalizePlaces(ext.places);
  const clock = normalizeClock(ext.clock) as unknown as { day?: number };
  const day = typeof clock.day === "number" && Number.isFinite(clock.day) ? clock.day : undefined;
  const factionOf: Record<string, string> = {};
  for (const [name, sheet] of Object.entries(input.sheets)) {
    if (sheet && typeof sheet.faction === "string" && sheet.faction.trim()) factionOf[name] = sheet.faction.trim();
  }
  const state = advanceWorldArcs({
    arcs: ext.worldArcs,
    facts: ext.worldFacts,
    places: places0,
    sessionId: input.sessionId,
    round: input.round,
    ...(day !== undefined ? { day } : {}),
    player: input.player,
    people: [...Object.keys(input.sheets), input.player].filter(Boolean),
    factionOf,
    ...(input.spawnSpark ? { spawnSpark: true } : {}),
    ...(input.enterId ? { enterId: input.enterId } : {}),
  });
  // 入局＝真的动身：把地点账的「此刻所在」挪过去，记一次到访
  const goTo = (input.enterPlace || "").trim();
  const places = goTo ? travelTo(state.places, goTo, input.round).next : state.places;
  return { ...state, places };
}

function payload(state: ArcTurnResult, player: string, round: number) {
  const arcs = state.arcs.map((arc: WorldArc) => {
    const view = arcView(arc);
    return {
      ...view,
      clashes: state.clashes
        .filter((c) => c.arcId === arc.id)
        .map((c) => ({ id: c.id, kind: c.kind, text: c.text })),
      // 每个角色此刻知道哪些事（事实簿按知情算出，不共享全知）
      actors: view.actors.map((a) => ({
        ...a,
        stanceLabel: ARC_STANCE_LABEL[a.stance],
        knows: factsKnownBy(state.facts, a.name, { limit: 2 }).map((f) => f.text),
      })),
    };
  });
  return {
    ok: true,
    round,
    arcs,
    facts: playerFacts(state.facts, player).slice(0, 30),
  };
}

export async function GET(req: Request) {
  const sessionId = (new URL(req.url).searchParams.get("sessionId") || "").trim();
  if (!sessionId) return NextResponse.json({ ok: false, error: "缺少 sessionId" }, { status: 400 });
  const row = await load(sessionId);
  if (!row) return NextResponse.json({ ok: false, error: "找不到会话" }, { status: 404 });

  const ext = parseExtensions(row.extensions);
  const player = String(row.saga?.playAsName || "").trim() || "玩家";
  const sheets = sheetsOf(row.saga?.characterSheets);
  const round = Math.max(1, row.currentRound || 1);
  const state = runTurn(ext, { sessionId, round, player, sheets });

  const changed =
    JSON.stringify(state.arcs) !== JSON.stringify(ext.worldArcs || []) ||
    JSON.stringify(state.facts) !== JSON.stringify(ext.worldFacts || []) ||
    JSON.stringify(state.places) !== JSON.stringify(ext.places || {});
  if (changed) {
    await persist(sessionId, row.extensions, { worldArcs: state.arcs, worldFacts: state.facts, places: state.places });
  }
  return NextResponse.json(payload(state, player, round));
}

export async function POST(req: Request) {
  const body = await req.json().catch(() => null);
  const sessionId = String(body?.sessionId || "").trim();
  const action = String(body?.action || "").trim();
  if (!sessionId) return NextResponse.json({ ok: false, error: "缺少 sessionId" }, { status: 400 });
  const row = await load(sessionId);
  if (!row) return NextResponse.json({ ok: false, error: "找不到会话" }, { status: 404 });

  const ext = parseExtensions(row.extensions);
  const player = String(row.saga?.playAsName || "").trim() || "玩家";
  const sheets = sheetsOf(row.saga?.characterSheets);
  const round = Math.max(1, row.currentRound || 1);

  if (action === "enter") {
    const arcId = String(body?.arcId || "").trim();
    const target = readArcs(ext.worldArcs).find((a) => a.id === arcId);
    if (!target) return NextResponse.json({ ok: false, error: "没有这条线" }, { status: 404 });
    // 隐藏的随机事件「无人知晓」：不替玩家把人挪过去，只把它标成已入局
    const state = runTurn(ext, {
      sessionId,
      round,
      player,
      sheets,
      enterId: arcId,
      ...(target.hidden ? {} : { enterPlace: target.place }),
    });
    await persist(sessionId, row.extensions, { worldArcs: state.arcs, worldFacts: state.facts, places: state.places });
    return NextResponse.json({
      ...payload(state, player, round),
      enteredAt: target.hidden ? undefined : target.place,
    });
  }

  if (action === "advance") {
    const state = runTurn(ext, { sessionId, round: round + 1, player, sheets, spawnSpark: true });
    await persist(sessionId, row.extensions, { worldArcs: state.arcs, worldFacts: state.facts, places: state.places });
    return NextResponse.json(payload(state, player, round + 1));
  }

  return NextResponse.json({ ok: false, error: "不认识的动作" }, { status: 400 });
}
