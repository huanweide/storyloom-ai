/**
 * 通用交互（v3.62.0）· 角色卡内置的「对象→动词→后果」
 *   GET  /api/game/world/verbs?sessionId=…&target=青鸾   取该对象的渐进式动词菜单
 *   POST { sessionId, target, verb, itemName?, roll? }   确定性结算并写回 extensions.verbs
 * 后果只落在 extensions.verbs（阶段/次数/信任/独处/事实）与必要的钱财上；叙事由前端 onAct 带回主引擎演。
 */
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { mergeExtensions, parseExtensions } from "@/core/game/session-extensions";
import { normalizeEconomy } from "@/core/game/economy";
import {
  buildVerbMenu, resolveVerb, normalizeVerbState, applyVerbOutcome, isPrivate, VERB_STAGES, VERB_DEFS,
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
};

async function loadCtx(sessionId: string, targetNameRaw: string): Promise<{ ok: true; data: Loaded } | { ok: false; error: string; status: number }> {
  const target = String(targetNameRaw || "").trim();
  if (!target) return { ok: false, error: "缺少 target（对谁/对什么交互）", status: 400 };
  const session = await prisma.gameSession.findUnique({
    where: { id: sessionId },
    select: {
      id: true, extensions: true, currentRound: true, sagaId: true,
      saga: { select: { characterSheets: true, playAsName: true, relations: true } },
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
  const baseTrust = Math.round(num((session.saga as any)?.relations?.[target]?.level, 0) * 2);
  const targetInfo: TargetInfo = {
    id: target, name: target, kind: "npc",
    alive: !(Array.isArray(ext.deaths) && ext.deaths.includes(target)),
    present: true,
    alone: !!priv,
    privatePlace: false,
    trust: Math.max(-100, Math.min(100, baseTrust + Math.round(num(verbState.trust[target], 0)))),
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
    stage: verbState.stage,
    privateWith: verbState.privateWith ?? null,
    hasGift: giftItems.length > 0,
    attempts: verbState.attempts,
  };
  return { ok: true, data: { session, ext, verbState, me, target, ctx, giftItems, baseTrust, latestStateId: (session.states?.[0] as any)?.id || null } };
}

function packet(data: Loaded, verbState: VerbState, extra: Record<string, unknown> = {}) {
  const trustNow = Math.max(-100, Math.min(100, data.baseTrust + Math.round(num(verbState.trust[data.target], 0))));
  const nextCtx: VerbContext = { ...data.ctx, stage: verbState.stage, privateWith: verbState.privateWith ?? null, attempts: verbState.attempts, target: { ...data.ctx.target, trust: trustNow, alone: verbState.privateWith === data.target } };
  return {
    ok: true,
    me: data.me,
    target: { id: data.target, name: data.target, power: data.ctx.target.power, trust: nextCtx.target.trust, money: data.ctx.target.money, tell: data.ctx.target.tell },
    stage: verbState.stage,
    stageName: (VERB_STAGES[verbState.stage - 1] || VERB_STAGES[0]).name,
    stageDesc: (VERB_STAGES[verbState.stage - 1] || VERB_STAGES[0]).desc,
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
  const roll = Number.isFinite(Number(body?.roll)) ? Number(body.roll) : Math.random();
  const outcome = resolveVerb({
    verb,
    ctx: data.ctx,
    roll,
    itemName: typeof body?.itemName === "string" ? body.itemName.slice(0, 60) : undefined,
    day: data.session.currentRound || 0,
  });
  const nextState = applyVerbOutcome(data.verbState, data.target, outcome);
  const patches: Record<string, unknown> = { verbs: nextState };
  if (outcome.moneyDelta > 0) {
    const econ = normalizeEconomy(data.ext.economy, "");
    patches.economy = { ...econ, wallet: { ...econ.wallet, amount: econ.wallet.amount + outcome.moneyDelta } };
  }
  if (Object.keys(patches).length) {
    const nextExt = mergeExtensions(data.session.extensions, patches);
    await prisma.gameSession.update({ where: { id: sessionId }, data: { extensions: nextExt as any } });
  }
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
