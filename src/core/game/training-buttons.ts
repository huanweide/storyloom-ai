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
  pulse?: "none" | "climax" | "hit" | "shiver";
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

  // 惩罚菜单（严格对照敏感阈值）
  { id: "scold", tab: "punish", label: "严厉训斥", hint: "强度 15；低于敏感阈值无效反降 Fear！", punishLevel: 15 },
  { id: "flog", tab: "punish", label: "鞭刑", danger: true, hint: "等级 5/阈值 0 必有效；重复效果稳，留鞭痕", punishLevel: 50, ignoreThreshold: true, pulse: "hit" },
  { id: "heavy_flog", tab: "punish", label: "重鞭（需皮鞭）", danger: true, requireItem: "皮鞭", hint: "需在黑市购入「皮鞭」；高效率压 Pride", punishLevel: 65, ignoreThreshold: true, pulse: "hit" },
  { id: "naked_walk", tab: "punish", label: "裸体游街", danger: true, hint: "Pride↓↓ 露出↑；公开目击写入世界传播！", punishLevel: 45, ignoreThreshold: true, pulse: "shiver" },
  { id: "forced_witness", tab: "punish", label: "强制观看处刑", danger: true, hint: "立即 +2 级驯服（+24 Taming），畏惧大涨", punishLevel: 70, ignoreThreshold: true, pulse: "shiver" },

  // 奖励菜单
  { id: "gift_sweet", tab: "reward", label: "赠甜食/礼物", hint: "依赖↑ Mood↑ 娇惯微涨" },
  { id: "bath", tab: "reward", label: "洗浴整理", hint: "卫生回满、Mood↑、体力恢复" },
  { id: "date_out", tab: "reward", label: "带出门散心", hint: "依赖↑↑ 娇惯↑（公共场合触发目击）" },

  // 特殊：烙印 / 露出训练
  { id: "brand", tab: "spec", label: "热铁烙印（出售前置）", danger: true, hint: "打上烙印后可在黑市/商店/拍卖场合法出售", pulse: "hit" },
  { id: "exh_train", tab: "spec", label: "露出训练", hint: "前置羞辱≥25 时加速，达标后质变 exhibitionism=active", pulse: "shiver" },
  { id: "humiliate_train", tab: "spec", label: "羞辱训练", hint: "直接压低 Pride 并打开露出前置链", pulse: "shiver" },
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
  pulse: "none" | "climax" | "hit" | "shiver";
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
  /** 封装记忆胶囊一句话 */
  capsuleLine: string;
}

/** 执行一次确定性调教按钮（纯函数，1ms 完成，不调 LLM） */
export function applyTrainingButton(input: {
  state: TrainingState;
  buttonId: string;
  actor: string;
  target: string;
  round: number;
  ownedItems?: string[];
  nowIso?: string;
}): TrainingOutcome {
  const { buttonId, actor, target, round } = input;
  const def = TRAINING_BUTTONS.find((b) => b.id === buttonId);
  if (!def) {
    return { ok: false, error: "不认识的调教按钮", state: input.state, fixedReply: "", deltas: [], climax: false, pulse: "none", capsuleLine: "" };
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
    return applyExtraTrainingButton(input);
  }

  const s: TrainingState = {
    ...input.state,
    rules: [...input.state.rules],
    skills: { ...input.state.skills },
  };
  const deltas: string[] = [];
  const d = (label: string, key: keyof Pick<TrainingState, "resistance" | "dependency" | "pride" | "fear" | "taming" | "spoiling" | "despair" | "mood" | "stamina" | "hygiene">, v: number) => {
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
  let pulse: "none" | "climax" | "hit" | "shiver" = def.pulse || "none";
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
      climax = (s.skills.footjob || 0) >= 28;
      fixedReply = `抚慰链协同推进：${target}的脚背发烫，从僵硬慢慢转向配合。`;
      break;
    case "deepthroat":
      addSkill("deepthroat", 16); addSkill("oral", 6);
      d("自尊", "pride", -6); d("畏惧", "fear", 4); d("抵抗", "resistance", -4);
      fixedReply = `口交前置链打开：${target}呛咳喘息，眼神里多了一分失守。`;
      break;
    case "oral": {
      const bonus = (s.skills.deepthroat || 0) >= 15 ? 18 : 10;
      addSkill("oral", bonus);
      d("驯服", "taming", 4); d("抵抗", "resistance", -2);
      climax = (s.skills.oral || 0) >= 28;
      fixedReply = (s.skills.deepthroat || 0) >= 15 ? `深喉前置已通，${target}的口技进境极快。` : `${target}生涩地照做，暂无深喉协同加成。`;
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
      fixedReply = `${target}紧咬下唇承受下来，防线又退了半步。`;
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
      d("心境", "mood", 8); d("体力", "stamina", 12);
      fixedReply = `热水擦洗过后，${target}恢复了清爽与力气。`;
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
  }

  // 情境性违约：高潮瞬间触发「禁止高潮」规则
  if (climax && s.rules.includes("no_orgasm")) {
    d("驯服", "taming", -5); d("自尊", "pride", 3); d("畏惧", "fear", 2);
    ruleBreach = "违约「禁止高潮」：在高潮瞬间没忍住（驯服-5、自尊+3、畏惧+2）";
  }

  // 规则数量平衡漂移（每次互动微结算）
  if (s.rules.length < 3) {
    d("娇惯", "spoiling", 2);
  } else if (s.rules.length > 6) {
    d("自尊", "pride", -1);
  }

  const capsuleLine = `${actor}在暗牢对${target}执行了「${def.label}」${deltas.length ? `（${deltas.slice(0, 4).join("、")}）` : ""}。`.slice(0, 80);

  return {
    ok: true,
    state: s,
    fixedReply,
    deltas,
    climax,
    pulse,
    publicEvent,
    markLabel,
    ruleBreach,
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
