/**
 * length-governance.ts —— 字数治理（W13 · 2026-12-19，借鉴 InkOS 目标/下限/上限与控制权在作者）
 *
 * 不替作者判「写少了就是错」：只如实量出三段字数（写手 / 修订后 / 终稿），对目标给出 区间判定，
 * 并把目标/下限/上限写清楚。短了、长了都给一句人话建议，绝不自动扩写或砍掉正文。
 */

export interface LengthPolicy {
  target: number;
  /** 下限（低于它算偏短） */
  min: number;
  /** 上限（高于它算偏长） */
  max: number;
}

export type LengthVerdict = "ok" | "short" | "long";

export interface LengthReport {
  target: number;
  min: number;
  max: number;
  /** 写手第一稿字数（生成结束、修订之前） */
  writerWords: number;
  /** 修订后字数（若做过一轮修订） */
  postReviseWords: number | null;
  /** 终稿字数（最终交付） */
  finalWords: number;
  verdict: LengthVerdict;
  /** 终稿相对目标多/少多少字（负数=少） */
  delta: number;
  /** 一句人话建议（只做提示，不自动改正文） */
  advice: string;
}

export const DEFAULT_TARGET_WORDS = 3000;
export const TARGET_WORDS_FLOOR = 200;
export const TARGET_WORDS_CEILING = 20000;
/** 下限 = 目标 × 0.80；上限 = 目标 × 1.25 */
export const LENGTH_MIN_RATIO = 0.8;
export const LENGTH_MAX_RATIO = 1.25;

export function clampTargetWords(target?: number | null): number {
  const n = Number(target);
  if (!Number.isFinite(n) || n <= 0) return DEFAULT_TARGET_WORDS;
  return Math.max(TARGET_WORDS_FLOOR, Math.min(TARGET_WORDS_CEILING, Math.round(n)));
}

export function lengthPolicyFor(targetWords?: number | null): LengthPolicy {
  const target = clampTargetWords(targetWords);
  return {
    target,
    min: Math.round(target * LENGTH_MIN_RATIO),
    max: Math.round(target * LENGTH_MAX_RATIO),
  };
}

/** 中文字数口径：去掉空白后的字符数（标点计入，与「字符数」口径一致；不按空格分词） */
export function countChapterWords(text: string | null | undefined): number {
  return Array.from(String(text ?? "").replace(/\s+/g, "")).length;
}

export function judgeLength(wordCount: number, policy: LengthPolicy): { verdict: LengthVerdict; delta: number } {
  const verdict: LengthVerdict = wordCount < policy.min ? "short" : wordCount > policy.max ? "long" : "ok";
  return { verdict, delta: wordCount - policy.target };
}

export function lengthAdvice(verdict: LengthVerdict, delta: number, policy: LengthPolicy): string {
  if (verdict === "short") return `比目标少 ${Math.abs(delta)} 字（下限 ${policy.min}）——可再补一段动作或对话，或接受这个长度；不自动扩写。`;
  if (verdict === "long") return `比目标多 ${delta} 字（上限 ${policy.max}）——可考虑收束或拆章；不自动删减。`;
  return "在目标区间内。";
}

/** 评估一段文本相对目标字数 */
export function evaluateChapterLength(text: string, targetWords?: number | null): { policy: LengthPolicy; words: number; verdict: LengthVerdict; delta: number; advice: string } {
  const policy = lengthPolicyFor(targetWords);
  const words = countChapterWords(text);
  const { verdict, delta } = judgeLength(words, policy);
  return { policy, words, verdict, delta, advice: lengthAdvice(verdict, delta, policy) };
}

/**
 * 三段字数账：写手稿 / 修订后 / 终稿。没做修订时 postReviseWords 记 null（不假装修订过）。
 * finalText 缺省取 postReviseText ?? writerText。
 */
export function buildLengthReport(input: {
  writerText: string;
  postReviseText?: string | null;
  finalText?: string | null;
  targetWords?: number | null;
}): LengthReport {
  const policy = lengthPolicyFor(input.targetWords);
  const writerWords = countChapterWords(input.writerText);
  const postReviseWords = input.postReviseText == null ? null : countChapterWords(input.postReviseText);
  const finalSource = input.finalText ?? input.postReviseText ?? input.writerText;
  const finalWords = countChapterWords(finalSource);
  const { verdict, delta } = judgeLength(finalWords, policy);
  return {
    ...policy,
    writerWords,
    postReviseWords,
    finalWords,
    verdict,
    delta,
    advice: lengthAdvice(verdict, delta, policy),
  };
}
