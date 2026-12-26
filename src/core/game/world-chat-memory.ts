/**
 * 传音 · 个人短期记忆（v3.38.0）
 *
 * 用户定调（2026-12-20）：
 *   「传音将作为一定权重的个人记忆（个人短期记忆，谈长了才落成事件才是长期记忆）」
 *
 * 所以传音不是「聊完就忘」，也不是「每句都算一件大事」：
 *
 *   ① 每条传音（玩家发的、NPC 回的、NPC 之间的）按内容长短与分量计一个权重（1–4），
 *      记进这条线上每个人自己的「短期记忆」——他记得自己说过什么、听过什么。
 *      短期记忆只是零碎的话：不进「经历」、不进世界事实、不算长期记忆。
 *   ② 同一条传音线里还没落账的权重攒到 CHAT_THREAD_SETTLE_WEIGHT（默认 12）——
 *      才算「谈长了」：把这些话压成一条 NpcEvent（kind: "talk", weight: "notable"）
 *      写进双方的经历流。那才是长期记忆的原料（Tier 判定 / 长期记忆总结都读它）。
 *   ③ 落成之后这些短期记忆条目标记 settled，不再重复计重；以后再谈长了，再落一条新的事件。
 *
 * 权重口径（全部可见、可单测，不是随机数）：
 *   1  说了一句（寒暄、应答）
 *   +1 句子长过 24 字（不是敷衍）
 *   +1 句子长过 60 字（认真说了心里话）
 *   +1 话里带着承诺/交易/威胁/求告/表白/警告这类重话
 *   +1 带问号（话头还悬着，等一个回音）
 *   上限 4
 *
 * 纯函数，零模型调用。
 */
import { appendEvent, type NpcEvent } from "./world-memory";
import { normalizeThreads } from "./world-inbox";
import { isLegacyThreadTopic } from "./world-feed-filter";

export interface ChatMemoryItem {
  id: string;
  /** 这条记忆记在谁心里（说话双方各记一份） */
  owner: string;
  /** 对端：私聊是对方名字，群聊是群名 */
  with: string;
  threadId: string;
  round: number;
  /** 这句话是谁说的 */
  from: string;
  text: string;
  /** 这句话的分量（1–4） */
  weight: number;
  /** 是否已经随「谈长了」落成事件 */
  settled?: boolean;
}

export const CHAT_MEMORY_CAP = 240;
export const CHAT_MEMORY_TEXT_MAX = 200;
export const CHAT_LINE_MAX_WEIGHT = 4;
/** 同一条传音线累计多少权重才算「谈长了」，落成一条 notable 经历 */
export const CHAT_THREAD_SETTLE_WEIGHT = 12;

const HEAVY = /(应下|答应|承诺|发誓|约定|交易|换你|条件|警告|威胁|最后通牒|别告诉|秘密|背叛|杀|救命|救你|求你|帮我|欠你|还你|喜欢|爱你|恨你|想你|要你|别走|留下|等我|来见我|小心|当心|保重|对不住|对不起)/;

function clip(v: unknown, max: number): string {
  return String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);
}

/** 一句话的分量（1–4）。空话 0 分，不记。 */
export function chatLineWeight(text: unknown): number {
  const t = String(text ?? "").replace(/\s+/g, " ").trim();
  if (!t) return 0;
  let w = 1;
  if (t.length >= 24) w += 1;
  if (t.length >= 60) w += 1;
  if (HEAVY.test(t)) w += 1;
  if (/[？?]/.test(t)) w += 1;
  return Math.min(CHAT_LINE_MAX_WEIGHT, w);
}

/** 读档容错。 */
export function normalizeChatMemory(raw: unknown): ChatMemoryItem[] {
  if (!Array.isArray(raw)) return [];
  const out: ChatMemoryItem[] = [];
  const seen = new Set<string>();
  for (const x of raw.slice(-CHAT_MEMORY_CAP * 2)) {
    if (!x || typeof x !== "object") continue;
    const o = x as Record<string, unknown>;
    const owner = clip(o.owner, 24);
    const from = clip(o.from, 24);
    const text = clip(o.text, CHAT_MEMORY_TEXT_MAX);
    if (!owner || !from || !text) continue;
    const threadId = clip(o.threadId, 40);
    const id = clip(o.id, 90) || `cm-${threadId}-${owner}-${out.length}`;
    if (seen.has(id)) continue;
    seen.add(id);
    const rawW = Number(o.weight);
    out.push({
      id,
      owner,
      with: clip(o.with, 24),
      threadId,
      round: Number.isFinite(Number(o.round)) ? Math.max(0, Math.trunc(Number(o.round))) : 0,
      from,
      text,
      weight: Number.isFinite(rawW) ? Math.min(CHAT_LINE_MAX_WEIGHT, Math.max(1, Math.trunc(rawW))) : chatLineWeight(text),
      ...(o.settled === true ? { settled: true as const } : {}),
    });
  }
  return out.slice(-CHAT_MEMORY_CAP);
}

/**
 * 把 threads 里已经存在、但短期记忆里还没有的传音逐句补记进每个人的短期记忆。
 * 幂等：按 `cm-<threadId>-<msgId>-<owner>` 去重。
 */
export function syncChatMemoryFromThreads(
  memory: ChatMemoryItem[] | undefined,
  threads: unknown,
  opts: { round?: number } = {}
): ChatMemoryItem[] {
  const out = [...(memory || [])];
  const seen = new Set(out.map((i) => i.id));
  for (const t of normalizeThreads(threads)) {
    if (isLegacyThreadTopic(t.topic)) continue;
    const msgs = t.messages || [];
    if (!msgs.length) continue;
    // 私聊：成员 + 对方（老数据 members 常缺一方）；群聊：with 是群名，不是人，不能当记忆的主人
    const rawMembers = t.kind === "group" ? [...(t.members || [])] : [...(t.members || []), t.with];
    const members = Array.from(new Set(rawMembers.map((s) => clip(s, 24)).filter(Boolean)));
    if (!members.length) continue;
    for (const m of msgs) {
      const text = clip(m.text, CHAT_MEMORY_TEXT_MAX);
      if (!text) continue;
      const w = chatLineWeight(text);
      if (!w) continue;
      const round = Number.isFinite(Number(m.round)) ? Math.max(0, Math.trunc(Number(m.round))) : (opts.round || 0);
      const from = clip(m.from, 24) || members[0];
      for (const owner of members) {
        const id = `cm-${t.id}-${m.id}-${owner}`.slice(0, 90);
        if (seen.has(id)) continue;
        seen.add(id);
        const peer = t.kind === "group" ? (t.with || "群聊") : (members.find((x) => x !== owner) || t.with || "");
        out.push({ id, owner, with: peer, threadId: t.id, round, from, text, weight: w });
      }
    }
  }
  return out.slice(-CHAT_MEMORY_CAP);
}

export interface AdvanceChatMemoryResult {
  memory: ChatMemoryItem[];
  events: NpcEvent[];
  /** 这次新落成的事件文本（给 notes / 调试用） */
  fresh: string[];
}

/**
 * 「谈长了」才落成事件：同一条线上未落账的权重合计 ≥ threshold，
 * 就把这些话压成一条 notable 的 NpcEvent（kind: "talk"）写进经历流（长期记忆的原料）。
 */
export function settleLongChats(input: {
  memory?: ChatMemoryItem[];
  events?: NpcEvent[];
  round?: number;
  seed?: number;
  threshold?: number;
}): AdvanceChatMemoryResult {
  const memory = [...(input.memory || [])];
  let events = input.events || [];
  const threshold = Math.max(2, Math.trunc(input.threshold ?? CHAT_THREAD_SETTLE_WEIGHT));
  const fresh: string[] = [];
  const byThread = new Map<string, number[]>();
  memory.forEach((it, idx) => {
    if (it.settled || !it.threadId) return;
    const list = byThread.get(it.threadId) || [];
    list.push(idx);
    byThread.set(it.threadId, list);
  });

  for (const idxs of byThread.values()) {
    const items = idxs.map((i) => memory[i]);
    const total = items.reduce((n, it) => n + (Number(it.weight) || 1), 0);
    if (total < threshold) continue;
    // 参与者：这条线上出现过的 owner（私聊两位；群聊全体）
    const names = Array.from(new Set(items.map((it) => it.owner).filter(Boolean)));
    if (!names.length) continue;
    const isGroup = names.length > 2;
    const groupName = items[0].with || "群聊";
    const ordered = [...items].sort((a, b) => a.round - b.round);
    const last = ordered[ordered.length - 1];
    const snippet = clip(last.text, 26);
    const n = items.length;
    const line = isGroup
      ? `${names.join("、")}在「${groupName}」里传音长谈（${n}句），最后说到「${snippet}」`
      : `${names.join("与")}传音长谈（${n}句），最后说到「${snippet}」`;
    const round = Math.max(input.round || 0, ...items.map((it) => Number(it.round) || 0));
    events = appendEvent(events, {
      line,
      kind: "talk",
      who: names,
      knownBy: names,
      round,
      weight: "notable",
      seed: input.seed ?? 0,
    });
    fresh.push(line);
    for (const i of idxs) memory[i] = { ...memory[i], settled: true };
  }
  return { memory, events, fresh };
}

/** 一步到位：从 threads 补记短期记忆 → 谈长了的落成事件。 */
export function advanceChatMemory(input: {
  memory?: ChatMemoryItem[];
  events?: NpcEvent[];
  threads?: unknown;
  round?: number;
  seed?: number;
  threshold?: number;
}): AdvanceChatMemoryResult {
  const synced = syncChatMemoryFromThreads(input.memory, input.threads, { round: input.round });
  return settleLongChats({
    memory: synced,
    events: input.events,
    round: input.round,
    seed: input.seed,
    threshold: input.threshold,
  });
}

/** 某人的最近传音短期记忆（可限定对端）。 */
export function recentChatMemory(
  memory: ChatMemoryItem[] | undefined,
  owner: string,
  opts: { with?: string; limit?: number } = {}
): ChatMemoryItem[] {
  const o = String(owner || "").trim();
  if (!o) return [];
  const withWho = (opts.with || "").trim();
  const limit = Math.max(1, Math.min(20, Math.trunc(opts.limit ?? 6)));
  return (memory || [])
    .filter((it) => it.owner === o && (!withWho || it.with === withWho))
    .slice(-limit);
}

/** 给聊天 / 旁白提示词用：他最近在传音里说过、听过的话（短期记忆，不算定论）。 */
export function renderChatMemoryForPrompt(
  memory: ChatMemoryItem[] | undefined,
  owner: string,
  opts: { with?: string; limit?: number } = {}
): string {
  const items = recentChatMemory(memory, owner, opts);
  if (!items.length) return "";
  const lines = items.map((it) => {
    const said = it.from === it.owner ? "你说" : `收到${it.from}说`;
    const settled = it.settled ? "（已谈长，落进经历）" : "";
    return `· 第${it.round}轮 ${said}：「${clip(it.text, 90)}」${settled}`;
  });
  return [
    "【你最近在传音里说过、听过的话（个人短期记忆）】",
    "这些还只是零碎的只言片语，不算已经发生的大事；你可以顺着接话，也可以翻脸不认，但别装作没听过：",
    ...lines,
  ].join("\n");
}
