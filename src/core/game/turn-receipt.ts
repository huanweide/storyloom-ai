/**
 * 回合回执（v3.80.0 · 跑团桌面）
 *
 * 每回合结束，规则层把「这一拍到底动了什么」折成一张回执：
 *   判定档位（尝试律）、关系轴 Δ、物品/称号增减、时钟推进、一句话拍点、时间。
 * 它是戏外记录，不伪装成小说句子：正文下面折叠一张卡，展开可查每一项。
 * 纯函数组装；引擎负责把同一份写进 extensions.turnReceipts（零迁移，按轮取回）。
 */
import { deltaWords, normalizeRelationState, tickPressure } from "./relation-state";

export interface ReceiptVerdict {
  outcome?: string;
  label?: string;
  note?: string;
  hint?: string;
  next?: string;
}

export interface ReceiptPersonDelta {
  name: string;
  words: string[];
  note?: string;
}

export interface ReceiptItemDelta {
  op: string;
  name: string;
  qty: number;
}

export interface ReceiptClockTick {
  name: string;
  label: string;
  from: number;
  to: number;
  /** 是否跨过警戒线（40 / 70） */
  alarm?: boolean;
  note?: string;
}

export interface TurnReceipt {
  v: 1;
  round: number;
  /** 这一拍的「拍点」（模型给的一句话摘要，可空） */
  beat?: string;
  verdict?: ReceiptVerdict;
  people: ReceiptPersonDelta[];
  items: ReceiptItemDelta[];
  titles: string[];
  clocks: ReceiptClockTick[];
  time?: string;
}

export interface ReceiptInput {
  round: number;
  /** 主角名；传入后仅计入归属主角的物品变动（他人产出/NPC 互换不混入主角得失）。 */
  playerName?: string;
  beat?: string;
  outcome?: string;
  outcomeLabel?: string;
  outcomeNote?: string;
  outcomeHint?: string;
  outcomeNext?: string;
  relationUpdates?: Array<{ name?: string; changed?: Record<string, number>; note?: string }>;
  itemDeltas?: Array<{ operation?: string; name?: string; quantity?: number; owner?: string; fromOwner?: string }>;
  titles?: Array<{ name?: string } | string>;
  clocks?: ReceiptClockTick[];
  timeLine?: string;
}

const isPlayerOwnerToken = (raw: string, playerName: string): boolean => {
  const o = raw.trim();
  if (!o) return true;
  if (o === "player" || o === "主角") return true;
  return !!playerName && o === playerName;
};

const cap = (s: unknown, n: number): string => String(s ?? "").replace(/\s+/g, " ").trim().slice(0, n);

/** 组装回执；若这一拍什么都没动（无判定、无人、无物、无钟、无拍点），返回 null——不占位。 */
export function buildTurnReceipt(input: ReceiptInput): TurnReceipt | null {
  const r: TurnReceipt = {
    v: 1,
    round: Math.max(1, Math.trunc(Number(input.round) || 1)),
    people: [],
    items: [],
    titles: [],
    clocks: [],
  };
  const beat = cap(input.beat, 120);
  if (beat) r.beat = beat;

  if (input.outcome) {
    const v: ReceiptVerdict = { outcome: String(input.outcome) };
    if (input.outcomeLabel) v.label = cap(input.outcomeLabel, 24);
    if (input.outcomeNote) v.note = cap(input.outcomeNote, 140);
    if (input.outcomeHint) v.hint = cap(input.outcomeHint, 140);
    if (input.outcomeNext) v.next = cap(input.outcomeNext, 140);
    r.verdict = v;
  }

  for (const u of input.relationUpdates || []) {
    const name = cap(u?.name, 24);
    if (!name) continue;
    const words = deltaWords((u.changed || {}) as never) || [];
    const note = cap(u?.note, 100);
    r.people.push({ name, words, ...(note ? { note } : {}) });
  }

  const playerName = cap(input.playerName, 40);
  const outcomeBlocked = String(input.outcome || "") === "blocked";
  for (const it of input.itemDeltas || []) {
    const name = cap(it?.name, 30);
    if (!name) continue;
    let op = String(it?.operation || "gain");
    if (outcomeBlocked && (op === "gain" || op === "add" || op === "acquire" || op === "transfer")) {
      continue;
    }
    if (playerName && it?.owner != null && String(it.owner).trim() !== "") {
      const toPlayer = isPlayerOwnerToken(String(it.owner), playerName);
      if (!toPlayer) {
        // 他人之间的获得/消耗/流转（如后台 NPC 线产物）绝不混入主角得失；
        // 唯独 transfer 且 fromOwner 是主角时，记为主角失去。
        if (op === "transfer" && it?.fromOwner && isPlayerOwnerToken(String(it.fromOwner), playerName)) {
          op = "lose";
        } else {
          continue;
        }
      }
    }
    const qty = Math.max(1, Math.trunc(Number(it?.quantity) || 1));
    r.items.push({ op, name, qty });
  }

  for (const t of input.titles || []) {
    const name = cap(typeof t === "string" ? t : t?.name, 30);
    if (name && !r.titles.includes(name)) r.titles.push(name);
  }

  for (const c of input.clocks || []) {
    if (!c || !c.name) continue;
    r.clocks.push({
      name: c.name,
      label: cap(c.label, 16) || "钟",
      from: Math.max(0, Math.min(100, Math.round(Number(c.from) || 0))),
      to: Math.max(0, Math.min(100, Math.round(Number(c.to) || 0))),
      ...(c.alarm ? { alarm: true } : {}),
      ...(c.note ? { note: cap(c.note, 100) } : {}),
    });
  }

  const time = cap(input.timeLine, 80);
  if (time) r.time = time;

  const empty =
    !r.beat && !r.verdict && r.people.length === 0 && r.items.length === 0 &&
    r.titles.length === 0 && r.clocks.length === 0 && !r.time;
  return empty ? null : r;
}

/** 折叠态的一行摘要（谁动了、得到什么、哪条钟走了） */
export function receiptDigest(r: TurnReceipt | null | undefined): string {
  if (!r) return "";
  const parts: string[] = [];
  if (r.verdict?.label) parts.push(`判定 · ${r.verdict.label}`);
  for (const p of r.people.slice(0, 2)) {
    if (p.words.length) parts.push(`${p.name} ${p.words.join(" ")}`);
  }
  if (r.items.length) parts.push(`${r.items[0].op === "lose" || r.items[0].op === "remove" ? "失去" : "得到"} ${r.items[0].name}${r.items.length > 1 ? ` 等 ${r.items.length} 项` : ""}`);
  if (r.clocks.length) parts.push(`${r.clocks[0].label} ${r.clocks[0].from}→${r.clocks[0].to}`);
  if (r.beat && parts.length < 2) parts.push(r.beat);
  return parts.join("　·　");
}

/** 物品增减的人话操作词 */
export function itemOpWords(op: string): string {
  switch (op) {
    case "gain": case "add": case "acquire": return "得到";
    case "lose": case "remove": case "discard": return "失去";
    case "use": case "consume": return "用去";
    case "break": return "损坏";
    default: return "变动";
  }
}

/**
 * 囚禁线的「时间推进」：主回合每走一轮，被囚者外面就多一分风声。
 * 与 tickPressure(state, "time") 同一套阈值（+8/轮，40 起疑、70 快找来），
 * 回执里记下哪个人、哪条钟从几走到几。没有囚禁的人就原样返回。
 */
export function ageImprisonedPressure<T extends Record<string, unknown>>(
  sheets: T | null | undefined,
): { sheets: T | null | undefined; ticks: ReceiptClockTick[]; changed: boolean } {
  if (!sheets || typeof sheets !== "object") return { sheets, ticks: [], changed: false };
  const ticks: ReceiptClockTick[] = [];
  let changed = false;
  const next: Record<string, unknown> = { ...(sheets as Record<string, unknown>) };
  for (const [name, rawSheet] of Object.entries(next)) {
    if (!rawSheet || typeof rawSheet !== "object") continue;
    const sheet = rawSheet as Record<string, unknown>;
    if (!sheet.relationState) continue;
    const before = normalizeRelationState(sheet.relationState as never);
    if (!before.imprisoned) continue;
    const after = tickPressure(before, "time");
    if (after === before || after.pressure === before.pressure) continue;
    next[name] = { ...sheet, relationState: after };
    changed = true;
    const from = before.pressure;
    const to = after.pressure;
    const alarm = (from < 40 && to >= 40) || (from < 70 && to >= 70);
    const note = from < 70 && to >= 70
      ? "外面的人已经快找来了——再拖下去，这处地方藏不住"
      : from < 40 && to >= 40
        ? "外面已经有人起疑，四下在打听她的下落"
        : undefined;
    ticks.push({ name, label: "风声", from, to, ...(alarm ? { alarm } : {}), ...(note ? { note } : {}) });
  }
  return { sheets: changed ? (next as T) : sheets, ticks, changed };
}
