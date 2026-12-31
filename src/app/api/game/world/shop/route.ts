/**
 * 行商店铺（v3.49.0 P6）· /api/game/world/shop
 *   GET  ?sessionId=…                         → 店铺列表 + 每店本章想进货 10 件 + 可典当估值
 *   POST { sessionId, action, shopId?, … }
 *     action:
 *       openShop     { name, owner, share? }                    开一间行商店铺（首个免费）
 *       incoming     { shopId, chapter? }                       本期 10 件想进货的候选
 *       buyIncoming  { shopId, incoming:{name,kind,cost}, qty? } 花钱进货进库房
 *       setPrice     { shopId, name, price }                    定价
 *       putOnShelf   { shopId, name, qty? }                     上架（货架 15 个货位）
 *       takeOffShelf { shopId, name, qty? }                     下架回库
 *       refund       { shopId, name }                           退掉（回收 30% 成本进钱包）
 *       arrivals     { shopId, round? }                         每轮到店 5 件
 *       discount     { shopId, factor:0.1|0.8, chapter? }       店长特惠气运（全店一折/八折，12 章）
 *       sell         { shopId, name, qty? }                     卖出一件货（按定价与有效特惠结算，主角入账 playerShare）
 * 钱包在 extensions.economy.wallet；店铺在 extensions.economy.shops。交易按最新行装和账本结算。
 */
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { parseExtensions } from "@/core/game/session-extensions";
import { currentEconomy, tradeRequest } from "@/core/game/trade-settlement";
import { applyMoneyChanges, type EconomyState } from "@/core/game/economy";
import {
  buyIncoming, chapterIncoming, createShop, grantDiscount, putOnShelf, refundItem, roundArrivals, sellToCustomer, setPrice, takeOffShelf,
  type ShopIncoming, type ShopState,
} from "@/core/game/shop-core";

export const dynamic = "force-dynamic";

async function load(sessionId: string) {
  const session = await prisma.gameSession.findUnique({ where: { id: sessionId }, select: { id: true, extensions: true, currentRound: true, states: { orderBy: {round: "desc"}, take: 1, select: {items:true} }, saga: { select: { playAsName: true } } } });
  if (!session) return null;
  const ext = parseExtensions(session.extensions);
  const items = session.states?.[0]?.items;
  const econ = currentEconomy(ext.economy, Array.isArray(items) ? items as any[] : [], session.saga?.playAsName || "主角");
  return { session, ext, econ };
}

function chapterOf(econ: EconomyState, round: number): number {
  const anyShop = Object.values(econ.shops || {})[0];
  return anyShop ? Math.max(anyShop.chapterOpened, Math.ceil(round / 3)) : Math.ceil(round / 3);
}

export async function GET(req: Request) {
  const sessionId = (new URL(req.url).searchParams.get("sessionId") || "").trim();
  if (!sessionId) return NextResponse.json({ ok: false, error: "缺少 sessionId" }, { status: 400 });
  const loaded = await load(sessionId);
  if (!loaded) return NextResponse.json({ ok: false, error: "找不到这个会话" }, { status: 404 });
  const { session, econ } = loaded;
  const chapter = chapterOf(econ, session.currentRound);
  const shops = Object.values(econ.shops || {}).map((shop) => ({
    ...shop,
    incoming: chapterIncoming(shop, chapter),
    chapter,
  }));
  return NextResponse.json({ ok: true, round: session.currentRound, chapter, wallet: econ.wallet, shops });
}

export async function POST(req: Request) {
  let body: any;
  try { body = await req.json(); } catch { return NextResponse.json({ ok: false, error: "请求格式不对" }, { status: 400 }); }
  const sessionId = String(body?.sessionId || "").trim();
  if (!sessionId) return NextResponse.json({ ok: false, error: "缺少 sessionId" }, { status: 400 });
  return tradeRequest("shop", body).settle(({round,player}, before) =>
    settleShop(body, before, round, player || "主角"));
}

function settleShop(body: Record<string, unknown>, before: EconomyState, round: number, meName: string) {
  let econ: EconomyState = before;
  const shops: Record<string, ShopState> = { ...(before.shops || {}) };
  const action = String(body?.action || "");
  const chapter = chapterOf(before, round);
  const shopId = String(body?.shopId || "");
  const qty = Number(body.qty ?? 1);
  if (!Number.isSafeInteger(qty) || qty <= 0) {
    return NextResponse.json({ok:false, error:"货物数量必须是正整数。"}, {status:400});
  }
  const getShop = () => Object.hasOwn(shops, shopId) ? shops[shopId] : undefined;
  let msg = "";

  if (action === "openShop") {
    const name = String(body?.name || "").trim().slice(0, 30) || "无名行商小店";
    const owner = String(body?.owner || "主角").trim().slice(0, 30) || "主角";
    const id = `shop_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    // v3.49.1：自任店长（店主就是主角本人）默认全拿（share 1）；给相识之人开的店默认玩家抽三成（0.3）
    const share = typeof body?.share === "number" && Number.isFinite(body.share)
      ? Math.min(1, Math.max(0, body.share))
      : owner === meName || owner === "主角" ? 1 : 0.3;
    shops[id] = createShop({ id, name, owner, chapter, share });
    msg = `开了一家「${name}」`;
  } else if (action === "incoming") {
    const shop = getShop();
    if (!shop) return NextResponse.json({ ok: false, error: "找不到这间店" }, { status: 404 });
    return NextResponse.json({ ok: true, shopId, incoming: chapterIncoming(shop, chapter) });
  } else if (action === "buyIncoming") {
    const shop = getShop();
    const incoming = body?.incoming as ShopIncoming;
    if (!shop || !incoming || !incoming.name) return NextResponse.json({ ok: false, error: "缺少店铺或货物" }, { status: 400 });
    const cost = Number(incoming.cost) * qty;
    if (!Number.isSafeInteger(Number(incoming.cost)) || !Number.isSafeInteger(cost) || cost <= 0) {
      return NextResponse.json({ok:false, error:"请核对进价。"}, {status:400});
    }
    const paid = applyMoneyChanges(econ.wallet, [{ who: "主角", delta: -cost, reason: `进货 ${incoming.name} ×${qty}` }]);
    if (paid.rejected.length) return NextResponse.json({ ok: false, error: `钱不够：${incoming.name}×${qty} 要 ${cost}，你只有 ${econ.wallet.amount}` }, { status: 400 });
    const res = buyIncoming(shop, { name: String(incoming.name).slice(0, 30), kind: String(incoming.kind || "杂货").slice(0, 20), cost: Number(incoming.cost) }, qty);
    if (!res.ok) return NextResponse.json({ ok: false, error: res.reason || "进货失败" }, { status: 400 });
    shops[shopId] = res.shop;
    econ = { ...econ, wallet: paid.next };
    msg = `进了一批「${incoming.name}」×${qty}，花去 ${cost}`;
  } else if (action === "setPrice") {
    const shop = getShop();
    if (!shop) return NextResponse.json({ ok: false, error: "找不到这间店" }, { status: 404 });
    shops[shopId] = setPrice(shop, String(body?.name || ""), Math.trunc(Number(body?.price) || 0));
    msg = "已改价";
  } else if (action === "putOnShelf" || action === "takeOffShelf") {
    const shop = getShop();
    if (!shop) return NextResponse.json({ ok: false, error: "找不到这间店" }, { status: 404 });
    const fn = action === "putOnShelf" ? putOnShelf : takeOffShelf;
    const res = fn(shop, String(body?.name || ""), qty);
    if (!res.ok) return NextResponse.json({ ok: false, error: res.reason || "操作失败" }, { status: 400 });
    shops[shopId] = res.shop;
    msg = action === "putOnShelf" ? `上架「${body?.name}」` : `下架「${body?.name}」`;
  } else if (action === "refund") {
    const shop = getShop();
    if (!shop) return NextResponse.json({ ok: false, error: "找不到这间店" }, { status: 404 });
    const res = refundItem(shop, String(body?.name || ""));
    if (!res.ok) return NextResponse.json({ ok: false, error: "退不掉：店里没有这件货" }, { status: 400 });
    shops[shopId] = res.shop;
    if (res.refund > 0) {
      const paid = applyMoneyChanges(econ.wallet, [{ who: "主角", delta: res.refund, reason: `退掉 ${body?.name}` }]);
      if (paid.rejected.length) return NextResponse.json({ ok:false, error:paid.rejected[0].why }, { status:400 });
      econ = { ...econ, wallet: paid.next };
    }
    msg = `退掉「${body?.name}」，回收 ${res.refund}`;
  } else if (action === "arrivals") {
    const shop = getShop();
    if (!shop) return NextResponse.json({ ok: false, error: "找不到这间店" }, { status: 404 });
    const res = roundArrivals(shop, Math.max(1, Math.trunc(Number(body?.round) || round || 1)));
    shops[shopId] = res.shop;
    msg = res.arrived.length ? `新到 ${res.arrived.map((g) => g.name).join("、")}` : "这一轮到店没有新货";
  } else if (action === "discount") {
    const shop = getShop();
    const factor = Number(body?.factor);
    if (!shop || (factor !== 0.1 && factor !== 0.8)) return NextResponse.json({ ok: false, error: "特惠只能是 0.1（全店一折）或 0.8（八折）" }, { status: 400 });
    shops[shopId] = grantDiscount(shop, factor as 0.1 | 0.8, chapter);
    msg = factor === 0.1 ? "店长给了全店一折特惠（持续 12 章）" : "店长给了全店八折特惠（持续 12 章）";
  } else if (action === "sell") {
    const shop = getShop();
    if (!shop) return NextResponse.json({ ok: false, error: "找不到这间店" }, { status: 404 });
    const name = String(body?.name || "").trim().slice(0, 30);
    const res = sellToCustomer(shop, name, qty, chapter);
    if (!res.ok) return NextResponse.json({ ok: false, error: "卖不出去：货架上没有这么多货" }, { status: 400 });
    shops[shopId] = res.shop;
    const credited = Math.max(0, Math.round(Number(res.playerShare) || 0));
    if (credited > 0) {
      const paid = applyMoneyChanges(econ.wallet, [{ who: "主角", delta: credited, reason: `售出 ${name} ×${qty}` }]);
      if (paid.rejected.length) return NextResponse.json({ ok:false, error:paid.rejected[0].why }, { status:400 });
      econ = { ...econ, wallet: paid.next };
    }
    msg = `卖出一份「${name}」：营收 ${Math.round(Number(res.revenue) || 0)}，你进账 ${credited}${shop.discount ? `（${shop.discount.factor === 0.1 ? "一折" : "八折"}特惠生效中）` : ""}`;
  } else {
    return NextResponse.json({ ok: false, error: "不认识的动作" }, { status: 400 });
  }

  const nextEcon: EconomyState = { ...econ, shops: Object.keys(shops).length ? shops : undefined };
  return {
    economy: nextEcon,
    reply: { ok: true, msg, wallet: econ.wallet, shops: Object.values(shops), chapter },
  };
}
