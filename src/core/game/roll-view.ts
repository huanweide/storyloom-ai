/**
 * 掷骰裁定卡 · 客户端可用的纯呈现工具（v3.80.0）
 *
 * roll-arbiter.ts 依赖模型调用，不能进客户端包；这里只放不碰 IO 的措辞与整形，
 * 让骰卡在「掷骰前短裁定」与「掷骰后结果」两拍里用同一套词。
 */

export interface RollAdjustmentView {
  reason: string;
  value: number;
}

/** 成功率 → 难度的白话（与 roll-arbiter 的 rateLabel 同阈值） */
export function rateWords(rate: number): string {
  const r = Number(rate) || 0;
  if (r >= 85) return "手到擒来";
  if (r >= 70) return "颇有把握";
  if (r >= 55) return "五五之数偏乐观";
  if (r >= 40) return "五五之数偏凶险";
  if (r >= 25) return "希望渺茫";
  return "几乎不可能";
}

/** 裁定官给的难度梯度（有 floor/cap 时另说）；返回 0..1 的把握读数，供刻度显示 */
export function oddsFill(rate: number): number {
  return Math.max(0, Math.min(100, Math.round(Number(rate) || 0)));
}

export interface RollReadyData {
  d100: number;
  tier: string;
  label: string;
  successRate: number;
  reasons: string[];
  note?: string;
  eventGist?: string;
  stages?: string[];
  stakes?: string;
  rerollsLeft?: number;
  rerollMax?: number;
  adjustments?: RollAdjustmentView[];
  attireTags?: string[];
}

/** 掷骰前那一拍：把服务端裁定摊成一张可确认的短卡（此时骰点已定但未揭） */
export interface RollPending {
  d100: number;
  tier: string;
  label: string;
  successRate: number;
  reasons: string[];
  note?: string;
  eventGist?: string;
  stages?: string[];
  stakes?: string;
  rerollsLeft?: number;
  rerollMax?: number;
  adjustments?: RollAdjustmentView[];
  attireTags?: string[];
}

export interface RollResultView {
  d100: number;
  label: string;
  successRate: number;
  reasons: string[];
  rerollsLeft?: number;
  rerollMax?: number;
  eventGist?: string;
  stages?: string[];
  stakes?: string;
  note?: string;
}

/** 确认投骰后，从「待确认的裁定」整形成老骰卡认识的结果对象（字段一一对应） */
export function rollResultOf(p: RollPending): RollResultView {
  return {
    d100: p.d100,
    label: p.label,
    successRate: p.successRate,
    reasons: Array.isArray(p.reasons) ? p.reasons : [],
    ...(typeof p.rerollsLeft === "number" ? { rerollsLeft: p.rerollsLeft } : {}),
    ...(typeof p.rerollMax === "number" ? { rerollMax: p.rerollMax } : {}),
    ...(p.eventGist ? { eventGist: p.eventGist } : {}),
    ...(Array.isArray(p.stages) ? { stages: p.stages } : {}),
    ...(p.stakes ? { stakes: p.stakes } : {}),
    ...(p.note ? { note: p.note } : {}),
  };
}

/** 服务端 /api/game/roll 的响应 → 待确认裁定；字段不全时返回 null（按老路直接走） */
export function pendingFromRollResponse(data: unknown): RollPending | null {
  if (!data || typeof data !== "object") return null;
  const d = data as Record<string, unknown>;
  if (d.ok !== true || d.skipped) return null;
  const rate = Number(d.successRate);
  const d100 = Number(d.d100);
  if (!Number.isFinite(rate) || !Number.isFinite(d100)) return null;
  return {
    d100,
    tier: String(d.tier || ""),
    label: String(d.label || ""),
    successRate: Math.round(rate),
    reasons: Array.isArray(d.reasons) ? d.reasons.map((r) => String(r)).slice(0, 8) : [],
    ...(typeof d.note === "string" && d.note ? { note: d.note } : {}),
    ...(typeof d.eventGist === "string" && d.eventGist ? { eventGist: d.eventGist } : {}),
    ...(Array.isArray(d.stages) ? { stages: d.stages.map((s) => String(s)) } : {}),
    ...(typeof d.stakes === "string" && d.stakes ? { stakes: d.stakes } : {}),
    ...(typeof d.rerollsLeft === "number" ? { rerollsLeft: d.rerollsLeft } : {}),
    ...(typeof d.rerollMax === "number" ? { rerollMax: d.rerollMax } : {}),
    ...(Array.isArray(d.adjustments) ? { adjustments: d.adjustments as RollAdjustmentView[] } : {}),
    ...(Array.isArray(d.attireTags) ? { attireTags: d.attireTags.map((t) => String(t)) } : {}),
  };
}

/** 修正项排版：「+6」「-4」带符号 */
export function signed(n: number): string {
  const v = Math.round(Number(n) || 0);
  return v > 0 ? `+${v}` : String(v);
}
