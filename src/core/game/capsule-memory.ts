/**
 * capsule-memory.ts —— 封装推演记忆（v3.88.0）
 *
 * 斯瑞核心设计：
 *   「商业街/黑市/竞技场/暗牢内部都可以内置推演，但推演过程没必要写入正文
 *     （会跳转正文且正文有上限字数），只需要封装成一段经历记忆，
 *     例如：『我被樊斯瑞执行了……调教』，让相关角色真的记住。」
 *
 * 本模块提供：
 *   1. 纯函数 distillCapsuleLine() —— 把一次场内推演浓缩为 ≤80 字客观第三人称记忆胶囊；
 *   2. 磁盘独立存储 data/capsules/<sagaId>.json（与 data/battles/ 同一模式，不撑爆 Prisma/正文）；
 *   3. 统一写入 npcEvents（带 knownBy 表达信息差）的 helper。
 */
import fs from "node:fs";
import path from "node:path";
import type { NpcEvent, NpcEventKind } from "./world-memory";

export type CapsuleVenue = "town" | "shop" | "blackmarket" | "arena" | "dungeon" | "market";
export type CapsuleVisibility = "secret" | "witnessed" | "public";

export interface CapsuleRecord {
  id: string;
  sagaId: string;
  sessionId: string;
  venue: CapsuleVenue;
  round: number;
  actor: string;
  target: string;
  action: string;
  /** 完整场内推演细节（只存独立胶囊账本，不塞进主正文） */
  detail: string;
  /** 蒸馏后的一句话客观第三人称记忆（≤80 字，写入 npcEvents 与关系历史） */
  summary: string;
  visibility: CapsuleVisibility;
  knownBy: string[];
  effects?: {
    coinsDelta?: number;
    itemsAdded?: string[];
    itemsRemoved?: string[];
    heatDelta?: number;
    marks?: string[];
    restraints?: string[];
    pose?: string;
    outcome?: string;
  };
  at: string;
}

const CAPSULE_CAP_PER_SAGA = 240;

const VENUE_LABEL: Record<CapsuleVenue, string> = {
  town: "城镇街口",
  shop: "商业街",
  blackmarket: "黑市·奴隶市场",
  arena: "地下竞技场",
  dungeon: "暗牢",
  market: "集市",
};

function clean(v: unknown, max: number): string {
  return String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);
}

/** 蒸馏一条 ≤80 字客观第三人称记忆胶囊（零 LLM，确定性兜底） */
export function distillCapsuleLine(input: {
  venue: CapsuleVenue;
  actor: string;
  target?: string;
  action: string;
  outcome?: string;
}): string {
  const place = VENUE_LABEL[input.venue] || "城镇";
  const actor = clean(input.actor, 24) || "主角";
  const target = clean(input.target, 24);
  const act = clean(input.action, 36);
  const out = clean(input.outcome, 36);
  const who = target && target !== actor ? `对${target}` : (target === actor ? "对自己" : "");
  const core = `${actor}在${place}${who}${act}${out ? `，${out}` : ""}。`;
  return core.slice(0, 80);
}

/** 生成可写入 ext.npcEvents 的精简事件条目（不带长篇推演正文） */
export function capsuleToNpcEvent(cap: CapsuleRecord): NpcEvent {
  const kindMap: Record<CapsuleVenue, NpcEventKind> = {
    town: "talk",
    shop: "trade",
    blackmarket: "trade",
    arena: "fight",
    dungeon: cap.actor === cap.target ? "pose" : "deed",
    market: "talk",
  };
  return {
    id: `cap_${cap.id}`,
    line: cap.summary,
    kind: kindMap[cap.venue] || "panel",
    who: Array.from(new Set([cap.actor, ...(cap.target && cap.target !== cap.actor ? [cap.target] : [])])).filter(Boolean),
    weight: cap.visibility === "public" ? 3 : cap.visibility === "witnessed" ? 2 : 1,
    subject: cap.target || cap.actor,
    actor: cap.actor,
    targets: cap.target && cap.target !== cap.actor ? [cap.target] : [],
    knownBy: Array.from(new Set([cap.actor, ...(cap.knownBy || [])])).filter(Boolean),
    round: cap.round,
    at: Date.parse(cap.at) || Date.now(),
    source: "panel",
    turnId: null,
    pending: true,
    consumed: false,
    place: VENUE_LABEL[cap.venue] || cap.venue,
    ...(cap.effects ? { effects: cap.effects as Record<string, unknown> } : {}),
  } as unknown as NpcEvent;
}

function filePathFor(sagaId: string): string {
  const safe = String(sagaId || "default").replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 80);
  return path.join(process.cwd(), "data", "capsules", `${safe}.json`);
}

export function loadCapsules(sagaId: string, opts?: { sessionId?: string; venue?: CapsuleVenue; target?: string; limit?: number }): CapsuleRecord[] {
  const fp = filePathFor(sagaId);
  try {
    if (!fs.existsSync(fp)) return [];
    const raw = JSON.parse(fs.readFileSync(fp, "utf8"));
    let list: CapsuleRecord[] = Array.isArray(raw) ? raw : [];
    if (opts?.sessionId) list = list.filter((c) => c.sessionId === opts.sessionId);
    if (opts?.venue) list = list.filter((c) => c.venue === opts.venue);
    if (opts?.target) list = list.filter((c) => c.target === opts.target || c.actor === opts.target);
    const lim = Math.max(1, Math.min(80, opts?.limit ?? 30));
    return list.slice(-lim).reverse();
  } catch {
    return [];
  }
}

export function saveCapsule(record: Omit<CapsuleRecord, "id" | "at"> & { id?: string; at?: string }): CapsuleRecord {
  const fp = filePathFor(record.sagaId);
  const entry: CapsuleRecord = {
    ...record,
    id: record.id || `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    at: record.at || new Date().toISOString(),
    summary: clean(record.summary, 80),
    detail: clean(record.detail, 1200),
    knownBy: Array.from(new Set(record.knownBy.map((x) => clean(x, 30)).filter(Boolean))),
  };
  try {
    fs.mkdirSync(path.dirname(fp), { recursive: true });
    let list: CapsuleRecord[] = [];
    if (fs.existsSync(fp)) {
      try {
        const parsed = JSON.parse(fs.readFileSync(fp, "utf8"));
        if (Array.isArray(parsed)) list = parsed;
      } catch { list = []; }
    }
    list.push(entry);
    if (list.length > CAPSULE_CAP_PER_SAGA) list = list.slice(-CAPSULE_CAP_PER_SAGA);
    fs.writeFileSync(fp, JSON.stringify(list, null, 2), "utf8");
  } catch {
    /* 独立胶囊落盘失败不阻断核心结算 */
  }
  return entry;
}
