/**
 * dungeon-interrogation.ts —— 地牢「逼问 · 拷打」情报层（v3.103.0）
 *
 * 斯瑞定调：
 *   「惩罚也做，正常可以只去做惩罚去逼问和拷打情报与装备机缘地点
 *    （真的会有或者有埋伏都有可能）。」
 *
 * 纯函数、零 LLM、零随机源（全部由 target / round / seq / method 哈希驱动，可复现）：
 *   1. 四种逼问手段：施压逼问 / 拷打逼供 / 诈供套话 / 利诱换话；
 *   2. 每手段按目标当前数值（畏惧、驯服、绝望、抵抗、自尊、生命、麻木）决定开不开口；
 *   3. 开口后给出一张线索卡：种类 ∈ 装备 / 机缘 / 地点 / 秘闻；
 *      真假 ∈ 属实 / 空穴来风 / 埋伏（假线索且去查探会中伏）；
 *   4. 真相在「查证」时才揭晓：属实得利；空穴来风白跑；埋伏按查探者扣生命与体力；
 *   5. 线索卡与查证结果存在目标人物卡 trainingState.interrogation 里，跨轮保留。
 */
import type { TrainingState } from "./training-buttons";

export type IntelKind = "equipment" | "fortune" | "location" | "secret";
export const INTEL_KINDS: readonly IntelKind[] = ["equipment", "fortune", "location", "secret"];
export const INTEL_KIND_LABEL: Record<IntelKind, string> = {
  equipment: "装备",
  fortune: "机缘",
  location: "地点",
  secret: "秘闻",
};

export type IntelTruth = "true" | "false" | "trap";
export const INTEL_TRUTH_LABEL: Record<IntelTruth, string> = {
  true: "查证属实",
  false: "空穴来风",
  trap: "中了埋伏",
};

export type InterrogationMethod = "press" | "torture" | "trick" | "bribe";
export interface InterrogationMethodDef {
  id: InterrogationMethod;
  label: string;
  hint: string;
  danger?: boolean;
  pulse: "none" | "shiver" | "hit";
}
/** 审讯台的四个固定按钮（零 LLM）。 */
export const INTERROGATION_METHODS: readonly InterrogationMethodDef[] = Object.freeze([
  { id: "press", label: "施压逼问", hint: "拍案喝问，不伤皮肉：畏惧越高、嘴越松；撬不开就白费唇舌", pulse: "shiver" },
  { id: "torture", label: "拷打逼供", hint: "动刑见血：掉生命与体力，换最高开口率；被拷狠了可能递假话或埋雷", danger: true, pulse: "hit" },
  { id: "trick", label: "诈供套话", hint: "诈他「同伙全招了」：不伤身，套得出藏宝与机缘，但假话与埋伏最多", pulse: "shiver" },
  { id: "bribe", label: "利诱换话", hint: "许以好处换情报：涨依赖与娇惯，换来的话最软，假话也最少", pulse: "none" },
]);

export interface IntelClue {
  id: string;
  kind: IntelKind;
  /** 线索名（如「削铁匕首」） */
  label: string;
  /** 对方给出的具体说法 */
  detail: string;
  /** 真相：查证前 UI 不显示 */
  truth: IntelTruth;
  verified: boolean;
  round: number;
  at: string;
  /** 从谁嘴里撬出来的 */
  from: string;
  method: InterrogationMethod;
}

export interface InterrogationState {
  clues: IntelClue[];
  /** 累计逼问次数（含没开口的） */
  asked: number;
  lastRound: number;
}

export function defaultInterrogationState(): InterrogationState {
  return { clues: [], asked: 0, lastRound: 0 };
}

const KIND_SET = new Set<string>(INTEL_KINDS);
const METHOD_SET = new Set<string>(INTERROGATION_METHODS.map((m) => m.id));
const TRUTH_SET = new Set<string>(["true", "false", "trap"]);

export function normalizeInterrogationState(raw: unknown): InterrogationState {
  const o = (raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {}) as Record<string, unknown>;
  const clues: IntelClue[] = (Array.isArray(o.clues) ? o.clues : [])
    .filter((x) => x && typeof x === "object")
    .map((x) => {
      const c = x as Record<string, unknown>;
      const kind = String(c.kind || "");
      const method = String(c.method || "");
      const truth = String(c.truth || "");
      if (!KIND_SET.has(kind) || !METHOD_SET.has(method) || !TRUTH_SET.has(truth)) return null;
      const label = String(c.label || "").slice(0, 40);
      const detail = String(c.detail || "").slice(0, 160);
      const id = String(c.id || "").slice(0, 80);
      if (!label || !detail || !id) return null;
      return {
        id,
        kind: kind as IntelKind,
        label,
        detail,
        truth: truth as IntelTruth,
        verified: Boolean(c.verified),
        round: Math.max(0, Math.trunc(Number(c.round) || 0)),
        at: String(c.at ?? "").slice(0, 32),
        from: String(c.from ?? "").slice(0, 40),
        method: method as InterrogationMethod,
      } satisfies IntelClue;
    })
    .filter((x): x is IntelClue => Boolean(x))
    .slice(-24);
  return {
    clues,
    asked: Math.max(0, Math.trunc(Number(o.asked) || clues.length)),
    lastRound: Math.max(0, Math.trunc(Number(o.lastRound) || 0)),
  };
}

function clamp100(n: number): number {
  return Math.max(0, Math.min(100, Math.round(n)));
}

function hashStr(s: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

/** mulberry32：同一 seed 序列永远一致（测试可复现）。 */
function rngOf(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pick<T>(arr: readonly T[], i: number): T {
  const n = arr.length;
  return arr[((i % n) + n) % n] as T;
}

interface ClueTemplate {
  label: string;
  detail: string;
}
/** 四类线索的说法池（说法固定，真假由查证揭晓）。 */
export const INTEL_TEMPLATES: Record<IntelKind, readonly ClueTemplate[]> = {
  equipment: [
    { label: "玄铁护腕", detail: "黑市西头废宅的夹墙里，收着一副玄铁护腕。" },
    { label: "削铁匕首", detail: "藏兵洞第三格木匣中，有一柄削铁如泥的短匕。" },
    { label: "铁鳞旧甲", detail: "押运旧车底板下，压着一件铁鳞旧甲。" },
    { label: "灵纹戒指", detail: "当铺死当的匣底，有一枚刻着灵纹的戒指。" },
  ],
  fortune: [
    { label: "老槐埋银", detail: "城隍庙后老槐树下，埋着一坛前朝银锭。" },
    { label: "断崖灵草", detail: "北坡断崖石缝里，生着三株将熟的灵草。" },
    { label: "药王庙丹火", detail: "雨夜药王庙的废丹炉里，还留着一点没熄的丹火余烬。" },
    { label: "古井灵泉", detail: "西巷枯井底下有眼灵泉，月圆时水最清。" },
  ],
  location: [
    { label: "废宅地窖暗门", detail: "西市废宅灶台后的地窖口，有一道暗门。" },
    { label: "赌坊后院地道", detail: "赌坊后院柴房底下，挖着一条通往外街的地道。" },
    { label: "荒祠石阶", detail: "山脚荒祠供桌下，有一级能按动的石阶。" },
    { label: "码头旧仓暗格", detail: "码头旧仓的梁后，藏着个塞满账册的暗格。" },
  ],
  secret: [
    { label: "守夜换班的空档", detail: "守夜换班在子时三刻，那半炷香里无人巡更。" },
    { label: "库房钥匙的去处", detail: "库房的钥匙，被管事藏在腰间香囊里。" },
    { label: "黑市的暗语", detail: "进黑市要说的暗语三日一换，逢五用「问茶」。" },
    { label: "账房先生的把柄", detail: "账房先生私吞过一笔灵石，凭据压在他床头柜下。" },
  ],
};

const METHOD_LABEL: Record<InterrogationMethod, string> = {
  press: "施压逼问",
  torture: "拷打逼供",
  trick: "诈供套话",
  bribe: "利诱换话",
};

export interface InterrogateInput {
  state: TrainingState;
  target: string;
  round: number;
  seq: number;
  method: InterrogationMethod;
  kindHint?: IntelKind;
  at?: string;
}

export interface InterrogateResult {
  ok: boolean;
  error?: string;
  state: TrainingState;
  deltas: string[];
  reply: string;
  pulse: "none" | "shiver" | "hit";
  clue?: IntelClue;
  refused: boolean;
  capsuleLine: string;
}

/** 决定这一问开不开口：数值都来自目标人物卡的确定性调教轴。 */
export function interrogationWill(state: TrainingState, method: InterrogationMethod): number {
  const bonus = method === "torture" ? 30 : method === "press" ? 14 : method === "bribe" ? 10 : 8;
  let will = state.fear * 0.42 + state.taming * 0.34 + state.despair * 0.26 + bonus
    - state.resistance * 0.55 - state.pride * 0.16
    + Math.max(0, 100 - state.health) * 0.08;
  if (state.numb) will -= 8;
  return Math.round(will * 10) / 10;
}

/** 开口阈值：拷打几乎总能撬开一点，其余手段看调教程度。 */
export function interrogationSpeakThreshold(method: InterrogationMethod): number {
  return method === "torture" ? -2 : 10;
}

export function applyInterrogation(input: InterrogateInput): InterrogateResult {
  const { state, target, method } = input;
  const round = Math.max(0, Math.trunc(Number(input.round) || 0));
  const seq = Math.max(1, Math.trunc(Number(input.seq) || 1));
  const at = String(input.at || new Date().toISOString()).slice(0, 32);
  const def = INTERROGATION_METHODS.find((m) => m.id === method);
  if (!def) {
    return { ok: false, error: "不认识的逼问手段。", state, deltas: [], reply: "", pulse: "none", refused: false, capsuleLine: "" };
  }
  if (state.fainted) {
    return { ok: false, error: "对方已经昏过去了——先让 TA 醒来（洗浴/休整）再问。", state, deltas: [], reply: "", pulse: "none", refused: false, capsuleLine: "" };
  }
  if (method === "torture" && state.health <= 30) {
    return { ok: false, error: "再拷打下去人要没命了——先让 TA 缓过来（洗浴/休整/安抚）再问。", state, deltas: [], reply: "", pulse: "none", refused: false, capsuleLine: "" };
  }

  const next: TrainingState = { ...state };
  const deltas: string[] = [];
  const bump = (key: "fear" | "pride" | "resistance" | "taming" | "despair" | "stamina" | "health" | "spoiling" | "dependency" | "mood", d: number, label: string) => {
    const before = next[key];
    next[key] = clamp100(before + d);
    const diff = next[key] - before;
    if (diff !== 0) deltas.push(`${label} ${diff > 0 ? "+" : ""}${diff}`);
  };

  const will = interrogationWill(state, method);
  const speaks = will >= interrogationSpeakThreshold(method);

  // 手段本身的确定性代价（无论开不开口）
  if (method === "press") {
    bump("fear", 3, "畏惧");
    bump("pride", -1, "自尊");
  } else if (method === "torture") {
    bump("health", -6, "生命");
    bump("stamina", -8, "体力");
    bump("fear", 5, "畏惧");
    bump("despair", 2, "绝望");
    bump("pride", -2, "自尊");
    const painBefore = next.pain ?? 0;
    next.pain = clamp100(painBefore + 8);
    if (next.pain > painBefore) deltas.push(`痛感 +${next.pain - painBefore}`);
  } else if (method === "trick") {
    bump("mood", -2, "心境");
  } else {
    bump("spoiling", 2, "娇惯");
    bump("dependency", 1, "依赖");
    bump("mood", 1, "心境");
  }

  const asked = (state.interrogation?.asked ?? 0) + 1;
  let clue: IntelClue | undefined;
  let refused = false;
  let reply = "";

  if (!speaks) {
    refused = true;
    if (method === "torture") {
      bump("pride", 1, "自尊");
      reply = "鞭子落下去，对方只是把牙咬得更紧：「……打死我也就只有这句话。」";
    } else if (method === "bribe") {
      bump("mood", -2, "心境");
      reply = "对方瞥了一眼许下的好处，冷笑一声：「这点东西，就想买我的话？」";
    } else {
      bump("resistance", 2, "抵抗");
      reply = `「……我什么都不知道。」${target}把嘴闭得严严实实，半个字也不肯漏。`;
    }
  } else {
    const kind: IntelKind = input.kindHint && KIND_SET.has(input.kindHint)
      ? input.kindHint
      : pick(INTEL_KINDS, hashStr(`${target}|${seq}`) % INTEL_KINDS.length);
    const tpl = pick(INTEL_TEMPLATES[kind], hashStr(`${target}|${round}|${seq}|${kind}`) % INTEL_TEMPLATES[kind].length);
    const roll = rngOf(hashStr(`${target}|${round}|${seq}|${method}`))();
    const high = will >= 34;
    let truth: IntelTruth;
    if (method === "torture") {
      truth = high ? (roll < 0.86 ? "true" : "trap") : roll < 0.55 ? "true" : roll < 0.8 ? "false" : "trap";
    } else if (method === "trick") {
      truth = high ? (roll < 0.55 ? "true" : roll < 0.75 ? "false" : "trap") : roll < 0.32 ? "true" : roll < 0.58 ? "false" : "trap";
    } else if (method === "bribe") {
      truth = high ? (roll < 0.85 ? "true" : "false") : roll < 0.68 ? "true" : "false";
    } else {
      truth = high ? (roll < 0.78 ? "true" : roll < 0.92 ? "false" : "trap") : roll < 0.5 ? "true" : roll < 0.8 ? "false" : "trap";
    }
    // 秘闻没有「地点」可设伏：埋伏降级为空穴来风
    if (kind === "secret" && truth === "trap") truth = "false";

    const id = `${hashStr(`${target}|${round}|${seq}|${kind}`).toString(36)}-${seq}-${round}`;
    clue = {
      id,
      kind,
      label: tpl.label,
      detail: tpl.detail,
      truth,
      verified: false,
      round,
      at,
      from: target,
      method,
    };
    if (truth === "true") {
      reply = `对方被逼到这份上，终于松了口：「${tpl.detail}」`;
    } else if (truth === "false") {
      reply = `对方眼神闪了闪，报出一个去处：「${tpl.detail}」听着像那么回事——真假却难说。`;
    } else {
      reply = `对方报出一个去处，说得太顺了：「${tpl.detail}」顺得像早就备好的说辞——那地方，说不定正张着口袋等你去钻。`;
    }
  }

  const prevLog = state.interrogation?.clues ?? [];
  next.interrogation = {
    clues: clue ? [...prevLog, clue].slice(-24) : prevLog,
    asked,
    lastRound: round,
  };

  const verdictWord = refused ? "咬紧牙关没开口" : clue?.truth === "true" ? `招出 ${clue.label}` : clue?.truth === "false" ? `递了条假线索 ${clue?.label}` : `给了一条像模像样的线索 ${clue?.label}，多半有诈`;
  const capsuleLine = `逼问（${METHOD_LABEL[method]}）${target}：${verdictWord}`;
  return {
    ok: true,
    state: next,
    deltas,
    reply,
    pulse: refused ? "shiver" : def.pulse,
    clue,
    refused,
    capsuleLine,
  };
}

export interface VerifyResult {
  ok: boolean;
  error?: string;
  state: TrainingState;
  clue?: IntelClue;
  outcome?: IntelTruth;
  reply: string;
  deltas: string[];
  /** 埋伏：查探者（玩家/施动者）扣生命与体力 */
  actorDamage?: { health: number; stamina: number };
  capsuleLine: string;
  pulse: "none" | "hit";
}

/** 查证一条线索：揭晓真相并落盘。埋伏会返回查探者的损伤。 */
export function verifyInterrogationClue(state: TrainingState, clueId: string): VerifyResult {
  const clues = state.interrogation?.clues ?? [];
  const found = clues.find((c) => c.id === clueId);
  if (!found) {
    return { ok: false, error: "没有这条线索。", state, reply: "", deltas: [], capsuleLine: "", pulse: "none" };
  }
  if (found.verified) {
    return { ok: false, error: "这条线索已经查证过了。", state, reply: "", deltas: [], capsuleLine: "", pulse: "none" };
  }
  const updated: IntelClue = { ...found, verified: true };
  const next: TrainingState = {
    ...state,
    interrogation: {
      clues: clues.map((c) => (c.id === clueId ? updated : c)),
      asked: state.interrogation?.asked ?? clues.length,
      lastRound: state.interrogation?.lastRound ?? 0,
    },
  };
  let reply: string;
  let deltas: string[];
  let actorDamage: { health: number; stamina: number } | undefined;
  if (found.truth === "true") {
    reply = `【查证属实】按线索找过去：${found.detail} 东西确实在——这趟没白跑。`;
    deltas = ["线索到手"];
  } else if (found.truth === "false") {
    reply = `【空穴来风】按「${found.label}」的说法找了一圈，什么也没有——白跑一趟。`;
    deltas = ["白跑一趟"];
  } else {
    reply = `【中了埋伏】按「${found.label}」的线索摸过去，暗处忽然杀出人来！你挨了一记：生命 -6、体力 -6。`;
    deltas = ["生命 -6", "体力 -6"];
    actorDamage = { health: 6, stamina: 6 };
  }
  return {
    ok: true,
    state: next,
    clue: updated,
    outcome: found.truth,
    reply,
    deltas,
    ...(actorDamage ? { actorDamage } : {}),
    capsuleLine: `查证线索「${found.label}」：${INTEL_TRUTH_LABEL[found.truth]}`,
    pulse: found.truth === "trap" ? "hit" : "none",
  };
}

/** 给 UI 用的线索统计（没有线索时全 0）。 */
export function interrogationSummary(state: TrainingState): { total: number; pending: number; verified: number; traps: number } {
  const clues = state.interrogation?.clues ?? [];
  return {
    total: clues.length,
    pending: clues.filter((c) => !c.verified).length,
    verified: clues.filter((c) => c.verified).length,
    traps: clues.filter((c) => c.verified && c.truth === "trap").length,
  };
}
