/**
 * 主链路交接层（2026-12-16）：骰面 → 结果卡 → 附加提示词 → 预掷载荷。
 *
 * 【这条链路的纪律】
 * 1. 点数只来自开源骰盘的骰面（onRollDone），服务端沿用同一个数，绝不重掷；
 * 2. 成功率只来自服务端裁定（或真随机的 50），客户端不再算第二遍；
 * 3. 判定档位走 judgeRoll 这一个函数，界面、附加层、正文引擎三处同一口径；
 * 4. 「附加提示词」是独立一层，原文一个字不改（用户原话：之前提示词不变）；
 * 5. 骰子一停稳就自动进下一楼——玩家不必点「继续」。
 *
 * 零依赖纯函数：浏览器与服务端都能 import，不会把 prisma/llm 拖进前端 bundle。
 */

import { NEUTRAL_RATE, judgeInMode, type JudgeMode, type WeightedJudge } from "./roll-modes";

/** 服务端 /api/game/roll 并行预取的裁定草稿（还没结合骰面） */
export interface VerdictDraft {
  /** 最终成功率 1-99（真随机固定 50） */
  successRate: number;
  reasons?: string[];
  eventGist?: string;
  stages?: string[];
  stakes?: string;
  note?: string;
  judgeMs?: number;
  judgeSource?: "model" | "local";
  rerollsLeft?: number;
  rerollMax?: number;
}

/** 判定卡要显示的全部内容 */
export type RolledResult = WeightedJudge & {
  /** 判定卡沿用的字段名（与 WeightedJudge.finalRate 同值） */
  successRate: number;
  /** 字段名兼容旧存档，值就是骰面 d20 */
  d100: number;
  rerollsLeft: number;
  rerollMax: number;
  eventGist?: string;
  stages: string[];
  stakes?: string;
  note?: string;
  judgeMs?: number;
  judgeSource?: "model" | "local";
};

/** /api/game/action 的 preRolled 载荷（多带一层附加提示词） */
export interface PreRolledPayload {
  d100: number;
  successRate: number;
  /** 判定依据保持原样，绝不把附加层塞进来冒充依据 */
  reasons: string[];
  eventGist?: string;
  stages: string[];
  stakes?: string;
  /** 独立的一层：正文引擎把它拼进提示词，不改原提示词 */
  additionalHint: string;
  weight: number;
  mode: JudgeMode;
  judgeMs?: number;
  judgeSource?: "model" | "local";
  rerollsLeft: number;
  rerollMax: number;
}

export interface HandoffArgs {
  mode: JudgeMode;
  /** 开源骰盘停稳后给出的骰面点数（1-20） */
  d20: number;
  verdict: VerdictDraft;
  /** 附加层权重 0-100，默认 60 */
  weight?: number;
}

/**
 * 骰面落定 → 判定结果 + 下一楼载荷。
 * 纯函数：同样的骰面和裁定，永远得到同一张判定卡。
 */
export function buildHandoff({ mode, d20, verdict, weight }: HandoffArgs): {
  result: RolledResult;
  preRolled: PreRolledPayload;
} {
  // 真随机模式不读裁定成功率：零 LLM 加成，骰面就是结论。
  const effectiveRate = mode === "pure" ? NEUTRAL_RATE : verdict.successRate;
  const judged = judgeInMode({
    mode,
    d20,
    finalRate: effectiveRate,
    bonus: typeof verdict.successRate === "number" && Number.isFinite(verdict.successRate)
      ? verdict.successRate - NEUTRAL_RATE
      : 0,
    reasons: verdict.reasons || [],
    weight,
  });

  const result: RolledResult = {
    ...judged,
    successRate: judged.finalRate,
    d100: judged.d20,
    rerollsLeft: verdict.rerollsLeft ?? 0,
    rerollMax: verdict.rerollMax ?? 0,
    eventGist: verdict.eventGist,
    stages: Array.isArray(verdict.stages) ? verdict.stages.slice(0, 8) : [],
    stakes: verdict.stakes,
    note: verdict.note,
    judgeMs: verdict.judgeMs,
    judgeSource: verdict.judgeSource,
  };

  const preRolled: PreRolledPayload = {
    d100: result.d100,
    successRate: result.finalRate,
    reasons: result.reasons,
    eventGist: result.eventGist,
    stages: result.stages,
    stakes: result.stakes,
    additionalHint: result.additionalHint,
    weight: result.weight,
    mode: result.mode,
    judgeMs: result.judgeMs,
    judgeSource: result.judgeSource,
    rerollsLeft: result.rerollsLeft,
    rerollMax: result.rerollMax,
  };

  return { result, preRolled };
}

/**
 * 真随机模式的裁定草稿：零模型调用，骰面即结论。
 * assisted 模式返回 null —— 交给服务端裁定官（完整上下文+角色卡）。
 */
export function draftVerdictForMode(mode: JudgeMode, actionText: string): VerdictDraft | null {
  if (mode !== "pure") return null;
  return {
    successRate: NEUTRAL_RATE,
    reasons: [],
    note: "真随机：骰面即结论，不分析上下文与角色卡",
    eventGist: String(actionText || "").slice(0, 120),
    stages: [],
    stakes: "",
    judgeMs: 0,
    judgeSource: "local",
  };
}

/** 并行预取裁定请求体：deferDice 为真，绝不带点数（骰子还在滚） */
export function makePrefetchBody(mode: JudgeMode, args: {
  sagaId: string;
  sessionId?: string | null;
  actionType: string;
  actionText: string;
  target?: string;
}) {
  return {
    sagaId: args.sagaId,
    sessionId: args.sessionId,
    actionType: args.actionType,
    actionText: args.actionText,
    target: args.target,
    mode,
    deferDice: true,
  };
}

/**
 * 骰盘停稳就进下一楼。
 * 只认「没在滚 + 有判定卡」——不再等玩家点「继续」。
 */
export function shouldAutoContinue(dice: { rolling: boolean; result: unknown } | null | undefined): boolean {
  return !!dice && dice.rolling === false && !!dice.result;
}
