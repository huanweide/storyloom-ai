/**
 * 故事弧 · 后续事件链与多层嵌套地图（2026-12-31）
 *
 * 用户口径（华山论剑武侠模式）：「不能草草结束，要有回响、可复用、能一层层往下展开」。
 * 本模块把两件事做成纯函数、零 IO：
 *   ① 回响链：本源 → 来源 → 第 N 次后续 → 可收束结局（最多延续到第 4 拍，不无限分叉）；
 *   ② 嵌套地图：arc.nests 挂到已有 site 之下，tier 继承宿主，多层往下展开。
 *
 * 消费方是 world-arcs-turn.ts（advanceWorldArcs / advanceWorldArcsLLM），
 * 这里只做数据推演，不碰 fetch / Prisma。
 */

import type { SiteEntry } from "./place-ledger";
import { MAX_ARCS, type ArcNest, type ArcStage, type WorldArc } from "./world-arcs";

/** 一条可以往下长的后续线索 */
export interface SequelCandidate {
  parent: WorldArc;
  /** 父弧当前是第几拍，后续弧将是 episode + 1 */
  episode: number;
  hook: string;
  place: string;
}

/** 玩家不动时，世界自己会走的那一步（给正文提示词与推进用，不写结局、不替玩家决定） */
export interface WorldAutoStep {
  arcId: string;
  title: string;
  place: string;
  /** 世界自己会走的一步：优先 autoBeat，退回 stakes 或第一条未发生的 agenda */
  beat: string;
  /** 故事本身留的、玩家可插手也可不去的口子 */
  opening?: string;
}

const STAGE_ORDER: Record<ArcStage, number> = {
  seed: 0,
  rumor: 1,
  open: 2,
  active: 3,
  resolved: 4,
  expired: 5,
};

/**
 * 玩家没动时，世界自己会走的那一步清单：
 *  - 只取未了结、已出风声的可见弧（隐藏随机事件/已起念/已了结不算）；
 *  - 取 arc.autoBeat，缺省退回 stakes 或第一条尚未发生的 agenda；
 *  - 同时标出 arc.opening（故事留的口子：玩家可以不去，不去就顺着别人发展）。
 * 只写世界自己的力，不写结局、不替玩家决定。
 */
export function worldAutoSteps(arcs: WorldArc[], round: number): WorldAutoStep[] {
  const list = Array.isArray(arcs) ? arcs : [];
  const r = Number.isFinite(Number(round)) ? Math.trunc(Number(round)) : 0;
  const out: WorldAutoStep[] = [];
  for (const arc of list) {
    if (!arc || arc.hidden) continue;
    if (arc.stage === "seed" || arc.stage === "resolved" || arc.stage === "expired") continue;
    if (r > 0 && arc.createdRound > r) continue;
    const upcoming = (arc.agenda || []).find(
      (a) => a.text && (STAGE_ORDER[a.stage] ?? 0) > (STAGE_ORDER[arc.stage] ?? 0),
    );
    const beat = (
      String(arc.autoBeat || "").trim() ||
      String(arc.stakes || "").trim() ||
      String(upcoming?.text || "").trim() ||
      String(arc.agenda?.[0]?.text || "").trim()
    );
    if (!beat) continue;
    const opening = String(arc.opening || "").trim();
    out.push({
      arcId: arc.id,
      title: arc.title,
      place: arc.place,
      beat,
      ...(opening ? { opening } : {}),
    });
  }
  return out;
}

/** 最多延续到第 4 拍（episode 0＝本源，1..4＝后续；到第 4 拍后收束，不再长新后续） */
export const MAX_SEQUEL_EPISODE = 4;

/** 在场的后续弧所指向的父弧 id（含按标题指认的情况）；这些父弧不再分叉 */
function occupiedParents(arcs: WorldArc[]): Set<string> {
  const byTitle = new Map(arcs.map((a) => [a.title, a.id]));
  const busy = new Set<string>();
  for (const a of arcs) {
    if (!a.parentArcId || a.stage === "resolved" || a.stage === "expired") continue;
    busy.add(a.parentArcId);
    const id = byTitle.get(a.parentArcId);
    if (id) busy.add(id);
  }
  return busy;
}

/**
 * 找出该长后续的弧：
 *  - 已入局/已了结/已落幕，或带着 sequelHook；
 *  - episode < 4（最多延续到第 4 拍，之后可收束，不无限膨胀）；
 *  - 当前没有以它为 parentArcId 的后续弧还在走（避免同一父弧同时分叉）。
 * 排序把「最新一拍」排在最前，让回响链顺着往下走，而不是总回到老本源。
 */
export function sequelCandidates(arcs: WorldArc[], round: number): SequelCandidate[] {
  const list = Array.isArray(arcs) ? arcs : [];
  const r = Number.isFinite(Number(round)) ? Math.trunc(Number(round)) : 0;
  const busy = occupiedParents(list);
  const out: SequelCandidate[] = [];
  for (const parent of list) {
    if (!parent || parent.createdRound > r) continue;
    const episode = parent.episode ?? 0;
    if (!Number.isFinite(episode) || episode < 0 || episode >= MAX_SEQUEL_EPISODE) continue;
    const hook = String(parent.sequelHook || "").trim();
    const settled =
      parent.stage === "active" || parent.stage === "resolved" || parent.stage === "expired";
    if (!settled && !hook) continue;
    if (busy.has(parent.id)) continue;
    out.push({ parent, episode, hook, place: parent.place });
  }
  const activity = (a: WorldArc) => Math.max(a.revRound ?? 0, a.createdRound ?? 0);
  out.sort(
    (a, b) =>
      b.episode - a.episode ||
      activity(b.parent) - activity(a.parent) ||
      a.parent.id.localeCompare(b.parent.id),
  );
  return out;
}

/** 弧数超上限时，优先挤掉 expired / resolved 里最旧的；都不存在才丢最旧的弧。 */
function capArcs(arcs: WorldArc[]): WorldArc[] {
  if (arcs.length <= MAX_ARCS) return arcs;
  const lastActivity = (a: WorldArc) => a.revRound ?? a.createdRound;
  const droppable = arcs
    .map((a, i) => ({ a, i }))
    .filter(({ a }) => a.stage === "expired" || a.stage === "resolved")
    .sort(
      (x, y) =>
        lastActivity(x.a) - lastActivity(y.a) ||
        x.a.createdRound - y.a.createdRound ||
        x.i - y.i,
    );
  const drop = new Set<number>();
  let excess = arcs.length - MAX_ARCS;
  for (const { i } of droppable) {
    if (excess <= 0) break;
    drop.add(i);
    excess -= 1;
  }
  const kept = drop.size ? arcs.filter((_, i) => !drop.has(i)) : arcs;
  return kept.length <= MAX_ARCS ? kept : kept.slice(-MAX_ARCS);
}

/**
 * 把后续弧接入弧列表：
 *  - 补 parentArcId（LLM 可填父弧标题或 id，统一归正为 id；未填则按第一条候选自动认亲）；
 *  - 补 episode（缺省＝父弧 episode + 1）；
 *  - 后续弧没有 storyLine 时，把父弧 sequelHook 记进 storyLine 前缀，留下回响；
 *  - 上限 MAX_ARCS，超了先挤掉 expired/resolved 最旧的。
 */
export function arcsWithSequel(arcs: WorldArc[], sequel: WorldArc): WorldArc[] {
  const existing = Array.isArray(arcs) ? arcs : [];
  const byId = new Map(existing.map((a) => [a.id, a]));
  const rawParent = String(sequel.parentArcId || "").trim();
  let parent: WorldArc | undefined = rawParent
    ? byId.get(rawParent) ?? existing.find((a) => a.title === rawParent)
    : undefined;
  if (!parent && !rawParent) {
    const atRound = sequel.createdRound || existing.reduce((m, a) => Math.max(m, a.createdRound || 0), 0);
    const first = sequelCandidates(existing, atRound)[0];
    if (first) parent = first.parent;
  }
  const parentArcId = parent ? parent.id : rawParent || undefined;
  const episode =
    sequel.episode !== undefined && Number.isFinite(Number(sequel.episode))
      ? Math.max(0, Math.trunc(Number(sequel.episode)))
      : (parent ? (parent.episode ?? 0) + 1 : 0);

  let storyLine = sequel.storyLine;
  const hook = parent?.sequelHook?.trim();
  if ((!storyLine || !storyLine.trim()) && hook) {
    storyLine = `${hook}；${sequel.premise || sequel.title}`.slice(0, 400);
  }
  const joined: WorldArc = {
    ...sequel,
    ...(parentArcId ? { parentArcId } : {}),
    episode,
    ...(storyLine && storyLine.trim() ? { storyLine } : {}),
  };
  if (existing.some((a) => a.id === joined.id)) return capArcs(existing);
  return capArcs([...existing, joined]);
}

const TIER_ORDER: Record<SiteEntry["tier"], number> = { outer: 0, inner: 1, core: 2 };

/**
 * 把 arc.nests 转成可叠进 places.sites[arc.place] 的 SiteEntry 列表：
 *  - 只对 under 命中已有 site 名的 nest 生效（洞中洞/塔中塔必须有宿主）；
 *  - tier 继承宿主（宿主已是 core 仍 core，用 intro/purpose 表达「更深处」）；
 *  - 去重（同名只留先出现的），仍按 outer/inner/core 排序，最多 6 条。
 */
export function nestsToSiteEntries(
  nests: ArcNest[] | undefined | null,
  sites: SiteEntry[] | undefined | null,
): SiteEntry[] {
  const list: SiteEntry[] = [];
  const byName = new Map<string, SiteEntry>();
  for (const s of Array.isArray(sites) ? sites : []) {
    if (!s || typeof s !== "object") continue;
    const name = String(s.name || "").trim();
    if (!name || byName.has(name)) continue;
    const entry: SiteEntry = { ...s, name };
    byName.set(name, entry);
    list.push(entry);
  }
  const seen = new Set(byName.keys());
  for (const n of Array.isArray(nests) ? nests : []) {
    if (!n || typeof n !== "object") continue;
    const under = String(n.under || "").trim();
    const name = String(n.name || "").trim();
    if (!under || !name || seen.has(name)) continue;
    const host = byName.get(under);
    if (!host) continue;
    seen.add(name);
    list.push({
      name,
      tier: host.tier,
      ...(n.intro ? { intro: n.intro } : {}),
      ...(n.gate ? { gate: n.gate } : {}),
      purpose: n.purpose,
    });
  }
  return list
    .map((s, i) => ({ s, i }))
    .sort((a, b) => (TIER_ORDER[a.s.tier] ?? 0) - (TIER_ORDER[b.s.tier] ?? 0) || a.i - b.i)
    .slice(0, 6)
    .map((x) => x.s);
}

/**
 * 某条弧的来源链：从本源顺着 parentArcId 走到该弧本身（含它），供展示「这事从哪来」。
 * 找不到 id 或链断了就停在能走到的最近一节；遇到环自动止步。
 */
export function chainOf(arcs: WorldArc[], arcId: string): WorldArc[] {
  const list = Array.isArray(arcs) ? arcs : [];
  const byId = new Map(list.map((a) => [a.id, a]));
  const byTitle = new Map(list.map((a) => [a.title, a]));
  let cur = byId.get(String(arcId || "").trim());
  if (!cur) return [];
  const chain: WorldArc[] = [];
  const seen = new Set<string>();
  while (cur && !seen.has(cur.id)) {
    seen.add(cur.id);
    chain.unshift(cur);
    const pid = String(cur.parentArcId || "").trim();
    cur = pid ? byId.get(pid) ?? byTitle.get(pid) : undefined;
  }
  return chain;
}
