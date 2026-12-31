/**
 * 世界事实簿（2026-12-31）——「一账」
 *
 * 用户定调：「重点是记忆的及时性」「记忆的统一」「每个角色都知道的事件」。
 *
 * 现状是十几本账各记各的（worldEvents / npcEvents / heard / itemRumors / worldIntel /
 * rumorMill / battle / fieldStories / worldAutoEvents / places ...），同一件事能有三份说法。
 * 这里立一本**唯一底账**：一条事实 = 何地/何时/何事/真假/轻重/谁知道。
 *
 * 铁律：
 *   1. 纯函数、零 IO、零模型（不碰 React / Prisma / fetch / Math.random / Date.now）；
 *   2. 突发性与知情分离：先发生（write），再传播（whoKnows），永不默认全知；
 *   3. 同 id 再写＝合并（knows 取并集），绝不重复长一条；
 *   4. 玩家视图 / 角色视图 / 全量内部视图分开给，source 这种生成痕迹永不下发前端。
 */

import { effectLabel, stringifyValue } from "./world-events";

export type FactKind =
  | "event"
  | "rumor"
  | "discovery"
  | "gain"
  | "place"
  | "person"
  | "world"
  | "item";

export type FactWeight = "minor" | "notable" | "major";
export type FactScope = "local" | "faction" | "global";
export type FactTruth = "true" | "false" | "unknown";
export type KnowVia = "witness" | "heard" | "faction" | "public" | "read";
export type KnowConfidence = "certain" | "rumor";

export interface WhoKnows {
  name: string;
  round: number;
  via: KnowVia;
  confidence: KnowConfidence;
  from?: string;
}

export interface WorldFact {
  id: string;
  round: number;
  day?: number;
  kind: FactKind;
  weight: FactWeight;
  scope: FactScope;
  place?: string;
  text: string;
  truth: FactTruth;
  who?: string[];
  /** 涉及哪些势力（scope=faction 时按此扩散） */
  factions?: string[];
  knows: WhoKnows[];
  effects?: Array<{ path: string; value: unknown }>;
  arcId?: string;
  /** 内部来源（模型/战斗/游历/推演）——只留内部，不下发前端 */
  source: string;
  authored?: boolean;
}

export const MAX_FACTS = 400;
export const MAX_KNOWS_PER_FACT = 60;

const KINDS: FactKind[] = ["event", "rumor", "discovery", "gain", "place", "person", "world", "item"];
const WEIGHTS: FactWeight[] = ["minor", "notable", "major"];
const SCOPES: FactScope[] = ["local", "faction", "global"];
const TRUTHS: FactTruth[] = ["true", "false", "unknown"];
const VIAS: KnowVia[] = ["witness", "heard", "faction", "public", "read"];
const CONFS: KnowConfidence[] = ["certain", "rumor"];

function str(v: unknown, max: number): string {
  return typeof v === "string" ? v.trim().slice(0, max) : "";
}
function num(v: unknown): number {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? Math.trunc(n) : 0;
}
function oneOf<T extends string>(list: T[], v: unknown, fallback: T): T {
  return (list as string[]).includes(String(v)) ? (v as T) : fallback;
}

/** 稳定 32 位哈希（FNV-1a），同输入同输出，可跨进程回放。 */
export function factHash(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** 去重键：kind + 地点 + 轮次 + 文本。同一件事由两条通道各写一次，只会合成一条。 */
export function factId(input: Pick<WorldFact, "kind" | "round" | "text"> & { place?: string }): string {
  const norm = input.text.replace(/[\s，。,.!！?？、；;：:「」『』“”"'（）()]/g, "").slice(0, 80);
  return `wf_${factHash(`${input.kind}|${input.place || ""}|${input.round}|${norm}`).toString(36)}`;
}

export function normalizeKnows(raw: unknown): WhoKnows[] {
  if (!Array.isArray(raw)) return [];
  const out: WhoKnows[] = [];
  const seen = new Set<string>();
  for (const x of raw) {
    if (!x || typeof x !== "object" || Array.isArray(x)) continue;
    const o = x as Record<string, unknown>;
    const name = str(o.name, 20);
    if (!name || seen.has(name)) continue;
    seen.add(name);
    out.push({
      name,
      round: num(o.round),
      via: oneOf(VIAS, o.via, "heard"),
      confidence: oneOf(CONFS, o.confidence, "rumor"),
      ...(str(o.from, 20) ? { from: str(o.from, 20) } : {}),
    });
    if (out.length >= MAX_KNOWS_PER_FACT) break;
  }
  return out;
}

/** 单条归一：脏数据直接丢，不许把整本账拖死。 */
export function normalizeFact(raw: unknown): WorldFact | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const o = raw as Record<string, unknown>;
  const text = str(o.text, 200);
  if (text.length < 2) return null;
  const round = num(o.round);
  const kind = oneOf(KINDS, o.kind, "event");
  const place = str(o.place, 24) || undefined;
  const who = Array.isArray(o.who) ? Array.from(new Set(o.who.map((w) => str(w, 20)).filter(Boolean))).slice(0, 12) : [];
  const factions = Array.isArray(o.factions)
    ? Array.from(new Set(o.factions.map((w) => str(w, 20)).filter(Boolean))).slice(0, 6)
    : [];
  const effects = Array.isArray(o.effects)
    ? o.effects
        .filter((e): e is Record<string, unknown> => !!e && typeof e === "object" && !Array.isArray(e))
        .map((e) => ({ path: str(e.path, 60), value: e.value }))
        .filter((e) => e.path)
        .slice(0, 8)
    : [];
  const day = num(o.day);
  return {
    id: str(o.id, 60) || factId({ kind, round, text, place }),
    round,
    ...(day ? { day } : {}),
    kind,
    weight: oneOf(WEIGHTS, o.weight, "notable"),
    scope: oneOf(SCOPES, o.scope, "local"),
    ...(place ? { place } : {}),
    text,
    truth: oneOf(TRUTHS, o.truth, "true"),
    ...(who.length ? { who } : {}),
    ...(factions.length ? { factions } : {}),
    knows: normalizeKnows(o.knows),
    ...(effects.length ? { effects } : {}),
    ...(str(o.arcId, 60) ? { arcId: str(o.arcId, 60) } : {}),
    source: str(o.source, 40) || "unknown",
    ...(o.authored === true ? { authored: true } : {}),
  };
}

export function normalizeFacts(raw: unknown): WorldFact[] {
  if (!Array.isArray(raw)) return [];
  const out: WorldFact[] = [];
  for (const x of raw.slice(-MAX_FACTS * 2)) {
    const f = normalizeFact(x);
    if (f) out.push(f);
  }
  return out.slice(-MAX_FACTS);
}

function mergeKnows(a: WhoKnows[], b: WhoKnows[]): WhoKnows[] {
  const map = new Map<string, WhoKnows>();
  for (const k of [...a, ...b]) {
    const prev = map.get(k.name);
    if (!prev) {
      map.set(k.name, k);
      continue;
    }
    // 取更早的知道时刻；置信度能升就升；有来源保留来源
    map.set(k.name, {
      ...prev,
      round: Math.min(prev.round || k.round, k.round || prev.round),
      confidence: prev.confidence === "certain" || k.confidence === "certain" ? "certain" : "rumor",
      via: prev.via === "witness" ? prev.via : k.via === "witness" ? k.via : prev.via,
      ...(prev.from || k.from ? { from: prev.from || k.from } : {}),
    });
  }
  return [...map.values()].slice(0, MAX_KNOWS_PER_FACT);
}

const WEIGHT_RANK: Record<FactWeight, number> = { minor: 0, notable: 1, major: 2 };

function mergeFact(a: WorldFact, b: WorldFact): WorldFact {
  const effects = [...(a.effects || [])];
  const seenPath = new Set(effects.map((e) => e.path));
  for (const e of b.effects || []) {
    if (!seenPath.has(e.path)) {
      effects.push(e);
      seenPath.add(e.path);
    }
  }
  return {
    ...a,
    round: Math.min(a.round, b.round),
    ...(b.day ?? a.day ? { day: a.day ?? b.day } : {}),
    weight: WEIGHT_RANK[b.weight] > WEIGHT_RANK[a.weight] ? b.weight : a.weight,
    // 说法被证实：「unknown」可被明确真假覆盖；已为真/假的不因后到的说法翻案
    truth: a.truth === "unknown" ? b.truth : a.truth,
    ...(a.place || b.place ? { place: a.place || b.place } : {}),
    who: Array.from(new Set([...(a.who || []), ...(b.who || [])])).slice(0, 12),
    factions: Array.from(new Set([...(a.factions || []), ...(b.factions || [])])).slice(0, 6),
    knows: mergeKnows(a.knows, b.knows),
    ...(effects.length ? { effects } : {}),
    ...(a.arcId || b.arcId ? { arcId: a.arcId || b.arcId } : {}),
    ...(a.authored || b.authored ? { authored: true } : {}),
  };
}

/** 写账：同 id 合并，不重复长条；超出上限裁掉最旧的 minor。 */
export function appendFacts(existing: WorldFact[], incoming: WorldFact[]): WorldFact[] {
  const map = new Map<string, WorldFact>();
  for (const f of existing) map.set(f.id, f);
  for (const raw of incoming) {
    const f = normalizeFact(raw);
    if (!f) continue;
    const prev = map.get(f.id);
    map.set(f.id, prev ? mergeFact(prev, f) : f);
  }
  let list = [...map.values()].sort((a, b) => a.round - b.round || a.id.localeCompare(b.id));
  if (list.length > MAX_FACTS) {
    const major = list.filter((f) => f.weight === "major");
    const rest = list.filter((f) => f.weight !== "major");
    const room = Math.max(0, MAX_FACTS - major.length);
    const kept = new Set([...major, ...rest.slice(-room)].map((f) => f.id));
    list = list.filter((f) => kept.has(f.id));
  }
  return list;
}

/** 某人此刻知道哪些事（按轮次倒序）。`certainOnly` 供提示词用：只说实话，不把听说当亲见。 */
export function factsKnownBy(
  facts: WorldFact[],
  name: string,
  opts: { certainOnly?: boolean; limit?: number } = {},
): WorldFact[] {
  const who = name.trim();
  if (!who) return [];
  const matched = facts.filter((f) =>
    f.knows.some((k) => k.name === who && (!opts.certainOnly || k.confidence === "certain")),
  );
  matched.sort((a, b) => b.round - a.round || a.id.localeCompare(b.id));
  return typeof opts.limit === "number" ? matched.slice(0, opts.limit) : matched;
}

/** 这件事谁知道（给「知闻」视图/测试用）。 */
export function whoKnowsFact(fact: WorldFact): WhoKnows[] {
  return [...fact.knows].sort((a, b) => a.round - b.round || a.name.localeCompare(b.name));
}

/** 给一条事实补一个知道的人（纯函数：返回新数组）。 */
export function noteKnows(
  facts: WorldFact[],
  id: string,
  input: { name: string; round: number; via: KnowVia; confidence?: KnowConfidence; from?: string },
): WorldFact[] {
  const name = input.name.trim();
  if (!name) return facts;
  return facts.map((f) => {
    if (f.id !== id) return f;
    if (f.knows.some((k) => k.name === name)) return f;
    const add: WhoKnows = {
      name,
      round: Math.max(0, Math.trunc(input.round) || 0),
      via: input.via,
      confidence: input.confidence || (input.via === "heard" || input.via === "public" ? "rumor" : "certain"),
      ...(input.from ? { from: input.from.trim().slice(0, 20) } : {}),
    };
    return { ...f, knows: [...f.knows, add].slice(0, MAX_KNOWS_PER_FACT) };
  });
}

export interface PropagateContext {
  round: number;
  /** 世界日；缺省不前推「天下皆知」 */
  day?: number;
  /** 名单上所有人（用来铺 public） */
  people: string[];
  /** 某人 → 所属势力 */
  factionOf?: Record<string, string>;
}

/**
 * 按轮推一步传播（确定性、幂等）。
 *
 *  - global：写账那一日起，**隔一天**才「天下皆知」（via=public, confidence=rumor）。
 *  - faction：同势力的人当轮就知道（via=faction, confidence=certain）。
 *  - local：不自动扩散（现场亲见的人写在 knows 里）。
 *
 * 幂等：重复调用不会重复加人、不会升级已写好的知道方式。
 */
export function propagateFacts(facts: WorldFact[], ctx: PropagateContext): WorldFact[] {
  const people = Array.from(new Set(ctx.people.map((p) => p.trim()).filter(Boolean)));
  if (!people.length && !ctx.factionOf) return facts;
  return facts.map((f) => {
    let knows = f.knows;
    const add = (name: string, via: KnowVia, confidence: KnowConfidence) => {
      if (!name || knows.some((k) => k.name === name)) return;
      knows = [...knows, { name, round: ctx.round, via, confidence }];
    };
    if (f.scope === "global" && typeof ctx.day === "number" && typeof f.day === "number" && ctx.day - f.day >= 1) {
      for (const p of people) add(p, "public", "rumor");
    }
    if (f.scope === "faction" && f.factions?.length && ctx.factionOf) {
      for (const p of people) {
        const fac = ctx.factionOf[p];
        if (fac && f.factions.includes(fac)) add(p, "faction", "certain");
      }
    }
    if (knows === f.knows) return f;
    return { ...f, knows: knows.slice(0, MAX_KNOWS_PER_FACT) };
  });
}

/**
 * 玩家可见视图：去掉 source / arcId 等生成痕迹，只留「玩家确知」的。
 * 这是「玩家不该看出传闻是模型编的」那条口径的落点。
 */
export interface PlayerFactView {
  id: string;
  round: number;
  kind: FactKind;
  weight: FactWeight;
  place?: string;
  text: string;
  truth: FactTruth;
  confidence: KnowConfidence;
  /** 知道的路子：亲历 / 听说 / 此处所见（渲染口径用） */
  via: KnowVia;
}

export function playerFacts(facts: WorldFact[], playerName: string): PlayerFactView[] {
  const out: PlayerFactView[] = [];
  for (const f of facts) {
    const k = f.knows.find((x) => x.name === playerName);
    if (!k) continue;
    out.push({
      id: f.id,
      round: f.round,
      kind: f.kind,
      weight: f.weight,
      ...(f.place ? { place: f.place } : {}),
      text: f.text,
      truth: f.truth,
      confidence: k.confidence,
      via: k.via,
    });
  }
  return out.sort((a, b) => b.round - a.round || a.id.localeCompare(b.id));
}

/* ── 渲染给正文的提示词（一账口径）──────────────────────────── */

type Awareness = "present" | "witness" | "heard";

const AWARENESS_RANK: Record<Awareness, number> = { present: 0, witness: 1, heard: 2 };
const AWARENESS_HEAD: Record<Awareness, string> = {
  present: "### 亲历（当事人当时就在场，全过程都知道，照实写。）",
  witness: "### 此处所见（当事人只在这里看见了后果，没看见事情怎么发生的——不要编过程。）",
  heard: "### 听说（当事人只是听过这个消息，细节不知道——可以让人提起，但不要写成亲眼见过。）",
};

/** 知情口径：rumor→听说；read→此处所见；其余确知→亲历 */
export function awarenessOf(k: { via: KnowVia; confidence: KnowConfidence }): Awareness {
  if (k.confidence === "rumor") return "heard";
  if (k.via === "read") return "witness";
  return "present";
}

/**
 * 把「玩家确知的」事实渲染成提示词块（亲历 / 此处所见 / 听说 三组，口径与旧 world-events 对齐）。
 * 没有玩家知情的事实一律不出现——信息差是真的。
 */
export function renderLedgerForPrompt(
  facts: WorldFact[],
  playerName: string,
  opts: { maxItems?: number; budgetChars?: number } = {},
): string {
  const name = playerName.trim();
  if (!name) return "";
  const maxItems = opts.maxItems ?? 10;
  const budget = opts.budgetChars ?? 700;
  const entries: Array<{ awareness: Awareness; fact: WorldFact }> = [];
  for (const f of facts) {
    const k = f.knows.find((x) => x.name === name);
    if (!k) continue;
    entries.push({ awareness: awarenessOf(k), fact: f });
  }
  entries.sort(
    (a, b) =>
      AWARENESS_RANK[a.awareness] - AWARENESS_RANK[b.awareness] ||
      b.fact.round - a.fact.round ||
      a.fact.id.localeCompare(b.fact.id),
  );
  const groups: Record<Awareness, WorldFact[]> = { present: [], witness: [], heard: [] };
  let used = 0;
  let count = 0;
  for (const e of entries) {
    if (count >= maxItems) break;
    const cost = e.fact.text.length + 24;
    if (used + cost > budget) continue;
    groups[e.awareness].push(e.fact);
    used += cost;
    count += 1;
  }
  const parts: string[] = [];
  for (const key of ["present", "witness", "heard"] as const) {
    const list = groups[key];
    if (!list.length) continue;
    parts.push(AWARENESS_HEAD[key]);
    for (const f of list) {
      parts.push(`- ${f.place ? `〔${f.place}〕` : ""}${f.text}`);
      for (const eff of f.effects || []) {
        const label = effectLabel(eff.path);
        if (label) parts.push(`  · ${label}：${stringifyValue(eff.value)}`);
      }
    }
  }
  return parts.join("\n");
}
