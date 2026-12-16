/**
 * 把一次 d20 判定翻译成玩家看得懂的一句话（2026-12-05 建，2026-12-16 d20 化）
 *
 * 用户原话：「他投个 17，告诉我 55% 成功率成功了，就是看不太懂。」
 *
 * 规则（judgeRoll，d20 值域 1-20，阈值 = 成功率×20/100）：
 *   · nat20 = 20                → 大成功（D&D 味，恒定，不受难度影响）
 *   · nat1  = 1                 → 大失败（唯一大失败档，失败也推进，不是原地不动）
 *   · d20 ≤ 阈值                → 成功；离阈值 2 格内 → 勉强成功（要付代价）
 *   · 其余                      → 失败
 *
 * 纯函数，零 LLM，可单测。
 */

import { rateToThreshold } from "./d20";

export function explainRoll(d100: number, successRate: number, label: string): string {
  const d20 = Math.max(1, Math.min(20, Math.round(d100)));
  const threshold = rateToThreshold(successRate);
  if (label === "大成功") {
    return `掷出 d20 = ${d20}，天生的 20——无论这件事多难，这一掷都算大成功。`;
  }
  if (label === "大失败") {
    return `掷出 d20 = ${d20}，天生的 1——弄巧成拙。但事情仍会往前走，只是要付代价。`;
  }
  if (label === "失败") {
    return `掷出 d20 = ${d20}，高于成功线 ${threshold}——这一步没成，局势因此改了走向。`;
  }
  if (label === "勉强成功") {
    return `掷出 d20 = ${d20}，压着成功线 ${threshold} 过关——算成，但要付代价。`;
  }
  return `掷出 d20 = ${d20}，低于成功线 ${threshold}——顺利成功。`;
}

/** 判定尺上的区域：金区 nat20（恒定大成功）/ 成功区到阈值 / 其余失败区 */
export function rollZones(successRate: number): {
  luckyEnd: number;
  passEnd: number;
} {
  return { luckyEnd: 20, passEnd: rateToThreshold(successRate) };
}
