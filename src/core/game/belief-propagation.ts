/**
 * belief-propagation.ts —— 关系网络上的信念传播（v3.82.0 · P0）
 *
 * 知识不是全局广播：亲历/目击立即知道；可信转述沿关系边延迟 1–2 个时段抵达第一层；
 * 再往外传就只是流言，逐层衰减。传播只改收信人的记忆（npcEvents + relationState.history），
 * 不改四轴、不改世界事实，更不会让不在场的 B 凭空知道。
 */
import type { RelationState, RelationLogEntry } from "./relation-state";
import type { TransgressionKind } from "./transgression";

export type BeliefChannel = "witness" | "reliable" | "rumor";
export const BELIEF_MIN_CREDIBILITY = 0.2;
export const BELIEF_MAX_HOP = 2;
export interface BeliefEventInfo { eventId: string; actor: string; target: string; kind: TransgressionKind; severity: 1 | 2 | 3; label: string; round: number; }
export interface BeliefRecord { event: BeliefEventInfo; recipient: string; from: string; channel: BeliefChannel; credibility: number; learnedRound: number; }
export interface BeliefDelivery { id: string; event: BeliefEventInfo; from: string; to: string; channel: "reliable" | "rumor"; credibility: number; dueRound: number; hop: 1 | 2; }
export interface BeliefState { records: BeliefRecord[]; pending: BeliefDelivery[]; }
export interface PropagationEdge { from: string; to: string; relation: string; semantic: string; weight: number; delayPeriods: number; }
const RECORD_CAP = 360;
const PENDING_CAP = 160;
function txt(v: unknown, max: number): string { return String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max); }
function r2(n: number): number { return Math.round(Math.max(0, Math.min(1, n)) * 100) / 100; }
function isChan(v: unknown): v is BeliefChannel { return v === "witness" || v === "reliable" || v === "rumor"; }
function normalizeEvent(raw: unknown): BeliefEventInfo | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const eventId = txt(r.eventId, 100); const actor = txt(r.actor, 40); const target = txt(r.target, 60); const label = txt(r.label, 120);
  if (!eventId || !actor || !target || !label) return null;
  const kinds: string[] = ["violence", "sexual", "captivity", "contract"];
  const kind = (kinds.includes(String(r.kind)) ? r.kind : "violence") as TransgressionKind;
  const sv = Math.round(Number(r.severity) || 1);
  return { eventId, actor, target, kind, severity: Math.max(1, Math.min(3, sv)) as 1 | 2 | 3, label, round: Math.max(0, Math.round(Number(r.round) || 0)) };
}
export function emptyBeliefState(): BeliefState { return { records: [], pending: [] }; }
export function normalizeBeliefState(raw: unknown): BeliefState {
  if (!raw || typeof raw !== "object") return emptyBeliefState();
  const o = raw as Record<string, unknown>;
  const records: BeliefRecord[] = []; const seen = new Set<string>();
  for (const x of Array.isArray(o.records) ? o.records.slice(-RECORD_CAP * 2) : []) {
    if (!x || typeof x !== "object") continue;
    const r = x as Record<string, unknown>; const event = normalizeEvent(r.event); const recipient = txt(r.recipient, 60);
    if (!event || !recipient || !isChan(r.channel)) continue;
    const key = event.eventId + "|" + recipient; if (seen.has(key)) continue; seen.add(key);
    records.push({ event, recipient, from: txt(r.from, 60) || recipient, channel: r.channel, credibility: r2(Number(r.credibility) || 0), learnedRound: Math.max(0, Math.round(Number(r.learnedRound) || 0)) });
  }
  const pending: BeliefDelivery[] = []; const pseen = new Set<string>();
  for (const x of Array.isArray(o.pending) ? o.pending.slice(-PENDING_CAP * 2) : []) {
    if (!x || typeof x !== "object") continue;
    const r = x as Record<string, unknown>; const event = normalizeEvent(r.event); const to = txt(r.to, 60); const from = txt(r.from, 60); const ch = r.channel;
    if (!event || !to || !from || (ch !== "reliable" && ch !== "rumor")) continue;
    const key = event.eventId + "|" + to;
    if (seen.has(key) || pseen.has(key)) continue; pseen.add(key);
    pending.push({ id: event.eventId + ">" + to, event, from, to, channel: ch, credibility: r2(Number(r.credibility) || 0), dueRound: Math.max(0, Math.round(Number(r.dueRound) || 0)), hop: r.hop === 2 ? 2 : 1 });
  }
  return { records: records.slice(-RECORD_CAP), pending: pending.slice(-PENDING_CAP) };
}
export interface BondRule { semantic: string; weight: number; delayPeriods: number; }
/** 关系标签 → 边语义、可信度权重、延迟时段。认不出的标签只算点头之交。 */
export function bondRuleFor(rawLabel: unknown): BondRule {
  const label = txt(rawLabel, 60);
  if (/道侣|夫妻|丈夫|妻子|夫君|娘子|伴侣|心上人|双修|恋人|未婚/.test(label)) return { semantic: "道侣", weight: 0.95, delayPeriods: 1 };
  if (/同门|师兄|师姐|师弟|师妹|师父|师尊|师叔|师伯|师祖|徒弟|弟子|长老|掌门|宗门|一脉/.test(label)) return { semantic: "同门", weight: 0.8, delayPeriods: 1 };
  if (/主仆|主子|仆从|婢女|侍女|护卫|侍卫|死士|下属|属下|随从|主人/.test(label)) return { semantic: "主仆", weight: 0.85, delayPeriods: 1 };
  if (/仇敌|死敌|宿敌|敌人|对手|必杀|仇家/.test(label)) return { semantic: "仇敌", weight: 0.55, delayPeriods: 2 };
  if (/父|母|兄|姐|弟|妹|亲人|族|叔|姑|舅|姨|家人|骨肉/.test(label)) return { semantic: "亲人", weight: 0.9, delayPeriods: 1 };
  if (/好友|朋友|知己|闺蜜|至交|挚友|搭档|同伴/.test(label)) return { semantic: "好友", weight: 0.65, delayPeriods: 2 };
  return { semantic: "相识", weight: 0.35, delayPeriods: 2 };
}
type SheetLike = { relations?: unknown } & Record<string, unknown>;
/** 从人物卡 relations 建无向传播邻接（每条有向边带语义权重与延迟）。 */
export function buildPropagationEdges(sheets: Record<string, unknown> | null | undefined): PropagationEdge[] {
  if (!sheets || typeof sheets !== "object") return [];
  const edges: PropagationEdge[] = []; const seen = new Set<string>();
  const add = (from: string, to: string, relation: string, rule: BondRule) => {
    if (!from || !to || from === to) return;
    const k = from + ">" + to; if (seen.has(k)) return; seen.add(k);
    edges.push({ from, to, relation, semantic: rule.semantic, weight: rule.weight, delayPeriods: rule.delayPeriods });
  };
  for (const [owner, raw] of Object.entries(sheets)) {
    if (!raw || typeof raw !== "object") continue;
    const list = (raw as SheetLike).relations; if (!Array.isArray(list)) continue;
    for (const item of list) {
      if (!item || typeof item !== "object") continue;
      const r = item as Record<string, unknown>;
      const target = txt(r.name ?? r.who ?? r.target, 60); const label = txt(r.relation ?? r.label ?? r.rel ?? r.bond, 60);
      if (!target || target === owner) continue;
      const rule = bondRuleFor(label); add(owner, target, label, rule);
      if (sheets[target] && typeof sheets[target] === "object") add(target, owner, label, rule);
    }
  }
  return edges;
}
/** 记忆文本：亲历/目击是事实口吻；流言必须保留「据说、难辨真假」。 */
export function beliefText(rec: Pick<BeliefRecord, "event" | "recipient" | "from" | "channel">): string {
  const { actor, target, label } = rec.event;
  if (rec.channel === "witness") {
    if (rec.from === target) return target + "亲身经历了那件事：" + actor + "对" + target + "做了「" + label + "」。这笔账她记得。";
    return rec.from + "亲眼看见" + actor + "对" + target + "做了「" + label + "」。";
  }
  if (rec.channel === "reliable") return rec.recipient + "从" + rec.from + "口中得知：" + actor + "曾对" + target + "做了「" + label + "」。可信之人所言，" + rec.recipient + "记下了。";
  return rec.recipient + "听到一则关于" + actor + "的流言：据说他对" + target + "做了「" + label + "」，一时难辨真假。";
}
function upsertPending(list: BeliefDelivery[], item: BeliefDelivery): void {
  const i = list.findIndex((p) => p.id === item.id);
  if (i < 0) { list.push(item); return; }
  if (item.credibility > list[i].credibility) list[i] = item;
}
export interface SeedBeliefOptions {
  sheets?: Record<string, unknown> | null;
  /** 在场并亲眼看到的人（不含施害者）；默认空 */
  witnesses?: string[];
  /** 能开口转述的人；默认 = 受害人 + 目击者。地牢里无人可传时只记本人记忆。 */
  relayOrigins?: string[];
}
/** 一次越界发生：当事人/目击者立即知道，再沿他们的关系边排入延迟转述。 */
export function seedBeliefs(beliefs: BeliefState, event: BeliefEventInfo, opts: SeedBeliefOptions = {}): { next: BeliefState; newlyKnown: BeliefRecord[]; scheduled: BeliefDelivery[] } {
  const base = normalizeBeliefState(beliefs);
  const records = [...base.records]; const pending = [...base.pending];
  const known = (name: string) => records.some((r) => r.event.eventId === event.eventId && r.recipient === name);
  const queued = (name: string) => pending.some((p) => p.id === event.eventId + ">" + name);
  const newlyKnown: BeliefRecord[] = []; const direct: string[] = [];
  const addDirect = (name: string) => {
    if (!name || name === event.actor || known(name)) return;
    const rec: BeliefRecord = { event, recipient: name, from: name, channel: "witness", credibility: 1, learnedRound: event.round };
    records.push(rec); newlyKnown.push(rec);
  };
  addDirect(event.target); if (known(event.target)) direct.push(event.target);
  for (const raw of opts.witnesses || []) {
    const w = txt(raw, 60); addDirect(w); if (w && known(w) && w !== event.target && !direct.includes(w)) direct.push(w);
  }
  const origins = opts.relayOrigins !== undefined ? opts.relayOrigins : direct;
  const scheduled: BeliefDelivery[] = [];
  const edges = buildPropagationEdges(opts.sheets || {});
  for (const origin of Array.from(new Set(origins.map((n) => txt(n, 60)).filter(Boolean)))) {
    if (origin === event.actor) continue;
    for (const e of edges) {
      if (e.from !== origin) continue;
      const to = e.to; if (to === event.actor || known(to) || queued(to)) continue;
      const cred = r2(e.weight); if (cred < BELIEF_MIN_CREDIBILITY) continue;
      const item: BeliefDelivery = { id: event.eventId + ">" + to, event, from: origin, to, channel: "reliable", credibility: cred, dueRound: event.round + e.delayPeriods, hop: 1 };
      upsertPending(pending, item); scheduled.push(item);
    }
  }
  return { next: normalizeBeliefState({ records: records.slice(-RECORD_CAP), pending: pending.slice(-PENDING_CAP) }), newlyKnown, scheduled };
}
/** 把已送达的传闻记进收信人的关系史（只追加记忆，不改四轴/门槛）。 */
export function appendBeliefHistory(sheets: Record<string, unknown>, delivered: BeliefRecord[], at: string): Record<string, unknown> {
  if (!delivered.length) return sheets;
  const out: Record<string, unknown> = { ...sheets };
  for (const rec of delivered) {
    const raw = out[rec.recipient]; if (!raw || typeof raw !== "object") continue;
    const src = raw as Record<string, unknown>; const rs = src.relationState as RelationState | undefined;
    if (!rs || typeof rs !== "object" || !rs.axes) continue;
    const entry: RelationLogEntry = { at, kind: rec.channel === "rumor" ? "rumor" : "heard", text: beliefText(rec).slice(0, 120), deltas: {} };
    out[rec.recipient] = { ...src, relationState: { ...rs, history: [...(rs.history || []), entry].slice(-8), updatedAt: at } };
  }
  return out;
}
/** 推进到当前 round：送达到期传闻，并让收信人再向外转述一层（衰减、只到第二层）。 */
export function advanceBeliefs(beliefs: BeliefState, round: number, sheets: Record<string, unknown> | null | undefined, at = new Date().toISOString()): { state: BeliefState; delivered: BeliefRecord[]; sheets: Record<string, unknown> } {
  const base = normalizeBeliefState(beliefs);
  const now = Math.max(0, Math.round(Number(round) || 0));
  const records = [...base.records]; const rest = base.pending.filter((p) => p.dueRound > now);
  const known = (eventId: string, name: string) => records.some((r) => r.event.eventId === eventId && r.recipient === name);
  const due = base.pending.filter((p) => p.dueRound <= now).sort((a, b) => a.dueRound - b.dueRound || a.id.localeCompare(b.id));
  const delivered: BeliefRecord[] = []; const edges = buildPropagationEdges(sheets || {});
  for (const p of due) {
    if (p.to === p.event.actor || known(p.event.eventId, p.to) || p.credibility < BELIEF_MIN_CREDIBILITY) continue;
    const rec: BeliefRecord = { event: p.event, recipient: p.to, from: p.from, channel: p.channel, credibility: p.credibility, learnedRound: now };
    records.push(rec); delivered.push(rec);
    if (p.hop >= BELIEF_MAX_HOP) continue;
    for (const e of edges) {
      if (e.from !== p.to) continue;
      const to = e.to;
      if (to === p.event.actor || known(p.event.eventId, to) || rest.some((x) => x.id === p.event.eventId + ">" + to)) continue;
      const cred = r2(p.credibility * e.weight * 0.6); if (cred < BELIEF_MIN_CREDIBILITY) continue;
      rest.push({ id: p.event.eventId + ">" + to, event: p.event, from: p.to, to, channel: "rumor", credibility: cred, dueRound: now + e.delayPeriods + 1, hop: 2 });
    }
  }
  const outSheets = sheets ? appendBeliefHistory(sheets, delivered, at) : {};
  return { state: normalizeBeliefState({ records: records.slice(-RECORD_CAP), pending: rest.slice(-PENDING_CAP) }), delivered, sheets: outSheets };
}
/** 主叙事用的信息差看板：只列在场者确实知道的；未送达的不能提前泄露。 */
export function buildBeliefBoard(state: BeliefState | undefined, presentNames: string[]): string {
  const present = new Set(presentNames.map((n) => txt(n, 60)).filter(Boolean));
  if (!present.size) return "";
  const s = normalizeBeliefState(state);
  const rows = s.records.filter((r) => present.has(r.recipient)).slice(-10);
  if (!rows.length) return "";
  return ["===在场者所知（信息差 · 不是全知）===", ...rows.map((r) => "- " + beliefText(r)), "只可按各人确实所知调整言语与反应；不在记录里的人仍不知情，不可让所有人同步翻脸。"].join("\n");
}
