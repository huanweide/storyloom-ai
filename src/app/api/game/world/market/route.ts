/**
 * 市道（v3.62.0）· 灵石物价与暗处财富检测的会话接口
 *   GET  /api/game/world/market?sessionId=…
 *   POST { sessionId, action: "start" | "tick", preset?, day?, events?[] }
 * 只写 extensions.market；余额仍归 extensions.economy.wallet，互不覆盖。
 */
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { mergeExtensions, parseExtensions } from "@/core/game/session-extensions";
import { normalizeEconomy, formatMoney } from "@/core/game/economy";
import {
  MARKET_PRESETS, createMarketState, startMarket, tickMarket, normalizeMarketState,
  buildingNotice, priceLadderRows, monthlyWage, dailyWage, wageIndex, rollItemQuality, WAGE_BASES,
  OPENING_PURSE, holdingsValueOf, type MarketPreset, type MarketState,
} from "@/core/game/market-ledger";

export const dynamic = "force-dynamic";

type WorldBits = { wallet: number; currency: string; round: number; holdingsValue: number; market: MarketState };

async function loadBits(sessionId: string) {
  const session = await prisma.gameSession.findUnique({
    where: { id: sessionId },
    select: {
      id: true, extensions: true, currentRound: true, sagaId: true,
      saga: { select: { sourceSnapshot: true } },
      states: { orderBy: { round: "desc" }, take: 1, select: { items: true } },
    },
  });
  if (!session) return null;
  const ext = parseExtensions(session.extensions) as Record<string, any>;
  const econ = normalizeEconomy(ext.economy, String((session.saga as any)?.sourceSnapshot || ""));
  const holdingsValue = holdingsValueOf((session.states?.[0] as any)?.items);
  const market = normalizeMarketState(ext.market);
  return { session, ext, econ, bits: { wallet: econ.wallet.amount, currency: econ.wallet.currency || "灵石", round: session.currentRound || 0, holdingsValue, market } as WorldBits };
}

function viewOf(bits: WorldBits, notes: string[] = []) {
  const m = bits.market;
  const preset = MARKET_PRESETS[m.preset] || MARKET_PRESETS.normal;
  const warmth = m.level >= 3 ? "滚烫" : m.level === 2 ? "偏热" : m.level === 1 ? "微热" : "平和";
  return {
    started: m.started,
    preset: m.preset,
    presetLabel: preset.label,
    H: m.H,
    round: bits.round,
    wallet: bits.wallet,
    currency: bits.currency,
    walletLine: formatMoney(bits.wallet, bits.currency),
    holdingsValue: bits.holdingsValue,
    wageIndex: wageIndex(m),
    warmth,
    qualityHint: `${rollItemQuality(m, 0.25).toFixed(2)}–${rollItemQuality(m, 0.75).toFixed(2)}`,
    wages: WAGE_BASES.map((w) => ({ ...w, monthly: monthlyWage(w.monthly, m), daily: dailyWage(w.monthly, m) })),
    bulletin: notes.length ? notes : m.bulletin,
    notice: buildingNotice(m.preset),
    ladder: priceLadderRows(),
    presets: (Object.keys(MARKET_PRESETS) as MarketPreset[]).map((id) => ({ id, ...MARKET_PRESETS[id] })),
    openingPurse: OPENING_PURSE,
    lastTickDay: m.lastTickDay,
  };
}

export async function GET(req: Request) {
  const sessionId = (new URL(req.url).searchParams.get("sessionId") || "").trim();
  if (!sessionId) return NextResponse.json({ ok: false, error: "缺少 sessionId" }, { status: 400 });
  const data = await loadBits(sessionId);
  if (!data) return NextResponse.json({ ok: false, error: "找不到这个会话" }, { status: 404 });
  return NextResponse.json({ ok: true, view: viewOf(data.bits) });
}

export async function POST(req: Request) {
  let body: any;
  try { body = await req.json(); } catch { return NextResponse.json({ ok: false, error: "请求格式不对" }, { status: 400 }); }
  const sessionId = String(body?.sessionId || "").trim();
  if (!sessionId) return NextResponse.json({ ok: false, error: "缺少 sessionId" }, { status: 400 });
  const data = await loadBits(sessionId);
  if (!data) return NextResponse.json({ ok: false, error: "找不到这个会话" }, { status: 404 });
  const { session, ext } = data;
  const bits = data.bits;
  const action = String(body?.action || "");
  let notes: string[] = [];

  if (action === "start") {
    if (bits.market.started) return NextResponse.json({ ok: false, error: "已经开市——年景一经选定不可更改。", view: viewOf(bits) }, { status: 409 });
    const preset = (String(body?.preset || "normal") as MarketPreset);
    if (!(preset in MARKET_PRESETS)) return NextResponse.json({ ok: false, error: "不认识的年景" }, { status: 400 });
    const next = startMarket(createMarketState(preset), preset);
    notes = next.bulletin;
    bits.market = next;
    const nextExt = mergeExtensions(session.extensions, { market: next });
    await prisma.gameSession.update({ where: { id: sessionId }, data: { extensions: nextExt as any } });
    return NextResponse.json({ ok: true, view: viewOf(bits, notes) });
  }

  if (action === "tick") {
    if (!bits.market.started) return NextResponse.json({ ok: false, error: "还没开市——先在开场选年景。" }, { status: 409 });
    const day = Number.isFinite(Number(body?.day)) ? Math.trunc(Number(body.day)) : bits.round;
    const events = Array.isArray(body?.events) ? body.events.map(String).slice(0, 4) : [];
    const res = tickMarket(bits.market, { day, wallet: bits.wallet, holdingsValue: bits.holdingsValue, events });
    notes = res.notes;
    bits.market = res.state;
    if (res.changed) {
      const nextExt = mergeExtensions(session.extensions, { market: res.state });
      await prisma.gameSession.update({ where: { id: sessionId }, data: { extensions: nextExt as any } });
    }
    return NextResponse.json({ ok: true, changed: res.changed, view: viewOf(bits, notes) });
  }

  return NextResponse.json({ ok: false, error: "不认识的动作（start / tick）" }, { status: 400 });
}
