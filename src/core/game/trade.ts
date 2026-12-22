/**
 * 交易内核（讨价还价 · 誓约 · 封契 · 毁约惩罚）：纯函数状态机。
 *
 * 设计约定（写给接线者）：
 *   1. 全部函数是纯函数、不可变：返回新 state/新 contract，绝不修改入参对象或数组。
 *   2. 内核不碰真实背包。sealContract() 只产出 transfers 指令：
 *        [{ item, from, to }, ...]
 *      由 API / 引擎在落库事务里真正执行物品转移（扣 from、给 to），再写 state/contract。
 *      调用方应用 applyTransferToItems(items, transfers, owner) 可以拿到某人的新物品清单（纯函数）。
 *   3. 状态机：open（开局）→ countered（还价，可多次轮换）→ accepted（同意）→ sealed（封契/成交）
 *                       ↘ rejected（拒绝，终态）     sealed → broken（毁约，终态）
 *      非法迁移一律 throw TradeError（不是静默返回原 state）；调用方可用 try/catch 或看 error.code。
 *   4. 誓约 TradeOath：
 *        none       无誓约——毁约 punishment "none"：没人能拿你怎样，但信誉略损（reputationDelta < 0）。
 *        reputation 信义之约——毁约 punishment "reputation_loss"：信誉大跌（-30），按阈值掉档。
 *        heavenly   天道誓言——毁约 punishment "heavenly_tribulation"，deathByOath: true，天谴雷劫。
 *   5. 时间戳 at 只来自入参（offer.at / now 可选参数）；不读 Date.now，方便测试与回放。
 */

export type TradeOath = "none" | "reputation" | "heavenly";
export type TradeStatus = "open" | "countered" | "accepted" | "sealed" | "rejected" | "broken";
export type TradePunishment = "none" | "reputation_loss" | "heavenly_tribulation";
export type ReputationTier = "high" | "mid" | "low";
export type TradeErrorCode =
  | "INVALID_ARGUMENT"
  | "INVALID_PARTIES"
  | "UNKNOWN_PARTY"
  | "NOT_YOUR_TURN"
  | "ILLEGAL_TRANSITION";

export class TradeError extends Error {
  readonly code: TradeErrorCode;
  constructor(code: TradeErrorCode, message: string) {
    super(message);
    this.name = "TradeError";
    this.code = code;
  }
}

/** 一方在交易里的立场（给 UI/LLM 用；内核里由 offers 推导） */
export interface TradeParty {
  name: string;
  items: string[]; // 拿出来 / 要求的
  terms: string[];
}

export interface TradeOffer {
  id: string;
  from: string;
  give: string[]; // from 拿出来给对方的
  want: string[]; // from 要求对方给的
  terms?: string[];
  oath?: TradeOath;
  note?: string;
  at: number;
}

export type TradeLogKind = "propose" | "counter" | "accept" | "reject" | "seal" | "breach";

export interface TradeLogEntry {
  by: string;
  kind: TradeLogKind;
  text: string;
  at: number;
}

export interface TradeContract {
  id: string;
  a: string;
  b: string;
  aGives: string[]; // a 给 b 的
  bGives: string[]; // b 给 a 的
  aTerms: string[];
  bTerms: string[];
  oath: TradeOath;
  status: TradeStatus;
  round: number;
  at: number;
  log: TradeLogEntry[];
  /** 记录谁点了同意（extensions 字段，旧数据可缺省） */
  acceptedBy?: string;
}

export interface TradeState {
  id: string;
  a: string;
  b: string;
  status: TradeStatus;
  oath: TradeOath;
  /** 议价历史：每轮一手报价，最后一手是当前有效报价 */
  rounds: TradeOffer[];
  contract?: TradeContract;
  reputation?: Record<string, number>;
  /** 当前议价轮次：开局 1，每还价一手 +1，acceptTrade 时写入对方传来的 round */
  round: number;
  /** 谁点了同意 */
  acceptedBy?: string;
  /** 谁拒绝了 + 拒绝时说的话 */
  rejectedBy?: string;
  rejectText?: string;
}

export interface TradeTransfer {
  item: string;
  from: string;
  to: string;
}

export interface SealResult {
  state: TradeState;
  contract: TradeContract;
  transfers: TradeTransfer[];
  /** 守约奖励：oath 为 reputation / heavenly 时，封契双方各 +3；none 为 undefined */
  reputationDelta?: Record<string, number>;
}

export interface BreachEffects {
  /** 天道誓言毁约 → 死 */
  death: boolean;
  reputationDelta: number;
  reputationAfter: number;
  reputationTierBefore: ReputationTier;
  reputationTierAfter: ReputationTier;
}

export interface TradeBreachResult {
  status: "broken";
  by: string;
  against: string;
  oath: TradeOath;
  punishment: TradePunishment;
  deathByOath: boolean;
  /** 名义扣分（none -5 / reputation -30 / heavenly -100）；实际结果以 reputationAfter 为准（clamp 0..100） */
  reputationDelta: number;
  reputationAfter: number;
  /** 可直接喂给正文的叙事种子 */
  narrativeSeed: string;
  effects: BreachEffects;
  /** 已置 broken 并追加了一条 breach 日志的新契约（原 contract 不变） */
  contract: TradeContract;
  at: number;
}

export interface CreateTradeInput {
  id: string;
  a: string;
  b: string;
  offer: TradeOffer;
  round?: number;
  reputation?: Record<string, number>;
}

export interface BreachOptions {
  /** 毁约者当前信誉分（缺省 DEFAULT_REPUTATION = 60） */
  reputation?: number;
  at?: number;
}

// ── 常量 ────────────────────────────────────────────────────────────────────

export const DEFAULT_REPUTATION = 60;
export const REPUTATION_MIN = 0;
export const REPUTATION_MAX = 100;
/** 信誉档位：>= 80 高，>= 40 中，其余低 */
export const REPUTATION_HIGH_MIN = 80;
export const REPUTATION_MID_MIN = 40;
/** 不同誓约毁约的名义扣分 */
export const BREACH_REPUTATION_DELTA: Record<TradeOath, number> = {
  none: -5,
  reputation: -30,
  heavenly: -100,
};
/** 守约封契：信义/天道誓约双方各 +3 */
export const SEAL_REPUTATION_REWARD = 3;

const MAX_ITEMS = 32;
const MAX_TERMS = 16;
const MAX_ITEM_LEN = 80;
const MAX_TERM_LEN = 160;
const MAX_NOTE_LEN = 200;

// ── 小工具 ──────────────────────────────────────────────────────────────────

function cleanText(v: unknown, max = 120): string {
  return String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);
}

function cleanList(v: unknown, maxLen = MAX_ITEM_LEN, limit = MAX_ITEMS): string[] {
  if (!Array.isArray(v)) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const raw of v) {
    const s = cleanText(raw, maxLen);
    if (!s || seen.has(s)) continue;
    seen.add(s);
    out.push(s);
    if (out.length >= limit) break;
  }
  return out;
}

function uniqList(v: string[] | undefined): string[] {
  return cleanList(v, 300, 128);
}

export function normOath(v: unknown, fallback: TradeOath = "none"): TradeOath {
  return v === "none" || v === "reputation" || v === "heavenly" ? v : fallback;
}

export function clampReputation(score: number): number {
  const n = Number.isFinite(Number(score)) ? Math.round(Number(score)) : DEFAULT_REPUTATION;
  return Math.max(REPUTATION_MIN, Math.min(REPUTATION_MAX, n));
}

export function reputationTier(score: number): ReputationTier {
  const s = clampReputation(score);
  if (s >= REPUTATION_HIGH_MIN) return "high";
  if (s >= REPUTATION_MID_MIN) return "mid";
  return "low";
}

export function oathLabel(oath: TradeOath): string {
  if (oath === "heavenly") return "天道誓言";
  if (oath === "reputation") return "信义之约";
  return "无誓约";
}

export function tradeStatusLabel(status: TradeStatus): string {
  switch (status) {
    case "open":
      return "待回应";
    case "countered":
      return "还价中";
    case "accepted":
      return "已同意（待封契）";
    case "sealed":
      return "已成交（封契）";
    case "rejected":
      return "已拒绝";
    case "broken":
      return "已毁约";
    default:
      return String(status);
  }
}

function assertParty(state: { a: string; b: string }, name: unknown, what = "出价人"): string {
  const who = cleanText(name, MAX_ITEM_LEN);
  if (who !== state.a && who !== state.b) {
    throw new TradeError("UNKNOWN_PARTY", `${what}「${who}」不是这笔交易的当事人（${state.a} / ${state.b}）`);
  }
  return who;
}

function assertBargaining(state: TradeState, action: string): void {
  if (state.status !== "open" && state.status !== "countered") {
    throw new TradeError(
      "ILLEGAL_TRANSITION",
      `当前状态「${tradeStatusLabel(state.status)}」（${state.status}）不能${action}`
    );
  }
}

function otherOf(state: { a: string; b: string }, name: string): string {
  return name === state.a ? state.b : state.a;
}

function lastOfferOf(state: TradeState): TradeOffer {
  const last = state.rounds[state.rounds.length - 1];
  if (!last) throw new TradeError("INVALID_ARGUMENT", `交易 ${state.id} 没有任何报价`);
  return last;
}

function latestOfferBy(rounds: TradeOffer[], name: string): TradeOffer | undefined {
  for (let i = rounds.length - 1; i >= 0; i--) {
    if (rounds[i].from === name) return rounds[i];
  }
  return undefined;
}

function cleanOffer(raw: TradeOffer, fallbackId: string, fallbackAt: number, fallbackOath: TradeOath): TradeOffer {
  const r = (raw ?? {}) as Partial<TradeOffer>;
  const at = Number.isFinite(Number(r.at)) ? Number(r.at) : fallbackAt;
  return {
    id: cleanText(r.id, 80) || fallbackId,
    from: cleanText(r.from, MAX_ITEM_LEN),
    give: cleanList(r.give),
    want: cleanList(r.want),
    terms: cleanList(r.terms, MAX_TERM_LEN, MAX_TERMS),
    oath: normOath(r.oath, fallbackOath),
    ...(cleanText(r.note, MAX_NOTE_LEN) ? { note: cleanText(r.note, MAX_NOTE_LEN) } : {}),
    at,
  };
}

// ── 状态机 ──────────────────────────────────────────────────────────────────

/**
 * 开局：a、b 两方，第一手报价 offer（通常 from = a）。
 * 返回 status "open" 的 TradeState。校验两方不同、报价人属于两方之一。
 */
export function createTrade(input: CreateTradeInput): TradeState {
  const id = cleanText(input?.id, 80);
  if (!id) throw new TradeError("INVALID_ARGUMENT", "createTrade 需要交易 id");
  const a = cleanText(input?.a, MAX_ITEM_LEN);
  const b = cleanText(input?.b, MAX_ITEM_LEN);
  if (!a || !b || a === b) throw new TradeError("INVALID_PARTIES", `交易双方必须是两个不同的人（a="${a}"，b="${b}"）`);
  if (!input.offer || typeof input.offer !== "object") throw new TradeError("INVALID_ARGUMENT", "createTrade 需要第一手报价 offer");
  const rawFrom = cleanText(input.offer.from, MAX_ITEM_LEN);
  if (rawFrom !== a && rawFrom !== b) {
    throw new TradeError("UNKNOWN_PARTY", `报价人「${rawFrom}」不是这笔交易的当事人（${a} / ${b}）`);
  }
  const oath = normOath(input.offer.oath);
  const offer = cleanOffer({ ...input.offer, from: rawFrom }, `${id}-offer-1`, 0, oath);
  offer.oath = oath;
  const round = Number.isFinite(Number(input.round)) && Number(input.round) >= 1 ? Math.trunc(Number(input.round)) : 1;
  const state: TradeState = {
    id,
    a,
    b,
    status: "open",
    oath,
    rounds: [offer],
    round,
  };
  if (input.reputation && typeof input.reputation === "object") state.reputation = { ...input.reputation };
  return state;
}

/**
 * 还价：必须是轮到的那一方（不能是上一手报价的同一个人）。
 * 新报价的 give/want/terms 覆盖旧报价；oath 缺省沿用 state.oath；轮次 +1，状态 → "countered"。
 */
export function proposeCounter(state: TradeState, offer: TradeOffer): TradeState {
  assertBargaining(state, "继续还价");
  const last = lastOfferOf(state);
  const from = assertParty(state, offer?.from, "还价人");
  if (from === last.from) {
    const waiting = otherOf(state, from);
    throw new TradeError("NOT_YOUR_TURN", `${from} 不能连续出价：上一手是 ${last.from} 提的，现在等 ${waiting} 回应`);
  }
  const oath = normOath(offer.oath, state.oath);
  const next = cleanOffer(offer, `${state.id}-offer-${state.rounds.length + 1}`, last.at, oath);
  next.from = from;
  next.oath = oath;
  return {
    ...state,
    status: "countered",
    oath,
    rounds: [...state.rounds, next],
    round: (Number.isFinite(Number(state.round)) ? Number(state.round) : state.rounds.length) + 1,
  };
}

/**
 * 同意：by 必须是收到最后一手报价的对方（不能接受自己刚提的报价）。
 * 状态 → "accepted"，记 acceptedBy。
 */
export function acceptTrade(state: TradeState, by: string, round?: number): TradeState {
  assertBargaining(state, "同意交易");
  const last = lastOfferOf(state);
  const who = assertParty(state, by, "同意人");
  if (who === last.from) {
    throw new TradeError("NOT_YOUR_TURN", `${who} 不能同意自己刚提的报价——要等 ${otherOf(state, who)} 回应`);
  }
  const r =
    Number.isFinite(Number(round)) && Number(round) >= 1
      ? Math.trunc(Number(round))
      : Number.isFinite(Number(state.round))
        ? Math.trunc(Number(state.round))
        : state.rounds.length;
  return { ...state, status: "accepted", acceptedBy: who, round: r };
}

/**
 * 拒绝：任一方都可以拒绝/退出议价。状态 → "rejected"（终态），记 rejectedBy / rejectText。
 */
export function rejectTrade(state: TradeState, by: string, text = ""): TradeState {
  assertBargaining(state, "拒绝交易");
  const who = assertParty(state, by, "拒绝人");
  const note = cleanText(text, MAX_NOTE_LEN);
  return {
    ...state,
    status: "rejected",
    rejectedBy: who,
    ...(note ? { rejectText: note } : {}),
  };
}

function offerSummaryText(o: TradeOffer): string {
  const parts: string[] = [];
  parts.push(`给 ${o.give.length ? o.give.join("、") : "（无）"}`);
  parts.push(`要 ${o.want.length ? o.want.join("、") : "（无）"}`);
  if (o.terms && o.terms.length) parts.push(`条件：${o.terms.join("；")}`);
  if (o.oath) parts.push(`誓约：${oathLabel(o.oath)}`);
  if (o.note) parts.push(`备注：${o.note}`);
  return parts.join("；");
}

/**
 * 封契（成交）：只有 accepted 的 state 才能封存。
 * 以“最后一手（被接受的那份报价）”为准生成 contract：
 *   aGives = a 给 b 的物品；bGives = b 给 a 的物品
 *   aTerms/bTerms = a、b 各自最近一版报价里的条件
 * 同时产出 transfers 指令（from → to），按 (from,to,item) 去重；
 * 以及守约奖励 reputationDelta（信义/天道誓约双方各 +SEAL_REPUTATION_REWARD；none 无）。
 *
 * 注意：不修改真实背包，也不改入参 state；由调用方把 transfers 落地。
 * now 省略时取最后一手报价的 at。
 */
export function sealContract(state: TradeState, now?: number): SealResult {
  if (state.status !== "accepted") {
    throw new TradeError("ILLEGAL_TRANSITION", `只有对方已同意的交易才能封契（当前：${state.status}）；先 acceptTrade`);
  }
  if (!state.acceptedBy) throw new TradeError("ILLEGAL_TRANSITION", "accepted 状态缺少 acceptedBy，无法确认谁同意了这笔交易");
  const last = lastOfferOf(state);
  const a = state.a;
  const b = state.b;
  const proposer = last.from;
  if (proposer !== a && proposer !== b) throw new TradeError("UNKNOWN_PARTY", `最后一手报价人「${proposer}」不是当事人`);
  const at = Number.isFinite(Number(now)) ? Number(now) : last.at;
  const oath = normOath(state.oath);

  // 以最后一手为准：proposer 的 give 给对方，want 从对方那里拿
  const aGives = proposer === a ? uniqList(last.give) : uniqList(last.want);
  const bGives = proposer === b ? uniqList(last.give) : uniqList(last.want);
  const aTerms = uniqList(latestOfferBy(state.rounds, a)?.terms);
  const bTerms = uniqList(latestOfferBy(state.rounds, b)?.terms);

  const log: TradeLogEntry[] = [];
  state.rounds.forEach((o, i) => {
    log.push({
      by: o.from,
      kind: i === 0 ? "propose" : "counter",
      text: `${o.from} ${i === 0 ? "开价" : "还价"}：${offerSummaryText(o)}`,
      at: o.at,
    });
  });
  log.push({ by: state.acceptedBy, kind: "accept", text: `${state.acceptedBy} 同意了这笔交易`, at });
  const sealText =
    oath === "heavenly"
      ? "契约封存：天道誓言已立，背约者天诛地灭"
      : oath === "reputation"
        ? "契约封存：以信誉作保，背约者信誉扫地"
        : "契约封存：双方画押，口头约定无额外约束";
  log.push({ by: "契印", kind: "seal", text: sealText, at });

  const contract: TradeContract = {
    id: state.id,
    a,
    b,
    aGives,
    bGives,
    aTerms,
    bTerms,
    oath,
    status: "sealed",
    round: Number.isFinite(Number(state.round)) ? Number(state.round) : state.rounds.length,
    at,
    log,
    acceptedBy: state.acceptedBy,
  };

  const transfers: TradeTransfer[] = [];
  const seen = new Set<string>();
  const pushTransfer = (item: string, from: string, to: string) => {
    const key = `${from}\u0000${to}\u0000${item}`;
    if (seen.has(key)) return;
    seen.add(key);
    transfers.push({ item, from, to });
  };
  for (const item of aGives) pushTransfer(item, a, b);
  for (const item of bGives) pushTransfer(item, b, a);

  let reputationDelta: Record<string, number> | undefined;
  if (oath === "reputation" || oath === "heavenly") {
    reputationDelta = { [a]: SEAL_REPUTATION_REWARD, [b]: SEAL_REPUTATION_REWARD };
  }

  const nextState: TradeState = { ...state, status: "sealed", oath, contract };
  return {
    state: nextState,
    contract,
    transfers,
    ...(reputationDelta ? { reputationDelta } : {}),
  };
}

/**
 * 毁约结算（纯函数）。只有 sealed 的 contract 能毁约；by 必须是 a 或 b。
 * - oath none       → punishment "none"、deathByOath false、reputationDelta -5
 * - oath reputation → punishment "reputation_loss"、deathByOath false、reputationDelta -30
 * - oath heavenly   → punishment "heavenly_tribulation"、deathByOath true、reputationDelta -100（clamp→0）
 * reputationAfter = clamp(before + delta)；effects 里带前后 tier（可能掉档）。
 * 返回的新 contract.status = "broken" 且 log 末尾追加一条 kind "breach"；入参不变。
 */
export function breachContract(contract: TradeContract, by: string, opts: BreachOptions = {}): TradeBreachResult {
  if (!contract || typeof contract !== "object") throw new TradeError("INVALID_ARGUMENT", "breachContract 需要契约");
  if (contract.status !== "sealed") {
    throw new TradeError("ILLEGAL_TRANSITION", `只有已封存的契约才能毁约（当前：${contract.status}）；先完成 sealContract`);
  }
  const who = cleanText(by, MAX_ITEM_LEN);
  if (who !== contract.a && who !== contract.b) {
    throw new TradeError("UNKNOWN_PARTY", `毁约人「${who}」不是契约当事人（${contract.a} / ${contract.b}）`);
  }
  const against = who === contract.a ? contract.b : contract.a;
  const oath: TradeOath = normOath(contract.oath);
  const at = Number.isFinite(Number(opts.at)) ? Number(opts.at) : contract.at;
  const before = clampReputation(Number.isFinite(Number(opts.reputation)) ? Number(opts.reputation) : DEFAULT_REPUTATION);
  const delta = BREACH_REPUTATION_DELTA[oath];
  const after = clampReputation(before + delta);
  const tierBefore = reputationTier(before);
  const tierAfter = reputationTier(after);

  let punishment: TradePunishment;
  let deathByOath = false;
  let narrativeSeed: string;
  if (oath === "heavenly") {
    punishment = "heavenly_tribulation";
    deathByOath = true;
    narrativeSeed =
      `天道誓言反噬：${who}背誓毁约，违背了与${against}的契约——誓约既立，天道不容欺。` +
      `话音未落，劫云骤聚，一道天谴雷劫轰然劈落，${who}当场身陨道消。`;
  } else if (oath === "reputation") {
    punishment = "reputation_loss";
    narrativeSeed =
      `${who}背誓毁约，背弃了与${against}的信义之约。此事一经传开，${who}信誉大跌（${before} → ${after}，${tierAfter}档）。`;
  } else {
    punishment = "none";
    narrativeSeed =
      `${who}毁约了与${against}的口头约定。既无天道誓言、也无信义作保，无人能拿${who}如何，只是${who}的信誉略损（${before} → ${after}）。`;
  }

  const logEntry: TradeLogEntry = { by: who, kind: "breach", text: narrativeSeed, at };
  const nextContract: TradeContract = {
    ...contract,
    status: "broken",
    log: [...(Array.isArray(contract.log) ? contract.log : []), logEntry],
  };
  const effects: BreachEffects = {
    death: deathByOath,
    reputationDelta: delta,
    reputationAfter: after,
    reputationTierBefore: tierBefore,
    reputationTierAfter: tierAfter,
  };
  return {
    status: "broken",
    by: who,
    against,
    oath,
    punishment,
    deathByOath,
    reputationDelta: delta,
    reputationAfter: after,
    narrativeSeed,
    effects,
    contract: nextContract,
    at,
  };
}

/**
 * 给 LLM / 正文看的交易摘要：双方、当前最新报价（各自最近一版）、条件、誓约、状态、经过要点。
 */
export function describeTradeState(state: TradeState): string {
  const lines: string[] = [];
  const oath = normOath(state.oath);
  lines.push(
    `【交易 ${state.id}】${state.a} ⇄ ${state.b} ｜ 状态：${tradeStatusLabel(state.status)} ｜ 誓约：${oathLabel(oath)} ｜ 轮次：${state.round ?? state.rounds.length}`
  );
  const aOffer = latestOfferBy(state.rounds, state.a);
  const bOffer = latestOfferBy(state.rounds, state.b);
  if (aOffer) lines.push(`- ${state.a}（最近一版）：${offerSummaryText(aOffer)}`);
  if (bOffer) lines.push(`- ${state.b}（最近一版）：${offerSummaryText(bOffer)}`);
  const last = state.rounds[state.rounds.length - 1];
  if (last && (state.status === "open" || state.status === "countered")) {
    lines.push(`- 当前最新报价来自 ${last.from}：${offerSummaryText(last)}`);
  }
  if (state.rounds.length) {
    lines.push(`- 经过（${state.rounds.length} 手）：`);
    state.rounds.forEach((o, i) => {
      lines.push(`  ${i + 1}. ${o.from} ${i === 0 ? "开价" : "还价"}：${offerSummaryText(o)}`);
    });
  }
  if (state.status === "accepted") {
    lines.push(`- ${state.acceptedBy ?? state.a} 已同意，等待封契（seal）`);
  }
  if (state.status === "rejected") {
    lines.push(`- ${state.rejectedBy ?? "一方"} 拒绝了这笔交易${state.rejectText ? `：${state.rejectText}` : ""}`);
  }
  if (state.contract) {
    const c = state.contract;
    lines.push(`- 契约（${tradeStatusLabel(c.status)}，${oathLabel(c.oath)}）：${c.a} 给 ${c.b}：${c.aGives.length ? c.aGives.join("、") : "（无）"}；${c.b} 给 ${c.a}：${c.bGives.length ? c.bGives.join("、") : "（无）"}`);
    if (c.aTerms.length) lines.push(`- ${c.a} 的条件：${c.aTerms.join("；")}`);
    if (c.bTerms.length) lines.push(`- ${c.b} 的条件：${c.bTerms.join("；")}`);
  }
  return lines.join("\n");
}

/**
 * 把 transfers 应用到一个“物品名清单”（纯函数，不改入参）。
 * owner 是这份清单的主人：from === owner 的物品各移除一件（找不到就跳过），to === owner 的物品追加进来。
 * 带数量的背包由引擎自己落地；这里只是方便展示/测试的字符串版。
 */
export function applyTransferToItems(items: string[], transfers: TradeTransfer[], owner: string): string[] {
  const who = cleanText(owner, MAX_ITEM_LEN);
  if (!who) throw new TradeError("INVALID_ARGUMENT", "applyTransferToItems 需要 owner（这份物品清单属于谁）");
  const out = (Array.isArray(items) ? items : []).map((x) => String(x ?? "").trim()).filter(Boolean);
  for (const t of Array.isArray(transfers) ? transfers : []) {
    if (!t || t.from !== who || !t.item) continue;
    const i = out.indexOf(t.item);
    if (i >= 0) out.splice(i, 1);
  }
  for (const t of Array.isArray(transfers) ? transfers : []) {
    if (!t || t.to !== who || !t.item) continue;
    out.push(t.item);
  }
  return out;
}
