/**
 * v3.93.0 · 调教情欲计量：高潮 / 射精值、双方体力、寸止挑战、抚慰记录
 * v3.97.0 · 男性调教增强：乳首责 / 囊袋抚弄 / 前列腺按摩、寸止阶段事件与四阶进度、
 *            男性不应期、事后安抚照护记录（双方同步）
 *
 * 纯函数，零 LLM、确定性：
 *  - 每个角色（人物卡 trainingState）各自有 climaxGauge 0–100：男体叫「射精值」，女体叫「高潮值」；
 *    女性施加者自己也有高潮值 / 体力 / 生命值（写回施加者人物卡），不是只算目标。
 *  - 足交 / 手交 / 口交 / 骑乘位 / 素股 / 寸止撸动都会推高目标值；骑乘与自慰等也推高施加者值。
 *  - 值到 100（或旧按钮固定高潮）→ 结算高潮：值清零、高潮次数 +1、再扣体力；体力见底会昏倒。
 *  - 寸止挑战：四阶阈值 70 / 80 / 88 / 93；撸动推到 100 直接射（失败）；到线后喊停成功进入下一阶；
 *    停得太早不算成功、停在原阶。
 *  - 抚慰：降低双方高潮值并留下 sootheLog 记录；休息：双方回体力、自然醒转、生命值小回；
 *    强行唤醒：目标昏倒时可花 12 生命值唤起并回少量体力（由 training-buttons 结算）。
 */
import type { EdgeChallengeState, SootheLogEntry, TrainingState } from "./training-buttons";

export type EroticMeterGender = "female" | "male";

export interface EroticMeterMeta {
  targetGain: number;
  actorGain: number;
  /** 负数 = 扣体力 */
  targetStamina: number;
  actorStamina: number;
}

/** 各按钮对目标 / 施加者的高潮值与体力影响（v3.93）。 */
export const EROTIC_METER_META: Record<string, EroticMeterMeta> = {
  footjob: { targetGain: 24, actorGain: 8, targetStamina: -4, actorStamina: -5 },
  handjob: { targetGain: 28, actorGain: 8, targetStamina: -4, actorStamina: -4 },
  oral: { targetGain: 28, actorGain: 5, targetStamina: -4, actorStamina: -5 },
  deepthroat: { targetGain: 22, actorGain: 4, targetStamina: -5, actorStamina: -5 },
  titjob: { targetGain: 24, actorGain: 10, targetStamina: -4, actorStamina: -4 },
  cunnilingus: { targetGain: 36, actorGain: 6, targetStamina: -4, actorStamina: -4 },
  rimming: { targetGain: 16, actorGain: 4, targetStamina: -3, actorStamina: -3 },
  vaginal: { targetGain: 40, actorGain: 26, targetStamina: -9, actorStamina: -9 },
  anal: { targetGain: 32, actorGain: 10, targetStamina: -9, actorStamina: -8 },
  rape: { targetGain: 40, actorGain: 16, targetStamina: -12, actorStamina: -8 },
  voluntary_sex: { targetGain: 44, actorGain: 30, targetStamina: -8, actorStamina: -8 },
  anal_fisting: { targetGain: 45, actorGain: 10, targetStamina: -10, actorStamina: -8 },
  rape_anal: { targetGain: 38, actorGain: 10, targetStamina: -10, actorStamina: -8 },
  self_masturbation: { targetGain: 36, actorGain: 0, targetStamina: -4, actorStamina: 0 },
  cowgirl: { targetGain: 34, actorGain: 34, targetStamina: -8, actorStamina: -8 },
  intercrural: { targetGain: 30, actorGain: 14, targetStamina: -4, actorStamina: -5 },
  nipple_play: { targetGain: 16, actorGain: 5, targetStamina: -2, actorStamina: -2 },
  ball_massage: { targetGain: 22, actorGain: 6, targetStamina: -3, actorStamina: -3 },
  prostate_massage: { targetGain: 30, actorGain: 7, targetStamina: -7, actorStamina: -6 },
  edge_stroke: { targetGain: 0, actorGain: 5, targetStamina: -4, actorStamina: -3 },
  insert_plug: { targetGain: 10, actorGain: 0, targetStamina: -2, actorStamina: 0 },
  insert_beads: { targetGain: 0, actorGain: 0, targetStamina: -3, actorStamina: 0 },
  bead_push: { targetGain: 0, actorGain: 0, targetStamina: -3, actorStamina: 0 },
  bead_pull: { targetGain: 0, actorGain: 0, targetStamina: -4, actorStamina: 0 },
  insert_dildo: { targetGain: 12, actorGain: 0, targetStamina: -2, actorStamina: 0 },
};

export const EDGE_THRESHOLDS = [70, 80, 88, 93] as const;
export const EDGE_MAX_STAGE = EDGE_THRESHOLDS.length;
/** v3.97：四阶的节奏名字（试探 → 忍耐 → 临界 → 失控边缘） */
export const EDGE_STAGE_NAMES = ["试探", "忍耐", "临界", "失控边缘"] as const;
/** v3.97：男性高潮后的不应期长度（接下来的刺激回合）与刺激收益系数 */
export const MALE_REFRACTORY_ROUNDS = 2;
export const MALE_REFRACTORY_GAIN_FACTOR = 0.55;
export const FORCE_WAKE_HEALTH_COST = 12;
export const SOOTHE_GAUGE_DROP_TARGET = 24;
export const SOOTHE_GAUGE_DROP_ACTOR = 16;
/** v3.97：寸止撸动时的确定性阶段反应（按累计撸动次数轮换，不改数值、不改旧测试的增益公式） */
export const EDGE_STROKE_EVENTS = [
  { id: "abs_tight", line: "他的腰腹一下子绷得像弓弦，喉间溢出一声压不住的闷哼，膝盖不自觉并紧。", },
  { id: "leak", line: "他的前端渗出一小股清亮湿润，呼吸乱得不成句，指尖掐进掌心才没漏出更多。", },
  { id: "plead", line: "他哑着嗓子低声讨饶：「慢、慢一点……」可腰却诚实地往你掌心里送。", },
  { id: "scrotum", line: "他的囊袋明显收紧，马眼一阵阵翕动，呼吸又短又烫，眼看就要守不住。", },
] as const;
export function edgeStageName(stage: number): string {
  return EDGE_STAGE_NAMES[Math.max(0, Math.min(EDGE_MAX_STAGE - 1, Math.trunc(Number(stage) || 1) - 1))];
}
export function edgeEventLine(eventId: unknown): string {
  const id = String(eventId || "");
  const found = EDGE_STROKE_EVENTS.find((e) => e.id === id);
  return found ? found.line : "";
}

export function defaultEdgeChallenge(): EdgeChallengeState {
  return {
    active: false, stage: 1, threshold: EDGE_THRESHOLDS[0], strokes: 0, successes: 0, failures: 0, completions: 0,
    lastOutcome: "none", totalStrokes: 0, bestStage: 1, lastEvent: "none",
  };
}

export function normalizeEdgeChallenge(raw: unknown): EdgeChallengeState {
  const o = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const stageRaw = Math.trunc(Number(o.stage) || 1);
  const stage = Math.max(1, Math.min(EDGE_MAX_STAGE, stageRaw));
  const outcome = String(o.lastOutcome || "none");
  const lastOutcome: EdgeChallengeState["lastOutcome"] =
    ["none", "held", "early", "failed", "completed", "aborted"].includes(outcome) ? outcome as EdgeChallengeState["lastOutcome"] : "none";
  const strokes = Math.max(0, Math.trunc(Number(o.strokes) || 0));
  const bestStage = Math.max(1, Math.min(EDGE_MAX_STAGE, Math.trunc(Number(o.bestStage) || stage)));
  return {
    active: Boolean(o.active),
    stage,
    threshold: EDGE_THRESHOLDS[stage - 1],
    strokes,
    successes: Math.max(0, Math.trunc(Number(o.successes) || 0)),
    failures: Math.max(0, Math.trunc(Number(o.failures) || 0)),
    completions: Math.max(0, Math.trunc(Number(o.completions) || 0)),
    lastOutcome,
    totalStrokes: Math.max(strokes, Math.trunc(Number(o.totalStrokes) || 0)),
    bestStage,
    lastEvent: String(o.lastEvent || "none").slice(0, 24),
  };
}

export function normalizeSootheLog(raw: unknown): SootheLogEntry[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((x) => x && typeof x === "object")
    .map((x) => {
      const o = x as Record<string, unknown>;
      return {
        round: Math.max(0, Math.trunc(Number(o.round) || 0)),
        actor: String(o.actor ?? "").slice(0, 24),
        target: String(o.target ?? "").slice(0, 24),
        before: clampMeter(o.before),
        after: clampMeter(o.after),
        note: String(o.note ?? "").slice(0, 80),
        ...(typeof o.at === "string" && o.at ? { at: o.at.slice(0, 32) } : {}),
      };
    })
    .filter((x) => x.note)
    .slice(-16);
}

function clampMeter(n: unknown): number {
  const v = Number(n);
  if (!Number.isFinite(v)) return 0;
  return Math.max(0, Math.min(100, Math.round(v)));
}

function clamp100(n: unknown, fb = 0): number {
  const v = Number(n);
  if (!Number.isFinite(v)) return fb;
  return Math.max(0, Math.min(100, Math.round(v)));
}

function cloneState(st: TrainingState): TrainingState {
  return {
    ...st,
    resistance: st.resistance,
    rules: [...(st.rules || [])],
    customRules: [...(st.customRules || [])],
    skills: { ...(st.skills || {}) },
    chatLog: [...(st.chatLog || [])],
    climaxGauge: clampMeter(st.climaxGauge),
    health: clamp100(st.health, 100),
    climaxCount: Math.max(0, Math.trunc(Number(st.climaxCount) || 0)),
    forceWakeCount: Math.max(0, Math.trunc(Number(st.forceWakeCount) || 0)),
    refractoryRounds: Math.max(0, Math.min(5, Math.trunc(Number(st.refractoryRounds) || 0))),
    edge: normalizeEdgeChallenge(st.edge),
    sootheLog: normalizeSootheLog(st.sootheLog),
  };
}

export function eroticGaugeLabel(gender: unknown): "射精值" | "高潮值" {
  return String(gender ?? "").toLowerCase() === "male" || String(gender ?? "").includes("男") ? "射精值" : "高潮值";
}

export interface EroticMeterInput {
  targetState: TrainingState;
  /** 非自调且路由传了施加者人物卡状态时才会更新施加者；自调或旧单测未传则只算目标 */
  actorState?: TrainingState;
  actor: string;
  target: string;
  round: number;
  nowIso?: string;
  buttonId: string;
  isSelf: boolean;
  actorGender: EroticMeterGender;
  targetGender: EroticMeterGender;
  /** 旧动作 switch 里固定的高潮（如 cunnilingus / vaginal 必高潮）；给 false 时由值到 100 触发 */
  baseTargetClimax?: boolean;
  /**
   * v3.103 节奏层（地牢路由显式启用；旧调用不传 = 1，行为原样）：
   * 目标高潮值增益系数（男体耐性 / 女体系数 / 同招习惯化递减都在 training-pacing.ts 里算好传进来）
   */
  gainScale?: number;
  /** v3.103 节奏层：为 true 时不再「必高潮」，必须把高潮值推到 100 才结算 */
  suppressBaseClimax?: boolean;
}

export interface EroticMeterResult {
  targetState: TrainingState;
  actorState?: TrainingState;
  targetClimax: boolean;
  actorClimax: boolean;
  targetFainted: boolean;
  actorFainted: boolean;
  targetDeltas: string[];
  actorDeltas: string[];
  extraReply: string;
}

/** 把一次动作的高潮值、体力、高潮结算、寸止 / 抚慰 / 休息更新写进状态副本。 */
export function applyEroticMeters(input: EroticMeterInput): EroticMeterResult {
  const t = cloneState(input.targetState);
  const separateActor = !input.isSelf && !!input.actorState;
  const a = separateActor && input.actorState ? cloneState(input.actorState) : undefined;
  const actorName = input.actor;
  const targetName = input.target;
  const tLabel = eroticGaugeLabel(input.targetGender);
  const aLabel = eroticGaugeLabel(input.actorGender);
  const targetDeltas: string[] = [];
  const actorDeltas: string[] = [];
  let targetClimax = false;
  let actorClimax = false;
  let extraReply = "";
  const id = input.buttonId;

  if (id === "rest") {
    const wasT = t.fainted;
    const hadTRef = t.refractoryRounds > 0;
    t.stamina = clamp100(t.stamina + (wasT ? 34 : 18));
    t.fainted = false;
    t.health = clamp100(t.health + 4);
    t.mood = clamp100(t.mood + 2);
    t.refractoryRounds = 0;
    targetDeltas.push(`体力+${wasT ? 34 : 18}`, "生命值+4");
    if (hadTRef) targetDeltas.push("不应期解除");
    if (a) {
      const wasA = a.fainted;
      const hadARef = a.refractoryRounds > 0;
      a.stamina = clamp100(a.stamina + (wasA ? 30 : 20));
      a.fainted = false;
      a.health = clamp100(a.health + 4);
      a.mood = clamp100(a.mood + 2);
      a.refractoryRounds = 0;
      actorDeltas.push(`你的体力+${wasA ? 30 : 20}`, "生命值+4");
      if (hadARef) actorDeltas.push("你的不应期解除");
    }
    return { targetState: t, actorState: a, targetClimax: false, actorClimax: false, targetFainted: false, actorFainted: false, targetDeltas, actorDeltas, extraReply };
  }

  if (id === "soothe") {
    const beforeT = t.climaxGauge;
    const afterT = clampMeter(beforeT - SOOTHE_GAUGE_DROP_TARGET);
    t.climaxGauge = afterT;
    t.mood = clamp100(t.mood + 4);
    t.stamina = clamp100(t.stamina + 2);
    t.sootheLog = [
      ...t.sootheLog,
      {
        round: Math.max(0, Math.trunc(Number(input.round) || 0)),
        actor: actorName,
        target: targetName,
        before: beforeT,
        after: afterT,
        note: `${actorName}抚慰${targetName}：${tLabel} ${beforeT}→${afterT}`,
        ...(input.nowIso ? { at: input.nowIso } : {}),
      },
    ].slice(-16);
    targetDeltas.push(`${tLabel}${afterT - beforeT}`, "心境+4", "体力+2");
    let aPart = "";
    if (a) {
      const beforeA = a.climaxGauge;
      const afterA = clampMeter(beforeA - SOOTHE_GAUGE_DROP_ACTOR);
      a.climaxGauge = afterA;
      a.mood = clamp100(a.mood + 2);
      a.stamina = clamp100(a.stamina + 2);
      a.sootheLog = [
        ...a.sootheLog,
        {
          round: Math.max(0, Math.trunc(Number(input.round) || 0)),
          actor: actorName,
          target: targetName,
          before: beforeA,
          after: afterA,
          note: `${actorName}抚慰${targetName}后，自己的${aLabel} ${beforeA}→${afterA}`,
          ...(input.nowIso ? { at: input.nowIso } : {}),
        },
      ].slice(-16);
      actorDeltas.push(`你的${aLabel}${afterA - beforeA}`, "心境+2", "体力+2");
      aPart = `，你的${aLabel} ${beforeA}→${afterA}`;
    }
    extraReply = `你放缓动作，把${targetName}从边缘安抚下来：${tLabel} ${beforeT}→${afterT}${aPart}。这次抚慰已记入记录（累计 ${t.sootheLog.length} 条）。`;
    return { targetState: t, actorState: a, targetClimax: false, actorClimax: false, targetFainted: false, actorFainted: false, targetDeltas, actorDeltas, extraReply };
  }

  // v3.97 事后安抚 · 清理：双方回气、男性不应期清零，留照护记录 ─────────
  if (id === "aftercare") {
    const round = Math.max(0, Math.trunc(Number(input.round) || 0));
    const atPart = input.nowIso ? { at: input.nowIso } : {};
    const hadTRef = t.refractoryRounds > 0;
    t.refractoryRounds = 0;
    t.stamina = clamp100(t.stamina + 14);
    t.health = clamp100(t.health + 6);
    t.mood = clamp100(t.mood + 6);
    t.hygiene = clamp100(t.hygiene + 6);
    t.sootheLog = [
      ...t.sootheLog,
      {
        round, actor: actorName, target: targetName,
        before: t.climaxGauge, after: t.climaxGauge,
        note: `${actorName}事后照护${targetName}：擦汗喂水、温言安抚（${tLabel}${t.climaxGauge}）`,
        ...atPart,
      },
    ].slice(-16);
    targetDeltas.push("体力+14", "生命值+6", "心境+6", "卫生+6");
    if (hadTRef) targetDeltas.push("不应期解除");
    let aPart = "";
    if (a) {
      const hadARef = a.refractoryRounds > 0;
      a.refractoryRounds = 0;
      a.stamina = clamp100(a.stamina + 12);
      a.health = clamp100(a.health + 4);
      a.mood = clamp100(a.mood + 4);
      a.hygiene = clamp100(a.hygiene + 6);
      a.sootheLog = [
        ...a.sootheLog,
        {
          round, actor: actorName, target: targetName,
          before: a.climaxGauge, after: a.climaxGauge,
          note: `${actorName}事后安抚${targetName}后，自己也缓过劲来（${aLabel}${a.climaxGauge}）`,
          ...atPart,
        },
      ].slice(-16);
      actorDeltas.push("你的体力+12", "生命值+4", "心境+4", "卫生+6");
      if (hadARef) actorDeltas.push("你的不应期解除");
      aPart = `，你自己也缓过劲来（你的${aLabel} ${a.climaxGauge}/100）`;
    }
    extraReply = `事后照护：你替${targetName}擦净汗湿、喂了温水，温言搂着等那阵余韵慢慢退下去，房间里只剩平稳下来的呼吸声${aPart}。这次照护已记入记录（累计 ${t.sootheLog.length} 条）。`;
    return { targetState: t, actorState: a, targetClimax: false, actorClimax: false, targetFainted: false, actorFainted: false, targetDeltas, actorDeltas, extraReply };
  }

  // 寸止挑战 ────────────────────────────────────────────────
  if (id === "edge_start") {
    const keep = normalizeEdgeChallenge(t.edge);
    t.edge = {
      active: true, stage: 1, threshold: EDGE_THRESHOLDS[0], strokes: 0,
      successes: keep.successes, failures: keep.failures, completions: keep.completions, lastOutcome: "none",
      totalStrokes: keep.totalStrokes, bestStage: Math.max(1, keep.bestStage), lastEvent: "started",
    };
    extraReply = `寸止挑战开始（第 1/${EDGE_MAX_STAGE} 阶·${EDGE_STAGE_NAMES[0]}）：把${targetName}的${tLabel}撸到 ${EDGE_THRESHOLDS[0]}~99 之间，再点「喊停寸止」；一旦推到 100 就会忍不住射出来，挑战直接失败。当前${tLabel} ${t.climaxGauge}/100。`;
    return { targetState: t, actorState: a, targetClimax: false, actorClimax: false, targetFainted: false, actorFainted: false, targetDeltas, actorDeltas, extraReply };
  }

  // v3.97：主动中止挑战——不算失败、不掉阶，保留当前进度与射精值
  if (id === "edge_abort") {
    const e = normalizeEdgeChallenge(t.edge);
    if (!e.active) {
      extraReply = "眼下没有进行中的寸止挑战，不需要中止。";
      return { targetState: t, actorState: a, targetClimax: false, actorClimax: false, targetFainted: false, actorFainted: false, targetDeltas, actorDeltas, extraReply };
    }
    const heldStage = e.stage;
    e.active = false;
    e.lastOutcome = "aborted";
    e.lastEvent = "aborted";
    e.bestStage = Math.max(e.bestStage, heldStage);
    t.edge = e;
    extraReply = `你松开了手，中止本轮寸止挑战：${targetName}的${tLabel}停在 ${t.climaxGauge}/100，没有记作失败、也没有掉阶（当前第 ${heldStage}/${EDGE_MAX_STAGE} 阶·${edgeStageName(heldStage)}）。想继续时可以重新点「寸止挑战 · 开始」。`;
    targetDeltas.push("寸止挑战中止（不算失败）");
    return { targetState: t, actorState: a, targetClimax: false, actorClimax: false, targetFainted: false, actorFainted: false, targetDeltas, actorDeltas, extraReply };
  }

  if (id === "edge_stroke" || id === "edge_hold") {
    const meta = EROTIC_METER_META[id];
    const e = normalizeEdgeChallenge(t.edge);
    if (id === "edge_stroke") {
      e.strokes += 1;
      e.totalStrokes += 1;
      const jitter = Math.abs((Math.trunc(input.round) * 7 + e.strokes * 3 + actorName.length) % 5);
      const gain = 20 + (e.stage - 1) * 2 + jitter; // 20..32，越高阶越快
      const before = t.climaxGauge;
      const g = clampMeter(before + gain);
      t.climaxGauge = g;
      targetDeltas.push(`${tLabel}${g - before >= 0 ? "+" : ""}${g - before}`);
      if (g >= 100) {
        targetClimax = true;
        e.failures += 1;
        e.active = false;
        e.lastOutcome = "failed";
        e.lastEvent = "failed";
        extraReply = `寸止失败——${actorName}没来得及收手，${targetName}的${tLabel}冲到 100，腰一挺直接射了出来（挑战中断，累计失败 ${e.failures} 次）。`;
      } else {
        e.lastOutcome = "none";
        if (g >= e.threshold) {
          e.lastEvent = "edge";
          extraReply = `寸止线 ${e.threshold} 已到！${targetName}的${tLabel} ${g}/100：他腰腹绷得发紧，呼吸发颤，正卡在临界边上——再撸一下就会射。现在点「喊停寸止」。`;
        } else if (g >= e.threshold - 15) {
          e.lastEvent = "almost";
          extraReply = `${tLabel} ${g}/100：${actorName}掌心的热度让${targetName}呼吸明显粗重，小腹开始忍不住往前顶……快到寸止线 ${e.threshold} 了。`;
        } else {
          const ev = EDGE_STROKE_EVENTS[(e.totalStrokes - 1) % EDGE_STROKE_EVENTS.length];
          e.lastEvent = ev.id;
          extraReply = `${tLabel} ${g}/100：${actorName}一下一下撸动着，${targetName}喉结滚动、手指攥紧，身体渐渐热起来……（第 ${e.stage}/${EDGE_MAX_STAGE} 阶·${edgeStageName(e.stage)}，需推到 ${e.threshold} 以上再喊停）${ev.line}`;
        }
      }
    } else {
      // edge_hold
      const g = t.climaxGauge;
      if (g >= e.threshold) {
        e.successes += 1;
        e.bestStage = Math.max(e.bestStage, e.stage);
        t.mood = clamp100(t.mood + 2);
        t.dependency = clamp100(t.dependency + 2);
        if (e.stage >= EDGE_MAX_STAGE) {
          e.completions += 1;
          e.active = false;
          e.lastOutcome = "completed";
          e.lastEvent = "completed";
          t.climaxGauge = clampMeter(g - 18);
          extraReply = `寸止挑战完成！第 ${EDGE_MAX_STAGE} 阶也守住了：${actorName}在 ${g}/100 收手，${targetName}硬生生忍住没射（${tLabel}回落到 ${t.climaxGauge}/100）。累计成功 ${e.successes} 次、完成 ${e.completions} 次。`;
          targetDeltas.push("寸止完成", "依赖+2", "心境+2");
        } else {
          e.stage += 1;
          e.threshold = EDGE_THRESHOLDS[e.stage - 1];
          e.lastOutcome = "held";
          e.lastEvent = "held";
          e.bestStage = Math.max(e.bestStage, e.stage);
          t.climaxGauge = clampMeter(g - 12);
          extraReply = `寸止成功！在 ${g}/100 及时收手，${targetName}咬着牙把那股劲憋了回去（${tLabel}回落到 ${t.climaxGauge}/100）。挑战进入第 ${e.stage}/${EDGE_MAX_STAGE} 阶·${edgeStageName(e.stage)}，新寸止线 ${e.threshold}。`;
          targetDeltas.push("寸止成功", "依赖+2", "心境+2");
        }
      } else {
        e.lastOutcome = "early";
        e.lastEvent = "early";
        t.climaxGauge = clampMeter(g - 6);
        extraReply = `停得太早：${targetName}的${tLabel}才 ${g}/100，还没摸到寸止线 ${e.threshold}，这一下不算成功（回落到 ${t.climaxGauge}/100，仍在第 ${e.stage}/${EDGE_MAX_STAGE} 阶）。${actorName}松了手，${targetName}只能喘着气看你。`;
      }
    }
    t.edge = e;
    // 施加者参与撸动：自己的值也会涨
    if (a) {
      const beforeA = a.climaxGauge;
      const ag = clampMeter(beforeA + (meta?.actorGain || 0));
      a.climaxGauge = ag;
      actorDeltas.push(`你的${aLabel}${ag - beforeA >= 0 ? "+" : ""}${ag - beforeA}`);
      if (ag >= 100 && !actorClimax) {
        actorClimax = true;
        a.climaxCount += 1;
        a.climaxGauge = 0;
        a.stamina = clamp100(a.stamina + (meta?.actorStamina || 0) - 10);
        actorDeltas.push("你高潮了", "高潮次数+1");
        extraReply += ` 你在掌控节奏的间隙也被逼到了顶（${aLabel} 100，累计高潮 ${a.climaxCount} 次）。`;
      } else {
        a.stamina = clamp100(a.stamina + (meta?.actorStamina || 0));
      }
      if (a.stamina <= 5 && !a.fainted) { a.fainted = true; extraReply += ` 你也脱力昏了过去。`; }
    }
    t.stamina = clamp100(t.stamina + (meta?.targetStamina || 0));
    let targetFainted = false;
    if (targetClimax) {
      t.climaxCount += 1;
      t.climaxGauge = 0;
      t.stamina = clamp100(t.stamina - 8);
      targetDeltas.push("高潮次数+1");
      if (input.targetGender === "male") {
        t.refractoryRounds = MALE_REFRACTORY_ROUNDS;
        targetDeltas.push(`进入不应期（${MALE_REFRACTORY_ROUNDS} 次刺激）`);
      }
      if (t.edge.active) { t.edge = { ...t.edge, active: false, lastOutcome: "failed", lastEvent: "failed", failures: t.edge.failures + 1 }; }
    }
    if (t.stamina <= 5 && !t.fainted) { t.fainted = true; targetFainted = true; }
    return {
      targetState: t, actorState: a, targetClimax, actorClimax,
      targetFainted, actorFainted: Boolean(a?.fainted), targetDeltas, actorDeltas, extraReply,
    };
  }

  const meta = EROTIC_METER_META[id];
  if (!meta) {
    return { targetState: t, actorState: a, targetClimax: Boolean(input.baseTargetClimax && !input.isSelf && !input.suppressBaseClimax), actorClimax: false, targetFainted: false, actorFainted: false, targetDeltas, actorDeltas, extraReply };
  }

  // 通用情欲刺激动作 ──────────────────────────────────────
  const maleTarget = input.targetGender === "male";
  const inRefractory = maleTarget && t.refractoryRounds > 0;
  // v3.103 节奏层：gainScale 只缩放目标的基础增益（不应期 0.55 系数照旧叠乘）；不传时 scale=1 与原式一致
  const rawScale = Number(input.gainScale);
  const gainScale = Number.isFinite(rawScale) && rawScale > 0 ? Math.max(0.1, Math.min(1, rawScale)) : 1;
  const scaledGain = meta.targetGain > 0 ? Math.max(1, Math.round(meta.targetGain * gainScale)) : meta.targetGain;
  const effectiveGain = inRefractory
    ? Math.max(1, Math.round(scaledGain * MALE_REFRACTORY_GAIN_FACTOR))
    : scaledGain;
  const beforeT = t.climaxGauge;
  const g = clampMeter(beforeT + effectiveGain);
  t.climaxGauge = g;
  if (g !== beforeT) targetDeltas.push(`${tLabel}${g - beforeT >= 0 ? "+" : ""}${g - beforeT}`);
  if (inRefractory) extraReply += ` ${targetName}还在高潮后的不应期里，身体格外敏感又使不上劲，这次只顶上 ${effectiveGain} 点${tLabel}（不应期还剩 ${t.refractoryRounds} 次刺激；休息或事后安抚可让它退去）。`;
  if ((input.baseTargetClimax && !input.suppressBaseClimax) || g >= 100) targetClimax = true;
  t.stamina = clamp100(t.stamina + meta.targetStamina);
  if (targetClimax) {
    t.climaxCount += 1;
    t.climaxGauge = 0;
    t.stamina = clamp100(t.stamina - 8);
    targetDeltas.push("高潮次数+1", "体力-8");
    if (maleTarget) {
      t.refractoryRounds = MALE_REFRACTORY_ROUNDS;
      targetDeltas.push(`进入不应期（${MALE_REFRACTORY_ROUNDS} 次刺激）`);
    }
    if (t.edge.active) {
      t.edge = { ...t.edge, active: false, lastOutcome: "failed", lastEvent: "failed", failures: t.edge.failures + 1 };
    }
    extraReply += input.isSelf
      ? ` 你${tLabel}到顶，${input.targetGender === "male" ? "射了出来" : "高潮了"}（累计 ${t.climaxCount} 次，体力透支了一截）。`
      : ` ${targetName}${tLabel}到顶，${input.targetGender === "male" ? "射了出来" : "高潮了"}（累计 ${t.climaxCount} 次）。`;
  } else if (inRefractory) {
    t.refractoryRounds = Math.max(0, t.refractoryRounds - 1);
  } else if (t.edge.active) {
    // 其他刺激不直接中断寸止，但到线会提示
    if (t.climaxGauge >= t.edge.threshold) extraReply += ` 现在${targetName}${tLabel} ${t.climaxGauge}/100 已到寸止线，马上喊停！`;
  }

  if (a) {
    const beforeA = a.climaxGauge;
    const ag = clampMeter(beforeA + meta.actorGain);
    a.climaxGauge = ag;
    if (ag !== beforeA) actorDeltas.push(`你的${aLabel}${ag - beforeA >= 0 ? "+" : ""}${ag - beforeA}`);
    a.stamina = clamp100(a.stamina + meta.actorStamina);
    if (ag >= 100) {
      actorClimax = true;
      a.climaxCount += 1;
      a.climaxGauge = 0;
      a.stamina = clamp100(a.stamina - 10);
      actorDeltas.push("你高潮了", "高潮次数+1", "体力-10");
      extraReply += ` 你自己也被带到了顶（${aLabel} 100，累计高潮 ${a.climaxCount} 次，体力-10）。`;
      if (input.actorGender === "male") a.refractoryRounds = MALE_REFRACTORY_ROUNDS;
    }
  }
  if (t.stamina <= 5 && !t.fainted) {
    t.fainted = true;
    targetDeltas.push("体力见底昏倒");
  }
  let actorFainted = false;
  if (a && a.stamina <= 5 && !a.fainted) {
    a.fainted = true;
    actorFainted = true;
    actorDeltas.push("体力见底昏倒");
    extraReply += ` 你也体力耗尽，眼前一黑昏了过去。`;
  }
  // 状态摘要，给玩家明确看到双方数值
  if (!targetClimax && extraReply === "") {
    extraReply = ` （${targetName}${tLabel} ${t.climaxGauge}/100${a ? ` · 你的${aLabel} ${a.climaxGauge}/100` : ""}）`;
  } else if (!targetClimax && extraReply && a) {
    extraReply += ` （${targetName}${tLabel} ${t.climaxGauge}/100 · 你的${aLabel} ${a.climaxGauge}/100）`;
  }
  return {
    targetState: t, actorState: a, targetClimax, actorClimax,
    targetFainted: t.fainted && t.stamina <= 5, actorFainted, targetDeltas, actorDeltas, extraReply,
  };
}
