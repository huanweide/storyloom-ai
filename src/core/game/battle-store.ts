/**
 * 战斗/战录本地存储：data/battles/<sagaId>.json（活跃窗口）+ <sagaId>.archive.json（归档摘要）
 *
 * 不新增数据库表，也不往 GameState 正文里塞 —— 战录是独立账本，
 * 但和小说共用同一段世界与角色。文件随游戏本走，跨章保留。
 *
 * v3.92 战录升级：不再 slice(-20) 硬丢旧战录。
 * 活跃窗口最多 20 场（进行中的场次永远保留）；被挤出去的场次压缩成摘要搬进归档文件，
 * 像胶囊归档一样「搬家不删数据」。
 */

import { mkdir, readFile, writeFile } from "fs/promises";
import path from "path";
import type { BattleRecord } from "./battle-types";
import { battleSummaryLine, inferBattleVenue, normalizeBattleRecord } from "./battle-ledger";

const MAX_BATTLES = 20;
const MAX_ARCHIVE = 200;

export interface BattleArchiveEntry {
  id: string;
  title: string;
  venue?: BattleRecord["venue"];
  mode?: BattleRecord["mode"];
  left: string[];
  right: string[];
  status: BattleRecord["status"];
  outcome?: BattleRecord["outcome"];
  result?: string;
  rounds: number;
  triggerRound?: number;
  sessionId?: string;
  exposure?: BattleRecord["exposure"];
  knownBy?: string[];
  summary: string;
  createdAt: number;
  archivedAt: number;
}

function battlesDir(): string {
  return path.join(process.cwd(), "data", "battles");
}

function fileOf(sagaId: string): string {
  return path.join(battlesDir(), `${String(sagaId || "").replace(/[^a-zA-Z0-9_-]/g, "_")}.json`);
}

function archiveFileOf(sagaId: string): string {
  return path.join(battlesDir(), `${String(sagaId || "").replace(/[^a-zA-Z0-9_-]/g, "_")}.archive.json`);
}

function archiveEntryOf(b: BattleRecord): BattleArchiveEntry {
  return {
    id: b.id,
    title: b.title,
    venue: inferBattleVenue(b),
    mode: b.mode,
    left: b.left || [],
    right: b.right || [],
    status: b.status,
    ...(b.outcome ? { outcome: b.outcome } : {}),
    ...(b.result ? { result: b.result } : {}),
    rounds: (b.rounds || []).length,
    ...(b.triggerRound != null ? { triggerRound: b.triggerRound } : {}),
    ...(b.sessionId ? { sessionId: b.sessionId } : {}),
    ...(b.exposure ? { exposure: b.exposure } : {}),
    ...(b.knownBy?.length ? { knownBy: b.knownBy } : {}),
    summary: battleSummaryLine(b),
    createdAt: Number(b.createdAt) || 0,
    archivedAt: Date.now(),
  };
}

export async function readBattleArchive(sagaId: string): Promise<BattleArchiveEntry[]> {
  if (!sagaId) return [];
  try {
    const raw = await readFile(archiveFileOf(sagaId), "utf8");
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? (arr as BattleArchiveEntry[]) : [];
  } catch {
    return [];
  }
}

async function appendArchive(sagaId: string, evicted: BattleRecord[]): Promise<void> {
  if (!evicted.length) return;
  const old = await readBattleArchive(sagaId);
  const byId = new Map<string, BattleArchiveEntry>();
  for (const e of old) byId.set(e.id, e);
  for (const b of evicted) byId.set(b.id, archiveEntryOf(b));
  const merged = Array.from(byId.values())
    .sort((a, b) => (Number(b.createdAt) || 0) - (Number(a.createdAt) || 0))
    .slice(0, MAX_ARCHIVE);
  await mkdir(battlesDir(), { recursive: true });
  await writeFile(archiveFileOf(sagaId), JSON.stringify(merged, null, 2), "utf8");
}

export async function readBattles(sagaId: string): Promise<BattleRecord[]> {
  if (!sagaId) return [];
  try {
    const raw = await readFile(fileOf(sagaId), "utf8");
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? (arr as BattleRecord[]).map(normalizeBattleRecord) : [];
  } catch {
    return [];
  }
}

/**
 * 写活跃窗口：进行中的场次 + 最近收束的场次凑满 MAX_BATTLES，其余搬进归档。
 * 顺序保持原样（新场次在末尾，与旧 slice(-20) 语义一致）。
 */
export async function writeBattles(sagaId: string, list: BattleRecord[]): Promise<void> {
  await mkdir(battlesDir(), { recursive: true });
  const rows = Array.isArray(list) ? list : [];
  if (rows.length <= MAX_BATTLES) {
    await writeFile(fileOf(sagaId), JSON.stringify(rows.slice(-MAX_BATTLES), null, 2), "utf8");
    return;
  }
  const keep = new Set<BattleRecord>();
  for (const b of rows) if (b.status === "active") keep.add(b);
  for (let i = rows.length - 1; i >= 0 && keep.size < MAX_BATTLES; i -= 1) keep.add(rows[i]);
  const active = rows.filter((b) => keep.has(b));
  const evicted = rows.filter((b) => !keep.has(b));
  await appendArchive(sagaId, evicted);
  await writeFile(fileOf(sagaId), JSON.stringify(active, null, 2), "utf8");
}

export async function saveBattle(sagaId: string, battle: BattleRecord): Promise<BattleRecord> {
  const list = await readBattles(sagaId);
  const idx = list.findIndex((b) => b.id === battle.id);
  if (idx >= 0) list[idx] = battle;
  else list.push(battle);
  await writeBattles(sagaId, list);
  return battle;
}

export async function getBattle(sagaId: string, battleId: string): Promise<BattleRecord | null> {
  const list = await readBattles(sagaId);
  const found = list.find((b) => b.id === battleId);
  if (found) return found;
  // 已被挤进归档的旧场次：还能读回摘要（不丢）。
  const old = (await readBattleArchive(sagaId)).find((e) => e.id === battleId);
  if (!old) return null;
  return { ...old, sagaId, hp: {}, maxHp: {}, rounds: [], updatedAt: old.archivedAt } as BattleRecord;
}

/**
 * 回退时彻底清除某会话自 fromRound 起产生的所有战录（活跃窗口 + 归档文件）。
 * 只删本会话（或无 sessionId 的旧战录）且 triggerRound >= fromRound 的条目；返回被删 battleId。
 */
export async function purgeBattlesFromRound(
  sagaId: string,
  sessionId: string,
  fromRound: number,
): Promise<string[]> {
  if (!sagaId || !sessionId) return [];
  const shouldPurge = (b: { sessionId?: string; triggerRound?: number }): boolean => {
    const sameSession = b.sessionId === sessionId || !b.sessionId;
    return sameSession && (b.triggerRound ?? 0) >= fromRound;
  };
  const removed = new Set<string>();

  const list = await readBattles(sagaId);
  const kept = list.filter((b) => {
    if (shouldPurge(b)) {
      removed.add(b.id);
      return false;
    }
    return true;
  });
  if (kept.length !== list.length) {
    await mkdir(battlesDir(), { recursive: true });
    await writeFile(fileOf(sagaId), JSON.stringify(kept, null, 2), "utf8");
  }

  const archived = await readBattleArchive(sagaId);
  const keptArchived = archived.filter((b) => {
    if (shouldPurge(b)) {
      removed.add(b.id);
      return false;
    }
    return true;
  });
  if (keptArchived.length !== archived.length) {
    await mkdir(battlesDir(), { recursive: true });
    await writeFile(archiveFileOf(sagaId), JSON.stringify(keptArchived, null, 2), "utf8");
  }

  return Array.from(removed);
}
