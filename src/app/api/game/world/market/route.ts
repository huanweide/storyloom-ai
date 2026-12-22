/**
 * 坊市街面（v3.66.0 · 左转）
 *   GET /api/game/world/market?sessionId=…
 *
 * 只有一只「看街」的手：GET 返回玩家看得见的东西——摊货的明码实价、招工短笺、街口闲话。
 * 年景、行情 H、工钱指数、成色系数、市面温度全留在服务端：
 *   - 未开市：按会话种子在幕后定下年景（autoOpenMarket），不询问玩家；
 *   - 每次读街：服务端用当前回合当作日子跑一次 tickMarket（满旬按世道事件变 H，财富暴涨则悄悄升温）；
 *   - 没有 POST：玩家不能选年景、不能改行情、不能按「盘点」按钮、不能递事件进去。
 * 只写 extensions.market；余额仍归 extensions.economy.wallet，互不覆盖。
 */
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { mergeExtensions, parseExtensions } from "@/core/game/session-extensions";
import { normalizeEconomy, formatMoney } from "@/core/game/economy";
import {
  autoOpenMarket, tickMarket, normalizeMarketState, holdingsValueOf, marketStreetScene,
  type MarketState,
} from "@/core/game/market-ledger";

export const dynamic = "force-dynamic";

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
  return {
    session, ext, econ,
    bits: {
      wallet: econ.wallet.amount,
      currency: econ.wallet.currency || "灵石",
      round: session.currentRound || 0,
      holdingsValue,
      market,
    } as { wallet: number; currency: string; round: number; holdingsValue: number; market: MarketState },
  };
}

export async function GET(req: Request) {
  const sessionId = (new URL(req.url).searchParams.get("sessionId") || "").trim();
  if (!sessionId) return NextResponse.json({ ok: false, error: "缺少 sessionId" }, { status: 400 });
  const data = await loadBits(sessionId);
  if (!data) return NextResponse.json({ ok: false, error: "找不到这个会话" }, { status: 404 });
  const { session, bits } = data;

  // 幕后：第一次看街时由种子定下年景；此后沿用存档里的，不因请求参数改变。
  const opened = autoOpenMarket(bits.market, sessionId);
  let market = opened;
  let changed = opened !== bits.market;

  // 幕后：把当前回合当作日子推进市面（每旬起伏 + 财富暴涨时的温度调整）。
  const ticked = tickMarket(market, {
    day: bits.round,
    wallet: bits.wallet,
    holdingsValue: bits.holdingsValue,
    events: [],
  });
  if (ticked.changed) {
    market = ticked.state;
    changed = true;
  }
  if (changed) {
    const nextExt = mergeExtensions(session.extensions, { market });
    await prisma.gameSession.update({ where: { id: sessionId }, data: { extensions: nextExt as any } });
  }

  // 明面：只给玩家街面可感知的东西，不给任何幕后系数。
  const view = marketStreetScene(market, {
    wallet: bits.wallet,
    currency: bits.currency,
    walletLine: formatMoney(bits.wallet, bits.currency),
    day: bits.round,
  });
  return NextResponse.json({ ok: true, view });
}
