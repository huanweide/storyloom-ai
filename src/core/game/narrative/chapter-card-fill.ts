/**
 * chapter-card-fill.ts —— 每章世界认知增量填表（纯函数、无 IO）
 *
 * 设计准则：
 *   1. 与记忆系统严格互补：
 *      - 专项账本（代码实时）：银两、背包、穿戴、关系四轴、伤势；
 *      - 记忆系统（章纲/胶囊）：人心、风向、欠账、未兑现伏笔；
 *      - 本模块（每章 1 次）：**有意义的世界认知**——会改变后续 LLM 写作判断的
 *        规则/代价/格局/易主/禁忌/新揭露设定，而不是流水账梳理。
 *   2. 覆盖 12 类世界卡（显式排除 character_relationship 与日常货币余额，避免双账打架）。
 *   3. 速度调优：
 *      - 正文 < 250 字直接跳过；
 *      - 长章智能采样（首 1400 + 中 1800 + 尾 1600 ≤ 4800 字），token 恒定可控；
 *      - 已有卡清单只传「类别:标题」；
 *      - 输出极简管道行，最多 8 条，maxTokens=480。
 *   4. 反脑补与高置信落库：每条必须带 ≥6 字连续匹配正文原句的凭据，通过即 approved 生效。
 */

import type { WorldCategory } from "@/lib/world-category-classifier";
import type { SagaWorldCard } from "./types";
import { CARD_CONTENT_CAP, loreResidentDepth } from "./worldcard";

export const CHAPTER_FILL_MIN_CHARS = 250;
export const CHAPTER_FILL_SAMPLE_MAX = 4800;
export const CHAPTER_FILL_MAX_ITEMS = 8;
export const CHAPTER_FILL_TIMEOUT_MS = 25_000;

/** 每章填表允许覆盖的 12 类（显式排除 character_relationship / currency / custom） */
export const CHAPTER_FILL_CATEGORIES: ReadonlyArray<WorldCategory> = [
  "geography",
  "faction",
  "item",
  "magic_system",
  "technique",
  "creature",
  "law",
  "culture",
  "history",
  "fate_system",
  "physics",
  "public_system",
];

const FILL_CAT_SET = new Set<string>(CHAPTER_FILL_CATEGORIES);

const CAT_ZH: Record<string, string> = {
  geography: "地理",
  faction: "势力",
  item: "物品",
  magic_system: "力量体系",
  technique: "功法体系",
  creature: "生物种族",
  law: "规则法则",
  culture: "文化",
  history: "历史",
  fate_system: "命运体系",
  physics: "物理",
  public_system: "公开体制",
};

const STOP_TITLES = new Set(["", "无", "未知", "主角", "玩家", "银两", "灵石", "铜钱", "金币"]);
const GENERIC_ITEM_RE = /^(一|那|这)?(把|柄|只|件|张|块|包)?(刀|剑|枪|药|丹|干粮|饼|水|酒|茶|银两|铜钱|灵石|衣服|信)$/;
const TRIVIAL_INSIGHT_RE = /^(买了|花了|吃了|说了|走了|看见|路过|待在|回到)/;

function stripMarks(s: string): string {
  return String(s || "").replace(/[\s\p{P}\p{S}]/gu, "");
}

/** 验证原句凭据是否真出自本章正文（去标点后整句包含，或最长连续公共子串 ≥ 6 字） */
export function hasEvidenceInChapter(evidence: string, chapterContent: string): boolean {
  const ev = stripMarks(evidence);
  const src = stripMarks(chapterContent);
  if (ev.length < 6 || !src) return false;
  if (src.includes(ev)) return true;
  // 滑动窗口检查是否存在 ≥6 字连续匹配（容忍模型轻微合并/删引号）
  for (let i = 0; i <= ev.length - 6; i++) {
    if (src.includes(ev.slice(i, i + 6))) return true;
  }
  return false;
}

/** 长章快速采样：控制输入长度保证填表稳定且快 */
export function sampleChapterForCardFill(content: string, maxChars = CHAPTER_FILL_SAMPLE_MAX): string {
  const text = String(content || "").trim();
  if (text.length <= maxChars) return text;
  const head = Math.round(maxChars * 0.3);
  const mid = Math.round(maxChars * 0.37);
  const tail = maxChars - head - mid;
  const midStart = Math.max(head, Math.floor((text.length - mid) / 2));
  return [
    text.slice(0, head),
    "\n…（中略）…\n",
    text.slice(midStart, midStart + mid),
    "\n…（中略）…\n",
    text.slice(text.length - tail),
  ].join("");
}

export function shouldRunChapterCardFill(content: string): { yes: boolean; reason?: string } {
  const len = String(content || "").trim().length;
  if (len < CHAPTER_FILL_MIN_CHARS) return { yes: false, reason: "too_short" };
  return { yes: true };
}

/** 极简高密度提示词：只提取「会改变后续写作判断的世界认知」 */
export function buildChapterCardFillPrompt(input: {
  chapterIndex: number;
  chapterTitle: string;
  content: string;
  existingCards: Array<{ title: string; category: string }>;
}): string {
  const cardIndex = (input.existingCards || [])
    .filter((c) => c?.title && FILL_CAT_SET.has(String(c.category)))
    .slice(0, 60)
    .map((c) => `${CAT_ZH[c.category] || c.category}:${c.title}`)
    .join("、");

  const sampled = sampleChapterForCardFill(input.content);
  const cats = CHAPTER_FILL_CATEGORIES.map((c) => `${c}(${CAT_ZH[c]})`).join(" / ");

  return `你是世界观认知维护员。刚收束第 ${input.chapterIndex} 章《${input.chapterTitle || "未命名"}》。
只提取「会改变后续写作判断的硬世界认知」，不要做剧情梗概，不要替读者梳理流水账。

## 允许类别（只能选这 12 类）
${cats}

## 已有世界卡（同名即更新认知，不建重复）
${cardIndex || "（暂无）"}

## 什么才值得写（必须满足至少一项）
- 揭示了新规则/法则/境界/体制及其**代价、禁忌、边界或后果**；
- 某地点/势力发生了**永久格局变化**（易主、封锁、损毁、暗中结盟、立场反转）；
- 关键物品（非消耗品/货币）暴露了**异能、来历、真名或状态质变**；
- 新登场有名有姓的**功法、禁术、异族、妖兽**及其实战特性/弱点；
- 新揭露了影响世界走向的**历史真相、文化铁律或命运因果**。

## 严禁写入
- 角色好感/恩怨/感情关系（另有关系轴管）；
- 银两余额、日常买菜吃饭穿衣、对话过程、心理活动；
- 猜想或「可能/仿佛」；本章没有值得沉淀的硬认知就只输出一行：NONE

## 输出格式（顶格一行一条，最多 ${CHAPTER_FILL_MAX_ITEMS} 条，不要解释）
CARD|类别|标题|关键认知(含规则/影响/约束，20-100字)|正文原句(照抄≥8字)

## 本章正文
${sampled}`;
}

export interface ChapterCardDraft {
  category: WorldCategory;
  title: string;
  insight: string;
  evidence: string;
}

export interface ChapterCardParseResult {
  drafts: ChapterCardDraft[];
  rejected: Array<{ line: string; reason: string }>;
}

/** 解析并做反废话 + 原句凭据双重闸门校验 */
export function parseChapterCardFill(raw: string, chapterContent: string): ChapterCardParseResult {
  const lines = String(raw || "")
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const drafts: ChapterCardDraft[] = [];
  const rejected: Array<{ line: string; reason: string }> = [];
  const seen = new Set<string>();

  for (const line of lines) {
    if (drafts.length >= CHAPTER_FILL_MAX_ITEMS) break;
    if (/^NONE$/i.test(line)) continue;
    if (!/^CARD\s*[|｜]/i.test(line)) continue;
    const parts = line.split(/[|｜]/).map((p) => p.trim());
    if (parts.length < 5) {
      rejected.push({ line, reason: "shape" });
      continue;
    }
    const rawCat = parts[1].toLowerCase();
    const title = parts[2].replace(/[《》「」"'`]/g, "").trim().slice(0, 32);
    const insight = parts[3].trim().slice(0, 140);
    const evidence = parts.slice(4).join("|").trim();

    if (!FILL_CAT_SET.has(rawCat)) {
      rejected.push({ line, reason: rawCat === "character_relationship" || rawCat === "currency" ? "excluded_cat" : "bad_cat" });
      continue;
    }
    if (title.length < 2 || STOP_TITLES.has(title) || (rawCat === "item" && GENERIC_ITEM_RE.test(title))) {
      rejected.push({ line, reason: "bad_title" });
      continue;
    }
    if (insight.length < 8 || TRIVIAL_INSIGHT_RE.test(insight)) {
      rejected.push({ line, reason: "trivial_insight" });
      continue;
    }
    if (!hasEvidenceInChapter(evidence, chapterContent)) {
      rejected.push({ line, reason: "no_evidence" });
      continue;
    }
    const key = `${rawCat}:${title}`;
    if (seen.has(key)) continue;
    seen.add(key);
    drafts.push({
      category: rawCat as WorldCategory,
      title,
      insight,
      evidence: evidence.slice(0, 120),
    });
  }

  return { drafts, rejected };
}

function makeCardId(title: string): string {
  let h = 0;
  const s = `chapter:${title}`;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return `wc_ch_${(h >>> 0).toString(36)}`;
}

/** 将校验通过的世界认知幂等合并进世界卡列表（同名就地更新，新卡直接 approved 生效） */
export function applyChapterCardDrafts(
  cards: SagaWorldCard[],
  drafts: ChapterCardDraft[],
  round: number,
  chapterIndex: number,
): { cards: SagaWorldCard[]; added: number; updated: number } {
  const next = Array.isArray(cards) ? [...cards] : [];
  let added = 0;
  let updated = 0;
  const tag = `[第${chapterIndex}章] `;

  for (const d of drafts) {
    const idx = next.findIndex((c) => String(c.title || "").trim() === d.title);
    const entry = `${tag}${d.insight}`;
    if (idx >= 0) {
      const cur = next[idx];
      const oldContent = String(cur.content || "").trim();
      // 避免重复追加完全相同认知
      if (oldContent.includes(d.insight)) continue;
      // 新认知放最前面（因为提示词注入只读前 80–150 字！）
      const merged = oldContent ? `${entry}\n${oldContent}` : entry;
      next[idx] = {
        ...cur,
        content: merged.slice(0, CARD_CONTENT_CAP),
        reviewStatus: "approved",
        enabled: true,
        depth: cur.depth !== 3 ? cur.depth : loreResidentDepth(cur.category),
      };
      updated += 1;
    } else {
      next.push({
        id: makeCardId(d.title),
        title: d.title,
        category: d.category,
        keys: [d.title],
        content: entry.slice(0, CARD_CONTENT_CAP),
        depth: loreResidentDepth(d.category),
        enabled: true,
        reviewStatus: "approved",
        createdRound: round,
        source: "entity",
      });
      added += 1;
    }
  }

  return { cards: next, added, updated };
}
