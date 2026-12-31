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
import { stateWriter, StateWriteError } from "@/core/game/state-write";
import { currentEconomy } from "@/core/game/trade-settlement";
import { formatMoney } from "@/core/game/economy";
import {
  autoOpenMarket, tickMarket, normalizeMarketState, holdingsValueOf, marketStreetScene,
} from "@/core/game/market-ledger";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const sessionId = (new URL(req.url).searchParams.get("sessionId") || "").trim();
  if (!sessionId) return NextResponse.json({ ok: false, error: "缺少 sessionId" }, { status: 400 });
  try {
    const {result} = await stateWriter.updateSession(sessionId, ctx => {
      const econ = currentEconomy(ctx.ext.economy, ctx.items, ctx.player || "主角");
      const bits = {
        market: normalizeMarketState(ctx.ext.market),
        wallet: econ.wallet.amount, currency: econ.wallet.currency, round: ctx.round,
      };
      const market = autoOpenMarket(bits.market, sessionId);
      const ticked = tickMarket(market, {
        day: bits.round,
        wallet: bits.wallet,
        holdingsValue: holdingsValueOf(ctx.items),
        events: [],
      });
      const current = ticked.changed ? ticked.state : market;
      const view = marketStreetScene(current, {
        wallet: bits.wallet, currency: bits.currency,
        walletLine: formatMoney(bits.wallet, bits.currency), day: bits.round,
      });
      return {
        patch: current !== bits.market ? {market:current} : undefined,
        result: view,
      };
    });
    return NextResponse.json({ok:true, view:result});
  } catch (error) {
    if (error instanceof StateWriteError) {
      return NextResponse.json({ok:false,error:error.message},{status:error.status});
    }
    throw error;
  }
}
