/**
 * 城镇传音 · 两名 NPC 之间缓慢建立信任（D）
 *
 * 判据（来自分工单 D）：
 *   ① 一次只处理一个方向；from/toward 是当事人认知中的身份（可为蒙面代号），
 *      不做身份合并、不推断反向关系。
 *   ② 单纯时间流逝、买菜、重复寒暄不会自动恋爱；无联系证据不凭空开始传音。
 *   ③ 可靠行为可提升信任，即使吸引力不变；吸引必须已有多次不同、有意义、
 *      双方自愿且相合的交流，不能因有恩自动产生。
 *   ④ 一次递增有上限；背叛降低信任、提高戒心；拒绝接触不继续骚扰。
 *   ⑤ 有序事件：tick 旧于 seenThrough 不补算，同 tick 按 seenAtTick 去重，
 *      归并后保留最近 6 条有分量的证据 ID；没有有效事件不逐日遍历所有人对。
 *
 * 纯规则模块：只建议是否愿意主动来往，不生成正文、不主动发消息；数值不发前端。
 */
export type Bond = {
  from: string;
  toward: string;
  familiarity: number;
  trust: number;
  attraction: number;
  caution: number;
  evidence: string[];
  seenThrough: number;
  seenAtTick: string[];
  lastReply?: number;
};

export type Beat = {
  id: string;
  tick: number;
  kind: "routine" | "answered" | "keptPromise" | "confided" | "protected" | "ignored" | "betrayed" | "corrected";
  meaningful: boolean;
  voluntary: boolean;
  compatible: boolean;
  canContact: boolean;
  addressed: boolean;
};

/** 以下阈值与增量均为可调初值（0–100 口径），整合方可统一调整 */
export const MAX_STEP = 6;                       // 单次某维度最大绝对变化
export const EVIDENCE_KEEP = 6;                  // 保留最近有分量证据 ID 数
export const ATTRACTION_MIN_DISTINCT = 3;        // 至少 3 条不同有分量交流才算「多次」
export const ATTRACTION_MIN_FAMILIARITY = 10;    // 吸引所需熟悉度
export const ATTRACTION_MIN_TRUST = 10;          // 吸引所需信任
export const CONFIDE_MIN_TRUST = 50;             // 愿意吐露的最低信任
export const CONFIDE_MIN_FAMILIARITY = 35;       // 愿意吐露的最低熟悉度
export const REACH_OUT_MIN_FAMILIARITY = 12;     // 主动搭话的最低熟悉度
export const WITHDRAW_CAUTION = 6;               // 一次背叛即退开（戒心达到此值）
export const REPLY_WINDOW = 3;                   // 最近几 tick 内对方有回应则倾向回话

function clamp100(v: number): number {
  if (!Number.isFinite(v)) return 0;
  return Math.max(0, Math.min(100, Math.round(v)));
}

function delta(base: number, d: number): number {
  return clamp100(base + Math.max(-MAX_STEP, Math.min(MAX_STEP, d)));
}

function clean(v: unknown): string {
  return typeof v === "string" ? v.trim() : "";
}

/** 空关系（单方向），供整合方初始化 */
export function emptyBond(from: string, toward: string): Bond {
  return {
    from: clean(from),
    toward: clean(toward),
    familiarity: 0,
    trust: 0,
    attraction: 0,
    caution: 0,
    evidence: [],
    seenThrough: 0,
    seenAtTick: [],
  };
}

/** 有分量的证据：有意义且非纯日常，或明确的承诺/交心/相助/背叛/纠错 */
function weightyEvidence(b: Beat): boolean {
  if (b.kind === "betrayed" || b.kind === "keptPromise" || b.kind === "corrected") return true;
  return b.meaningful && b.kind !== "routine";
}

/** 单方向推进一次关系。输入只读，返回新对象。 */
export function advanceBond(old: Bond, beat: Beat): Bond {
  if (!old || typeof old !== "object") return old;
  if (!beat || typeof beat !== "object") return { ...old };
  const id = clean(beat.id);
  const tick = Number.isSafeInteger(beat.tick) && beat.tick >= 0 ? beat.tick : -1;
  if (!id || tick < 0) return { ...old };

  // 有序事件：旧于 seenThrough 不补算；同 tick 已见过的 id 去重
  if (tick < old.seenThrough) return { ...old };
  if (tick === old.seenThrough && old.seenAtTick.includes(id)) return { ...old };

  const seenThrough = tick;
  const seenAtTick = tick === old.seenThrough ? [...old.seenAtTick, id] : [id];

  // 无联系资格或未被指向：只登记已处理，不推进任何维度（不逐日遍历、不骚扰）
  if (!beat.canContact || !beat.addressed) {
    return { ...old, seenThrough, seenAtTick };
  }

  let familiarity = old.familiarity;
  let trust = old.trust;
  let attraction = old.attraction;
  let caution = old.caution;

  if (beat.kind === "routine") {
    // 买菜、重复寒暄只增加极少量熟悉度，绝不增长信任或吸引
    familiarity = delta(familiarity, beat.meaningful ? 1 : 0);
  } else if (beat.kind === "betrayed") {
    trust = delta(trust, -MAX_STEP);
    caution = delta(caution, MAX_STEP);
    familiarity = delta(familiarity, 1);
  } else if (beat.kind === "ignored") {
    trust = delta(trust, -2);
    caution = delta(caution, 2);
  } else if (beat.kind === "corrected") {
    caution = delta(caution, 2);
  } else {
    // answered / keptPromise / confided / protected
    const mutual = beat.voluntary && beat.compatible;
    familiarity = delta(familiarity, beat.meaningful ? 3 : 1);

    // 可靠行为提信任，即使吸引力不变
    if (beat.kind === "keptPromise" || beat.kind === "protected") {
      trust = delta(trust, mutual ? MAX_STEP : 2);
      caution = delta(caution, mutual ? -2 : 0);
    } else if (beat.kind === "confided") {
      trust = delta(trust, mutual && beat.meaningful ? 4 : 1);
    } else if (beat.kind === "answered") {
      trust = delta(trust, mutual && beat.meaningful ? 2 : 0);
    }

    // 吸引：多次不同、有意义、双方自愿且相合的交流才有可能；有恩不自动产生
    const priorDistinct = new Set(old.evidence).size;
    const qualifies =
      beat.meaningful &&
      mutual &&
      beat.addressed &&
      familiarity >= ATTRACTION_MIN_FAMILIARITY &&
      trust >= ATTRACTION_MIN_TRUST &&
      (priorDistinct >= ATTRACTION_MIN_DISTINCT ||
        (weightyEvidence(beat) && priorDistinct + 1 >= ATTRACTION_MIN_DISTINCT));
    if (qualifies) attraction = delta(attraction, 2);
  }

  // 归并保留最近 6 条有分量且去重的证据 ID；和解/纠错不抹掉旧证据
  let evidence = [...old.evidence];
  if (weightyEvidence(beat) && !evidence.includes(id)) {
    evidence.push(id);
    if (evidence.length > EVIDENCE_KEEP) evidence = evidence.slice(-EVIDENCE_KEEP);
  }

  const next: Bond = {
    ...old,
    familiarity,
    trust,
    attraction,
    caution,
    evidence,
    seenThrough,
    seenAtTick,
  };
  if (beat.kind === "answered" || beat.kind === "confided" || beat.kind === "keptPromise") {
    next.lastReply = tick;
  }
  return next;
}

/**
 * 只建议是否愿意主动来往（单方向）：不生成正文、不主动发消息。
 * 无联系资格 → none；戒心过高 → withdraw；否则按最近回应/吐露/熟悉度给建议。
 */
export function nextBondIntent(
  bond: Bond,
  canContact: boolean,
  tick: number,
): "none" | "reply" | "reachOut" | "confide" | "withdraw" {
  if (!bond || !canContact) return "none";
  if (bond.caution >= WITHDRAW_CAUTION) return "withdraw";
  const now = Number.isSafeInteger(tick) && tick >= 0 ? tick : 0;
  if (bond.lastReply !== undefined && now >= bond.lastReply && now - bond.lastReply <= REPLY_WINDOW) {
    return "reply";
  }
  if (bond.trust >= CONFIDE_MIN_TRUST && bond.familiarity >= CONFIDE_MIN_FAMILIARITY) {
    return "confide";
  }
  if (bond.familiarity >= REACH_OUT_MIN_FAMILIARITY && bond.trust > 0) {
    return "reachOut";
  }
  return "none";
}
