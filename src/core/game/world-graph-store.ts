/**
 * 世界图落库（2026-12-19）
 *
 * syncWorldGraph：回合结算之后，从权威事实（GameSaga.characterSheets / relations / knownLocations、
 * GameSession.extensions.clock / places、GameState 的 items / entities / 行动历史）确定性重建世界图，
 * 写一份 GameWorldGraph 快照（同 session + round 幂等 upsert）。重建而不是增量改写，保证图永远和主账一致；
 * 失败只影响本表，不影响本轮正文（调用方 try/catch 告警）。
 *
 * getLatestWorldGraph：读某个游戏本（或某会话）最新一轮的世界图 + 投影。
 */

import { prisma } from "@/lib/prisma";
import {
  buildWorldGraphFromFacts,
  projectWorldGraph,
  WORLD_GRAPH_VERSION,
  type WorldFacts,
  type WorldFactsCharacter,
  type WorldFactsItem,
  type WorldFactsRelation,
  type WorldGraph,
  type WorldProjection,
} from "./world-graph";
import { commitModelWorldMutation } from "./world-mutation";

function asRecord(v: unknown): Record<string, unknown> {
  return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
}

function asArray(v: unknown): unknown[] {
  return Array.isArray(v) ? v : [];
}

function str(v: unknown): string {
  return typeof v === "string" ? v : "";
}

function num(v: unknown): number | undefined {
  return typeof v === "number" && Number.isFinite(v) ? v : undefined;
}

interface CharacterStatusLike {
  hp?: number;
  spirit?: number;
  desire?: number;
  injury?: number;
  location?: string;
  dead?: boolean;
  deadRound?: number;
}

function pickStatus(v: unknown): CharacterStatusLike | undefined {
  if (!v || typeof v !== "object" || Array.isArray(v)) return undefined;
  const s = v as Record<string, unknown>;
  const out: CharacterStatusLike = {};
  for (const key of ["hp", "spirit", "desire", "injury"] as const) {
    const n = num(s[key]);
    if (n !== undefined) out[key] = n;
  }
  const loc = str(s.location).trim();
  if (loc) out.location = loc;
  if (s.dead === true) out.dead = true;
  const deadRound = num(s.deadRound);
  if (deadRound !== undefined) out.deadRound = deadRound;
  return Object.keys(out).length ? out : undefined;
}

export interface WorldGraphSyncResult {
  round: number;
  graph: WorldGraph;
  projection: WorldProjection;
  /** W12：本回合模型提交的世界变动是否被采用（没提交/被拒也如实记下） */
  mutation?: { applied: boolean; reason: string | null; summary: string | null };
}

export async function syncWorldGraph(input: {
  sagaId: string;
  sessionId: string;
  round: number;
  /** W12：模型提交的世界变动 JSON 原文（===世界变动=== 段里 WG| 之后的部分）；没有就不传 */
  modelMutationRaw?: string | null;
  /** 本轮玩家行动（写进事件原文） */
  rawInput?: string;
}): Promise<WorldGraphSyncResult> {
  const [saga, session, states] = await Promise.all([
    prisma.gameSaga.findUnique({
      where: { id: input.sagaId },
      select: {
        characterSheets: true,
        relations: true,
        knownLocations: true,
        playAsName: true,
      },
    }),
    prisma.gameSession.findUnique({
      where: { id: input.sessionId },
      select: { extensions: true },
    }),
    prisma.gameState.findMany({
      where: { sessionId: input.sessionId },
      orderBy: { round: "asc" },
      select: { round: true, playerAction: true, narrative: true, items: true, entities: true },
    }),
  ]);

  const sheets = asRecord(saga?.characterSheets);
  const latest = states.length ? states[states.length - 1] : undefined;

  // 玩家名：人物卡里 isPlayer 的那位 → 否则游戏本 playAsName → 默认「你」
  let playerName = str(saga?.playAsName).trim();
  if (!playerName) {
    for (const [name, raw] of Object.entries(sheets)) {
      const sheet = asRecord(raw);
      if (sheet.isPlayer === true) {
        playerName = str(sheet.name).trim() || name;
        break;
      }
    }
  }

  const characters: WorldFactsCharacter[] = [];
  const seenChars = new Set<string>();
  for (const [name, raw] of Object.entries(sheets)) {
    const sheet = asRecord(raw);
    const label = str(sheet.name).trim() || name;
    if (!label || seenChars.has(label)) continue;
    seenChars.add(label);
    const status = pickStatus(sheet.status);
    if (status) characters.push({ name: label, status });
    else characters.push({ name: label });
  }
  // 引擎每轮识别出的在场人物（没有人物卡的也补进来）
  for (const raw of asArray(latest?.entities)) {
    const e = asRecord(raw);
    const type = str(e.type);
    const name = str(e.name).trim();
    if (!name || seenChars.has(name)) continue;
    if (type === "character" || type === "人物" || type === "角色") {
      seenChars.add(name);
      characters.push({ name });
    }
  }

  const items: WorldFactsItem[] = [];
  for (const raw of asArray(latest?.items)) {
    const it = asRecord(raw);
    const name = str(it.name).trim();
    if (!name) continue;
    items.push({
      name,
      quantity: num(it.quantity) ?? 1,
      owner: str(it.owner).trim() || null,
      equipped: it.equipped === true,
    });
  }

  const relations: Record<string, WorldFactsRelation> = {};
  for (const [name, raw] of Object.entries(asRecord(saga?.relations))) {
    const rel = asRecord(raw);
    relations[name] = {
      level: num(rel.level) ?? 0,
      reason: str(rel.reason) || undefined,
    };
  }

  const ext = asRecord(session?.extensions);
  const clockRaw = asRecord(ext.clock);
  const clock = typeof clockRaw.day === "number" ? { day: clockRaw.day, period: num(clockRaw.period) ?? 0 } : null;
  const placesRaw = asRecord(ext.places);
  const places = {
    current: str(placesRaw.current).trim() || null,
    known: asArray(placesRaw.known).map((x) => str(x).trim()).filter(Boolean),
  };

  const timeline = states.map((s) => ({
    round: s.round,
    action: s.playerAction || "",
    summary: s.narrative || "",
  }));

  const facts: WorldFacts = {
    round: input.round,
    playerName: playerName || null,
    clock,
    places,
    characters,
    items,
    relations,
    timeline,
  };

  const baseGraph = buildWorldGraphFromFacts(facts);
  // W12（2026-12-19）：确定性基础图（权威主账的投影）+ 模型提交的受校验变动（applyWorldMutation）。
  // 校验不过就整条退回基础图——正文照常，图也不会坏。
  const committed = commitModelWorldMutation(baseGraph, input.modelMutationRaw ?? null, {
    turn: input.round,
    rawInput: input.rawInput ?? "",
  });
  const graph = input.modelMutationRaw ? committed.graph : baseGraph;
  const projection = projectWorldGraph(graph);

  await prisma.gameWorldGraph.upsert({
    where: { sessionId_round: { sessionId: input.sessionId, round: input.round } },
    create: {
      sagaId: input.sagaId,
      sessionId: input.sessionId,
      round: input.round,
      graph: graph as unknown as object,
    },
    update: { graph: graph as unknown as object },
  });

  return {
    round: input.round,
    graph,
    projection,
    mutation: {
      applied: committed.applied,
      reason: committed.reason,
      summary: committed.summary,
      ...(committed.notes?.length ? { notes: committed.notes } : {}),
    },
  };
}

function isWorldGraphShape(v: unknown): v is WorldGraph {
  const g = asRecord(v);
  return (
    g.version === WORLD_GRAPH_VERSION &&
    Array.isArray(g.entities) &&
    Array.isArray(g.edges) &&
    Array.isArray(g.slots) &&
    Array.isArray(g.events)
  );
}

export async function getLatestWorldGraph(
  sagaId: string,
  opts: { sessionId?: string | null } = {}
): Promise<WorldGraphSyncResult | null> {
  const row = await prisma.gameWorldGraph.findFirst({
    where: opts.sessionId ? { sagaId, sessionId: opts.sessionId } : { sagaId },
    orderBy: [{ round: "desc" }, { createdAt: "desc" }],
  });
  if (!row) return null;
  let parsed: unknown = row.graph;
  if (typeof parsed === "string") {
    try {
      parsed = JSON.parse(parsed);
    } catch {
      return null;
    }
  }
  if (!isWorldGraphShape(parsed)) return null;
  return { round: row.round, graph: parsed, projection: projectWorldGraph(parsed) };
}
