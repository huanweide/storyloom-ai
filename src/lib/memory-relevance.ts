/**
 * 记忆相关性排序 —— 决定「同样一笔预算，先装哪几条」
 *
 * 为什么需要这个模块：
 *   classifyEvents 产出的 S/A/B 三级记忆只按「重要性 + 章号」分层，
 *   层内保持原始顺序（大体是章号先后）。但注入预算只有几百 token，
 *   一旦某层装不下，被丢掉的永远是排在后面的那条——而不是**与本章无关**的那条。
 *
 *   作者写第 80 章、正在收第 12 章埋的玉佩伏笔，预算却先给了
 *   「第 78 章某人去了趟集市」这种临近但无关的条目：
 *   层级对、顺序对，召回照样错。本模块只做一件事——给每条记忆打一个
 *   「与当前这一章的相关度」分，让预算优先装相关的那批。
 *
 * 三条判据（都是有据可查的信号，不是玄学权重）：
 *   1. 实体命中：记忆内容里出现了本章上下文（人物名 / 大纲 / 近文）里的名字。
 *      长篇里「谁/哪里/什么东西」是唯一稳定的召回锚点。
 *   2. 未收伏笔：source === "foreshadowing" 的记忆天生该优先——它埋在书里没兑现，
 *      读者还记着，AI 忘了就是硬伤。
 *   3. 章距衰减：离当前章越远的相关度越低（gap/40 线性衰减），
 *      但只作为加分项，不压过实体命中——远期伏笔必须能翻上来。
 *
 * 边界（明确不做）：
 *   - 不调用 LLM、不做向量检索（这是注入前的最后一道排序，必须零延迟、可复现）
 *   - 不改动分层：S 永远优先于 A，A 永远优先于 B；本模块只在层内重排
 *   - 不改变预算总额：只决定「同样预算装谁」，不偷偷多装
 */

import { detectEntities } from "@/lib/entity-detector";
import type { TieredEvent } from "@/lib/memory-classifier";

/** 相关度上下文：本章手上有哪些「名字」，以及当前写到第几章 */
export interface MemoryRelevanceContext {
  /** 实体名（人物 / 地点 / 物品 / 功法…），长度 ≥2 才算有效 */
  keywords: string[];
  /** 当前章号（1-based）；缺省则不做章距衰减 */
  currentChapter?: number;
}

/** 重要度基础分：critical 最高——它与「逾期」提示同源，不能靠位置表达 */
const IMPORTANCE_WEIGHT: Record<TieredEvent["importance"], number> = {
  critical: 3,
  high: 2,
  medium: 1,
};

/** 未收伏笔的额外权重：读者记着这条，AI 忘了就是硬伤 */
const FORESHADOWING_BONUS = 1;

/** 单条记忆最多认几个实体命中：防止一条长摘要因为「名字多」压过一切 */
const MAX_HITS = 3;

/** 每次实体命中的加分 */
const HIT_WEIGHT = 2;

/** 章距衰减窗口：40 章之外基本不加分 */
const RECENCY_WINDOW = 40;

/**
 * 从「名字表 + 几段正文」里构建关键词表。
 *
 * @param names 已知实体名（角色卡的名字、别名），优先级最高
 * @param texts 用来现场抽实体的文本（当前大纲 + 最近正文）
 * @param limit 关键词上限，默认 16——太多会让「命中」失去区分度
 */
export function buildMemoryKeywords(input: {
  names?: Array<string | null | undefined>;
  texts?: Array<string | null | undefined>;
  limit?: number;
}): string[] {
  const limit = Number.isFinite(input.limit) ? Math.max(1, Math.floor(input.limit as number)) : 16;
  const out: string[] = [];
  const seen = new Set<string>();

  const push = (raw: string | null | undefined) => {
    if (typeof raw !== "string") return;
    const name = raw.trim();
    if (name.length < 2 || name.length > 12) return;
    if (seen.has(name)) return;
    seen.add(name);
    out.push(name);
  };

  for (const n of input.names || []) push(n);

  const text = (input.texts || []).filter((t): t is string => typeof t === "string" && t.length > 0).join("\n");
  if (text.length > 0 && out.length < limit) {
    try {
      const detected = detectEntities(text, {
        // 已知道的名字不重复抽；剩下的交给检测器补地点/物品/功法
        knownCharacterNames: out.slice(),
      });
      // 出现频次高的先上：同一个名字在大纲里出现三次，比出现一次更像本章主题
      const freq = new Map<string, number>();
      for (const e of detected.entities || []) {
        const name = (e as { name?: string }).name;
        if (typeof name !== "string") continue;
        freq.set(name, (freq.get(name) || 0) + 1);
      }
      for (const [name] of [...freq.entries()].sort((a, b) => b[1] - a[1])) push(name);
    } catch {
      // 抽取失败不该影响生成：降级为「只有角色名」
    }
  }

  return out.slice(0, limit);
}

/**
 * 单条记忆与本章的相关度分（越大越该先装）。
 *
 * 分数没有绝对意义，只用于**同一层内的相对排序**：
 *   重要度（1~3）+ 未收伏笔（+1）+ 实体命中（每命中 +2，最多 +6）
 *   + 章距衰减（最近 +2，40 章外 +0；未来章 -3 作为防御）
 */
export function scoreMemoryEvent(e: TieredEvent, ctx: MemoryRelevanceContext): number {
  const content = typeof e?.content === "string" ? e.content : "";
  let score = IMPORTANCE_WEIGHT[e?.importance] ?? 1;

  if (e?.source === "foreshadowing") score += FORESHADOWING_BONUS;

  if (content && Array.isArray(ctx.keywords) && ctx.keywords.length > 0) {
    let hits = 0;
    for (const k of ctx.keywords) {
      if (!k) continue;
      if (content.includes(k)) hits++;
      if (hits >= MAX_HITS) break;
    }
    score += hits * HIT_WEIGHT;
  }

  const cur = ctx.currentChapter;
  const ch = e?.chapterNumber;
  if (typeof cur === "number" && Number.isFinite(cur) && typeof ch === "number" && Number.isFinite(ch)) {
    const gap = cur - ch;
    if (gap < 0) score -= 3; // 未来章（正常已在加载期过滤，这里只是防御）
    else score += Math.max(0, 1 - gap / RECENCY_WINDOW) * 2;
  }

  return score;
}

/**
 * 层内重排：按相关度降序，同分保持原有先后（稳定排序，
 * 让「没有新信号」时输出与改动前逐字一致）。
 */
export function rankMemoryEvents(events: TieredEvent[], ctx: MemoryRelevanceContext): TieredEvent[] {
  const list = Array.isArray(events) ? events : [];
  if (list.length <= 1) return list.slice();
  const hasKeyword = Array.isArray(ctx.keywords) && ctx.keywords.some((k) => !!k);
  const hasChapter = typeof ctx.currentChapter === "number" && Number.isFinite(ctx.currentChapter);
  // 两个信号都没有时不做任何重排——避免「没有任何依据的排序」污染现有行为
  if (!hasKeyword && !hasChapter) return list.slice();

  return list
    .map((e, i) => ({ e, i, s: scoreMemoryEvent(e, ctx) }))
    .sort((a, b) => (b.s - a.s) || (a.i - b.i))
    .map((x) => x.e);
}