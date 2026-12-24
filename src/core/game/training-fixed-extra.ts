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

export type ExtraInsertWhere = "rear" | "front" | "mouth";
export interface ExtraAttireChange {
  insertablePatch?: Array<{ name: string; where: ExtraInsertWhere }>;
  removeInsertables?: boolean;
}

export const EXTRA_TRAINING_BUTTONS: ReadonlyArray<TrainingButtonDef> = Object.freeze([
  { id: "handjob", tab: "sex", label: "抚慰链 · 手交", hint: "固定熟练度提升；熟练≥D- 时触发高潮，无 LLM", pulse: "climax" },
  { id: "titjob", tab: "sex", label: "抚慰链 · 乳交", hint: "协同涨手交/口交熟练；依赖与心境↑", pulse: "climax" },
  { id: "rimming", tab: "sex", label: "口交链 · 舔肛", hint: "口交与肛交熟练同涨；自尊↓、驯服↑", pulse: "shiver" },
  { id: "anal_fisting", tab: "sex", label: "插入链 · 肛拳交", danger: true, hint: "前提：驯服≥35 且肛交熟练≥D-；高消耗、高潮确定", pulse: "climax" },
  { id: "rape_anal", tab: "sex", label: "强迫肛交", danger: true, hint: "低服从可用；无怀孕风险；自尊/绝望↓，畏惧↑", pulse: "hit" },
  { id: "self_masturbation", tab: "sex", label: "让她自慰", hint: "对照「不许自慰」规则当场结算，触发违约或心境↑", pulse: "climax" },
  { id: "insert_plug", tab: "spec", label: "塞入后穴玉塞", hint: "写入体内物（后穴·玉塞），此身/正文/推演持续可见", pulse: "shiver" },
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
}): TrainingOutcome & ExtraAttireChange {
  const def = EXTRA_TRAINING_BUTTONS.find((b) => b.id === input.buttonId);
  const fail = (error: string): TrainingOutcome & ExtraAttireChange => ({
    ok: false, error, state: input.state, fixedReply: "", deltas: [], climax: false, pulse: "none", capsuleLine: "",
  });
  if (!def) return fail("不认识的补充调教按钮");
  const { actor, target } = input;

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
    if ((s.skills[key] || 0) > before) deltas.push(`${SKILL_NAMES[key]}→${gradeOf(s.skills[key] || 0)}`);
  };

  let fixedReply = "";
  let climax = false;
  let pulse: TrainingOutcome["pulse"] = def.pulse || "none";
  let ruleBreach: string | undefined;
  let insertablePatch: ExtraAttireChange["insertablePatch"];
  let removeInsertables: ExtraAttireChange["removeInsertables"];

  switch (def.id) {
    case "handjob":
      addSkill("handjob", 14);
      d("依赖", "dependency", 4); d("抵抗", "resistance", -3); d("驯服", "taming", 3);
      climax = (s.skills.handjob || 0) >= 28;
      fixedReply = `${target}的手法从生涩渐渐变得熟练，呼吸也乱了半拍。`;
      break;
    case "titjob":
      addSkill("handjob", 8); addSkill("oral", 4);
      d("依赖", "dependency", 4); d("心境", "mood", 5); d("抵抗", "resistance", -2);
      climax = (s.skills.handjob || 0) >= 36;
      fixedReply = `${target}红着脸照做，柔软的触感让她自己先垂下眼。`;
      break;
    case "rimming":
      addSkill("anal", 8); addSkill("oral", 5);
      d("自尊", "pride", -5); d("驯服", "taming", 4); d("畏惧", "fear", 3); d("依赖", "dependency", 2);
      fixedReply = `口交链与肛交熟练同涨：${target}皱着眉把脸埋得更低，耳根红透。`;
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

  const capsuleLine = `${actor}在暗牢对${target}执行了「${def.label}」${deltas.length ? `（${deltas.slice(0, 4).join("、")}）` : ""}。`.slice(0, 80);
  return {
    ok: true, state: s, fixedReply, deltas, climax, pulse, ruleBreach, capsuleLine,
    ...(insertablePatch ? { insertablePatch } : {}),
    ...(removeInsertables ? { removeInsertables } : {}),
  };
}
