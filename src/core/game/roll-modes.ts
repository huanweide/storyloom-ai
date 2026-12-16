/**
 * 判定双模式 + 加权附加提示词（2026-12-16 用户令）
 *
 * 用户要的新链路：
 *   我写提示词 / 某种行为 → 投掷 → 结果(如 d20=4) → 作为「一定权重的附加提示词」
 *   （**之前提示词不变**）→ 输出下一楼。判定本身可选两种模式：
 *     1. 真随机：骰面即结果，零 LLM 等待；
 *     2. LLM 加成者：短暂分析上下文 + 固定角色卡背景信息 → 作为加成 → 再判定。
 *
 * 【为什么是纯函数、零依赖】
 * 演示页是客户端组件，判定要即时出结果、不能等服务端；这里只做规则层计算，
 * 与 d20.ts 同一层，绝不 import core/llm（会把服务端链拖进浏览器 bundle）。
 * 真实 LLM 加成在外面算好 bonus 传进来（服务端 /api/game/roll）。
 *
 * 【关键纪律：附加提示词是独立的一层，不覆盖原提示词】
 * 「之前提示词不变」——本模块只产出 additionalHint，宿主把它作为新的一层叠加，
 * 原文一个字都不改。weight 决定这一层的措辞强度，而不是改写原文。
 */

import { D20_MAX, judgeRoll, rateToThreshold } from "./d20";

/** 判定模式 */
export type JudgeMode = "pure" | "assisted";

/** 判定档位的叙事走向（与 game-engine 的 tierLine 同口径） */
export const TIER_LINE: Record<string, string> = {
  critical_success: "这件事意外地顺，还带出一点额外的助力",
  success: "这件事整体走向顺利，阻力没有真正挡住",
  partial: "这件事能往前推，但会露出代价、破绽或留下尾巴",
  fail: "这件事被挡了回来：对方不接、不办，或者条件谈不拢",
  critical_fail: "这件事弄巧成拙，当场出现难堪或反噬",
};

/** 中性基准成功率：真随机模式不分析上下文，就拿它当成功线 */
export const NEUTRAL_RATE = 50;
/** 加成上限：LLM 短期分析最多把成功率推动 ±30，避免一次判定翻盘 */
export const BONUS_CAP = 30;

export interface WeightedJudge {
  mode: JudgeMode;
  d20: number;
  /** 最终成功率（1-99） */
  finalRate: number;
  /** LLM 加成（真随机恒为 0） */
  bonus: number;
  key: "critical_fail" | "fail" | "partial" | "success" | "critical_success";
  label: string;
  success: boolean;
  /** 附加提示词权重（0-100），只影响措辞强度，不改写原提示词 */
  weight: number;
  /** 判定依据（真随机为空） */
  reasons: string[];
  /** 判定结论 → 带权重的附加提示词（独立一层） */
  additionalHint: string;
}

export interface JudgeInModeArgs {
  mode: JudgeMode;
  /** 骰面点数（1-20） */
  d20: number;
  /** assisted 模式：外部（LLM）分析上下文+角色卡后给出的成功率加成，会被 clamp 到 ±BONUS_CAP */
  bonus?: number;
  /**
   * 主链路专用：服务端 /api/game/roll 已算好的最终成功率。
   * 传了就以它为唯一口径（bonus 退化成展示差值），避免同一次投掷出现两个成功率。
   * 真随机模式忽略此字段——它的成功率恒为 NEUTRAL_RATE。
   */
  finalRate?: number;
  /** assisted 模式：判定依据 */
  reasons?: string[];
  /** 附加提示词权重，默认 60 */
  weight?: number;
}

/** 权重 → 措辞强度（只改附加层的语气，不碰原提示词） */
export function weightPhrase(weight: number): string {
  const w = Math.max(0, Math.min(100, Math.round(weight)));
  if (w >= 80) return "它应当明显主导下一楼的走向";
  if (w >= 50) return "下一楼应据此明显推进";
  if (w >= 25) return "下一楼可据此适度推进";
  return "下一楼只需轻微体现";
}

/**
 * 按模式判定，并产出「带权重的附加提示词」。
 * 纯函数：同样的入参永远得到同样的输出，绝不内部掷骰、绝不调模型。
 */
export function judgeInMode(args: JudgeInModeArgs): WeightedJudge {
  const d20 = Math.max(1, Math.min(D20_MAX, Math.round(args.d20)));
  const mode: JudgeMode = args.mode === "assisted" ? "assisted" : "pure";
  const weight = Math.max(0, Math.min(100, Math.round(args.weight ?? 60)));

  // 真随机：不分析、不加成，成功率取中性基准；骰面即结论。
  const rawBonus = mode === "assisted"
    ? Math.max(-BONUS_CAP, Math.min(BONUS_CAP, Math.round(args.bonus ?? 0)))
    : 0;
  // 主链路：服务端已经用完整上下文+角色卡算好成功率，就必须以它为准。
  // 客户端绝不能再拿 50+bonus 算第二遍，否则骰面、判定卡、正文会各说各话。
  const hasServerRate = mode === "assisted"
    && typeof args.finalRate === "number"
    && Number.isFinite(args.finalRate);
  const finalRate = Math.max(1, Math.min(99, Math.round(
    hasServerRate ? Number(args.finalRate) : NEUTRAL_RATE + rawBonus,
  )));
  const bonus = mode === "assisted" ? finalRate - NEUTRAL_RATE : 0;
  const judged = judgeRoll(d20, finalRate);
  const threshold = rateToThreshold(finalRate);
  const reasons = mode === "assisted" && Array.isArray(args.reasons)
    ? args.reasons.slice(0, 8)
    : [];

  const head = mode === "assisted"
    ? `【附加层 · 权重${weight}% · 上下文+角色卡加成${bonus >= 0 ? "+" : ""}${bonus}】`
    : `【附加层 · 权重${weight}% · 真随机】`;
  const math = `d20=${d20}，成功率${finalRate}%（成功线≤${threshold}）→ ${judged.label}`;
  const why = reasons.length > 0 ? ` 依据：${reasons.join("；")}。` : "";
  const instruction = `${TIER_LINE[judged.key] || ""}。${weightPhrase(weight)}。`;

  return {
    mode,
    d20,
    finalRate,
    bonus,
    key: judged.key,
    label: judged.label,
    success: judged.success,
    weight,
    reasons,
    additionalHint: `${head}${math}。${why}${instruction}`,
  };
}

/**
 * 演示用：本地模拟「LLM 短暂分析上下文 + 固定角色卡背景 → 加成」。
 * 真实链路里这一步由服务端 /api/game/roll 的快判产出；演示页零网络、不卡住，
 * 用可解释的关键词规则模拟，并明确标注为演示口径。
 */
export function mockAssistBonus(actionText: string, personaBrief: string): { bonus: number; reasons: string[] } {
  const text = `${actionText || ""} ${personaBrief || ""}`;
  let bonus = 0;
  const reasons: string[] = [];
  const has = (kw: string) => text.includes(kw);

  if (has("剑") || has("刀") || has("武") || has("内力")) {
    bonus += 12;
    reasons.push("角色卡身怀武艺，此事更有可能办成");
  }
  if (has("潜") || has("夜") || has("密") || has("偷")) {
    bonus -= 8;
    reasons.push("行事隐秘阻力更大");
  }
  if (has("令牌") || has("身份") || has("皇") || has("侯") || has("掌门")) {
    bonus += 10;
    reasons.push("身份与凭据加成");
  }
  if (has("酒") || has("醉") || has("伤") || has("中毒")) {
    bonus -= 10;
    reasons.push("状态不佳，成功率下修");
  }
  if (reasons.length === 0) {
    reasons.push("上下文无显著加成项，按中性判定");
  }
  return { bonus: Math.max(-BONUS_CAP, Math.min(BONUS_CAP, bonus)), reasons };
}
