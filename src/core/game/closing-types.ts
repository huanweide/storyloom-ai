/**
 * closing-types.ts —— 全楼盘打烊赶人/留宿/职役的纯类型与纯函数（前后端通用，零服务端依赖）
 */

export type ClosingOutcome = "allow" | "refuse" | "counter";
export type ClosingMode = "negotiate" | "linger";

export interface ClosingDeal {
  kind: "hire" | "stay" | "pact";
  role?: string;
  sharePct?: number;
  indenture?: boolean;
  terms: string;
  accepted: boolean;
}

export interface ClosingDecision {
  outcome: ClosingOutcome;
  reply: string;
  cost: number;
  memory?: string;
  deal?: ClosingDeal;
}

export interface ClosingStayRecord {
  venue: string;
  day: number;
  period: number;
  host: string;
  reply: string;
  dealTerms?: string;
}

export interface ClosingLogEntry {
  venue: string;
  room?: string;
  host: string;
  player: string;
  playerWords: string;
  reply: string;
  outcome: ClosingOutcome;
  mode: ClosingMode;
  dealTerms?: string;
  day: number;
  period: number;
}

export interface TownJobRecord {
  venue: string;
  place: string;
  host: string;
  holder: string;
  role: string;
  sharePct: number;
  indenture: boolean;
  terms: string;
  day: number;
  round: number;
}

export interface ResolvedClosingHost {
  host: string;
  present: boolean;
  roleHint: string;
}

const DEFAULT_ROOM_HOSTS: Record<string, string> = {
  shop: "回春堂掌柜",
  sword: "青砚剑斋东家",
  merchant: "行商百货掌柜",
  cloth: "霓裳阁掌柜",
  tea: "周伯",
  coffer: "柜房掌柜",
  black: "黑门暗铺掌柜",
  slave: "牙行牙人",
  watch: "值守巡卫",
  board: "值守书吏",
};

const DEFAULT_VENUE_HOSTS: Record<string, string> = {
  brothel: "九娘",
  inn: "掌柜",
  workshop: "东家",
  market: "铺中伙计",
  "merchant-street": "铺面掌柜",
  blackmarket: "黑市掌柜",
  "erotic-shop": "幽阁掌柜",
  arena: "值守教头",
  palace: "值守内侍",
  courtyard: "院中管事",
  justice: "值守衙役",
  dungeon: "牢头",
  manor: "裴府管家",
  homes: "屋主",
};

const HOST_PATTERN = /掌柜|九娘|东家|老板|主事|伙计|管事|周伯|牙人|教头|内侍|侍卫|衙役|牢头|管家/;

export const cleanClosingStr = (v: unknown, max: number) =>
  typeof v === "string" ? v.replace(/[\r\n]+/g, " ").trim().slice(0, max) : "";

const safeNum = (v: unknown, fallback = 0) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.trunc(n) : fallback;
};

export function closingHostOf(
  venue: string,
  presentPeople: string[] = [],
  opts?: { room?: string; occupants?: string[]; guestName?: string },
): string {
  const roomPreferred = opts?.room ? DEFAULT_ROOM_HOSTS[opts.room] : "";
  const preferred = roomPreferred || DEFAULT_VENUE_HOSTS[venue];
  if (preferred && presentPeople.includes(preferred)) return preferred;
  const shopkeeper = presentPeople.find((n) => HOST_PATTERN.test(n));
  if (shopkeeper) return shopkeeper;
  if ((venue === "manor" || venue === "homes") && opts?.guestName && presentPeople.includes(opts.guestName)) {
    return opts.guestName;
  }
  if ((venue === "manor" || venue === "homes") && Array.isArray(opts?.occupants)) {
    const firstHere = opts.occupants.find((n) => presentPeople.includes(n));
    if (firstHere) return firstHere;
    if (opts.guestName) return opts.guestName;
    if (opts.occupants[0]) return opts.occupants[0];
  }
  return preferred || "值守伙计";
}

/**
 * 严格判定当前楼盘打烊时是否真有「在场且存在角色卡」的人出面赶人。
 * - 只承认同时出现在 `presentPeople`（真实在场）与 `cardNames`（真有角色卡）中的角色；
 * - 若无人满足，返回 `{ host: "", present: false, roleHint: "" }`，绝不虚空编造掌柜/九娘说话！
 */
export function resolveClosingHost(input: {
  venue: string;
  room?: string;
  presentPeople?: string[];
  cardNames?: string[];
  occupants?: string[];
  guestName?: string;
}): ResolvedClosingHost {
  const presentSet = new Set((input.presentPeople || []).map((n) => n.trim()).filter(Boolean));
  const cardSet = new Set((input.cardNames || []).map((n) => n.trim()).filter(Boolean));
  const realHere = [...presentSet].filter((n) => cardSet.has(n));
  if (!realHere.length) return { host: "", present: false, roleHint: "" };

  const roomPreferred = input.room ? DEFAULT_ROOM_HOSTS[input.room] : "";
  const preferred = roomPreferred || DEFAULT_VENUE_HOSTS[input.venue];
  if (preferred && realHere.includes(preferred)) {
    return { host: preferred, present: true, roleHint: preferred };
  }
  const byRole = realHere.find((n) => HOST_PATTERN.test(n));
  if (byRole) return { host: byRole, present: true, roleHint: byRole };
  if (input.guestName && realHere.includes(input.guestName)) {
    return { host: input.guestName, present: true, roleHint: input.guestName };
  }
  if (Array.isArray(input.occupants)) {
    const occ = input.occupants.find((n) => realHere.includes(n));
    if (occ) return { host: occ, present: true, roleHint: occ };
  }
  return { host: realHere[0], present: true, roleHint: realHere[0] };
}

export function isClosingStayAllowed(
  rawStay: unknown,
  venue: string,
  day: number,
  period: number,
): ClosingStayRecord | null {
  if (!rawStay || typeof rawStay !== "object") return null;
  const r = rawStay as Record<string, unknown>;
  if (r.venue !== venue) return null;
  if (r.day !== day || r.period !== period) return null;
  if (typeof r.host !== "string" || !r.host.trim()) return null;
  const dealTerms = cleanClosingStr(r.dealTerms, 180);
  return {
    venue,
    day,
    period,
    host: r.host.trim(),
    reply: typeof r.reply === "string" ? r.reply.trim() : "",
    ...(dealTerms ? { dealTerms } : {}),
  };
}

export function normalizeClosingLog(raw: unknown): ClosingLogEntry[] {
  if (!Array.isArray(raw)) return [];
  const out: ClosingLogEntry[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const r = item as Record<string, unknown>;
    const venue = cleanClosingStr(r.venue, 40);
    const host = cleanClosingStr(r.host, 40);
    const reply = cleanClosingStr(r.reply, 260);
    if (!venue || !host || !reply) continue;
    const outcome: ClosingOutcome =
      r.outcome === "allow" || r.outcome === "refuse" || r.outcome === "counter" ? r.outcome : "counter";
    const mode: ClosingMode = r.mode === "linger" ? "linger" : "negotiate";
    const room = cleanClosingStr(r.room, 40);
    const dealTerms = cleanClosingStr(r.dealTerms, 180);
    out.push({
      venue,
      ...(room ? { room } : {}),
      host,
      player: cleanClosingStr(r.player, 40) || "主角",
      playerWords: cleanClosingStr(r.playerWords, 220),
      reply,
      outcome,
      mode,
      ...(dealTerms ? { dealTerms } : {}),
      day: Math.max(0, safeNum(r.day, 0)),
      period: Math.max(0, Math.min(3, safeNum(r.period, 0))),
    });
  }
  return out.slice(-16);
}

export function normalizeTownJobs(raw: unknown): TownJobRecord[] {
  if (!Array.isArray(raw)) return [];
  const out: TownJobRecord[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const r = item as Record<string, unknown>;
    const venue = cleanClosingStr(r.venue, 40);
    const holder = cleanClosingStr(r.holder, 40);
    const role = cleanClosingStr(r.role, 40);
    if (!venue || !holder || !role) continue;
    const rawPct = Number(r.sharePct);
    const sharePct = Number.isFinite(rawPct) ? Math.max(0, Math.min(100, Math.round(rawPct))) : 30;
    out.push({
      venue,
      place: cleanClosingStr(r.place, 60) || venue,
      host: cleanClosingStr(r.host, 40) || "掌柜",
      holder,
      role,
      sharePct,
      indenture: r.indenture === true,
      terms: cleanClosingStr(r.terms, 200) || role,
      day: Math.max(0, safeNum(r.day, 0)),
      round: Math.max(0, safeNum(r.round, 0)),
    });
  }
  return out.slice(-24);
}

export function parseClosingDeal(raw: unknown): ClosingDeal | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const d = raw as Record<string, unknown>;
  const kind = d.kind === "hire" || d.kind === "stay" || d.kind === "pact" ? d.kind : "";
  const terms = cleanClosingStr(d.terms, 180);
  if (!kind || !terms) return undefined;
  const role = cleanClosingStr(d.role, 40);
  const rawPct = Number(d.sharePct);
  const sharePct =
    d.sharePct !== undefined && d.sharePct !== null && Number.isFinite(rawPct)
      ? Math.max(0, Math.min(100, Math.round(rawPct)))
      : undefined;
  return {
    kind,
    ...(role ? { role } : {}),
    ...(sharePct !== undefined ? { sharePct } : {}),
    ...(d.indenture === true ? { indenture: true } : d.indenture === false ? { indenture: false } : {}),
    terms,
    accepted: d.accepted === true,
  };
}

export function parseClosingDecision(raw: string): ClosingDecision {
  const cleaned = String(raw || "")
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "");
  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  if (start < 0 || end <= start) throw Error("对方一时没听清你的话，请再说一遍。");
  let obj: Record<string, unknown>;
  try {
    obj = JSON.parse(cleaned.slice(start, end + 1));
  } catch {
    throw Error("对方一时没听清你的话，请再说一遍。");
  }
  const outcome = String(obj.outcome || "").trim();
  if (outcome !== "allow" && outcome !== "refuse" && outcome !== "counter") {
    throw Error("对方一时拿不定主意，请换个说法再商量。");
  }
  const reply = typeof obj.reply === "string" && obj.reply.trim() ? obj.reply.trim().slice(0, 260) : "";
  if (!reply) throw Error("对方没有应声，请再说一遍。");
  const rawCost = Number(obj.cost ?? 0);
  const cost = Number.isSafeInteger(rawCost) && rawCost > 0 ? Math.min(rawCost, 99999) : 0;
  const memory = cleanClosingStr(obj.memory, 90);
  const deal = parseClosingDeal(obj.deal);
  return {
    outcome,
    reply,
    cost,
    ...(memory ? { memory } : {}),
    ...(deal ? { deal } : {}),
  };
}
