import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { formatMoney, normalizeEconomy, type EconomyState } from "./economy";
import { stateWriter, StateWriteError, type SessionCtx } from "./state-write";
import type { GameExtensions } from "./session-extensions";
import type { GameItem } from "./types";
import { adjustCurrencyItem, migrateLegacyEconomyToItems, mirrorWalletFromItems, syncWalletToCurrencyItem } from "./unified-inventory";

export type Trade = {
  economy: EconomyState;
  events?: GameExtensions["npcEvents"];
  delivery?: GameItem;
  gift?: { target:string; amount:number; sheet:Record<string, unknown> };
  reply: Record<string, unknown>;
};

export function currentEconomy(raw: unknown, items: GameItem[], player: string, world = "") {
  const economy = normalizeEconomy(raw, world);
  const { currency, amount } = economy.wallet;
  const bag = migrateLegacyEconomyToItems({
    items, meName: player, currencyName: currency, legacyWalletAmount: amount,
  });
  economy.wallet = mirrorWalletFromItems(bag.items, player, currency);
  return economy;
}

export function tradeRequest(source: "shop" | "merchant" | "gift", body: Record<string, unknown>) {
  const id = String(body.requestId ?? "").trim();
  const fields = Object.keys(body).sort().map(key => [key, body[key]]);
  const signature = createHash("sha256").update(JSON.stringify([source, fields])).digest("hex");

  function replay(ext: Pick<GameExtensions, "tradeReceipts">, economy: EconomyState) {
    if (!id) return;
    if (id.length > 128) return NextResponse.json({ok:false,error:"单号过长"}, {status:400});
    const prior = ext.tradeReceipts?.find(row => row.id === id);
    if (!prior) return;
    if (prior.signature !== signature) {
      return NextResponse.json({ok:false,error:"单号已用，请重新核对货单。"}, {status:409});
    }
    return NextResponse.json({
      ...prior.reply, ok:true, replayed:true, wallet:economy.wallet,
      ...(source === "gift" ? {walletLine:formatMoney(economy.wallet.amount, economy.wallet.currency)} : {}),
      ...(source === "shop" ? {shops:Object.values(economy.shops || {})} : {}),
    });
  }

  async function settle(
    decide: (ctx: SessionCtx, economy: EconomyState) => Trade | NextResponse,
    world = "",
    sagaVersion?: Date,
  ) {
    try {
      const { result } = await stateWriter.updateSession<NextResponse>(String(body.sessionId || "").trim(), ctx => {
        const player = ctx.player || "主角";
        const economy = currentEconomy(ctx.ext.economy, ctx.items, player, world);
        const saved = replay(ctx.ext, economy);
        if (saved) return {result:saved};
        if (ctx.status && ctx.status !== "active") {
          throw new StateWriteError("本章已收束，无法继续交易。", 409);
        }
        if (sagaVersion && ctx.sagaVersion?.getTime() !== sagaVersion.getTime()) {
          throw new StateWriteError("人物已有变化，请重新核对。", 409);
        }
        const trade = decide(ctx, economy);
        if (trade instanceof NextResponse) return {result:trade};

        const { wallet } = trade.economy;
        if ((trade.delivery || trade.gift) && !ctx.stateId) throw new StateWriteError("行装尚未备好，请稍后再买。",409);
        const stateWrites = [];
        if (ctx.stateId && (trade.delivery || wallet.amount !== economy.wallet.amount)) {
          let items = syncWalletToCurrencyItem(ctx.items, player, wallet.currency, wallet.amount, ctx.round);
          if (trade.gift) {
            const {target, amount, sheet} = trade.gift;
            const migrated = migrateLegacyEconomyToItems({
              items, meName:player, currencyName:wallet.currency, sheets:{[target]:sheet}, round:ctx.round,
            });
            const credit = adjustCurrencyItem(migrated.items, target, wallet.currency, amount, ctx.round);
            if (!credit.ok) throw new StateWriteError(credit.error || "赠银未能交付");
            items = credit.items;
          }
          if (trade.delivery) items.push(trade.delivery);
          stateWrites.push({id:ctx.stateId,items});
        }
        const patch: Partial<GameExtensions> = {economy:trade.economy, npcEvents:trade.events};
        // 同一轮的第二笔及后续交易必须保留第一笔之前的账。
        const history: NonNullable<GameExtensions["worldHistory"]> = {...ctx.ext.worldHistory};
        const prior = history[ctx.round] || {};
        const beforeIds = new Set((ctx.ext.npcEvents || []).map((event:{id:string}) => event.id));
        const added = trade.events?.filter(event => !beforeIds.has(event.id)).map(event => event.id) || [];
        history[ctx.round] = {
          ...prior,
          economyBefore: prior.economyBefore === undefined ? economy : prior.economyBefore,
          tradeEvents: [...(prior.tradeEvents || []), ...added],
        };
        patch.worldHistory = history;
        if (id) {
          // 不保存整个店铺或背包，重放时返回最新余额和原成交凭据。
          const reply = Object.fromEntries(Object.entries(trade.reply).filter(([key]) =>
            !["shop", "shops", "wallet", "walletLine"].includes(key)));
          patch.tradeReceipts = [...(ctx.ext.tradeReceipts || []), {id,signature,reply,round:ctx.round}].slice(-64);
        }
        return {patch,stateWrites,result:NextResponse.json(trade.reply)};
      });
      return result;
    } catch (error) {
      if (error instanceof StateWriteError) {
        return NextResponse.json({ok:false,error:error.message},{status:error.status});
      }
      throw error;
    }
  }
  return {replay,settle};
}
