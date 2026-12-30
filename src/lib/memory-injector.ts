/**
 * 记忆注入器 —— Token 优化五策略
 *
 * 把 classifyEvents 输出的 TieredMemory 转成可注入 prompt 的优化文本块。
 * 五个策略独立可测，组合使用时综合节省 ~60% token。
 *
 * 策略 1：JSON 结构化注入  —— S 级用紧凑 JSON，省 ~40% vs 自然语言
 * 策略 2：选择性字段注入    —— A 级只输出章节号+描述，不输出元数据
 * 策略 3：增量去重          —— 对比 recentContext，已在其中的事件跳过
 * 策略 4：引用压缩          —— B 级用 "Ch3:关键词" 索引，不用完整句子
 * 策略 5：分层优先级截断    —— S 全量 → A 40%预算 → B 20%预算，超预算静默丢弃
 */

import type { TieredMemory, TieredEvent } from "@/lib/memory-classifier";
import { rankMemoryEvents, type MemoryRelevanceContext } from "@/lib/memory-relevance";

// ═══════════════════════════════════════════
// 类型
// ═══════════════════════════════════════════

export interface InjectionBudget {
  /** 总 token 预算（整个记忆注入块的上限） */
  maxTokens: number;
  /** S 级占比，默认 0.40 */
  sTierRatio: number;
  /** A 级占比，默认 0.40 */
  aTierRatio: number;
  /** B 级占比，默认 0.20 */
  bTierRatio: number;
}

export const DEFAULT_BUDGET: InjectionBudget = {
  maxTokens: 800,
  sTierRatio: 0.40,
  aTierRatio: 0.40,
  bTierRatio: 0.20,
};

// ═══════════════════════════════════════════
// 策略 3：增量去重
// ═══════════════════════════════════════════

/**
 * 从事件列表中移除内容与 recentContext 高度重叠的事件。
 * 用 30 字符窗口做子串匹配——如果事件的任意 30 字符子串已出现在 recentContext 中，则跳过。
 */
function dedupeEvents(events: TieredEvent[], recentContext: string): TieredEvent[] {
  if (!recentContext || recentContext.length < 30) return events;
  const ctx = recentContext.toLowerCase();

  return events.filter((e) => {
    const content = e.content.toLowerCase();
    // 滑动窗口：30 字符子串匹配
    for (let i = 0; i <= content.length - 30; i++) {
      const sub = content.slice(i, i + 30);
      if (ctx.includes(sub)) return false; // 重复，过滤掉
    }
    return true;
  });
}

// ═══════════════════════════════════════════
// 策略 1：JSON 结构化注入（S 级）
// ═══════════════════════════════════════════

/**
 * S 级用紧凑 JSON 格式，每条一行的结构化摘要。
 * 自然语言："第3章关键转折 — 李尘在宗门大比中击败内门弟子获得秘境资格"
 * JSON 格式：`{"ch":3,"e":"宗门大比击败内门弟子→秘境资格","imp":"角色_李尘"}`
 *
 * 节省：省掉"第X章关键转折—""获得"等连接词，~40%。
 */
/** 三个分层标题：编译器要把「标题」与「条目」分开计价，所以单独持有 */
const S_TIER_HEADER = "## 🔴 S级记忆——核心不可遗忘（结构化）";
const A_TIER_HEADER = "## 🟡 A级记忆——近期关键事件";
const B_TIER_HEADER = "## ⚪ B级记忆——历史归档（关键词索引）";

function formatSTierStructured(events: TieredEvent[]): string[] {
  if (events.length === 0) return [];

  const lines: string[] = [S_TIER_HEADER];
  for (const e of events) {
    const ch = e.chapterNumber ?? "?";
    // 提取涉及角色名（从 content 中提取【核心角色·xxx】格式）
    const roleMatch = e.content.match(/【核心角色·([^·]+)】/);
    const imp = roleMatch ? roleMatch[1] : e.importance;
    // 提取纯事件描述（去前缀标签）
    const desc = e.content
      .replace(/^【[^】]+】/, "")
      .replace(/^第\d+章[—\-]\s*/, "")
      .slice(0, 100); // 截断过长描述

    lines.push(`{"ch":${ch},"e":"${desc}","imp":"${imp}"}${e.importance === "critical" ? " ⚠️逾期" : ""}`);
  }
  return lines;
}

// ═══════════════════════════════════════════
// 策略 2：选择性字段注入（A 级）
// ═══════════════════════════════════════════

/**
 * A 级只输出章节号 + 事件描述，不输出 source/importance 等元数据。
 * 格式：`- Ch5: 李尘进入秘境试炼，遭遇妖兽袭击`
 */
function formatATierSelective(events: TieredEvent[]): string[] {
  if (events.length === 0) return [];

  const lines: string[] = [A_TIER_HEADER];
  for (const e of events) {
    const ch = e.chapterNumber ?? "?";
    const desc = e.content
      .replace(/^第\d+章[—\-]\s*/, "")
      .slice(0, 80);
    lines.push(`- Ch${ch}: ${desc}`);
  }
  return lines;
}

// ═══════════════════════════════════════════
// 策略 4：引用压缩（B 级）
// ═══════════════════════════════════════════

/**
 * B 级压缩为关键词索引，不用完整句子。
 * 格式：`Ch3:玉佩伏笔 | Ch5:秘境试炼 | Ch7:宗门大比`
 * 一行搞定全部 B 级事件。
 */
function formatBTierSnippets(events: TieredEvent[]): string[] {
  const snippets: string[] = [];
  for (const e of events) {
    const ch = e.chapterNumber ?? "?";
    // 取前 15 字做关键词摘要
    const kw = e.content
      .replace(/^第\d+章[—\-]\s*/, "")
      .replace(/^【[^】]+】/, "")
      .slice(0, 15);
    snippets.push(`Ch${ch}:${kw}`);
  }
  return snippets;
}

/**
 * 兼容旧接口：整块文本形态（标题 + 一行索引）。
 * 预算编译走 formatBTierSnippets —— 只有按条计价，超预算时才能「整条不装」，
 * 而不是把某个关键词从中间切断。
 */
function formatBTierCompressed(events: TieredEvent[]): string[] {
  if (events.length === 0) return [];
  return [B_TIER_HEADER, formatBTierSnippets(events).join(" | ")];
}

// ═══════════════════════════════════════════
// 策略 5：分层优先级截断（真 Token 计价的预算编译器）
// ═══════════════════════════════════════════

/** 编译中的一层：标题 + 候选条目 + 实际装进去几条 */
interface TierSlot {
  header: string;
  items: string[];
  /** 从头部开始装进去的条目数（0 表示这一层不输出） */
  taken: number;
  /** 条目分隔符：S/A 各占一行；B 拼成一行用 " | " */
  sep: "\n" | " | ";
}

/**
 * 按当前 taken 计数渲染该层文本。
 * 一条都没装进去时返回空串——不留下只有标题的空壳。
 */
function renderTier(t: TierSlot): string {
  if (t.taken <= 0) return "";
  return t.header + "\n" + t.items.slice(0, t.taken).join(t.sep);
}

/** 该层当前占用 token（含标题与分隔符）；一层都没装时为 0 */
function tierTokens(t: TierSlot, countTokens: (text: string) => number): number {
  const text = renderTier(t);
  return text.length === 0 ? 0 : countTokens(text);
}

/**
 * 贪心装填：按给定顺序把条目装进 cap 以内，装不下就停（保持「靠前的优先」语义）。
 *
 * 与旧实现的三处关键差别：
 *   1. 逐条用**真实 countTokens 增量计价**，不再用「字符数 ÷ 4」估算；
 *   2. 标题单独计价，且**一条都没装进去时不输出标题**——
 *      旧实现会在极小预算下留下光秃秃的标题行（实测 40 token 预算白烧 29 token 什么都没说）；
 *   3. 超预算时**整条不装**，绝不把条目从中间切断。
 */
function fillTier(
  tier: TierSlot,
  cap: number,
  countTokens: (text: string) => number,
): void {
  tier.taken = 0;
  if (tier.items.length === 0 || cap <= 0) return;

  const headerTokens = countTokens(tier.header);
  if (headerTokens > cap) return;

  let used = headerTokens;
  for (let i = 0; i < tier.items.length; i++) {
    const cost = countTokens((i === 0 ? "\n" : tier.sep) + tier.items[i]);
    if (used + cost > cap) break;
    used += cost;
    tier.taken = i + 1;
  }
}

/**
 * 按预算编译三层记忆：S → A → B，超预算整条丢弃（不切半个词）。
 *
 * 分配规则（每条都写清「为什么这么改」）：
 *   1. **S 吃 sTierRatio 上限**：与旧实现一致，防止 S 自己吃光全部预算；
 *      预算极小到 sCap=0 时放宽到全部预算——最紧的时候更应该先保 S。
 *   2. **S 的空闲份额下放给 A**：旧实现里 S 没用完的额度只按
 *      aTierRatio/(aTierRatio+bTierRatio) 折算，剩下的直接蒸发。
 *   3. **B 的份额是硬留底，不是「剩下的」**：旧实现 A 的上限由「剩余量」推出，
 *      A 一多就把 B 挤成 0 —— 实测 300 token 预算下当年埋的伏笔一条都进不来。
 *      现在 A 的可用额度先扣掉 bCap，B 永远拿得到自己那一份。
 *   4. **A 用不满的余量归 B**：B 是全书历史索引，多一点能救回更远的伏笔。
 *   5. **硬不变量**：返回文本的真实 token 数 **恒 ≤ maxTokens**。
 *      旧实现 B 级用 `slice(0, bBudget * 4)` 粗截断，实测 120 token 预算产出 154（128%）。
 */
interface BudgetCompileDetail {
  text: string;
  taken: [number, number, number];
  totals: [number, number, number];
  used: [number, number, number];
  finalTokens: number;
}

function compileWithinBudgetDetailed(
  sItems: string[],
  aItems: string[],
  bItems: string[],
  budget: InjectionBudget,
  countTokens: (text: string) => number,
): BudgetCompileDetail {
  const max = Math.max(0, Math.floor(budget.maxTokens));
  const zero: BudgetCompileDetail = {
    text: "",
    taken: [0, 0, 0],
    totals: [sItems.length, aItems.length, bItems.length],
    used: [0, 0, 0],
    finalTokens: 0,
  };
  if (max === 0) return zero;

  const ratioOf = (r: number, fallback: number) => (Number.isFinite(r) && r >= 0 ? r : fallback);
  const rS = ratioOf(budget.sTierRatio, DEFAULT_BUDGET.sTierRatio);
  const rA = ratioOf(budget.aTierRatio, DEFAULT_BUDGET.aTierRatio);
  const rB = ratioOf(budget.bTierRatio, DEFAULT_BUDGET.bTierRatio);

  const capS = Math.floor(max * rS);
  const capA = Math.floor(max * rA);
  const capB = Math.floor(max * rB);

  const slotS: TierSlot = { header: S_TIER_HEADER, items: sItems, taken: 0, sep: "\n" };
  const slotA: TierSlot = { header: A_TIER_HEADER, items: aItems, taken: 0, sep: "\n" };
  const slotB: TierSlot = { header: B_TIER_HEADER, items: bItems, taken: 0, sep: " | " };

  // ── S：先保核心记忆（预算极小到 capS=0 时放宽到全部预算）
  fillTier(slotS, capS > 0 ? Math.min(max, capS) : max, countTokens);
  const usedS = tierTokens(slotS, countTokens);
  const afterS = Math.max(0, max - usedS);

  // ── A：剩余 − B 的硬留底 + S 的空闲份额（空闲下放）
  const sSurplus = Math.max(0, capS - usedS);
  const reserveForB = bItems.length > 0 ? Math.min(capB, afterS) : 0;
  const capForA = Math.max(0, Math.min(afterS - reserveForB, capA + sSurplus));
  fillTier(slotA, capForA, countTokens);
  const afterA = Math.max(0, afterS - tierTokens(slotA, countTokens));

  // ── B：A 用不完的余量全给 B，整条 snippet 取舍
  fillTier(slotB, afterA, countTokens);

  const slots = [slotS, slotA, slotB];
  const render = () => {
    const texts = slots.map(renderTier).filter((t) => t.trim().length > 0);
    return texts.length === 0 ? "" : texts.join("\n\n") + "\n";
  };

  // ── 硬不变量兜底：块间 "\n\n" 与结尾 "\n" 属于逐条计价之外的固定开销。
  //    逐**条**回收（先 B 尾、再 A 尾、最后 S 尾），而不是整块丢弃——
  //    整块丢会让预算变大反而丢掉整层（实测 300 与 400 token 时 B 层整层消失，
  //    240 时反而还在，属于典型的非单调行为）。
  let out = render();
  let guard = slots.reduce((n, s) => n + s.taken, 0) + 1;
  while (countTokens(out) > max && guard-- > 0) {
    const victim = [slotB, slotA, slotS].find((s) => s.taken > 0);
    if (!victim) break;
    victim.taken -= 1;
    out = render();
  }
  const finalTokens = countTokens(out);
  if (finalTokens > max) {
    return { ...zero, text: "" };
  }
  return {
    text: out,
    taken: [slotS.taken, slotA.taken, slotB.taken],
    totals: [sItems.length, aItems.length, bItems.length],
    used: [tierTokens(slotS, countTokens), tierTokens(slotA, countTokens), tierTokens(slotB, countTokens)],
    finalTokens,
  };
}

function compileWithinBudget(
  sItems: string[],
  aItems: string[],
  bItems: string[],
  budget: InjectionBudget,
  countTokens: (text: string) => number,
): string {
  return compileWithinBudgetDetailed(sItems, aItems, bItems, budget, countTokens).text;
}

// ═══════════════════════════════════════════
// 主入口
// ═══════════════════════════════════════════

/**
 * 一站式：去重 → 格式化 → 截断 → 返回可注入 prompt 的记忆文本块。
 *
 * @param tieredMemory   classifyEvents 的输出
 * @param recentContext  最近上下文（当前大纲 + 最近章摘要），用于增量去重
 * @param budget         Token 预算配置，默认 DEFAULT_BUDGET
 * @param countTokens    Token 计数函数（从 @/core/assembly/tokenizer 传入）
 * @returns 可直接拼入 systemPrompt 的记忆文本块，或空字符串
 */
interface PreparedMemoryTiers {
  sItems: string[];
  aItems: string[];
  bItems: string[];
  dedupDropped: number;
}

function prepareMemoryTiers(
  tieredMemory: TieredMemory,
  recentContext: string,
  relevance?: MemoryRelevanceContext,
): PreparedMemoryTiers {
  // Step 1: 增量去重（策略 3）
  let sDeduped = dedupeEvents(tieredMemory.sTier, recentContext);
  let aDeduped = dedupeEvents(tieredMemory.aTier, recentContext);
  let bDeduped = dedupeEvents(tieredMemory.bTier, recentContext);
  const dedupDropped =
    (tieredMemory.sTier?.length || 0) - sDeduped.length +
    (tieredMemory.aTier?.length || 0) - aDeduped.length +
    (tieredMemory.bTier?.length || 0) - bDeduped.length;

  // 全空则返回空
  if (sDeduped.length === 0 && aDeduped.length === 0 && bDeduped.length === 0) {
    return { sItems: [], aItems: [], bItems: [], dedupDropped };
  }

  // Step 2: 层内相关度重排（可选增强；不传 relevance 时与改动前逐字一致）
  if (relevance) {
    sDeduped = rankMemoryEvents(sDeduped, relevance);
    aDeduped = rankMemoryEvents(aDeduped, relevance);
    bDeduped = rankMemoryEvents(bDeduped, relevance);
  }

  // Step 3: 分级格式化（策略 1/2/4）—— 标题与条目分开持有，供预算按条计价
  const sItems = formatSTierStructured(sDeduped).slice(1);
  const aItems = formatATierSelective(aDeduped).slice(1);
  const bItems = formatBTierSnippets(bDeduped);
  return { sItems, aItems, bItems, dedupDropped };
}

export function injectOptimizedMemory(
  tieredMemory: TieredMemory,
  recentContext: string,
  budget: InjectionBudget = DEFAULT_BUDGET,
  countTokens: (text: string) => number,
  relevance?: MemoryRelevanceContext,
): string {
  const p = prepareMemoryTiers(tieredMemory, recentContext, relevance);
  if (p.sItems.length === 0 && p.aItems.length === 0 && p.bItems.length === 0) return "";
  // Step 4: 预算编译（策略 5，真 Token 计价 + 硬不变量）
  return compileWithinBudget(p.sItems, p.aItems, p.bItems, budget, countTokens);
}

/**
 * W2 · 上下文编译 trace（吸收 InkOS CompiledContextTrace，2026-12-19）：
 * 与 injectOptimizedMemory 同一套计算，额外交出「哪些层占了多少 token、装了几条、丢了几条」。
 * S 层＝受保护的核心记忆（protected），A+B＝可被预算取舍的压缩层（compressible）。
 * 只读，不改变注入文本。
 */
export interface MemoryInjectionTrace {
  recipeId: string;
  budgetTokens: number;
  protectedTokens: number;
  compressibleTokens: number;
  finalTokens: number;
  protectedSourceIds: string[];
  compressibleSourceIds: string[];
  compiledSourceIds: string[];
  compressionTriggered: boolean;
  tiers: Array<{ tier: "S" | "A" | "B"; total: number; taken: number; usedTokens: number }>;
  dedupDropped: number;
  droppedByBudget: number;
}

export function traceMemoryInjection(
  tieredMemory: TieredMemory,
  recentContext: string,
  budget: InjectionBudget = DEFAULT_BUDGET,
  countTokens: (text: string) => number,
  relevance?: MemoryRelevanceContext,
): MemoryInjectionTrace {
  const p = prepareMemoryTiers(tieredMemory, recentContext, relevance);
  const d = compileWithinBudgetDetailed(p.sItems, p.aItems, p.bItems, budget, countTokens);
  const ids = (tier: "S" | "A" | "B", taken: number) =>
    Array.from({ length: taken }, (_, i) => `${tier}#${i}`);
  return {
    recipeId: "memory-tiered",
    budgetTokens: Math.max(0, Math.floor(budget.maxTokens)),
    protectedTokens: d.used[0],
    // 与 finalTokens 对齐：可压缩层 = 总量 − 受保护层（含块间分隔符）⇒ protected + compressible = final
    compressibleTokens: Math.max(0, d.finalTokens - d.used[0]),
    finalTokens: d.finalTokens,
    protectedSourceIds: ids("S", d.taken[0]),
    compressibleSourceIds: [...ids("A", d.taken[1]), ...ids("B", d.taken[2])],
    compiledSourceIds: [],
    compressionTriggered: false,
    tiers: [
      { tier: "S", total: d.totals[0], taken: d.taken[0], usedTokens: d.used[0] },
      { tier: "A", total: d.totals[1], taken: d.taken[1], usedTokens: d.used[1] },
      { tier: "B", total: d.totals[2], taken: d.taken[2], usedTokens: d.used[2] },
    ],
    dedupDropped: p.dedupDropped,
    droppedByBudget: d.totals.reduce((n, t, i) => n + (t - d.taken[i]), 0),
  };
}

// ═══════════════════════════════════════════
// 阶段2-② 上下文质量维护 · 丢弃归因（只读诊断）
// ═══════════════════════════════════════════

export type MemoryDropReason = "dedup_dropped" | "budget_truncated";

export interface MemoryDropItem {
  tier: "S" | "A" | "B";
  content: string;
  chapterNumber?: number;
  importance: string;
  reason: MemoryDropReason;
}

export interface MemoryInjectionDiagnostics {
  /** 最终注入文本，与 injectOptimizedMemory 返回值逐字一致（同一函数产出） */
  injectedText: string;
  injectedCount: number;
  /** 未进入注入文本的事件及原因 */
  dropped: MemoryDropItem[];
  byTier: Record<"S" | "A" | "B", { total: number; injected: number }>;
  usedTokens: number;
  budgetTokens: number;
}

const DEDUPE_WINDOW = 30;

/** 与策略3 dedupeEvents 完全同口径：事件任意 30 字符子串命中 recentContext 即视为重复。 */
function isDuplicateWithRecent(content: string, recentContext: string): boolean {
  if (!recentContext || recentContext.length < DEDUPE_WINDOW) return false;
  const ctx = recentContext.toLowerCase();
  const c = content.toLowerCase();
  for (let i = 0; i <= c.length - DEDUPE_WINDOW; i++) {
    if (ctx.includes(c.slice(i, i + DEDUPE_WINDOW))) return true;
  }
  return false;
}

/** 取事件在注入文本中的稳定签名（对齐 formatSTierStructured / formatATierSelective / formatBTierCompressed 的截断口径）。 */
function injectionSignature(content: string, tier: "S" | "A" | "B"): string {
  if (tier === "S") {
    return content.replace(/^【[^】]+】/, "").replace(/^第\d+章[—\-]\s*/, "").slice(0, 24).trim();
  }
  if (tier === "A") return content.replace(/^第\d+章[—\-]\s*/, "").slice(0, 24).trim();
  return content.replace(/^第\d+章[—\-]\s*/, "").replace(/^【[^】]+】/, "").slice(0, 8).trim();
}

/**
 * 诊断「为什么某条记忆没被注入」——阶段2-② 第③件事的数据源。
 *
 * 背景：truncateByBudget（策略5）超预算时静默丢弃尾部条目，源码注释明写「不提示」，
 * 排查「AI 为什么忘了某条线」时完全看不见丢弃动作。本函数是**只读旁路**：
 * 直接复用 injectOptimizedMemory 的真实产出做归因，不改动它的任何行为，生成链路零风险。
 *
 * 归因优先级：先判策略3 增量去重（dedup_dropped），未去重却未出现在注入文本 → 策略5 预算截断（budget_truncated）。
 */
export function analyzeMemoryInjection(
  tieredMemory: TieredMemory,
  recentContext: string,
  budget: InjectionBudget = DEFAULT_BUDGET,
  countTokens: (text: string) => number,
  relevance?: MemoryRelevanceContext,
): MemoryInjectionDiagnostics {
  const injectedText = injectOptimizedMemory(tieredMemory, recentContext, budget, countTokens, relevance);
  const lowText = injectedText.toLowerCase();
  const byTier: Record<"S" | "A" | "B", { total: number; injected: number }> = {
    S: { total: 0, injected: 0 }, A: { total: 0, injected: 0 }, B: { total: 0, injected: 0 },
  };
  const dropped: MemoryDropItem[] = [];

  const walk = (tier: "S" | "A" | "B", events: TieredEvent[]) => {
    for (const e of events) {
      byTier[tier].total++;
      const sig = injectionSignature(e.content, tier);
      const appeared = sig.length > 0 && lowText.includes(sig.toLowerCase());
      if (appeared) { byTier[tier].injected++; continue; }
      dropped.push({
        tier,
        content: e.content,
        chapterNumber: e.chapterNumber,
        importance: e.importance,
        reason: isDuplicateWithRecent(e.content, recentContext) ? "dedup_dropped" : "budget_truncated",
      });
    }
  };
  walk("S", tieredMemory.sTier || []);
  walk("A", tieredMemory.aTier || []);
  walk("B", tieredMemory.bTier || []);

  return {
    injectedText,
    injectedCount: byTier.S.injected + byTier.A.injected + byTier.B.injected,
    dropped,
    byTier,
    usedTokens: countTokens(injectedText),
    budgetTokens: budget.maxTokens,
  };
}
