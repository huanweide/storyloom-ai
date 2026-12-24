/**
 * 故事线 · 自己长（2026-11-29）
 *
 * 用户原话（第二条路，他说「最应该」）：
 *   「我不需要给任何提示词，随着故事发展，自我发展进行线统计（完成的收录掉放后面），
 *    小事情小任务不算一条线，在工作台，可选择倾向，多线交汇（倾向于自我开展多线并行，
 *    暗线等），慢节奏（少线，多支线），核心主线（沿着主线推进，合理构造支线），
 *    自我构筑要素，慢慢发展」。
 *
 * 所以这里做四件事，全部**零 LLM**：
 *   ① 统计：某个专名在本账本的事件里跨了至少两轮、累计够多，才算「一件事在持续」；
 *      一次对话、一次赶路只出现一轮，永远成不了线（小事情不算一条线）。
 *   ② 开线：够格的主题若还没有自己的线，就开一条旁线挂到自动主线；
 *      开多少、多容易开，由工作台选的走法（weave / slow / core）决定。
 *   ③ 要素渐进：线有两件以上真事之后，用确定性骨架补空白要素（结局永不补）。
 *   ④ 排序：已完结 / 已废弃的线放到后面（界面用 sortLinesForWorkbench）。
 *
 * 为什么不交给 LLM：这是**每轮都发生的归档统计**，一次错开比不开更坏，
 * 而且玩家看不出「为什么这条线突然冒出来」。中文包含匹配这件事说得出、也改得动
 * （改标题就能纠）。「贵的那层永不当裁判」。
 */

import { isGenericName } from "../character-admission";
import { AUTO_MAIN_ID, createLine } from "./storyline";
import type { SagaLineCandidate, SagaLineEvent, SagaLineStyle, SagaStoryline } from "./types";

/** 走法 → 开线门槛。数值是「跨了几轮 + 累计几条事」，不是文学判断 */
export const GROW_RULES: Record<SagaLineStyle, {
  /** 至少跨几个不同轮次 */
  minRounds: number;
  /** 至少累计几条相关事件 */
  minHits: number;
  /** 一轮最多开几条新线 */
  maxNewPerRound: number;
  /** 是否允许引擎开暗线（与主角无关的那些） */
  allowHidden: boolean;
}> = {
  weave: { minRounds: 2, minHits: 3, maxNewPerRound: 2, allowHidden: true },
  core: { minRounds: 2, minHits: 4, maxNewPerRound: 1, allowHidden: false },
  fast: { minRounds: 2, minHits: 3, maxNewPerRound: 1, allowHidden: false },
  slow: { minRounds: 3, minHits: 5, maxNewPerRound: 1, allowHidden: false },
};

export interface GrowInput {
  round: number;
  style: SagaLineStyle;
  /** 本轮真实发生的事（因果种子 / 伏笔回收 / 称号），来自 syncRound 第 4 步 */
  milestones: Array<{ title: string; tag?: string; content?: string }>;
  /** 本轮出现的专名（新实体 + 已有实体）：候选主题只从这里来，不猜 */
  names: string[];
  playerName?: string;
  /** 本轮正文：用来判断某条线是不是「主角根本不在场」 */
  narrative?: string;
  /** 纯地点/物品/噪音词集合：永不自动开成故事线 */
  skipNames?: ReadonlySet<string>;
  /** 候选模式：新识别的线苗头写入 candidates 而不是直接塞进正式 storylines */
  candidateMode?: boolean;
  /** 已有候选列表（candidateMode 时用于去重） */
  existingCandidates?: SagaLineCandidate[];
}

export interface GrowResult {
  storylines: SagaStoryline[];
  /** 本轮新开的线（给浮体报一句「新线·XX」） */
  opened: SagaStoryline[];
  /** 本轮补了要素的线 id */
  enriched: string[];
  /** candidateMode 下本轮新提名的待审候选 */
  newCandidates?: SagaLineCandidate[];
}

const PLACE_SUFFIX_RE = /(?:大殿|偏殿|正殿|月殿|药铺|当铺|书铺|杂货铺|药泉|冷泉|温泉|外院|内院|庭院|别院|后院|云桥|石桥|木桥|断桥|长街|西街|东街|小巷|陋巷|坊市|暗牢|石室|静室|神宫|地宫|柴房|丹房|书房)$/;

/** 主题名：两到六个字，去掉泛称、纯地点后缀与玩家自己的名字 */
function usableTheme(name: string, playerName?: string, skipNames?: ReadonlySet<string>): string {
  const n = (name || "").trim().replace(/[。，、；;,.\s]/g, "");
  if (n.length < 2 || n.length > 6) return "";
  if (n === (playerName || "")) return "";
  if (skipNames?.has(n)) return "";
  if (isGenericName(n)) return "";
  if (PLACE_SUFFIX_RE.test(n)) return "";
  return n;
}

interface ThemeStats {
  hits: number;
  rounds: Set<number>;
  /** 最近三条相关事件标题（按轮次升序），用来写一句基于事实的描述 */
  recent: string[];
  /** 命中事件里有没有主角 */
  withPlayer: boolean;
}

function statsFor(storylines: SagaStoryline[], theme: string, playerName?: string): ThemeStats {
  const st: ThemeStats = { hits: 0, rounds: new Set(), recent: [], withPlayer: false };
  const matched: SagaLineEvent[] = [];
  for (const line of storylines || []) {
    for (const e of line.events || []) {
      if (e.kind === "CLUE") continue;
      const hay = `${e.title} ${e.content} ${e.tag}`;
      if (!hay.includes(theme)) continue;
      st.hits++;
      st.rounds.add(e.round);
      matched.push(e);
      if (playerName && hay.includes(playerName)) st.withPlayer = true;
    }
  }
  st.recent = matched
    .sort((a, b) => a.round - b.round || a.position - b.position)
    .slice(-3)
    .map((e) => e.title || e.content.slice(0, 24))
    .filter(Boolean);
  return st;
}

/** 这条线是不是已经有人认领了（标题互含 / NPC 线 / 同名） */
function covered(storylines: SagaStoryline[], theme: string): boolean {
  return (storylines || []).some((s) => {
    if (s.title === theme) return true;
    if (s.title.includes(theme) || theme.includes(s.title)) return true;
    // NPC 线（sl_npc_姓名）已经管着这个人，不再另开一条同名旁线
    if (s.id === `sl_npc_${theme}`) return true;
    return false;
  });
}

/**
 * 自己长线。纯函数：同一账本 + 同一输入重放结果一致（不掷骰子）。
 */
export function growLines(storylines: SagaStoryline[], input: GrowInput): GrowResult {
  const style: SagaLineStyle = input.style === "weave" || input.style === "slow" ? input.style : "core";
  const rule = GROW_RULES[style];
  const round = Math.max(1, Math.trunc(input.round || 1));
  let next = storylines || [];
  const opened: SagaStoryline[] = [];

  // ── 1. 候选主题：只从本轮真的出现的专名里取（自动过滤纯地点/物品/泛称） ───
  const themes: string[] = [];
  const seen = new Set<string>();
  for (const raw of input.names || []) {
    const t = usableTheme(raw, input.playerName, input.skipNames);
    if (!t || seen.has(t)) continue;
    seen.add(t);
    themes.push(t);
  }
  const newCandidates: SagaLineCandidate[] = [];
  const existingCandTitles = new Set((input.existingCandidates || []).map((c) => c.title));

  // ── 2. 够格才开或入候选池：跨轮 + 累计，且还没有线认领 ───────────────────
  for (const theme of themes) {
    if (opened.length + newCandidates.length >= rule.maxNewPerRound) break;
    if (covered(next, theme)) continue;
    if (existingCandTitles.has(theme)) continue;
    const st = statsFor(next, theme, input.playerName);
    if (st.rounds.size < rule.minRounds || st.hits < rule.minHits) continue;

    /**
     * 暗线判据：这条主题的事件里**一次都没出现主角**，且本轮正文也没提他。
     */
    const invisibleToPlayer =
      !!input.playerName &&
      !st.withPlayer &&
      !(input.narrative || "").includes(theme);
    const visibility = rule.allowHidden && invisibleToPlayer ? "hidden" : "open";

    const evidence = st.recent.length ? st.recent.join(" → ") : theme;
    const relatedText = (input.milestones || [])
      .filter((m) => `${m.title} ${m.content || ""} ${m.tag || ""}`.includes(theme))
      .map((m) => `${m.title} ${m.content || ""} ${m.tag || ""}`)
      .join(" ");
    const cast = (input.names || [])
      .filter((n) => n !== theme && relatedText.includes(n))
      .slice(0, 4);

    if (input.candidateMode) {
      newCandidates.push({
        id: `cand_${theme}_${round}`,
        title: theme,
        reason: `跨 ${st.rounds.size} 轮累计 ${st.hits} 次：${evidence}`.slice(0, 180),
        cast,
        rounds: Array.from(st.rounds).sort((a, b) => a - b),
        hits: st.hits,
        visibility,
        createdRound: round,
      });
      existingCandTitles.add(theme);
      continue;
    }

    const created = createLine(
      next,
      {
        title: theme,
        type: "side",
        description: `第 ${round} 轮前后反复出现：${evidence}`.slice(0, 300),
        parentId: AUTO_MAIN_ID,
        visibility,
        origin: "auto",
        cast,
      },
      round,
    );
    if (!created.line) continue;
    next = created.storylines;
    opened.push(created.line);
  }

  // ── 3. 不再自动硬塞七要素（根除假 100% 填充率）；仅把「有 3 件真事的萌芽线」温和升为展开 ──
  const enriched: string[] = [];
  next = next.map((s) => {
    if (s.status !== "active") return s;
    const real = s.events.filter((e) => e.kind !== "CLUE");
    if (real.length >= 3 && (!s.arcStage || s.arcStage === "seed")) {
      enriched.push(s.id);
      return { ...s, arcStage: "rising" as const, updatedRound: round };
    }
    return s;
  });

  return { storylines: next, opened, enriched, ...(newCandidates.length ? { newCandidates } : {}) };
}

/**
 * 工作台左树排序：置顶 > 活跃（非休眠） > 休眠 > 已完结 > 废弃。
 */
export function sortLinesForWorkbench(lines: SagaStoryline[]): SagaStoryline[] {
  const rank = (s: SagaStoryline) => {
    if (s.status === "abandoned") return 4;
    if (s.status === "completed") return 3;
    if (s.priority === "dormant") return 2;
    if (s.priority === "pinned") return 0;
    return 1;
  };
  return (lines || [])
    .slice()
    .sort((a, b) => rank(a) - rank(b) || a.order - b.order);
}
