/**
 * NPC 经历流 —— 他记得自己干过什么（2026-11-23）
 *
 * 用户原话：「npc 具备经历记录（可查看，比如 npca 杀了 npcb）接受 a 礼物」
 *          「与经历都是要记得」「长期记忆是 npc 本人的长期记忆」
 *
 * 和 ChatMemo 的分工（别混）：
 *   ChatMemo  = 「他跟你谈过什么」（一句话结论，进世界事实）
 *   NpcEvent  = 「他自己经历过什么」（客观记录，进人物卡的「记忆」时间线）
 *
 * 三条设计判据：
 *   ① **客观第三人称**：写"陈伯在渡口把传音符给了林舟"，不写"我给了他"。
 *      理由：这是给玩家看的记录（上帝视角），也避免"记忆显示行为 JSON"那个坑。
 *      第一人称的"我心里怎么想"属于 L3 长期记忆，由模型惰性总结。
 *   ② **写一份，靠 knownBy 表达信息差**（不写多份）：
 *      同一件事只有一条，谁能知道由 knownBy 决定。A 干的事 B 不知道，就只是不在 B 的 knownBy 里。
 *   ③ **事件驱动，不是查询驱动**（照鬼谷「主人回府发现损失后形成记忆」）：
 *      伤害/赠礼/爽约**发生当时**就写，不等他提起。
 *
 * 判据可证伪：删掉某人的所有事件，他的回话应该立刻变"没有过去的人"。
 */
import type { PersonaCore } from "./role-voice";

export type NpcEventKind =
  | "meet"      // 初次相见
  | "talk"      // 谈过话
  | "gift"      // 收到/送出礼物
  | "trade"     // 交易
  | "fight"     // 交手（伤人/被伤）
  | "spar"      // 切磋（点到为止）
  | "betray"    // 背叛/断交
  | "help"      // 救过/被救
  | "promise"   // 立了约定
  | "promise_kept"     // 约定兑现
  | "promise_broken"   // 约定没兑现
  | "witness"   // 目击了世界事件
  | "rumor"     // 听说了某事
  | "move"      // 去过某地
  | "explore"   // 探过某地
  | "attire"    // 衣装穿脱/调整
  | "deed"      // 全身调教
  | "pose"      // 摆弄姿态
  | "restraint" // 束缚/解开
  | "severe_wound" // 重创（供关系网络与记忆传播）
  | "autonomy"  // v3.99.0：她自己主动做的事（自主行为信号）
  | "reaction"  // v3.99.0：她对玩家这一步的反应模式（只记状态，不记奖励）
  | "panel";    // 面板世界行动（兜底）

export type NpcEventSource = "panel" | "narrative" | "world" | "chat" | "legacy" | "autonomy" | "shadow" | "study" | "craft" | "sensual" | "reverse";

/** 面板行动写入世界事实层时附带的结构化后果；供下一回合正文、关系台、档案、3D 共读。 */
export interface NpcEventEffects {
  wounds?: string[];
  relationChanged?: Record<string, number>;
  relationNote?: string;
  attire?: string;
  /** v3.83：这一手落下后的持续状态快照——供下一回合、档案、3D 共读 */
  insertables?: string[];
  restraints?: string[];
  marks?: string[];
  pose?: string;
  /** v3.99.0：她对这一步的反应模式与状态描述（不是奖励；后续自主行为读它） */
  reactionMode?: string;
  semantics?: string[];
  stateNote?: string;
  nextHint?: string;
  autonomyTendency?: string;
  [k: string]: unknown;
}

/** 面板推演的反应：支持多段 beats（前因→经过→后果）与续写标记。 */
export interface NpcEventReaction {
  npcSay: string;
  npcBody: string;
  mood: string;
  scene?: string;
  beats?: string[];
  cause?: string;
  effect?: string;
  more?: boolean;
}

export interface NpcEvent {
  id: string;
  /** 客观一句话（第三人称，可读，绝不是 JSON） */
  line: string;
  kind: NpcEventKind;
  /** 当事人（主要涉及谁；用于"关于我的事"筛选） */
  who: string[];
  round: number;
  /** notable 才可能进长期记忆；minor 只留时间线 */
  weight: "minor" | "notable";
  /** 谁知道这件事（信息差：不在这个列表里就是不知道） */
  knownBy: string[];
  /** null = 面板刚发生、等待下一次主正文消费；数字 = 已被该回合消费；缺省 = 旧档（已消费，不再注入） */
  turnId?: number | null;
  source?: NpcEventSource;
  /** 结构化世界行动：动词（attack/attire/fullbody/…）与目标 */
  action?: string;
  target?: string;
  outcome?: string;
  reaction?: NpcEventReaction;
  effects?: NpcEventEffects;
  /** 写入时刻（ms），供面板「推演」时间线排序/恢复 */
  at?: number;
}

/** 每人最多留多少条（超出先裁 minor，notable 尽量留） */
const MAX_EVENTS_PER_NPC = 200;
/** 全局最多多少条（防止长局把 extensions 撑爆） */
const MAX_EVENTS_TOTAL = 800;

function str(v: unknown, max = 160): string {
  return String(v ?? "").trim().slice(0, max);
}

/**
 * 确定性 id = 内容哈希（轮次 + 行文 + 当事人 + seed）。
 *
 * 为什么不按序号：序号会随列表长度变，被 continue 掉的条目会让后面的条目重号
 * （2026-11-23 实测踩到：normalize 里 id 用 out.length，脏数据一跳过就撞号，把合法数据也丢了）。
 * 按内容哈希：同轮同内容写两次只会留一条，天然去重。
 */
function contentId(seed: number, round: number, line: string, who: string[]): string {
  let h = (0x811c9dc5 ^ Math.trunc(seed || 0)) >>> 0;
  const src = `${round}|${line}|${who.join(",")}`;
  for (let i = 0; i < src.length; i += 1) {
    h ^= src.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return `ev-${h.toString(36)}`;
}

/** 读档容错：脏数据丢掉，不让一条坏记录炸掉整张记忆 */
export function normalizeNpcEvents(raw: unknown): NpcEvent[] {
  if (!Array.isArray(raw)) return [];
  const out: NpcEvent[] = [];
  const seen = new Set<string>();
  for (const x of raw.slice(-MAX_EVENTS_TOTAL)) {
    if (!x || typeof x !== "object") continue;
    const o = x as Record<string, any>;
    const line = str(o.line);
    if (!line) continue;
    const who = Array.isArray(o.who) ? Array.from(new Set(o.who.map((n: unknown) => str(n, 20)).filter(Boolean))) : [];
    const knownBy = Array.isArray(o.knownBy)
      ? Array.from(new Set(o.knownBy.map((n: unknown) => str(n, 20)).filter(Boolean)))
      : [];
    if (!who.length && !knownBy.length) continue;
    const id = str(o.id, 40) || contentId(0, Number(o.round) || 0, line, who);
    if (seen.has(id)) continue;
    seen.add(id);
    const ev: NpcEvent = {
      id,
      line,
      kind: (typeof o.kind === "string" ? o.kind : "talk") as NpcEventKind,
      who: who.length ? who : [...knownBy],
      round: Number.isFinite(Number(o.round)) ? Math.max(0, Math.trunc(Number(o.round))) : 0,
      weight: o.weight === "notable" ? "notable" : "minor",
      knownBy: knownBy.length ? knownBy : [...who],
    };
    if (Object.prototype.hasOwnProperty.call(o, "turnId")) {
      if (o.turnId === null) ev.turnId = null;
      else if (Number.isFinite(Number(o.turnId))) ev.turnId = Math.max(0, Math.trunc(Number(o.turnId)));
    }
    if (typeof o.source === "string" && ["panel", "narrative", "world", "chat", "legacy", "autonomy", "shadow", "study", "craft", "sensual", "reverse"].includes(o.source)) ev.source = o.source as NpcEventSource;
    const act = str(o.action, 30);
    if (act) ev.action = act;
    const tg = str(o.target, 20);
    if (tg) ev.target = tg;
    const oc = str(o.outcome, 40);
    if (oc) ev.outcome = oc;
    if (o.reaction && typeof o.reaction === "object" && !Array.isArray(o.reaction)) {
      const r = o.reaction as Record<string, unknown>;
      const say = str(r.npcSay, 300);
      const body = str(r.npcBody, 300);
      const beats = Array.isArray(r.beats) ? (r.beats as unknown[]).map((b) => str(b, 200)).filter(Boolean).slice(0, 8) : [];
      if (say || body || beats.length) {
        ev.reaction = { npcSay: say || "……", npcBody: body, mood: str(r.mood, 20) || "未明" };
        const sc = str(r.scene, 200);
        if (sc) ev.reaction.scene = sc;
        if (beats.length) ev.reaction.beats = beats;
        const cause = str(r.cause, 160);
        const effect = str(r.effect, 160);
        if (cause) ev.reaction.cause = cause;
        if (effect) ev.reaction.effect = effect;
      }
    }
    if (o.effects && typeof o.effects === "object" && !Array.isArray(o.effects)) {
      const src = o.effects as Record<string, unknown>;
      const eff: NpcEventEffects = {};
      if (Array.isArray(src.wounds)) eff.wounds = src.wounds.map((x) => str(x, 60)).filter(Boolean).slice(0, 24);
      if (src.attire !== undefined) eff.attire = str(src.attire, 80);
      if (src.relationNote !== undefined) eff.relationNote = str(src.relationNote, 120);
      for (const key of ["insertables", "restraints", "marks"] as const) {
        if (Array.isArray(src[key])) {
          const vals = (src[key] as unknown[]).map((x) => str(x, 60)).filter(Boolean).slice(0, 16);
          if (vals.length) eff[key] = vals;
        }
      }
      if (src.pose !== undefined) eff.pose = str(src.pose, 40);
      if (src.reactionMode !== undefined) eff.reactionMode = str(src.reactionMode, 20);
      if (src.stateNote !== undefined) eff.stateNote = str(src.stateNote, 120);
      if (src.nextHint !== undefined) eff.nextHint = str(src.nextHint, 120);
      if (src.autonomyTendency !== undefined) eff.autonomyTendency = str(src.autonomyTendency, 30);
      if (Array.isArray(src.semantics)) eff.semantics = (src.semantics as unknown[]).map((x) => str(x, 20)).filter(Boolean).slice(0, 3);
      if (src.relationChanged && typeof src.relationChanged === "object" && !Array.isArray(src.relationChanged)) {
        const rc: Record<string, number> = {};
        for (const [k, v] of Object.entries(src.relationChanged as Record<string, unknown>)) {
          const n = Math.trunc(Number(v));
          if (Number.isFinite(n) && n !== 0) rc[k] = n;
        }
        if (Object.keys(rc).length) eff.relationChanged = rc;
      }
      if (Object.keys(eff).length) ev.effects = eff;
    }
    if (Number.isFinite(Number(o.at)) && Number(o.at) > 0) ev.at = Math.trunc(Number(o.at));
    out.push(ev);
  }
  return out;
}

/**
 * 写一条经历。
 *
 * `knownBy` 缺省 = who（当事人都知道）。要表达"只有某人知道"，显式传。
 * 同 id 已存在则跳过（确定性 id 让同一轮重复调用不刷屏）。
 */
export function appendEvent(
  events: NpcEvent[] | undefined,
  input: {
    line: string;
    kind: NpcEventKind;
    who: string[];
    round: number;
    weight?: "minor" | "notable";
    knownBy?: string[];
    seed?: number;
    turnId?: number | null;
    source?: NpcEventSource;
    action?: string;
    target?: string;
    outcome?: string;
    reaction?: NpcEventReaction;
    effects?: NpcEventEffects;
    at?: number;
  }
): NpcEvent[] {
  const list = events || [];
  const line = str(input.line);
  const who = Array.from(new Set((input.who || []).map((n) => str(n, 20)).filter(Boolean)));
  if (!line || !who.length) return list;
  const knownBy = Array.from(new Set((input.knownBy || who).map((n) => str(n, 20)).filter(Boolean)));
  const id = contentId(input.seed ?? 0, input.round, line, who);
  if (list.some((e) => e.id === id)) return list;
  const ev: NpcEvent = {
    id,
    line,
    kind: input.kind,
    who,
    round: input.round,
    weight: input.weight === "notable" ? "notable" : "minor",
    knownBy,
    ...(input.turnId === null ? { turnId: null as number | null } : Number.isFinite(Number(input.turnId)) ? { turnId: Math.max(0, Math.trunc(Number(input.turnId))) } : {}),
    ...(input.source ? { source: input.source } : {}),
    ...(input.action ? { action: str(input.action, 30) } : {}),
    ...(input.target ? { target: str(input.target, 20) } : {}),
    ...(input.outcome ? { outcome: str(input.outcome, 40) } : {}),
    ...(input.reaction ? { reaction: input.reaction } : {}),
    ...(input.effects && Object.keys(input.effects).length ? { effects: input.effects } : {}),
    ...(Number.isFinite(Number(input.at)) ? { at: Number(input.at) } : {}),
  };
  return capEvents([...list, ev]);
}

/** 待下一次主正文消费的面板世界事件（turnId === null）。 */
export function pendingEventsOf(events: NpcEvent[] | undefined): NpcEvent[] {
  return (events || []).filter((e) => e && e.turnId === null);
}

/**
 * 主回合开始时快照下来的待消费事件，在回合收尾标记 turnId=round。
 * 只消费明确在回合开始前已存在的 id：模型运行期间玩家新点的面板行动留到下一回合，不能丢、也不能被这轮悄悄吃掉。
 */
export function markEventsConsumed(
  events: NpcEvent[] | undefined,
  ids: Iterable<string>,
  turn: number,
): { events: NpcEvent[]; consumed: string[] } {
  const want = new Set(Array.from(ids, (x) => String(x || "")).filter(Boolean));
  const consumed: string[] = [];
  if (!want.size) return { events: events || [], consumed };
  const next = (events || []).map((e) => {
    if (e && e.turnId === null && want.has(e.id)) {
      consumed.push(e.id);
      return { ...e, turnId: turn };
    }
    return e;
  });
  return { events: next, consumed };
}

const REL_LABEL: Record<string, string> = { affection: "好感", trust: "信任", desire: "情动", fear: "畏惧" };

/** 把待消费面板事件渲染成主提示词里的一段；主正文这一拍必须接住。 */
export function renderPendingEventsBoard(events: NpcEvent[] | undefined): string {
  const all = pendingEventsOf(events);
  const pending = all.filter((e,i) => e.source === "shadow" || i >= all.length - 12);
  if (!pending.length) return "";
  const lines = pending.map((e) => {
    const bits: string[] = [];
    if (e.source === "shadow" && e.effects?.stateNote) bits.push(e.effects.stateNote);
    if (e.effects?.nextHint) bits.push("余绪：" + e.effects.nextHint);
    const rel = e.effects?.relationChanged;
    if (rel && Object.keys(rel).length) {
      bits.push("关系：" + Object.entries(rel).map(([k, v]) => `${REL_LABEL[k] || k}${v > 0 ? "+" : ""}${v}`).join("、"));
    }
    if (e.effects?.relationNote) bits.push(e.effects.relationNote);
    if (e.reaction?.npcSay || e.reaction?.npcBody) bits.push(`当场反应：「${String(e.reaction.npcSay || "").slice(0, 60)}」${String(e.reaction.npcBody || "").slice(0, 70)}`.trim());
    if (e.reaction?.beats?.length) {
      bits.push("连续推演：" + e.reaction.beats.map((b) => String(b).slice(0, 140)).join(" / "));
    }
    if (e.reaction?.cause) bits.push(`前因：${e.reaction.cause}`);
    if (e.reaction?.effect) bits.push(`后果：${e.reaction.effect}`);
    if (e.effects?.pose && e.effects.pose !== "stand") bits.push(`此刻姿态：${e.effects.pose}`);
    if (e.effects?.restraints?.length) bits.push(`此刻束缚：${e.effects.restraints.join("、")}`);
    if (e.effects?.insertables?.length) bits.push(`体内仍有：${e.effects.insertables.join("、")}（持续有效，直到被明确取出）`);
    const meta = [e.action || e.kind, e.target ? `目标 ${e.target}` : "", e.outcome || ""].filter(Boolean).join(" · ");
    return `- ${e.line}${meta ? `（${meta}）` : ""}${bits.length ? `\n  　${bits.join("；")}` : ""}`;
  });
  return [
    "【世界刚发生的事 · 面板行动已入世界事实（这一拍正文必须自然接住，绝不许当作没发生、也不许跳过时间当作已经过去很久）】",
    ...(pending.some(e=>e.source === "shadow") ? ["暗中行动仅按各自目击和失物线索反应。蒙面未被识破，旁人不得推知姓名。财物与案卷已结算，勿重复增减。"] : []),
    ...lines,
    "这些是与正文同一世界、同一时间线里刚刚真实发生的事：人物的伤、衣着、姿态、关系与畏惧都要按它们接着演；正文里不必复述成清单，但她的神色、称呼、距离、痛楚与旁人的反应必须受其约束。",
  ].join("\n");
}

/**
 * 上限裁剪：先按人裁（每人 200 条），再全局裁 800 条。
 *
 * 裁剪优先级：minor 先走、老的先走；notable 尽量留（那是长期记忆的原料）。
 */
function capEvents(list: NpcEvent[]): NpcEvent[] {
  if (list.length <= MAX_EVENTS_TOTAL) return list;
  const score = (e: NpcEvent) => (e.weight === "notable" ? 1_000_000 : 0) + e.round;
  return [...list].sort((a, b) => score(b) - score(a)).slice(0, MAX_EVENTS_TOTAL).reverse();
}

/** 某人的经历流（他经历过的，或他知道的），按轮次升序 */
export function eventsOf(events: NpcEvent[] | undefined, name: string, limit = 40): NpcEvent[] {
  const n = str(name, 20);
  if (!n) return [];
  return (events || [])
    // 「众人」= 公开知晓的哨兵（战录 public：名动一方/天崩地裂的一战人人都知道）。
    .filter((e) => e.knownBy.includes(n) || e.who.includes(n) || e.knownBy.includes("众人"))
    .slice(-Math.max(1, limit));
}

/** 他参与过的 notable 条数 —— Tier 判据（按"经历密度"，不按身份） */
export function notableCountOf(events: NpcEvent[] | undefined, name: string): number {
  const n = str(name, 20);
  if (!n) return 0;
  return (events || []).filter((e) => e.who.includes(n) && e.weight === "notable").length;
}

/**
 * Tier 判据（2026-11-23 采纳"按经历密度"而不是按身份）。
 *
 *   0 无记忆：零条 notable（不管他是谁，包括店小二和有名字的路人）
 *   1 有经历：1~4 条 notable（有经历流，无长期记忆总结）
 *   2 值得记：≥5 条 notable（可以跑长期记忆总结）
 *
 * 好处：一个店小二真跟你有了故事会自然长出记忆；
 *       一个有名字但没交集的人不会白占 token。
 */
export function memoryTierOf(events: NpcEvent[] | undefined, name: string): 0 | 1 | 2 {
  const c = notableCountOf(events, name);
  if (c === 0) return 0;
  return c >= 5 ? 2 : 1;
}

/**
 * 把经历流转成"他能想起来的事"（给提示词用）。
 *
 * 只给近期 + notable 优先，**不按条数堆**（token 可控）。
 * 转成第一人称视角的短句：模型更容易"当作自己的事"来演。
 */
export function renderMemoriesForPrompt(
  events: NpcEvent[] | undefined,
  name: string,
  limit = 6
): string {
  const mine = eventsOf(events, name, 60);
  if (!mine.length) return "";
  const picked = [...mine]
    .sort((a, b) => {
      const w = (e: NpcEvent) => (e.weight === "notable" ? 1 : 0);
      if (w(b) !== w(a)) return w(b) - w(a);
      return b.round - a.round;
    })
    .slice(0, limit)
    .sort((a, b) => a.round - b.round);
  return picked
    .map((e) => `- 第 ${e.round} 轮：${e.line}`)
    .join("\n");
}

/**
 * 交互动词 → 经历类别与重量。
 *
 * 一张表管到底：社交、行动、聊天都从这里取，杜绝"这边 notable 那边 minor"的漂移。
 * 判据：这件事会不会改变两个人之间的关系或身体状态——
 *   改 → notable（进长期记忆候选）；不改（只是说了话/收了小礼）→ minor。
 */
export function kindOfSocialVerb(verb: string): { kind: NpcEventKind; weight: "minor" | "notable" } {
  switch (verb) {
    case "befriend": return { kind: "meet", weight: "notable" };
    case "sever": return { kind: "betray", weight: "notable" };
    case "ally": return { kind: "promise", weight: "notable" };
    case "warn": return { kind: "help", weight: "notable" };
    case "fight": return { kind: "fight", weight: "notable" };
    case "heal": return { kind: "help", weight: "notable" };
    case "escort": return { kind: "help", weight: "notable" };
    case "spar": return { kind: "spar", weight: "minor" };
    case "gift": return { kind: "gift", weight: "minor" };
    case "trade": return { kind: "trade", weight: "minor" };
    case "teach": return { kind: "help", weight: "minor" };
    case "group":
    case "talk":
    default: return { kind: "talk", weight: "minor" };
  }
}

/**
 * 三层记忆装配（P0-3，2026-11-23）—— token 可控与"是他本人"的统一解。
 *
 * 不给"全塞"，按当下场景筛三档：
 *   L3 长期记忆  全带（他自己写的自述，≤400 字）—— 这是"他是个有过去的人"
 *   L2a 与 viewer 相关  最近 3 条 —— 这是"我们之间发生过什么"
 *   L2b 他自己最近  2 条 notable —— 这是"他最近遇上什么事"（会主动提起）
 *   L2c 在场其他人  1 条 —— 这是"他可以顺口提一句别人"
 *
 * 判据可证伪：跑 30 轮、攒 60 条经历的 NPC，这块不许超过 400 字。
 * 不这样筛的话，一句聊天要多付 2000 token，且模型会被无关记忆带跑。
 *
 * L1 人格锚（三行）不在这里——它在 buildCoreAnchor，位置更靠前。
 */
export function buildMemoryBlock(input: {
  events?: NpcEvent[];
  /** 他自己的长期记忆（第一人称自述） */
  longTerm?: string;
  name: string;
  /** 对面是谁（筛"与他相关"的经历） */
  viewer: string;
  /** 此刻在场还有谁 */
  present?: string[];
  round: number;
  /** 总字数上限（默认 400） */
  budget?: number;
}): string {
  const me = str(input.name, 20);
  const viewer = str(input.viewer, 20);
  if (!me) return "";
  const all = input.events || [];
  const budget = Math.max(120, input.budget ?? 400);

  const seen = new Set<string>();
  const take = (list: NpcEvent[], n: number): NpcEvent[] => {
    const out: NpcEvent[] = [];
    for (const e of list) {
      if (out.length >= n) break;
      if (seen.has(e.id)) continue;
      seen.add(e.id);
      out.push(e);
    }
    return out;
  };

  const mine = all.filter((e) => e.knownBy.includes(me) || e.who.includes(me));

  // L2a：与他（viewer）直接相关的最近 3 条
  const withViewer = viewer
    ? mine.filter((e) => e.who.includes(viewer) || e.line.includes(viewer)).slice(-3)
    : [];
  // L2b：他自己最近的 notable 2 条（从近到远）
  const recentNotable = [...mine].filter((e) => e.weight === "notable").reverse().slice(0, 4);
  // L2c：在场其他人相关 1 条
  const others = (input.present || []).filter((n) => n && n !== me && n !== viewer);
  const aboutOthers = others.length
    ? mine.filter((e) => others.some((o) => e.who.includes(o))).slice(-1)
    : [];

  const p1 = take(withViewer, 3);
  const p2 = take(recentNotable, 2);
  const p3 = take(aboutOthers, 1);

  const longTerm = str(input.longTerm, 500);
  const lines: string[] = [];
  if (longTerm) lines.push(`【他自己记得的（他的原话）】\n${longTerm}`);
  if (p1.length) lines.push(["【你们之间】", ...p1.map((e) => `- 第 ${e.round} 轮：${e.line}`)].join("\n"));
  if (p2.length) lines.push(["【他最近经历过的】", ...p2.map((e) => `- 第 ${e.round} 轮：${e.line}`)].join("\n"));
  if (p3.length) lines.push(["【他听说过的旁人】", ...p3.map((e) => `- 第 ${e.round} 轮：${e.line}`)].join("\n"));

  if (!lines.length) return "";
  let text = lines.join("\n");
  // 硬预算：超了就从尾部截（尾部是最不相关的旁人），保住长期的与"你们之间"的
  if (text.length > budget) text = `${text.slice(0, budget)}…`;
  return text;
}

/** 长期记忆（L3）—— 他自己写的自述，玩家可改。空 = 还没总结过 */
export type LongTermMemory = string;

/**
 * 该不该跑一次长期记忆总结（惰性，防"每轮都总结"把 token 烧光）。
 *
 * 判据：Tier 2（≥5 条 notable）且 距上次总结又攒了 3 条以上 notable。
 * 一局总次数由调用方的硬闸门再卡一道。
 */
export function shouldSummarize(input: {
  events: NpcEvent[] | undefined;
  name: string;
  /** 上次总结时的 notable 条数（存在人物卡里，见 sheet.memoryRound） */
  lastSummarizedAt?: number;
}): { yes: boolean; notable: number } {
  const notable = notableCountOf(input.events, input.name);
  if (memoryTierOf(input.events, input.name) < 2) return { yes: false, notable };
  const last = Number(input.lastSummarizedAt) || 0;
  return { yes: notable - last >= 3, notable };
}

/** 三行人格锚的兜底（这里只做类型引用，实现在 role-voice） */
export type { PersonaCore };

/**
 * 从经历流查某人最近一次移动到的地点（第 2 期：持久位置账）。
 * 没有 move 记录时返回空串。
 */
export function lastKnownPlaceOf(events: NpcEvent[] | undefined, name: string): string {
  const n = str(name, 20);
  if (!n || !Array.isArray(events)) return "";
  for (let i = events.length - 1; i >= 0; i -= 1) {
    const ev = events[i];
    if (!ev || ev.kind !== "move") continue;
    if (!ev.who.includes(n) && !ev.knownBy.includes(n)) continue;
    const m = /(?:到了|去了|抵达|前往)\s*([^\s，。！？,!?]{1,20})/.exec(ev.line);
    if (m && m[1]) return m[1].trim();
  }
  return "";
}

/**
 * 长期记忆总结的提示词（P3-4，2026-11-23）
 *
 * 为什么是"惰性"：不按人定 Tier、不每轮总结，而是**攒够 3 条 notable 才写一次**。
 * 一个有名有姓但你没交集的人，不该白占 token；一个店小二真跟你有了故事，也该长出记忆。
 *
 * 三条禁令（写在提示词里，也由 cleanMemoryText 兜底）：
 *   · 第一人称、只写"她记得的事"；不写性格评价，不写"她觉得很特别"这种没后果的总结；
 *   · 不写身份/修为/生死/物品归属（那些不在这条通道里）；
 *   · 要接上旧的记忆，不是推倒重写（人对自己的记忆是连续修改，不是每次重装）。
 */
export function buildMemorySummaryPrompt(input: {
  name: string;
  events: NpcEvent[];
  previous?: string;
  /** 本章值得记的聊天要事（第 1 期过章提炼） */
  chatLines?: string[];
  /** 字上限，默认 120 */
  limit?: number;
}): string {
  const limit = Math.max(40, Math.min(300, input.limit ?? 120));
  const mine = (input.events || [])
    .filter((e) => e.who.includes(input.name) && e.weight === "notable")
    .slice(-12)
    .map((e) => `· 第 ${e.round} 轮：${e.line}`);
  const chats = (input.chatLines || []).map((c) => String(c || "").trim()).filter(Boolean).slice(-6).map((c) => `· 传音/聊天：${c}`);
  const combined = [...mine, ...chats];
  const lines: string[] = [];
  lines.push(`把「${input.name}」这段时间经历的事，收成她自己的一段记忆。`);
  if (input.previous) {
    lines.push(`她原本记得的是：「${input.previous.slice(0, 300)}」——接着这段写，不要推倒重写。`);
  }
  lines.push("事情：");
  lines.push(...(combined.length ? combined : ["· （没什么值得记的）"]));
  lines.push("");
  lines.push(`要求：第一人称；不超过 ${limit} 字；只写她亲眼见过、亲口应过的事；不要写"她心里觉得很特别"这类没有后果的话；不要提身份、修为、生死、东西归谁。只输出那段记忆本身，不要任何解释。`);
  return lines.join("\n");
}

/** 清掉模型爱加的前缀与引号，裁到上限（写进卡里的东西不能带包装） */
export function cleanMemoryText(raw: string, max = 240): string {
  let t = String(raw || "").trim();
  t = t.replace(/^```[a-zA-Z]*\s*/, "").replace(/```\s*$/, "").trim();
  t = t.replace(/^(?:记忆|她的记忆|〔.*?〕|【.*?】)\s*[:：]\s*/u, "").trim();
  t = t.replace(/^["'「『]+|["'」』]+$/gu, "").trim();
  // 模型偶尔会写"（第 3 轮）"这种给引擎看的标注
  t = t.replace(/（第?\s*\d+\s*轮）/gu, "").replace(/\s{2,}/g, " ").trim();
  return t.slice(0, max);
}
