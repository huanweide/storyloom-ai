/**
 * 世界变动（W12 · 2026-12-19）—— 模型每轮可提交一段受校验的结构化改动
 *
 * 协议：正文里 `===世界变动===` 段里一行 `WG|{JSON}`（见 game-prompts 第 19 条）。
 * 这里做两件事：
 *   1) parseWorldMutationJson：把 JSON 原文校成 WorldMutation（形状不对就整条拒，给出人话原因）；
 *   2) commitModelWorldMutation：在一张确定性重建的世界上应用它——校验全走 world-graph 的 applyWorldMutation
 *      （位置/持有连续性、证据阶梯只能前进、端点必须存在…）。任何一步不过就退回原图（不采用），正文照常。
 *
 * 纪律：模型提交只是「提议」，校验器是权威；拒收不影响本轮叙事，也不会破坏主账。
 */

import {
  WORLD_EVIDENCE_LADDER,
  WorldGraphError,
  applyWorldMutation,
  type WorldEntityKind,
  type WorldEvidenceStatus,
  type WorldGraph,
  type WorldMutation,
  type WorldStateSlotKind,
} from "./world-graph";

const ENTITY_KINDS: readonly WorldEntityKind[] = [
  "actor",
  "location",
  "item",
  "evidence",
  "clue",
  "claim",
  "proof_chain",
  "organization",
  "rule",
  "scene",
  "event",
];

const SLOT_KINDS: readonly WorldStateSlotKind[] = ["resource", "relation", "pressure", "clue", "evidence", "flag", "timer"];

function isObj(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === "object" && !Array.isArray(v);
}

function asString(v: unknown, max = 200): string {
  return typeof v === "string" ? v.trim().slice(0, max) : "";
}

function isEvidenceStatus(v: unknown): v is WorldEvidenceStatus {
  return typeof v === "string" && (WORLD_EVIDENCE_LADDER as readonly string[]).includes(v);
}

// ── 宽容对账（v3.27.0 · 2026-12-19）─────────────────────────────
// 真机踩到：模型写边/槽时偶尔漏 id、label，或要结束的边名对不上（写成了「正殿」而图里是「玄天神宫」），
// 过去整段 JSON 被判无效 → 整轮世界图停滞（正文明明推进了）。现在先「修形」再校验：
//   能确定的缺省值就地补全；对不上的过期边跳过；被引用却还没登记的端点补一条占位实体。
// 语义铁律（位置/持有连续性、证据不倒退、不能自己持有自己、端点完全无法解析）仍由 applyWorldMutation 拒绝。

const ENTITY_KIND_ALIASES: Record<string, WorldEntityKind> = {
  character: "actor", person: "actor", npc: "actor", role: "actor",
  place: "location", loc: "location",
  object: "item", thing: "item", prop: "item",
  org: "organization", faction: "organization", sect: "organization",
  chain: "proof_chain", law: "rule",
};

const SLOT_KIND_ALIASES: Record<string, WorldStateSlotKind> = {
  clock: "timer", time: "timer", counter: "timer", count: "timer",
  status: "flag", state: "flag", mark: "flag",
  money: "resource", hp: "resource", bond: "relation", affinity: "relation",
};

const ENTITY_ID_PREFIX: Record<WorldEntityKind, string> = {
  actor: "actor", location: "loc", item: "item", evidence: "evidence", clue: "clue",
  claim: "claim", proof_chain: "chain", organization: "org", rule: "rule", scene: "scene", event: "event",
};

const PREFIX_TO_KIND: Record<string, WorldEntityKind> = {
  actor: "actor", npc: "actor", character: "actor",
  loc: "location", location: "location", place: "location",
  item: "item", object: "item",
  evidence: "evidence", clue: "clue", claim: "claim", chain: "proof_chain", proof_chain: "proof_chain",
  org: "organization", organization: "organization", faction: "organization",
  rule: "rule", scene: "scene", event: "event",
};

function tailOfId(id: string): string {
  const i = id.lastIndexOf(":");
  return (i >= 0 ? id.slice(i + 1) : id).trim();
}

/** id 前缀 → 实体类别；无法判定返回 null（交给严格校验去拒）。 */
export function entityKindFromId(id: string): WorldEntityKind | null {
  const t = String(id || "").trim();
  if (!t) return null;
  if (t === "actor_player") return "actor";
  const i = t.indexOf(":");
  if (i <= 0) return null;
  return PREFIX_TO_KIND[t.slice(0, i).toLowerCase()] ?? null;
}

/** 缺 id/label/kind 别名的修形（只修能确定推断的；其余原样留给 parse 报错）。 */
function repairRawMutation(value: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = { ...value };
  if (isObj(out.entities) && Array.isArray(out.entities.upsert)) {
    const upsert = out.entities.upsert.map((raw) => {
      if (!isObj(raw)) return raw;
      const it: Record<string, unknown> = { ...raw };
      const kindRaw = typeof it.kind === "string" ? it.kind.trim().toLowerCase() : "";
      const kind = (ENTITY_KIND_ALIASES[kindRaw] ?? kindRaw) as WorldEntityKind;
      if (it.kind !== undefined) it.kind = kind;
      let id = asString(it.id, 120);
      let label = asString(it.label, 80);
      if (!id && label && ENTITY_KINDS.includes(kind)) id = `${ENTITY_ID_PREFIX[kind]}:${label}`;
      if (!label && id) label = tailOfId(id).slice(0, 80);
      if (id) it.id = id;
      if (label) it.label = label;
      return it;
    });
    out.entities = { ...out.entities, upsert };
  }
  if (isObj(out.stateSlots) && Array.isArray(out.stateSlots.upsert)) {
    const upsert = out.stateSlots.upsert.map((raw) => {
      if (!isObj(raw)) return raw;
      const it: Record<string, unknown> = { ...raw };
      const kindRaw = typeof it.kind === "string" ? it.kind.trim().toLowerCase() : "";
      if (kindRaw) it.kind = SLOT_KIND_ALIASES[kindRaw] ?? kindRaw;
      let id = asString(it.id, 120);
      let label = asString(it.label, 60);
      if (!id && label) id = `slot:${label}`;
      if (!label && id) label = tailOfId(id).slice(0, 60);
      if (id) it.id = id;
      if (label) it.label = label;
      return it;
    });
    out.stateSlots = { ...out.stateSlots, upsert };
  }
  return out;
}

/** 对原始输入做修形：JSON 解析不了就原样返回（让 parseWorldMutationJson 给出准确报错）。 */
function repairRawInput(raw: unknown): unknown {
  if (typeof raw !== "string") return isObj(raw) ? repairRawMutation(raw) : raw;
  const cleaned = raw.trim().replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/i, "").trim();
  try {
    const v: unknown = JSON.parse(cleaned);
    return isObj(v) ? JSON.stringify(repairRawMutation(v)) : raw;
  } catch {
    return raw;
  }
}

interface ReconciledMutation {
  mutation: WorldMutation;
  notes: string[];
}

/** 对照基础图做引用对账：缺的端点补占位、对不上的过期边跳过。 */
function reconcileWithGraph(base: WorldGraph, mutation: WorldMutation): ReconciledMutation {
  const notes: string[] = [];
  const next: WorldMutation = { ...mutation };
  const known = new Set(base.entities.map((e) => e.id));
  const extraUpserts: NonNullable<NonNullable<WorldMutation["entities"]>["upsert"]> = [];
  const addPlaceholder = (id: string): boolean => {
    if (known.has(id)) return true;
    const kind = entityKindFromId(id);
    if (!kind) return false;
    known.add(id);
    extraUpserts.push({
      id,
      kind,
      label: (tailOfId(id) || id).slice(0, 80),
      summary: "按引用自动补登（模型未先登记该实体）",
    });
    notes.push(`补登实体：${id}`);
    return true;
  };

  // 证据推进引用了还没登记的证据类实体 → 补一条证据实体
  for (const tr of mutation.evidence?.transitions ?? []) {
    if (known.has(tr.entityId)) continue;
    const kind = entityKindFromId(tr.entityId) ?? "evidence";
    if (kind === "evidence" || kind === "clue" || kind === "claim" || kind === "proof_chain") addPlaceholder(tr.entityId);
    // 前缀明显是 actor/loc/item 的（语义不对）不补，交给严格校验拒
  }

  // 过期边：图里没有这条边 → 跳过（模型常写「要结束的边」，但边名/去向对不上）
  const expireKept: string[] = [];
  const skippedExpire: string[] = [];
  for (const id of mutation.edges?.expire ?? []) {
    if (base.edges.some((e) => e.id === id)) expireKept.push(id);
    else skippedExpire.push(id);
  }
  if (skippedExpire.length) notes.push(`跳过不存在的过期边：${skippedExpire.join("、")}`);

  // 边端点被引用却还没登记 → 前缀能判别类别的补占位实体
  for (const ed of mutation.edges?.upsert ?? []) {
    if (!known.has(ed.fromId)) addPlaceholder(ed.fromId);
    if (!known.has(ed.toId)) addPlaceholder(ed.toId);
  }

  const allEntityUpserts = [...(mutation.entities?.upsert ?? []), ...extraUpserts];
  if (allEntityUpserts.length) next.entities = { upsert: allEntityUpserts };
  if (mutation.edges) {
    const edges: NonNullable<WorldMutation["edges"]> = {};
    if (mutation.edges.upsert?.length) edges.upsert = mutation.edges.upsert;
    if (expireKept.length) edges.expire = expireKept;
    next.edges = edges;
  }
  return { mutation: next, notes };
}

export interface ParsedWorldMutation {
  ok: boolean;
  mutation?: WorldMutation;
  error?: string;
}

export function parseWorldMutationJson(raw: unknown): ParsedWorldMutation {
  if (raw == null) return { ok: false, error: "WORLD_MUTATION_ABSENT" };
  let value: unknown = raw;
  if (typeof raw === "string") {
    const text = raw.trim();
    if (!text) return { ok: false, error: "WORLD_MUTATION_EMPTY" };
    const cleaned = text
      .replace(/^```(?:json)?\s*/i, "")
      .replace(/```\s*$/i, "")
      .trim();
    try {
      value = JSON.parse(cleaned);
    } catch (e) {
      return { ok: false, error: `WORLD_MUTATION_JSON_INVALID: ${e instanceof Error ? e.message : String(e)}` };
    }
  }
  if (!isObj(value)) return { ok: false, error: "WORLD_MUTATION_NOT_OBJECT" };

  const errors: string[] = [];
  const mutation: WorldMutation = {
    summary: asString(value.summary, 300) || "（模型未写 summary）",
  };
  if (value.blocked === true) {
    mutation.blocked = true;
    const why = asString(value.blockedReason, 120);
    if (why) mutation.blockedReason = why;
  }

  // 实体
  const entitiesRaw = isObj(value.entities) ? value.entities : {};
  const entityUpserts = Array.isArray(entitiesRaw.upsert) ? entitiesRaw.upsert : [];
  const entities: NonNullable<NonNullable<WorldMutation["entities"]>["upsert"]> = [];
  entityUpserts.forEach((rawItem, i) => {
    if (!isObj(rawItem)) {
      errors.push(`entities.upsert[${i}] 不是对象`);
      return;
    }
    const id = asString(rawItem.id, 120);
    const kind = rawItem.kind;
    const label = asString(rawItem.label, 80);
    if (!id || !label) {
      errors.push(`entities.upsert[${i}] 缺 id 或 label`);
      return;
    }
    if (typeof kind !== "string" || !(ENTITY_KINDS as readonly string[]).includes(kind)) {
      errors.push(`entities.upsert[${i}] kind 不认识：${String(kind)}`);
      return;
    }
    const summary = asString(rawItem.summary, 160);
    const status = asString(rawItem.status, 60);
    entities.push({
      id,
      kind: kind as WorldEntityKind,
      label,
      ...(summary ? { summary } : {}),
      ...(status ? { status } : {}),
    });
  });
  if (entities.length) mutation.entities = { upsert: entities };

  // 边
  const edgesRaw = isObj(value.edges) ? value.edges : {};
  const edgeUpsertsRaw = Array.isArray(edgesRaw.upsert) ? edgesRaw.upsert : [];
  const edgeUpserts: NonNullable<NonNullable<WorldMutation["edges"]>["upsert"]> = [];
  edgeUpsertsRaw.forEach((rawItem, i) => {
    if (!isObj(rawItem)) {
      errors.push(`edges.upsert[${i}] 不是对象`);
      return;
    }
    const fromId = asString(rawItem.fromId, 120);
    const toId = asString(rawItem.toId, 120);
    const type = asString(rawItem.type, 40);
    if (!fromId || !toId || !type) {
      errors.push(`edges.upsert[${i}] 缺 fromId / type / toId`);
      return;
    }
    const id = asString(rawItem.id, 160);
    const value = isObj(rawItem.value) ? { ...rawItem.value } : undefined;
    edgeUpserts.push({ ...(id ? { id } : {}), fromId, type, toId, ...(value ? { value } : {}) });
  });
  const expireRaw = Array.isArray(edgesRaw.expire) ? edgesRaw.expire : [];
  const expire = expireRaw.map((x) => asString(x, 160)).filter(Boolean);
  if (edgeUpserts.length || expire.length) {
    mutation.edges = { ...(edgeUpserts.length ? { upsert: edgeUpserts } : {}), ...(expire.length ? { expire } : {}) };
  }

  // 状态槽
  const slotsRaw = isObj(value.stateSlots) ? value.stateSlots : {};
  const slotUpsertsRaw = Array.isArray(slotsRaw.upsert) ? slotsRaw.upsert : [];
  const slotUpserts: NonNullable<NonNullable<WorldMutation["stateSlots"]>["upsert"]> = [];
  slotUpsertsRaw.forEach((rawItem, i) => {
    if (!isObj(rawItem)) {
      errors.push(`stateSlots.upsert[${i}] 不是对象`);
      return;
    }
    const id = asString(rawItem.id, 120);
    const kind = rawItem.kind;
    const label = asString(rawItem.label, 60);
    if (!id || !label) {
      errors.push(`stateSlots.upsert[${i}] 缺 id 或 label`);
      return;
    }
    if (typeof kind !== "string" || !(SLOT_KINDS as readonly string[]).includes(kind)) {
      errors.push(`stateSlots.upsert[${i}] kind 不认识：${String(kind)}`);
      return;
    }
    const owner = asString(rawItem.ownerEntityId, 120);
    let slotValue: unknown = rawItem.value;
    if (typeof slotValue === "string") slotValue = slotValue.slice(0, 200);
    if (!(typeof slotValue === "string" || typeof slotValue === "number" || typeof slotValue === "boolean")) {
      slotValue = JSON.stringify(slotValue ?? null).slice(0, 200);
    }
    slotUpserts.push({
      id,
      kind: kind as WorldStateSlotKind,
      label,
      value: slotValue,
      ...(owner ? { ownerEntityId: owner } : {}),
    });
  });
  if (slotUpserts.length) mutation.stateSlots = { upsert: slotUpserts };

  // 证据推进
  const evidenceRaw = isObj(value.evidence) ? value.evidence : {};
  const transRaw = Array.isArray(evidenceRaw.transitions) ? evidenceRaw.transitions : [];
  const transitions: NonNullable<NonNullable<WorldMutation["evidence"]>["transitions"]> = [];
  transRaw.forEach((rawItem, i) => {
    if (!isObj(rawItem)) {
      errors.push(`evidence.transitions[${i}] 不是对象`);
      return;
    }
    const entityId = asString(rawItem.entityId, 120);
    const to = rawItem.to;
    if (!entityId) {
      errors.push(`evidence.transitions[${i}] 缺 entityId`);
      return;
    }
    if (!isEvidenceStatus(to)) {
      errors.push(`evidence.transitions[${i}] to 不认识：${String(to)}`);
      return;
    }
    const from = rawItem.from;
    if (from !== undefined && !isEvidenceStatus(from)) {
      errors.push(`evidence.transitions[${i}] from 不认识：${String(from)}`);
      return;
    }
    const reason = asString(rawItem.reason, 120);
    transitions.push({ entityId, to, ...(isEvidenceStatus(from) ? { from } : {}), ...(reason ? { reason } : {}) });
  });
  if (transitions.length) mutation.evidence = { transitions };

  if (errors.length) return { ok: false, error: errors.join("；"), mutation };
  return { ok: true, mutation };
}

export interface ModelWorldMutationOutcome {
  graph: WorldGraph;
  applied: boolean;
  /** 没采用时的原因（错误码 / 校验失败信息）；采用时为 null */
  reason: string | null;
  summary: string | null;
  /** 宽容对账做过的事（补登实体 / 跳过不存在的过期边）——观测用 */
  notes?: string[];
}

/**
 * 在基础世界图上应用模型提交的变动。纯函数：不改 base。
 * 任何校验失败 → applied:false 且 graph 原样（附带 mutationNote 记录原因，方便界面/探针看到「这轮模型提议被拒了」）。
 */
export function commitModelWorldMutation(
  base: WorldGraph,
  raw: string | null | undefined,
  ctx: { turn: number; rawInput: string }
): ModelWorldMutationOutcome {
  if (raw == null || !String(raw).trim()) {
    return {
      graph: { ...base, mutationNote: { applied: false, reason: "WORLD_MUTATION_ABSENT" } },
      applied: false,
      reason: "WORLD_MUTATION_ABSENT",
      summary: null,
    };
  }
  const parsed = parseWorldMutationJson(repairRawInput(raw));
  if (!parsed.ok || !parsed.mutation) {
    const reason = parsed.error || "WORLD_MUTATION_INVALID";
    return {
      graph: { ...base, mutationNote: { applied: false, reason } },
      applied: false,
      reason,
      summary: parsed.mutation?.summary ?? null,
    };
  }
  const reconciled = reconcileWithGraph(base, parsed.mutation);
  const mutation = reconciled.mutation;
  const notes = reconciled.notes;
  try {
    const res = applyWorldMutation(base, mutation, { turn: ctx.turn, rawInput: ctx.rawInput });
    const eventId = res.event.id;
    // 基础图里已有 timeline 生成的 `round-${turn}` 事件；模型提交又生成 `evt-${turn}`。
    // 采用模型变动时只保留后者（带模型 summary 与 blocked 信息），避免同一轮两条事件。
    const events = res.graph.events.filter((e) => e.id === eventId || e.id !== `round-${ctx.turn}`);
    const graph: WorldGraph = {
      ...res.graph,
      events,
      mutationNote: {
        applied: true,
        summary: mutation.summary,
        ...(mutation.blocked ? { blocked: true } : {}),
        ...(notes.length ? { notes } : {}),
      },
    };
    return { graph, applied: true, reason: null, summary: mutation.summary, ...(notes.length ? { notes } : {}) };
  } catch (e) {
    const reason = e instanceof WorldGraphError ? `${e.code}: ${e.message}` : e instanceof Error ? e.message : String(e);
    return {
      graph: {
        ...base,
        mutationNote: {
          applied: false,
          reason,
          ...(mutation.summary ? { summary: mutation.summary } : {}),
          ...(notes.length ? { notes } : {}),
        },
      },
      applied: false,
      reason,
      summary: mutation.summary,
      ...(notes.length ? { notes } : {}),
    };
  }
}
