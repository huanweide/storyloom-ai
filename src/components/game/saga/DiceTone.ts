"use client";

/**
 * 骰子结果 → 展示用的「档位 / 两枚数字 / 色温」。
 *
 * 纯函数、不依赖 three：组件与测试共用；骰面只负责把 props 里的 d100 摆出来，
 * 绝不自己生成点数（点数在投出那一刻已定，按停只是提前揭晓）。
 */

/** 大成功（金区 1–10）/ 大凶（96–100）/ 成功 / 失败 / 未知成功率时的中性 */
export type DiceTone = "lucky" | "disaster" | "success" | "fail" | "neutral";

export const DICE_TONE_HEX: Record<DiceTone, number> = {
  lucky: 0xffc247, // 赤金
  disaster: 0xff4a32, // 朱砂红
  success: 0x5fd6a0, // 青玉
  fail: 0x9a8f82, // 灰
  neutral: 0xffd27a, // 暖纸金
};

/** d100 → 十位骰 / 个位骰两枚 d10 的面。100 记作 00（[0, 0]）；5 记作 0 / 5。 */
export function diceDigits(d100: number): [number, number] {
  const n = Number.isFinite(d100) ? Math.round(d100) : 0;
  if (n >= 100) return [0, 0];
  const clamped = Math.max(0, n);
  return [Math.floor(clamped / 10), clamped % 10];
}

/**
 * 档位：1–10 恒金；96–100 恒凶；其余看成功率（不传成功率 → neutral）。
 * 传了 successRate 才区分「成功 / 失败」（父组件可选传 `successRate={dice.result.successRate}`）。
 */
export function deriveDiceTone(d100: number, successRate?: number): DiceTone {
  const n = Number.isFinite(d100) ? Math.round(d100) : 0;
  if (n >= 1 && n <= 10) return "lucky";
  if (n >= 96) return "disaster";
  if (n >= 1 && typeof successRate === "number" && Number.isFinite(successRate)) {
    return n <= successRate ? "success" : "fail";
  }
  return "neutral";
}

/** 读屏用文字：翻滚时不泄漏任何点数；落定后逐骰读出。 */
export function diceAriaLabel(rolling: boolean, d100: number): string {
  if (rolling) return "骰子正在骰盘里翻滚";
  const n = Math.max(0, Math.min(100, Math.round(Number.isFinite(d100) ? d100 : 0)));
  const [tens, ones] = diceDigits(n);
  return n === 100
    ? "骰子已落定：十位骰 0，个位骰 0（00 记作 100）"
    : `骰子已落定：十位骰 ${tens}，个位骰 ${ones}`;
}
