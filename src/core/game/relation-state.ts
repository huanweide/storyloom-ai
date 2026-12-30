/**
 * 关系状态（v3.74.0）
 *
 * 斯瑞要的不是两套后端，而是同一份「她此刻怎么看你」在界面上的两种走法：
 *   说服：好感与信任够了，并且她真的被你说服、记住了这份答应；
 *   囚禁：她人被留在这里，嘴上未必服——可以碰，但每一下都有代价与回声。
 * 关系轴（好感 / 信任 / 情动 / 畏惧）、被说服的记忆、被囚的事实、外界压力、最近变化和聊天都收在这一份纯状态里。
 * 只算数、只造视图，不碰 IO；读写与模型回话由路由负责。
 */

export interface RelationAxes {
  affection: number;
  trust: number;
  desire: number;
  fear: number;
}

export type RelationAxisId = keyof RelationAxes;
export type RelationDelta = Partial<RelationAxes>;
export type RelationPath = "persuasion" | "captivity" | "self";

export interface RelationLogEntry {
  at: string;
  kind: string;
  text: string;
  deltas: RelationDelta;
}

export interface RelationChatMsg {
  at: string;
  role: "you" | "her";
  text: string;
}

export interface RelationState {
  axes: RelationAxes;
  persuaded: boolean;
  persuadedAt?: string;
  persuasionNote?: string;
  imprisoned: boolean;
  /** v3.82.0：被杀死后不可再交谈、说服、囚禁或取乐；旧存档无此字段视为在世。 */
  dead?: boolean;
  imprisonedAt?: string;
  imprisonPlace?: string;
  pressure: number;
  history: RelationLogEntry[];
  chat: RelationChatMsg[];
  updatedAt?: string;
}

export interface RelationGate {
  allowed: boolean;
  path: RelationPath | null;
  reason: string;
  missing: string[];
}

export const RELATION_AFFECTION_NEEDED = 60;
export const RELATION_TRUST_NEEDED = 55;
export const RELATION_EAGER_DESIRE = 60;
export const RELATION_FEAR_BREAK = 70;
export const RELATION_PRESSURE_ALARM = 60;
export const RELATION_HISTORY_CAP = 8;
export const RELATION_CHAT_CAP = 12;

const AXIS_MIN = 0;
const AXIS_MAX = 100;

export function clampAxis(n: unknown, fallback = 0): number {
  const v = Number(n);
  if (!Number.isFinite(v)) return clampAxis(fallback, 0);
  return Math.max(AXIS_MIN, Math.min(AXIS_MAX, Math.round(v)));
}

function clampPressure(n: unknown): number {
  const v = Number(n);
  if (!Number.isFinite(v)) return 0;
  return clampAxis(v, 0);
}

function emptyAxes(): RelationAxes {
  return { affection: 0, trust: 0, desire: 0, fear: 0 };
}

export function defaultRelationState(): RelationState {
  return {
    axes: { affection: 20, trust: 22, desire: 8, fear: 6 },
    persuaded: false,
    imprisoned: false,
    pressure: 0,
    history: [],
    chat: [],
  };
}

function asRecord(raw: unknown): Record<string, unknown> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  return raw as Record<string, unknown>;
}

function cleanHistory(raw: unknown): RelationLogEntry[] {
  if (!Array.isArray(raw)) return [];
  const out: RelationLogEntry[] = [];
  for (const it of raw.slice(-RELATION_HISTORY_CAP)) {
    const r = asRecord(it);
    const text = String(r.text || "").trim();
    if (!text) continue;
    const d = asRecord(r.deltas);
    const deltas: RelationDelta = {};
    for (const id of ["affection", "trust", "desire", "fear"] as RelationAxisId[]) {
      if (Number.isFinite(Number(d[id]))) (deltas as Record<string, number>)[id] = Math.round(Number(d[id]));
    }
    out.push({ at: String(r.at || ""), kind: String(r.kind || "note"), text: text.slice(0, 120), deltas });
  }
  return out;
}

function cleanChat(raw: unknown): RelationChatMsg[] {
  if (!Array.isArray(raw)) return [];
  const out: RelationChatMsg[] = [];
  for (const it of raw.slice(-RELATION_CHAT_CAP)) {
    const r = asRecord(it);
    const text = String(r.text || "").trim();
    if (!text) continue;
    out.push({ at: String(r.at || ""), role: r.role === "you" ? "you" : "her", text: text.slice(0, 220) });
  }
  return out;
}

/** 读旧存档：缺字段补默认，数组与数值夹回安全范围。 */
export function normalizeRelationState(raw: unknown, fallback?: RelationState): RelationState {
  const base = fallback || defaultRelationState();
  const r = asRecord(raw);
  const a = asRecord(r.axes);
  const axes: RelationAxes = {
    affection: clampAxis(a.affection, base.axes.affection),
    trust: clampAxis(a.trust, base.axes.trust),
    desire: clampAxis(a.desire, base.axes.desire),
    fear: clampAxis(a.fear, base.axes.fear),
  };
  return {
    axes,
    persuaded: r.persuaded === true,
    ...(r.persuadedAt ? { persuadedAt: String(r.persuadedAt).slice(0, 40) } : {}),
    ...(r.persuasionNote ? { persuasionNote: String(r.persuasionNote).slice(0, 160) } : {}),
    imprisoned: r.imprisoned === true,
    ...(r.dead === true ? { dead: true } : {}),
    ...(r.imprisonedAt ? { imprisonedAt: String(r.imprisonedAt).slice(0, 40) } : {}),
    ...(r.imprisonPlace ? { imprisonPlace: String(r.imprisonPlace).slice(0, 80) } : {}),
    pressure: clampPressure(r.pressure),
    history: cleanHistory(r.history),
    chat: cleanChat(r.chat),
    ...(r.updatedAt ? { updatedAt: String(r.updatedAt).slice(0, 40) } : {}),
  };
}

const BOND_BONUS: Record<string, number> = {
  spouse: 28, lover: 28, sworn: 16, guard: 9, friend: 9, kin: 10, master: 6, disciple: 6,
  ally: 6, comrade: 6, peer: 4, servant: 2, acquaintance: 0, rival: -12, enemy: -20,
};

const STAGE_BONUS: Record<string, number> = {
  vow: 18, close: 13, familiar: 7, acquaintance: 1, cold: -9, enemy: -16,
};

/** 从旧账（名分、关系阶、来往分、聊出来的好感、本性）长出第一份关系状态；有存档就以存档为准。 */
export function seedRelationState(input: {
  existing?: unknown;
  affinity?: number;
  score?: number;
  stage?: string | null;
  bondKind?: string | null;
  tendency?: { lust?: number; pure?: number; kind?: number; evil?: number } | null;
}): RelationState {
  if (input.existing && typeof input.existing === "object" && !Array.isArray(input.existing) && Object.keys(asRecord(input.existing)).length > 0) {
    return normalizeRelationState(input.existing);
  }
  const affinityRaw = Number(input.affinity);
  const affinity = Number.isFinite(affinityRaw) ? Math.max(-100, Math.min(100, affinityRaw)) : 0;
  const scoreRaw = Number(input.score);
  const score = Number.isFinite(scoreRaw) ? Math.max(-100, Math.min(100, scoreRaw)) : 0;
  const bond = BOND_BONUS[String(input.bondKind || "")] ?? 0;
  const stage = STAGE_BONUS[String(input.stage || "")] ?? 0;
  const affFromScore = score >= 60 ? 16 : score >= 40 ? 11 : score >= 20 ? 6 : score < 0 ? -8 : 0;
  const affFromTalk = affinity >= 20 ? 12 : affinity >= 8 ? 7 : affinity >= 3 ? 3 : affinity <= -8 ? -10 : affinity <= -3 ? -5 : 0;
  const trustFromScore = score >= 40 ? 12 : score >= 20 ? 6 : score < 0 ? -10 : 0;
  const trustFromTalk = affinity >= 12 ? 10 : affinity >= 5 ? 5 : affinity >= 1 ? 2 : affinity <= -5 ? -10 : affinity <= -1 ? -4 : 0;
  const tend = input.tendency || {};
  const lust = clampAxis(tend.lust, 0);
  const pure = clampAxis(tend.pure, 0);
  const kind = clampAxis(tend.kind, 0);
  const affection = clampAxis(22 + bond + stage + affFromScore + affFromTalk + Math.round(kind * 0.08), 20);
  const trust = clampAxis(24 + Math.round(bond * 0.6) + Math.round(stage * 0.6) + trustFromScore + trustFromTalk + Math.round(kind * 0.1), 22);
  const desire = clampAxis(8 + Math.round(lust * 0.45) + Math.max(0, Math.round(affinity * 0.4)) - Math.round(pure * 0.15), 8);
  const fear = clampAxis(6 + (bond < 0 ? 10 : 0) - Math.round(stage < 0 ? 0 : kind * 0.05), 6);
  return {
    axes: { affection, trust, desire, fear },
    persuaded: false,
    imprisoned: false,
    pressure: 0,
    history: [],
    chat: [],
  };
}

/** 调教 / 深入动作的唯一门槛：自己随意；囚禁中走囚禁线；否则要好感、信任够，且被说服过（记住）。 */
export function relationGate(state: RelationState, opts?: { isSelf?: boolean }): RelationGate {
  if (opts?.isSelf) return { allowed: true, path: "self", reason: "自己对自己，不必过谁的门槛。", missing: [] };
  if (state.dead) return { allowed: false, path: null, reason: "她已经不在了——这份关系停在最后那一刻。", missing: ["她已不在人世"] };
  if (state.imprisoned) return { allowed: true, path: "captivity", reason: "她人被留在这里——拦不住你，但心里未必服。", missing: [] };
  const missing: string[] = [];
  if (state.axes.affection < RELATION_AFFECTION_NEEDED) missing.push(`好感还差 ${RELATION_AFFECTION_NEEDED - state.axes.affection}`);
  if (state.axes.trust < RELATION_TRUST_NEEDED) missing.push(`信任还差 ${RELATION_TRUST_NEEDED - state.axes.trust}`);
  if (!state.persuaded) missing.push("还没被你说服");
  if (missing.length === 0) {
    return { allowed: true, path: "persuasion", reason: `${state.axes.affection >= 60 ? "她心里已经愿意" : "她点了头"}；答应的话还记在她心里。`, missing: [] };
  }
  return {
    allowed: false,
    path: null,
    reason: `她还没点头：${missing.join("，")}。先陪陪她、把话说开；或者另走一条路。`,
    missing,
  };
}

export interface RelationMood {
  label: string;
  tone: "warm" | "open" | "cold" | "afraid" | "tense";
}

export function moodOf(state: RelationState): RelationMood {
  if (state.dead) return { label: "已逝", tone: "cold" };
  if (state.imprisoned) {
    if (state.axes.fear >= 65) return { label: "惊惧", tone: "afraid" };
    if (state.axes.trust >= 50) return { label: "认命", tone: "cold" };
    return { label: "戒备", tone: "tense" };
  }
  if (state.axes.fear >= 60) return { label: "防备", tone: "afraid" };
  if (state.axes.affection >= RELATION_AFFECTION_NEEDED && state.axes.trust >= RELATION_TRUST_NEEDED) {
    return state.persuaded ? { label: "倾心", tone: "warm" } : { label: "松动", tone: "open" };
  }
  if (state.axes.trust >= 42) return { label: "愿听", tone: "open" };
  return { label: "疏离", tone: "cold" };
}

/** 三张关系轴的体感描述：默认只给一句话，不把数字糊到脸上。 */
export function axisWords(state: RelationState): Array<{ id: RelationAxisId; label: string; word: string; value: number }> {
  const a = state.axes;
  const aff = a.affection >= 80 ? "她把你放在心上" : a.affection >= 60 ? "她看你的眼神软了" : a.affection >= 40 ? "她愿意多看你几眼" : "她还和你隔着一段";
  const tr = a.trust >= 80 ? "她肯把后背交给你" : a.trust >= 55 ? "她信你不会伤她" : a.trust >= 40 ? "她愿意听你把话说完" : "她还没放下戒心";
  const de = state.imprisoned
    ? (a.desire >= 70 ? "她身子有反应，却咬紧唇不肯认" : a.desire >= 45 ? "她呼吸乱了一拍，又立刻别过脸" : a.desire >= 25 ? "她耳根发热，自己先恼了" : "她还没往那处想")
    : a.desire >= 70 ? "她迎上来，眼里有火" : a.desire >= 45 ? "她呼吸乱了一拍" : a.desire >= 25 ? "她耳根有些发热" : state.persuaded ? "她还没往那处想" : "她还绷着";
  const fe = a.fear >= 60 ? "她怕得在发抖" : a.fear >= 35 ? "她看你的手都在提防" : a.fear >= 18 ? "她有一点不安" : "她不怕你";
  return [
    { id: "affection", label: "好感", word: aff, value: a.affection },
    { id: "trust", label: "信任", word: tr, value: a.trust },
    { id: "desire", label: "情动", word: de, value: a.desire },
    { id: "fear", label: "畏惧", word: fe, value: a.fear },
  ];
}

/** 下一步能做什么：玩家不需要翻对话记录也知道方向。 */
export function nextStepOf(state: RelationState): string {
  const g = relationGate(state);
  if (state.imprisoned) {
    if (state.pressure >= 70) return "外面有人快找来了——先想好是放她走，还是把这条路走到底。";
    if (state.axes.fear >= RELATION_FEAR_BREAK) return "她怕到极点了——再逼一步，不是彻底崩掉，就是拼死反扑。";
    if (state.axes.trust >= 45) return "她开始认命了——陪她说句话，或松一松手里的绳。";
    return "她人困在这里，嘴上还没服软——同她说两句，看她怕什么、要什么。";
  }
  if (g.allowed) return state.persuaded ? "她已经点头——可以进调教；她说的每句话都会记着。" : "她心里已经愿意——可以认真把话说开，等她记住这份答应。";
  if (state.axes.affection >= RELATION_AFFECTION_NEEDED && state.axes.trust >= RELATION_TRUST_NEEDED) return "好感和信任都到了——只差亲口说服她，让她记住。";
  const tips: string[] = [];
  if (state.axes.trust < RELATION_TRUST_NEEDED) tips.push("多陪她说话、别急着越界");
  if (state.axes.affection < RELATION_AFFECTION_NEEDED) tips.push("送点合心意的、记挂她的喜好");
  return `她还没松口：${tips.join("，") || "把话说开"}。`;
}

export function pressureOf(state: RelationState, opts?: { occasion?: string | null }): string {
  if (!state.imprisoned) return opts?.occasion === "public" ? "人前有人看着" : "暂时安全，没人盯着这里";
  if (state.pressure >= 70) return "外面的人已经快找来了";
  if (state.pressure >= 40) return "已经有人起疑，四下在问";
  if (state.pressure >= 15) return "暂时还没人找上门";
  return "风声未起，暂时安全";
}

/** 给正文/反应提示词的一句「关系此刻怎么演」：说服线记得答应，囚禁线带着怕，未过门槛时保留她的性子。 */
export function relationActingLine(state: RelationState, target: string): string {
  const gate = relationGate(state);
  const who = target || "她";
  if (gate.path === "captivity") {
    if (state.axes.fear >= RELATION_FEAR_BREAK) return `${who}此刻被囚着，已怕到极点：声音会抖、会缩，再逼近一步可能崩溃，也可能拼死反扑；绝不许写成心甘情愿。`;
    if (state.axes.trust >= 50) return `${who}此刻被囚着，已有些认命：嘴上未必软，却不再一味挣扎；不许写成主动迎合。`;
    return `${who}此刻被囚着，心里并不服：可以冷脸、讥讽、发抖或试探着周旋，但走不掉；绝不许写成欣然顺从。`;
  }
  if (gate.path === "persuasion") {
    const note = state.persuasionNote ? `，并且记得自己答应过：「${state.persuasionNote}」` : "";
    return `${who}此刻心里已经愿意${note}：不是被逼，是心甘情愿地亲近；会主动迎合、给出真实的小情绪与回应。`;
  }
  if (state.axes.fear >= 55) return `${who}此刻还防着：会退、会躲、会护住自己，语气里带着不安。`;
  return `${who}此刻还没答应交付自己：会按自己的性子试探、回绝或半推半就，不会因为被碰了就欣然迎合。`;
}

/** 加上一次 delta，落一条变化回声。返回新状态与这次真正变动的轴。 */
export function applyRelationDelta(
  state: RelationState,
  delta: RelationDelta,
  note: string,
  opts?: { at?: string; kind?: string },
): { next: RelationState; changed: RelationDelta } {
  const at = opts?.at || new Date().toISOString();
  const changed: RelationDelta = {};
  const axes = { ...state.axes };
  for (const id of ["affection", "trust", "desire", "fear"] as RelationAxisId[]) {
    const d = Math.round(Number(delta[id] || 0));
    if (!d) continue;
    const after = clampAxis(axes[id] + d, axes[id]);
    if (after !== axes[id]) {
      changed[id] = after - axes[id];
      axes[id] = after;
    }
  }
  const changedAny = Object.keys(changed).length > 0;
  const entry: RelationLogEntry = { at, kind: opts?.kind || "note", text: note.slice(0, 120), deltas: changed };
  const history = changedAny ? [...state.history, entry].slice(-RELATION_HISTORY_CAP) : state.history;
  return { next: { ...state, axes, history, updatedAt: at }, changed };
}

export function deltaWords(changed: RelationDelta): string[] {
  const names: Record<RelationAxisId, string> = { affection: "好感", trust: "信任", desire: "情动", fear: "畏惧" };
  const out: string[] = [];
  for (const id of ["affection", "trust", "desire", "fear"] as RelationAxisId[]) {
    const d = Number(changed[id] || 0);
    if (!d) continue;
    out.push(`${names[id]}${d > 0 ? " ↑" : " ↓"}`);
  }
  return out;
}

/** 礼物收下时的一份回响：不只涨旧账，也往关系轴与变化日志里落一笔（由送礼路由在成功后调用）。 */
export function giftRelationDelta(state: RelationState, accepted: boolean, warmth: number): { delta: RelationDelta; note: string } {
  if (!accepted || state.imprisoned) return { delta: {}, note: "" };
  const warm = Number(warmth || 0);
  const affection = warm >= 6 ? 2 : 1;
  const trust = warm >= 4 ? 2 : 1;
  return { delta: { affection, trust }, note: "她收下了你的心意，对你的好感与信任都近了一点。" };
}

/** 囚禁里的时间与动静：每聊一句、每动一次手、每次松褪衣裳，外面的风声都会更近一点；过线时记进变化日志。 */
export function tickPressure(state: RelationState, kind: "chat" | "attire" | "deed" | "time" | "wear" | "persuade" | "release"): RelationState {
  if (!state.imprisoned) return state;
  const step: Record<string, number> = { chat: 2, attire: 1, deed: 4, time: 8, wear: 0, persuade: 0, release: 0 };
  const add = step[kind] ?? 0;
  if (!add) return state;
  const before = state.pressure;
  const after = clampPressure(before + add);
  if (after === before) return state;
  const at = new Date().toISOString();
  const crossed40 = before < 40 && after >= 40;
  const crossed70 = before < 70 && after >= 70;
  const history = crossed70
    ? [...state.history, { at, kind: "pressure", text: "外面的人已经快找来了——再拖下去，这处地方藏不住。", deltas: {} }].slice(-RELATION_HISTORY_CAP)
    : crossed40
      ? [...state.history, { at, kind: "pressure", text: "外面已经有人起疑，四下在打听她的下落。", deltas: {} }].slice(-RELATION_HISTORY_CAP)
      : state.history;
  return { ...state, pressure: after, history, updatedAt: at };
}

/** 衣装动作的关系回声：在说服线里是迎合，在囚禁线里是怕与不甘；还没到门槛时脱衣会让她不安。 */
export function attireRelationDelta(state: RelationState, cmd: { action?: string; nextState?: string; slot?: string; where?: string }): { delta: RelationDelta; note: string; undressing: boolean } {
  const action = String(cmd.action || "");
  const nextState = String(cmd.nextState || "");
  const undressing = action === "remove" || (action === "state" && (nextState === "loose" || nextState === "half" || nextState === "off"));
  // v3.83：塞入/取出不是「无关系后果」——身体被侵入会留下情动、畏惧、信任变化，并被主正文记住。
  if (action === "insert") {
    if (state.imprisoned) return { delta: { fear: 3, desire: 2, trust: -1 }, note: "东西被塞进身体，她挣了一下没敢违逆，眼里多了层水光，身子却绷得很紧。", undressing: false };
    if (relationGate(state).allowed) return { delta: { desire: 4, affection: 1, trust: 1 }, note: "东西被送进身体，她闷哼一声，腰不自觉软了半分，却没有推开你。", undressing: false };
    return { delta: { fear: 4, trust: -2, desire: 1 }, note: "被碰到那一处，她猛地并紧腿，脊背绷住，又羞又怕。", undressing: false };
  }
  if (action === "pullout") {
    if (state.imprisoned) return { delta: { fear: -1, trust: 1, desire: 1 }, note: "东西被取出来，她松了口气，肩膀仍在轻轻发抖。", undressing: false };
    if (relationGate(state).allowed) return { delta: { desire: 1, trust: 1 }, note: "被取出来时她低低喘了一声，眼尾还红着。", undressing: false };
    return { delta: { trust: 1, fear: -1 }, note: "东西被取出来，她咬着唇把脸偏到一边，戒备却没消。", undressing: false };
  }
  if (undressing) {
    if (state.imprisoned) return { delta: { fear: 3, desire: 2, trust: -1 }, note: "衣裳被松开，她绷紧了一下，却没躲。", undressing: true };
    if (relationGate(state).allowed) return { delta: { desire: 3, affection: 1, trust: 1 }, note: "衣襟一松，她没有躲，耳根先红了。", undressing: true };
    if (state.axes.trust >= 42) return { delta: { fear: 2, desire: 2, trust: -1 }, note: "她下意识护了一下衣襟，还是没把话说死。", undressing: true };
    return { delta: { fear: 4, trust: -2, desire: 1 }, note: "她往后缩了缩，眼里多了几分戒备。", undressing: true };
  }
  const wearing = action === "wear" || (action === "state" && nextState === "worn");
  if (wearing) return { delta: { trust: state.imprisoned ? 0 : 1, affection: state.imprisoned ? 0 : 1 }, note: "衣裳重新拢好，她悄悄松了口气。", undressing: false };
  return { delta: {}, note: "", undressing: false };
}

/** 调教轻重：摸一摸很轻，抽打/题字/游街很重，其余居中；同一路里也要有手感差别。 */
const DEED_LIGHT = new Set(["gaze", "stroke", "tickle", "oil", "massage", "bath", "shave", "mirror", "carry", "sniff", "measure", "inspect"]);
const DEED_HEAVY = new Set(["whip", "wax", "tattoo", "spank", "bite", "parade", "ride", "tread", "tieUpTease", "spreadLook"]);

export function deedWeightOf(actId?: string): "light" | "mid" | "heavy" {
  const id = String(actId || "");
  if (DEED_LIGHT.has(id)) return "light";
  if (DEED_HEAVY.has(id)) return "heavy";
  return "mid";
}

/** 调教动作的回声：走说服线偏情动、走囚禁线偏畏惧；轻重动作涨幅与口气都不同，反应由正文/LLM 说出来。 */
export function deedRelationDelta(state: RelationState, group: string, actId?: string): { delta: RelationDelta; note: string } {
  if (group !== "deed") return { delta: {}, note: "" };
  const weight = actId ? deedWeightOf(actId) : "mid";
  if (state.imprisoned) {
    if (weight === "light") return { delta: { fear: 1, desire: 1 }, note: "你只是轻轻碰着，她肩膀绷了一下，人没有迎上来。" };
    if (weight === "heavy") return { delta: { fear: 4, desire: 2, trust: -2 }, note: "这一下重了，她痛得缩了缩，眼里的怕更深，也没有迎合。" };
    return { delta: actId ? { fear: 2, desire: 2, trust: -1 } : { fear: 2, desire: 2 }, note: "她受着，肩膀却在轻轻发抖，唇咬得很紧。" };
  }
  if (weight === "light") return { delta: { desire: 1, affection: 1 }, note: "你只是轻轻碰着，她的呼吸慢了一拍，没有躲。" };
  if (weight === "heavy") return { delta: { desire: 3, affection: 1, trust: 1 }, note: "这一下重了，她咬着唇受着，眼里却更软了，没有推开你。" };
  return { delta: { desire: 2, affection: 1, trust: 1 }, note: "她没有躲，还往你手边靠了一点。" };
}

/** 聊一句：轻推关系；囚禁中的温柔话先卸畏惧，逼问与威胁反而加惧。 */
export function chatRelationDelta(state: RelationState, text: string, opts?: { repeat?: number }): { delta: RelationDelta; note: string } {
  const t = String(text || "");
  const harsh = /(杀|滚|闭嘴|贱|威胁|不放|别想逃|不放你|弄死)/.test(t);
  const soft = /(别怕|放心|不伤|护着|陪着|喜欢|想你|对不住|对不起|会放|带你出|好好说|慢慢来)/.test(t);
  const repeat = Math.max(0, Number(opts?.repeat || 0));
  if (soft && !harsh && repeat >= 3) return { delta: {}, note: "同样的话说多了，她只是安静听着，没再往心里去。" };
  if (soft && !harsh && repeat === 2) {
    if (state.imprisoned) return { delta: { trust: 1, fear: -1 }, note: "你又放软了声气，她听着，肩松了一点，却没全信。" };
    return { delta: { trust: 1, affection: 1 }, note: "这话你又说了一遍，她听见了，只轻轻应了一声。" };
  }
  if (state.imprisoned) {
    if (harsh) return { delta: { fear: 4, trust: -2 }, note: "你话里的硬刺让她往后缩了缩。" };
    if (soft) return { delta: { trust: 2, fear: -2 }, note: "你放软了声气，她的肩没那么紧了。" };
    return { delta: { trust: 1 }, note: "她听着，没说信，也没说不信。" };
  }
  if (harsh) return { delta: { trust: -2, affection: -1, fear: 1 }, note: "这话说重了，她眼里的光淡了一点。" };
  if (soft) return { delta: { trust: 2, affection: 2 }, note: "你话说得软，她听进去了几分。" };
  return { delta: { trust: 1, affection: 1 }, note: "一句寻常话，倒让两人近了一点。" };
}

export function pushChat(state: RelationState, msg: RelationChatMsg): RelationState {
  const clean: RelationChatMsg = { at: msg.at || new Date().toISOString(), role: msg.role === "you" ? "you" : "her", text: String(msg.text || "").trim().slice(0, 220) };
  return { ...state, chat: [...state.chat, clean].slice(-RELATION_CHAT_CAP) };
}

/** 说服：只有好感、信任双门槛达到才落定；一旦记住，后面的衣装/调教都会读到这份答应。 */
export function persuadeRelation(
  state: RelationState,
  note: string,
  at = new Date().toISOString(),
): { next: RelationState; accepted: boolean } {
  if (state.imprisoned) return { next: state, accepted: false };
  if (state.persuaded) return { next: state, accepted: true };
  if (state.axes.affection < RELATION_AFFECTION_NEEDED || state.axes.trust < RELATION_TRUST_NEEDED) {
    return { next: state, accepted: false };
  }
  const softened = applyRelationDelta(state, { affection: 2, trust: 1 }, "她听完了你的话，点了头。", { at, kind: "persuade" });
  return {
    next: { ...softened.next, persuaded: true, persuadedAt: at, persuasionNote: note.trim().slice(0, 160) || "她亲口答应了你。" },
    accepted: true,
  };
}

/** 囚禁：人留在这里，畏惧先起，情分与信任都掉；外面的风声开始计时。 */
export function imprisonRelation(state: RelationState, place: string, at = new Date().toISOString()): RelationState {
  if (state.imprisoned) return state;
  return {
    ...state,
    imprisoned: true,
    imprisonedAt: at,
    imprisonPlace: place.trim().slice(0, 80) || "一处只有你知道的地方",
    pressure: Math.max(15, state.pressure + 20),
    persuaded: false,
    axes: {
      ...state.axes,
      fear: clampAxis(state.axes.fear + 16, state.axes.fear),
      affection: clampAxis(state.axes.affection - 8, state.axes.affection),
      trust: clampAxis(state.axes.trust - 10, state.axes.trust),
    },
    history: [
      ...state.history,
      { at, kind: "imprison", text: "你亲手把她关了起来——从此这条路只剩你和她。", deltas: { fear: 16, affection: -8, trust: -10 } },
    ].slice(-RELATION_HISTORY_CAP),
    updatedAt: at,
  };
}

/** 放她走：囚禁事实解除，留下这段记忆与风声。 */
export function releaseRelation(state: RelationState, at = new Date().toISOString()): RelationState {
  if (!state.imprisoned) return state;
  return {
    ...state,
    imprisoned: false,
    pressure: Math.max(0, state.pressure - 12),
    axes: { ...state.axes, fear: clampAxis(state.axes.fear - 6, state.axes.fear) },
    history: [...state.history, { at, kind: "release", text: "你放她走了——她记不记这份情，要看往后。", deltas: { fear: -6 } }].slice(-RELATION_HISTORY_CAP),
    updatedAt: at,
  };
}

export interface RelationView {
  mode: RelationPath | null;
  mood: RelationMood;
  axes: RelationAxes;
  words: ReturnType<typeof axisWords>;
  gate: RelationGate;
  nextStep: string;
  pressureLine: string;
  persuaded: boolean;
  imprisoned: boolean;
  history: RelationLogEntry[];
  chat: RelationChatMsg[];
  persuadeReady: boolean;
  canImprison: boolean;
}

export function relationView(state: RelationState, opts?: { isSelf?: boolean; occasion?: string | null }): RelationView {
  const gate = relationGate(state, { isSelf: opts?.isSelf });
  return {
    mode: gate.path,
    mood: moodOf(state),
    axes: state.axes,
    words: axisWords(state),
    gate,
    nextStep: opts?.isSelf ? "这是你自己——怎么打扮都由你。" : nextStepOf(state),
    pressureLine: pressureOf(state, { occasion: opts?.occasion }),
    persuaded: state.persuaded,
    imprisoned: state.imprisoned,
    history: state.history,
    chat: state.chat,
    persuadeReady: !state.imprisoned && !state.persuaded && state.axes.affection >= RELATION_AFFECTION_NEEDED && state.axes.trust >= RELATION_TRUST_NEEDED,
    canImprison: !state.imprisoned && !opts?.isSelf,
  };
}

/** 给实时对话的提示词：短、像她本人、记得刚才的衣装/关系/旧话，不报数值。 */
export function buildRelationChatPrompt(input: {
  name: string;
  state: RelationState;
  attireLine?: string;
  lastScene?: string;
  persona?: string;
  text: string;
}): { system: string; user: string } {
  const s = input.state;
  const gate = relationGate(s);
  const mood = moodOf(s);
  const lines: string[] = [
    `你是${input.name}，正在与玩家面对面相处。`,
    input.persona ? `她的底色：${input.persona}` : "",
    gate.path === "captivity"
      ? "你此刻被对方关在一处地方，走不掉；可以认命、发抖、冷着脸、试探着讨好或说狠话，但不要写成心甘情愿。"
      : gate.path === "persuasion"
        ? "你心里已经愿意亲近对方，也记得自己答应过什么；会主动靠近、接话、给出真实的小情绪。"
        : "你还没有答应把自己交给对方；会按自己的性子防备、试探或回绝，不会因为被脱了衣裳就欣然迎合。",
    `此刻心境：${mood.label}；${axisWords(s).map((x) => x.word).join("；")}。`,
    s.persuasionNote && s.persuaded && !s.imprisoned ? `你记得答应过的话：「${s.persuasionNote}」。` : "",
    input.attireLine ? `此刻衣装：${input.attireLine}。` : "",
    input.lastScene ? `刚才发生的事：${input.lastScene}` : "",
    (s.chat || []).length > 1 ? `最近说过的话：${s.chat.slice(-4).map((m) => `${m.role === "you" ? "对方" : input.name}：${m.text}`).join(" / ")}` : "",
    (s.history || []).length ? `最近发生的事：${s.history.slice(-2).map((h) => h.text).join("；")}` : "",
    "规则：只写她此刻回对方的话，一到三句，像她本人，不要旁白、不要解释设定、不要出现数值/好感度/系统/模型这些词；可以用括号带一点动作或停顿。",
  ];
  return {
    system: lines.filter(Boolean).join("\n"),
    user: `玩家说：${input.text}\n请写出${input.name}此刻的回应。`,
  };
}

/** 模型没回来时的兜底：仍分三种关系走法，不敷衍成一句「嗯」。 */
export function stockRelationReply(state: RelationState, name: string, text: string): string {
  const gate = relationGate(state);
  const t = String(text || "");
  if (gate.path === "captivity") {
    if (state.axes.fear >= RELATION_FEAR_BREAK) return `（${name}缩在角落里，声音发颤）……你又要做什么？别过来了。`;
    if (/放|出去|回家/.test(t)) return `（${name}的眼神动了一下，又忍住）……你说放，就真的会放吗？`;
    return `（${name}别开脸，低声）你把我留在这里，还指望我好好跟你说话？`;
  }
  if (gate.path === "persuasion") return `（${name}挨近了些，话里带着一点软）……嗯，我听着呢，你接着说。`;
  if (state.axes.trust < RELATION_TRUST_NEEDED) return `（${name}退了半步，打量着你）……话我会听，可别靠得太近。`;
  return `（${name}垂着眼，声音很轻）……你方才说的，我记着了。`;
}

/** 模型回话清理：去引号/前缀，只留短句。 */
export function cleanRelationReply(raw: unknown, cap = 180): string {
  let s = String(raw || "").replace(/^```[\s\S]*?\n/, "").replace(/```$/, "").trim();
  s = s.replace(/^(?:回复|回答|她的回应|台词)\s*[：:]\s*/i, "");
  if (/^["“「]/.test(s) && /["”」]$/.test(s)) s = s.slice(1, -1);
  return s.replace(/\s+/g, " ").trim().slice(0, cap);
}
