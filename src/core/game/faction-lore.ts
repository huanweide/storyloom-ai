/**
 * 势力 · 认知卡（v3.41.0）
 *
 * 用户定调（2026-12-20）：
 *  「宗门也是，是势力界面的全面整理，不是想加入就可以，想加贡献就可以，注意自定义自认知，什么叫游戏性，不是无敌是游戏性，
 *   宗门单独做成势力界面，对于势力慢慢了解来丰满一个势力。你需要语义真的加入才行，对方也有势力认知角色卡」
 *
 * 这里做三件事（纯函数）：
 *  1. 势力也有「角色卡」：FactionLore —— 它的自称（selfImage）、外人眼里的样子（outsiderView）、门规宗旨、已知情报（facts）、
 *     首领更替等。开局几乎空白，玩家在故事里打听（scout）、投帖（apply）、与门中人往来，才会一条条丰满起来。
 *  2. 加入必须「语义成立」：buildFactionApplyPrompt / parseFactionApplyAnswer —— 由对方（执事/掌门）按势力规矩、
 *     玩家根骨来历、与门中人的关系、眼下处境来判：不收（rejected）/ 给个差事考核（trial）/ 收为外门·内门（accepted）。
 *     玩家不是上帝：点一下不能加入，界面只提供「投帖自荐」。
 *  3. 贡献不是按钮加出来的：deriveFactionContribution 从真实的 NpcEvent / socialLog / 兑现的约定里算——
 *     帮门中人、救、赠、交易、教、守诺才记功；位阶随真实功绩升。
 */

import { FACTION_RANKS, resolveFactionRank, type FactionInfo, type MyFaction } from "./world-factions";
import type { FactionWorldDossier } from "./faction-world";

export type FactionFactKind = "self" | "outsider" | "deed" | "event";
export const FACTION_FACT_KIND_LABEL: Record<FactionFactKind, string> = {
  self: "门内自述",
  outsider: "外人眼里",
  deed: "亲眼所见",
  event: "大事件",
};

export interface FactionFact {
  id: string;
  text: string;
  kind: FactionFactKind;
  round?: number;
}

export interface FactionApplication {
  round: number;
  decision: "accepted" | "trial" | "rejected";
  rank?: string;
  reason: string;
  task?: string;
  note?: string;
}

export interface FactionLore {
  name: string;
  leader?: string;
  selfImage?: string;
  outsiderView?: string;
  creed?: string;
  facts: FactionFact[];
  applications: FactionApplication[];
  lastScoutRound?: number;
  updatedRound?: number;
}

export const FACTION_FACT_MAX = 40;
export const FACTION_FACT_TEXT_MAX = 140;
export const FACTION_APPLY_NOTE_MAX = 120;
export const FACTION_LORE_MAX = 40;

function hashStr(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function cleanText(v: unknown, max: number): string {
  return String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);
}

function normKind(v: unknown): FactionFactKind {
  const s = String(v || "").trim().toLowerCase();
  if (s === "self" || s === "outsider" || s === "deed" || s === "event") return s;
  if (/外|传闻|rumor|outsider/.test(s)) return "outsider";
  if (/见|deed/.test(s)) return "deed";
  if (/事|event/.test(s)) return "event";
  return "self";
}

function factKey(text: string): string {
  return text.replace(/\s+/g, "").replace(/[。！？.!?]+$/, "");
}

export function normalizeFactionLore(raw: unknown): FactionLore[] {
  if (!Array.isArray(raw)) return [];
  const byName = new Map<string, FactionLore>();
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const o = item as Record<string, any>;
    const name = cleanText(o.name, 24);
    if (!name) continue;
    const previous = byName.get(name);
    const facts = previous?.facts.slice() || [];
    const seenFact = new Set(facts.map((f) => factKey(f.text)));
    for (const f of Array.isArray(o.facts) ? o.facts : []) {
      const text = cleanText(typeof f === "string" ? f : f?.text, FACTION_FACT_TEXT_MAX);
      if (!text || seenFact.has(factKey(text))) continue;
      seenFact.add(factKey(text));
      facts.push({
        id: cleanText((f as any).id, 40) || `ff-${hashStr(`${name}|${text}`).toString(36)}`,
        text,
        kind: typeof f === "string" ? "outsider" : normKind(f.kind),
        ...(Number.isFinite(Number(f.round)) ? { round: Math.trunc(Number(f.round)) } : {}),
      });
    }
    const applications = previous?.applications.slice() || [];
    for (const a of Array.isArray(o.applications) ? o.applications : []) {
      if (!a || typeof a !== "object") continue;
      const decision = (a as any).decision === "accepted" ? "accepted" : (a as any).decision === "trial" ? "trial" : (a as any).decision === "rejected" ? "rejected" : null;
      if (!decision) continue;
      applications.push({
        round: Math.trunc(Number((a as any).round) || 0),
        decision,
        ...(cleanText((a as any).rank, 12) ? { rank: cleanText((a as any).rank, 12) } : {}),
        reason: cleanText((a as any).reason, 120),
        ...(cleanText((a as any).task, 80) ? { task: cleanText((a as any).task, 80) } : {}),
        ...(cleanText((a as any).note, FACTION_APPLY_NOTE_MAX) ? { note: cleanText((a as any).note, FACTION_APPLY_NOTE_MAX) } : {}),
      });
    }
    byName.set(name, {
      ...previous,
      name,
      ...(cleanText(o.leader, 24) ? { leader: cleanText(o.leader, 24) } : {}),
      ...(cleanText(o.selfImage, 120) ? { selfImage: cleanText(o.selfImage, 120) } : {}),
      ...(cleanText(o.outsiderView, 120) ? { outsiderView: cleanText(o.outsiderView, 120) } : {}),
      ...(cleanText(o.creed, 120) ? { creed: cleanText(o.creed, 120) } : {}),
      facts: facts.slice(-FACTION_FACT_MAX),
      applications: applications.sort((a, b) => a.round - b.round).slice(-8),
      ...(Number.isFinite(Number(o.lastScoutRound)) ? { lastScoutRound: Math.max(previous?.lastScoutRound ?? 0, Math.trunc(Number(o.lastScoutRound))) } : {}),
      ...(Number.isFinite(Number(o.updatedRound)) ? { updatedRound: Math.trunc(Number(o.updatedRound)) } : {}),
    });
  }
  return [...byName.values()].slice(-FACTION_LORE_MAX);
}

export function factionLoreOf(lore: FactionLore[] | undefined, name: string): FactionLore {
  const found = (lore || []).find((l) => l.name === name);
  return found || { name, facts: [], applications: [] };
}

/** 改一条势力的认知卡（不存在就新建）——返回新数组。 */
export function patchFactionLore(lore: FactionLore[] | undefined, name: string, patch: Partial<Omit<FactionLore, "name" | "facts" | "applications">>, round?: number): FactionLore[] {
  const list = [...(lore || [])];
  const idx = list.findIndex((l) => l.name === name);
  const cur: FactionLore = idx >= 0 ? list[idx] : { name, facts: [], applications: [] };
  const next: FactionLore = { ...cur, ...patch, name, ...(typeof round === "number" ? { updatedRound: round } : {}) };
  if (idx >= 0) list[idx] = next;
  else list.push(next);
  return list;
}

/** 追加几条见闻（去重；同文不重录；只留最后 FACTION_FACT_MAX 条）。 */
export function addFactionFacts(lore: FactionLore[] | undefined, name: string, facts: Array<{ text: string; kind?: FactionFactKind }>, round?: number): FactionLore[] {
  const list = [...(lore || [])];
  const idx = list.findIndex((l) => l.name === name);
  const cur: FactionLore = idx >= 0 ? list[idx] : { name, facts: [], applications: [] };
  const have = new Set(cur.facts.map((f) => factKey(f.text)));
  const add: FactionFact[] = [];
  for (const f of facts || []) {
    const text = cleanText(f?.text, FACTION_FACT_TEXT_MAX);
    if (text.length < 4 || have.has(factKey(text))) continue;
    have.add(factKey(text));
    add.push({ id: `ff-${hashStr(`${name}|${text}|${cur.facts.length + add.length}`).toString(36)}`, text, kind: normKind(f.kind), ...(typeof round === "number" ? { round } : {}) });
  }
  // v3.41.1：没打听到新东西（空数组 / 全是太短的碎句）就原样返回，别给不存在的势力造一张空认知卡
  if (!add.length) return list;
  const next: FactionLore = { ...cur, facts: [...cur.facts, ...add].slice(-FACTION_FACT_MAX), ...(typeof round === "number" ? { updatedRound: round } : {}) };
  if (idx >= 0) list[idx] = next;
  else list.push(next);
  return list;
}

export function pushFactionApplication(lore: FactionLore[] | undefined, name: string, app: FactionApplication): FactionLore[] {
  const list = [...(lore || [])];
  const idx = list.findIndex((l) => l.name === name);
  const cur: FactionLore = idx >= 0 ? list[idx] : { name, facts: [], applications: [] };
  const next: FactionLore = { ...cur, applications: [...cur.applications, app].slice(-8), updatedRound: app.round };
  if (idx >= 0) list[idx] = next;
  else list.push(next);
  return list;
}

/** 玩家在这股势力的身份：未投帖 / 投过（含考核中/被拒）/ 已入门。 */
export type FactionStanding = "none" | "trial" | "rejected" | "member";
export function standingOf(name: string, mine: MyFaction[] | undefined, lore: FactionLore[] | undefined): FactionStanding {
  if ((mine || []).some((m) => m.name === name)) return "member";
  const apps = factionLoreOf(lore, name).applications;
  const last = apps[apps.length - 1];
  if (!last) return "none";
  return last.decision === "trial" ? "trial" : last.decision === "rejected" ? "rejected" : "member";
}

// ───────────────────────── 贡献：从真实事迹里算 ─────────────────────────

type EvLike = { kind?: string; round?: number; line?: string; who?: string[]; weight?: string };
type LogLike = { round?: number; actor?: string; target?: string; verb?: string; outcome?: string; text?: string };
type PromiseLike = { by?: string; to?: string; what?: string; status?: string; madeRound?: number };

export interface FactionDeed {
  round: number;
  line: string;
  points: number;
}

const FAVOR_VERBS = new Set(["gift", "help", "heal", "escort", "teach", "dual", "trade", "spar", "ally"]);

/** 从真实事迹里算这个玩家在一股势力里攒下的功绩（只认与门中人之间的真事）。 */
export function deriveFactionContribution(input: {
  factionName: string;
  members: string[];
  playerName: string;
  events?: EvLike[];
  socialLog?: LogLike[];
  promises?: PromiseLike[];
}): { points: number; deeds: FactionDeed[] } {
  const player = String(input.playerName || "").trim();
  const members = new Set((input.members || []).filter((m) => m && m !== player));
  if (!player || !members.size) return { points: 0, deeds: [] };
  const deeds: FactionDeed[] = [];
  const seen = new Set<string>();
  const push = (round: number, line: string, points: number) => {
    const key = `${round}|${line}`;
    if (seen.has(key)) return;
    seen.add(key);
    deeds.push({ round: Math.max(0, Math.trunc(round || 0)), line, points });
  };
  for (const e of input.events || []) {
    const who = Array.isArray(e.who) ? e.who : [];
    if (!who.includes(player)) continue;
    const other = who.find((n) => members.has(n));
    if (!other) continue;
    const base = e.kind === "help" ? 8 : e.kind === "promise_kept" ? 10 : e.kind === "gift" ? 5 : e.kind === "trade" ? 4 : 0;
    if (!base) continue;
    const pts = e.weight === "notable" ? base : Math.max(1, Math.floor(base / 2));
    push(Number(e.round) || 0, `${e.line || e.kind}（${other}）`, pts);
  }
  for (const s of input.socialLog || []) {
    if (s.outcome !== "ok" || !s.verb || !FAVOR_VERBS.has(s.verb)) continue;
    const involvesPlayer = s.actor === player || s.target === player;
    const involvesMember = members.has(String(s.actor || "")) || members.has(String(s.target || ""));
    if (!involvesPlayer || !involvesMember) continue;
    push(Number(s.round) || 0, `${s.text || `${s.actor}${s.verb}${s.target}`}`, 4);
  }
  for (const p of input.promises || []) {
    if (p.by !== player || !members.has(String(p.to || "")) || p.status !== "kept") continue;
    push(Number(p.madeRound) || 0, `守诺：${p.what || ""}（对${p.to}）`, 10);
  }
  deeds.sort((a, b) => b.round - a.round);
  return { points: deeds.reduce((n, d) => n + d.points, 0), deeds: deeds.slice(0, 20) };
}

// ───────────────────────── 势力卡（给界面与提示词） ─────────────────────────

export interface FactionCardView {
  name: string;
  leader: string;
  leaders: string[];
  members: string[];
  /** 只列玩家已经认得的人（由路由按相识账传入；这里原样放） */
  knownMembers: string[];
  memberCount: number;
  selfImage: string;
  outsiderView: string;
  creed: string;
  facts: FactionFact[];
  /** 认知丰满度：已知的几样 / 5（首领、门内自述、外人眼里、宗旨、见闻≥1） */
  lorePct: number;
  applications: FactionApplication[];
  standing: FactionStanding;
  member?: MyFaction;
  contribution: number;
  rank?: string;
  deeds: FactionDeed[];
  /** v3.42.0：世界卡里的阵营信息（相关设定条目、主事人、被点到的人）；世界卡没提此势力时为 null */
  world: FactionWorldDossier | null;
  /** v3.42.0：门中人的角色卡摘要——点开就能看到；人物卡上的头衔/身份/所属/简介，加上认不认得、主事与否 */
  memberCards: FactionMemberCard[];
}

/** v3.42.0：势力档案册里点开的一位门中人（角色卡摘要）。 */
export interface FactionMemberCard {
  name: string;
  title: string;
  role: string;
  faction: string;
  background: string;
  /** 玩家是否认得此人（相识账） */
  known: boolean;
  /** 有没有他的人物卡（只在世界卡里出现过的名字为 false） */
  hasSheet: boolean;
  alive: boolean;
  /** 是不是这股势力的主事人（首领） */
  isMainLeader: boolean;
  /** 是不是门里的核心人物（首领/长老等） */
  isLeader: boolean;
  /** 世界卡里提到这股势力时说到他的那一句（没有就 ""） */
  worldNote: string;
}

export function buildFactionCardView(input: {
  info: FactionInfo;
  lore?: FactionLore[];
  mine?: MyFaction[];
  playerName: string;
  knownNames?: string[];
  events?: EvLike[];
  socialLog?: LogLike[];
  promises?: PromiseLike[];
  /** v3.42.0：世界卡里关于此势力的档案 */
  world?: FactionWorldDossier | null;
  /** v3.42.0：saga.characterSheets —— 用来给门中人做角色卡摘要 */
  sheets?: Record<string, unknown> | null;
}): FactionCardView {
  const l = factionLoreOf(input.lore, input.info.name);
  const member = (input.mine || []).find((m) => m.name === input.info.name);
  const knownSet = new Set(input.knownNames || []);
  const contrib = deriveFactionContribution({
    factionName: input.info.name, members: input.info.members, playerName: input.playerName,
    events: input.events, socialLog: input.socialLog, promises: input.promises,
  });
  const leader = l.leader || input.world?.leader || input.info.leaders[0] || "";
  const filled = [leader, l.selfImage, l.outsiderView, l.creed, l.facts.length ? "x" : ""].filter(Boolean).length;
  const sheets = input.sheets || {};
  const figureByName = new Map((input.world?.figures || []).map((f) => [f.name, f]));
  const memberCards: FactionMemberCard[] = (input.info.members || []).map((n) => {
    const raw = sheets[n];
    const s = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : null;
    const dead = !!s && (s.alive === false || s.currentStatus === "dead");
    const fig = figureByName.get(n);
    return {
      name: n,
      title: cleanText(s?.title, 40),
      role: cleanText(s?.role, 60),
      faction: cleanText(s?.faction, 40),
      background: cleanText(s?.background, 600),
      known: knownSet.has(n),
      hasSheet: !!s,
      alive: !dead,
      isMainLeader: n === leader,
      isLeader: (input.info.leaders || []).includes(n),
      worldNote: fig?.note || "",
    };
  });
  return {
    name: input.info.name,
    leader,
    leaders: input.info.leaders || [],
    members: input.info.members || [],
    knownMembers: (input.info.members || []).filter((n) => knownSet.has(n)),
    memberCount: (input.info.members || []).length,
    selfImage: l.selfImage || "",
    outsiderView: l.outsiderView || "",
    creed: l.creed || "",
    facts: l.facts,
    lorePct: Math.round((filled / 5) * 100),
    applications: l.applications,
    standing: standingOf(input.info.name, input.mine, input.lore),
    ...(member ? { member } : {}),
    contribution: contribFromMember(member, contribOr(contrib)),
    ...(member ? { rank: resolveFactionRank(member.rank, contrib.points) } : {}),
    deeds: contrib.deeds,
    world: input.world || null,
    memberCards,
  };
}

function contribOr(c: { points: number }): number { return c.points; }
function contribFromMember(_m: MyFaction | undefined, points: number): number { return points; }

// ───────────────────────── 提示词：打听（scout） ─────────────────────────

export function buildFactionScoutPrompt(input: {
  playerName: string;
  faction: { name: string; leader?: string; members: string[]; selfImage?: string; outsiderView?: string; creed?: string; facts: string[] };
  standing: FactionStanding;
  round: number;
}): { system: string; user: string } {
  const insider = input.standing === "member";
  const system = [
    "你在给一个故事里的主角补全她对一个势力（宗门/门派/势力）的认识。",
    insider
      ? "她已经是门里的人：她知道门内的规矩、称呼、日常与一些不外传的事——请给出『门内自述』一类的新见闻（门规、戒律、内部派系、眼下难处、长辈脾性、功法路数）。"
      : "她还不是门里的人：她只能打听到外人能打听到的——传闻、风评、与这门势力打过交道的人的说法（外人眼里）。这些说法可以不完全对，可以有敬畏也有贬低，但不能是只有掌门才知道的秘辛。",
    "硬规矩：",
    "1. 只产出 1–2 条、每条一句话（≤ 60 字），必须与已知的见闻不重复、不矛盾；",
    "2. 从上文给出的势力名、人物、世界背景里长出来，不许硬造别的势力；",
    "3. 只说公开风俗、门规或风评，不写人名、职位、人数、比例、据点坐标、暗谋或行动计划。",
    "4. 已经知道的事不要再讲一遍；没有新的可说就输出 {\"facts\":[]}。",
    "只输出 JSON：{\"facts\":[{\"text\":\"…\",\"kind\":\"self|outsider|deed|event\"}]}",
  ].join("\n");
  const user = [
    `【势力】${input.faction.name}${input.faction.leader ? `　首领：${input.faction.leader}` : ""}`,
    input.faction.members.length ? `【门中人】${input.faction.members.slice(0, 10).join("、")}` : "",
    input.faction.selfImage ? `【门内自述（已知）】${input.faction.selfImage}` : "",
    input.faction.outsiderView ? `【外人眼里（已知）】${input.faction.outsiderView}` : "",
    input.faction.creed ? `【宗旨门规（已知）】${input.faction.creed}` : "",
    input.faction.facts.length ? `【她已知道的见闻（不要重复）】\n${input.faction.facts.slice(-12).map((t) => `- ${t}`).join("\n")}` : "【她已知道的见闻】（还没有）",
    `【她】${input.playerName}（${insider ? "门中人" : "门外人"}）`,
    "请给出新见闻：",
  ].filter(Boolean).join("\n\n");
  return { system, user };
}

export function parseFactionFactsAnswer(raw: string): Array<{ text: string; kind: FactionFactKind }> {
  if (!raw) return [];
  let text = String(raw).trim();
  const fence = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence) text = fence[1].trim();
  const s = text.indexOf("{");
  const e = text.lastIndexOf("}");
  if (s < 0 || e <= s) return [];
  let obj: any;
  try { obj = JSON.parse(text.slice(s, e + 1)); } catch { return []; }
  const arr = Array.isArray(obj?.facts) ? obj.facts : [];
  const out: Array<{ text: string; kind: FactionFactKind }> = [];
  const seen = new Set<string>();
  for (const f of arr) {
    const t = cleanText(typeof f === "string" ? f : f?.text, 80);
    if (t.length < 4 || seen.has(t)) continue;
    seen.add(t);
    out.push({ text: t, kind: normKind(typeof f === "object" ? f?.kind : undefined) });
    if (out.length >= 2) break;
  }
  return out;
}

// ───────────────────────── 提示词：投帖（apply） ─────────────────────────

export interface FactionApplyPromptInput {
  playerName: string;
  faction: { name: string; leader?: string; members: string[]; selfImage?: string; outsiderView?: string; creed?: string; facts: string[] };
  playerSheet: { title?: string; role?: string; background?: string; abilities?: unknown; cultivation?: unknown };
  relations: Array<{ name: string; relation: string }>;
  recentNarrative: string;
  note: string;
  round: number;
}

export function buildFactionApplyPrompt(input: FactionApplyPromptInput): { system: string; user: string } {
  // v3.41.1：修为是判成色的要紧一项（闭关真涨的功力与境界，这里得让裁断的人看得到）
  const cultRaw = input.playerSheet.cultivation;
  const cult = (() => {
    if (!cultRaw) return "";
    if (typeof cultRaw === "string") return cleanText(cultRaw, 40);
    if (typeof cultRaw !== "object") return "";
    const o = cultRaw as Record<string, unknown>;
    const realm = cleanText(o.realm, 16);
    const ptsNum = Number(o.points);
    const pts = Number.isFinite(ptsNum) ? `功力 ${Math.max(0, Math.trunc(ptsNum))}` : "";
    return [realm, pts].filter(Boolean).join(" · ");
  })();
  const system = [
    "你是一股势力里掌管收人的那几个人（掌门、执事、引荐人）的意志。有人递了投帖/自荐，求入此门。",
    "你要按这股势力眼下的规矩、处境和这个人的成色，决定：",
    "  accepted —— 当场收下（给她一个入门位阶：只能从「外门弟子 / 内门弟子 / 亲传弟子」里给；除非她的来历确实惊人且有引荐，不要直接给更高）；",
    "  trial —— 先不收，但给一件具体的差事考核（task：让她为门里做一件具体的事，做完才算数）；",
    "  rejected —— 不收，给出符合门规或执事性情的理由。",
    "判断要点（都要顾到，但不必逐条背）：",
    "1. 玩家的设定与来历（身份/根骨/修为/背景）：与门第毫无渊源、来历可疑、有仇家牵连的，多半 trial 或 rejected；",
    "2. 与门中人的关系：有相识、有情分、有人引荐的更容易收；被门中人记恨或得罪过的更难；",
    "3. 势力的性格与处境（门内自述、外人眼里、已知见闻）：清高孤傲的宗门、邪道魔门、商帮、皇朝，收人的口径各不相同；",
    "4. 玩家不是上帝：她不能因为『我想加入』就必须被收。若她什么本钱都没拿出来、近日的故事里也没有撑得住的门路，就该 rejected 或 trial。",
    "5. 投帖里她的自荐之词（note）要当作真的说了的话来看待，但也仅此而已——不是事实的证明。",
    "只输出 JSON：{\"decision\":\"accepted|trial|rejected\",\"rank\":\"外门弟子\",\"reason\":\"执事/掌门的口吻，一句到两句\",\"task\":\"trial 时给的具体差事\"}",
  ].join("\n");
  const user = [
    `【势力】${input.faction.name}${input.faction.leader ? `　首领：${input.faction.leader}` : ""}`,
    input.faction.members.length ? `【门中人】${input.faction.members.slice(0, 10).join("、")}` : "",
    input.faction.selfImage ? `【门内自述】${input.faction.selfImage}` : "",
    input.faction.outsiderView ? `【外人眼里】${input.faction.outsiderView}` : "",
    input.faction.creed ? `【宗旨门规】${input.faction.creed}` : "",
    input.faction.facts.length ? `【她所知道的见闻（可能是传闻）】\n${input.faction.facts.slice(-10).map((t) => `- ${t}`).join("\n")}` : "",
    `【投帖人】${input.playerName}：${[input.playerSheet.title, input.playerSheet.role, cleanText(input.playerSheet.background, 220)].filter(Boolean).join("；") || "来历不详"}${cult ? `；修为：${cult}` : ""}`,
    input.relations.length ? `【她与此势力的关系】\n${input.relations.slice(0, 8).map((r) => `- ${r.name}：${r.relation}`).join("\n")}` : "【她与此势力的关系】（没有任何渊源、相识或名分）",
    input.recentNarrative ? `【近日故事（节选）】${input.recentNarrative.slice(-700)}` : "",
    `【她的投帖 / 自荐】${input.note || "（没写什么，只是递了帖子）"}`,
    `第 ${input.round} 拍。请裁断：`,
  ].filter(Boolean).join("\n\n");
  return { system, user };
}

export interface FactionApplyDecision {
  decision: "accepted" | "trial" | "rejected";
  rank?: string;
  reason: string;
  task?: string;
}

export function parseFactionApplyAnswer(raw: string): FactionApplyDecision | null {
  if (!raw) return null;
  let text = String(raw).trim();
  const fence = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence) text = fence[1].trim();
  const s = text.indexOf("{");
  const e = text.lastIndexOf("}");
  if (s < 0 || e <= s) return null;
  let obj: any;
  try { obj = JSON.parse(text.slice(s, e + 1)); } catch { return null; }
  const d = obj?.decision;
  if (d !== "accepted" && d !== "trial" && d !== "rejected") return null;
  const reason = cleanText(obj?.reason, 120) || (d === "accepted" ? "执事点了头，收下了名帖。" : d === "trial" ? "执事收了帖子，却先丢来一件差事。" : "执事把帖子推了回来。");
  if (d === "accepted") {
    const wanted = cleanText(obj?.rank, 12);
    const ranks = FACTION_RANKS as readonly string[];
    const allowed = wanted && ranks.indexOf(wanted) >= 0 && ranks.indexOf(wanted) <= 2 ? wanted : "外门弟子";
    return { decision: "accepted", rank: allowed, reason };
  }
  if (d === "trial") {
    return { decision: "trial", reason, task: cleanText(obj?.task, 80) || "先替门里办成一件事，再来说入门的话。" };
  }
  return { decision: "rejected", reason };
}

/** 给旁白/传音提示词：玩家在势力里的身份与所知（空则 ""）。 */
export function renderFactionKnowledgeForPrompt(playerName: string, mine: MyFaction[] | undefined, lore: FactionLore[] | undefined): string {
  const rows: string[] = [];
  for (const m of mine || []) {
    const l = factionLoreOf(lore, m.name);
    rows.push(`- 你在「${m.name}」的身份：${m.rank}（真实功绩 ${m.contribution ?? 0} 点）。${l.selfImage ? `你听门里人说：${l.selfImage}` : ""}`);
  }
  return rows.length ? `## 你的势力身份与认知\n${rows.join("\n")}\n（位阶是门里认的，不是你自封的；贡献要真做事才有，清不清、认不认由对方说了算。）` : "";
}
