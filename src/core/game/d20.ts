/**
 * d20 判定纯函数（2026-12-16 从 roll-arbiter.ts 拆出）
 *
 * 【为什么单独成文件】
 * 游戏页是客户端组件，玩家按停后要用 rateToThreshold 把成功率画成判定尺。
 * 若从 roll-arbiter.ts 导入，客户端 bundle 会顺着
 *   roll-arbiter → core/llm/client → lib/llm → lib/prisma → better-sqlite3 → require('fs')
 * 把整条服务端链拖进浏览器，Next 构建直接报 "Can't resolve 'fs'"。
 * 所以判定层分成两半：这里只放零依赖纯函数，LLM 快判留在 roll-arbiter。
 *
 * 字段名沿用 d100 / forcedD100 以兼容存档，值域是 1-20。
 */

/** d20 面数上限——各处刻度/文案统一从这里取，不许散落魔数 20 */
export const D20_MAX = 20;

/**
 * 掷一枚 d20。玩家按停时前端定好的点数必须原样带回——服务端绝不重掷。
 * 没有带点数时才在服务端掷，仍属本地规则层，与模型无关。
 */
export function pickD100(forced?: unknown): number {
  if (Number.isInteger(forced) && Number(forced) >= 1 && Number(forced) <= 20) return Number(forced);
  return 1 + Math.floor(Math.random() * 20);
}

/**
 * 成功率（1-99）→ d20 成功阈值：掷出的点数 ≤ 阈值即成功。
 * 58% → 约 12（12/20=60%），保证 d20 颗粒度（每面 5%）不让判定失真太多。
 * 阈值至少 1、至多 19：给 nat1 大失败、nat20 大成功留出独立空间。
 */
export function rateToThreshold(finalRate: number): number {
  const rate = Math.max(1, Math.min(99, Math.round(finalRate)));
  return Math.max(1, Math.min(19, Math.round((rate / 100) * D20_MAX)));
}

/**
 * d20 + 最终成功率 → 五档结果。
 *   · nat20 = 20 → 恒定大成功：哪怕成功率只有 1%，也留一线的戏剧性
 *   · nat1  = 1  → 恒定大失败：但「不限制玩家」，失败是有代价地推进，不是原地不动
 *   · d20 ≤ 阈值(成功率) → 成功；压线 2 格内 → 勉强成功（带代价）
 *   · 其余 → 失败
 *
 * 「不限制玩家」体现在：失败档不再有 d100 那种「≥96 且超 40」的灾难性大失败——
 * d20 只有 nat1 一个大失败档，且正文层已被要求「不写你不能，把不顺利写成世界的真实反应」。
 */
export function judgeRoll(d100: number, finalRate: number): {
  key: "critical_fail" | "fail" | "partial" | "success" | "critical_success";
  label: string;
  success: boolean;
} {
  const d20 = Math.max(1, Math.min(D20_MAX, Math.round(d100)));
  // nat1 优先：即使阈值算成 1，也不能把「大失败」判成「成功」
  if (d20 === 1) return { key: "critical_fail", label: "大失败", success: false };
  // nat20 恒定大成功（D&D 味）
  if (d20 === D20_MAX) return { key: "critical_success", label: "大成功", success: true };
  const threshold = rateToThreshold(finalRate);
  if (d20 <= threshold) {
    if (threshold - d20 <= 2) return { key: "partial", label: "勉强成功", success: true };
    return { key: "success", label: "成功", success: true };
  }
  return { key: "fail", label: "失败", success: false };
}
