/**
 * 战斗特效三套视觉风格参数（集中管理，零散落魔法数字）。
 *
 * - blade（写实兵刃）：锐利金属冷光、短促切镜、低扩散、克制余波
 * - brush（写意笔锋 · 默认）：干笔飞白、水墨劲痕、中速舒展、留白克制
 * - qi（仙侠气劲）：流动气浪、柔和光晕、略长余韵、层次渐散
 *
 * 切换仅开发验收用：?fxStyle=blade|brush|qi 或 localStorage "nf-battle-fx-style"。
 * 定稿后只需修改 DEFAULT_FX_STYLE 一行。
 */

export type FxStyle = "blade" | "brush" | "qi";
export type StrokeMode = "steel" | "brush" | "aura";

export interface FxStyleSpec {
  id: FxStyle;
  label: string;
  strokeMode: StrokeMode;
  /** 镜头缩放增量（基础 1.0 + delta） */
  cameraZoom: number;
  /** 抖屏像素上限（reduced-motion 时强制为 0） */
  shake: number;
  /** 推镜/顿帧收势时间倍率 */
  pushMs: number;
  /** 出手速度倍率（<1 更快，>1 更舒展） */
  speedMul: number;
  /** 消散时长倍率 */
  dissolveMul: number;
  /** 背景压暗强度（0..0.65，保持人物脸部与接触点清楚） */
  backdropDim: number;
  /** 粒子密度倍率（最终仍受 particleBudget 硬上限约束） */
  particleMul: number;
  /** 局部高光强度（0..1，禁止整屏闪白） */
  glow: number;
}

export const DEFAULT_FX_STYLE: FxStyle = "qi";

export const FX_STYLES: Record<FxStyle, FxStyleSpec> = {
  blade: {
    id: "blade",
    label: "写实兵刃",
    strokeMode: "steel",
    cameraZoom: 1.038,
    shake: 2.2,
    pushMs: 0.86,
    speedMul: 0.82,
    dissolveMul: 0.72,
    backdropDim: 0.24,
    particleMul: 0.85,
    glow: 0.55,
  },
  brush: {
    id: "brush",
    label: "写意笔锋",
    strokeMode: "brush",
    cameraZoom: 1.055,
    shake: 3.2,
    pushMs: 1.0,
    speedMul: 1.0,
    dissolveMul: 1.05,
    backdropDim: 0.36,
    particleMul: 1.0,
    glow: 0.68,
  },
  qi: {
    id: "qi",
    label: "仙侠气劲",
    strokeMode: "aura",
    cameraZoom: 1.062,
    shake: 2.4,
    pushMs: 1.12,
    speedMul: 1.08,
    dissolveMul: 1.24,
    backdropDim: 0.34,
    particleMul: 1.12,
    glow: 0.78,
  },
};

export function isFxStyle(raw: unknown): raw is FxStyle {
  return raw === "blade" || raw === "brush" || raw === "qi";
}

export function readFxStyle(): FxStyle {
  if (typeof window === "undefined") return DEFAULT_FX_STYLE;
  try {
    const q = new URLSearchParams(window.location.search).get("fxStyle");
    if (isFxStyle(q)) return q;
    const saved = window.localStorage.getItem("nf-battle-fx-style");
    if (isFxStyle(saved)) return saved;
  } catch {}
  return DEFAULT_FX_STYLE;
}

export function fxStyleSpec(style?: FxStyle): FxStyleSpec {
  return FX_STYLES[style || readFxStyle()] || FX_STYLES[DEFAULT_FX_STYLE];
}
