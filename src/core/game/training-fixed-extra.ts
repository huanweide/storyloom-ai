/**
 * v3.90.0 · 确定性调教补充按钮（零 LLM、纯函数、同步记忆）
 *
 * 与 training-buttons.ts 的基础按钮表合并使用：
 *  - 补齐基础表未覆盖的肛交变体（舔肛 / 肛拳交 / 强迫肛交）与抚慰链手交、乳交；
 *  - 补上「塞入体内物 / 取出」确定性触发：返回 insertablePatch / removeInsertables，
 *    由地牢路由写入同一张 attire.insertables（此身状态栏、主正文、推演都能读到）；
 *  - 自慰会对照「不许自慰」规则当场判定违约，不调用 LLM 生成回应。
 * 这里只用 type-only 引用，避免与 training-buttons.ts 形成运行时循环依赖。
 */
import type { TrainingButtonDef, TrainingOutcome, TrainingState, SkillKey } from "./training-buttons";
import { applyPhysiology } from "./training-physiology";
import { adaptTrainingText, resolveActorGender, resolveTargetGender, trainingButtonLock, trainingPronoun } from "./training-gender";
import { applyEroticMeters } from "./training-erotic";
import { planPacing } from "./training-pacing";

export type ExtraInsertWhere = "rear" | "front" | "mouth";
export interface ExtraAttireChange {
  insertablePatch?: Array<{ name: string; where: ExtraInsertWhere; depth?: number }>;
  removeInsertables?: boolean;
  /** 若需单独移除某件（如拉珠拔到 0 节），指定 name + where */
  removeInsertableItem?: { name: string; where: ExtraInsertWhere };
  corruptionDelta?: number;
}

export const BEAD_MAX_DEPTH = 5;

/**
 * 纯函数：计算拉珠多节塞入 / 拔出一步的数值变化。
 *   开发度 dev = clamp(corruption*0.6 + analSkill*0.4 + max(0, prevDepth-1)*4, 0, 100)
 *   减痛系数   = 1 - dev / 125（dev=0 承受 100% 痛感；dev=50 承受 60%；dev=100 承受 20% 底线）
 */
export function computeBeadStep(input: {
  action: "push" | "pull";
  prevDepth: number;
  corruption?: number;
  analSkill?: number;
}): {
  ok: boolean;
  error?: string;
  nextDepth: number;
  dev: number;
  painReductionPct: number;
  painDelta: number;
  arousalDelta: number;
  corruptDelta: number;
  analGain: number;
} {
  const prev = Math.max(0, Math.min(BEAD_MAX_DEPTH, Math.round(Number(input.prevDepth) || 0)));
  const corr = Math.max(0, Math.min(100, Math.round(Number(input.corruption) || 0)));
  const anal = Math.max(0, Math.min(100, Math.round(Number(input.analSkill) || 0)));
  const dev = Math.max(0, Math.min(100, Math.round(corr * 0.6 + anal * 0.4 + Math.max(0, prev - 1) * 4)));
  const painReductionPct = Math.round((dev / 125) * 100);
  const painFactor = 1 - dev / 125;

  if (input.action === "push") {
    if (prev >= BEAD_MAX_DEPTH) {
      return { ok: false, error: `拉珠已全部塞入（${BEAD_MAX_DEPTH}/${BEAD_MAX_DEPTH} 节），可改为「拔出一节」。`, nextDepth: prev, dev, painReductionPct, painDelta: 0, arousalDelta: 0, corruptDelta: 0, analGain: 0 };
    }
    const nextDepth = prev + 1;
    const basePain = 14 + nextDepth * 4;
    const painDelta = Math.max(2, Math.round(basePain * painFactor));
    const arousalDelta = 12 + nextDepth * 3 + Math.round(dev * 0.1);
    return { ok: true, nextDepth, dev, painReductionPct, painDelta, arousalDelta, corruptDelta: 1, analGain: 4 };
  } else {
    if (prev <= 0) {
      return { ok: false, error: "后穴里还没有拉珠——先点「塞入后穴拉珠」。", nextDepth: 0, dev, painReductionPct, painDelta: 0, arousalDelta: 0, corruptDelta: 0, analGain: 0 };
    }
    const nextDepth = prev - 1;
    const basePain = 18 + prev * 4;
    const painDelta = Math.max(2, Math.round(basePain * painFactor));
    const arousalDelta = 16 + prev * 4 + Math.round(dev * 0.12);
    return { ok: true, nextDepth, dev, painReductionPct, painDelta, arousalDelta, corruptDelta: 1, analGain: 4 };
  }
}

export const EXTRA_TRAINING_BUTTONS: ReadonlyArray<TrainingButtonDef> = Object.freeze([
  { id: "handjob", tab: "sex", label: "抚慰链 · 手交", hint: "固定熟练度提升；熟练≥D- 时触发高潮，无 LLM", pulse: "climax" },
  { id: "titjob", tab: "sex", label: "抚慰链 · 乳交", hint: "协同涨手交/口交熟练；依赖与心境↑", pulse: "climax" },
  { id: "rimming", tab: "sex", label: "口交链 · 舔肛", hint: "口交与肛交熟练同涨；自尊↓、驯服↑", pulse: "shiver" },
  { id: "anal_fisting", tab: "sex", label: "插入链 · 肛拳交", danger: true, hint: "前提：驯服≥35 且肛交熟练≥D-；高消耗、高潮确定", pulse: "climax" },
  { id: "rape_anal", tab: "sex", label: "强迫肛交", danger: true, hint: "低服从可用；无怀孕风险；自尊/绝望↓，畏惧↑", pulse: "hit" },
  { id: "self_masturbation", tab: "sex", label: "让她自慰", hint: "对照「不许自慰」规则当场结算，触发违约或心境↑", pulse: "climax" },
  { id: "insert_plug", tab: "spec", label: "塞入后穴玉塞", hint: "写入体内物（后穴·玉塞），此身/正文/推演持续可见", pulse: "shiver" },
  { id: "insert_beads", tab: "spec", label: "塞入后穴拉珠", hint: "首次塞入第 1 节（共 5 节），已塞入时推进下一节；痛感随堕落/开发降低", pulse: "shiver" },
  { id: "bead_push", tab: "spec", label: "拉珠 · 推进一节", hint: "多节拉珠再进一节：性欲↑、痛感↑、开发度↑（开发越高痛感越低）", pulse: "shiver" },
  { id: "bead_pull", tab: "spec", label: "拉珠 · 拔出一节", hint: "多节拉珠拔出一节（刺激更强，拔到 0 自动取出）；堕落越深痛感越低", pulse: "climax" },
  { id: "insert_dildo", tab: "spec", label: "塞入前穴假阳具", hint: "写入体内物（前穴·假阳具），跨刷新持续", pulse: "shiver" },
  { id: "remove_insertable", tab: "spec", label: "取出体内物", hint: "一次取空前穴/后穴/口中的塞物，写回同一张人物卡", pulse: "none" },
]);

const SKILL_NAMES: Record<SkillKey, string> = {
  footjob: "足交", handjob: "手交", oral: "口交", deepthroat: "深喉", cunnilingus: "舔阴",
  vaginal: "性交", anal: "肛交", masturbation: "自慰", humiliation: "羞辱", exhibitionism: "露出",
};

function clamp100(n: unknown, fb = 0): number {
  const v = Number(n);
  if (!Number.isFinite(v)) return fb;
  return Math.max(0, Math.min(100, Math.round(v)));
}

function gradeOf(v: number): string {
  const x = clamp100(v, 0);
  if (x <= 0) return "-";
  if (x < 15) return "E";
  if (x < 28) return "D-";
  if (x < 42) return "D";
  if (x < 56) return "C-";
  if (x < 70) return "C";
  if (x < 84) return "B";
  if (x < 94) return "A";
  return "S";
}

export function applyExtraTrainingButton(input: {
  state: TrainingState;
  buttonId: string;
  actor: string;
  target: string;
  round: number;
  ownedItems?: string[];
  nowIso?: string;
  /** v3.92：真实人物卡性别；未传按历史默认；isSelf 未传时 actor===target 视为自调 */
  actorGender?: unknown;
  targetGender?: unknown;
  isSelf?: boolean;
  /** v3.93：非自调时施加者自己的 trainingState */
  actorState?: TrainingState;
  /** v3.96：拉珠当前在体内节数（0..5）与目标堕落值（0..100） */
  currentBeadDepth?: number;
  corruption?: number;
  /** v3.103：节奏层开关（地牢路由固定传 true；旧单测不传 → 数值行为与旧版完全一致） */
  paceMode?: boolean;
}): TrainingOutcome & ExtraAttireChange {
  const def = EXTRA_TRAINING_BUTTONS.find((b) => b.id === input.buttonId);
  const fail = (error: string): TrainingOutcome & ExtraAttireChange => ({
    ok: false, error, state: input.state, fixedReply: "", deltas: [], climax: false, pulse: "none", capsuleLine: "",
  });
  if (!def) return fail("不认识的补充调教按钮");
  const isSelf = input.isSelf ?? input.actor === input.target;
  const actorGender = resolveActorGender(input.actorGender);
  const targetGender = resolveTargetGender(input.targetGender);
  const lockedReason = trainingButtonLock({ buttonId: input.buttonId, isSelf, targetGender, actorGender });
  if (lockedReason) return fail(lockedReason);
  if (!isSelf && input.actorState?.fainted) {
    return fail("你已经脱力昏倒，先点「休息」缓过来再继续。");
  }
  if (input.state.fainted) {
    const who = trainingPronoun(targetGender);
    return fail(isSelf ? "你已经昏倒，先洗浴休整醒来。" : `${who}已昏倒，先洗浴休整让${who}醒来。`);
  }
  const { actor, target } = input;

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
    if ((s.skills[key] || 0) > before) deltas.push(`${SKILL_NAMES[key]}→${gradeOf(s.skills[key] || 0)}`);
  };

  let fixedReply = "";
  let climax = false;
  let pulse: TrainingOutcome["pulse"] = def.pulse || "none";
  let ruleBreach: string | undefined;
  let insertablePatch: ExtraAttireChange["insertablePatch"];
  let removeInsertables: ExtraAttireChange["removeInsertables"];
  let removeInsertableItem: ExtraAttireChange["removeInsertableItem"];
  let corruptionDelta: number | undefined;

  switch (def.id) {
    case "handjob":
      addSkill("handjob", 14);
      d("依赖", "dependency", 4); d("抵抗", "resistance", -3); d("驯服", "taming", 3);
      if (targetGender === "male" && !isSelf) {
        fixedReply = `${actor}的手掌圈住${target}，从缓慢的套弄到拇指擦过顶端，一下一下由轻到重；${target}的呼吸被彻底打乱，腰背绷得越来越紧。`;
      } else {
        climax = (s.skills.handjob || 0) >= 28;
        fixedReply = `${target}的手法从生涩渐渐变得熟练，呼吸也乱了半拍。`;
      }
      break;
    case "titjob":
      addSkill("handjob", 8); addSkill("oral", 4);
      d("依赖", "dependency", 4); d("心境", "mood", 5); d("抵抗", "resistance", -2);
      if (targetGender === "male" && !isSelf) {
        fixedReply = `${actor}俯低身子把${target}拢进胸口，柔软的胸脯夹住缓缓挤压揉弄；${target}的呼吸猛地一滞，手指抠紧了身下的衣料。`;
      } else {
        climax = (s.skills.handjob || 0) >= 36;
        fixedReply = `${target}红着脸照做，柔软的触感让她自己先垂下眼。`;
      }
      break;
    case "rimming":
      addSkill("anal", 8); addSkill("oral", 5);
      d("自尊", "pride", -5); d("驯服", "taming", 4); d("畏惧", "fear", 3); d("依赖", "dependency", 2);
      fixedReply = targetGender === "male" && !isSelf
        ? `${actor}伏在${target}身后，舌尖沿着后穴一寸寸打转舔弄；${target}喉间溢出压抑的闷哼，耳根红透，腰却忍不住往后送。`
        : `口交链与肛交熟练同涨：${target}皱着眉把脸埋得更低，耳根红透。`;
      break;
    case "anal_fisting": {
      const analSkill = s.skills.anal || 0;
      if (s.taming < 35 || analSkill < 15) {
        return fail(`前提不足：需要驯服≥35 且肛交熟练≥D-（当前驯服 ${s.taming}，肛交 ${gradeOf(analSkill)}）。`);
      }
      addSkill("anal", 18);
      d("自尊", "pride", -12); d("驯服", "taming", 4); d("畏惧", "fear", 4);
      d("体力", "stamina", -10); d("绝望", "despair", 4); d("抵抗", "resistance", -4);
      climax = true;
      fixedReply = `肛拳交：${target}浑身绷紧到发颤，指甲掐进掌心，喉咙里只漏出破碎的呜咽。`;
      break;
    }
    case "rape_anal":
      addSkill("anal", 10);
      d("自尊", "pride", -14); d("绝望", "despair", 14); d("畏惧", "fear", 8);
      d("抵抗", "resistance", -5); d("驯服", "taming", 2);
      climax = true;
      pulse = "hit";
      fixedReply = `强迫肛交：${target}挣扎不得，眼泪顺着脸颊滑下去，眼神里的光又暗了一截。`;
      break;
    case "self_masturbation":
      addSkill("masturbation", 14);
      climax = true;
      if (s.rules.includes("no_masturbation")) {
        d("驯服", "taming", -3); d("自尊", "pride", 2);
        ruleBreach = "违约「不许自慰」：驯服-3、自尊+2（规则层当场判定）";
        fixedReply = `${target}在众目睽睽下违背了「不许自慰」的规则，羞耻里却又透出一点藏不住的快意。`;
      } else {
        d("心境", "mood", 8); d("依赖", "dependency", 3); d("抵抗", "resistance", -2);
        fixedReply = `${target}咬着下唇自己动了起来，身体渐渐放松，眼里浮起一层雾气。`;
      }
      break;
    case "insert_plug":
      insertablePatch = [{ name: "玉塞", where: "rear" }];
      d("自尊", "pride", -3); d("驯服", "taming", 2); d("依赖", "dependency", 2); d("心境", "mood", 2);
      pulse = "shiver";
      fixedReply = `${target}的后穴被玉塞慢慢撑开，只能咬着唇忍下那阵胀意——玉塞会一直留在里面。`;
      break;
    case "insert_beads":
    case "bead_push":
    case "bead_pull": {
      const action: "push" | "pull" = def.id === "bead_pull" ? "pull" : "push";
      const prevDepth = Math.max(0, Math.min(BEAD_MAX_DEPTH, Math.round(Number(input.currentBeadDepth) || 0)));
      const step = computeBeadStep({ action, prevDepth, corruption: input.corruption, analSkill: s.skills.anal || 0 });
      if (!step.ok) return fail(step.error || "无法操作拉珠");
      if (step.nextDepth > 0) insertablePatch = [{ name: "拉珠", where: "rear", depth: step.nextDepth }];
      else removeInsertableItem = { name: "拉珠", where: "rear" };
      const prevPain = clamp100(s.pain ?? 0, 0);
      s.pain = clamp100(prevPain + step.painDelta, 0);
      deltas.push(`痛感+${step.painDelta}→${s.pain}（开发减痛 ${step.painReductionPct}%）`);
      s.climaxGauge = clamp100((s.climaxGauge || 0) + step.arousalDelta, 0);
      deltas.push(`性欲+${step.arousalDelta}`);
      addSkill("anal", step.analGain);
      d("自尊", "pride", -3); d("驯服", "taming", 2); d("依赖", "dependency", 2); d("抵抗", "resistance", -2);
      corruptionDelta = step.corruptDelta;
      deltas.push(`堕落+${step.corruptDelta}`);
      if (s.climaxGauge >= 100) {
        climax = true;
        pulse = "climax";
      } else {
        pulse = action === "pull" ? "climax" : "shiver";
      }
      fixedReply = action === "push"
        ? `你将拉珠又往${target}后穴推进一节（体内 ${step.nextDepth}/${BEAD_MAX_DEPTH} 节）。胀痛${step.painReductionPct >= 30 ? "被渐深的开发化开不少，反倒泛起一阵发麻的热意" : "逼得她倒吸一口凉气"}，眼尾发红。`
        : step.nextDepth > 0
          ? `你攥住银环缓缓拔出一节拉珠（仍剩 ${step.nextDepth}/${BEAD_MAX_DEPTH} 节在体内）。接连挤过穴口带来一阵剧烈摩擦与发颤${step.painReductionPct >= 30 ? "，快意压过痛楚" : "，痛得腰肢绷直"}。`
          : `最后一节拉珠滑出${target}后穴，失重般的空虚与滚烫余韵令整个人软倒下来。`;
      break;
    }
    case "insert_dildo":
      insertablePatch = [{ name: "假阳具", where: "front" }];
      d("自尊", "pride", -3); d("驯服", "taming", 2); d("依赖", "dependency", 2); d("心境", "mood", 3); d("抵抗", "resistance", -2);
      pulse = "shiver";
      fixedReply = `${target}被假阳具填满前穴，腰忍不住向内缩了一下——那东西会一直留在体内，直到被取出。`;
      break;
    case "remove_insertable":
      removeInsertables = true;
      pulse = "none";
      fixedReply = `你伸手把塞在${target}体内里的东西一一取了出来，只留下还没平复的喘息。`;
      break;
    default:
      return fail("不认识的补充调教按钮");
  }

  const totalRules = s.rules.length + s.customRules.length;
  if (totalRules < 3) d("娇惯", "spoiling", 2);
  else if (totalRules > 6) d("自尊", "pride", -1);

  // v3.103 节奏层：只在 paceMode 下生效（手交 / 乳交 / 自慰等同样不再一碰就高潮）
  const pace = input.paceMode ? planPacing({ pacing: s.pacing, buttonId: def.id, targetGender, round: input.round }) : null;
  if (pace && pace.note) s.pacing = pace.next;

  // v3.93：情欲值、双方体力、高潮结算（手交/乳交/舔肛/自慰/玩具等补充按钮同样计入）
  const meters = applyEroticMeters({
    targetState: s, actorState: input.actorState, actor, target, round: input.round, nowIso: input.nowIso,
    buttonId: def.id, isSelf, actorGender, targetGender, baseTargetClimax: climax,
    ...(pace && pace.note ? { gainScale: pace.gainScale, suppressBaseClimax: pace.suppressBaseClimax } : {}),
  });
  s = meters.targetState;
  climax = meters.targetClimax || (climax && !pace?.suppressBaseClimax);

  // v3.91：身体事件（内射/受孕/延迟显脉/昏倒）
  const phys = applyPhysiology(s, { round: input.round, actionId: def.id, climax, target, isSelf, actorGender, targetGender });
  let finalReply = fixedReply;
  if (meters.extraReply) finalReply = finalReply ? `${finalReply} ${meters.extraReply}` : meters.extraReply;
  const targetFaintedNow = Boolean(phys.fainted || meters.targetFainted);
  if (targetFaintedNow) finalReply += `……${target}眼前一黑，软软地昏倒下去。`;
  if (phys.pregnancyNotice) finalReply += `\n${phys.pregnancyNotice}`;
  finalReply = adaptTrainingText(finalReply, { target, targetGender, isSelf });
  const finalDeltas = [...deltas, ...(pace?.note ? [pace.note] : []), ...meters.targetDeltas, ...meters.actorDeltas];
  if (phys.creampie) finalDeltas.push("被内射（是否受孕要过些轮次才知）");

  const capsuleLine = `${actor}在暗牢${isSelf ? "对自己" : `对${target}`}执行了「${def.label}」${deltas.length ? `（${deltas.slice(0, 4).join("、")}）` : ""}。`.slice(0, 80);
  return {
    ok: true, state: phys.state, fixedReply: finalReply, deltas: finalDeltas, climax, pulse,
    ruleBreach: ruleBreach ? adaptTrainingText(ruleBreach, { target, targetGender, isSelf }) : undefined,
    capsuleLine,
    fainted: targetFaintedNow, creampie: phys.creampie,
    ...(phys.pregnancyNotice ? { pregnancyNotice: phys.pregnancyNotice } : {}),
    ...(meters.actorState ? { actorState: meters.actorState } : {}),
    ...(meters.actorClimax ? { actorClimax: true } : {}),
    ...(meters.actorFainted ? { actorFainted: true } : {}),
    ...(meters.actorDeltas.length ? { actorDeltas: meters.actorDeltas } : {}),
    ...(insertablePatch ? { insertablePatch } : {}),
    ...(removeInsertables ? { removeInsertables } : {}),
    ...(removeInsertableItem ? { removeInsertableItem } : {}),
    ...(corruptionDelta ? { corruptionDelta } : {}),
  };
}
