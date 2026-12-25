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
import { memoryPolicyFor, type NpcTier } from "./npc-profile-seed";

export type CapsuleVenue = "town" | "shop" | "blackmarket" | "arena" | "dungeon" | "market" | "street" | "spar";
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

export const CAPSULE_CAP_PER_SAGA = 240;
/** v3.92.0（P1/P4）：溢出/超出分级上限的胶囊不删除，按角色压成摘要存进 `_archive`。 */
const ARCHIVE_ENTRY_CAP = 80;
const ARCHIVE_SUMMARY_MAX = 600;

export interface CapsuleArchiveEntry {
  fromRound: number;
  toRound: number;
  count: number;
  /** 被归档胶囊的合并摘要（不是完整 detail，只留能回想起来的结论） */
  summary: string;
  updatedAt: string;
}

export interface CapsuleArchive {
  [name: string]: CapsuleArchiveEntry[];
}

export interface CapsuleDoc {
  version: 2;
  capsules: CapsuleRecord[];
  _archive: CapsuleArchive;
}

const VENUE_LABEL: Record<CapsuleVenue, string> = {
  town: "城镇街口",
  shop: "商业街",
  blackmarket: "黑市·奴隶市场",
  arena: "地下竞技场",
  dungeon: "暗牢",
  market: "集市",
  street: "街头",
  spar: "切磋场",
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
    street: "fight",
    spar: "spar",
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

function normalizeArchive(raw: unknown): CapsuleArchive {
  const out: CapsuleArchive = {};
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return out;
  for (const [name, list] of Object.entries(raw as Record<string, unknown>)) {
    if (!name || !Array.isArray(list)) continue;
    const arr: CapsuleArchiveEntry[] = [];
    for (const x of list) {
      if (!x || typeof x !== "object") continue;
      const o = x as Record<string, unknown>;
      const summary = clean(o.summary, ARCHIVE_SUMMARY_MAX);
      if (!summary) continue;
      const fromRound = Math.max(0, Math.trunc(Number(o.fromRound) || 0));
      const toRound = Math.max(fromRound, Math.trunc(Number(o.toRound) || fromRound));
      arr.push({
        fromRound,
        toRound,
        count: Math.max(1, Math.trunc(Number(o.count) || 1)),
        summary,
        updatedAt: clean(o.updatedAt, 40) || new Date(0).toISOString(),
      });
    }
    if (arr.length) out[clean(name, 30)] = arr.slice(-ARCHIVE_ENTRY_CAP);
  }
  return out;
}

/** 读胶囊磁盘账本：兼容旧版「裸数组」文件，新写入统一为 { version:2, capsules, _archive }。 */
export function readCapsuleDoc(sagaId: string): CapsuleDoc {
  const fp = filePathFor(sagaId);
  try {
    if (!fs.existsSync(fp)) return { version: 2, capsules: [], _archive: {} };
    const raw = JSON.parse(fs.readFileSync(fp, "utf8"));
    if (Array.isArray(raw)) return { version: 2, capsules: raw.filter((x) => x && typeof x === "object"), _archive: {} };
    if (raw && typeof raw === "object") {
      const o = raw as Record<string, unknown>;
      return {
        version: 2,
        capsules: Array.isArray(o.capsules) ? (o.capsules as CapsuleRecord[]).filter((x) => x && typeof x === "object") : [],
        _archive: normalizeArchive(o._archive),
      };
    }
  } catch (e: unknown) {
    console.warn("[capsule-memory] readCapsuleDoc failed:", e instanceof Error ? e.message : e);
  }
  return { version: 2, capsules: [], _archive: {} };
}

/** 只读某位角色的归档摘要（旧 → 新），供调试/后续角色卡展示使用。 */
export function loadCapsuleArchive(sagaId: string, name?: string): CapsuleArchive {
  const doc = readCapsuleDoc(sagaId);
  if (name) return doc._archive[name] ? { [name]: doc._archive[name] } : {};
  return doc._archive;
}

/** 谁算这条胶囊的「当事人」——只认 actor/target，不把路过见证者算成主人。 */
function involvedNames(cap: Pick<CapsuleRecord, "actor" | "target">): string[] {
  return Array.from(new Set([clean(cap.actor, 30), clean(cap.target, 30)].filter(Boolean)));
}

/** 把一批要移出活跃表的胶囊按角色写进 `_archive` 摘要（合并进最近一条，不删历史）。 */
function archiveCapsules(doc: CapsuleDoc, caps: CapsuleRecord[], now: string): void {
  if (!caps.length) return;
  const byName = new Map<string, CapsuleRecord[]>();
  for (const c of caps) {
    for (const n of involvedNames(c)) {
      const arr = byName.get(n) || [];
      arr.push(c);
      byName.set(n, arr);
    }
  }
  for (const [name, list] of byName) {
    const arr = doc._archive[name] || [];
    const rounds = list.map((c) => Math.max(0, Math.trunc(Number(c.round) || 0)));
    const chunk = list.map((c) => `第${Math.trunc(Number(c.round) || 0)}轮：${clean(c.summary, 80)}`).join("；").slice(0, ARCHIVE_SUMMARY_MAX);
    const last = arr[arr.length - 1];
    if (last && last.summary.length + chunk.length + 1 <= ARCHIVE_SUMMARY_MAX) {
      last.fromRound = Math.min(last.fromRound, ...rounds);
      last.toRound = Math.max(last.toRound, ...rounds);
      last.count += list.length;
      last.summary = `${last.summary}；${chunk}`;
      last.updatedAt = now;
    } else {
      arr.push({
        fromRound: Math.min(...rounds),
        toRound: Math.max(...rounds),
        count: list.length,
        summary: chunk,
        updatedAt: now,
      });
      if (arr.length > ARCHIVE_ENTRY_CAP) arr.splice(0, arr.length - ARCHIVE_ENTRY_CAP);
    }
    doc._archive[name] = arr;
  }
}

export function loadCapsules(sagaId: string, opts?: { sessionId?: string; venue?: CapsuleVenue; target?: string; limit?: number }): CapsuleRecord[] {
  try {
    let list: CapsuleRecord[] = readCapsuleDoc(sagaId).capsules;
    if (opts?.sessionId) list = list.filter((c) => c.sessionId === opts.sessionId);
    if (opts?.venue) list = list.filter((c) => c.venue === opts.venue);
    if (opts?.target) list = list.filter((c) => c.target === opts.target || c.actor === opts.target);
    const lim = Math.max(1, Math.min(CAPSULE_CAP_PER_SAGA, opts?.limit ?? 30));
    return list.slice(-lim).reverse();
  } catch (e: unknown) {
    console.warn("[capsule-memory] loadCapsules failed:", e instanceof Error ? e.message : e);
    return [];
  }
}

/**
 * v3.92.0（P4）：写入方把各角色的 memoryPolicy.tier 表传进来（见 memoryTiersOf）。
 * - core：只有最近 16 条留在活跃表；regular：只有最近 3 条；更早的按角色归档进 `_archive`（不删数据）。
 * - 未传 tiers 时不做分级裁剪，只受 240 条总上限保护（旧调用保持原行为）。
 * - 玩家本人不传进 tiers（memoryTiersOf 默认排除），所以他的行踪不会被路人上限带走。
 */
export function saveCapsule(
  record: Omit<CapsuleRecord, "id" | "at"> & { id?: string; at?: string },
  opts?: { tiers?: Record<string, NpcTier> },
): CapsuleRecord {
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
    const doc = readCapsuleDoc(record.sagaId);
    const now = entry.at;
    doc.capsules.push(entry);

    // ① 分级裁剪：每个有等级的非玩家角色，只保留最近 N 条（actor/target 任一参与）。
    //    一条胶囊只要还被某位仍保留它的角色需要，就留在活跃表；谁都不需要了才归档。
    const tiers = opts?.tiers;
    if (tiers && Object.keys(tiers).length) {
      const keepIds = new Map<string, Set<string>>();
      for (const [name, tier] of Object.entries(tiers)) {
        const keep = memoryPolicyFor(tier).capsuleKeep;
        if (keep <= 0) continue;
        const mine = doc.capsules.filter((c) => c.actor === name || c.target === name);
        keepIds.set(name, new Set(mine.slice(-keep).map((c) => c.id)));
      }
      const kept: CapsuleRecord[] = [];
      const evicted: CapsuleRecord[] = [];
      for (const c of doc.capsules) {
        const owners = involvedNames(c).filter((n) => keepIds.has(n));
        if (!owners.length) {
          kept.push(c);
          continue;
        }
        if (owners.some((n) => keepIds.get(n)!.has(c.id))) kept.push(c);
        else evicted.push(c);
      }
      doc.capsules = kept;
      archiveCapsules(doc, evicted, now);
    }

    // ② 总上限：再超 240 条，最老的按角色归档后再移出活跃表（绝不静默截断）。
    if (doc.capsules.length > CAPSULE_CAP_PER_SAGA) {
      const overflow = doc.capsules.slice(0, doc.capsules.length - CAPSULE_CAP_PER_SAGA);
      archiveCapsules(doc, overflow, now);
      doc.capsules = doc.capsules.slice(-CAPSULE_CAP_PER_SAGA);
    }
    fs.writeFileSync(fp, JSON.stringify(doc, null, 2), "utf8");
  } catch (e: unknown) {
    console.warn("[capsule-memory] saveCapsule failed:", e instanceof Error ? e.message : e);
  }
  return entry;
}
