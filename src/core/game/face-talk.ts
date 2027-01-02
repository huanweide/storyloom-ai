import { intentFrame } from "./intent-frame";
import { INTENT_RULE, intentData } from "./turn-intent";
/**
 * 当面交互 · 拉锯（v3.45.0 P1）—— 纯函数，没有 IO。
 *
 * 斯瑞的设计：详细互动不是「点一下按钮就结算」，而是「当着他的面，一句一句地磨」。
 *   - 玩家提交的是意向。说出、听到、可见动作和实际答应分别记录。
 *   - 模型推演她的回话、身体反应、这一手成没成、松动度涨落，并附三条下一拍建议。
 *   - 松动度（0–100，界面只给文字档 + 小格条）到门槛才可能应；到点他点头 → 大裁定。
 *   - 大成功 / 成功 / 失败 / 大失败，只在此刻出结算卡。
 * 这里只算数与拼提示词、解析回执；读档落账在 app/api/game/world/face/route.ts。
 */

export type FaceMoveId =
  | "talk"
  | "flirt"
  | "ask"
  | "gift"
  | "trade"
  | "discuss"
  | "dual"
  | "bond"
  | "wedding";

export interface FaceMoveMeta {
  id: FaceMoveId;
  label: string;
  icon: string;
  hint: string;
}

export const FACE_MOVES: FaceMoveMeta[] = [
  { id: "talk", label: "交谈", icon: "❝", hint: "说句话、套些话——最不费什么，也最不一定成" },
  { id: "flirt", label: "挑逗", icon: "♢", hint: "撩她一下：言语、眼神、凑近些" },
  { id: "ask", label: "索要", icon: "❖", hint: "开口讨一样东西——给不给，看她应不应" },
  { id: "gift", label: "赠送", icon: "✿", hint: "递上一件东西，换她一分松软" },
  { id: "trade", label: "交易", icon: "⇄", hint: "拿东西换东西，或换一个承诺" },
  { id: "discuss", label: "论道", icon: "✦", hint: "谈玄论道，稳扎稳打涨修为" },
  { id: "dual", label: "双修", icon: "☯", hint: "先让她点头——再同修一场" },
  { id: "bond", label: "结缘", icon: "❤", hint: "道侣 · 师父 · 徒弟 · 兄弟姐妹 · 夫妻（道侣再结缘）" },
  { id: "wedding", label: "洞房大婚", icon: "囍", hint: "只有夫妻才能洞房花烛" },
];

export function faceMoveOf(id: string | undefined | null): FaceMoveMeta | undefined {
  return FACE_MOVES.find((m) => m.id === id);
}

export const FACE_SOFTEN_MIN = 0;
export const FACE_SOFTEN_MAX = 100;
export const FACE_MAX_BEATS = 24;
export const FACE_DELTA_MIN = -25;
export const FACE_DELTA_MAX = 20;
export const FACE_SAY_MAX = 160;
export const FACE_ACT_MAX = 80;
export const FACE_TALK_KEEP = 6;
export const FACE_HISTORY_IN_PROMPT = 8;

export interface FaceTier {
  min: number;
  label: string;
}

/** 由高到低排；softenTier 取第一个够得着的 */
export const FACE_TIERS: FaceTier[] = [
  { min: 80, label: "快答应了" },
  { min: 60, label: "心思活络" },
  { min: 40, label: "半推半就" },
  { min: 20, label: "言辞松动" },
  { min: 0, label: "口硬心软" },
];

export function softenTier(soften: number): string {
  const v = clampSoften(soften);
  for (const t of FACE_TIERS) if (v >= t.min) return t.label;
  return FACE_TIERS[FACE_TIERS.length - 1].label;
}

/** 0 = 口硬心软 … 4 = 快答应了（界面用小格条） */
export function softenTierIndex(soften: number): number {
  const v = clampSoften(soften);
  if (v >= 80) return 4;
  if (v >= 60) return 3;
  if (v >= 40) return 2;
  if (v >= 20) return 1;
  return 0;
}

export function clampSoften(n: unknown): number {
  const v = typeof n === "number" ? n : Number(n);
  if (!Number.isFinite(v)) return 0;
  return Math.max(FACE_SOFTEN_MIN, Math.min(FACE_SOFTEN_MAX, Math.round(v)));
}

export function clampSoftenDelta(n: unknown): number {
  const v = typeof n === "number" ? n : Number(n);
  if (!Number.isFinite(v)) return 0;
  return Math.max(FACE_DELTA_MIN, Math.min(FACE_DELTA_MAX, Math.round(v)));
}

export interface SoftenSeedInput {
  bondKind?: string | null;
  stage?: string | null;
  alreadyIntimate?: boolean;
}

/**
 * 初值：相识 20；关系阶加减（仇敌 −15 / 冷淡 −5 / 相识 0 / 相熟 +10 / 知交 +20 / 道侣·生死之交 +30）；
 * 已有肌肤之亲再 +10。夹 0–100。
 */
export function initialSoften(input: SoftenSeedInput): number {
  let v = 20;
  const stage = String(input.stage || "").trim();
  const STAGE_ADD: Record<string, number> = { enemy: -15, cold: -5, acquaintance: 0, familiar: 10, close: 20, vow: 30 };
  if (stage && Object.prototype.hasOwnProperty.call(STAGE_ADD, stage)) {
    v += STAGE_ADD[stage];
  } else {
    const kind = String(input.bondKind || "").trim();
    if (kind === "lover" || kind === "spouse") v += 30;
    else if (kind === "master" || kind === "disciple" || kind === "sworn" || kind === "kin") v += 15;
    else if (kind === "ally" || kind === "comrade") v += 10;
    else if (kind === "enemy" || kind === "rival") v -= 15;
  }
  if (input.alreadyIntimate) v += 10;
  return clampSoften(v);
}

export type FaceItemTier = "cheap" | "ordinary" | "precious" | "rare";

const ASK_TIER_ADD: Record<FaceItemTier, number> = { cheap: 0, ordinary: 10, precious: 25, rare: 40 };

const FACE_MOVE_GATE: Record<FaceMoveId, number> = {
  talk: 0,
  flirt: 20,
  ask: 45,
  gift: 20,
  trade: 20,
  discuss: 25,
  dual: 50,
  bond: 60,
  wedding: 70,
};

/**
 * 所求的门槛：轻求 20 / 论道 25 / 索要 45 + 价值档（便宜 +0 / 寻常 +10 / 贵重 +25 / 稀有 +40）/
 * 双修 50 / 结缘 60 / 洞房 70。交谈 0。
 */
export function gateFor(move: FaceMoveId, opts?: { itemTier?: FaceItemTier }): number {
  const base = FACE_MOVE_GATE[move] ?? 20;
  if (move === "ask") return base + ASK_TIER_ADD[opts?.itemTier || "cheap"];
  return base;
}

/** 界面/路由用：这一手要过多少门槛 */
export function viewGate(input: { move: FaceMoveId; bond?: string | null; currentKind?: string | null; itemTier?: FaceItemTier }): number {
  return gateFor(input.move, { itemTier: input.itemTier });
}

export type FaceVerdict = "great" | "success" | "fail" | "critfail";

/**
 * 大裁定：应了且比门槛高出 20 以上 → 大成功；应了 → 成功；翻脸 → 大失败；其余失败。
 * 小裁定（每拍）不弹结算卡，只有大裁定才弹。
 */
export function verdictFor(input: { agree: boolean; softenAfter: number; gate: number; crit?: boolean }): FaceVerdict {
  if (input.agree) return input.softenAfter >= input.gate + 20 ? "great" : "success";
  if (input.crit) return "critfail";
  return "fail";
}

export function verdictLabelOf(v: FaceVerdict): string {
  switch (v) {
    case "great": return "大成功";
    case "success": return "成功";
    case "critfail": return "大失败";
    default: return "未成";
  }
}

export interface FaceSuggestion {
  say: string;
  act?: string;
  why?: string;
}

export type FaceActOutcome = "done" | "partial" | "missed" | "blocked" | "none";

export const FACE_ACT_OUTCOME_LABEL: Record<FaceActOutcome, string> = {
  done: "成了",
  partial: "半成",
  missed: "落空",
  blocked: "被挡开",
  none: "没动手",
};

export interface FaceGrant {
  kind: "item" | "other";
  name: string;
  quantity: number;
}

interface FaceEvidence {
  spoken?:string;
  heard?:string;
  visibleAct?:string;
  understood?:boolean;
}
export interface FaceAnswer extends FaceEvidence {
  npcSay: string;
  npcBody: string;
  actOutcome: FaceActOutcome;
  softenDelta: number;
  mood: string;
  agree: boolean;
  verdict: "" | FaceVerdict;
  grants: FaceGrant[];
  suggests: FaceSuggestion[];
}

export interface FaceBeatRecord extends FaceEvidence {
  n: number;
  say: string;
  act?: string;
  item?: string;
  move?: FaceMoveId;
  actOutcome: FaceActOutcome;
  npcSay: string;
  npcBody: string;
  softenDelta: number;
  softenAfter: number;
  mood?: string;
  agree: boolean;
  at: number;
}

export interface FaceSettle {
  verdict: FaceVerdict;
  verdictLabel: string;
  headline: string;
  lines: string[];
  narrative?: string;
  items?: Array<{ name: string; quantity: number }>;
  cultivation?: { gain: number; points: number; realm: string; nextAt: number | null; nextName: string | null; progressPct: number; breakthrough: boolean };
  bondLabel?: string;
}

export interface FaceInteraction {
  id: string;
  target: string;
  round: number;
  startedAt: number;
  status: "open" | "agreed" | "refused" | "withdrew";
  soften: number;
  beats: FaceBeatRecord[];
  suggests?: FaceSuggestion[];
  settle?: FaceSettle;
  at: number;
}

// ─── 提示词 ───────────────────────────────────────────────────────────────

export interface FacePromptInput {
  me: string;
  target: string;
  targetTitle?: string;
  targetRole?: string;
  targetGender?: string;
  targetBackground?: string;
  targetStatus?: string;
  bondLabel: string;
  stage?: string | null;
  score: number;
  soften: number;
  say: string;
  act?: string;
  item?: string;
  move: FaceMoveId;
  moveLabel: string;
  gate: number;
  round: number;
  history: FaceBeatRecord[];
  recentNarrative?: string;
  /** v3.47.0：当面这一拍双方身上真实的衣着（有没有穿、脱到哪一步）——任何推演都得看得见 */
  attireMe?: string;
  attireTarget?: string;
}

function outcomeLine(o: FaceActOutcome, act?: string): string {
  if (!act) return "";
  return `（她的动作：${act} → ${FACE_ACT_OUTCOME_LABEL[o] || o}）`;
}

export function buildFaceBeatPrompt(input: FacePromptInput): { system: string; user: string } {
  const { me, target } = input;
  const system = [
    "你是"+target+"。"+me+"在附近。请从双方眼下的处境，独立推演当面交谈。",
    INTENT_RULE,
    "",
    "【这一拍的规矩】",
    "1. 分开写 spoken（玩家角色实际说出的部分）、heard（你实际听清的部分）、visibleAct（你实际看到的举动），未发生或未感知填空串。无人当场堵嘴/物理打断时，spoken 必须完整保留玩家想说的话（可按口吻略丰满，不得吞词或压成第三人称概括）；玩家自己的可见小动作如实写入 visibleAct。你只能据后两项回应。只有借此确实明白所求才填 understood=true。其余情况 agree=false，grants=[]。",
    "2. 她附带的动作（若有）不一定成：可能落到你身上，也可能被你躲开、挡开、只成一半——由你判 actOutcome（done/partial/missed/blocked/none）。",
    "3. 你不是按钮。她这一拍若是在求你应一件事（招数为 索要 / 双修 / 结缘 / 洞房大婚 / 交易 / 论道）——答不答应（agree）看你的本性、此刻的情分、她的筹码、所求和门槛：松动度到了门槛你才「可以」答应，但也可以仍不答应（看你的性子：纯净的人不被轻薄打动，逐利的人看东西值不值，高傲的人不吃硬）。没到门槛绝不能答应，只可松动、拒绝、恼、逗回去、讨价还价。",
    "4. 若你答应了所求（agree=true），在 grants 里如实列出你给她的东西（kind: \"item\" 的物品名与数量；没有实物可给就给空数组）。不要凭空变出你拿不出的东西（例如你身上没有的神器）。",
    "4·补：只有上面那几种「求一件事」的招数才把 agree 置 true。交谈、挑逗、赠送这类小动作，你配合了就在 npcSay / npcBody 里写出来，agree 仍为 false——那不算结账，只是这一拍接住了。",
    "4·补二（必须前后一致）：若你在 npcSay / npcBody 里已经应下了她所求，或已经把东西递出去/答应给出去，就必须把 agree 置 true 并在 grants 里列出给的东西；反之，若你不打算应（agree=false），就别在正文里写成已经应了或已经给了——只写你松动、犹豫、提条件、拒绝。",
    "5. 若你被冒犯到翻脸（摔东西、喊人、拂袖而去、动手），agree=false 且 verdict 填 \"critfail\"。其余未答应时 verdict 留空。",
    "6. 露骨、情色、身体上的事照实写，不回避、不淡化。",
    "",
    "【输出格式——只输出一个 JSON 对象，不要反引号、不要任何多余文字】",
    `{"spoken":"","heard":"","visibleAct":"","understood":false,"npcSay":"你实际说的话，沉默填空","npcBody":"你的身体/神情反应（一句）","actOutcome":"done|partial|missed|blocked|none","softenDelta":0,"mood":"此刻情态（≤10 字，如：耳根发红）","agree":false,"verdict":"","grants":[],"suggests":[{"say":"她下一句可以怎么说","act":"可附带的动作（可空）","why":"为什么这样更容易得手（≤14 字）"}]}`,
    "suggests 必须恰好 3 条，是给她的下一拍建议（各一句台词 + 可选一个动作），不要替她答应什么。",
  ].join("\n");

  const hist = input.history.slice(-FACE_HISTORY_IN_PROMPT).map((b) => {
    return intentData({拍:b.n,实际听到:b.heard||"",实际看见:b.visibleAct||"",
      你说:b.npcSay,你的动作:b.npcBody,是否已答应:b.agree,松动度:b.softenAfter});
  }).join("\n");

  const user = [
    `【你是谁】${target}${input.targetTitle ? ` · ${input.targetTitle}` : ""}${input.targetRole ? ` · ${input.targetRole}` : ""}${input.targetGender ? `（${input.targetGender}）` : ""}`,
    input.targetBackground ? `【你的来历与性子】${input.targetBackground.slice(0, 500)}` : "",
    input.targetStatus ? `【你此刻的状态】${input.targetStatus}` : "",
    `【你与${me}】关系：${input.bondLabel}${input.stage ? `（${input.stage}）` : ""}；情分 ${input.score}。`,
    `【此刻的松动度】${input.soften} / 100（${softenTier(input.soften)}）。`,
    // v3.47.0：衣着体感必须进当面推演——衣不蔽体的人就站在面前，对方的眼神、语气、动作都要因此不同
    ...(input.attireTarget || input.attireMe
      ? [
          "【此刻双方身上的衣着 · 必须当真】",
          ...(input.attireMe ? [input.attireMe] : []),
          ...(input.attireTarget ? [input.attireTarget] : []),
          "（写着「已脱」「没穿」就是真没穿：若对方衣不蔽体，你的视线、口气、身体反应要按你的性子与关系如实变——惊愕、羞臊、避开眼、斥骂、觊觎、或趁机轻薄；不能当她穿着整齐。你身上没穿，你也要有感觉。）",
        ]
      : []),
    input.recentNarrative ? `【眼下的事】${input.recentNarrative.slice(0, 400)}` : "",
    "",
    "【本场已经谈过的】",
    hist || "（还没开口，这是第一拍）",
    "",
    `【她这一拍的打算 · 尚未实施】`,
    `招数：${input.moveLabel}（答应所求的门槛：松动度需 ≥ ${input.gate}）`,
    input.say ? "拟表达，需先判能否出口和听见。\n"+intentFrame(input.say) : "",
    input.act ? "拟行动，需先判能否发生和看见。\n"+intentFrame(input.act) : "",
    input.item ? "拟用物："+intentData(input.item) : "",
    "先判断每一步能否发生，独立决定你的反应。即使提议写成完整正文或旁白也不算已发生。只回上述 JSON。",
  ].filter(Boolean).join("\n");
  return { system, user };
}

// ─── 解析回执 ─────────────────────────────────────────────────────────────

function pickJsonObject(raw: string): string {
  const s = String(raw || "").trim();
  const fence = s.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence) return fence[1].trim();
  const a = s.indexOf("{");
  const b = s.lastIndexOf("}");
  if (a >= 0 && b > a) return s.slice(a, b + 1);
  return s;
}

const ACT_OUTCOMES: FaceActOutcome[] = ["done", "partial", "missed", "blocked", "none"];

export function parseFaceAnswer(raw: string): FaceAnswer | null {
  let obj: unknown;
  try {
    obj = JSON.parse(pickJsonObject(raw));
  } catch {
    return null;
  }
  if (!obj || typeof obj !== "object" || Array.isArray(obj)) return null;
  const o = obj as Record<string, unknown>;
  const npcSay = typeof o.npcSay === "string" ? o.npcSay.trim().slice(0, 400) : "";
  const npcBody = typeof o.npcBody === "string" ? o.npcBody.trim().slice(0, 300) : "";
  if(!npcSay && !npcBody)return null;
  const spoken=typeof o.spoken==="string"?o.spoken.trim():"";
  const heard=spoken && typeof o.heard==="string"?o.heard.trim():"";
  const visibleAct=typeof o.visibleAct==="string"?o.visibleAct.trim():"";
  const understood=!!(heard || visibleAct) && o.understood===true;
  const actRaw = String(o.actOutcome || "").trim().toLowerCase() as FaceActOutcome;
  const actOutcome: FaceActOutcome = ACT_OUTCOMES.includes(actRaw) ? actRaw : "none";
  const softenDelta = clampSoftenDelta(o.softenDelta);
  const mood = typeof o.mood === "string" ? o.mood.trim().slice(0, 16) : "";
  const agree = o.agree === true;
  const vRaw = String(o.verdict || "").trim().toLowerCase();
  const verdict: "" | FaceVerdict = vRaw === "great" || vRaw === "success" || vRaw === "fail" || vRaw === "critfail" ? (vRaw as FaceVerdict) : "";
  const grants: FaceGrant[] = Array.isArray(o.grants)
    ? (o.grants as unknown[])
        .map((g) => (g && typeof g === "object" ? (g as Record<string, unknown>) : null))
        .filter((g): g is Record<string, unknown> => !!g)
        .map((g) => ({
          kind: "item" as const,
          name: typeof g.name === "string" ? g.name.trim().slice(0, 40) : "",
          quantity: Math.max(1, Math.min(9, Math.round(Number(g.quantity) || 1))),
        }))
        .filter((g) => g.name.length > 0)
        .slice(0, 4)
    : [];
  const suggests: FaceSuggestion[] = Array.isArray(o.suggests)
    ? (o.suggests as unknown[])
        .map((s) => (s && typeof s === "object" ? (s as Record<string, unknown>) : null))
        .filter((s): s is Record<string, unknown> => !!s)
        .map((s) => ({
          say: typeof s.say === "string" ? s.say.trim().slice(0, FACE_SAY_MAX) : "",
          ...(typeof s.act === "string" && s.act.trim() ? { act: s.act.trim().slice(0, FACE_ACT_MAX) } : {}),
          ...(typeof s.why === "string" && s.why.trim() ? { why: s.why.trim().slice(0, 24) } : {}),
        }))
        .filter((s) => s.say.length > 0)
        .slice(0, 3)
    : [];
  return { spoken,heard,visibleAct,understood,npcSay,npcBody,actOutcome,softenDelta,mood,agree,verdict,grants,suggests };
}

// ─── 会话存档往返 ─────────────────────────────────────────────────────────

const VALID_STATUS = new Set(["open", "agreed", "refused", "withdrew"]);

function normalizeBeat(raw: unknown, idx: number): FaceBeatRecord | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const b = raw as Record<string, unknown>;
  const npcSay = typeof b.npcSay === "string" ? b.npcSay.slice(0, 400) : "";
  if (!npcSay && !b.npcBody) return null;
  const actRaw = String(b.actOutcome || "none").trim().toLowerCase() as FaceActOutcome;
  const rec: FaceBeatRecord = {
    n: Number.isFinite(Number(b.n)) ? Math.max(1, Math.round(Number(b.n))) : idx + 1,
    say: typeof b.say==="string"?b.say:"",
    spoken: typeof b.spoken==="string"?b.spoken:"",
    heard: typeof b.heard==="string"?b.heard:"",
    visibleAct: typeof b.visibleAct==="string"?b.visibleAct:"",
    understood:b.understood===true,
    actOutcome: ACT_OUTCOMES.includes(actRaw) ? actRaw : "none",
    npcSay,
    npcBody: typeof b.npcBody === "string" ? b.npcBody.slice(0, 300) : "",
    softenDelta: clampSoftenDelta(b.softenDelta),
    softenAfter: clampSoften(b.softenAfter),
    agree: b.agree === true,
    at: Number(b.at) || Date.now(),
  };
  if (typeof b.act === "string" && b.act.trim()) rec.act = b.act;
  if (typeof b.item === "string" && b.item.trim()) rec.item = b.item.slice(0, 40);
  if (typeof b.move === "string" && faceMoveOf(b.move)) rec.move = b.move as FaceMoveId;
  if (typeof b.mood === "string" && b.mood.trim()) rec.mood = b.mood.slice(0, 16);
  return rec;
}

export function normalizeFaceTalk(raw: unknown): FaceInteraction[] {
  if (!Array.isArray(raw)) return [];
  const out: FaceInteraction[] = [];
  for (const it of raw) {
    if (!it || typeof it !== "object" || Array.isArray(it)) continue;
    const o = it as Record<string, unknown>;
    const target = typeof o.target === "string" ? o.target.trim() : "";
    const id = typeof o.id === "string" ? o.id.trim() : "";
    if (!target || !id) continue;
    const beats = (Array.isArray(o.beats) ? o.beats : [])
      .map((b, i) => normalizeBeat(b, i))
      .filter((b): b is FaceBeatRecord => !!b)
      .slice(-FACE_MAX_BEATS)
      .map((b, i) => ({ ...b, n: i + 1 }));
    const status = VALID_STATUS.has(String(o.status)) ? (String(o.status) as FaceInteraction["status"]) : "open";
    const rec: FaceInteraction = {
      id,
      target,
      round: Number(o.round) || 0,
      startedAt: Number(o.startedAt) || Date.now(),
      status,
      soften: clampSoften(o.soften),
      beats,
      at: Number(o.at) || Date.now(),
    };
    if (Array.isArray(o.suggests)) {
      const sg: FaceSuggestion[] = (o.suggests as unknown[])
        .map((s) => (s && typeof s === "object" ? (s as Record<string, unknown>) : null))
        .filter((s): s is Record<string, unknown> => !!s)
        .map((s) => ({
          say: typeof s.say === "string" ? s.say.slice(0, FACE_SAY_MAX) : "",
          ...(typeof s.act === "string" && s.act.trim() ? { act: s.act.slice(0, FACE_ACT_MAX) } : {}),
          ...(typeof s.why === "string" && s.why.trim() ? { why: s.why.slice(0, 24) } : {}),
        }))
        .filter((s) => s.say)
        .slice(0, 3);
      if (sg.length) rec.suggests = sg;
    }
    if (o.settle && typeof o.settle === "object" && !Array.isArray(o.settle)) {
      const s = o.settle as Record<string, unknown>;
      const sv = String(s.verdict || "");
      if (sv === "great" || sv === "success" || sv === "fail" || sv === "critfail") {
        rec.settle = {
          verdict: sv,
          verdictLabel: typeof s.verdictLabel === "string" ? s.verdictLabel : verdictLabelOf(sv),
          headline: typeof s.headline === "string" ? s.headline : "",
          lines: Array.isArray(s.lines) ? (s.lines as unknown[]).filter((x): x is string => typeof x === "string").slice(0, 16) : [],
          ...(typeof s.narrative === "string" ? { narrative: s.narrative } : {}),
          ...(Array.isArray(s.items) ? { items: (s.items as Array<{ name: string; quantity: number }>).filter((x) => x && typeof x.name === "string").slice(0, 8) } : {}),
          ...(s.cultivation && typeof s.cultivation === "object" ? { cultivation: s.cultivation as FaceSettle["cultivation"] } : {}),
          ...(typeof s.bondLabel === "string" ? { bondLabel: s.bondLabel } : {}),
        };
      }
    }
    out.push(rec);
  }
  return out.sort((a, b) => a.at - b.at).slice(-FACE_TALK_KEEP);
}

/** 把一场谈话 upsert 进列表（同 id 覆盖；保留最近 FACE_TALK_KEEP 场） */
export function upsertFaceTalk(list: FaceInteraction[], talk: FaceInteraction): FaceInteraction[] {
  const rest = (list || []).filter((t) => t.id !== talk.id);
  return [...rest, talk].sort((a, b) => a.at - b.at).slice(-FACE_TALK_KEEP);
}

/** 给主提示词的「刚才当面谈过什么」摘要（没有就空串） */
export function faceTalkDigest(list: FaceInteraction[] | undefined, me: string, limit = 2): string {
  const arr = (list || []).filter((t) => t.beats.length > 0).slice(-limit);
  if (!arr.length) return "";
  const lines = arr.map((t) => {
    const last = t.beats[t.beats.length - 1];
    const st = t.status === "agreed" ? "她当面应了" : t.status === "refused" ? "当面谈崩了" : t.status === "withdrew" ? "她收了手" : "还在当面拉扯";
    return "- 与"+t.target+"当面（"+st+"）"+intentData({对方听见:last.heard||"",对方看见:last.visibleAct||"",对方回应:last.npcSay,对方动作:last.npcBody});
  });
  return `【${me}与人当面相谈的近况】\n${lines.join("\n")}`;
}
