/**
 * dungeon-interrogation.ts —— 地牢审讯「问话 · 口供 · 查证」层（v3.103.0 · LLM 驱动）
 *
 * 斯瑞定调：情报由 LLM 跟人对话推演出来，不写死是物品还是宝藏；
 * 问什么、对方招什么（甚至不招、撒谎、设伏），全部由模型按这个人的设定、记忆与此刻处境来演。
 *
 * 这个文件只做四件确定性的事：
 *   1. 拼「审讯」与「查证」两套提示词（角色档案 / 已知剧情 / 口供 均由调用方喂进来）；
 *   2. 解析并校验模型产出的 JSON（脏数据直接丢弃报错，不编造替代口供）；
 *   3. 手段本身的数值代价（拷打掉血、利诱涨依赖…）与口供簿归一化；
 *   4. 把模型的「查证裁定」落成口供状态（收益过账在 API 路由里写进真实背包 / 钱囊 / 地点）。
 *
 * 没有任何情报模板池、没有情报种类枚举、没有哈希随机真假。
 */
import { readTrip, type IntelTrip } from "./dungeon-trail";
import type { TrainingState } from "./training-buttons";
import { cleanPlaceName } from "./place-ledger";

export type InterrogationMethod = "press" | "torture" | "trick" | "bribe";
export interface InterrogationMethodDef {
  id: InterrogationMethod;
  label: string;
  hint: string;
  danger?: boolean;
  pulse: "none" | "shiver" | "hit" | "whip";
}
/** 四种审讯手段（是「怎么问」，不是「问什么」）。 */
export const INTERROGATION_METHODS: readonly InterrogationMethodDef[] = Object.freeze([
  { id: "press", label: "施压逼问", hint: "拍案喝问、拿后果压人：不伤皮肉，靠畏惧与形势撬嘴", pulse: "shiver" },
  { id: "torture", label: "拷打逼供", hint: "动刑见血：掉生命与体力，痛到极处可能松口，也可能招来假话或反咬", danger: true, pulse: "whip" },
  { id: "trick", label: "诈供套话", hint: "抛一句假话诈他——诈得出多少，全看他信不信、慌不慌", pulse: "shiver" },
  { id: "bribe", label: "利诱换话", hint: "许以好处或宽待换口风：涨依赖与心境，换来的话未必全真", pulse: "none" },
]);

export const METHOD_LABEL: Record<InterrogationMethod, string> = {
  press: "施压逼问",
  torture: "拷打逼供",
  trick: "诈供套话",
  bribe: "利诱换话",
};

export type ClueVerdict = "unverified" | "confirmed" | "false" | "trap";
export const CLUE_VERDICT_LABEL: Record<ClueVerdict, string> = {
  unverified: "未查证",
  confirmed: "已证实",
  false: "落空",
  trap: "中伏",
};

export interface ClueGains {
  items: string[];
  money: number;
  places: string[];
}

export interface IntelClue {
  id: string;
  /** 模型自由归纳的短标签（不是固定枚举） */
  topic: string;
  /** 口供原话/转述——可以是任何人、事、物、地点、约定 */
  claim: string;
  /** 牵涉的人 / 地 / 物（自由文本） */
  about: string;
  destination?: string;
  trip?: IntelTrip;
  /** 从谁嘴里问出来的 */
  from: string;
  method: InterrogationMethod;
  round: number;
  at: string;
  verdict: ClueVerdict;
  /** 被审者自己知道的内情（不向玩家展示；只给查证裁定做依据） */
  reality: string;
  /** 查证后的叙事摘要 */
  evidence?: string;
  /** 已过账的查证收益（展示用；真实写入在路由） */
  gains?: ClueGains;
}

export interface InterrogationState {
  clues: IntelClue[];
  /** 累计审问次数（含没开口的） */
  asked: number;
  lastRound: number;
}

export function defaultInterrogationState(): InterrogationState {
  return { clues: [], asked: 0, lastRound: 0 };
}

const METHOD_SET = new Set<string>(INTERROGATION_METHODS.map((m) => m.id));
const VERDICT_SET = new Set<string>(["unverified", "confirmed", "false", "trap"]);
const MAX_CLUES = 24;

function asRecord(v: unknown): Record<string, unknown> {
  return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
}

function cleanText(v: unknown, max: number): string {
  return String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);
}

function normalizeGains(raw: unknown): ClueGains | undefined {
  const o = asRecord(raw);
  const items = Array.isArray(o.items)
    ? o.items.map((x) => cleanText(x, 24)).filter(Boolean).slice(0, 2)
    : [];
  const places = Array.isArray(o.places)
    ? o.places.map((x) => cleanText(x, 24)).filter(Boolean).slice(0, 2)
    : [];
  const money = Math.max(0, Math.min(800, Math.round(Number(o.money) || 0)));
  if (!items.length && !places.length && !money) return undefined;
  return { items, money, places };
}

export function normalizeInterrogationState(raw: unknown): InterrogationState {
  const o = asRecord(raw);
  const clues: IntelClue[] = (Array.isArray(o.clues) ? o.clues : [])
    .map((x) => {
      const c = asRecord(x);
      const method = String(c.method || "");
      const verdict = String(c.verdict || "unverified");
      if (!METHOD_SET.has(method) || !VERDICT_SET.has(verdict)) return null;
      const claim = cleanText(c.claim, 200);
      const id = cleanText(c.id, 80);
      if (!claim || !id) return null;
      const gains = verdict === "confirmed" ? normalizeGains(c.gains) : undefined;
      return {
        id,
        topic: cleanText(c.topic, 16) || "口供",
        claim,
        about: cleanText(c.about, 40),
        ...(cleanPlaceName(c.destination) ? {destination:cleanPlaceName(c.destination)} : {}),
        ...(c.trip ? {trip:readTrip(c.trip)} : {}),
        from: cleanText(c.from, 40),
        method: method as InterrogationMethod,
        round: Math.max(0, Math.trunc(Number(c.round) || 0)),
        at: cleanText(c.at, 32),
        verdict: verdict as ClueVerdict,
        reality: cleanText(c.reality, 200),
        ...(cleanText(c.evidence, 240) ? { evidence: cleanText(c.evidence, 240) } : {}),
        ...(gains ? { gains } : {}),
      } satisfies IntelClue;
    })
    .filter((x): x is IntelClue => Boolean(x))
    .slice(-MAX_CLUES);
  return {
    clues,
    asked: Math.max(0, Math.trunc(Number(o.asked) || clues.length)),
    lastRound: Math.max(0, Math.trunc(Number(o.lastRound) || 0)),
  };
}

function hashStr(s: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

/** 从模型文本里抠出第一个完整的 JSON 对象（容忍 ```json 围栏 / 前后废话）。 */
export function extractJsonObject(raw: string): Record<string, unknown> | null {
  const text = String(raw ?? "").replace(/^\uFEFF/, "").trim();
  if (!text) return null;
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidates = [fenced?.[1]?.trim(), text].filter(Boolean) as string[];
  for (const cand of candidates) {
    const start = cand.indexOf("{");
    const end = cand.lastIndexOf("}");
    if (start < 0 || end <= start) continue;
    const slice = cand.slice(start, end + 1);
    try {
      const j = JSON.parse(slice);
      if (j && typeof j === "object" && !Array.isArray(j)) return j as Record<string, unknown>;
    } catch {
      // 再试：从后往前找能闭合的对象（模型偶尔先讲一段再给 JSON）
    }
  }
  return null;
}

// ───────────────────────── 审讯：提示词 ─────────────────────────

export interface InterrogationProfile {
  name: string;
  identity?: string;
  brief?: string;
  /** 该角色最近经历 / 记忆（一行一条） */
  recent?: string[];
}

export interface InterrogationPromptInput {
  actor: string;
  target: string;
  targetGender?: unknown;
  round: number;
  method: InterrogationMethod;
  /** 玩家这一问具体问什么（可空） */
  question: string;
  state: TrainingState;
  profile: InterrogationProfile;
  knownEvents?: string[];
}

export function buildInterrogationPrompt(input: InterrogationPromptInput): { system: string; user: string } {
  const { actor, target, method, round, state: s, profile } = input;
  const def = INTERROGATION_METHODS.find((m) => m.id === method);
  const male = String(input.targetGender ?? "").toLowerCase() === "male";
  const who = male ? "他" : "她";
  const question = cleanText(input.question, 240) || "（你没有明说问什么，只是盯着对方，等其自己交代知道的要紧事。）";
  const methodLine = def ? `${def.label}——${def.hint}` : METHOD_LABEL.press;

  const system = [
    `你正在扮演${target}：被${actor}关在地牢里审问的人（${male ? "男" : "女"}）。你此刻不是在写小说，而是${target}本人在压力下的真实反应。`,
    `你有自己的身份、秘密、立场、恐惧与算计。是否开口、说多少、说真话还是假话、拿什么做交换，只由你按自己的性格与眼下处境决定：可以沉默、绕开、讨价还价、拖延、撒谎，也可以被击溃而招供，或者故意递出一条把${actor}引去送死的线索。`,
    `你只知道你亲历、亲耳听过或合理推断得出的事；不知道的就说不知道，或者硬编一个（硬编时在 reality 里写明「这是我编的」）。`,
    `不要替${actor}说话，不要写系统提示/数值/选项/旁白总结。回应 1~3 句，带极少量动作神态，口吻贴合这个人的身份。`,
    `输出必须是一个严格 JSON 对象（不要 markdown 围栏、不要解释），字段如下：`,
    `{"reply":"${who}此刻的回应（第一人称台词＋极少量动作）","speaks":true或false,"topic":"若吐露了情报，给它一个你自己给的短标签（≤12字）","claim":"若吐露了情报：用一句话说明你说了什么具体内容（可以是人名、去处、机关、约定、把柄、暗号、计划、弱点、财物下落等任何东西，不限于物品或宝藏）","about":"这条情报牵涉的人/地/物（没有可留空）","destination":"可实地寻找的地名，必须原样出现在公开的 claim 里。只知道范围就填范围地名。不知道就留空，不揭露隐情。","reality":"你心里清楚的实情：这条 claim 里哪些是真的、哪些是假的、你是不是在设伏；若 speaks=false 写「未开口」"}`,
    `另给 knows 和 lied 两个布尔值。knows 是你是否真知道答案，lied 是你是否在撒谎。不知情且没编造时，即便有台词也要 speaks=false，不生成线索。只有公开说出的具体说法才算口供。压力不会凭空产生知识。`,
    `speaks=false 时 topic/claim/about 可以留空字符串，reality 写「未开口」。`,
  ].join("\n");

  const profileLines = [
    `- 姓名：${profile.name || target}`,
    profile.identity ? `- 身份：${profile.identity}` : "",
    profile.brief ? `- 人物简介：${profile.brief}` : "",
    profile.recent?.length ? `- 近期经历/已知：${profile.recent.slice(0, 6).join("；")}` : "",
  ].filter(Boolean);

  const knownClues = (s.interrogation?.clues || []).slice(-6)
    .map((c) => `- [${CLUE_VERDICT_LABEL[c.verdict]}]「${c.topic}」${c.claim}`)
    .join("\n");

  const user = [
    `第 ${round} 轮。${target}此刻：畏惧 ${s.fear}、抵抗 ${s.resistance}、驯服 ${s.taming}、依赖 ${s.dependency}、自尊 ${s.pride}、绝望 ${s.despair}、心境 ${s.mood}、生命 ${s.health}、体力 ${s.stamina}${s.numb ? "、已陷入麻木" : ""}。`,
    `【${target}的档案】\n${profileLines.join("\n")}`,
    input.knownEvents?.length ? `【${target}记得的近期之事】\n${input.knownEvents.slice(0, 8).map((x) => `- ${x}`).join("\n")}` : "",
    knownClues ? `【已经吐过的口供（除非你有意改口，否则别自相矛盾）】\n${knownClues}` : "",
    `【${actor}的审讯方式】${methodLine}`,
    `【${actor}发问】「${question}」`,
    `请以${target}的身份给出此刻的回应，只输出那个 JSON 对象。`,
  ].filter(Boolean).join("\n");

  return { system, user };
}

export interface InterrogationUtterance {
  speaks: boolean;
  reply: string;
  topic?: string;
  claim?: string;
  about?: string;
  destination?: string;
  reality?: string;
}

/** 解析模型审讯回复；结构不合法（无 reply）返回 null，由路由报错，绝不假造口供。 */
export function parseInterrogationReply(raw: string): InterrogationUtterance | null {
  const j = extractJsonObject(raw);
  if (!j) return null;
  const reply = cleanText(j.reply, 600);
  if (!reply) return null;
  const speaks = j.speaks === true || j.speak === true;
  const claim = speaks ? cleanText(j.claim, 200) : "";
  const topic = speaks ? (cleanText(j.topic, 16) || "口供") : "";
  const about = speaks ? cleanText(j.about, 40) : "";
  const reality = cleanText(j.reality, 200) || (speaks ? "" : "未开口");
  return {
    speaks: Boolean(speaks && claim),
    reply,
    ...(claim ? { topic, claim } : {}),
    ...(about ? { about } : {}),
    ...(cleanPlaceName(j.destination) ? {destination:cleanPlaceName(j.destination)} : {}),
    reality,
  };
}

// ───────────────────────── 审讯：确定性代价 + 口供入册 ─────────────────────────

export interface InterrogationApplyResult {
  ok: boolean;
  error?: string;
  state: TrainingState;
  deltas: string[];
  speaks: boolean;
  clue?: IntelClue;
  pulse: "none" | "shiver" | "hit" | "whip";
  capsuleLine: string;
}

function clamp100(n: number): number {
  return Math.max(0, Math.min(100, Math.round(n)));
}

export function applyInterrogation(input: {
  state: TrainingState;
  target: string;
  round: number;
  method: InterrogationMethod;
  utterance: InterrogationUtterance;
  /** 动作已在同一轮结算，只记录回答。 */
  recordedAction?: boolean;
  at?: string;
}): InterrogationApplyResult {
  const { state, target, method, utterance } = input;
  const round = Math.max(0, Math.trunc(Number(input.round) || 0));
  const at = String(input.at || new Date().toISOString()).slice(0, 32);
  const def = INTERROGATION_METHODS.find((m) => m.id === method);
  const fail = (error: string): InterrogationApplyResult => ({
    ok: false, error, state, deltas: [], speaks: false, pulse: "none", capsuleLine: "",
  });
  if (!def) return fail("不认识的审讯手段。");
  if (state.fainted) return fail("对方已经昏过去了——先让 TA 醒来（洗浴/休整）再问。");
  if (!input.recordedAction && method === "torture" && state.health <= 30) return fail("再拷打下去人要没命了——先让 TA 缓过来（洗浴/休整/安抚）再问。");

  const next: TrainingState = { ...state };
  const deltas: string[] = [];
  const bump = (key: "fear" | "pride" | "resistance" | "taming" | "despair" | "stamina" | "health" | "spoiling" | "dependency" | "mood", d: number, label: string) => {
    const before = next[key];
    next[key] = clamp100(before + d);
    const diff = next[key] - before;
    if (diff !== 0) deltas.push(`${label} ${diff > 0 ? "+" : ""}${diff}`);
  };

  if (!input.recordedAction) {
    if (method === "press") {
      bump("fear", 3, "畏惧"); bump("pride", -1, "自尊"); bump("mood", -2, "心境");
    } else if (method === "torture") {
      bump("health", -6, "生命"); bump("stamina", -8, "体力"); bump("fear", 5, "畏惧");
      bump("despair", 2, "绝望"); bump("pride", -2, "自尊");
      const painBefore = next.pain ?? 0;
      next.pain = clamp100(painBefore + 8);
      if (next.pain > painBefore) deltas.push(`痛感 +${next.pain - painBefore}`);
    } else if (method === "trick") {
      bump("mood", -2, "心境"); bump("pride", 1, "自尊");
    } else {
      bump("spoiling", 2, "娇惯"); bump("dependency", 1, "依赖"); bump("mood", 1, "心境");
    }
  }
  const prev = state.interrogation?.clues ?? [];
  const asked = (state.interrogation?.asked ?? 0) + 1;
  let clue: IntelClue | undefined;
  const speaks = Boolean(utterance.speaks && utterance.claim);

  if (speaks) {
    const claim = cleanText(utterance.claim, 200);
    const existing = prev.find((c) => c.claim === claim);
    if (existing) {
      clue = existing;
    } else {
      const topic = cleanText(utterance.topic, 16) || "口供";
      const id = `ic-${hashStr(`${target}|${claim}|${round}|${asked}`).toString(36)}-${asked}-${round}`;
      clue = {
        id, topic, claim,
        about: cleanText(utterance.about, 40),
        ...(utterance.destination ? {destination:cleanPlaceName(utterance.destination)} : {}),
        from: target, method, round, at,
        verdict: "unverified",
        reality: cleanText(utterance.reality, 200),
      };
    }
  } else {
    if (method === "torture") bump("pride", 1, "自尊");
    else if (method === "bribe") bump("mood", -2, "心境");
    else bump("resistance", 2, "抵抗");
  }

  next.interrogation = {
    clues: clue && !prev.some((c) => c.id === clue!.id) ? [...prev, clue].slice(-MAX_CLUES) : prev,
    asked,
    lastRound: round,
  };

  const capsuleLine = `审讯（${METHOD_LABEL[method]}）${target}：${speaks && clue ? `吐出「${clue.topic}」${clue.claim.slice(0, 40)}` : "没开口"}`.slice(0, 96);
  return {
    ok: true, state: next, deltas, speaks, ...(clue ? { clue } : {}),
    pulse: def.pulse, capsuleLine,
  };
}

// ───────────────────────── 查证：提示词 + 解析 + 口供状态落定 ─────────────────────────

export interface PursueWorld {
  place?: string;
  knownPlaces: string[];
  /** 主角随身物品名（可能带数量） */
  items: string[];
  /** 地牢/行商持有的道具名 */
  townProps: string[];
  wallet?: string;
}

export interface PursuePromptInput {
  actor: string;
  target: string;
  clue: IntelClue;
  round: number;
  world: PursueWorld;
  profile: InterrogationProfile;
}

export function buildPursuePrompt(input: PursuePromptInput): { system: string; user: string } {
  const { actor, target, clue, round, world, profile } = input;
  const system = [
    `你是这段互动叙事的裁定者（不是角色扮演）。根据世界逻辑与人物所知，裁定${actor}按${target}的口供去查证的结果。`,
    `可依据的只有：口供内容、${target}自己知道的内情（reality）、该人物的设定与最近经历、世界现有的地点/物品/钱囊。不可凭空给出口供没有指向的奖励。`,
    `裁定三选一：`,
    `- confirmed：口供属实且能兑现。叙事要写清从哪条线索、怎么找/问/取到的，收益必须与口供指向一致。`,
    `- false：落空。线索是错的、已被转移、查无此事，或只是一句空话。`,
    `- trap：中伏。口供是饵，${actor}按它行事会遭埋伏。`,
    `收益（gains）只在 confirmed 时填写：items 是最多 2 件由此得到的实物（用故事里的具体名称，没有就留空数组）；money 是进账的钱数（0~800 整数，没有就 0）；places 是由此新得知的地点名（最多 2 个，没有就留空数组）。若口供指向的是某人的下落、约定、把柄、计划等「非实物」情报，items/money/places 留空即可——它本身就是已证实的情报。`,
    `你已在「${world.place}」，place 必须原样返回当前位置。只写现场寻找经过与结果，不再次移动，不替未在场的人行动。独行与同伴的观察、掩护应有实际区别，不凭空增加报酬。`,
    `narration 用第二人称「你」（指${actor}），120~260 字，写清在哪寻找、发现或错过了什么。不给出隐藏的裁定依据。`,
    `输出严格 JSON：{"place":"目的地名","verdict":"confirmed|false|trap","narration":"...","gains":{"items":["..."],"money":0,"places":["..."]}}`,
  ].join("\n");

  const user = [
    `第 ${round} 轮。`,
    `【口供】从${clue.from}嘴里问出（手段：${METHOD_LABEL[clue.method]}；主题：${clue.topic}${clue.about ? `；牵涉：${clue.about}` : ""}）：${clue.claim}`,
    `【${clue.from}自己知道的内情】${clue.reality || "（未说明）"}`,
    `【${clue.from}的档案】${[profile.identity, profile.brief, ...(profile.recent || []).slice(0, 4)].filter(Boolean).join("；") || "（无更多）"}`,
    `【世界此刻】所在：${world.place || "不详"}；已知地点：${world.knownPlaces.slice(0, 16).join("、") || "（未知）"}；随身物品：${world.items.slice(0, 16).join("、") || "（无）"}；地牢持有物：${world.townProps.slice(0, 12).join("、") || "（无）"}${world.wallet ? `；钱囊：${world.wallet}` : ""}。`,
    `${actor}已抵达「${world.place}」，${clue.trip?.party.length ? "同行者："+clue.trip.party.join("、") : "独自寻找"}。现在查证口供。`,
    `请给出裁定与叙事，只输出 JSON。`,
  ].join("\n");

  return { system, user };
}

export interface PursueOutcome {
  verdict: Exclude<ClueVerdict, "unverified">;
  narration: string;
  /** 这次查证实际前往的目的地（模型按语义给出；落成 places.current 由路由负责） */
  place: string;
  gains: ClueGains;
}

export function parsePursueReply(raw: string): PursueOutcome | null {
  const j = extractJsonObject(raw);
  if (!j) return null;
  const verdict = String(j.verdict || "");
  if (verdict !== "confirmed" && verdict !== "false" && verdict !== "trap") return null;
  const narration = cleanText(j.narration, 600);
  if (!narration) return null;
  const place = cleanPlaceName(j.place);
  const gains = verdict === "confirmed" ? normalizeGains(j.gains) : undefined;
  return { verdict, narration, place, gains: gains || { items: [], money: 0, places: [] } };
}

/** 把查证裁定写回口供簿（收益过账由调用方在真实状态里完成）。 */
export function settleClue(
  state: TrainingState,
  clueId: string,
  outcome: PursueOutcome,
): { ok: boolean; error?: string; state: TrainingState; clue?: IntelClue } {
  const clues = state.interrogation?.clues ?? [];
  const found = clues.find((c) => c.id === clueId);
  if (!found) return { ok: false, error: "没有这条口供。", state };
  if (found.verdict !== "unverified") return { ok: false, error: "这条口供已经查证过了。", state };
  const updated: IntelClue = {
    ...found,
    verdict: outcome.verdict,
    evidence: cleanText(outcome.narration, 240),
    ...(outcome.verdict === "confirmed" && (outcome.gains.items.length || outcome.gains.money || outcome.gains.places.length)
      ? { gains: outcome.gains }
      : {}),
  };
  const next: TrainingState = {
    ...state,
    interrogation: {
      clues: clues.map((c) => (c.id === clueId ? updated : c)),
      asked: state.interrogation?.asked ?? clues.length,
      lastRound: state.interrogation?.lastRound ?? 0,
    },
  };
  return { ok: true, state: next, clue: updated };
}

/** 给 UI 用的口供统计。 */
export function interrogationSummary(state: TrainingState): { total: number; pending: number; confirmed: number; failed: number } {
  const clues = state.interrogation?.clues ?? [];
  return {
    total: clues.length,
    pending: clues.filter((c) => c.verdict === "unverified").length,
    confirmed: clues.filter((c) => c.verdict === "confirmed").length,
    failed: clues.filter((c) => c.verdict === "false" || c.verdict === "trap").length,
  };
}
