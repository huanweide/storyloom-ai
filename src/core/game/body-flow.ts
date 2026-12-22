/**
 * body-flow.ts —— 身体流：把「修炼 / 双修 / 纵欲」落到可感的身体状态上
 *
 * 为什么需要这个模块（用户 2026-12-19 点名"增加身体流"）：
 *   人物卡已有 hp（气血）/ spirit（灵力）/ injury / mood，但缺一个
 *   **情动轴**。修仙题材里"身体"不只是血条：欲念会焚身、乱神智；
 *   双修是气机互惠——成了灵力增长、气血有耗，败了徒耗气血。
 *   没有这一轴，双修按钮就只是换个说法的"聊天"，毫无实体感。
 *
 * 设计原则（与 attribute-layers.ts 同源）：
 *   1. **一个字段都不进数据库表**：状态挂在既有的 characterSheets 里
 *      （status 是自由 Json），靠 normalize 兜底缺省值，老档自动获得。
 *   2. **纯函数**：apply* 返回新 status，不 mutate；可测、可回放。
 *   3. **不参与判定**：身体流只描述"结果落在身体上的样子"。
 *      双修成不成的裁决权仍在尝试律——正文落笔写了才算数。
 *   4. **说人话的回执**：每次结算给一行"身体变化"文本，界面直接显示
 *      （获得感）；不暴露内部字段名。
 */

export interface BodyFlowStatus {
  hp?: number;
  spirit?: number;
  injury?: string;
  mood?: string;
  location?: string;
  /** 情动之火 0~100：双修/暧昧升温则涨，得泄则退；焚身时行事会失稳 */
  desire?: number;
}

/** 一次身体结算的结果：新状态 + 给玩家看的回执行 */
export interface BodyFlowResult {
  status: BodyFlowStatus;
  lines: string[];
}

/** 兜底：desire 未记录时当 0（老档无此键） */
export function normalizeDesire(status: BodyFlowStatus | undefined | null): number {
  const d = status?.desire;
  return typeof d === "number" && Number.isFinite(d) ? Math.max(0, Math.min(100, d)) : 0;
}

function clamp(n: number, lo: number, hi: number): number {
  if (!Number.isFinite(n)) return lo;
  return Math.max(lo, Math.min(hi, n));
}

/**
 * 情动警示（给 UI 与提示词用）：欲念越高，行事越失准。
 * ≥70 焚身 / ≥40 心猿未定 / 其余平静。
 */
export function desireWarning(desire: number): string | undefined {
  const d = clamp(desire, 0, 100);
  if (d >= 70) return "欲念焚身——此刻行任何需要脑子的事都要吃亏";
  if (d >= 40) return "心猿未定——注意别被情绪牵着走";
  return undefined;
}

/**
 * 双修结算：一次灵肉交融对身体的三轴影响。
 *
 *   success —— 气机相融：灵力大涨，气血有耗，欲念得泄
 *   cost    —— 勉强功成：小有裨益，气血耗得更多
 *   fail    —— 气机相冲：徒耗气血，欲念反涨
 *
 * 数值刻意温和：修仙游戏里双修是可持续玩法，不该一次把人抽干。
 */
export function applyDualRound(
  prev: BodyFlowStatus | null | undefined,
  outcome: "success" | "cost" | "fail",
): BodyFlowResult {
  const base = prev && typeof prev === "object" ? prev : {};
  const hp = clamp(typeof base.hp === "number" ? base.hp : 100, 0, 999);
  const spirit = clamp(typeof base.spirit === "number" ? base.spirit : 100, 0, 999);
  const desire = normalizeDesire(base);

  let nHp = hp;
  let nSpirit = spirit;
  let nDesire = desire;

  if (outcome === "success") {
    nHp = clamp(hp - 5, 0, 999);
    nSpirit = clamp(spirit + 8, 0, 999);
    nDesire = clamp(desire - 40, 0, 100); // 得泄
  } else if (outcome === "cost") {
    nHp = clamp(hp - 8, 0, 999);
    nSpirit = clamp(spirit + 3, 0, 999);
    nDesire = clamp(desire - 15, 0, 100);
  } else {
    nHp = clamp(hp - 10, 0, 999);
    nSpirit = clamp(spirit - 2, 0, 999);
    nDesire = clamp(desire + 10, 0, 100); // 越不成越躁
  }

  const status: BodyFlowStatus = {
    ...base,
    hp: nHp,
    spirit: nSpirit,
    desire: nDesire,
  };

  const lines: string[] = [];
  if (nHp !== hp) lines.push(`气血 ${hp}→${nHp}`);
  if (nSpirit !== spirit) lines.push(`灵力 ${spirit}→${nSpirit}`);
  lines.push(nDesire < desire ? "欲念得泄" : nDesire > desire ? "欲念反涨" : "欲念如常");

  return { status, lines };
}

/**
 * 压抑 / 暗生的情动（非双修的日常变化）：暧昧场景累计，超过阈值焚身。
 * 供未来扩展（聊天升温等）调用；本文件内置双修结算。
 */
export function applyStirring(
  prev: BodyFlowStatus | null | undefined,
  amount: number,
): BodyFlowResult {
  const base = prev && typeof prev === "object" ? prev : {};
  const desire = normalizeDesire(base);
  const nDesire = clamp(desire + Math.trunc(amount || 0), 0, 100);
  const status: BodyFlowStatus = { ...base, desire: nDesire };
  const lines: string[] = [];
  if (nDesire !== desire) lines.push(`欲念 ${desire}→${nDesire}`);
  return { status, lines };
}

/** 提示词用的一行身体状态（注入 worldNow 或人物契约），空状态返回空串 */
export function bodyStateLine(status: BodyFlowStatus | null | undefined): string {
  if (!status || typeof status !== "object") return "";
  const parts: string[] = [];
  if (typeof status.hp === "number") parts.push(`气血${status.hp}`);
  if (typeof status.spirit === "number") parts.push(`灵力${status.spirit}`);
  const desire = normalizeDesire(status);
  if (desire > 0) parts.push(`欲念${desire}`);
  if (parts.length === 0) return "";
  return `【身体状态】${parts.join(" / ")}`;
}