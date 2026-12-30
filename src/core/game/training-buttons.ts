/**
 * training-buttons.ts —— 确定性调教层（v3.89.0）
 *
 * 斯瑞定调：
 *   「调教系统本身不需要自由输入，它就是一套固定按钮、固定回应、固定数值变化的确定性系统。
 *     LLM 不参与按钮判定和结算——按钮按下去，效果是写死的；
 *     LLM 的位置退回到地牢之外的主叙事流，根据这些世界记忆写外界回声。」
 *
 * 涵盖：
 *   1. 扩展调教状态（pride / taming / spoiling / despair / resistance / dependency / mood / hygiene / health / work / branded / rules / skills / exhibitionism）；
 *   2. 惩罚强度 vs 敏感阈值判定（无效反降 Fear + Spoiling↑；过度 Despair↑；适当 Pride↓ + Taming↑；鞭刑阈值 0 必有效）；
 *   3. 固定技能链（抚慰链 / 口交链深喉前置 / 插入链负向协同 / 羞辱露出链）；
 *   4. 规则平衡（<3 娇惯+2/轮，>6 自尊-1/轮；情境违约）；
 *   5. 露出癖质变判定（exhibitionism: "active"）。
 */

import { EXTRA_TRAINING_BUTTONS, applyExtraTrainingButton } from "./training-fixed-extra";
import { applyPhysiology } from "./training-physiology";
import { DISCIPLINE_BUTTONS, isDisciplineAction, settleDiscipline } from "./dungeon-discipline";
import { adaptTrainingText, resolveActorGender, resolveTargetGender, trainingButtonLock, trainingPronoun } from "./training-gender";
import { normalizeInterrogationState, type InterrogationState } from "./dungeon-interrogation";
import { normalizePacing, planPacing, type PacingState } from "./training-pacing";
import {
  applyEroticMeters, defaultEdgeChallenge, normalizeEdgeChallenge, normalizeSootheLog, FORCE_WAKE_HEALTH_COST,
} from "./training-erotic";

export type SkillKey =
  | "footjob"
  | "handjob"
  | "oral"
  | "deepthroat"
  | "cunnilingus"
  | "vaginal"
  | "anal"
  | "masturbation"
  | "humiliation"
  | "exhibitionism";

export const SKILL_LABEL: Record<SkillKey, string> = {
  footjob: "足交",
  handjob: "手交",
  oral: "口交",
  deepthroat: "深喉",
  cunnilingus: "舔阴",
  vaginal: "性交",
  anal: "肛交",
  masturbation: "自慰",
  humiliation: "羞辱",
  exhibitionism: "露出",
};

export type WorkId = "spin" | "copy" | "serve" | "alchemy" | "idle";
export const WORK_DEFS: ReadonlyArray<{ id: WorkId; label: string; output: string; note: string }> = Object.freeze([
  { id: "spin", label: "纺线", output: "灵线×2", note: "抵抗>60 时减半磨洋工" },
  { id: "copy", label: "抄经", output: "经卷×1", note: "识字者稳定产出" },
  { id: "serve", label: "侍奉", output: "心境+2", note: "需要依赖≥30" },
  { id: "alchemy", label: "炼药", output: "丹药×0.5", note: "需略懂药理" },
  { id: "idle", label: "闲置", output: "无产出", note: "抵抗每回合 -1，但可能胡思乱想" },
]);

export type RuleId =
  | "no_masturbation"
  | "no_orgasm"
  | "hygiene"
  | "silence"
  | "humility"
  | "must_work"
  | "no_toilet";

export const RULE_DEFS: ReadonlyArray<{ id: RuleId; label: string; breach: string }> = Object.freeze([
  { id: "no_masturbation", label: "不许自慰", breach: "违约：驯服-3、自尊+2" },
  { id: "no_orgasm", label: "禁止高潮", breach: "违约：驯服-5、自尊+3、畏惧+2（高潮瞬间判定）" },
  { id: "hygiene", label: "必须保持卫生", breach: "违约：驯服-2、卫生下降" },
  { id: "silence", label: "必须沉默", breach: "违约：驯服-3、自尊+2" },
  { id: "humility", label: "必须谦卑", breach: "违约：自尊+2、娇惯+2" },
  { id: "must_work", label: "每天必须工作", breach: "违约：产出-50%" },
  { id: "no_toilet", label: "严控私密起居", breach: "违约：驯服-3、畏惧+2" },
]);

export type TrainingTab = "talk" | "sex" | "punish" | "reward" | "rules" | "spec";

export interface ChatLogEntry {
  round: number;
  at: string;
  role: "user" | "her";
  text: string;
  deltas?: string[];
}

export interface PregnancyState {
  /** 受孕轮次（暗中记下，不向玩家提前泄漏） */
  conceivedRound: number;
  /** 显脉轮次：到了这轮才确认有孕 */
  revealRound: number;
  confirmed: boolean;
  confirmedRound?: number;
}

export interface EdgeChallengeState {
  active: boolean;
  /** 1–4 阶 */
  stage: number;
  /** 当前阶的寸止线（射精值 ≥ 该值时可成功喊停，冲到 100 则失败射精） */
  threshold: number;
  /** 当前挑战累计撸动次数 */
  strokes: number;
  /** 历史成功守住的阶数 */
  successes: number;
  failures: number;
  completions: number;
  lastOutcome: "none" | "held" | "early" | "failed" | "completed" | "aborted";
  /** v3.97：历次挑战累计撸动次数（跨轮保留，看节奏与熟练度） */
  totalStrokes: number;
  /** v3.97：历史到达过的最高阶（1–4） */
  bestStage: number;
  /** v3.97：最近触发的寸止阶段事件 id（reaction/edge/failed/held/completed/aborted） */
  lastEvent: string;
}

export interface SootheLogEntry {
  round: number;
  actor: string;
  target: string;
  before: number;
  after: number;
  note: string;
  at?: string;
}

export interface TrainingState {
  /** 0–100 确定性调教轴 */
  resistance: number;
  dependency: number;
  pride: number;
  fear: number;
  taming: number;
  spoiling: number;
  despair: number;
  mood: number;
  stamina: number;
  hygiene: number;
  /** 连续被过度惩罚次数（≥3 触发麻木） */
  heavyStreak: number;
  /** 是否陷入麻木 */
  numb: boolean;
  /** 上次鼓励轮次（连续每天使用失效） */
  lastEncourageRound: number;
  /** 训诫剩余有效次数 */
  chastiseLeft: number;
  /** 热铁烙印（黑市/商店合法出售奴隶前置） */
  branded: boolean;
  brandedAt?: string;
  /** 分配工作 */
  work: WorkId;
  /** 持续生效规则 */
  rules: RuleId[];
  /** 技能熟练度 0–100（映射到 E/D-/D/C-/C/B/A/S） */
  skills: Partial<Record<SkillKey, number>>;
  /** 露出癖状态 */
  exhibitionism: "none" | "budding" | "active";
  /** 性格特质提示（固定回应读取） */
  trait: string;
  /** v3.91：玩家自定义的规矩（1–24 字，最多 8 条），与固定规则一起计入规则数平衡 */
  customRules: string[];
  /** v3.91：体力见底昏倒；只有洗浴休整才能醒来 */
  fainted: boolean;
  /** v3.91：累计被内射次数 / 最近一次轮次 */
  creampieCount: number;
  lastCreampieRound?: number;
  creampieHistory?: {round:number;partner:string;action:string}[];
  /** v3.91：受孕（未显脉前 UI 不显示） */
  pregnancy?: PregnancyState;
  /** v3.91：自由聊天推演的本轮投入与历史 */
  chatRound: number;
  chatSpent: number;
  chatLog: ChatLogEntry[];
  /** v3.93：高潮值 / 射精值 0–100（男体叫射精值，女体叫高潮值） */
  climaxGauge: number;
  /** v3.93：生命值 0–100（强行唤醒会扣；休息小幅回复） */
  health: number;
  /** v3.93：累计高潮 / 射精次数 */
  climaxCount: number;
  /** v3.93：强行唤醒累计次数 */
  forceWakeCount: number;
  /** v3.93：寸止挑战状态（男体向） */
  edge: EdgeChallengeState;
  /** v3.93：抚慰记录（降低高潮值也留痕） */
  sootheLog: SootheLogEntry[];
  /** v3.97：男性高潮后的不应期（剩余受冷落的刺激次数；此期间刺激收益降低，休息/事后安抚清零） */
  refractoryRounds: number;
  /** v3.96：当前体感痛感 0–100（拉珠多节塞入/拔出等累加；随开发度与堕落值升高而减痛） */
  pain?: number;
  /** v3.103：审讯情报层（LLM 问话得到的口供；真假与收益在查证时由 LLM 裁定并真实过账） */
  interrogation?: InterrogationState;
  /** v3.103：节奏层（上一招 / 同轮连用次数；只在路由显式启用 paceMode 时更新） */
  pacing?: PacingState;
}

export function clamp100(n: unknown, fb = 0): number {
  const v = Number(n);
  if (!Number.isFinite(v)) return fb;
  return Math.max(0, Math.min(100, Math.round(v)));
}

export function gradeOfSkill(val: number): string {
  const v = clamp100(val, 0);
  if (v <= 0) return "-";
  if (v < 15) return "E";
  if (v < 28) return "D-";
  if (v < 42) return "D";
  if (v < 56) return "C-";
  if (v < 70) return "C";
  if (v < 84) return "B";
  if (v < 94) return "A";
  return "S";
}

export function normalizeTrainingState(raw: unknown, seedAxes?: { fear?: number; affection?: number; trust?: number }): TrainingState {
  const o = (raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {}) as Record<string, unknown>;
  const rulesRaw = Array.isArray(o.rules) ? o.rules : ["no_masturbation", "hygiene", "no_orgasm"];
  const validRules = new Set(RULE_DEFS.map((r) => r.id));
  const rules = Array.from(new Set(rulesRaw.map((x) => String(x)).filter((x): x is RuleId => validRules.has(x as RuleId))));
  const customRules = Array.from(new Set(
    (Array.isArray(o.customRules) ? o.customRules : [])
      .map((x) => String(x ?? "").trim().slice(0, 24))
      .filter(Boolean),
  )).slice(0, 8);
  const pregRaw = o.pregnancy && typeof o.pregnancy === "object" ? (o.pregnancy as Record<string, unknown>) : null;
  const pregnancy: PregnancyState | undefined = pregRaw
    ? {
      conceivedRound: Math.max(0, Math.trunc(Number(pregRaw.conceivedRound) || 0)),
      revealRound: Math.max(1, Math.trunc(Number(pregRaw.revealRound) || 1)),
      confirmed: Boolean(pregRaw.confirmed),
      ...(pregRaw.confirmedRound != null ? { confirmedRound: Math.max(0, Math.trunc(Number(pregRaw.confirmedRound) || 0)) } : {}),
    }
    : undefined;
  const chatLog: ChatLogEntry[] = (Array.isArray(o.chatLog) ? o.chatLog : [])
    .filter((x) => x && typeof x === "object")
    .map((x) => {
      const c = x as Record<string, unknown>;
      return {
        round: Math.max(0, Math.trunc(Number(c.round) || 0)),
        at: String(c.at ?? "").slice(0, 32),
        role: c.role === "user" ? "user" as const : "her" as const,
        text: String(c.text ?? "").slice(0, 400),
        ...(Array.isArray(c.deltas) ? { deltas: c.deltas.map((d) => String(d)).slice(0, 8) } : {}),
      };
    })
    .filter((x) => x.text)
    .slice(-24);
  const skillsIn = (o.skills && typeof o.skills === "object" ? o.skills : {}) as Record<string, unknown>;
  const skills: Partial<Record<SkillKey, number>> = {};
  for (const k of Object.keys(SKILL_LABEL) as SkillKey[]) {
    if (skillsIn[k] != null) skills[k] = clamp100(skillsIn[k], 0);
  }
  const workIn = String(o.work || "spin");
  const work: WorkId = WORK_DEFS.some((w) => w.id === workIn) ? (workIn as WorkId) : "spin";
  const exh = String(o.exhibitionism || "none");
  return {
    resistance: clamp100(o.resistance, 55),
    dependency: clamp100(o.dependency, Math.round((seedAxes?.affection ?? 10) * 0.4)),
    pride: clamp100(o.pride, 58),
    fear: clamp100(o.fear, seedAxes?.fear ?? 25),
    taming: clamp100(o.taming, Math.round((seedAxes?.trust ?? 15) * 0.5)),
    spoiling: clamp100(o.spoiling, 8),
    despair: clamp100(o.despair, 8),
    mood: clamp100(o.mood, 50),
    stamina: clamp100(o.stamina, 80),
    hygiene: clamp100(o.hygiene, 65),
    heavyStreak: Math.max(0, Math.trunc(Number(o.heavyStreak) || 0)),
    numb: Boolean(o.numb),
    lastEncourageRound: Math.max(0, Math.trunc(Number(o.lastEncourageRound) || 0)),
    chastiseLeft: o.chastiseLeft == null ? 5 : Math.max(0, Math.trunc(Number(o.chastiseLeft) || 0)),
    branded: Boolean(o.branded),
    ...(typeof o.brandedAt === "string" ? { brandedAt: o.brandedAt } : {}),
    work,
    rules,
    skills,
    exhibitionism: exh === "active" || exh === "budding" ? exh : "none",
    trait: String(o.trait || "畏水好甜").slice(0, 24),
    customRules,
    fainted: Boolean(o.fainted),
    creampieCount: Math.max(0, Math.trunc(Number(o.creampieCount) || 0)),
    ...(Array.isArray(o.creampieHistory)?{creampieHistory:o.creampieHistory.slice(-12).flatMap(v=>{
      if(!v || typeof v!=="object" || !Number.isSafeInteger(v.round)||v.round<0 ||typeof v.partner!=="string"||typeof v.action!=="string")return [];
      return [{round:v.round,partner:v.partner.slice(0,80),action:v.action.slice(0,32)}];
    })}:{}),
    ...(o.lastCreampieRound != null ? { lastCreampieRound: Math.max(0, Math.trunc(Number(o.lastCreampieRound) || 0)) } : {}),
    ...(pregnancy ? { pregnancy } : {}),
    chatRound: Math.max(0, Math.trunc(Number(o.chatRound) || 0)),
    chatSpent: Math.max(0, Math.min(100, Math.trunc(Number(o.chatSpent) || 0))),
    chatLog,
    climaxGauge: clamp100(o.climaxGauge, 0),
    health: clamp100(o.health, 100),
    climaxCount: Math.max(0, Math.trunc(Number(o.climaxCount) || 0)),
    forceWakeCount: Math.max(0, Math.trunc(Number(o.forceWakeCount) || 0)),
    refractoryRounds: Math.max(0, Math.min(5, Math.trunc(Number(o.refractoryRounds) || 0))),
    edge: normalizeEdgeChallenge(o.edge),
    sootheLog: normalizeSootheLog(o.sootheLog),
    ...(o.pain != null ? { pain: clamp100(o.pain, 0) } : {}),
    interrogation: normalizeInterrogationState(o.interrogation),
    pacing: normalizePacing(o.pacing),
  };
}

/** 惩罚敏感阈值（fear 越高她越习惯，普通训斥越容易低于阈值而无效） */
export function punishThresholdOf(st: TrainingState): number {
  return Math.max(15, Math.min(75, Math.round(st.fear * 0.65 + st.pride * 0.25)));
}

export interface TrainingButtonDef {
  id: string;
  tab: TrainingTab;
  label: string;
  hint: string;
  danger?: boolean;
  /** 是否需要特定道具（来自玩家背包/黑市已购） */
  requireItem?: string;
  /** 是否需要足够恐惧/驯服 */
  minTaming?: number;
  /** 惩罚等级（用于阈值比较；whip 等设 ignoreThreshold=true） */
  punishLevel?: number;
  ignoreThreshold?: boolean;
  /** 3D 反应动画信号 */
  pulse?: "none" | "climax" | "hit" | "shiver" | "spank" | "whip";
}

export const TRAINING_BUTTONS: ReadonlyArray<TrainingButtonDef> = Object.freeze([
  // 对话与影响
  { id: "talk", tab: "talk", label: "交谈", hint: "按服从度固定回应，不改数值" },
  { id: "ask_complaint", tab: "talk", label: "询问不满", hint: "读取特质，告诉你她最怕什么" },
  { id: "ask_demand", tab: "talk", label: "询问要求", hint: "读取特质，告诉你她最想要什么" },
  { id: "ask_mood", tab: "talk", label: "询问心情", hint: "读出当前心情与卫生/体力原因" },
  { id: "threaten", tab: "talk", label: "威胁", hint: "Fear↑ 抵抗↓", pulse: "shiver" },
  { id: "nose_hit", tab: "talk", label: "挫其锐气", hint: "Pride↓（固定效果）", pulse: "hit" },
  { id: "encourage", tab: "talk", label: "鼓励", hint: "不耗钱/AP，Mood↑；连续同轮失效" },
  { id: "chastise", tab: "talk", label: "训诫", hint: "娇惯≥10 激活，Spoiling↓（次数有限）" },

  // 性技能链
  { id: "footjob", tab: "sex", label: "抚慰链 · 足交", hint: "低门槛非插入，协同涨手交/足交、Desire/Trust↑", pulse: "climax" },
  { id: "deepthroat", tab: "sex", label: "口交链 · 深喉", hint: "前置门槛：打开口交链，Pride↓", pulse: "shiver" },
  { id: "oral", tab: "sex", label: "口交链 · 口交", hint: "无孕风险，深喉≥15 效率翻倍", pulse: "climax" },
  { id: "cunnilingus", tab: "sex", label: "口交链 · 舔阴", hint: "偏依赖/好感路线，不推高畏惧", pulse: "climax" },
  { id: "vaginal", tab: "sex", label: "插入链 · 性交", hint: "基础插入，注意负向协同", pulse: "climax" },
  { id: "anal", tab: "sex", label: "插入链 · 肛交", hint: "高服从进阶，无孕风险", pulse: "climax" },
  { id: "rape", tab: "sex", label: "强迫执行", danger: true, hint: "低服从可用；Pride↓↓ Despair↑↑", pulse: "hit" },
  { id: "voluntary_sex", tab: "sex", label: "自愿性交（天堂之夜）", hint: "需依赖≥25；大幅改善心情减绝望", pulse: "climax" },
  // v3.93：女施主调教男体——骑乘位、素股、寸止挑战（足交/手交在基础与补充表里已有）
  { id: "cowgirl", tab: "sex", label: "骑乘位 · 女上", hint: "女施主跨坐男体腰上起伏：男体射精值与你的高潮值一起涨，双方都耗体力；可能被内射", pulse: "climax" },
  { id: "intercrural", tab: "sex", label: "素股 · 腿根摩擦", hint: "女施主并拢腿根夹住摩擦，不插入、无受孕风险；男体射精值上涨", pulse: "climax" },
  { id: "nipple_play", tab: "sex", label: "乳首责 · 揉捏", hint: "女施主用指腹与唇舌碾弄他的乳首：射精值缓涨、心境与依赖↑；只对男体开放", pulse: "shiver" },
  { id: "ball_massage", tab: "sex", label: "囊袋抚弄 · 揉捻", hint: "女施主托住囊袋与根部揉捻：射精值↑、他呼吸发紧；只对男体开放", pulse: "climax" },
  { id: "prostate_massage", tab: "sex", label: "前列腺按摩 · 后庭", hint: "女施主从后穴按揉前列腺：射精值大幅上涨、前端渗出前液；只对男体开放", pulse: "climax" },
  { id: "edge_start", tab: "sex", label: "寸止挑战 · 开始", hint: "男体专属双人游戏：四阶寸止线 70 / 80 / 88 / 93；到线喊停，冲到 100 就射、挑战失败", pulse: "none" },
  { id: "edge_stroke", tab: "sex", label: "寸止挑战 · 撸动刺激", hint: "一下下推高男体射精值；越接近 100 反应越明显；到线后立刻喊停，再撸就射出来", pulse: "climax" },
  { id: "edge_hold", tab: "sex", label: "寸止挑战 · 喊停寸止", hint: "射精值 ≥ 当前寸止线则成功守回、进入下一阶；低于线是停太早，不算成功", pulse: "none" },
  { id: "edge_abort", tab: "sex", label: "寸止挑战 · 中止", hint: "主动收手放弃本轮：不算失败、不掉阶，也不清零射精值；可重新点开始", pulse: "none" },

  // 惩罚菜单（严格对照敏感阈值）
  ...DISCIPLINE_BUTTONS,
  { id: "scold", tab: "punish", label: "严厉训斥", hint: "强度 15；低于敏感阈值无效反降 Fear！", punishLevel: 15 },
  { id: "flog", tab: "punish", label: "鞭刑", danger: true, hint: "等级 5/阈值 0 必有效；重复效果稳，留鞭痕", punishLevel: 50, ignoreThreshold: true, pulse: "whip" },
  { id: "heavy_flog", tab: "punish", label: "重鞭（需皮鞭）", danger: true, requireItem: "皮鞭", hint: "需在黑市购入「皮鞭」；高效率压 Pride", punishLevel: 65, ignoreThreshold: true, pulse: "whip" },
  { id: "naked_walk", tab: "punish", label: "裸体游街", danger: true, hint: "Pride↓↓ 露出↑；公开目击写入世界传播！", punishLevel: 45, ignoreThreshold: true, pulse: "shiver" },
  { id: "forced_witness", tab: "punish", label: "强制观看处刑", danger: true, hint: "立即 +2 级驯服（+24 Taming），畏惧大涨", punishLevel: 70, ignoreThreshold: true, pulse: "shiver" },

  // 奖励菜单
  { id: "gift_sweet", tab: "reward", label: "赠甜食/礼物", hint: "依赖↑ Mood↑ 娇惯微涨" },
  { id: "bath", tab: "reward", label: "洗浴整理", hint: "卫生回满、Mood↑、体力恢复" },
  { id: "soothe", tab: "reward", label: "抚慰 · 降温", hint: "放慢动作安抚：降低对方和自己的高潮/射精值、略回体力心境，并留下抚慰记录", pulse: "none" },
  { id: "aftercare", tab: "reward", label: "事后安抚 · 清理", hint: "事后擦汗喂水、温言安抚：双方体力与生命值回升、男性不应期清零，并留一条照护记录", pulse: "none" },
  { id: "rest", tab: "reward", label: "休息", hint: "双方一起歇一会儿：恢复体力，昏倒会自然醒转，生命值小幅回升", pulse: "none" },
  { id: "date_out", tab: "reward", label: "带出门散心", hint: "依赖↑↑ 娇惯↑（公共场合触发目击）" },

  // 特殊：烙印 / 露出训练
  { id: "brand", tab: "spec", label: "热铁烙印（出售前置）", danger: true, hint: "打上烙印后可在黑市/商店/拍卖场合法出售", pulse: "hit" },
  { id: "exh_train", tab: "spec", label: "露出训练", hint: "前置羞辱≥25 时加速，达标后质变 exhibitionism=active", pulse: "shiver" },
  { id: "humiliate_train", tab: "spec", label: "羞辱训练", hint: "直接压低 Pride 并打开露出前置链", pulse: "shiver" },
  { id: "force_wake", tab: "spec", label: "强行唤醒", danger: true, hint: "目标昏倒时可用：生命值-12 换少量体力立刻再续，留下记录；生命值太低不能再用", pulse: "shiver" },
  // v3.90.0 补充确定性按钮（舔肛/肛拳交/强迫肛交/手交/乳交/自慰/塞入取出，全部零 LLM）
  ...EXTRA_TRAINING_BUTTONS,
]);

export interface TrainingOutcome {
  ok: boolean;
  error?: string;
  state: TrainingState;
  fixedReply: string;
  deltas: string[];
  /** 是否触发高潮外显动画（若禁高潮规则生效则同时触发违约） */
  climax: boolean;
  pulse: "none" | "climax" | "hit" | "shiver" | "spank" | "whip";
  /** 公开目击事件（写入 npcEvents + 传播） */
  publicEvent?: string;
  /** 留痕名称（同步写 attire.marks） */
  markLabel?: string;
  /** v3.90.0：确定性塞入体内物（同步写 attire.insertables，供此身栏/主正文/推演读取） */
  insertablePatch?: Array<{ name: string; where: "rear" | "front" | "mouth" }>;
  /** v3.90.0：一次取出全部体内物 */
  removeInsertables?: boolean;
  /** 规则违约提示 */
  ruleBreach?: string;
  /** v3.91：体力见底昏倒（本次或当前） */
  fainted?: boolean;
  /** v3.91：本次被内射 */
  creampie?: boolean;
  /** v3.91：显脉提示（仅当轮孕期才确认） */
  pregnancyNotice?: string;
  /** v3.93：非自调时施加者（玩家/女性）自己的最新状态（高潮值、体力、生命值、高潮次数等） */
  actorState?: TrainingState;
  /** v3.93：本次施加者自己是否被推到高潮 */
  actorClimax?: boolean;
  /** v3.93：本次施加者是否体力见底昏倒 */
  actorFainted?: boolean;
  /** v3.93：施加者侧的数值变化文本（供 UI 展示） */
  actorDeltas?: string[];
  /** v3.96：写入目标 worldStats.corruption 的增量（拉珠多节开发等） */
  corruptionDelta?: number;
  /** v3.96：单独移除体内某件物品（如拉珠拔到 0 节） */
  removeInsertableItem?: { name: string; where: "rear" | "front" | "mouth" };
  /** 封装记忆胶囊一句话 */
  capsuleLine: string;
}

/** 执行一次确定性调教按钮（纯函数，1ms 完成，不调 LLM） */
export function applyTrainingButton(input: {
  deferFinish?:boolean;
  disciplineIndex?:number;
  state: TrainingState;
  buttonId: string;
  actor: string;
  target: string;
  round: number;
  ownedItems?: string[];
  nowIso?: string;
  /** v3.92：真实人物卡性别；未传按历史默认（目标女 / 施加者男）；isSelf 未传时 actor===target 视为自调 */
  actorGender?: unknown;
  targetGender?: unknown;
  isSelf?: boolean;
  /** v3.93：非自调时施加者人物卡的 trainingState（用于双方高潮值/体力/生命值同步） */
  actorState?: TrainingState;
  /** v3.96：拉珠当前在体内节数（0..5）与目标堕落值（0..100） */
  currentBeadDepth?: number;
  corruption?: number;
  /** v3.103：节奏层开关（地牢路由固定传 true；旧单测不传 → 数值行为与旧版完全一致） */
  paceMode?: boolean;
}): TrainingOutcome {
  const { buttonId, actor, target, round } = input;
  const def = TRAINING_BUTTONS.find((b) => b.id === buttonId);
  if (!def) {
    return { ok: false, error: "不认识的调教按钮", state: input.state, fixedReply: "", deltas: [], climax: false, pulse: "none", capsuleLine: "" };
  }
  if (isDisciplineAction(buttonId)) return settleDiscipline(input, buttonId);
  const isSelf = input.isSelf ?? actor === target;
  const actorGender = resolveActorGender(input.actorGender);
  const targetGender = resolveTargetGender(input.targetGender);
  const lockedReason = trainingButtonLock({ buttonId, isSelf, targetGender, actorGender });
  if (lockedReason) {
    return { ok: false, error: lockedReason, state: input.state, fixedReply: "", deltas: [], climax: false, pulse: "none", capsuleLine: "" };
  }
  const faintAllowed = new Set(["bath", "rest", "force_wake", "soothe"]);
  if (input.state.fainted && !faintAllowed.has(buttonId)) {
    const who = isSelf ? "你" : trainingPronoun(targetGender);
    return { ok: false, error: isSelf ? `${who}已昏倒，先休息 / 洗浴休整醒来；也可以点「强行唤醒」花生命值立刻再续。` : `${who}已昏倒，先休息 / 洗浴休整让${who}醒来；也可以点「强行唤醒」花生命值立刻再续。`, state: input.state, fixedReply: "", deltas: [], climax: false, pulse: "none", capsuleLine: "" };
  }
  if (!isSelf && input.actorState?.fainted && !faintAllowed.has(buttonId)) {
    return { ok: false, error: "你已经脱力昏倒，先点「休息」缓过来再继续。", state: input.state, fixedReply: "", deltas: [], climax: false, pulse: "none", capsuleLine: "" };
  }
  if (buttonId === "edge_start" && input.state.edge.active) {
    return { ok: false, error: "寸止挑战已经在进行中——点「撸动刺激」或「喊停寸止」。", state: input.state, fixedReply: "", deltas: [], climax: false, pulse: "none", capsuleLine: "" };
  }
  if ((buttonId === "edge_stroke" || buttonId === "edge_hold") && !input.state.edge.active) {
    return { ok: false, error: "还没有开始寸止挑战——先点「寸止挑战 · 开始」。", state: input.state, fixedReply: "", deltas: [], climax: false, pulse: "none", capsuleLine: "" };
  }
  if (buttonId === "edge_abort" && !input.state.edge.active) {
    return { ok: false, error: "现在没有进行中的寸止挑战——不需要中止。", state: input.state, fixedReply: "", deltas: [], climax: false, pulse: "none", capsuleLine: "" };
  }
  if (buttonId === "force_wake") {
    if (!input.state.fainted) {
      return { ok: false, error: isSelf ? "你还没昏倒，不需要强行唤醒。" : "对方还醒着，不需要强行唤醒。", state: input.state, fixedReply: "", deltas: [], climax: false, pulse: "none", capsuleLine: "" };
    }
    if (input.state.health <= FORCE_WAKE_HEALTH_COST) {
      return { ok: false, error: `生命值只剩 ${input.state.health}，不能再强行唤醒——先好好休息。`, state: input.state, fixedReply: "", deltas: [], climax: false, pulse: "none", capsuleLine: "" };
    }
  }
  const owned = new Set((input.ownedItems || []).map((x) => String(x || "").trim()));
  if (def.requireItem && !owned.has(def.requireItem)) {
    return {
      ok: false,
      error: `需要先在黑市购入「${def.requireItem}」才能执行。`,
      state: input.state,
      fixedReply: "",
      deltas: [],
      climax: false,
      pulse: "none",
      capsuleLine: "",
    };
  }

  // v3.90.0 补充按钮：舔肛 / 肛拳交 / 强迫肛交 / 手交 / 乳交 / 自慰 / 塞入与取出，确定性零 LLM
  if (EXTRA_TRAINING_BUTTONS.some((b) => b.id === buttonId)) {
    return applyExtraTrainingButton({ ...input, isSelf, actorGender, targetGender });
  }

  let s: TrainingState = {
    ...input.state,
    rules: [...input.state.rules],
    skills: { ...input.state.skills },
  };
  const deltas: string[] = [];
  const d = (label: string, key: keyof Pick<TrainingState, "resistance" | "dependency" | "pride" | "fear" | "taming" | "spoiling" | "despair" | "mood" | "stamina" | "hygiene" | "health">, v: number) => {
    const before = s[key];
    s[key] = clamp100(before + v, before);
    const diff = s[key] - before;
    if (diff !== 0) deltas.push(`${label}${diff > 0 ? "+" : ""}${diff}`);
  };
  const addSkill = (key: SkillKey, v: number) => {
    const before = s.skills[key] || 0;
    s.skills[key] = clamp100(before + v, 0);
    if (s.skills[key]! > before) deltas.push(`${SKILL_LABEL[key]}→${gradeOfSkill(s.skills[key]!)}`);
  };

  let fixedReply = "";
  let climax = false;
  let pulse: "none" | "climax" | "hit" | "shiver" | "spank" | "whip" = def.pulse || "none";
  let publicEvent: string | undefined;
  let markLabel: string | undefined;
  let ruleBreach: string | undefined;

  switch (buttonId) {
    case "talk":
      fixedReply = s.taming >= 45 ? `${target}垂着眼轻声应道：「您有事尽管吩咐。」` : `${target}撇过头去，没给好脸色。`;
      break;
    case "ask_complaint":
      fixedReply = s.taming >= 20 ? `${target}迟疑片刻，低声道：「……别用太冷的水，也别当众辱我。」（特质：${s.trait}）` : `${target}冷笑一声：「关在这里，哪样都令人作呕。」`;
      break;
    case "ask_demand":
      fixedReply = s.taming >= 20 ? `${target}抿唇小声说：「若能给点甜食、换身干爽衣裳，我会听话些。」` : `${target}不肯开口。`;
      break;
    case "ask_mood":
      fixedReply = `${target}状态：心境 ${s.mood}，卫生 ${s.hygiene}，体力 ${s.stamina}${s.numb ? "（已陷入麻木）" : ""}。`;
      break;
    case "threaten":
      d("畏惧", "fear", 6); d("抵抗", "resistance", -3); d("心境", "mood", -4);
      fixedReply = `${target}肩背一紧，呼吸明显急了半分。`;
      break;
    case "nose_hit":
      d("自尊", "pride", -8); d("驯服", "taming", 3); d("抵抗", "resistance", -2);
      fixedReply = `${target}的傲气被狠狠挫了一截，嘴唇咬得发白。`;
      break;
    case "encourage":
      if (s.lastEncourageRound === round) {
        fixedReply = "本轮已经鼓励过了，重复安抚已失去效果。";
      } else {
        s.lastEncourageRound = round;
        d("心境", "mood", 8); d("依赖", "dependency", 3);
        fixedReply = `${target}神色微微缓和，眼底戒备淡了一点。`;
      }
      break;
    case "chastise":
      if (s.spoiling < 10) fixedReply = "她眼下并不娇惯，训诫没有着力点。";
      else if (s.chastiseLeft <= 0) fixedReply = "反复训诫已麻木，无法继续压低娇惯。";
      else {
        s.chastiseLeft -= 1;
        d("娇惯", "spoiling", -6); d("畏惧", "fear", 2);
        fixedReply = `${target}收起了耍性子的念头，老实低下头（剩余有效训诫 ${s.chastiseLeft} 次）。`;
      }
      break;
    case "footjob":
      addSkill("footjob", 14); addSkill("handjob", 5);
      d("依赖", "dependency", 3); d("抵抗", "resistance", -3);
      if (targetGender === "male" && !isSelf) {
        // 女施主主动用脚：足弓/脚趾贴着男体磨蹭，全程由你掌控，不再写成男体自己抬脚
        fixedReply = `${actor}用暖热的足弓贴上${target}，脚趾沿着轮廓一寸寸碾磨、夹紧又松开；${target}的小腹猛地绷紧，喉结上下滚动，呼吸很快乱得不成样子。`;
      } else {
        climax = (s.skills.footjob || 0) >= 28;
        fixedReply = `抚慰链协同推进：${target}的脚背发烫，从僵硬慢慢转向配合。`;
      }
      break;
    case "deepthroat":
      addSkill("deepthroat", 16); addSkill("oral", 6);
      d("自尊", "pride", -6); d("畏惧", "fear", 4); d("抵抗", "resistance", -4);
      fixedReply = targetGender === "male" && !isSelf
        ? `${actor}按住${target}的腰俯身含得更深，喉咙一阵阵收紧；${target}仰起头闷哼，手指攥紧了身旁的衣料。`
        : `口交前置链打开：${target}呛咳喘息，眼神里多了一分失守。`;
      break;
    case "oral": {
      const bonus = (s.skills.deepthroat || 0) >= 15 ? 18 : 10;
      addSkill("oral", bonus);
      d("驯服", "taming", 4); d("抵抗", "resistance", -2);
      climax = (s.skills.oral || 0) >= 28;
      fixedReply = targetGender === "male" && !isSelf
        ? `${actor}伏在${target}腿间，唇舌仔细地吞吐舔舐；${target}的呼吸越来越重，腰不自觉地往前凑。`
        : ((s.skills.deepthroat || 0) >= 15 ? `深喉前置已通，${target}的口技进境极快。` : `${target}生涩地照做，暂无深喉协同加成。`);
      break;
    }
    case "cunnilingus":
      addSkill("cunnilingus", 14);
      d("依赖", "dependency", 5); d("心境", "mood", 6); d("绝望", "despair", -4);
      climax = true;
      fixedReply = `${target}被推得浑身发颤，没有生出畏惧，反而更依赖你的温度。`;
      break;
    case "vaginal":
      addSkill("vaginal", 15);
      d("驯服", "taming", 5); d("抵抗", "resistance", -4);
      climax = true;
      fixedReply = `插入链推进：${target}的喘息乱成一片，身体诚实地记下了节奏。`;
      break;
    case "anal":
      addSkill("anal", 15);
      d("自尊", "pride", -5); d("驯服", "taming", 6);
      climax = (s.skills.anal || 0) >= 28;
      fixedReply = targetGender === "male" && !isSelf
        ? `${actor}从背后把${target}按住，后穴被一点点撑开；${target}紧咬下唇承受下来，防线又退了半步。`
        : `${target}紧咬下唇承受下来，防线又退了半步。`;
      break;
    case "rape":
      addSkill("vaginal", 12);
      d("自尊", "pride", -14); d("绝望", "despair", 16); d("畏惧", "fear", 8); d("抵抗", "resistance", -6);
      climax = true;
      fixedReply = `${target}无力挣脱，眼眶通红，自尊与心气齐齐跌落。`;
      break;
    case "voluntary_sex":
      if (s.dependency < 25) {
        return { ok: false, error: "对方依赖度不足 25，还不肯自愿相迎。", state: input.state, fixedReply: "", deltas: [], climax: false, pulse: "none", capsuleLine: "" };
      }
      addSkill("vaginal", 10); addSkill("cunnilingus", 6);
      d("依赖", "dependency", 6); d("心境", "mood", 14); d("绝望", "despair", -10);
      climax = true;
      fixedReply = `天堂之夜：${target}主动迎了上来，事后呼吸安静地贴在你胸口。`;
      break;
    case "scold":
    case "flog":
    case "heavy_flog":
    case "naked_walk":
    case "forced_witness": {
      const threshold = punishThresholdOf(s);
      const level = def.punishLevel ?? 20;
      if (!def.ignoreThreshold && level < threshold) {
        d("畏惧", "fear", -2); d("驯服", "taming", -2); d("娇惯", "spoiling", 2);
        pulse = "none";
        fixedReply = `惩罚强度 ${level} < 敏感阈值 ${threshold} → 判定无效！${target}觉得你不敢真动手，反而更放肆了。`;
      } else if (buttonId === "flog" || buttonId === "heavy_flog") {
        const heavy = buttonId === "heavy_flog";
        d("畏惧", "fear", heavy ? 12 : 9);
        d("驯服", "taming", heavy ? 10 : 7);
        d("自尊", "pride", heavy ? -9 : -6);
        d("抵抗", "resistance", heavy ? -6 : -4);
        d("体力", "stamina", heavy ? -12 : -6);
        markLabel = heavy ? "重鞭痕" : "鞭痕";
        s.heavyStreak = heavy ? s.heavyStreak + 1 : s.heavyStreak;
        if (s.heavyStreak >= 3) {
          s.numb = true;
          d("绝望", "despair", 10);
          fixedReply = `连续三次重罚触发「麻木」：${target}不再躲闪，眼神空洞地承受着鞭影。`;
        } else {
          fixedReply = `${heavy ? "皮鞭" : "鞭刑"}有效（阈值 0）：${target}身上添了新「${markLabel}」，声气彻底矮了下去。`;
        }
      } else if (buttonId === "naked_walk") {
        d("自尊", "pride", -12); d("畏惧", "fear", 8);
        addSkill("humiliation", 14); addSkill("exhibitionism", 16);
        publicEvent = `${target}在公开场合遭裸体游街示众`;
        fixedReply = `羞辱与露出链大涨：街面有人侧目议论，外界已记下这一幕。`;
      } else if (buttonId === "forced_witness") {
        d("驯服", "taming", 24); d("畏惧", "fear", 14); d("抵抗", "resistance", -10);
        fixedReply = `强制观看处刑：${target}脸色煞白，驯服度骤升两级。`;
      }
      break;
    }
    case "gift_sweet":
      d("依赖", "dependency", 6); d("心境", "mood", 10); d("娇惯", "spoiling", 3); d("绝望", "despair", -4);
      fixedReply = `${target}接过甜食与小物，手指在上面停了很久。`;
      break;
    case "bath":
      s.hygiene = 95;
      s.refractoryRounds = 0;
      d("心境", "mood", 8); d("体力", "stamina", s.fainted ? Math.max(12, 45 - s.stamina) : 12);
      if (s.fainted) {
        s.fainted = false;
        fixedReply = `热水擦洗、喂了几口温水，${target}缓缓睁开眼，总算从昏沉里醒了回来。`;
      } else {
        fixedReply = `热水擦洗过后，${target}恢复了清爽与力气。`;
      }
      break;
    case "date_out":
      d("依赖", "dependency", 10); d("娇惯", "spoiling", 5); d("心境", "mood", 12);
      publicEvent = `${actor}带${target}一同出现在坊市公共视野`;
      fixedReply = `公共空间里的并肩出行让${target}更依赖你，但也养出了几分娇气。`;
      break;
    case "brand":
      s.branded = true;
      s.brandedAt = input.nowIso || new Date().toISOString();
      markLabel = "烙印";
      d("自尊", "pride", -10); d("畏惧", "fear", 6);
      fixedReply = `热铁落下，烙印成形。${target}已解锁在黑市/商店/拍卖场合法出售。`;
      break;
    case "humiliate_train":
      addSkill("humiliation", 18);
      d("自尊", "pride", -8); d("抵抗", "resistance", -3);
      fixedReply = `羞辱训练推进：${target}耳根通红，羞耻前置链已记账。`;
      break;
    case "exh_train": {
      const hum = s.skills.humiliation || 0;
      const gain = hum >= 25 ? 22 : 10;
      addSkill("exhibitionism", gain);
      d("自尊", "pride", -5);
      if ((s.skills.exhibitionism || 0) >= 65 && s.pride <= 35 && s.dependency >= 20) {
        s.exhibitionism = "active";
        fixedReply = `质变触发：${target}的露出癖已进入 active——往后在公开场合她可能会主动展示！`;
        publicEvent = `${target}对被众人注视生出难以抑制的渴望`;
      } else if ((s.skills.exhibitionism || 0) >= 35) {
        s.exhibitionism = "budding";
        fixedReply = hum >= 25 ? `前置羞辱已通，露出接受度大幅上升（萌芽）。` : `前置羞辱不足，露出训练效果减半。`;
      } else {
        fixedReply = hum >= 25 ? `前置羞辱已通，${target}开始习惯视线。` : `前置羞辱不足，她仍死死攥着衣襟。`;
      }
      break;
    }
    case "cowgirl":
      addSkill("vaginal", 8); addSkill("handjob", 4);
      d("驯服", "taming", 6); d("依赖", "dependency", 5); d("抵抗", "resistance", -5); d("心境", "mood", 6);
      fixedReply = `${target}仰躺着，${actor}跨坐到${target}腰上，扶着${target}的胸膛一点点沉下腰——骑乘的起伏与节奏全由${actor}掌控。${target}的呼吸一下子乱了，手无处安放地攥紧了身下的垫子。`;
      break;
    case "intercrural":
      addSkill("handjob", 10); addSkill("footjob", 4);
      d("依赖", "dependency", 4); d("抵抗", "resistance", -3); d("心境", "mood", 5);
      fixedReply = `${actor}把双腿并拢，用柔腻的腿根夹住${target}缓缓摩擦；并没有真的插入，素股一下一下磨得${target}耳根发烫、呼吸越来越急，大腿内侧的皮肤也渐渐发热。`;
      break;
    case "nipple_play":
      addSkill("handjob", 4);
      d("依赖", "dependency", 2); d("心境", "mood", 4); d("抵抗", "resistance", -2);
      fixedReply = `${actor}的指腹碾上${target}的乳首，时而轻捻、时而用唇舌温软地含住；${target}脊背一颤，喉间漏出一声压不住的闷哼，胸口很快泛起薄红。`;
      break;
    case "ball_massage":
      addSkill("handjob", 8);
      d("依赖", "dependency", 3); d("抵抗", "resistance", -3);
      fixedReply = `${actor}掌心托住${target}的囊袋，指腹沿着根部缓缓揉捻打转；${target}腿根骤然绷紧，呼吸一下子乱了拍子，小腹不受控地绷出线条。`;
      break;
    case "prostate_massage":
      addSkill("anal", 8); addSkill("handjob", 4);
      d("依赖", "dependency", 3); d("心境", "mood", 4); d("抵抗", "resistance", -4);
      fixedReply = `${actor}让${target}侧躺屈膝，指尖蘸了温润的膏脂探入后庭，隔着内壁缓缓按揉前列腺；${target}腰猛地一弹，前端很快渗出清亮的前液，喘息乱得不成句。`;
      break;
    case "edge_start":
    case "edge_stroke":
    case "edge_hold":
    case "edge_abort":
      // v3.93：寸止挑战的游戏状态与回应由 applyEroticMeters 统一跑（四阶阈值 / 失败射精 / 成功进阶）
      pulse = buttonId === "edge_stroke" ? "climax" : "none";
      break;
    case "aftercare":
      // v3.97：事后照护、不应期清零与照护记录由 applyEroticMeters 统一结算
      pulse = "none";
      break;
    case "soothe":
      // 高潮值下降、双方体力心境小回与留痕由 applyEroticMeters 处理
      pulse = "none";
      break;
    case "rest":
      pulse = "none";
      fixedReply = s.fainted ? `歇了一会儿，暖意一点点回到四肢，呼吸也渐渐平稳……` : `你们各自歇了口气，紧绷的身体慢慢放松下来。`;
      break;
    case "force_wake": {
      // 已由前置检查保证 fainted=true 且 health > 12
      d("生命值", "health", -FORCE_WAKE_HEALTH_COST);
      d("心境", "mood", -6); d("畏惧", "fear", 2);
      s.stamina = 26;
      s.fainted = false;
      s.forceWakeCount += 1;
      fixedReply = `你捏住${target}的下巴、拍打脸颊，把人从昏沉里强行摇醒（累计强行唤醒 ${s.forceWakeCount} 次）：生命值-${FORCE_WAKE_HEALTH_COST}，体力只勉强回到 ${s.stamina}。`;
      pulse = "shiver";
      break;
    }
  }

  // v3.103 节奏层：只在 paceMode 下生效——不再「必高潮」、性别系数、同轮同招习惯化递减、换招新鲜感
  const pace = input.paceMode ? planPacing({ pacing: s.pacing, buttonId, targetGender, round }) : null;
  if (pace && pace.note) s.pacing = pace.next;

  // v3.93：双方高潮/射精值、体力、寸止挑战与抚慰/休息结算
  const meters = applyEroticMeters({
    targetState: s,
    actorState: input.actorState,
    actor, target, round, nowIso: input.nowIso,
    buttonId, isSelf, actorGender, targetGender,
    baseTargetClimax: climax,
    ...(pace && pace.note ? { gainScale: pace.gainScale, suppressBaseClimax: pace.suppressBaseClimax } : {}),
  });
  s = meters.targetState;
  // 节奏层压住了「必高潮」时，climax 只看高潮值是否真的冲到 100
  climax = meters.targetClimax || (climax && !pace?.suppressBaseClimax);
  if (meters.extraReply) fixedReply = fixedReply ? `${fixedReply} ${meters.extraReply}` : meters.extraReply;

  // 情境性违约：高潮瞬间触发「禁止高潮」规则
  if (climax && s.rules.includes("no_orgasm")) {
    d("驯服", "taming", -5); d("自尊", "pride", 3); d("畏惧", "fear", 2);
    ruleBreach = "违约「禁止高潮」：在高潮瞬间没忍住（驯服-5、自尊+3、畏惧+2）";
  }

  // 规则数量平衡漂移（每次互动微结算）
  const totalRules = s.rules.length + s.customRules.length;
  if (totalRules < 3) {
    d("娇惯", "spoiling", 2);
  } else if (totalRules > 6) {
    d("自尊", "pride", -1);
  }

  // v3.91：身体事件（内射/受孕/延迟显脉/昏倒）
  // 地牢有双方仪表，旧调用缺少施加者卡时保留旧的单表判定。
  const phys = applyPhysiology(s, { round, actionId: buttonId, climax, target, isSelf, actorGender, targetGender,
    released:input.deferFinish?false:input.actorState?meters.actorClimax:undefined,partner:actor });
  const rider=buttonId==="cowgirl"&&meters.actorState&&!isSelf&&actorGender==="female"&&targetGender==="male"
    ?applyPhysiology(meters.actorState,{round,actionId:buttonId,climax,target:actor,partner:target,isSelf:false,
      actorGender:targetGender,targetGender:actorGender,released:input.deferFinish?false:meters.targetClimax}):undefined;
  const receiver=rider??phys;
  let finalReply = fixedReply;
  const targetFaintedNow = Boolean(phys.fainted || meters.targetFainted);
  if (targetFaintedNow) finalReply += `……${target}眼前一黑，软软地昏倒下去。`;
  if (receiver.pregnancyNotice) finalReply += `\n${receiver.pregnancyNotice}`;
  finalReply = adaptTrainingText(finalReply, { target, targetGender, isSelf });
  const localizedRuleBreach = ruleBreach ? adaptTrainingText(ruleBreach, { target, targetGender, isSelf }) : undefined;
  const localizedPublicEvent = publicEvent ? adaptTrainingText(publicEvent, { target, targetGender, isSelf }) : undefined;
  const finalDeltas = [...deltas, ...(pace?.note ? [pace.note] : []), ...meters.targetDeltas, ...meters.actorDeltas];
  if (receiver.creampie) finalDeltas.push((rider?"你":"")+"被内射（是否受孕要过些轮次才知）");

  const capsuleLine = `${actor}在暗牢${isSelf ? "对自己" : `对${target}`}执行了「${def.label}」${deltas.length ? `（${deltas.slice(0, 4).join("、")}）` : ""}。`.slice(0, 80);

  return {
    ok: true,
    state: phys.state,
    fixedReply: finalReply,
    deltas: finalDeltas,
    climax,
    pulse,
    publicEvent: localizedPublicEvent,
    markLabel,
    ruleBreach: localizedRuleBreach,
    fainted: targetFaintedNow,
    creampie: receiver.creampie,
    ...(receiver.pregnancyNotice ? { pregnancyNotice: receiver.pregnancyNotice } : {}),
    ...(meters.actorState ? { actorState: rider?.state??meters.actorState } : {}),
    ...(meters.actorClimax ? { actorClimax: true } : {}),
    ...(meters.actorFainted ? { actorFainted: true } : {}),
    ...(meters.actorDeltas.length ? { actorDeltas: meters.actorDeltas } : {}),
    capsuleLine,
  };
}

/** 根据当前工作与状态计算每回合产出 */
export function calcWorkOutput(st: TrainingState): { label: string; amount: number; unit: string } {
  if (st.numb) return { label: "麻木停产", amount: 0, unit: "" };
  const mult = Math.max(0.25, (1 - st.resistance / 200) * (1 + st.dependency / 200));
  const penalty = st.resistance > 60 ? 0.5 : 1;
  if (st.work === "spin") return { label: "灵线", amount: Math.round(2 * mult * penalty * 10) / 10, unit: "卷" };
  if (st.work === "copy") return { label: "经卷", amount: Math.round(1 * mult * penalty * 10) / 10, unit: "册" };
  if (st.work === "serve") return { label: "心境", amount: st.dependency >= 30 ? 2 : 0, unit: "点" };
  if (st.work === "alchemy") return { label: "丹药", amount: Math.round(0.5 * mult * 10) / 10, unit: "瓶" };
  return { label: "闲置", amount: 0, unit: "" };
}
