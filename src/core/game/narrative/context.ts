/**
 * 叙事账本 → 提示词上下文
 *
 * 抄 `src/core/pipeline/outline-context.ts:formatStorylines` 的信息结构：
 *   【剧情线：X】（主线/支线）→ 三要素/七要素 → 线索集 → 时间轴（先发生 → 后导致）
 * 再加上游戏本特有的：待收伏笔、已确认世界卡、当前 6 阶段、跨章编年。
 *
 * 为什么必须注入：只把系统画在左抽屉里，AI 写下一轮时根本不知道有这条主线、
 * 有这条没收的伏笔 —— 那就只是「展示」不是「协同」。注入后，AI 会在合适时机
 * 让伏笔自然结果、让故事线继续长，这才接上用户要的「实时演算触发伏笔」。
 *
 * 三条克制：
 *   · 只写**已发生**与**待收束**，不写「接下来应该发生什么」（不派任务）；
 *   · 未确认的世界卡不注入（待审闸门，防止 AI 随口名词变成设定）；
 *   · 有体量上限，超过就截断——提示词是有限预算。
 */

import { WORLD_CATEGORY_LABELS } from "@/lib/world-category-classifier";
import { formatStage, stageOf } from "./worldline";
import { computePayoffStats } from "./foreshadow";
import { selectCardsForContext } from "./worldcard";
import { aggregatedClues, timelineOf } from "./storyline";
import { CAUSAL_STATUS_LABEL, collectCausalItems, type CausalItem } from "./causal-view";
import type { CausalitySeed } from "../types";
import type { NarrativeLedger, SagaLineStyle, SagaStoryline } from "./types";
import { LINE_PRIORITY_LABEL, LINE_STAGE_LABEL, LINE_STYLE_LABEL } from "./types";
import { formatHistoryForPrompt, selectHistoryForPrompt } from "../world-history";

const LEISURE_RE = /(?:钓鱼|垂钓|闲逛|歇息|休息|喝茶|品茶|晒太阳|赏花|看风景|发呆|打盹|睡一觉|散步|溜达|日常|休闲|闲聊|做饭|煮茶)/;

/** 识别玩家本轮是否明确想放慢节奏过日常（适应玩家节奏，不强行塞突发灭门） */
export function isLeisureAction(text?: string): boolean {
  return LEISURE_RE.test(String(text || ""));
}

/** 构造总编节奏与拟合指令（慢节奏 / 快节奏 / 多线融合 + 主线高权重拟合 + 闭环尊重） */
export function buildDirectorPaceInstruction(
  style: SagaLineStyle | undefined,
  playerAction: string | undefined,
  storylines: SagaStoryline[],
): string {
  const s: SagaLineStyle = style === "slow" || style === "weave" || style === "fast" ? style : "core";
  const leisure = isLeisureAction(playerAction);
  const lines: string[] = [];
  if (s === "weave") {
    lines.push("【剧情节奏：多线融合】整体节奏更慢、铺陈更宽；让多条活跃线各自悄悄蓄势推进（不必一轮全写），在合适时机让不同线的线索、人物或因果自然交汇融合、层层引爆。");
  } else if (s === "slow") {
    lines.push("【剧情节奏：慢节奏】重日常沉浸与人物呼吸感；少急着推大转折，只在人物/地点/时机十分成熟时轻轻往前推一小步，余下留给伏笔暗长。");
  } else {
    lines.push(`【剧情节奏：${LINE_STYLE_LABEL[s]}】紧扣高权重主线与置顶线，少绕无谓弯路；在合理过渡前提下稳步加快推进。`);
  }
  if (leisure) {
    lines.push("【适应玩家当下意愿】玩家本轮倾向日常/休闲（如钓鱼、喝茶、歇息）：请**顺应这份慢节奏**，写得舒服自然，**不要生硬塞入突发危机**；但仍可在景物/闲谈/传闻里悄悄埋半句与主线或伏笔相关的草蛇灰线。");
  }
  const customMains = (storylines || []).filter((l) => l.status === "active" && l.type === "main" && (l.origin === "player" || l.targetEnding || l.id !== "sl_auto_main"));
  if (customMains.length > 0) {
    lines.push("【主线高权重拟合准则】玩家自建或设定的主线与结局方向具有最高叙事权重：即使当前气氛平和，也不要在下一章生硬转折；请规划合理过渡，从苗头、裂痕、升温、危机到兑现循序渐进，自然推进。");
  }
  lines.push("【闭环门禁】若某条线标明『前置闭环未完成』，不要强行跳过尚未揭开的秘密去硬推它；到了对应人物或地点且条件成熟时，才自然推一拍。");
  return lines.join("\n");
}

function fmtLine(line: SagaStoryline, storylines: SagaStoryline[]): string {
  const typeLabel = line.type === "main" ? "高权重主线" : line.visibility === "hidden" ? "暗线（主角未必知情）" : "旁线";
  const badges: string[] = [];
  if (line.priority === "pinned") badges.push(LINE_PRIORITY_LABEL.pinned);
  if (line.arcStage) badges.push(LINE_STAGE_LABEL[line.arcStage]);
  if (line.convergence) badges.push("参与汇流");
  const headBadge = badges.length ? ` · ${badges.join("·")}` : "";
  const out: string[] = [`【剧情线：${line.title}】（${typeLabel}${headBadge}）`];
  if (line.hook) out.push(`  核心钩子：${line.hook}`);
  if (line.targetEnding) out.push(`  预期结局方向（循序渐进自然推进至此，时机未到切勿提前完结）：${line.targetEnding}`);
  if (line.triggerHint) out.push(`  触发时机/条件：${line.triggerHint}`);
  if (line.prerequisiteLineId) {
    const pre = storylines.find((s) => s.id === line.prerequisiteLineId);
    if (pre && pre.status !== "completed" && pre.arcStage !== "resolved") {
      out.push(`  前置闭环未完成（先推「${pre.title}」，勿强行抢推本线）`);
    }
  }
  if (line.description && line.description !== line.hook) out.push(`  简述：${line.description}`);
  if (line.cast?.length) out.push(`  涉及人物：${line.cast.slice(0, 6).join("、")}`);
  if (line.visibility === "hidden") {
    out.push("  （幕后约束：主角未必知情，只做暗中动向或草蛇灰线，严禁无故当面剧透。）");
  }

  // 要素：只报真正填了的内容，不再把空占位或假进度塞给模型
  const keys = line.type === "main"
    ? ["origin", "process", "result"]
    : ["desire", "obstacle", "action", "result", "twist", "turn", "ending"];
  const label: Record<string, string> = {
    origin: "起因", process: "经过", result: "结果",
    desire: "欲望", obstacle: "阻碍", action: "行动", twist: "意外", turn: "转折", ending: "结局",
  };
  const filled = keys
    .map((k) => ({ k, v: (line.sevenElements?.[k] || "").trim() }))
    .filter((x) => x.v && !/^（.*待补充.*）$/.test(x.v));
  if (filled.length > 0) {
    out.push(`  骨架要点：${filled.map((x) => `${label[x.k]}=${x.v}`).join("；")}`);
  }

  const clues = aggregatedClues(storylines, line.id);
  if (clues.length > 0) {
    out.push(`  线索集：${clues.slice(-6).map((c) => `[${c.tag || "未分类"}]${c.content}`).join("；")}`);
  }

  const timeline = timelineOf(line).slice(-6);
  if (timeline.length > 0) {
    out.push(`  已发生脉络（先 → 后）：`);
    for (const e of timeline) {
      out.push(`    · ${e.title || e.content}${e.tag ? `（${e.tag}）` : ""}`);
    }
  }
  if (line.beats?.length) {
    out.push(`  发展脉络（还没发生，只作走向参考，可以偏离；不要据此提前写结局）：`);
    out.push(`    ${line.beats.map((b) => b.title).join(" → ")}`);
  }
  return out.join("\n");
}

/**
 * 防失忆预算化故事线路由器：
 *   1. 必带：活跃主线（1 条）
 *   2. 必带：玩家标为 pinned（置顶推进）的活跃线（最多 2 条）
 *   3. 相关召回：命中本轮文本（标题/核心钩子/人物）的活跃支线（最多 2 条）
 *   4. 暗线幕后槽位：活跃且与本轮相关或置顶的暗线（最多 2 条）
 *   休眠（dormant）与已完结/废弃线永不抢占活跃槽位。
 */
export function selectLinesForPrompt(
  storylines: SagaStoryline[],
  opts?: { text?: string; maxTotal?: number; includeHidden?: boolean },
): SagaStoryline[] {
  const active = (storylines || []).filter((s) => s.status === "active" && s.priority !== "dormant");
  if (active.length === 0) return [];
  const text = String(opts?.text || "");
  const picked: SagaStoryline[] = [];
  const seen = new Set<string>();
  const take = (s: SagaStoryline | undefined) => {
    if (!s || seen.has(s.id)) return;
    seen.add(s.id);
    picked.push(s);
  };
  const score = (s: SagaStoryline): number => {
    if (!text) return 0;
    let sc = 0;
    if (s.title && text.includes(s.title)) sc += 5;
    for (const c of s.cast || []) {
      if (c && text.includes(c)) sc += 3;
    }
    if (s.hook && text.includes(s.hook.slice(0, 6))) sc += 2;
    return sc;
  };

  // 1. 活跃主线（支持多条，优先用户自建/带预设终局的高权重主线）
  const mains = active
    .filter((s) => s.type === "main")
    .sort((a, b) => Number(b.origin === "player" || Boolean(b.targetEnding)) - Number(a.origin === "player" || Boolean(a.targetEnding)));
  for (const m of mains.slice(0, 2)) take(m);
  // 2. 置顶必推（最多 2 条）
  for (const s of active.filter((x) => x.priority === "pinned").slice(0, 2)) take(s);
  // 3. 相关性召回的明线支线（前置闭环未完成且本轮没提到时，自动降权不强推！）
  const byId = new Map((storylines || []).map((s) => [s.id, s]));
  const prereqBlocked = (s: SagaStoryline): boolean => {
    if (!s.prerequisiteLineId) return false;
    const pre = byId.get(s.prerequisiteLineId);
    return Boolean(pre && pre.status !== "completed" && pre.arcStage !== "resolved");
  };
  const openSides = active
    .filter((s) => s.type === "side" && s.visibility !== "hidden" && !seen.has(s.id))
    .sort((a, b) => {
      const sa = score(a);
      const sb = score(b);
      const ba = prereqBlocked(a) && sa === 0 ? 1 : 0;
      const bb = prereqBlocked(b) && sb === 0 ? 1 : 0;
      if (ba !== bb) return ba - bb;
      return sb - sa || b.updatedRound - a.updatedRound;
    });
  for (const s of openSides.slice(0, 2)) take(s);
  // 4. 暗线幕后槽位（最多 2 条；默认保留给 LLM 做幕后草蛇灰线）
  if (opts?.includeHidden !== false) {
    const hiddens = active
      .filter((s) => s.visibility === "hidden" && !seen.has(s.id))
      .sort((a, b) => score(b) - score(a) || Number(b.priority === "pinned") - Number(a.priority === "pinned") || b.updatedRound - a.updatedRound);
    for (const s of hiddens.slice(0, 2)) take(s);
  }
  const max = Math.max(1, opts?.maxTotal ?? 7);
  return picked.slice(0, max);
}

/**
 * 远期伏笔保底挑选器（久远的伏笔不被近处新事件挤掉）。
 *   保留：相关命中的未收伏笔 + 高优先级 + horizon==="long" 或久未呼应的未收伏笔。
 */
export function selectCausalForPrompt(
  items: CausalItem[],
  commitments: NarrativeLedger["commitments"],
  opts?: { text?: string; maxOpen?: number; round?: number },
): CausalItem[] {
  const open = items.filter((i) => i.status !== "done" && i.status !== "void");
  const maxOpen = Math.max(2, opts?.maxOpen ?? 10);
  if (open.length <= maxOpen) return open;
  const text = String(opts?.text || "");
  const cMap = new Map((commitments || []).map((c) => [c.id, c]));
  const picked: CausalItem[] = [];
  const seen = new Set<string>();
  const add = (it: CausalItem) => {
    const k = it.commitmentId || it.id;
    if (seen.has(k)) return;
    seen.add(k);
    picked.push(it);
  };
  // 1. 本轮明确相关（提到主题/实体）
  for (const it of open) {
    if (picked.length >= maxOpen) break;
    if (text && ((it.subject && text.includes(it.subject)) || (it.description && text.includes(it.description.slice(0, 6))))) {
      add(it);
    }
  }
  // 2. 超远期保底槽位（horizon === "long" 或久未呼应，至少占 2 席）
  const longTerms = open
    .filter((it) => {
      const c = it.commitmentId ? cMap.get(it.commitmentId) : undefined;
      return c?.horizon === "long" || c?.priority === "high";
    })
    .sort((a, b) => {
      const ca = a.commitmentId ? cMap.get(a.commitmentId) : undefined;
      const cb = b.commitmentId ? cMap.get(b.commitmentId) : undefined;
      const lastA = ca?.recalledAtRound ?? ca?.echoRounds?.[ca.echoRounds.length - 1] ?? a.plantedRound ?? 0;
      const lastB = cb?.recalledAtRound ?? cb?.echoRounds?.[cb.echoRounds.length - 1] ?? b.plantedRound ?? 0;
      return lastA - lastB;
    });
  for (const it of longTerms) {
    if (picked.length >= maxOpen) break;
    if (picked.filter((x) => {
      const c = x.commitmentId ? cMap.get(x.commitmentId) : undefined;
      return c?.horizon === "long";
    }).length >= 2 && picked.length >= maxOpen - 2) break;
    add(it);
  }
  // 3. 剩余席位按「最久未提」补齐（防长期失忆）
  const rest = open.slice().sort((a, b) => (a.plantedRound ?? 0) - (b.plantedRound ?? 0));
  for (const it of rest) {
    if (picked.length >= maxOpen) break;
    add(it);
  }
  return picked;
}

/** 没归线的一组（用一个不可能撞上真实 lineId 的键） */
const UNLINED = "__unlined__";

/**
 * 因果与伏笔，按故事线分组（2026-11-29）。
 *
 * 为什么要分组：原来提示词里「因果脉络」与「待收伏笔」是相邻两段、说的是同一句话，
 * 而且都不说这是哪条线的账——模型只能在任意场景随手兑现。分组后它看到的是
 * 「这条线还欠着什么」，兑现才有地方落。
 */
export function formatCausalityByLine(
  items: CausalItem[],
  storylines: SagaStoryline[],
  stats?: { payoffRate: number },
): string {
  const open = items.filter((i) => i.status !== "done" && i.status !== "void");
  const closed = items.filter((i) => i.status === "done" || i.status === "void");
  if (open.length === 0 && closed.length === 0) return "";

  const titleOf = (id: string) => storylines.find((s) => s.id === id)?.title || "";
  const groups = new Map<string, CausalItem[]>();
  for (const it of open) {
    const title = it.lineId ? titleOf(it.lineId) : "";
    const key = title || UNLINED;
    const list = groups.get(key) || [];
    list.push(it);
    groups.set(key, list);
  }

  const head = stats
    ? `## 因果与伏笔（${open.length} 条还没了，收束率 ${Math.round(stats.payoffRate * 100)}%）`
    : `## 因果与伏笔（${open.length} 条还没了）`;
  const lines: string[] = [head];
  for (const [key, list] of groups) {
    lines.push(key === UNLINED ? "【还没归到线上】" : `【线：${key}】还欠着：`);
    for (const it of list) {
      const round = it.plantedRound ? `（第${it.plantedRound}轮种下）` : "";
      lines.push(`- [${CAUSAL_STATUS_LABEL[it.status]}] 关于「${it.subject}」：${it.description}${round}`);
    }
  }
  if (open.length > 0) {
    lines.push("以上「因」尚未兑现，请在合适的剧情时机让其自然结果；不必本轮，可延后。不要生硬点破。");
  }
  if (closed.length > 0) {
    lines.push(`已经了了的（只作连贯参考，不要重提）：${closed.slice(-8).map((c) => c.subject).join("、")}`);
  }
  return lines.join("\n");
}

/** 完整上下文；账本为空时返回空串（调用方据此跳过注入，不污染 prompt） */
export function buildNarrativeContext(
  ledger: NarrativeLedger | null | undefined,
  opts: {
    chapterIndex?: number;
    totalChapters?: number;
    /** 本轮文本（玩家行动 + 最近正文）：depth≥3 的卡要在里面被提到才会注入 */
    text?: string;
    /** 世界卡注入上限（默认 14） */
    maxCards?: number;
    /**
     * 跳过世界设定段（2026-11-28）。
     * 游戏本路径已由 `worldLore` 单独注入同一批卡（见 core/game/lore-source），
     * 这里再灌一遍就是同一段设定写两次——白烧 token，还可能两处口径不一致。
     */
    skipWorldCards?: boolean;
    /**
     * 因果种子（2026-11-29）：信封里的那批原始种子。
     * 账本只存伏笔（commitments），种子在信封的另一个键里；不传就只能显示伏笔那一半，
     * 玩家在工作台记的因就漏进不了提示词。
     */
    seeds?: CausalitySeed[];
    /** 节奏策略（slow / core / fast / weave） */
    lineStyle?: SagaLineStyle;
    /** 本轮玩家行动原文（识别钓鱼/休闲等慢节奏意愿） */
    playerAction?: string;
  } = {},
): string {
  if (!ledger) return "";
  const sections: string[] = [];

  const routedLines = selectLinesForPrompt(ledger.storylines || [], { text: opts.text, maxTotal: 7 });
  if (routedLines.length > 0) {
    sections.push("## 故事线（高权重主线拟合 + 置顶引导 + 闭环推进）");
    sections.push(buildDirectorPaceInstruction(opts.lineStyle, opts.playerAction, ledger.storylines || []));
    for (const line of routedLines) sections.push(fmtLine(line, ledger.storylines));
  }

  /**
   * 因果与伏笔（合一 + 超远期防失忆保底）。
   */
  const allCausal = collectCausalItems(ledger.commitments, opts.seeds, ledger.storylines);
  const openPicked = selectCausalForPrompt(allCausal, ledger.commitments, { text: opts.text, maxOpen: 10 });
  const closedAll = allCausal.filter((i) => i.status === "done" || i.status === "void");
  const causalText = formatCausalityByLine(
    [...openPicked, ...closedAll],
    ledger.storylines,
    computePayoffStats(ledger.commitments),
  );
  if (causalText) sections.push(causalText);
  const activeLines = routedLines;
  // 2026-11-26：不再全量灌 20 张——常驻（depth≤2）每轮都带，
  // 触发（depth≥3）只有本轮文本提到才带。选卡逻辑见 selectCardsForContext。
  // 2026-11-28：素材池整库继承后常驻条目变多（地理/势力/种族各几十条），
  // 常驻自己也要留出触发位，否则"这轮真提到的那条"永远挤不进来。
  const maxCards = opts.maxCards ?? 14;
  const cards = opts.skipWorldCards
    ? []
    : selectCardsForContext(ledger.worldCards, opts.text || "", {
        max: maxCards,
        residentMax: Math.max(3, Math.floor(maxCards * 0.65)), // 14 → 9
      });
  if (cards.length > 0) {
    // 按 15 类分组，抄 sync-global-prompt 的注入口径
    const grouped = new Map<string, string[]>();
    for (const c of cards) {
      const k = WORLD_CATEGORY_LABELS[c.category] || c.category;
      const list = grouped.get(k) || [];
      list.push(`${c.title}${c.content ? `：${c.content.slice(0, 80)}` : ""}`);
      grouped.set(k, list);
    }
    sections.push(`## 世界设定（玩家已确认 · 本轮相关 ${cards.length} 条）`);
    for (const [k, list] of grouped) sections.push(`### ${k}（${list.length}条）\n${list.join("\n")}`);
  }

  const family = ledger.family;
  if (family && (family.pregnancies.some((p) => p.status === "active") || family.children.length > 0)) {
    const lines: string[] = ["## 家室与子嗣（已发生的家庭事实，不要擅自改写年龄与亲属关系）"];
    for (const p of family.pregnancies.filter((p) => p.status === "active")) {
      lines.push(`- ${p.mother} 正怀着孩子，双亲为 ${p.parents.join(" 与 ")}；预计第 ${p.dueDay} 日前后生产。不要提前写成已经出生。`);
    }
    for (const c of family.children.slice(-12)) {
      lines.push(`- ${c.name || "尚未取名的孩子"}：${c.sex}，${c.age} 岁，${c.parents.join(" 与 ")}的孩子，出生于第 ${c.birthDay} 日。`);
    }
    sections.push(lines.join("\n"));
  }

  const mainLine = activeLines.find((s) => s.type === "main") || activeLines[0] || null;
  const history = selectHistoryForPrompt(ledger.history || [], {
    text: opts.text,
    line: mainLine,
  });
  const historyText = formatHistoryForPrompt(history);
  if (historyText) sections.push(historyText);

  // 章节顺序与摘要由「往期章纲 + 最近六轮正文」负责；这里不再把 chronicle 再写一遍。
  // 导演建议只在工作台展示，并由玩家主动填入行动框；不再每轮自动注入，
  // 否则同一条建议填入行动后会在提示词里出现两次。

  const stage = stageOf(opts.chapterIndex ?? 0, opts.totalChapters ?? 1);
  sections.push(formatStage(stage));

  return sections.join("\n\n");
}

/** 给进度条 / 页签头部用的一句话摘要 */
export function narrativeSummary(ledger: NarrativeLedger | null | undefined): string {
  if (!ledger) return "尚无故事线";
  const lines = (ledger.storylines || []).filter((s) => s.status === "active").length;
  const stats = computePayoffStats(ledger.commitments);
  const pendingCards = (ledger.worldCards || []).filter((c) => c.reviewStatus === "pending").length;
  return `${lines} 条故事线 · ${stats.pending + stats.partial} 条待收伏笔 · ${pendingCards} 张世界卡待确认`;
}
