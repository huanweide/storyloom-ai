/**
 * scene-coherence.ts —— 时空一致性与多段赶路状态机（v3.88.0）
 *
 * 解决斯瑞实测抓到的三大穿帮：
 *   1. 正与「神君」对话时点地图去 10 万里外的「魔域」，下一句立刻瞬移到了；
 *   2. 正与「神君」对话时进暗牢调教自己再「推演进正文」，场景与在场人物完全错位；
 *   3. 当着大人物面瞬间完成私密自调教又无缝继续原对话，缺少「先离场 → 完成 → 再回来」的语义衔接。
 *
 * 纯函数，零 IO；由 game-engine / 地图 / 城镇沙盒共同调用。
 */
import type { TravelEstimate } from "./travel";

export interface JourneyState {
  from: string;
  to: string;
  /** 总共需要几段主回合才能抵达（近路 1、出城 2、远行 3） */
  totalLegs: number;
  /** 还剩几段（> 0 时绝不把 places.current 改成终点） */
  remainingLegs: number;
  /** 已经走过几段 */
  legIndex: number;
  /** 启程时身处谁的面前（用于提示告别与离开逻辑） */
  leftPeople: string[];
  startedRound: number;
  updatedRound: number;
  phrase: string;
  waypoint?: string;
}

export function normalizeJourney(raw: unknown): JourneyState | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const o = raw as Record<string, unknown>;
  const from = String(o.from || "").trim().slice(0, 60);
  const to = String(o.to || "").trim().slice(0, 60);
  const totalLegs = Math.max(1, Math.min(6, Math.trunc(Number(o.totalLegs) || 1)));
  const remainingLegs = Math.max(0, Math.min(totalLegs, Math.trunc(Number(o.remainingLegs) || 0)));
  if (!to || remainingLegs <= 0) return null;
  const leftPeople = Array.isArray(o.leftPeople)
    ? o.leftPeople.map((x) => String(x || "").trim()).filter(Boolean).slice(0, 8)
    : [];
  return {
    from,
    to,
    totalLegs,
    remainingLegs,
    legIndex: Math.max(0, totalLegs - remainingLegs),
    leftPeople,
    startedRound: Math.max(0, Math.trunc(Number(o.startedRound) || 0)),
    updatedRound: Math.max(0, Math.trunc(Number(o.updatedRound) || 0)),
    phrase: String(o.phrase || "").trim().slice(0, 120),
    ...(o.waypoint ? { waypoint: String(o.waypoint).trim().slice(0, 24) } : {}),
  };
}

/** 按距离估算出需要几段回合：近路 1（当轮到）、出城 2、远行/界域 3 */
export function requiredJourneyLegs(estimate: TravelEstimate): number {
  if (estimate.steps <= 0) return 0;
  if (estimate.far || estimate.steps >= 4) return 3;
  if (estimate.steps >= 3) return 2;
  return 1;
}

export interface JourneyStepResult {
  /** true = 本轮已真正抵达终点，可以改写 places.current = to */
  arrived: boolean;
  /** 若仍在途中，返回新的 JourneyState 存入 session.extensions.journey；抵达则为 null */
  nextJourney: JourneyState | null;
  /** 写进主引擎提示词的硬约束 */
  directive: string;
  /** 显示给玩家的简短进度行 */
  statusLine: string;
}

/**
 * 推进一次前往：
 *  - 若已有同目标的 journey，就往前迈一段；
 *  - 否则按 estimate 决定是立刻抵达（1 段）还是进入多段赶路（2–3 段）。
 */
export function advanceJourney(input: {
  estimate: TravelEstimate;
  existing: JourneyState | null;
  round: number;
  leftPeople?: string[];
}): JourneyStepResult {
  const { estimate, existing, round } = input;
  const to = String(estimate.to || "").trim();
  const from = String(estimate.from || "").trim();
  if (!to || estimate.steps <= 0) {
    return { arrived: true, nextJourney: null, directive: "", statusLine: "" };
  }

  // 继续赶同一段路
  if (existing && existing.to === to && existing.remainingLegs > 0) {
    const left = existing.remainingLegs - 1;
    if (left <= 0) {
      return {
        arrived: true,
        nextJourney: null,
        directive: `经过前几段赶路（${existing.from}→${to}），你本轮终于抵达「${to}」。写出踏入地界时的第一眼景象，不要再写还在半路。`,
        statusLine: `已抵达「${to}」`,
      };
    }
    const next: JourneyState = {
      ...existing,
      remainingLegs: left,
      legIndex: existing.totalLegs - left,
      updatedRound: round,
    };
    return {
      arrived: false,
      nextJourney: next,
      directive: `【赶路硬约束 · 严禁瞬移】你仍在前往「${to}」的途中（第 ${next.legIndex}/${next.totalLegs} 段，还剩 ${next.remainingLegs} 段）。本轮只能写途中见闻、赶路波折或休整，**严禁在本轮抵达「${to}」**，也不要把先前离场的 ${existing.leftPeople.join("、") || "他人"} 凭空写到身旁。`,
      statusLine: `前往「${to}」途中（第 ${next.legIndex}/${next.totalLegs} 段，还差 ${next.remainingLegs} 程）`,
    };
  }

  // 新出发
  const totalLegs = requiredJourneyLegs(estimate);
  const leftPeople = (input.leftPeople || []).map((x) => x.trim()).filter(Boolean).slice(0, 6);
  if (totalLegs <= 1) {
    const leaveHint = leftPeople.length ? `先简要交代与${leftPeople.join("、")}分开/告辞，再` : "";
    return {
      arrived: true,
      nextJourney: null,
      directive: estimate.steps >= 2
        ? `${leaveHint}穿过一段路（${estimate.phrase}），带一句路上见闻后抵达「${to}」。`
        : (leftPeople.length ? `你离开${leftPeople.join("、")}面前，移步至「${to}」。` : ""),
      statusLine: `移步至「${to}」`,
    };
  }

  // 多段远行：本轮只是「启程」，绝不瞬移抵达
  const remainingLegs = totalLegs - 1;
  const next: JourneyState = {
    from,
    to,
    totalLegs,
    remainingLegs,
    legIndex: 1,
    leftPeople,
    startedRound: round,
    updatedRound: round,
    phrase: estimate.phrase,
  };
  const byeClause = leftPeople.length
    ? `本轮先交代你如何与在场的${leftPeople.join("、")}作别/抽身（或趁机脱身），`
    : "本轮写你收拾行装正式启程，";
  return {
    arrived: false,
    nextJourney: next,
    directive: `【远行启程 · 严禁瞬移】从「${from || "此处"}」去「${to}」路途遥远（${estimate.phrase}），共需 ${totalLegs} 段行程，本轮为第 1 段（剩余 ${remainingLegs} 段）。${byeClause}并写出踏上旅途的最初一段，**绝不许在本轮就抵达「${to}」**！`,
    statusLine: `已启程前往「${to}」（第 1/${totalLegs} 段，还差 ${remainingLegs} 程）`,
  };
}

/** 城镇/暗牢 ↔ 主正文 场景衔接校验 */
export interface VenueCoherenceVerdict {
  /** 是否属于需先离开他人面前的私密/跨场行为 */
  requiresLeave: boolean;
  /** 若需先离开，提示玩家与 LLM 的语义过渡文案 */
  notice: string;
  /** 写进主引擎/封装推演的衔接前提 */
  transitionLine: string;
  /** 本次行动建议留在场内封装还是写入主正文 */
  recommendedMode: "capsule" | "main_turn";
}

export function checkVenueCoherence(input: {
  venue: "town" | "shop" | "blackmarket" | "arena" | "dungeon" | "market" | "street" | "spar";
  actionKind: "talk" | "trade" | "fight" | "self_private" | "other_dungeon" | "undress" | "travel";
  currentPlace: string;
  presentNpcs: string[];
  targetName?: string;
}): VenueCoherenceVerdict {
  const { venue, actionKind, currentPlace, presentNpcs, targetName } = input;
  const others = presentNpcs.filter((n) => n && n !== targetName);
  const hasOthers = others.length > 0;

  if (actionKind === "self_private" || actionKind === "other_dungeon" || (venue === "dungeon" && actionKind !== "travel")) {
    if (hasOthers) {
      return {
        requiresLeave: true,
        notice: `你当前在「${currentPlace || "主场景"}」，身旁还有 ${others.join("、")}。这里的操作会作为「离场 → 暗牢封装推演」记录，不会凭空当着他们的面瞬移完成。`,
        transitionLine: `先离开${others.join("、")}所在之「${currentPlace || "此处"}」，独身转入暗牢；完成后若回正文，需明确交代归来或仍在暗牢。`,
        recommendedMode: "capsule",
      };
    }
    return {
      requiresLeave: false,
      notice: "此刻身旁无外人，暗牢推演将封装保存在本场地，并蒸馏成一句话经历记入人物记忆。",
      transitionLine: "独处暗牢，按此刻真实姿态、束缚与痕迹推演。",
      recommendedMode: "capsule",
    };
  }

  if (actionKind === "undress" && hasOthers) {
    return {
      requiresLeave: true,
      notice: `身旁有 ${others.join("、")}，当众更衣/褪衣会被他们真实看到并记入反应。`,
      transitionLine: `若非刻意当众褪衣，请先转入私室或暗牢。`,
      recommendedMode: "capsule",
    };
  }

  if (venue === "arena" || venue === "shop" || venue === "blackmarket" || venue === "market" || venue === "town") {
    return {
      requiresLeave: false,
      notice: hasOthers
        ? `你在场内进行的交易、议价、竞技与对话将封装保存在本场地（不跳正文、不撑爆字数上限），收口后只回写一句话记忆胶囊。`
        : `场内交互将封装保存，收口后写入人物真实记忆。`,
      transitionLine: `当前处于城镇子场地「${venue}」，不打断主线进度。`,
      recommendedMode: "capsule",
    };
  }

  return {
    requiresLeave: false,
    notice: "",
    transitionLine: "",
    recommendedMode: "main_turn",
  };
}
