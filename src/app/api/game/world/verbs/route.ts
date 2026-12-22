/**
 * 通用交互（v3.62.0）· 角色卡内置的「对象→动词→后果」
 *   GET  /api/game/world/verbs?sessionId=…&target=青鸾   取该对象的渐进式动词菜单
 *   POST { sessionId, target, verb, itemName? }   服务端掷骰、结算并写回 extensions.verbs
 *   v3.66.0：骰子只在服务端掷；请求体里夹带的 roll 一律无视（客户端不能「先看点数再出招」）。
 * 后果只落在 extensions.verbs（阶段/次数/信任/独处/事实）与必要的钱财上；叙事由前端 onAct 带回主引擎演。
 */
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { mergeExtensions, parseExtensions } from "@/core/game/session-extensions";
import { normalizeEconomy } from "@/core/game/economy";
import { appendEvent } from "@/core/game/world-memory";
import { findLink } from "@/core/game/world-contacts";
import { resolveTies, type ResolvedTies } from "@/core/game/interaction-context";
import { loadScene } from "@/lib/game-scene";
import {
  buildVerbMenu, resolveVerb, normalizeVerbState, applyVerbOutcome, isPrivate, VERB_STAGES, VERB_DEFS,
  depthFromFacts, trustBaseFromFacts, verbEventFor,
  type VerbContext, type VerbId, type VerbState, type TargetInfo,
} from "@/core/game/verb-core";

export const dynamic = "force-dynamic";

function num(v: unknown, d = 0): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : d;
}

function powerOf(realm: unknown): number {
  const r = String(realm || "");
  const table: Array<[RegExp, number]> = [
    [/大乘|渡劫/, 210], [/炼虚|合体/, 180], [/化神|元婴后期/, 150], [/元婴/, 120],
    [/结丹|金丹/, 90], [/筑基/, 60], [/练气|炼气/, 30],
  ];
  for (const [re, p] of table) if (re.test(r)) return p;
  return 50;
}

function giftItemsOf(items: unknown): string[] {
  if (!Array.isArray(items)) return [];
  const out: string[] = [];
  for (const it of items) {
    if (!it || typeof it !== "object") continue;
    const o = it as Record<string, unknown>;
    const name = String(o.name || "").trim();
    const qty = num(o.qty ?? o.count ?? 1, 1);
    if (!name || qty <= 0) continue;
    if (/^(灵石|银两|银两|铜钱|文钱|货币)$/.test(name)) continue;
    out.push(name);
  }
  return Array.from(new Set(out)).slice(0, 30);
}

/** 世界快照 characters[] → 按名字索引（关系栏里的「阮白的护卫」之类原话要读它）。 */
function snapshotPeople(raw: unknown): Record<string, any> {
  try {
    const snap = typeof raw === "string" ? JSON.parse(raw) : raw;
    const chars = (snap as any)?.characters;
    if (!Array.isArray(chars)) return {};
    const out: Record<string, any> = {};
    for (const c of chars) if (c && typeof c === "object" && c.name) out[String(c.name)] = c;
    return out;
  } catch { return {}; }
}

type Loaded = {
  session: any;
  ext: Record<string, any>;
  verbState: VerbState;
  me: string;
  target: string;
  ctx: VerbContext;
  giftItems: string[];
  baseTrust: number;
  latestStateId: string | null;
  /** v3.63：从已有的 links / npcEvents / relations / 人物卡关系栏收拢出的关系事实 */
  link: any;
  targetSheet: any;
  targetSnapshot: any;
  sagaRelations: any;
  events: any[];
};

async function loadCtx(sessionId: string, targetNameRaw: string): Promise<{ ok: true; data: Loaded } | { ok: false; error: string; status: number }> {
  const target = String(targetNameRaw || "").trim();
  if (!target) return { ok: false, error: "缺少 target（对谁/对什么交互）", status: 400 };
  const session = await prisma.gameSession.findUnique({
    where: { id: sessionId },
    select: {
      id: true, extensions: true, currentRound: true, sagaId: true,
      saga: { select: { characterSheets: true, playAsName: true, relations: true, sourceSnapshot: true } },
      states: { orderBy: { round: "desc" }, take: 1, select: { id: true, items: true } },
    },
  });
  if (!session) return { ok: false, error: "找不到这个会话", status: 404 };
  const ext = parseExtensions(session.extensions) as Record<string, any>;
  const sheets = ((session.saga as any)?.characterSheets || {}) as Record<string, any>;
  const me = String((session.saga as any)?.playAsName || "主角").trim() || "主角";
  const sheet = sheets[target] || {};
  const mySheet = sheets[me] || {};
  const verbState = normalizeVerbState(ext.verbs);
  const items = Array.isArray((session.states?.[0] as any)?.items) ? ((session.states?.[0] as any).items as unknown[]) : [];
  const giftItems = giftItemsOf(items);
  const priv = verbState.privateWith && verbState.privateWith === target;
  const sagaRelations = (session.saga as any)?.relations || null;
  const events: any[] = Array.isArray(ext.npcEvents) ? ext.npcEvents : [];
  const link = findLink(Array.isArray(ext.links) ? ext.links : undefined, me, target) || null;
  const targetSnapshot = snapshotPeople((session.saga as any)?.sourceSnapshot)?.[target] || null;
  const ties = resolveTies({ me, target, link: link as any, events, targetSheet: sheet, targetSnapshot, sagaRelations });
  const storedTrust = Math.round(num(verbState.trust[target], 0));
  const baseTrust = trustBaseFromFacts({ bondKind: ties.bondKind, bondStage: ties.stage, affinity: ties.affinity });
  const depth = depthFromFacts({
    bondKind: ties.bondKind, bondStage: ties.stage, affinity: ties.affinity, eventScore: ties.eventScore,
    trustStored: storedTrust, me, target, events,
  });
  // 在不在场以当前场景为准（与互动抽屉同一口径）；读不到场景时保守按在场处理。
  let isPresent = true;
  try {
    const { scene } = await loadScene(sessionId);
    if (Array.isArray(scene?.present)) isPresent = (scene.present as string[]).includes(target);
  } catch { /* 场景读不到时不改旧行为 */ }
  const targetInfo: TargetInfo = {
    id: target, name: target, kind: "npc",
    alive: !(Array.isArray(ext.deaths) && ext.deaths.includes(target)),
    present: isPresent,
    alone: !!priv,
    privatePlace: false,
    trust: Math.max(-100, Math.min(100, baseTrust + storedTrust)),
    fear: 0,
    power: powerOf(sheet.realm),
    hasItems: true,
    money: Math.max(0, Math.trunc(num(sheet.spiritStones ?? sheet.money, 0))),
    tell: String(sheet.personality || sheet.background || sheet.appearance || "她神色如常，看不出什么破绽。").replace(/\s+/g, " ").slice(0, 64),
    adult: true,
  };
  const ctx: VerbContext = {
    actor: { name: me, power: powerOf(mySheet.realm) || 40 },
    target: targetInfo,
    stage: depth.stage,
    dark: true,
    privateWith: verbState.privateWith ?? null,
    hasGift: giftItems.length > 0,
    attempts: verbState.attempts,
  };
  return {
    ok: true,
    data: {
      session, ext, verbState, me, target, ctx, giftItems, baseTrust,
      latestStateId: (session.states?.[0] as any)?.id || null,
      link, targetSheet: sheet, targetSnapshot, sagaRelations, events,
    },
  };
}

function packet(data: Loaded, verbState: VerbState, extra: Record<string, unknown> = {}) {
  const eventsNow = data.events || [];
  // 每次出包都按最新事实重算关系：POST 刚写进 npcEvents 的那件事，下一张菜单立刻认。
  const tiesNow = resolveTies({
    me: data.me, target: data.target, link: data.link, events: eventsNow,
    targetSheet: data.targetSheet, targetSnapshot: data.targetSnapshot, sagaRelations: data.sagaRelations,
  });
  const storedTrust = Math.round(num(verbState.trust[data.target], 0));
  const baseTrust = trustBaseFromFacts({ bondKind: tiesNow.bondKind, bondStage: tiesNow.stage, affinity: tiesNow.affinity });
  const trustNow = Math.max(-100, Math.min(100, baseTrust + storedTrust));
  const depth = depthFromFacts({
    bondKind: tiesNow.bondKind, bondStage: tiesNow.stage, affinity: tiesNow.affinity, eventScore: tiesNow.eventScore,
    trustStored: storedTrust, me: data.me, target: data.target, events: eventsNow,
  });
  const nextCtx: VerbContext = {
    ...data.ctx, stage: depth.stage, dark: true, privateWith: verbState.privateWith ?? null, attempts: verbState.attempts,
    target: { ...data.ctx.target, trust: trustNow, alone: verbState.privateWith === data.target },
  };
  return {
    ok: true,
    me: data.me,
    target: { id: data.target, name: data.target, power: data.ctx.target.power, trust: trustNow, money: data.ctx.target.money, tell: data.ctx.target.tell, relation: tiesNow.label, present: data.ctx.target.present !== false },
    stage: depth.stage,
    stageName: (VERB_STAGES[depth.stage - 1] || VERB_STAGES[0]).name,
    stageDesc: (VERB_STAGES[depth.stage - 1] || VERB_STAGES[0]).desc,
    /** 这一档是从哪些事实上读出来的（名分 / 来往 / 好感） */
    stageWhy: depth.why,
    relationLabel: tiesNow.label,
    attempts: verbState.attempts,
    privateWith: verbState.privateWith ?? null,
    isPrivate: isPrivate(nextCtx),
    giftItems: data.giftItems,
    menu: buildVerbMenu(nextCtx),
    recentFacts: verbState.facts.slice(-6).map((f) => f.summary),
    ...extra,
  };
}

export async function GET(req: Request) {
  const url = new URL(req.url);
  const sessionId = (url.searchParams.get("sessionId") || "").trim();
  const target = (url.searchParams.get("target") || "").trim();
  if (!sessionId) return NextResponse.json({ ok: false, error: "缺少 sessionId" }, { status: 400 });
  const loaded = await loadCtx(sessionId, target);
  if (!loaded.ok) return NextResponse.json({ ok: false, error: loaded.error }, { status: loaded.status });
  return NextResponse.json(packet(loaded.data, loaded.data.verbState));
}

export async function POST(req: Request) {
  let body: any;
  try { body = await req.json(); } catch { return NextResponse.json({ ok: false, error: "请求格式不对" }, { status: 400 }); }
  const sessionId = String(body?.sessionId || "").trim();
  if (!sessionId) return NextResponse.json({ ok: false, error: "缺少 sessionId" }, { status: 400 });
  const verb = String(body?.verb || "") as VerbId;
  if (!VERB_DEFS.some((d) => d.id === verb)) return NextResponse.json({ ok: false, error: "不认识的动词" }, { status: 400 });
  const loaded = await loadCtx(sessionId, String(body?.target || ""));
  if (!loaded.ok) return NextResponse.json({ ok: false, error: loaded.error }, { status: loaded.status });
  const data = loaded.data;
  // v3.66.0 左转：掷骰归服务端。请求里夹带的点数不再参与任何计算。
  const roll = Math.random();
  const outcome = resolveVerb({
    verb,
    ctx: data.ctx,
    roll,
    itemName: typeof body?.itemName === "string" ? body.itemName.slice(0, 60) : undefined,
    day: data.session.currentRound || 0,
  });
  const nextState = applyVerbOutcome(data.verbState, data.target, outcome);
  const patches: Record<string, unknown> = { verbs: nextState };
  // v3.63：把真发生过的来往写进已有的 npcEvents（主叙事 / bondBoard / 意愿系统本来就会读它），
  // 不另建一套朋友圈账本；appendEvent 自己按 id 去重。
  let nextEvents = data.events;
  const draft = verbEventFor({ outcome, actor: data.me, target: data.target, targetName: data.target, events: data.events });
  if (draft) {
    const grown = appendEvent(data.events as any, { ...draft, round: data.session.currentRound || 0, seed: 31 });
    if (grown.length !== data.events.length || grown !== (data.events as any)) nextEvents = grown as any[];
  }
  if (nextEvents !== data.events) patches.npcEvents = nextEvents;
  if (outcome.moneyDelta > 0) {
    const econ = normalizeEconomy(data.ext.economy, "");
    patches.economy = { ...econ, wallet: { ...econ.wallet, amount: econ.wallet.amount + outcome.moneyDelta } };
  }
  if (Object.keys(patches).length) {
    const nextExt = mergeExtensions(data.session.extensions, patches);
    await prisma.gameSession.update({ where: { id: sessionId }, data: { extensions: nextExt as any } });
  }
  data.events = nextEvents;
  // 赠予成功：把行囊里那件东西真的减一件（最新一轮的背包快照）；别的物品挪动仍交主叙事回执。
  if (verb === "gift" && outcome.status === "done" && outcome.itemMoved && data.latestStateId) {
    const rawItems = Array.isArray((data.session.states?.[0] as any)?.items) ? ((data.session.states?.[0] as any).items as any[]) : [];
    let took = false;
    const nextItems: any[] = [];
    for (const it of rawItems) {
      if (!took && it && typeof it === "object" && String(it.name || "") === outcome.itemMoved) {
        const q = Math.max(1, Math.trunc(num(it.qty ?? it.count ?? 1, 1))) - 1;
        took = true;
        if (q > 0) nextItems.push({ ...it, qty: q });
      } else nextItems.push(it);
    }
    if (took) await prisma.gameState.update({ where: { id: data.latestStateId }, data: { items: nextItems as any } });
  }
  return NextResponse.json(packet(data, nextState, { outcome }));
}
