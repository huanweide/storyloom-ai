/**
 * v3.92.0 · 调教系统的性别 / 自调适配（纯函数，前后端共用）
 *
 * 三条硬规则：
 *   1. 自己调教自己（isSelf）绝不能内射自己、绝不能受孕；
 *   2. 自调只开放独处可完成的项目（束缚、体罚、自慰、玩具、露出训练、洗浴、工作、规矩、交谈）；
 *      需要第二具身体或把对方当对象带出门/挂牌的项目一律锁掉；
 *   3. 男体没有阴部 / 前穴 / 受孕线：舔阴、前穴性交、前穴强迫、前穴自愿、乳交、前穴假阳具锁掉，
 *      只保留手交、口交、后穴肛交、后穴玉塞、自慰、体罚、露出等通用项目。
 *   代词随性别切换（她 / 他），自调时把对目标的名字称呼换成「你 / 自己」。
 */

export type TrainingGender = "female" | "male";

/** 宽容解析人物卡性别；缺省按 role 给兼容默认（目标=女、施加者=男，保持旧用例行为）。 */
export function normalizeTrainingGender(raw: unknown, fallback: TrainingGender = "female"): TrainingGender {
  const s = String(raw ?? "").trim().toLowerCase();
  if (["male", "m", "man", "boy", "男", "男性", "男生", "男子"].includes(s)) return "male";
  if (["female", "f", "woman", "girl", "女", "女性", "女生", "女子"].includes(s)) return "female";
  return fallback;
}

export function resolveActorGender(raw: unknown): TrainingGender {
  return normalizeTrainingGender(raw, "male");
}

export function resolveTargetGender(raw: unknown): TrainingGender {
  return normalizeTrainingGender(raw, "female");
}

export function trainingPronoun(gender: unknown): "她" | "他" {
  return normalizeTrainingGender(gender, "female") === "male" ? "他" : "她";
}

/** 只有「非自调、施加者为男、目标为女」才可能有精液进入 / 受孕。 */
export function canInseminate(gender: { isSelf?: boolean; actorGender?: unknown; targetGender?: unknown }): boolean {
  if (gender.isSelf) return false;
  return resolveActorGender(gender.actorGender) === "male" && resolveTargetGender(gender.targetGender) === "female";
}

/** 自调不可用：需要第二人、对向身体、或把自己当奴隶/约会对象的事项。 */
const SELF_LOCKED: Record<string, string> = {
  footjob: "自调不能对自己足交——需要另一个人配合。",
  handjob: "自调不能对自己手交——需要另一个人配合。",
  oral: "自调不能对自己口交——需要另一个人配合。",
  deepthroat: "自调做不了深喉——需要另一个人配合。",
  cunnilingus: "自调舔不到自己——需要另一个人配合。",
  titjob: "自调不能对自己乳交——需要另一个人配合。",
  rimming: "自调舔不到自己——需要另一个人配合。",
  vaginal: "自调没有第二个人可以插入——请用玩具或自慰。",
  anal: "自调没有第二个人可以插入——请用后穴玉塞。",
  rape: "自调不能对自己强迫——这条项目锁死。",
  rape_anal: "自调不能对自己强迫——这条项目锁死。",
  voluntary_sex: "自调没有第二个人——这条双人项目不可用。",
  anal_fisting: "自调不能对自己做肛拳交——需要另一个人配合。",
  date_out: "自调不能把自己当约会对象带出门。",
  forced_witness: "需要押着另一人去旁观——自调锁死。",
  brand: "不能把自己挂牌出售——自调不做烙印。",
};

/** 男体没有的解剖 / 受孕线：对应项目不可用。 */
const MALE_TARGET_LOCKED: Record<string, string> = {
  cunnilingus: "男体没有阴部——舔阴不适用，可改口交链。",
  vaginal: "男体没有前穴也不受孕——性交请改用「插入链 · 肛交」。",
  rape: "男体没有前穴——强迫请改用「强迫肛交」。",
  voluntary_sex: "男体没有前穴——自愿线请用肛交或自慰。",
  titjob: "男体没有乳房——乳交不适用，可改用手交。",
  insert_dildo: "男体没有前穴——不能塞前穴假阳具，可改用后穴玉塞。",
};

export interface TrainingLockTarget {
  buttonId: string;
  isSelf?: boolean;
  targetGender?: unknown;
  /** v3.93：施加者性别（骑乘位 / 素股需要女施主跨坐、夹住男体） */
  actorGender?: unknown;
}

/** 返回锁原因；null = 可执行。 */
export function trainingButtonLock(target: TrainingLockTarget): string | null {
  const id = String(target.buttonId || "");
  const isSelf = Boolean(target.isSelf);
  const targetGender = resolveTargetGender(target.targetGender);
  const actorGender = resolveActorGender(target.actorGender);
  // v3.93：女施主 × 男体的双人向项目（寸止 / 骑乘 / 素股）
  if (id === "cowgirl") {
    if (isSelf) return "自调不能跨坐自己——骑乘位需要女施主与男体配合。";
    if (targetGender !== "male") return "骑乘位只对男体开放——需要女施主跨坐男体腰上。";
    if (actorGender !== "female") return "骑乘位需要女施主来主导——施加者必须是女性。";
    return null;
  }
  if (id === "intercrural") {
    if (isSelf) return "自调不能对自己素股——需要另一个人配合。";
    if (targetGender !== "male") return "素股只对男体开放——需要女施主用腿根夹住摩擦。";
    if (actorGender !== "female") return "素股需要女施主主动用腿根配合——施加者必须是女性。";
    return null;
  }
  if (id === "edge_start" || id === "edge_stroke" || id === "edge_hold" || id === "edge_abort") {
    if (isSelf) return "寸止挑战是双人游戏——自调不能对自己寸止。";
    if (targetGender !== "male") return "寸止挑战只对男体开放——用来掌控他的射精值。";
    if (actorGender !== "female") return "寸止挑战需要女施主来主导——施加者必须是女性。";
    return null;
  }
  // v3.97：男体专属的乳首责 / 囊袋抚弄 / 前列腺按摩（女施主主动，双人）
  if (id === "nipple_play" || id === "ball_massage" || id === "prostate_massage") {
    if (isSelf) return "这是女施主对男体的双人调教项目——自调不可用。";
    if (targetGender !== "male") return "这几个项目只对男体开放——用来撩拨他的乳首、囊袋或前列腺。";
    if (actorGender !== "female") return "这些项目需要女施主来主导——施加者必须是女性。";
    return null;
  }
  if (target.isSelf && SELF_LOCKED[id]) return SELF_LOCKED[id];
  if (resolveTargetGender(target.targetGender) === "male" && MALE_TARGET_LOCKED[id]) return MALE_TARGET_LOCKED[id];
  return null;
}

/** v3.103：按钮的性别归属——女体专属 / 男体专属 / 通用。斯瑞要求男女按钮分立，不再混排一锅。 */
export type TrainingAudience = "female" | "male" | "any";

/** 女体专属：男体没有的解剖线（前穴 / 乳房 / 阴部）。 */
const FEMALE_ONLY_BUTTONS = new Set<string>([
  "cunnilingus", "vaginal", "rape", "voluntary_sex", "titjob", "insert_dildo",
]);
/** 男体专属：女施主对男体的项目（骑乘 / 素股 / 寸止 / 乳首 / 囊袋 / 前列腺）。 */
const MALE_ONLY_BUTTONS = new Set<string>([
  "cowgirl", "intercrural", "edge_start", "edge_stroke", "edge_hold", "edge_abort",
  "nipple_play", "ball_massage", "prostate_massage",
]);

export function trainingButtonAudience(buttonId: string): TrainingAudience {
  const id = String(buttonId || "");
  if (MALE_ONLY_BUTTONS.has(id)) return "male";
  if (FEMALE_ONLY_BUTTONS.has(id)) return "female";
  return "any";
}

/**
 * 按目标性别把按钮分成「该性别的专属组」与「通用组」。
 * 另一性别的专属按钮直接不出现（不是灰掉占位），保证男女按钮各自独立成组。
 */
export function partitionTrainingButtons<T extends { id: string }>(
  buttons: ReadonlyArray<T>,
  targetGender: unknown,
): { exclusive: T[]; shared: T[]; audience: TrainingGender; exclusiveLabel: string } {
  const audience = resolveTargetGender(targetGender);
  const exclusive: T[] = [];
  const shared: T[] = [];
  for (const b of buttons) {
    const a = trainingButtonAudience(b.id);
    if (a === "any") shared.push(b);
    else if (a === audience) exclusive.push(b);
  }
  return {
    exclusive,
    shared,
    audience,
    exclusiveLabel: audience === "male" ? "他 · 男体专属按钮" : "她 · 女体专属按钮",
  };
}

/** 把固定回应里的「她」按目标性别换掉；自调时把目标名字换成「你」。 */
export function adaptTrainingText(text: string, opts: { target?: string; targetGender?: unknown; isSelf?: boolean }): string {
  let out = String(text ?? "");
  if (resolveTargetGender(opts.targetGender) === "male") out = out.replace(/她/g, "他");
  if (opts.isSelf && opts.target) out = out.split(opts.target).join("你");
  return out;
}
