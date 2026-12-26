/**
 * promise-sync.ts —— 统一「约定账本」纯函数桥（v3.92.0 · P2）
 *
 * 背景：三本账各记各的——
 *   · world-status.tradeContracts（商铺 / 任务谈妥的条件）
 *   · ext.promises（当面应下的约定，含到期/兑现/失信）
 *   · contract-ledger（玩家失信 → 越界账 + 当事人认知）
 * 这里只做纯函数桥接，不读写磁盘、不调 LLM：
 *
 *   ① buildUnifiedPromises() 把两边镜像成同一个视图（active / fulfilled / broken）；
 *   ② tradeContractToChatPromise() 把一份商铺/任务契约镜像成 ChatPromise（状态一一对应）；
 *   ③ promisesForKarma() 让因果账同时看见对话约定与商铺/任务约定；
 *   ④ recordTradeBreach() 只在「契约已被明确判为 broken」时才触发 recordPromiseBreach，
 *      **绝不**把仍在 active 的契约按时限/猜测自动判违约。
 *
 * 当事人认知由 recordPromiseBreach → seedBeliefs 负责：即时只有对方（雇主/掌柜）知道，
 * 不广播全城；其他人只可能通过既有的关系网延迟转述听说。
 */
import { normalizeTradeContracts, type TradeContract } from "./world-status";
import { normalizePromises, type ChatPromise, type PromiseStatus } from "./world-promise";
import { recordPromiseBreach } from "./contract-ledger";
import { normalizeConsequenceState, type ConsequenceState } from "./consequence-state";
import type { BeliefDelivery, BeliefRecord } from "./belief-propagation";
import type { TransgressionIncident } from "./transgression";

export type UnifiedPromiseStatus = "active" | "fulfilled" | "broken";
export type UnifiedPromiseSource = "trade" | "promise";

export interface UnifiedPromise {
  /** 统一 id：对话约定沿用 `pr-…`；商铺/任务契约镜像为 `trd_<契约id去掉tc_>` */
  id: string;
  source: UnifiedPromiseSource;
  sourceId: string;
  title: string;
  /** 应下的人 */
  from: string;
  /** 对方 */
  to: string;
  owedBy: "player" | "npc";
  status: UnifiedPromiseStatus;
  round: number;
  dueRound?: number;
  knownBy: string[];
  /** 由任务委托生成的契约（无论旧数据 owedBy 写的是什么，履约人均为玩家） */
  task?: boolean;
}

const STATUS_TO_CHAT: Record<UnifiedPromiseStatus, PromiseStatus> = {
  active: "open",
  fulfilled: "kept",
  broken: "broken",
};

function clean(v: unknown, max: number): string {
  return String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);
}

/** 任务契约识别：id 前缀或旧数据里的「委托「…」」措辞。任务永远是玩家欠雇主一个交付。 */
export function isTaskContract(tc: Pick<TradeContract, "id" | "terms">): boolean {
  return /^tc_task_/.test(String(tc.id || "")) || /^委托「/.test(String(tc.terms || ""));
}

export function tradeContractOwedBy(tc: Pick<TradeContract, "id" | "terms" | "owedBy">): "player" | "npc" {
  return isTaskContract(tc) ? "player" : tc.owedBy === "npc" ? "npc" : "player";
}

/** 契约 → 镜像约定 id（≤40，只含安全字符，保证与对话约定 `pr-…` 不冲突） */
export function tradePromiseId(tcId: string): string {
  return ("trd_" + String(tcId || "").replace(/^tc_/, "")).replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 40);
}

export function tradeToUnifiedStatus(status: TradeContract["status"]): UnifiedPromiseStatus {
  return status === "fulfilled" ? "fulfilled" : status === "broken" ? "broken" : "active";
}

export function chatToUnifiedStatus(status: PromiseStatus): UnifiedPromiseStatus {
  return status === "kept" ? "fulfilled" : status === "broken" ? "broken" : "active";
}

/**
 * 把一份商铺/任务契约镜像成 ChatPromise（纯函数、不落盘、不喂给 checkPromises）。
 * 不可自动核验：condition 留空、dueRound = madeRound；只有契约自己的 status 变了，镜像状态才变。
 */
export function tradeContractToChatPromise(tcInput: TradeContract, playerName: string): ChatPromise {
  const tc = tcInput;
  const player = clean(playerName, 20) || "主角";
  const withNpc = clean(tc.withNpc, 20) || "对方";
  const owedBy = tradeContractOwedBy(tc);
  const by = owedBy === "player" ? player : withNpc;
  const to = owedBy === "player" ? withNpc : player;
  const madeRound = Math.max(0, Math.trunc(Number(tc.round) || 0));
  const status = STATUS_TO_CHAT[tradeToUnifiedStatus(tc.status)];
  return {
    id: tradePromiseId(tc.id),
    by,
    to,
    what: clean(tc.terms, 40) || "商定的条件",
    madeRound,
    dueRound: madeRound,
    condition: {},
    status,
    knownBy: Array.from(new Set([by, to])),
  };
}

export interface PromiseSyncInput {
  tradeContracts?: unknown;
  promises?: unknown;
  playerName?: string;
}

/**
 * 统一视图：对话约定 + 商铺/任务契约，按立约轮次从新到旧。
 * 同 id 时以 tradeContracts 的原始状态为准（那是契约的事实源）。
 */
export function buildUnifiedPromises(input: PromiseSyncInput): UnifiedPromise[] {
  const player = clean(input.playerName, 20) || "主角";
  const merged = new Map<string, UnifiedPromise>();

  for (const p of normalizePromises(input.promises)) {
    merged.set(p.id, {
      id: p.id,
      source: "promise",
      sourceId: p.id,
      title: p.what,
      from: p.by,
      to: p.to,
      owedBy: p.by === player ? "player" : "npc",
      status: chatToUnifiedStatus(p.status),
      round: p.madeRound,
      dueRound: p.dueRound,
      knownBy: p.knownBy,
    });
  }

  for (const tc of normalizeTradeContracts(input.tradeContracts)) {
    const mirror = tradeContractToChatPromise(tc, player);
    merged.set(mirror.id, {
      id: mirror.id,
      source: "trade",
      sourceId: tc.id,
      title: clean(tc.terms, 160),
      from: mirror.by,
      to: mirror.to,
      owedBy: tradeContractOwedBy(tc),
      status: tradeToUnifiedStatus(tc.status),
      round: mirror.madeRound,
      knownBy: mirror.knownBy,
      ...(isTaskContract(tc) ? { task: true } : {}),
    });
  }

  return Array.from(merged.values()).sort((a, b) => b.round - a.round || a.id.localeCompare(b.id));
}

/**
 * 给因果账（deriveKarmaLedger）的统一约定列表：已有对话约定 + 商铺/任务契约镜像。
 * 同 id 时契约覆盖镜像，避免同一件事记两笔。
 */
export function promisesForKarma(input: PromiseSyncInput): ChatPromise[] {
  const player = clean(input.playerName, 20) || "主角";
  const stored = normalizePromises(input.promises);
  const byId = new Map<string, ChatPromise>();
  for (const p of stored) byId.set(p.id, p);
  for (const tc of normalizeTradeContracts(input.tradeContracts)) {
    const m = tradeContractToChatPromise(tc, player);
    byId.set(m.id, m);
  }
  return normalizePromises(Array.from(byId.values()));
}

/** 显式改一份契约的状态（纯函数；只改指定 id） */
export function markTradeContract(
  tradeContracts: unknown,
  contractId: string,
  status: TradeContract["status"],
): TradeContract[] {
  const id = clean(contractId, 80);
  return normalizeTradeContracts(tradeContracts).map((c) => (c.id === id ? { ...c, status } : c));
}

/**
 * 任务弃单（明确的失信信号）→ 只把对应的那一份任务契约判为 broken。
 * 匹配规则与 tasks 路由一致：id 为 `tc_task_<taskId>` 或条款里含「委托「<标题>」」。
 * 不动其它契约，也不替玩家判定别的 active 契约。返回被改的契约 id 便于联动入账。
 */
export function markTaskContractBroken(
  tradeContracts: unknown,
  taskId: string,
  taskTitle: string,
): { tradeContracts: TradeContract[]; contractId: string | null } {
  const list = normalizeTradeContracts(tradeContracts);
  const tcId = `tc_task_${clean(taskId, 60)}`;
  const titleKey = `委托「${clean(taskTitle, 60)}」`;
  // 先精确按 ID 匹配；回退按标题匹配时仅限 active 状态且从最新（数组末尾）往旧找，避免误伤同名旧单
  let hit = list.find((c) => c.id === tcId);
  if (!hit && titleKey.length > 4) {
    for (let i = list.length - 1; i >= 0; i -= 1) {
      const c = list[i];
      if (c.status === "active" && c.terms.includes(titleKey)) {
        hit = c;
        break;
      }
    }
  }
  if (!hit) return { tradeContracts: list, contractId: null };
  return {
    tradeContracts: list.map((c) => (c.id === hit!.id ? { ...c, status: "broken" as const } : c)),
    contractId: hit.id,
  };
}

export interface TradeBreachSyncInput {
  consequences?: unknown;
  tradeContracts?: unknown;
  promises?: unknown;
  actor: string;
  round: number;
  at?: string;
  sheets?: Record<string, unknown> | null;
  /**
   * 可选：显式指出「这一份契约现在被弃了/没守约」（调用方拿到弃单、赖账、明确失信信号时传）。
   * 不传则只扫描本来就是 broken 的契约——不会把 active 的契约自动判死。
   */
  contractId?: string;
}

export interface TradeBreachSyncResult {
  consequences: ConsequenceState;
  tradeContracts: TradeContract[];
  promises: ChatPromise[];
  /** 本次新增记入因果/越界账的契约违约条数（幂等：重复调用为 0） */
  addedCount: number;
  added: boolean;
  incidents: TransgressionIncident[];
  newlyKnown: BeliefRecord[];
  scheduled: BeliefDelivery[];
  /** 本次真正新增入账的契约 id */
  contractIds: string[];
}

/**
 * 商铺/任务契约失信统一入口：
 *   · 只在契约 status === "broken"（或调用方用 contractId 显式指定这一份违约）时动作；
 *   · 只有「玩家应付」的契约才记到玩家头上（NPC 失信不记玩家越界）；
 *   · 记账委托 recordPromiseBreach：幂等键 contract:<镜像id>，当事人即时只有对方，不广播全城；
 *   · 新增的失信镜像会并入 promises，后续因果账/章节继承都看得到。
 */
export function recordTradeBreach(input: TradeBreachSyncInput): TradeBreachSyncResult {
  const actor = clean(input.actor, 20);
  const at = clean(input.at, 40) || new Date().toISOString();
  const round = Math.max(0, Math.round(Number(input.round) || 0));
  let consequences = normalizeConsequenceState(input.consequences);
  let contracts = normalizeTradeContracts(input.tradeContracts);
  const hadPromises = normalizePromises(input.promises);
  const workingPromises = [...hadPromises];
  const incidents: TransgressionIncident[] = [];
  const newlyKnown: BeliefRecord[] = [];
  const scheduled: BeliefDelivery[] = [];
  const contractIds: string[] = [];

  const explicitId = clean(input.contractId, 80);
  if (explicitId) {
    contracts = contracts.map((c) => (c.id === explicitId ? { ...c, status: "broken" as const } : c));
  }
  if (!actor) {
    return {
      consequences, tradeContracts: contracts, promises: normalizePromises(workingPromises),
      addedCount: 0, added: false, incidents, newlyKnown, scheduled, contractIds,
    };
  }

  for (const tc of contracts) {
    if (tc.status !== "broken") continue;
    if (tradeContractOwedBy(tc) !== "player") continue;
    const mirror = tradeContractToChatPromise({ ...tc, status: "broken" }, actor);
    if (mirror.by !== actor) continue;
    const res = recordPromiseBreach(consequences, {
      actor, promise: mirror, sheets: input.sheets, round, at,
    });
    if (!res.added) continue;
    consequences = res.consequences;
    if (res.incident) incidents.push(res.incident);
    newlyKnown.push(...res.newlyKnown);
    scheduled.push(...res.scheduled);
    contractIds.push(tc.id);
    if (!workingPromises.some((p) => p.id === mirror.id)) workingPromises.push(mirror);
  }

  return {
    consequences,
    tradeContracts: contracts,
    promises: normalizePromises(workingPromises),
    addedCount: contractIds.length,
    added: contractIds.length > 0,
    incidents,
    newlyKnown,
    scheduled,
    contractIds,
  };
}
