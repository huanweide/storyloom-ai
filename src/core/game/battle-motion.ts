/**
 * 阵前打击位移物理（2027-01-02 · 主线）
 *
 * 以前位移是个写死的数（hit 14 / heavy 26 / break 34 / dodge 46 px），不看伤害、不看站位。
 * 这里按伤害与站位算一条抛物线：打得多重推多远、推到舞台边就停住不再往外出界。
 * 纯函数、确定性、零 IO；舞台只拿结果设 CSS 变量，不触发布局。
 */

export type KnockKind = "hit" | "heavy" | "break" | "dodge";

export interface KnockInput {
  kind: KnockKind;
  /** 这一下吃了多少伤害（闪身不看伤害） */
  damage?: number;
  /** 推的方向：+1 往右、-1 往左 */
  dir: 1 | -1;
  /** 被打者当前阵位（舞台宽度的百分比 0–100），用来算到边界的余量 */
  posPct?: number;
  /** 舞台宽（px） */
  stageWidth?: number;
  /** 舞台两侧留白（px） */
  margin?: number;
  /** 棋子半宽（px） */
  pieceHalf?: number;
  /** 整段推距的缩放（连击后续几拍衰减用，默认 1） */
  scale?: number;
}

export interface KnockVector {
  kind: KnockKind;
  /** 有符号位移（px），正为右 */
  dx: number;
  /** 腾空高度（px），抛物线顶点 */
  lift: number;
  /** 身体倾角（有符号 deg） */
  rot: number;
  /** 全程时长（ms） */
  ms: number;
  /** 走不走腾空弧线（轻击只在平面上滑一下） */
  arc: boolean;
  /** 是否被舞台边界夹住（后面要不要补一声撞墙） */
  clamped: boolean;
}

const BASE: Record<KnockKind, number> = { hit: 10, heavy: 18, break: 24, dodge: 38 };
const DMG_WEIGHT: Record<KnockKind, number> = { hit: 1, heavy: 1.15, break: 1.25, dodge: 0 };
const MS: Record<KnockKind, number> = { hit: 380, heavy: 460, break: 560, dodge: 460 };

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

export function knockVector(input: KnockInput): KnockVector {
  const kind: KnockKind = input.kind in BASE ? input.kind : "hit";
  const dir: 1 | -1 = input.dir === -1 ? -1 : 1;
  const stageWidth = Number.isFinite(input.stageWidth) && (input.stageWidth as number) > 0 ? (input.stageWidth as number) : 960;
  const margin = Number.isFinite(input.margin) ? Math.max(0, input.margin as number) : 22;
  const pieceHalf = Number.isFinite(input.pieceHalf) ? Math.max(0, input.pieceHalf as number) : 26;
  const posPct = Number.isFinite(input.posPct) ? clamp(input.posPct as number, 0, 100) : 50;
  const dmg = Number.isFinite(input.damage) ? Math.max(0, Math.min(120, input.damage as number)) : 0;

  const scale = Number.isFinite(input.scale) ? Math.max(0, input.scale as number) : 1;

  // 基础推距 + 伤害加成（封顶，免得一笔巨伤把人推出天际）
  const raw = (BASE[kind] + Math.min(26, dmg * 0.6) * DMG_WEIGHT[kind]) * scale;

  // 到舞台边的可用余量：推到边就停（clamped）
  const toEdge = dir > 0 ? ((100 - posPct) / 100) * stageWidth : (posPct / 100) * stageWidth;
  const avail = Math.max(0, toEdge - margin - pieceHalf);
  const dist = Math.min(raw, avail);
  const clamped = dist < raw - 0.5;

  const liftBase =
    kind === "break" ? Math.min(22, dist * 0.45) : kind === "heavy" ? Math.min(14, dist * 0.32) : kind === "dodge" ? 8 : 0;
  const rotBase = kind === "break" ? 9 : kind === "heavy" ? 4 : kind === "hit" ? 2 : 0;

  return {
    kind,
    dx: dir * dist,
    lift: liftBase,
    rot: dir * rotBase,
    ms: MS[kind],
    arc: kind === "heavy" || kind === "break",
    clamped,
  };
}

/**
 * 连击多拍：一手打中之后按拍追加的位移（第 1 拍最重，后面递减）。
 * 用在「势满重击 / 破防」这类大招时刻：命中后 3 拍，破防 2 拍，普通一击只 1 拍。
 * 每拍都是独立的一次 knockVector（各自受舞台边界夹住），调用方按拍间隔逐次触发动画。
 */
export function comboBeats(input: Omit<KnockInput, "scale"> & { beats?: number }): KnockVector[] {
  const kind: KnockKind = input.kind in BASE ? input.kind : "hit";
  const beats =
    input.beats !== undefined
      ? Math.max(1, Math.min(5, Math.trunc(input.beats) || 1))
      : kind === "break"
        ? 2
        : 1;
  const shrink = [1, 0.62, 0.4, 0.3, 0.22];
  const out: KnockVector[] = [];
  for (let i = 0; i < beats; i += 1) {
    out.push(knockVector({ ...input, kind, scale: shrink[i] ?? 0.22 }));
  }
  return out;
}

/**
 * 闪身方向解算：优先朝外闪（离舞台中心远的一侧）；
 * 外侧余地不够（贴边了）就改往里闪——不会再出现「闪出画外」或「贴着墙闪不动」。
 * 返回的 KnockVector 带 flipped 标记（true = 方向被翻转了）。
 */
export function dodgeVector(input: Omit<KnockInput, "kind">): KnockVector & { flipped: boolean } {
  const dir: 1 | -1 = input.dir === -1 ? -1 : 1;
  const outward = knockVector({ ...input, kind: "dodge", dir });
  const MIN = 24;
  if (!outward.clamped && Math.abs(outward.dx) >= MIN) return { ...outward, flipped: false };
  const inward = knockVector({ ...input, kind: "dodge", dir: (dir === 1 ? -1 : 1) as 1 | -1 });
  if (Math.abs(inward.dx) > Math.abs(outward.dx)) return { ...inward, flipped: true };
  return { ...outward, flipped: false };
}
