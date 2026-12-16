/**
 * Roll 检定官（跑团化 P0-4 进阶，2026-11-08）
 *
 * 核心理念：
 * 1. 纯随机不对——成功率必须随能力/情境动态变化（COC 式 d100≤成功率）
 * 2. 力量体系全类型适配——修仙境界/都市技能/西幻等级的「翻译」交给 LLM 常识，
 *    检定官只输出相对成功率，不造任何书-specific 数值系统
 * 3. AI 只裁难度不裁结果——骰子掷出后结果既定，叙事 AI 必须如实演绎（AI 只演不判不变）
 * 4. 防退化三件套：连胜骄敌（防无敌）/ 命运保底（防全败劝退）/ 重复惩罚（防卡 bug）
 *
 * 检定官 = 一次 **JEV 式快判**（2026-12-16 改）：
 *   ① State 压到 ≤600 字（不是把整个世界塞进去）
 *   ② Question 是封闭字段，不是开放式作文
 *   ③ 一次判定：temperature 0、maxTokens 200、关思考、1.5s 硬超时
 *   ④ Harness 分流：超时/解析失败 → 本地规则兜底，判定层永不成为故障点
 *
 * 【为什么改】旧版注释自称「~200 token，1-2s」，实际调的是 architectModel、
 * 800 token JSON、非流式等全量输出，服务端超时 300s 而前端只有 25s——
 * 玩家看到的是「掷个骰子卡半分钟」。贵的那层只该写好看的，不该当裁判。
 *
 * 【分层依据】借鉴 DiceFrame 的「随机层只出骰值／规则层定骰制与成功等级／
 * GM 只判要不要检定」，以及本项目 decision-model.ts 的 JEV 轻判定范式。
 */

import { createLLMClient, getEffectiveConfig } from "@/core/llm/client";
import { safeParseAIJson } from "@/lib/json-parser";
// d20 纯函数拆到零依赖模块，客户端才能安全引用（否则 better-sqlite3 被拖进浏览器 bundle）。
// 这里转发导出，服务端既有调用与测试不用改。
import { D20_MAX, judgeRoll, pickD100, rateToThreshold } from "./d20";
export { D20_MAX, judgeRoll, pickD100, rateToThreshold } from "./d20";

export interface RollContextInput {
  /** 行动文本 */
  actionText: string;
  /** 行动类型 */
  actionType: string;
  /** 行动目标（可空） */
  target?: string;
  /** 玩家角色能力要点（角色卡 background/abilities 节选） */
  personaBrief: string;
  /** 最近叙事节选（最后 1-2 轮） */
  recentNarrative: string;
  /** 背包/装备要点（武器神兵等影响判定） */
  itemsBrief: string;
  /** 玩家完整背景：身份/地位/势力/境界/关系/伤情（硬事实） */
  backgroundBrief?: string;
  /** 目标背景：身份/势力/境界 */
  targetBrief?: string;
  /** 当前场景：地点、时间、在场的人（与正文模型看到的一致） */
  sceneBrief?: string;
  /** 章节上下文：本章章纲、本章已发生的事（长期记忆） */
  chapterBrief?: string;
  /** 最近几轮玩家行动（意图链）：让裁决官知道这件事从哪来 */
  recentActions?: string;
  /** 动态调整（连胜/连败/重复） */
  adjustments: Array<{ reason: string; value: number }>;
}

export interface RollVerdict {
  /** AI 裁定基础成功率 20-95 */
  baseRate: number;
  /** 情境修正明细（透明可读，增强代入感） */
  reasons: string[];
  /** 应用动态调整与身份上下限后的最终成功率（1-99 收口） */
  finalRate: number;
  /** 裁定一句话（注入 prompt 与骰面卡） */
  note: string;
  /** 检定官认定的「事件性压制」成功率下限（它自己判断，不是正则分类） */
  floor?: number;
  /** 检定官认定的成功率上限（身份/实力差距大到几乎不可能） */
  cap?: number;
  /** 检定官从档案里读出的身份/背景硬事实（展示给玩家） */
  identityFacts?: string[];
  /** 这一轮是否值得投骰：必成/必败/纯流程 → false，正文直接推进 */
  shouldRoll: boolean;
  /** 检定官理解的「整件事」（不是单个中间环节） */
  eventGist: string;
  /** 这件事要经过的现实阶段：正文本轮只推进第一段，不得一步到位 */
  stages: string[];
  /** 成败分别意味着什么 */
  stakes?: string;
  /** 这次判定耗时（毫秒），前端可显示「快判 320ms」 */
  judgeMs?: number;
  /** 判定来源：模型快判 / 本地规则兜底 */
  judgeSource?: "model" | "local";
}

/**
 * 快判硬超时（2026-12-16 提速）：超过就当没判，走本地规则。
 * 900ms 是用户要的「快速判定」——骰子还在滚时裁定已经并行回来，
 * 真机上一次 1.5s 的等待全耗在模型超时上，缩到 900ms 不损失判定质量（本来就是兜底），只省时间。
 */
export const FAST_ARBITER_TIMEOUT_MS = 900;

/** JEV 式紧凑指令：封闭字段、禁止展开。慢的是「写」，不是「判」。 */
const FAST_ARBITER_SYSTEM = `你是跑团判定器。只输出一行紧凑 JSON，禁止解释、禁止 Markdown、禁止换行排版。
字段（用不到就填 0 或空数组）：
{"r":成功率整数20-95,"d":0或1,"l":下限整数或0,"u":上限整数或0,"g":"整件事一句话≤36字","s":["阶段≤8字"],"w":"成败代价≤24字","f":["身份硬事实≤16字"],"y":["理由≤14字"],"n":"裁定一句话≤28字"}
d=0：日常寒暄、赶路、穿衣、吃饭、纯询问；或身份差距大到结果无可争议；或几乎必败且没有运气空间——正文直接推进，不检定。
d=1：结果不确定且失败有代价；战斗未分胜负——检定。
宁可不掷，也不要为仪式感投。身份、血脉、境界、官职是硬事实，不因不是常见身份就当普通人。`;

/**
 * State 压扁：旧版把完整档案+500字章纲+400字digest+800字正文全塞进去，
 * 光读 prompt 就要几秒。这里只留判一次需要的，总量封顶 900 字。
 */
export function buildFastArbiterPrompt(input: RollContextInput): string {
  const cut = (v: string | undefined, n: number) => String(v || "").slice(0, n);
  const adj = input.adjustments
    .map((a) => `${a.reason}${a.value > 0 ? "+" : ""}${a.value}`)
    .join("、")
    .slice(0, 80);
  return [
    `档案：${cut(input.backgroundBrief || input.personaBrief, 160) || "无"}`,
    input.targetBrief ? `对方：${cut(input.targetBrief, 80)}` : "",
    `场景：${cut(input.sceneBrief, 80) || "无"}`,
    `前情：${cut(input.chapterBrief, 180) || "无"}`,
    `近况：${cut(input.recentActions, 120) || "无"}`,
    `正文：${cut(input.recentNarrative, 200) || "无"}`,
    `随身：${cut(input.itemsBrief, 60) || "无"}`,
    adj ? `动态：${adj}` : "",
    `玩家行动：${cut(input.actionText, 100) || "无"}`,
  ]
    .filter(Boolean)
    .join("\n")
    .slice(0, 900);
}

/**
 * 本地兜底：快判超时/不通时，给出**字段完整**的裁定，游戏照常推进。
 * 这是判定层的地板——不能因为模型没回，就让前端拿到一个空对象。
 * 导出是为了让逻辑自测能直接验它，不必真跑模型。
 */
export function localFallbackVerdict(input: RollContextInput): RollVerdict {
  const text = String(input.actionText || "");
  const type = String(input.actionType || "custom");
  const routine = /寒暄|问候|打招呼|吃饭|穿衣|赶路|走路|询问|查看|看一眼|来到|走向/.test(text);
  const highStakes =
    /战斗|攻击|刺杀|偷|潜入|说服|谈判|赌|对抗|追杀|搏|逃/.test(text) ||
    ["battle", "attack", "stealth", "persuade", "negotiate", "theft"].includes(type);
  const shouldRoll = highStakes || (!routine && type !== "daily" && type !== "chat");
  const baseRate = highStakes ? 50 : 58;
  const adjustTotal = input.adjustments.reduce((s, a) => s + a.value, 0);
  return {
    baseRate,
    finalRate: Math.max(1, Math.min(99, baseRate + adjustTotal)),
    shouldRoll,
    reasons: ["快判未响应，按规则裁定"],
    note: "按一般难度裁定",
    eventGist: text.slice(0, 60) || "玩家采取行动",
    stages: ["开始行动", "遭遇阻力", "结果落定"],
    stakes: "成则推进，败则付出代价",
    judgeMs: 0,
    judgeSource: "local",
  };
}

/** 同一次行动重复提问不重复烧模型（重骰会带不同 fingerprint，不受影响） */
const fastCache = new Map<string, { verdict: RollVerdict; ms: number }>();
const FAST_CACHE_MAX = 200;

/**
 * 检定官：轻量 LLM 调用裁定基础成功率。
 * 任何异常（配置缺失/解析失败）→ 兜底 55%，不阻断游戏。
 */
export async function arbitrateRoll(
  input: RollContextInput,
  externalSignal?: AbortSignal,
): Promise<RollVerdict> {
  const started = Date.now();
  const cacheKey = [
    input.actionType,
    String(input.actionText || "").slice(0, 40),
    input.target || "",
    String(input.sceneBrief || "").slice(0, 30),
  ].join("|");
  const cached = fastCache.get(cacheKey);
  if (cached) return { ...cached.verdict, judgeMs: cached.ms, judgeSource: "model" };

  // 本地兜底作默认值；模型成功才覆盖。判定层永不因为模型不通而返回空。
  let verdict = localFallbackVerdict(input);
  let usedSource: "model" | "local" = "local";

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), FAST_ARBITER_TIMEOUT_MS);
  const onExternalAbort = () => ctrl.abort();
  if (externalSignal) {
    if (externalSignal.aborted) ctrl.abort();
    else externalSignal.addEventListener("abort", onExternalAbort, { once: true });
  }

  try {
    const config = await getEffectiveConfig();
    const client = createLLMClient(config);
    // 真掐断，不用 Promise.race 假装超时——后者会让请求在后台继续烧 token。
    const raw = await client.chat({
      model: config.fastModel || config.extractorModel,
      messages: [
        { role: "system", content: FAST_ARBITER_SYSTEM },
        { role: "user", content: buildFastArbiterPrompt(input) },
      ],
      temperature: 0,
      maxTokens: 200,
      json: true,
      thinking: { type: "disabled" },
      role: "judge",
      signal: ctrl.signal,
    } as any);
    const parsed = safeParseAIJson(extractJson(String((raw as any)?.content || "")));
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      const p = parsed as any;
      const num = (v: unknown, lo: number, hi: number) => {
        if (typeof v !== "number" && typeof v !== "string") return undefined;
        const n = Number(v);
        return Number.isFinite(n) && n > 0 ? Math.max(lo, Math.min(hi, Math.round(n))) : undefined;
      };
      const str = (v: unknown, n: number) =>
        typeof v === "string" && v.trim() ? v.trim().slice(0, n) : "";
      const arr = (v: unknown, n: number, len: number) =>
        Array.isArray(v)
          ? v
              .filter((x) => typeof x === "string" && x.trim())
              .map((x) => String(x).trim().slice(0, len))
              .slice(0, n)
          : [];
      const d = p.d === 1 || p.d === "1" ? 1 : p.d === 0 || p.d === "0" ? 0 : undefined;
      const rate = num(p.r, 20, 95);
      const floor = num(p.l, 1, 99);
      const cap = num(p.u, 1, 99);
      verdict = {
        ...verdict,
        ...(rate !== undefined ? { baseRate: rate } : {}),
        ...(d !== undefined ? { shouldRoll: d === 1 } : {}),
        ...(floor !== undefined ? { floor } : {}),
        ...(cap !== undefined ? { cap } : {}),
        ...(str(p.g, 120) ? { eventGist: str(p.g, 120) } : {}),
        ...(arr(p.s, 5, 40).length ? { stages: arr(p.s, 5, 40) } : {}),
        ...(str(p.w, 120) ? { stakes: str(p.w, 120) } : {}),
        ...(arr(p.f, 4, 30).length ? { identityFacts: arr(p.f, 4, 30) } : {}),
        ...(arr(p.y, 4, 40).length ? { reasons: arr(p.y, 4, 40) } : {}),
        ...(str(p.n, 80) ? { note: str(p.n, 80) } : {}),
        judgeSource: "model",
      };
      usedSource = "model";
    }
  } catch {
    // 超时/网络/解析失败一律走本地规则——判定层不能成为新的故障点
  } finally {
    clearTimeout(timer);
    if (externalSignal) externalSignal.removeEventListener("abort", onExternalAbort);
  }

  const ms = Date.now() - started;
  // 上下限自相矛盾时上限作废，避免成功率被夹死
  if (verdict.floor !== undefined && verdict.cap !== undefined && verdict.cap < verdict.floor) {
    verdict = { ...verdict, cap: undefined };
  }
  const adjustTotal = input.adjustments.reduce((s, a) => s + a.value, 0);
  let finalRate = verdict.baseRate + adjustTotal;
  if (verdict.floor !== undefined) finalRate = Math.max(finalRate, verdict.floor);
  if (verdict.cap !== undefined) finalRate = Math.min(finalRate, verdict.cap);
  finalRate = Math.max(1, Math.min(99, finalRate));
  const reasons = verdict.identityFacts?.length
    ? [`身份/背景硬事实：${verdict.identityFacts.join("；")}`, ...verdict.reasons]
    : verdict.reasons;
  const result: RollVerdict = {
    ...verdict,
    finalRate,
    reasons,
    judgeMs: ms,
    judgeSource: usedSource,
  };
  if (usedSource === "model") {
    if (fastCache.size >= FAST_CACHE_MAX) fastCache.clear();
    fastCache.set(cacheKey, { verdict: result, ms });
  }
  return result;
}

/** json:true 输出可能包信封，剥出 JSON 主体（章纲 extractOutlineText 的姐妹逻辑） */
function extractJson(raw: string): string {
  const trimmed = (raw || "").trim();
  const m = trimmed.match(/\{[\s\S]*\}/);
  return m ? m[0] : trimmed;
}

// ─── 动态调整计算（纯函数，可单测）─────────────────────────────

export interface RollStats {
  winStreak: number;
  loseStreak: number;
  /** 上次行动指纹（actionType+actionText 前 40 字+target），用于重复检测 */
  lastKey: string;
  repeatCount: number;
  /** 本章剩余重骰次数（null=未初始化；-1=无限；每次开新章重置） */
  rerollsLeft?: number;
}

/**
 * 防退化三件套：连胜骄敌 / 命运保底 / 重复惩罚。
 * - 连胜每 +1 → 成功率 -10（封顶 -30）：一直赢，世界提高警惕
 * - 连败 ≥2 → 成功率 +15：命运保底，不全败劝退
 * - 同一行动重复 → 每次重复 -15（如反复撬同一把锁，锁已变形）；≥3 次固定低值
 */
export function computeAdjustments(stats: RollStats, actionKey: string): Array<{ reason: string; value: number }> {
  const adj: Array<{ reason: string; value: number }> = [];
  const isRepeat = stats.lastKey === actionKey;

  if (isRepeat) {
    const rep = stats.repeatCount + 1;
    if (rep >= 3) {
      adj.push({ reason: `同一方式已尝试${rep}次，此路渐被堵死`, value: -25 });
    } else {
      adj.push({ reason: `同一方式重复尝试（第${rep}次）`, value: -15 });
    }
  } else if (stats.winStreak >= 2) {
    adj.push({ reason: `连胜${stats.winStreak}轮，对手与局势已警惕`, value: -Math.min(30, stats.winStreak * 10) });
  } else if (stats.loseStreak >= 2) {
    adj.push({ reason: `连败${stats.loseStreak}轮，命运保底`, value: 15 });
  }
  return adj;
}

/** 掷骰后更新动态状态（纯函数） */
export function nextRollStats(prev: RollStats, actionKey: string, success: boolean): RollStats {
  const isRepeat = prev.lastKey === actionKey;
  return {
    winStreak: success ? prev.winStreak + 1 : 0,
    loseStreak: success ? 0 : prev.loseStreak + 1,
    lastKey: actionKey,
    repeatCount: isRepeat ? prev.repeatCount + 1 : 0,
  };
}

/** 成功率的中文梯度（注入 prompt 帮叙事 AI 理解难度语义） */
export function rateLabel(rate: number): string {
  if (rate >= 85) return "手到擒来";
  if (rate >= 70) return "颇有把握";
  if (rate >= 55) return "五五之数偏乐观";
  if (rate >= 40) return "五五之数偏凶险";
  if (rate >= 25) return "希望渺茫";
  return "几乎不可能";
}
