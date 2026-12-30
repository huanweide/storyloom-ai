/**
 * record-feed.ts —— 「记录」统一索引台的数据整形纯函数（v3.92.0 · P3）
 *
 * 把散落各处的原料合成一条时间线，每条只留 1–2 行：
 *   · 检定 check   ← rollLog（掷骰：d100、成功率、事由）
 *   · 往事 memoir  ← 城镇/商铺/黑市/擂台/暗牢胶囊 + 回合回执（规则层摘要 + 世情一瞥）
 *   · 战斗 battle  ← 战录（BattleRecord：标题、双方、结果）
 *   · 约定 promise ← karma 接口给统一视图（对话约定 + 商铺/任务契约镜像，active/fulfilled/broken）
 *
 * 每条都带 knownBy（信息差：谁知晓），并给可跳转的 jump（跳战录 / 跳角色卡记忆 / 跳纪事心事）。
 * 纯函数、不依赖 React / fetch，方便单测。
 */

import { BATTLE_VENUE_LABEL, inferBattleVenue } from "./battle-ledger";

export type RecordCategory = "check" | "memoir" | "battle" | "promise";
export type RecordFilter = "all" | RecordCategory;

export interface RecordJump {
  kind: "battle" | "memory" | "heart";
  label: string;
  /** battle → battleId；memory → 角色名；heart 无 */
  target?: string;
}

export interface RecordItem {
  id: string;
  category: RecordCategory;
  round: number;
  /** 有真实时间戳（ISO / ms）就用来在同一个 round 内排先后；没有则 0 */
  atMs: number;
  title: string;
  /** 一两行摘要（≤ 160 字），右栏不塞长文 */
  detail: string;
  /** 谁知道这件事（体现信息差；不是全城广播） */
  knownBy: string[];
  jump?: RecordJump;
}

export const RECORD_FILTERS: Array<{ id: RecordFilter; label: string }> = [
  { id: "all", label: "全部" },
  { id: "check", label: "检定" },
  { id: "memoir", label: "往事" },
  { id: "battle", label: "战斗" },
  { id: "promise", label: "约定" },
];

export const RECORD_CATEGORY_LABEL: Record<RecordCategory, string> = {
  check: "检定",
  memoir: "往事",
  battle: "战斗",
  promise: "约定",
};

export interface RecordRollInput {
  round: number;
  d100: number;
  label: string;
  successRate: number;
  eventGist?: string;
}

export interface RecordTurnInput {
  round: number;
  playerAction?: string;
  turnReceipt?: unknown;
  worldBeat?: string[];
  /** digest 由调用方（组件里用 receiptDigest）传入，纯函数不引 UI 层依赖 */
  receiptDigest?: string;
}

export interface RecordCapsuleInput {
  id: string;
  venue: string;
  round: number;
  actor: string;
  target: string;
  summary: string;
  knownBy?: string[];
  at?: string;
}

export interface RecordPromiseInput {
  id: string;
  source?: string;
  sourceId?: string;
  title: string;
  from: string;
  to: string;
  status: "active" | "fulfilled" | "broken";
  round: number;
  knownBy?: string[];
}

export interface RecordBattleInput {
  id: string;
  title?: string;
  mode?: "battle" | "spar";
  triggerRound?: number;
  createdAt?: number;
  status?: string;
  result?: string;
  left?: string[];
  right?: string[];
  venue?: "street" | "spar" | "arena" | "dungeon";
  exposure?: "secret" | "witnessed" | "rumor" | "public";
  knownBy?: string[];
  rounds?: unknown[];
}

export interface RecordFeedInput {
  rollLog?: RecordRollInput[];
  turns?: RecordTurnInput[];
  capsules?: RecordCapsuleInput[];
  promises?: RecordPromiseInput[];
  battles?: RecordBattleInput[];
}

const VENUE_LABEL: Record<string, string> = {
  town: "街市",
  shop: "商铺",
  blackmarket: "黑市",
  arena: "擂台",
  dungeon: "暗牢",
  street: "街头",
  spar: "切磋",
};

const PROMISE_STATUS_LABEL: Record<string, string> = {
  active: "生效中",
  fulfilled: "已履约",
  broken: "已失信",
};

function clip(v: unknown, max: number): string {
  const s = String(v ?? "").replace(/\s+/g, " ").trim();
  return s.length > max ? s.slice(0, max - 1) + "…" : s;
}

function dedupeNames(list: unknown): string[] {
  if (!Array.isArray(list)) return [];
  return Array.from(new Set(list.map((x) => clip(x, 20)).filter(Boolean)));
}

function toMs(v: unknown): number {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string" && v) {
    const t = Date.parse(v);
    if (Number.isFinite(t)) return t;
  }
  return 0;
}

/** 一条时间线（新 → 旧）。round 优先；同 round 按真实时间戳，再按来源固定次序。 */
export function buildRecordFeed(input: RecordFeedInput): RecordItem[] {
  const items: Array<RecordItem & { _order: number }> = [];
  let order = 0;

  for (const r of input.rollLog || []) {
    if (!r) continue;
    items.push({
      id: `roll-${r.round}-${order}`,
      category: "check",
      round: Number(r.round) || 0,
      atMs: 0,
      title: clip(`${r.label || "检定"} · d100 ${r.d100}（成功率 ${r.successRate}%）`, 80),
      detail: clip(r.eventGist || "", 120),
      knownBy: ["在场者"],
      _order: order++,
    });
  }

  for (const c of input.capsules || []) {
    if (!c || !c.summary) continue;
    const who = clip(c.target || c.actor || "", 20);
    items.push({
      id: `cap-${c.id}`,
      category: "memoir",
      round: Number(c.round) || 0,
      atMs: toMs(c.at),
      title: clip(`${VENUE_LABEL[c.venue] || "城里"} · ${c.actor || "？"} → ${c.target || "？"}`, 60),
      detail: clip(c.summary, 140),
      knownBy: dedupeNames(c.knownBy).length ? dedupeNames(c.knownBy) : dedupeNames([c.actor, c.target]),
      ...(who ? { jump: { kind: "memory" as const, label: "角色记忆", target: who } } : {}),
      _order: order++,
    });
  }

  for (const t of input.turns || []) {
    if (!t) continue;
    const digest = clip(t.receiptDigest || "", 110);
    const beat = clip((t.worldBeat || []).join(" "), 70);
    if (!digest && !beat) continue;
    items.push({
      id: `receipt-${t.round}-${order}`,
      category: "memoir",
      round: Number(t.round) || 0,
      atMs: 0,
      title: clip(`第 ${t.round} 回合 · 规则回执`, 40),
      detail: clip([digest, beat ? `世情：${beat}` : ""].filter(Boolean).join(" · "), 160),
      knownBy: ["你（桌上）"],
      _order: order++,
    });
  }

  for (const b of input.battles || []) {
    if (!b || !b.id) continue;
    const people = dedupeNames([...(b.left || []), ...(b.right || [])]);
    const resultText = clip(b.result || (b.status === "active" ? "交手进行中" : b.status === "exited" ? "一方脱身" : ""), 60);
    const venueLabel = BATTLE_VENUE_LABEL[inferBattleVenue(b)];
    const known = b.exposure === "public" || (b.knownBy || []).includes("众人")
      ? ["众人皆知"]
      : (b.knownBy?.length ? dedupeNames(b.knownBy) : people);
    items.push({
      id: `battle-${b.id}`,
      category: "battle",
      round: Number(b.triggerRound) || 0,
      atMs: toMs(b.createdAt),
      title: clip(`战录 · ${venueLabel} · ${b.title || "交手"}`, 60),
      detail: clip([people.join("、"), resultText, `${(b.rounds || []).length} 回合`].filter(Boolean).join(" · "), 160),
      knownBy: known.length ? known : ["在场者"],
      jump: { kind: "battle", label: "跳战录", target: b.id },
      _order: order++,
    });
  }

  for (const p of input.promises || []) {
    if (!p || !p.id) continue;
    const known = dedupeNames(p.knownBy);
    items.push({
      id: `promise-${p.id}`,
      category: "promise",
      round: Number(p.round) || 0,
      atMs: 0,
      title: clip(`${PROMISE_STATUS_LABEL[p.status] || p.status} · ${p.title || "约定"}`, 80),
      detail: clip(`第 ${p.round} 轮 · ${p.from} ⇄ ${p.to}${p.source === "trade" ? " · 契约" : ""}`, 120),
      knownBy: known.length ? known : dedupeNames([p.from, p.to]),
      jump: { kind: "heart", label: "跳心事" },
      _order: order++,
    });
  }

  items.sort((a, b) => b.round - a.round || b.atMs - a.atMs || a._order - b._order);
  return items.slice(0, 80).map(({ _order, ...rest }) => rest);
}

export function filterRecords(items: RecordItem[], filter: RecordFilter): RecordItem[] {
  return filter === "all" ? items : items.filter((it) => it.category === filter);
}

export function countRecords(items: RecordItem[]): Record<RecordFilter, number> {
  const counts: Record<RecordFilter, number> = { all: items.length, check: 0, memoir: 0, battle: 0, promise: 0 };
  for (const it of items) counts[it.category] += 1;
  return counts;
}
