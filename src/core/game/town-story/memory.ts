/**
 * 城镇传音 · 持有者视角的长期记忆（A · 十年后仍记得的事）
 *
 * 判据（来自分工单 A）：
 *   ① 记忆属于持有人 owner，subject 是他当时认得的对象（可为蒙面代号）；
 *      text 已由上游按该人视角过滤，本模块绝不拿全知事件补人名。
 *   ② 同一 owner+id 重放保留首次；空白人物/文本、非法时间不录入。
 *   ③ pinned 固定记忆不受时间与琐事数量影响；普通条目每人只留最近 24 条，
 *      不挤掉其他人的条目；旧对象不可变。
 *   ④ 纠错是新记录，引用本人旧条目；拒绝跨人、引用不存在与循环引用。
 *      回忆默认不把被纠正的说法当现状，但历史可追溯，和解不抹掉过往。
 *   ⑤ recall 只取该 owner 对所问对象的相关条目：相关纠错优先，再看固定标记、
 *      时间与稳定 ID；默认 3 条、最多 5 条，limit=0 返回空；只控制取出量，不删档。
 *
 * 纯规则模块：不写库、不扣体力、不推进时间、不直接发消息、不返回隐藏字段。
 * tick 为整合方传入的非负整数游戏时序；顺序相同的重试不是新事件。
 */
export type MemoryKind =
  | "loss"
  | "oath"
  | "grace"
  | "humiliation"
  | "betrayal"
  | "identity"
  | "ordinary"
  | "correction";

export type MemoryBasis = "seen" | "told" | "suspected";

export type Memory = {
  id: string;
  causeId: string;
  owner: string;
  subject: string;
  tick: number;
  kind: MemoryKind;
  basis: MemoryBasis;
  text: string;
  pinned: boolean;
  corrects?: string;
};

/** 普通（非 pinned）条目按持有人分别保留的最近条数 */
export const ORDINARY_CAP_PER_OWNER = 24;
/** recall 默认/上限条数 */
export const RECALL_DEFAULT_LIMIT = 3;
export const RECALL_MAX_LIMIT = 5;

const KINDS: ReadonlySet<string> = new Set<MemoryKind>([
  "loss", "oath", "grace", "humiliation", "betrayal", "identity", "ordinary", "correction",
]);
const BASES: ReadonlySet<string> = new Set<MemoryBasis>(["seen", "told", "suspected"]);

function nonBlank(v: unknown): v is string {
  return typeof v === "string" && v.trim().length > 0;
}

function validTick(v: unknown): v is number {
  return typeof v === "number" && Number.isSafeInteger(v) && v >= 0;
}

function validEntry(e: Memory): boolean {
  if (!e || typeof e !== "object") return false;
  if (!nonBlank(e.id) || !nonBlank(e.owner) || !nonBlank(e.subject) || !nonBlank(e.text)) return false;
  if (!validTick(e.tick)) return false;
  if (!KINDS.has(e.kind) || !BASES.has(e.basis) || typeof e.pinned !== "boolean") return false;
  if (e.corrects !== undefined && !nonBlank(e.corrects)) return false;
  return true;
}

/** 只把前后空白规范化；无空白时保留原对象引用，绝不原地修改输入。 */
function normalizeEntry(e: Memory): Memory {
  const trimmed = {
    id: e.id.trim(),
    causeId: typeof e.causeId === "string" ? e.causeId.trim() : e.causeId,
    owner: e.owner.trim(),
    subject: e.subject.trim(),
    text: e.text.trim(),
    corrects: e.corrects === undefined ? undefined : e.corrects.trim(),
  };
  const unchanged =
    trimmed.id === e.id &&
    trimmed.causeId === e.causeId &&
    trimmed.owner === e.owner &&
    trimmed.subject === e.subject &&
    trimmed.text === e.text &&
    trimmed.corrects === e.corrects;
  if (unchanged) return e;
  return {
    ...e,
    id: trimmed.id,
    causeId: trimmed.causeId,
    owner: trimmed.owner,
    subject: trimmed.subject,
    text: trimmed.text,
    ...(trimmed.corrects === undefined ? {} : { corrects: trimmed.corrects }),
  };
}

/** 稳定排序：纠错 > 固定 > 时间近 > ID 字典序（与输入顺序无关） */
function comparePriority(a: Memory, b: Memory): number {
  const ca = a.kind === "correction" ? 1 : 0;
  const cb = b.kind === "correction" ? 1 : 0;
  if (ca !== cb) return cb - ca;
  const pa = a.pinned ? 1 : 0;
  const pb = b.pinned ? 1 : 0;
  if (pa !== pb) return pb - pa;
  if (a.tick !== b.tick) return a.tick > b.tick ? -1 : 1;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

/**
 * 校验纠错记录：必须引用已存在的本人旧条目，且沿 corrects 链不构成循环。
 * 跨人引用、引用不存在、循环引用一律拒绝。
 */
function validCorrection(old: readonly Memory[], entry: Memory): boolean {
  if (entry.kind !== "correction") return true;
  const ref = entry.corrects;
  if (!nonBlank(ref)) return false;

  const byId = new Map<string, Memory>();
  for (const m of old) if (m && nonBlank(m.id) && !byId.has(m.id)) byId.set(m.id, m);

  const first = byId.get(ref);
  if (!first) return false; // 引用不存在的记录
  if (first.owner !== entry.owner) return false; // 跨人纠错

  const seen = new Set<string>([entry.id]);
  let cur: Memory | undefined = first;
  while (cur) {
    if (seen.has(cur.id)) return false; // 指回自己或形成环
    seen.add(cur.id);
    if (cur.kind !== "correction" || !nonBlank(cur.corrects)) break;
    const next: Memory | undefined = byId.get(cur.corrects);
    if (next && next.owner !== entry.owner) return false;
    cur = next;
  }
  return true;
}

/** 按 owner 独立裁剪非 pinned 条目到最近 24 条；pinned 全留，旧对象引用不变。 */
function capOrdinary(list: readonly Memory[]): Memory[] {
  const byOwner = new Map<string, { idx: number; mem: Memory }[]>();
  for (let i = 0; i < list.length; i += 1) {
    const m = list[i];
    if (m.pinned) continue;
    const arr = byOwner.get(m.owner) || [];
    arr.push({ idx: i, mem: m });
    byOwner.set(m.owner, arr);
  }
  const drop = new Set<number>();
  for (const arr of byOwner.values()) {
    if (arr.length <= ORDINARY_CAP_PER_OWNER) continue;
    const ranked = [...arr].sort((a, b) => comparePriority(a.mem, b.mem));
    const keep = new Set(ranked.slice(0, ORDINARY_CAP_PER_OWNER).map((x) => x.idx));
    for (const x of arr) if (!keep.has(x.idx)) drop.add(x.idx);
  }
  if (!drop.size) return [...list];
  const out: Memory[] = [];
  for (let i = 0; i < list.length; i += 1) if (!drop.has(i)) out.push(list[i]);
  return out;
}

/**
 * 写入一条记忆。纯函数：输入只读，返回新数组，旧对象引用保持不变。
 * 重复 owner+id、非法条目或非法纠错均返回原内容的浅拷贝（保留首次记录）。
 */
export function remember(old: readonly Memory[], entry: Memory): Memory[] {
  if (!validEntry(entry)) return [...old];
  const clean = normalizeEntry(entry);
  if (old.some((m) => m && m.owner === clean.owner && m.id === clean.id)) return [...old];
  if (!validCorrection(old, clean)) return [...old];
  return capOrdinary([...old, clean]);
}

/**
 * 回忆某位持有人对所问对象的相关条目。
 *
 * - 空 owner / 空对象列表 / limit<=0 返回空；
 * - 只取该 owner 且 subject 在 subjects 中的条目；
 * - 默认不把已被本人纠错记录纠正的旧说法当现状（历史仍在 old 中、可由 corrects 追溯）；
 * - 相关纠错优先，再看固定标记、时间近、稳定 ID；默认 3 条、最多 5 条；不删档。
 */
export function recall(
  old: readonly Memory[],
  owner: string,
  subjects: readonly string[],
  limit?: number,
): Memory[] {
  const req = limit === undefined ? RECALL_DEFAULT_LIMIT : limit;
  if (typeof req !== "number" || !Number.isFinite(req) || req <= 0) return [];
  const take = Math.min(RECALL_MAX_LIMIT, Math.floor(req));
  const o = typeof owner === "string" ? owner.trim() : "";
  if (!o || !Array.isArray(subjects) || subjects.length === 0) return [];

  const wanted = new Set<string>();
  for (const s of subjects) if (typeof s === "string" && s.trim().length > 0) wanted.add(s.trim());
  if (!wanted.size) return [];

  // 被纠正集合按该 owner 的全部记忆计算：即便纠错记录指向另一个 subject，
  // 旧的错误说法也不会被当作现状召回。
  const corrected = new Set<string>();
  for (const m of old) {
    if (m && m.owner === o && m.kind === "correction" && nonBlank(m.corrects)) corrected.add(m.corrects.trim());
  }

  const mine: Memory[] = [];
  for (const m of old) {
    if (m && m.owner === o && wanted.has(m.subject) && !corrected.has(m.id)) mine.push(m);
  }
  mine.sort(comparePriority);
  return mine.slice(0, take);
}
