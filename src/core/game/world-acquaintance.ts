/**
 * 相识账（v3.38.0）——「认识」不是名册，是来往。
 *
 * 用户定调（2026-12-20）：
 *   「注意传音认识论，不认识的人，背景故事这个时间点没道理认识的人也不对，
 *    让你传音人自己生活，不是比如全天下男人都认识主角」
 *
 * 旧实现把 saga.characterSheets 的全部名字（+ 场景里的「他处已知」+ 地图上的人）
 * 都当成「相识」——于是某个只在别人章节里出现过的守门弟子、老剑主、厨子……
 * 全天下都认识主角、都能给主角传音。那是名册，不是人世。
 *
 * 这里的「相识」只认**证据**，而且每条证据都有来路与时间点：
 *
 *   setup  开局快照（sourceSnapshot.characters[].relations）里写明的背景关系：
 *          谁是谁的主人、旧识、护卫、宿敌…… —— 这是「开局之前就有的交情」。
 *          只认**开局快照**，不认后来才写进人物卡的关系（那是「后来的事」，不能倒灌回此刻）。
 *   seen   这一拍正文里点到名、在跟前（present）的人：见过面/共处一室。
 *   thread 有一条真说过话的传音线程（旧的「听说了…」模板线不算）。
 *   event  npcEvents 里同一件事的当事人（who 里同时出现）。
 *   link   交换过名帖/联系（ContactLink 两端，不论后来应没应、断没断）。
 *   log    交互流水里的 actor/target 对。
 *   talk   玩家与对方直接传过音（chat 路由落账）。
 *
 * 听闻（heard）不算相识：听人提起一个人，不等于你认得他，更不等于能给他传音。
 * characterSheets 上仅仅「有这张卡」不算相识；knownElsewhere / 地图上有名字也不算。
 *
 * 纯函数，零模型调用，可单测。
 */
import { isLegacyThreadTopic } from "./world-feed-filter";

export type AcquaintanceSource = "setup" | "seen" | "thread" | "event" | "link" | "log" | "talk";

export interface AcquaintanceEdge {
  /** 规范化：a <= b（字典序），同一对只有一条 */
  a: string;
  b: string;
  /** 最早的那条证据发生在第几轮（0 = 开局背景） */
  round: number;
  from: AcquaintanceSource;
}

/** 推导相识时喂进来的现有证据（都来自存档 ext / saga 快照，不猜） */
export interface AcquaintanceEvidence {
  playerName?: string;
  round?: number;
  /** 这一拍正文里点名、在跟前的人 */
  present?: unknown;
  threads?: unknown;
  events?: unknown;
  socialLog?: unknown;
  links?: unknown;
  /** saga.sourceSnapshot（字符串或对象；里面的 characters[].relations 是开局背景关系） */
  setup?: unknown;
}

const GENERIC = new Set(["主角", "我", "自己", "玩家", "某人", "你", "他", "她", "它", "众人", "有人"]);
const SOURCES: AcquaintanceSource[] = ["setup", "seen", "thread", "event", "link", "log", "talk"];
/** 来源强弱：同一对、同一轮有多条证据时，留更「实在」的那条 */
const RANK: Record<AcquaintanceSource, number> = {
  setup: 0, link: 1, log: 2, event: 3, thread: 4, talk: 5, seen: 6,
};
const MAX_EDGES = 400;
const NAME_MAX = 24;

function cleanName(v: unknown, playerName?: string): string {
  const s = String(v ?? "").replace(/\s+/g, " ").trim().slice(0, NAME_MAX);
  if (!s) return "";
  if (GENERIC.has(s) && s !== playerName) return "";
  // 带明显标点/句子的不是人名
  if (/[。！？!?，,；;：「」“”"'（）()]/.test(s)) return "";
  return s;
}

export function pairKey(a: string, b: string): string {
  const x = String(a || "").trim();
  const y = String(b || "").trim();
  return x <= y ? `${x}|${y}` : `${y}|${x}`;
}

function makeEdge(a: string, b: string, round: number, from: AcquaintanceSource): AcquaintanceEdge | null {
  if (!a || !b || a === b) return null;
  return a <= b ? { a, b, round, from } : { a: b, b: a, round, from };
}

/** 读档容错：脏数据丢掉；同对去重（留最早）。 */
export function normalizeAcquaintances(raw: unknown): AcquaintanceEdge[] {
  if (!Array.isArray(raw)) return [];
  const map = new Map<string, AcquaintanceEdge>();
  for (const x of raw.slice(-MAX_EDGES * 2)) {
    if (!x || typeof x !== "object") continue;
    const o = x as Record<string, unknown>;
    const a = cleanName(o.a);
    const b = cleanName(o.b);
    const from = SOURCES.includes(o.from as AcquaintanceSource) ? (o.from as AcquaintanceSource) : "talk";
    const round = Number.isFinite(Number(o.round)) ? Math.max(0, Math.trunc(Number(o.round))) : 0;
    const e = makeEdge(a, b, round, from);
    if (!e) continue;
    const k = pairKey(e.a, e.b);
    const old = map.get(k);
    if (!old || e.round < old.round || (e.round === old.round && RANK[e.from] < RANK[old.from])) map.set(k, e);
  }
  return Array.from(map.values()).slice(-MAX_EDGES);
}

/** 合并多份证据（每对留最早的那条；同轮取来源更硬的）。 */
export function mergeAcquaintanceEdges(
  ...sources: Array<AcquaintanceEdge[] | undefined | null>
): AcquaintanceEdge[] {
  const map = new Map<string, AcquaintanceEdge>();
  for (const list of sources) {
    for (const e of list || []) {
      if (!e || !e.a || !e.b || e.a === e.b) continue;
      const [x, y] = e.a <= e.b ? [e.a, e.b] : [e.b, e.a];
      const from = SOURCES.includes(e.from) ? e.from : "talk";
      const round = Number.isFinite(Number(e.round)) ? Math.max(0, Math.trunc(Number(e.round))) : 0;
      const k = pairKey(x, y);
      const old = map.get(k);
      if (!old || round < old.round || (round === old.round && RANK[from] < RANK[old.from])) {
        map.set(k, { a: x, b: y, round, from });
      }
    }
  }
  const out = Array.from(map.values()).sort((p, q) => p.round - q.round || (p.a + p.b < q.a + q.b ? -1 : 1));
  // 超上限：留最早的关系（相识比遗忘重要）——但把最近才认得的也保住一半
  if (out.length > MAX_EDGES) {
    const head = out.slice(0, Math.floor(MAX_EDGES * 0.7));
    const tail = out.slice(-(MAX_EDGES - head.length));
    return [...head, ...tail];
  }
  return out;
}

/** 开局快照里的人物（字符串或已解析对象都能吃）。 */
export function snapshotCharactersOf(setup: unknown): Array<Record<string, unknown>> {
  let obj: unknown = setup;
  if (typeof setup === "string") {
    try {
      obj = JSON.parse(setup);
    } catch {
      return [];
    }
  }
  if (!obj || typeof obj !== "object") return [];
  const raw = Array.isArray(obj)
    ? obj
    : Array.isArray((obj as Record<string, unknown>).characters)
      ? ((obj as Record<string, unknown>).characters as unknown[])
      : [];
  return raw.filter((c): c is Record<string, unknown> => !!c && typeof c === "object");
}

/**
 * 开局背景关系：快照里人物 X 的 relations 文字/对象里点到另一个人的名字。
 * 只认快照里确实存在的人名——名字不是「天下人」，是这两三个人之间的交情。
 */
export function setupAcquaintances(setup: unknown): AcquaintanceEdge[] {
  const chars = snapshotCharactersOf(setup);
  const names = new Set<string>();
  for (const c of chars) {
    const n = cleanName(c.name);
    if (n) names.add(n);
  }
  if (!names.size) return [];
  const out: AcquaintanceEdge[] = [];
  for (const c of chars) {
    const x = cleanName(c.name);
    if (!x) continue;
    const rel = c.relations;
    const texts: string[] = [];
    const named = new Set<string>();
    if (typeof rel === "string") texts.push(rel);
    if (Array.isArray(rel)) {
      for (const item of rel) {
        if (typeof item === "string") texts.push(item);
        else if (item && typeof item === "object") {
          const o = item as Record<string, unknown>;
          const nm = cleanName(o.name);
          if (nm) named.add(nm);
          for (const key of ["relation", "text", "note", "kind"]) {
            if (typeof o[key] === "string") texts.push(String(o[key]));
          }
        }
      }
    }
    for (const y of names) {
      if (y === x) continue;
      const hit = named.has(y) || texts.some((t) => t.includes(y));
      if (!hit) continue;
      const e = makeEdge(x, y, 0, "setup");
      if (e) out.push(e);
    }
  }
  return mergeAcquaintanceEdges(out);
}

function arr(v: unknown): unknown[] {
  return Array.isArray(v) ? v : [];
}

/**
 * 从现有证据推相识边。全部来自「真发生过」的记录；没有任何「默认全认识」的入口。
 */
export function deriveAcquaintanceEdges(ev: AcquaintanceEvidence): AcquaintanceEdge[] {
  const player = cleanName(ev.playerName, String(ev.playerName ?? ""));
  const round = Number.isFinite(Number(ev.round)) ? Math.max(0, Math.trunc(Number(ev.round))) : 0;
  const out: AcquaintanceEdge[] = [];

  // ① 开局背景关系
  out.push(...setupAcquaintances(ev.setup));

  // ② 这一拍在跟前的人：与主角、彼此都算见过
  const present = Array.from(
    new Set(arr(ev.present).map((n) => cleanName(n, player)).filter((n) => n && n !== player))
  );
  for (const n of present) {
    const e = makeEdge(player, n, round, "seen");
    if (e) out.push(e);
  }
  for (let i = 0; i < present.length; i += 1) {
    for (let j = i + 1; j < present.length; j += 1) {
      const e = makeEdge(present[i], present[j], round, "seen");
      if (e) out.push(e);
    }
  }

  // ③ 传音线程：真说过话的（旧模板线不算）
  for (const tx of arr(ev.threads)) {
    if (!tx || typeof tx !== "object") continue;
    const t = tx as Record<string, unknown>;
    if (isLegacyThreadTopic(t.topic)) continue;
    const msgs = arr(t.messages);
    if (!msgs.length) continue;
    const members = new Set<string>();
    for (const m of arr(t.members)) {
      const n = cleanName(m, player);
      if (n) members.add(n);
    }
    for (const m of msgs) {
      const mm = m && typeof m === "object" ? (m as Record<string, unknown>) : null;
      const n = cleanName(mm?.from, player);
      if (n) members.add(n);
    }
    // 私聊线程的 with 一定是对方（群聊的 with 是群名，不是人名，不能当人名加进来）
    if (t.kind !== "group") {
      const w = cleanName(t.with, player);
      if (w) members.add(w);
    }
    const list = Array.from(members);
    const rounds = msgs
      .map((m) => (m && typeof m === "object" ? Number((m as Record<string, unknown>).round) : 0))
      .filter((n) => Number.isFinite(n) && n > 0);
    // 相识发生在这条线真说话的时候（lastRound / 最后一条消息的轮次），不是「现在才读到」的轮次
    const tRound = Number(t.lastRound) || Math.max(0, ...rounds) || round;
    for (let i = 0; i < list.length; i += 1) {
      for (let j = i + 1; j < list.length; j += 1) {
        const e = makeEdge(list[i], list[j], tRound, "thread");
        if (e) out.push(e);
      }
    }
  }

  // ④ 同一件事的当事人
  for (const ex of arr(ev.events)) {
    if (!ex || typeof ex !== "object") continue;
    const o = ex as Record<string, unknown>;
    const who = Array.from(new Set(arr(o.who).map((n) => cleanName(n, player)).filter(Boolean)));
    if (who.length < 2) continue;
    const eRound = Number.isFinite(Number(o.round)) ? Math.max(0, Math.trunc(Number(o.round))) : round;
    for (let i = 0; i < who.length; i += 1) {
      for (let j = i + 1; j < who.length; j += 1) {
        const e = makeEdge(who[i], who[j], eRound, "event");
        if (e) out.push(e);
      }
    }
  }

  // ⑤ 交互流水 actor → target
  for (const lx of arr(ev.socialLog)) {
    if (!lx || typeof lx !== "object") continue;
    const o = lx as Record<string, unknown>;
    const a = cleanName(o.actor, player);
    const b = cleanName(o.target, player);
    const e = makeEdge(a, b, Number(o.round) || round, "log");
    if (e) out.push(e);
  }

  // ⑥ 名帖/联系链（任何状态都说明两人打过交道、知道彼此存在）
  for (const lx of arr(ev.links)) {
    if (!lx || typeof lx !== "object") continue;
    const o = lx as Record<string, unknown>;
    const a = cleanName(o.a, player);
    const b = cleanName(o.b, player);
    const e = makeEdge(a, b, Number(o.round) || round, "link");
    if (e) out.push(e);
  }

  return mergeAcquaintanceEdges(out);
}

/** name → 他认得的人（双向对称）。 */
export function acquaintanceIndex(edges: AcquaintanceEdge[] | undefined | null): Map<string, Set<string>> {
  const map = new Map<string, Set<string>>();
  for (const e of edges || []) {
    if (!e || !e.a || !e.b) continue;
    if (!map.has(e.a)) map.set(e.a, new Set());
    if (!map.has(e.b)) map.set(e.b, new Set());
    map.get(e.a)!.add(e.b);
    map.get(e.b)!.add(e.a);
  }
  return map;
}

export function isAcquainted(edges: AcquaintanceEdge[] | undefined | null, a: string | undefined | null, b: string | undefined | null): boolean {
  const x = String(a || "").trim();
  const y = String(b || "").trim();
  if (!x || !y || x === y) return false;
  return !!acquaintanceIndex(edges).get(x)?.has(y);
}

/** A 认得的人（去重、按名字稳定排序）。 */
export function acquaintancesOf(edges: AcquaintanceEdge[] | undefined | null, name: string | undefined | null): string[] {
  const n = String(name || "").trim();
  if (!n) return [];
  return Array.from(acquaintanceIndex(edges).get(n) || []).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}
