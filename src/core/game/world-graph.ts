/**
 * 世界图（World Graph）—— 2026-12-19 · 借鉴 InkOS Play 的「事件流上的时态图」
 *
 * 为什么要有它：
 *   游戏本现在的事实散在 GameState.items / entities、GameSaga.relations / characterSheets /
 *   knownLocations、session.extensions.places / clock 里，每处各管一摊。HUD 想回答
 *   「我此刻在哪、谁在场、我手里有什么、谁记着这笔、哪条线索走到哪一步」得各处拼。
 *
 * 世界图把同一份事实收成一张图：
 *   · entities：actor / location / item / evidence / clue / claim / proof_chain / organization / rule / scene / event
 *   · edges   ：带有效期的边（validFromEventId → validUntilEventId），value.role = placement | holding
 *   · slots   ：可量化的世界状态（resource / relation / pressure / clue / evidence / flag / timer）
 *   · events  ：一回合一事件（turn / actionKind / rawInput / outcomeSummary）
 *
 * 两条纪律来自 InkOS Play 的 reducer，这里用纯函数强制执行：
 *   1) 证据阶梯只能前进（unknown → hinted → seen → collected → verified → weaponized → exposed → exhausted）；
 *   2) 一个被追踪的物理实体（在某处 / 在谁手里）不能悄无声息地消失——结束旧位置/持有关系时，
 *      必须同时给出新的去向，或一条显式的实体状态变化（如「损毁」「交出」）。否则抛 WORLD_PLACEMENT_UNRESOLVED。
 *
 * 本文件不碰数据库：buildWorldGraphFromFacts 把已落库的事实确定性投影成图（供同步），
 * applyWorldMutation 是未来让模型提交结构化回合改动时的校验入口。
 */

export const WORLD_GRAPH_VERSION = 1 as const;
export const WORLD_PLAYER_ID = "actor_player";

export type WorldEntityKind =
  | "actor"
  | "location"
  | "item"
  | "evidence"
  | "clue"
  | "claim"
  | "proof_chain"
  | "organization"
  | "rule"
  | "scene"
  | "event";

export type WorldEvidenceStatus =
  | "unknown"
  | "hinted"
  | "seen"
  | "collected"
  | "verified"
  | "weaponized"
  | "exposed"
  | "exhausted";

export const WORLD_EVIDENCE_LADDER: readonly WorldEvidenceStatus[] = [
  "unknown",
  "hinted",
  "seen",
  "collected",
  "verified",
  "weaponized",
  "exposed",
  "exhausted",
];

const WORLD_EVIDENCE_LABELS: Record<WorldEvidenceStatus, string> = {
  unknown: "未知",
  hinted: "有耳闻",
  seen: "见过",
  collected: "已收集",
  verified: "已核实",
  weaponized: "已用作把柄",
  exposed: "已公开",
  exhausted: "已用尽",
};

const EVIDENCE_KINDS: readonly WorldEntityKind[] = ["evidence", "clue", "claim", "proof_chain"];

export function isWorldEvidenceKind(kind: WorldEntityKind): boolean {
  return EVIDENCE_KINDS.includes(kind);
}

export function isWorldEvidenceStatus(v: unknown): v is WorldEvidenceStatus {
  return typeof v === "string" && (WORLD_EVIDENCE_LADDER as readonly string[]).includes(v);
}

function evidenceRank(v: unknown): number {
  return isWorldEvidenceStatus(v) ? WORLD_EVIDENCE_LADDER.indexOf(v) : 0;
}

export type WorldStateSlotKind = "resource" | "relation" | "pressure" | "clue" | "evidence" | "flag" | "timer";

export interface WorldEntity {
  id: string;
  kind: WorldEntityKind;
  label: string;
  summary?: string;
  status?: string;
  createdEventId?: string;
  updatedEventId?: string;
}

export interface WorldEdge {
  id: string;
  fromId: string;
  type: string;
  toId: string;
  value?: Record<string, unknown>;
  validFromEventId: string;
  validUntilEventId: string | null;
  sourceEventId?: string;
}

export interface WorldStateSlot {
  id: string;
  ownerEntityId?: string;
  kind: WorldStateSlotKind;
  label: string;
  value: unknown;
  updatedEventId: string;
}

export interface WorldEvent {
  id: string;
  turn: number;
  actionKind: string;
  rawInput: string;
  outcomeSummary: string;
  blocked?: boolean;
  blockedReason?: string;
}

export interface WorldGraph {
  version: typeof WORLD_GRAPH_VERSION;
  entities: WorldEntity[];
  edges: WorldEdge[];
  slots: WorldStateSlot[];
  events: WorldEvent[];
  /** 模型提交的世界变动（W12）：采用与否、拒收原因、一句话摘要——只做观测，不参与投影。notes：宽容对账记录（v3.27.0） */
  mutationNote?: { applied: boolean; reason?: string; summary?: string; blocked?: boolean; notes?: string[] };
}

export interface WorldEntityInput {
  id: string;
  kind: WorldEntityKind;
  label: string;
  summary?: string;
  status?: string;
}

export interface WorldEdgeInput {
  id?: string;
  fromId: string;
  type: string;
  toId: string;
  value?: Record<string, unknown>;
}

export interface WorldEvidenceTransition {
  entityId: string;
  from?: WorldEvidenceStatus;
  to: WorldEvidenceStatus;
  reason?: string;
}

export interface WorldMutation {
  summary: string;
  actionKind?: string;
  entities?: { upsert?: WorldEntityInput[] };
  edges?: { upsert?: WorldEdgeInput[]; expire?: string[] };
  stateSlots?: {
    upsert?: Array<{
      id: string;
      ownerEntityId?: string;
      kind: WorldStateSlotKind;
      label: string;
      value: unknown;
    }>;
  };
  evidence?: { transitions?: WorldEvidenceTransition[] };
  blocked?: boolean;
  blockedReason?: string;
}

export class WorldGraphError extends Error {
  readonly code: string;
  readonly details?: Record<string, unknown>;

  constructor(code: string, message: string, details?: Record<string, unknown>) {
    super(message);
    this.name = "WorldGraphError";
    this.code = code;
    this.details = details;
  }
}

export function createWorldGraph(): WorldGraph {
  return { version: WORLD_GRAPH_VERSION, entities: [], edges: [], slots: [], events: [] };
}

export function activeEdges(graph: Pick<WorldGraph, "edges">): WorldEdge[] {
  return graph.edges.filter((e) => e.validUntilEventId === null);
}

export function isHoldingEdge(edge: Pick<WorldEdge, "type" | "value">): boolean {
  const role = edge.value?.role;
  return role === "holding" || edge.type === "holding" || edge.type === "holds";
}

export function isPlacementEdge(edge: Pick<WorldEdge, "type" | "value">): boolean {
  const role = edge.value?.role;
  return (
    role === "placement" ||
    edge.type === "placement" ||
    edge.type === "at" ||
    edge.type === "located_at" ||
    edge.type === "in" ||
    edge.type === "within"
  );
}

/** 被追踪的物理实体：位置边盯住「在哪儿的东西」，持有边盯住「被谁拿着的东西」。 */
function trackedPhysicalIds(edges: readonly WorldEdge[]): Set<string> {
  const out = new Set<string>();
  for (const e of edges) {
    if (e.validUntilEventId !== null) continue;
    if (isPlacementEdge(e)) out.add(e.fromId);
    else if (isHoldingEdge(e)) out.add(e.toId);
  }
  return out;
}

/**
 * 把一条模型/宿主提交的改动应用到图上。纯函数：不改传入的 graph，返回新图新事件。
 * 校验失败抛 WorldGraphError（code 对应 InkOS Play reducer 的错误码语义）。
 */
export function applyWorldMutation(
  graph: WorldGraph,
  mutation: WorldMutation,
  context: { turn: number; rawInput: string; actionKind?: string }
): { graph: WorldGraph; event: WorldEvent } {
  const eventId = `evt-${context.turn}`;
  const entities: WorldEntity[] = graph.entities.map((e) => ({ ...e }));
  const edges: WorldEdge[] = graph.edges.map((e) => ({
    ...e,
    ...(e.value ? { value: { ...e.value } } : {}),
  }));
  const slots: WorldStateSlot[] = graph.slots.map((s) => ({ ...s }));
  const beforeStatus = new Map(graph.entities.map((e) => [e.id, e.status ?? ""]));
  const beforeTracked = trackedPhysicalIds(edges);

  // 1) 实体 upsert
  for (const input of mutation.entities?.upsert ?? []) {
    if (!input.id || !input.label) {
      throw new WorldGraphError("WORLD_ENTITY_INVALID", "实体缺少 id 或 label", { entityId: input.id });
    }
    const idx = entities.findIndex((e) => e.id === input.id);
    if (idx >= 0) {
      const prev = entities[idx]!;
      entities[idx] = {
        ...prev,
        kind: input.kind,
        label: input.label,
        ...(input.summary !== undefined ? { summary: input.summary } : {}),
        ...(input.status !== undefined ? { status: input.status } : {}),
        updatedEventId: eventId,
      };
    } else {
      entities.push({
        id: input.id,
        kind: input.kind,
        label: input.label,
        ...(input.summary !== undefined ? { summary: input.summary } : {}),
        ...(input.status !== undefined ? { status: input.status } : {}),
        createdEventId: eventId,
        updatedEventId: eventId,
      });
    }
  }
  const byId = new Map(entities.map((e) => [e.id, e]));

  // 2) 证据推进：只能前进，from 必须与当前一致
  for (const tr of mutation.evidence?.transitions ?? []) {
    const ent = byId.get(tr.entityId);
    if (!ent) {
      throw new WorldGraphError("WORLD_REFERENCE_MISSING", `证据推进引用了不存在的实体：${tr.entityId}`, {
        entityId: tr.entityId,
      });
    }
    if (!isWorldEvidenceKind(ent.kind)) {
      throw new WorldGraphError(
        "WORLD_EVIDENCE_ENTITY_TYPE",
        `实体 ${tr.entityId}（${ent.kind}）不是证据类实体，不能做证据推进`,
        { entityId: tr.entityId, kind: ent.kind }
      );
    }
    if (!isWorldEvidenceStatus(tr.to)) {
      throw new WorldGraphError("WORLD_EVIDENCE_STATUS_INVALID", `未知的证据状态：${String(tr.to)}`, {
        entityId: tr.entityId,
      });
    }
    const current: WorldEvidenceStatus = isWorldEvidenceStatus(ent.status) ? ent.status : "unknown";
    if (tr.from && tr.from !== current) {
      throw new WorldGraphError(
        "WORLD_EVIDENCE_TRANSITION_MISMATCH",
        `证据 ${tr.entityId} 的当前状态是 ${current}，不是 ${tr.from}`,
        { entityId: tr.entityId, current, from: tr.from }
      );
    }
    if (evidenceRank(tr.to) < evidenceRank(current)) {
      throw new WorldGraphError("WORLD_EVIDENCE_BACKWARDS", `证据 ${tr.entityId} 不能从 ${current} 退到 ${tr.to}`, {
        entityId: tr.entityId,
        current,
        to: tr.to,
      });
    }
    ent.status = tr.to;
    ent.updatedEventId = eventId;
  }

  // 3) 失效边
  for (const id of mutation.edges?.expire ?? []) {
    const edge = edges.find((e) => e.id === id);
    if (!edge) {
      throw new WorldGraphError("WORLD_EDGE_MISSING", `要结束的边不存在：${id}`, { edgeId: id });
    }
    if (edge.validUntilEventId === null) edge.validUntilEventId = eventId;
  }

  // 4) 边 upsert（同 id 已存在则更新；已过期则开一段新的有效期）
  for (const input of mutation.edges?.upsert ?? []) {
    if (!byId.has(input.fromId) || !byId.has(input.toId)) {
      throw new WorldGraphError(
        "WORLD_REFERENCE_MISSING",
        `边引用了不存在的端点：${input.fromId} -> ${input.toId}`,
        { fromId: input.fromId, toId: input.toId }
      );
    }
    if (isHoldingEdge({ type: input.type, value: input.value }) && input.fromId === input.toId) {
      throw new WorldGraphError("WORLD_HOLDING_SELF", `持有边不能让实体持有自己：${input.fromId}`, {
        entityId: input.fromId,
      });
    }
    const edgeId = input.id ?? `edge:${input.type}:${input.fromId}->${input.toId}`;
    const idx = edges.findIndex((e) => e.id === edgeId);
    if (idx >= 0) {
      const prev = edges[idx]!;
      edges[idx] = {
        ...prev,
        fromId: input.fromId,
        type: input.type,
        toId: input.toId,
        ...(input.value ? { value: { ...input.value } } : { value: undefined }),
        sourceEventId: eventId,
        ...(prev.validUntilEventId !== null
          ? { validFromEventId: eventId, validUntilEventId: null }
          : {}),
      };
    } else {
      edges.push({
        id: edgeId,
        fromId: input.fromId,
        type: input.type,
        toId: input.toId,
        ...(input.value ? { value: { ...input.value } } : {}),
        validFromEventId: eventId,
        validUntilEventId: null,
        sourceEventId: eventId,
      });
    }
  }

  // 5) 位置/持有连续性：旧位置被结束的实体，必须有新去向或显式的实体状态变化
  const afterTracked = trackedPhysicalIds(edges);
  const unexplained = [...beforeTracked].filter((id) => {
    if (afterTracked.has(id)) return false;
    const ent = byId.get(id);
    if (!ent) return false;
    const prev = beforeStatus.get(id) ?? "";
    const cur = ent.status ?? "";
    return !(cur.trim() && cur !== prev);
  });
  if (unexplained.length > 0) {
    throw new WorldGraphError(
      "WORLD_PLACEMENT_UNRESOLVED",
      `以下实体丢了被追踪的位置/持有关系，却没有登记新的去向或状态变化：${unexplained.join("、")}`,
      {
        affected: unexplained,
        instruction:
          "为这些实体补上新的位置或持有人关系，或给出一条显式的实体状态变化（如损毁、交出、消耗），再提交本回合。",
      }
    );
  }

  // 6) 状态槽
  for (const s of mutation.stateSlots?.upsert ?? []) {
    const idx = slots.findIndex((x) => x.id === s.id);
    const next: WorldStateSlot = { ...s, updatedEventId: eventId };
    if (idx >= 0) slots[idx] = next;
    else slots.push(next);
  }

  // 7) 事件
  const event: WorldEvent = {
    id: eventId,
    turn: context.turn,
    actionKind: mutation.actionKind ?? context.actionKind ?? "custom",
    rawInput: context.rawInput,
    outcomeSummary: mutation.summary,
    ...(mutation.blocked !== undefined ? { blocked: mutation.blocked } : {}),
    ...(mutation.blockedReason !== undefined ? { blockedReason: mutation.blockedReason } : {}),
  };
  const events = [...graph.events.filter((e) => e.id !== eventId), event];

  return {
    graph: { version: WORLD_GRAPH_VERSION, entities, edges, slots, events },
    event,
  };
}

// ─────────────────────────────────────────────────────────────
// 从已落库的事实确定性投影成图（每回合同步用）
// ─────────────────────────────────────────────────────────────

export interface WorldFactsCharacter {
  name: string;
  status?: {
    hp?: number;
    spirit?: number;
    desire?: number;
    injury?: number;
    location?: string;
    dead?: boolean;
    deadRound?: number;
  } | null;
}

export interface WorldFactsItem {
  name: string;
  quantity?: number;
  owner?: string | null;
  equipped?: boolean;
}

export interface WorldFactsRelation {
  level?: number;
  reason?: string;
}

export interface WorldFactsTimelineRow {
  round: number;
  action: string;
  summary: string;
}

export interface WorldFacts {
  round: number;
  playerName?: string | null;
  clock?: { day?: number; period?: number } | null;
  places?: { current?: string | null; known?: string[] } | null;
  characters?: WorldFactsCharacter[];
  items?: WorldFactsItem[];
  relations?: Record<string, WorldFactsRelation | number> | null;
  timeline?: WorldFactsTimelineRow[];
  /** 已有的证据实体（如线索册）：{ name, status?, summary? }，status 不在阶梯内按 unknown 处理。 */
  evidence?: Array<{ name: string; status?: string; summary?: string }>;
  /** 场景内被点名的其他在场角色（除各自地点边之外再补一份「在场」）。 */
  presentNames?: string[];
}

const PERIOD_NAMES = ["晨", "午", "暮", "夜"] as const;
const WORLD_EVENT_TAIL = 12;

function truncateText(text: string, max: number): string {
  const flat = (text || "").replace(/\s+/g, " ").trim();
  return flat.length > max ? `${flat.slice(0, max)}…` : flat;
}

export function worldActorId(name: string, playerName?: string | null): string {
  const n = (name || "").trim();
  if (!n) return WORLD_PLAYER_ID;
  const p = (playerName || "").trim() || "你";
  if (n === p || n === "你" || n === "主角" || n === "玩家") return WORLD_PLAYER_ID;
  return `actor:${n}`;
}

function locId(name: string): string {
  return `loc:${name}`;
}

function itemId(name: string): string {
  return `item:${name}`;
}

/**
 * 确定性投影：同一份事实永远得到同一张图（id 稳定、边带 role、事件按轮次）。
 */
export function buildWorldGraphFromFacts(facts: WorldFacts): WorldGraph {
  const eventId = `round-${facts.round}`;
  const playerName = (facts.playerName || "").trim() || "你";
  const entities: WorldEntity[] = [];
  const seen = new Set<string>();
  const addEntity = (e: WorldEntity) => {
    if (!e.id || seen.has(e.id)) return;
    seen.add(e.id);
    entities.push(e);
  };
  const edges: WorldEdge[] = [];
  const slots: WorldStateSlot[] = [];
  const locationNames = new Set<string>();

  addEntity({
    id: WORLD_PLAYER_ID,
    kind: "actor",
    label: playerName,
    summary: "玩家",
    createdEventId: eventId,
    updatedEventId: eventId,
  });

  const currentLocation = (facts.places?.current || "").trim();
  if (currentLocation) locationNames.add(currentLocation);
  for (const l of facts.places?.known ?? []) {
    const n = (l || "").trim();
    if (n) locationNames.add(n);
  }

  const addAtEdge = (actorId: string, location: string) => {
    const eid = `edge:at:${actorId}->${locId(location)}`;
    if (edges.some((e) => e.id === eid)) return;
    edges.push({
      id: eid,
      fromId: actorId,
      type: "at",
      toId: locId(location),
      value: { role: "placement" },
      validFromEventId: eventId,
      validUntilEventId: null,
      sourceEventId: eventId,
    });
  };

  // 角色：玩家卡并入 actor_player，其余各有 actor:<name>
  for (const ch of facts.characters ?? []) {
    const name = (ch.name || "").trim();
    if (!name) continue;
    const isPlayer = worldActorId(name, playerName) === WORLD_PLAYER_ID;
    const actorId = isPlayer ? WORLD_PLAYER_ID : `actor:${name}`;
    if (!isPlayer) {
      const dead = ch.status?.dead === true;
      addEntity({
        id: actorId,
        kind: "actor",
        label: name,
        ...(dead ? { status: "dead" } : {}),
        createdEventId: eventId,
        updatedEventId: eventId,
      });
    }
    const loc = (ch.status?.location || "").trim();
    if (loc) {
      locationNames.add(loc);
      addAtEdge(actorId, loc);
    }
    const statusFields: Array<[keyof NonNullable<WorldFactsCharacter["status"]>, string]> = [
      ["hp", "气血"],
      ["spirit", "灵力"],
      ["desire", "欲念"],
      ["injury", "伤势"],
    ];
    for (const [key, label] of statusFields) {
      const v = ch.status?.[key];
      if (typeof v === "number") {
        slots.push({
          id: `slot:${String(key)}:${actorId}`,
          ownerEntityId: actorId,
          kind: "resource",
          label: `${isPlayer ? "你" : name}·${label}`,
          value: v,
          updatedEventId: eventId,
        });
      }
    }
  }

  // 玩家所在：玩家卡上的 location 优先；没有再用 places.current
  if (currentLocation && !edges.some((e) => e.fromId === WORLD_PLAYER_ID && isPlacementEdge(e))) {
    addAtEdge(WORLD_PLAYER_ID, currentLocation);
  }

  // 被点名的在场角色：无名录的也补一个最小 actor，并摆在玩家当前的地点
  const playerLocationId = edges.find((e) => e.fromId === WORLD_PLAYER_ID && isPlacementEdge(e))?.toId;
  for (const raw of facts.presentNames ?? []) {
    const name = (raw || "").trim();
    if (!name) continue;
    const actorId = worldActorId(name, playerName);
    if (!seen.has(actorId)) {
      addEntity({ id: actorId, kind: "actor", label: name, createdEventId: eventId, updatedEventId: eventId });
    }
    if (playerLocationId && actorId !== WORLD_PLAYER_ID) {
      const loc = locationNames.size ? [...locationNames].find((n) => locId(n) === playerLocationId) : undefined;
      if (loc) addAtEdge(actorId, loc);
    }
  }

  // 地点实体
  for (const name of locationNames) {
    addEntity({ id: locId(name), kind: "location", label: name, createdEventId: eventId, updatedEventId: eventId });
  }

  // 物品 → 持有边（玩家自己 / 主角 / 空归属都归 actor_player；其余归 actor:<owner>）
  for (const it of facts.items ?? []) {
    const name = (it.name || "").trim();
    if (!name) continue;
    const iid = itemId(name);
    const qty = typeof it.quantity === "number" && it.quantity > 0 ? it.quantity : undefined;
    addEntity({
      id: iid,
      kind: "item",
      label: name,
      ...(qty && qty > 1 ? { summary: `×${qty}` } : {}),
      createdEventId: eventId,
      updatedEventId: eventId,
    });
    const owner = (it.owner || "").trim();
    const holderId = worldActorId(owner || "主角", playerName);
    if (!seen.has(holderId)) {
      addEntity({
        id: holderId,
        kind: "actor",
        label: owner || "主角",
        createdEventId: eventId,
        updatedEventId: eventId,
      });
    }
    edges.push({
      id: `edge:holding:${holderId}->${iid}`,
      fromId: holderId,
      type: "holding",
      toId: iid,
      value: { role: "holding" },
      validFromEventId: eventId,
      validUntilEventId: null,
      sourceEventId: eventId,
    });
  }

  // 好感关系 → 玩家→角色 的 relationship 边 + relation 槽
  for (const [name, raw] of Object.entries(facts.relations ?? {})) {
    const n = (name || "").trim();
    if (!n) continue;
    const targetId = worldActorId(n, playerName);
    if (targetId === WORLD_PLAYER_ID) continue;
    if (!seen.has(targetId)) {
      addEntity({ id: targetId, kind: "actor", label: n, createdEventId: eventId, updatedEventId: eventId });
    }
    const rel: WorldFactsRelation = typeof raw === "number" ? { level: raw } : raw || {};
    const level = typeof rel.level === "number" ? rel.level : 0;
    edges.push({
      id: `edge:rel:${WORLD_PLAYER_ID}->${targetId}`,
      fromId: WORLD_PLAYER_ID,
      type: "relationship",
      toId: targetId,
      value: { role: "relation", level, ...(rel.reason ? { reason: rel.reason } : {}) },
      validFromEventId: eventId,
      validUntilEventId: null,
      sourceEventId: eventId,
    });
    slots.push({
      id: `slot:affinity:${targetId}`,
      ownerEntityId: WORLD_PLAYER_ID,
      kind: "relation",
      label: `${n}·好感`,
      value: level,
      updatedEventId: eventId,
    });
  }

  // 证据实体（来自既有线索册）
  for (const ev of facts.evidence ?? []) {
    const name = (ev.name || "").trim();
    if (!name) continue;
    const status: WorldEvidenceStatus = isWorldEvidenceStatus(ev.status) ? ev.status : "unknown";
    addEntity({
      id: `evidence:${name}`,
      kind: "evidence",
      label: name,
      status,
      ...(ev.summary ? { summary: ev.summary } : {}),
      createdEventId: eventId,
      updatedEventId: eventId,
    });
  }

  // 世界时钟
  if (facts.clock && typeof facts.clock.day === "number") {
    const period = PERIOD_NAMES[Number(facts.clock.period) || 0] ?? PERIOD_NAMES[0];
    slots.push({
      id: "slot:clock",
      kind: "timer",
      label: "游戏内时间",
      value: `第${facts.clock.day}日·${period}`,
      updatedEventId: eventId,
    });
  }

  // 事件尾巴：只留最近若干轮
  const timeline = [...(facts.timeline ?? [])].sort((a, b) => a.round - b.round).slice(-WORLD_EVENT_TAIL);
  const events: WorldEvent[] = timeline.map((r) => ({
    id: `round-${r.round}`,
    turn: r.round,
    actionKind: "custom",
    rawInput: truncateText(r.action, 200),
    outcomeSummary: truncateText(r.summary, 140),
  }));

  return { version: WORLD_GRAPH_VERSION, entities, edges, slots, events };
}

// ─────────────────────────────────────────────────────────────
// 投影：给 HUD / 提示词读的「我面对的 / 我握有的 / 状态」
// ─────────────────────────────────────────────────────────────

export interface WorldProjection {
  time: string | null;
  playerLabel: string;
  location: string[];
  present: string[];
  holding: string[];
  status: string[];
  relations: string[];
  evidence: string[];
  brief: string;
}

export function projectWorldGraph(graph: WorldGraph): WorldProjection {
  const byId = new Map(graph.entities.map((e) => [e.id, e]));
  const active = activeEdges(graph);
  const player = byId.get(WORLD_PLAYER_ID);
  const playerLabel = player?.label || "你";
  const labelOf = (id: string) => byId.get(id)?.label || id;

  const timeSlot = graph.slots.find((s) => s.id === "slot:clock");
  const time = timeSlot ? String(timeSlot.value) : null;

  const playerLocIds = active.filter((e) => e.fromId === WORLD_PLAYER_ID && isPlacementEdge(e)).map((e) => e.toId);
  const location = playerLocIds.map(labelOf).filter(Boolean);

  const presentIds = new Set<string>();
  for (const e of active) {
    if (!isPlacementEdge(e)) continue;
    if (e.fromId === WORLD_PLAYER_ID) continue;
    if (playerLocIds.includes(e.toId)) presentIds.add(e.fromId);
  }
  const present = [...presentIds].map(labelOf).filter(Boolean);

  const holding = active
    .filter((e) => e.fromId === WORLD_PLAYER_ID && isHoldingEdge(e))
    .map((e) => {
      const t = byId.get(e.toId);
      if (!t) return "";
      return t.summary ? `${t.label}（${t.summary}）` : t.label;
    })
    .filter(Boolean);

  const status = graph.slots
    .filter((s) => s.kind === "resource" && s.ownerEntityId === WORLD_PLAYER_ID)
    .map((s) => `${s.label.replace(/^你·/, "")}：${String(s.value)}`);

  const relations = graph.slots
    .filter((s) => s.kind === "relation" && s.ownerEntityId === WORLD_PLAYER_ID)
    .map((s) => {
      const target = s.id.startsWith("slot:affinity:") ? s.id.slice("slot:affinity:".length) : "";
      const edge = active.find((e) => e.type === "relationship" && e.toId === target);
      const reason = edge?.value && typeof edge.value.reason === "string" ? edge.value.reason : "";
      return `${s.label}：${String(s.value)}${reason ? `（${reason}）` : ""}`;
    });

  const evidence = graph.entities
    .filter((e) => isWorldEvidenceKind(e.kind))
    .map((e) => {
      const st: WorldEvidenceStatus = isWorldEvidenceStatus(e.status) ? e.status : "unknown";
      return `${e.label}：${WORLD_EVIDENCE_LABELS[st]}`;
    });

  const lines: string[] = ["【世界状态】"];
  if (time) lines.push(`时间：${time}`);
  lines.push(`${playerLabel} 所在：${location.length ? location.join("、") : "尚未明确"}`);
  if (present.length) lines.push(`在场：${present.join("、")}`);
  lines.push(`持有：${holding.length ? holding.join("、") : "（空）"}`);
  if (status.length) lines.push(`状态：${status.join("；")}`);
  if (relations.length) lines.push(`关系：${relations.join("；")}`);
  if (evidence.length) lines.push(`证据：${evidence.join("；")}`);

  return {
    time,
    playerLabel,
    location,
    present,
    holding,
    status,
    relations,
    evidence,
    brief: lines.join("\n"),
  };
}
