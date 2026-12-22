/**
 * 每章目标字数（v3.43.0）
 *
 * 斯瑞：「每章 3000 字太少……改成 6000 字，并且可以自定义调整」。
 * 这里是唯一的默认值与夹取口径：建会话（引擎）、开局接口、游戏页的设置与自动收尾都读它，
 * 不再各写各的 3000。
 */
export const DEFAULT_CHAPTER_WORDS = 6000;
export const CHAPTER_WORDS_MIN = 1500;
export const CHAPTER_WORDS_MAX = 30000;
/** 预设档位：只用于界面快捷选择；任意 1500–30000 的整数都能自己填 */
export const CHAPTER_WORD_PRESETS = [3000, 4500, 6000, 9000, 12000] as const;

/** 把任何输入归一成合法的每章目标字数：空/非法/≤0 → 默认 6000；越界 → 夹到上下限。 */
export function clampChapterWords(raw: unknown): number {
  const n = typeof raw === "number" ? raw : Number(String(raw ?? "").trim() || NaN);
  if (!Number.isFinite(n) || n <= 0) return DEFAULT_CHAPTER_WORDS;
  return Math.max(CHAPTER_WORDS_MIN, Math.min(CHAPTER_WORDS_MAX, Math.round(n)));
}
