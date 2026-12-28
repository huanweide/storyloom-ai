/**
 * v3.91.0 · 调教后的身体事件（确定性、零 LLM）
 *
 * · 体力见底 → 昏倒（fainted），必须洗浴休整后才能继续；
 * · 插入式性交/强迫/自愿性交在高潮后可能被内射（creampie）；
 * · 被内射后有一定概率受孕，且要再过 4–6 轮才会显脉（长期才知道）；
 * · v3.92：只有「非自调、施加者为男、目标为女」才可能内射/受孕；自己调教自己绝不内射自己；
 *   男体与女施主调教女目标都不会有精液进入，但仍保留高潮、体力与昏倒的生理结算；
 * · 显脉时返回 pregnancyNotice（只提示「有了身孕」），未显脉前绝不提前泄漏。
 */
import type { TrainingState } from "./training-buttons";
import { canInseminate, resolveActorGender, resolveTargetGender, trainingPronoun } from "./training-gender";

export type PhysiologyState = Pick<
  TrainingState,
  "stamina" | "hygiene" | "fainted" | "creampieCount" | "lastCreampieRound" | "pregnancy"
>;

export interface PhysiologyResult {
  state: TrainingState;
  /** 本次动作是否让她刚刚昏倒 */
  fainted: boolean;
  /** 本次是否被内射 */
  creampie: boolean;
  /** 本轮才显出的喜脉提示（未显脉前不出现） */
  pregnancyNotice?: string;
}

const INTERNAL_ACTS = new Set(["vaginal", "rape", "voluntary_sex","cowgirl"]);

/** 稳定伪随机 0~1：同一角色/轮次/动作得到相同结果，便于回放与测试 */
export function roll01(seed: string): number {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i += 1) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) / 4294967296;
}

export function applyPhysiology(
  state: TrainingState,
  opts: {
    round: number;
    actionId: string;
    climax: boolean;
    released?:boolean;
    confirmedInside?:boolean;
    partner?:string;
    target: string;
    /** v3.92：未传时按历史默认（施加者男 / 目标女 / 非自调）兼容旧用例；地牢路由永远传真实性别与 isSelf */
    actorGender?: unknown;
    targetGender?: unknown;
    isSelf?: boolean;
  },
): PhysiologyResult {
  const s: TrainingState = {
    ...state,
    customRules: [...(state.customRules || [])],
    chatLog: [...(state.chatLog || [])],
  };
  const round = Math.max(0, Math.trunc(Number(opts.round) || 0));
  const actorGender = resolveActorGender(opts.actorGender);
  const targetGender = resolveTargetGender(opts.targetGender);
  const isSelf = Boolean(opts.isSelf);
  const canSeed = canInseminate({ isSelf, actorGender, targetGender });
  const who = isSelf ? "你" : trainingPronoun(targetGender);
  let fainted = false;
  let creampie = false;
  let pregnancyNotice: string | undefined;

  // 既有受孕：到显脉轮次才确认
  if (s.pregnancy && !s.pregnancy.confirmed && round >= s.pregnancy.revealRound) {
    s.pregnancy = { ...s.pregnancy, confirmed: true, confirmedRound: round };
    pregnancyNotice = `……近来${who}闻不得荤腥，晨起总干呕。请过脉才知——是有了身孕（第 ${round} 轮显脉）。`;
  }

  // 内射：插入式高潮里约七成；自己调教自己 / 非男施主 / 男体一律不进入此分支
  if (canSeed && (opts.confirmedInside || INTERNAL_ACTS.has(opts.actionId)) && (opts.released??opts.climax)) {
    const hit = opts.confirmedInside || roll01(`${opts.target}|${round}|${opts.actionId}|creampie|${s.creampieCount || 0}`) < 0.72;
    if (hit) {
      creampie = true;
      s.creampieCount = Math.max(0, Math.trunc(Number(s.creampieCount) || 0)) + 1;
      s.lastCreampieRound = round;
      s.creampieHistory=[...(s.creampieHistory??[]),{round,partner:(opts.partner??"").slice(0,80),action:opts.actionId}].slice(-12);
      s.hygiene = Math.max(0, s.hygiene - 3);
      if (!s.pregnancy) {
        const conceive = roll01(`${opts.target}|${round}|${opts.actionId}|conceive|${s.creampieCount}`) < 0.18;
        if (conceive) {
          const delay = 4 + Math.floor(roll01(`${opts.target}|${round}|conceive-delay`) * 3);
          s.pregnancy = { conceivedRound: round, revealRound: round + delay, confirmed: false };
        }
      }
    }
  }

  // 昏倒：体力见底；必须洗浴休整（bath）才能醒
  if (s.stamina <= 5 && !s.fainted) {
    s.fainted = true;
    fainted = true;
  }
  return { state: s, fainted, creampie, ...(pregnancyNotice ? { pregnancyNotice } : {}) };
}

/** 当前孕期是否已显脉（UI 只显示 confirmed 的） */
export function pregnancyVisible(state: TrainingState, round: number): boolean {
  return Boolean(state.pregnancy?.confirmed || (state.pregnancy && round >= state.pregnancy.revealRound));
}
