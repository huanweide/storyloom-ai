/**
 * 交互界面的「攻击模式」（v3.54.0）
 *  - 可对左右手、左右脚、左右臂、左右腿下手：废掉 / 砍下 / 折断 / 贯穿（以及玩家自定义的手法）。
 *  - 门槛：对方被制住（束缚，或已被摆成压制姿态）→ 可以下手；或者实力差距极大（战力 ≥ 对方 2.5 倍）→ 可以硬来。
 *    否则落不实。
 *  - 落下后写进人物卡 attire.wounds（与衣装/姿态/束缚同一份，主叙事与画像描述都看得见），并记一条 notable 事件。
 */
import type { AttireState, AttireWound } from "./attire";
import type { RelationDelta } from "./relation-state";

export type AttackKind = AttireWound["kind"];

export interface BodyPart {
  id: string;
  label: string;
  /** 部位所属的肢体（左右 + 种类），用于提示词 */
  limb: "hand" | "foot" | "arm" | "leg";
  side: "left" | "right";
}

export const BODY_PARTS: BodyPart[] = [
  { id: "leftHand", label: "左手", limb: "hand", side: "left" },
  { id: "rightHand", label: "右手", limb: "hand", side: "right" },
  { id: "leftFoot", label: "左脚", limb: "foot", side: "left" },
  { id: "rightFoot", label: "右脚", limb: "foot", side: "right" },
  { id: "leftArm", label: "左臂", limb: "arm", side: "left" },
  { id: "rightArm", label: "右臂", limb: "arm", side: "right" },
  { id: "leftLeg", label: "左腿", limb: "leg", side: "left" },
  { id: "rightLeg", label: "右腿", limb: "leg", side: "right" },
];

export function bodyPartOf(id: string): BodyPart | null {
  return BODY_PARTS.find((p) => p.id === id) || null;
}

export interface AttackMethod {
  id: string;
  label: string;
  kind: AttackKind;
  /** 这一手落在身上是什么样（进提示词、也进伤情描述） */
  desc: string;
}

/** 内置手法（玩家可在界面里再加自定义的，存浏览器本地） */
export const ATTACK_METHODS: AttackMethod[] = [
  { id: "cripple", label: "废掉", kind: "cripple", desc: "把这条肢体的筋骨废了——形状还在，却再也使不上力、握不住东西、站不稳" },
  { id: "sever", label: "砍下", kind: "sever", desc: "把这条肢体齐根斩断——血喷涌而出，断处露出白骨，从此少了一截" },
  { id: "break", label: "折断", kind: "break", desc: "把这条肢体的骨头硬生生折断——骨茬错位、弯成不自然的角度" },
  { id: "pierce", label: "贯穿", kind: "pierce", desc: "用利器把这条肢体钉穿——血顺着刃口往下淌" },
];

export function methodOf(id: string, custom: AttackMethod[] = []): AttackMethod | null {
  return [...ATTACK_METHODS, ...custom].find((m) => m.id === id) || null;
}

/** 自定义手法的归一（存 localStorage：只留 id/label/kind/desc，最长 12 个） */
export function normalizeCustomMethods(raw: unknown): AttackMethod[] {
  if (!Array.isArray(raw)) return [];
  const out: AttackMethod[] = [];
  for (const x of raw) {
    if (!x || typeof x !== "object") continue;
    const o = x as Record<string, unknown>;
    const label = String(o.label || "").trim().slice(0, 10);
    if (!label) continue;
    const kindRaw = String(o.kind || "other");
    const kind: AttackKind = ["cripple", "sever", "break", "pierce", "other"].includes(kindRaw) ? (kindRaw as AttackKind) : "other";
    out.push({ id: String(o.id || `c_${out.length}`).slice(0, 24), label, kind, desc: String(o.desc || "").trim().slice(0, 80) || `用「${label}」这一手落在对方身上` });
    if (out.length >= 12) break;
  }
  return out;
}

export interface AttackGateInput {
  isSelf: boolean;
  targetAttire: AttireState;
  attackerSheet?: Record<string, any>;
  targetSheet?: Record<string, any>;
}
export interface AttackGateResult {
  allowed: boolean;
  via?: "control" | "gap";
  controlled: boolean;
  powerGap: number;
  reason: string;
}

const POWER_KEYS = ["战力", "power", "combatPower", "combat_power", "strength", "force", "attack", "攻击力", "修为", "cultivation", "cultivationLevel", "realmIndex", "内力", "灵力", "真气"];
/** 从人物卡里尽量读出一个战力数（没有就 0，表示「看不出深浅」） */
export function powerOf(sheet: Record<string, any> | undefined | null): number {
  if (!sheet || typeof sheet !== "object") return 0;
  for (const k of POWER_KEYS) {
    const v = (sheet as any)[k];
    if (typeof v === "number" && Number.isFinite(v) && v > 0) return v;
    if (typeof v === "string") {
      const m = v.replace(/,/g, "").match(/(\d+(?:\.\d+)?)/);
      if (m) return Number(m[1]);
    }
  }
  const stats = (sheet as any).stats;
  if (stats && typeof stats === "object") {
    const v = Number(stats.power ?? stats.attack ?? stats.strength ?? NaN);
    if (Number.isFinite(v) && v > 0) return v;
  }
  return 0;
}

/** 已被制住的姿态（压制/被迫张开/反剪等） */
export const SUBDUED_POSES = ["prostrate", "bend", "lie", "spread", "legsUp", "armsBack", "kneel"];
export const POWER_GAP_RATIO = 2.5;

/**
 * 攻击门槛：被制住（束缚 / 压制姿态）就能下手；或者实力差距极大（战力 ≥ 对方 2.5 倍）才能硬来。
 */
export function attackGate(input: AttackGateInput): AttackGateResult {
  if (input.isSelf) return { allowed: false, controlled: false, powerGap: 0, reason: "这一手不能落在自己身上。" };
  const a = input.targetAttire;
  const restrained = Array.isArray(a.restraints) && a.restraints.length > 0;
  const posed = !!a.pose && SUBDUED_POSES.includes(a.pose);
  const controlled = restrained || posed;
  if (controlled) return { allowed: true, via: "control", controlled: true, powerGap: 0, reason: restrained ? "她被束缚住了，动弹不得——这一手落得实。" : "她被摆成了压制的姿态，一时挣扎不开——这一手落得实。" };
  const meP = powerOf(input.attackerSheet);
  const tarP = powerOf(input.targetSheet);
  const gap = meP > 0 && tarP > 0 ? meP / tarP : 0;
  if (gap >= POWER_GAP_RATIO) return { allowed: true, via: "gap", controlled: false, powerGap: Math.round(gap * 100) / 100, reason: `你比她强出太多（战力约 ${Math.round(gap * 10) / 10} 倍），她连你的手都碰不到——这一手落得实。` };
  return {
    allowed: false,
    controlled: false,
    powerGap: Math.round(gap * 100) / 100,
    reason: "她没被制住，你们实力也差得不够远——这一手落不实。先把人缚住／压制住，或者等实力远超时再下手。",
  };
}

export interface ApplyAttackInput {
  partId: string;
  method: AttackMethod;
  now?: number;
}
export type AttackResult =
  | { ok: true; attire: AttireState; wound: AttireWound; line: string }
  | { ok: false; error: string };

/** 把这一手落在对方身上：同一部位旧伤被新伤覆盖，最多 16 条 */
export function applyAttack(attire: AttireState, input: ApplyAttackInput): AttackResult {
  const part = bodyPartOf(input.partId);
  if (!part) return { ok: false, error: "没有这个部位。" };
  const method = input.method;
  if (!method || !String(method.label || "").trim()) return { ok: false, error: "没有这种手法。" };
  const now = input.now ?? Date.now();
  const wound: AttireWound = {
    id: `${part.id}_${now}`,
    part: part.id,
    partLabel: part.label,
    method: method.label,
    kind: method.kind,
    at: now,
  };
  const kept = (attire.wounds || []).filter((w) => w.part !== part.id);
  const wounds = [...kept, wound].slice(-16);
  const before = { ...attire };
  // 复用一份纯手工拷贝（避免依赖 attire.ts 的内部 copyAttire）
  const next: AttireState = {
    ...attire,
    worn: { ...attire.worn },
    off: { ...attire.off },
    insertables: [...attire.insertables],
    ...(attire.pose ? { pose: attire.pose } : {}),
    ...(attire.restraints ? { restraints: [...attire.restraints] } : {}),
    ...(attire.marks ? { marks: attire.marks.map((m) => ({ ...m })) } : {}),
    wounds,
  };
  void before;
  return { ok: true, attire: next, wound, line: `${method.label}${part.label}` };
}

/** 一句事件：「阮白对顾砚——砍下右手」 */
export function attackEventLine(me: string, target: string, isSelf: boolean, wound: AttireWound): string {
  return `${me}${isSelf ? "对自己" : `对${target}`}——${wound.method}${wound.partLabel}`;
}

/** 伤情一句话（界面标牌用） */
export function woundLine(w: Pick<AttireWound, "partLabel" | "method">): string {
  return `${w.method}${w.partLabel}`;
}

/**
 * 攻击不是「只落伤」：重创必须推高畏惧、拉低信任与情动，并留下世界记忆。
 * 严重度按手法分档（sever 最重，cripple/break 次之，pierce 再次，other 最轻）。
 */
export function attackRelationDelta(wound: Pick<AttireWound, "kind">): { delta: RelationDelta; note: string; severe: boolean } {
  switch (wound.kind) {
    case "sever":
      return { delta: { fear: 18, trust: -14, affection: -8, desire: -6 }, note: "那一刀落下，那一截从此没了——她怕你，也再不敢把心交给你。", severe: true };
    case "break":
      return { delta: { fear: 14, trust: -11, affection: -6, desire: -4 }, note: "骨头被硬生生折断——痛让她记牢了是谁动的手。", severe: true };
    case "cripple":
      return { delta: { fear: 12, trust: -9, affection: -5, desire: -3 }, note: "一条肢体再也使不上力——她看你的眼神里多了惧意。", severe: true };
    case "pierce":
      return { delta: { fear: 10, trust: -7, affection: -4, desire: -2 }, note: "利器贯穿皮肉——血和痛都替你记着这一笔。", severe: true };
    default:
      return { delta: { fear: 6, trust: -5, affection: -2, desire: -1 }, note: "这一下落在她身上，她往后更防着你了。", severe: false };
  }
}

/** 世界事件类型：sever/break/cripple/pierce 记为 severe_wound 供关系网络传播；自定义其他记 fight。 */
export function attackEventKind(wound: Pick<AttireWound, "kind">): "severe_wound" | "fight" {
  return wound.kind === "other" ? "fight" : "severe_wound";
}

export interface AttackPromptInput {
  me: string;
  target: string;
  isSelf: boolean;
  bondLabel: string;
  actionLine: string;
  attireLine: string;
  persona?: string;
  tendencyLine?: string;
  round: number;
  methodDesc?: string;
  /** 人物卡性别对应的第三人称（他/她），修「男角色被写成她」；缺省保持旧行为「她」 */
  pronoun?: string;
  /** 当前全部伤势（旧伤+这一手），明确写进提示词，防「废左腿叫成左手」 */
  currentWounds?: Array<Pick<AttireWound, "partLabel" | "method" | "kind">>;
}
/** 她挨了这一下之后的当场反应（写实、痛、按她的性子来，不通用） */
export function buildAttackPrompt(input: AttackPromptInput): { system: string; user: string } {
  const { me, target, isSelf } = input;
  const ta = String(input.pronoun || "她").trim() || "她";
  const woundsLine = (input.currentWounds || []).length
    ? input.currentWounds!.map((w) => `${w.method}${w.partLabel}`).join("、")
    : "";
  const system = [
    "你是这场互动叙事的「当场反应」写手：此刻演的是「" + target + "」被「" + me + "」" + input.actionLine.replace(`${me}对${target}——`, "") + "时的当场反应。",
    `用第一人称（“我”）写${target}，不许替${me}说话，不许写${me}的心理。`,
    `要写实、要具体到这一手落在哪个部位：痛、惊、怒、怕、求饶、咒骂、眼前发黑、身子痉挛或脱力……按${ta}的身份与性子来，不许套话，不要通用反应。`,
    "衣着、束缚、伤一律以给出的【此刻衣着与身体状态】为准：上面没写的绳索、捆绑、衣物不许凭空添。",
    `人物卡性别是固定的：用「${ta}」称呼${target}，不许写错性别、不许给男角色套裙摆；称呼与衣着只按下面给的设定。`,
    "这一手落下后，身体上真实的伤是上面「伤：」那一行列出的全部——刚才说的部位与旧伤以那一行为准；不要把左腿叫成左手、把旧伤部位说混。",
    input.methodDesc ? `这一手是什么：${input.methodDesc}。` : "",
    `输出 JSON：{"npcSay":"${ta}说出口的话或痛呼（可含动作，一到三句）","npcBody":"${ta}身体此刻的具体反应（五十到九十字）","mood":"四个字以内的情绪","scene":"旁人看到的一句话（可选）"}。只输出 JSON。`,
  ].filter(Boolean).join("\n");
  const user = [
    `【人物】${target}${input.persona ? `：${input.persona}` : "（人物卡未详）"}；与${me}的关系：${input.bondLabel}。${input.tendencyLine ? `\n【${ta}的声名与本性】${input.tendencyLine}` : ""}`,
    `【此刻衣着与身体状态】\n${input.attireLine}`,
    ...(woundsLine ? [`【这一下之后的全部伤势（以这一行为准）】${woundsLine}`] : []),
    `【动作】${input.actionLine}（第 ${input.round} 轮）`,
    `请写${target}挨了这一下之后的当场反应（用「${ta}」，不要写错部位）。`,
  ].join("\n\n");
  return { system, user };
}

/** 解析模型回执的 JSON（失败返回 null） */
export function parseAttackReaction(raw: string): { npcSay: string; npcBody: string; mood: string; scene?: string } | null {
  const t = String(raw || "").trim();
  if (!t) return null;
  const a = t.indexOf("{");
  const b = t.lastIndexOf("}");
  if (a < 0 || b <= a) return null;
  try {
    const j = JSON.parse(t.slice(a, b + 1));
    const npcSay = String(j.npcSay || "").trim();
    const npcBody = String(j.npcBody || "").trim();
    if (!npcSay && !npcBody) return null;
    return { npcSay: npcSay || "……", npcBody: npcBody || "", mood: String(j.mood || "痛极").trim(), ...(j.scene ? { scene: String(j.scene).trim() } : {}) };
  } catch {
    return null;
  }
}

/** 模型调不通时的保底：按手法与部位给出不同的反应（不通用） */
export function stockAttackReaction(wound: Pick<AttireWound, "partLabel" | "method" | "kind">, target: string, isSelf: boolean, opts?: { pronoun?: string }): { npcSay: string; npcBody: string; mood: string } {
  const p = wound.partLabel;
  const ta = String(opts?.pronoun || "她");
  switch (wound.kind) {
    case "sever":
      return {
        npcSay: `……我的${p}——！！`,
        npcBody: `那一下来得太快。${p}齐根断开，血喷涌而出，溅红了衣襟；${ta}整个人晃了晃，牙关咬得咯咯响，视线发黑。`,
        mood: "剧痛惊骇",
      };
    case "cripple":
      return {
        npcSay: `我的${p}……动不了了……！`,
        npcBody: `${p}软软地垂着，${ta}想握一下、撑一下，却一点力也使不上；冷汗顺着额角往下淌，身子止不住地发抖。`,
        mood: "痛极无力",
      };
    case "break":
      return {
        npcSay: `呃啊——${p}断了、断了……！`,
        npcBody: `${p}被折成一个不自然的角度，骨茬在里面咯吱作响；${ta}倒抽一口冷气，脸白得没了血色。`,
        mood: "剧痛失声",
      };
    case "pierce":
      return {
        npcSay: `唔……${p}……被钉穿了……`,
        npcBody: `利器贯穿${p}，血顺着刃口一滴一滴往下落；${ta}猛地一颤，呼吸又急又浅。`,
        mood: "剧痛难当",
      };
    default:
      return {
        npcSay: `……${p}！`,
        npcBody: `${p}上传来一阵钻心的疼，${ta}身子一缩，眼角都逼出了泪。`,
        mood: "痛楚难当",
      };
  }
}
