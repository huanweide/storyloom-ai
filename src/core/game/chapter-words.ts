/**
 * 每节目标字数与分节模式（P0 · 无界连续长河 + 自动无感分节）
 *
 * 默认 5000 字自动无感开启新节（不弹窗、不打断、不断记忆）；
 * 支持填 0 表示彻底无上限单节长流（后台仍按字数阈值静默总结节纲、经历与故事线）。
 */
export const DEFAULT_CHAPTER_WORDS = 5000;
export const CHAPTER_WORDS_MIN = 1500;
export const CHAPTER_WORDS_MAX = 100000;
/** 预设档位：0 = 无上限 */
export const CHAPTER_WORD_PRESETS = [0, 3000, 5000, 8000, 12000] as const;

export type SectionMode = "auto" | "prompt" | "unlimited";
export const SECTION_MODES: readonly SectionMode[] = ["auto", "prompt", "unlimited"] as const;

export const SECTION_MODE_LABEL: Record<SectionMode, string> = {
  auto: "自动分节（无感不打断）",
  prompt: "满字先问我（自定义开场）",
  unlimited: "单节无上限（后台定期总结）",
};

/**
 * 把输入归一成合法的目标字数：
 *   - 显式传 0 → 0（无上限）
 *   - 空/非法/负数 → 默认 5000
 *   - 正数 → 夹到 1500..100000
 */
export function clampChapterWords(raw: unknown): number {
  if (raw === 0 || raw === "0") return 0;
  const n = typeof raw === "number" ? raw : Number(String(raw ?? "").trim() || NaN);
  if (!Number.isFinite(n) || n < 0) return DEFAULT_CHAPTER_WORDS;
  if (n === 0) return 0;
  return Math.max(CHAPTER_WORDS_MIN, Math.min(CHAPTER_WORDS_MAX, Math.round(n)));
}

export function normalizeSectionMode(raw: unknown): SectionMode {
  return typeof raw === "string" && (SECTION_MODES as readonly string[]).includes(raw)
    ? (raw as SectionMode)
    : "auto";
}
