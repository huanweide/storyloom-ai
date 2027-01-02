/**
 * /api/game/world/black-market —— 黑市开店经营 & 城镇全品类衣铺统一 API
 *
 * 所有资金流动 100% 走统一物品栏 currency 物品（readCurrencyAmount / adjustCurrencyItem），
 * 并同步镜像写回 extensions.economy.wallet 保证老接口零崩溃。
 */
import { forbiddenOrder, reportCourtGear, shouldReportCourtGear } from "@/core/game/palace-law";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { parseExtensions } from "@/core/game/session-extensions";
import { stateWriter } from "@/core/game/state-write";
import { normalizeEconomy } from "@/core/game/economy";
import {
  CLOTH_SHOP_CATALOG,
  ECONOMY_FORMULAS,
  advanceInTransitOrders,
  estimateSaleChance,
  evaluateNpcPitch,
  generateSupplierBatch,
  normalizeBlackMarketShop,
  recommendClothGoods,
  rollClothShopStock,
  settleConsignmentRound,
  type BlackRarity,
  type EconomyFormulaId,
} from "@/core/game/black-market-shop";
import {
  adjustCurrencyItem,
  migrateLegacyEconomyToItems,
  mirrorWalletFromItems,
  readCurrencyAmount,
} from "@/core/game/unified-inventory";
import type { GameItem } from "@/core/game/types";
import { cityRelicById, isCityRelic, transferCityRelic } from "@/core/game/city-relic";

export const dynamic = "force-dynamic";

async function loadCtx(sessionId: string) {
  const session = await prisma.gameSession.findUnique({
    where: { id: sessionId },
    select: {
      id: true,
      sagaId: true,
      currentRound: true,
      extensions: true,
      saga: { select: { playAsName: true, sourceSnapshot: true, characterSheets: true } },
      states: { orderBy: { round: "desc" }, take: 1, select: { id: true, items: true } },
    },
  });
  if (!session) return null;
  const ext = parseExtensions(session.extensions) as Record<string, any>;
  const me = String(session.saga?.playAsName || "主角").trim() || "主角";
  const econ = normalizeEconomy(ext.economy, String(session.saga?.sourceSnapshot || ""));
  const curName = econ.wallet.currency || "灵石";
  const latestState = session.states?.[0] || null;
  const rawItems = Array.isArray(latestState?.items) ? (latestState!.items as unknown as GameItem[]) : [];
  const sheets = (session.saga?.characterSheets || {}) as Record<string, any>;
  const mig = migrateLegacyEconomyToItems({
    items: rawItems.map(it => isCityRelic(it) && ["主角", "自己", "我"].includes(it.owner || "主角")
      ? { ...it, owner: me } : it),
    meName: me,
    currencyName: curName,
    legacyWalletAmount: econ.wallet.amount,
    sheets,
    round: session.currentRound || 0,
    seedMissingNpc: true,
  });
  const shop = normalizeBlackMarketShop(ext.blackMarketShop);
  return { session, ext, me, econ, curName, latestState, items: mig.items, migrated: mig.migrated, sheets, shop };
}

export async function GET(req: Request) {
  const sessionId = String(new URL(req.url).searchParams.get("sessionId") || "").trim();
  if (!sessionId) return NextResponse.json({ ok: false, error: "缺少 sessionId" }, { status: 400 });
  const ctx = await loadCtx(sessionId);
  if (!ctx) return NextResponse.json({ ok: false, error: "找不到会话" }, { status: 404 });

  const balance = readCurrencyAmount(ctx.items, ctx.me, ctx.curName);
  const myItems = ctx.items.filter((i) => (i.owner || "主角") === ctx.me && !i.captiveId && i.category !== "currency" && !("manuscript" in i) && !i.manorTitle && i.name !== "裴宅地契" && !String(i.source||"").startsWith("托运/") && i.quantity > 0);
  const clothGoods = rollClothShopStock(ctx.session.currentRound || 1);

  return NextResponse.json({
    ok: true,
    me: ctx.me,
    round: ctx.session.currentRound || 1,
    currency: ctx.curName,
    balance,
    formulas: ECONOMY_FORMULAS,
    shop: ctx.shop,
    shelfFeedback: ctx.shop.shelf.map((s) => ({
      id: s.id,
      ...estimateSaleChance(s.askPrice, s.marketValue, ctx.shop.reputation),
    })),
    myItems,
    clothGoods,
    npcs: Object.keys(ctx.sheets).filter((n) => n !== ctx.me && !ctx.sheets[n]?.battleCaptive).slice(0, 30),
  });
}

export async function POST(req: Request) {
  try {
    const body = await req.json().catch(() => null);
    const sessionId = String(body?.sessionId || "").trim();
    const action = String(body?.action || "").trim();
    if (!sessionId || !action) return NextResponse.json({ ok: false, error: "缺少 sessionId 或 action" }, { status: 400 });

    const ctx = await loadCtx(sessionId);
    if (!ctx) return NextResponse.json({ ok: false, error: "找不到会话" }, { status: 404 });

    let nextItems = [...ctx.items];
    let nextShop = { ...ctx.shop };
    let nextJustice: unknown = undefined;
    const round = ctx.session.currentRound || 1;
    let msg = "";
    let extra: Record<string, unknown> = {};

    const saveAll = async () => {
      const mirrored = mirrorWalletFromItems(nextItems, ctx.me, ctx.curName);
      // 寄售与原袋一次提交。队列等待期间如已成交，不用旧快照覆盖后续物品。
      await stateWriter.updateSession(sessionId, (sCtx) => {
        const prior = Array.isArray(ctx.latestState?.items) ? ctx.latestState.items : [];
        if (!sCtx.stateId || sCtx.stateId !== ctx.latestState?.id ||
            JSON.stringify(sCtx.items) !== JSON.stringify(prior) ||
            JSON.stringify(normalizeBlackMarketShop(sCtx.ext.blackMarketShop)) !== JSON.stringify(ctx.shop)) {
          throw Error("货架或背包已变化，请刷新后再办理");
        }
        return {
          stateWrites: [{ id: sCtx.stateId, items: nextItems }],
          patch: {
            blackMarketShop: nextShop,
            ...(nextJustice ? { justice: nextJustice } : {}),
            economy: { ...normalizeEconomy(sCtx.ext.economy, ""), wallet: mirrored },
          },
        };
      });
    };

    if (["sellCloth","listShelf","pitchNpc"].includes(action) && nextItems.some(i=>i.captiveId && i.name===String(body?.name||"").trim() && i.owner===ctx.me))
      return NextResponse.json({ok:false,error:"请带本人到黑门暗铺或牙行交割。"}, {status:409});
    if(["sellCloth","listShelf","pitchNpc"].includes(action) && nextItems.some(i=>i.craft && i.name===String(body?.name||"").trim() && i.owner===ctx.me))
      return NextResponse.json({ok:false,error:"工坊物请在锻造坊或制衣坊按编号转手，以免错拿同名物。"}, {status:409});
    if (action === "generateBatch") {
      const intent = String(body?.intent || "");
      const formula: EconomyFormulaId = body?.formula === "conservative" ? "conservative" : nextShop.formula;
      const balance = readCurrencyAmount(nextItems, ctx.me, ctx.curName);
      const batch = generateSupplierBatch({
        intent,
        round,
        priceScale: ctx.econ.priceScale,
        playerCash: balance,
        formula,
        seed: Date.now(),
      });
      nextShop = { ...nextShop, formula, candidates: batch };
      msg = `已按意向生成 ${batch.length} 批货源，请挑选下单（延迟 1–3 轮到货）`;
      await saveAll();
    } else if (action === "orderBatch") {
      const id = String(body?.candidateId || "");
      const cand = nextShop.candidates.find((c) => c.id === id);
      if (!cand) return NextResponse.json({ ok: false, error: "未找到该批货源" }, { status: 404 });
      const pay = adjustCurrencyItem(nextItems, ctx.me, ctx.curName, -cand.quotedCost, round);
      if (!pay.ok) return NextResponse.json({ ok: false, error: pay.error || "资金不足" }, { status: 400 });
      nextItems = pay.items;
      const arriveRound = round + Math.max(1, cand.delayRounds || 1);
      nextShop = {
        ...nextShop,
        totalSpent: nextShop.totalSpent + cand.quotedCost,
        candidates: nextShop.candidates.filter((c) => c.id !== id),
        inTransit: [
          ...nextShop.inTransit,
          { orderId: `ord_${Date.now()}`, item: cand, orderedRound: round, arriveRound, paidAmount: cand.quotedCost },
        ],
      };
      msg = `已下单「${cand.name}」×${cand.qty}，实付 ${cand.quotedCost} ${ctx.curName}，预计第 ${arriveRound} 轮送达背包`;
      await saveAll();
    } else if (action === "listShelf") {
      const itemName = String(body?.name || "").trim();
      const askPrice = Math.max(1, Math.round(Number(body?.askPrice) || 0));
      const qty = Math.max(1, Math.round(Number(body?.qty) || 1));
      const idx = nextItems.findIndex(
        (i) => (i.owner || "主角") === ctx.me && i.name === itemName && !i.captiveId && i.category !== "currency" && !("manuscript" in i) && !i.manorTitle && i.name !== "裴宅地契" && !String(i.source||"").startsWith("托运/") && i.quantity >= qty,
      );
      if (idx < 0) return NextResponse.json({ ok: false, error: "背包中该物品数量不足" }, { status: 400 });
      const src = nextItems[idx];
      const listingId = `sh_${Date.now()}_${nextShop.shelf.length}`;
      const left = src.quantity - qty;
      if (isCityRelic(src)) {
        if (qty !== 1 || !transferCityRelic(nextItems, src.cityRelic.id, ctx.me, "黑市寄售·" + listingId, round))
          return NextResponse.json({ ok: false, error: "这件旧物已不在手上" }, { status: 409 });
        cityRelicById(nextItems, src.cityRelic.id)!.hidden = true;
      } else if (left <= 0) nextItems.splice(idx, 1);
      else nextItems[idx] = { ...src, quantity: left };
      const mv = Math.max(20, Math.round(Number(src.price) || askPrice));
      nextShop = {
        ...nextShop,
        shelf: [
          ...nextShop.shelf,
          {
            id: listingId,
            ...(isCityRelic(src) ? { cityRelicId: src.cityRelic.id } : {}),
            name: src.name,
            category: (["clothing", "tool", "goods", "consumable"].includes(src.category) ? src.category : "goods") as any,
            rarity: "fine" as BlackRarity,
            askPrice,
            marketValue: mv,
            qty,
            listedRound: round,
            appeal: src.category === "tool" ? 78 : src.category === "clothing" ? 72 : 62,
            note: src.description,
          },
        ],
      };
      const fb = estimateSaleChance(askPrice, mv, nextShop.reputation);
      msg = `已将「${itemName}」×${qty} 摆上黑市货架，售价 ${askPrice} ${ctx.curName}（${fb.label}）`;
      await saveAll();
    } else if (action === "unlistShelf") {
      const sid = String(body?.shelfId || "");
      const sIdx = nextShop.shelf.findIndex((s) => s.id === sid);
      if (sIdx < 0) return NextResponse.json({ ok: false, error: "货架上没有这件货" }, { status: 404 });
      const listing = nextShop.shelf[sIdx];
      nextShop = { ...nextShop, shelf: nextShop.shelf.filter((s) => s.id !== sid) };
      const existIdx = nextItems.findIndex((i) => (i.owner || "主角") === ctx.me && i.name === listing.name);
      if (listing.cityRelicId) {
        if (!transferCityRelic(nextItems, listing.cityRelicId, "黑市寄售·" + sid, ctx.me, round))
          return NextResponse.json({ ok: false, error: "原物已不在货架，无法重复领回" }, { status: 409 });
      } else if (existIdx >= 0) nextItems[existIdx] = { ...nextItems[existIdx], quantity: nextItems[existIdx].quantity + listing.qty };
      else {
        nextItems.push({
          name: listing.name,
          quantity: listing.qty,
          category: listing.category,
          owner: ctx.me,
          source: "黑市下架回收",
          acquiredRound: round,
          price: listing.marketValue,
          description: listing.note,
        });
      }
      msg = `已撤下「${listing.name}」×${listing.qty}，放回统一物品栏`;
      await saveAll();
    } else if (action === "advanceRound") {
      const targetRound = Math.max(round, Number(nextShop.lastSettledRound || 0) + 1);
      const arrRes = advanceInTransitOrders({ shop: nextShop, items: nextItems, owner: ctx.me, currentRound: targetRound });
      nextShop = arrRes.shop;
      nextItems = arrRes.items;
      const saleRes = settleConsignmentRound({ shop: nextShop, currentRound: targetRound });
      for (const rec of saleRes.receipts) {
        if (!rec.cityRelicId) continue;
        // 匿名买客按本次成交区分，不能把同称谓的路人误当成同一位旧主。
        if (!transferCityRelic(nextItems, rec.cityRelicId, "黑市寄售·" + rec.shelfId, rec.buyerType + "·" + rec.id, targetRound))
          return NextResponse.json({ ok: false, error: "寄售原物状态已变化，未结算" }, { status: 409 });
        cityRelicById(nextItems, rec.cityRelicId)!.hidden = true;
      }
      nextShop = saleRes.shop;
      if (saleRes.revenue > 0) {
        const pay = adjustCurrencyItem(nextItems, ctx.me, ctx.curName, saleRes.revenue, targetRound);
        nextItems = pay.items;
      }
      msg = `推进结算完毕：到货 ${arrRes.arrived.length} 批，成交 ${saleRes.receipts.length} 笔，入账 ${saleRes.revenue} ${ctx.curName}`;
      extra = { arrived: arrRes.arrived, receipts: saleRes.receipts, revenue: saleRes.revenue };
      await saveAll();
    } else if (action === "pitchNpc") {
      const npc = String(body?.npc || "").trim();
      const itemName = String(body?.name || "").trim();
      const askPrice = Math.max(1, Math.round(Number(body?.askPrice) || 0));
      const pitchText = String(body?.pitchText || "");
      const idx = nextItems.findIndex((i) => (i.owner || "主角") === ctx.me && i.name === itemName && !i.captiveId && i.category !== "currency" && !("manuscript" in i) && !i.manorTitle && i.name !== "裴宅地契" && !String(i.source||"").startsWith("托运/") && i.quantity > 0);
      if (idx < 0) return NextResponse.json({ ok: false, error: "背包中没有这件货" }, { status: 400 });
      const it = nextItems[idx];
      const courtItem = Boolean(it.craft?.id?.startsWith("wf:court:") || forbiddenOrder(it.name));
      const sh = ctx.sheets[npc] || {};
      if (sh.battleCaptive) return NextResponse.json({ok:false,error:"被俘之人不能应市。"}, {status:409});
      if (isCityRelic(it) && (!Object.hasOwn(ctx.sheets, npc) || npc === ctx.me || sh.dead || sh.alive === false || sh.relationState?.dead))
        return NextResponse.json({ ok: false, error: "找不到可接手的买家" }, { status: 400 });
      const persona = `${sh.title || ""} ${sh.role || ""} ${sh.personality || ""}`;
      const trust = Number(sh.relationState?.axes?.trust) || 10;
      const verdict = evaluateNpcPitch({
        itemName: it.name,
        category: it.category,
        askPrice,
        marketValue: Number(it.price) || Math.max(40, askPrice),
        npcPersona: persona,
        trust,
        pitchText,
      });
      if (verdict.decision === "buy") {
        // 检查并扣减 NPC 货币物品（若够）
        const npcPay = adjustCurrencyItem(nextItems, npc, ctx.curName, -askPrice, round);
        if (!npcPay.ok) {
          msg = `${npc}有意买下「${it.name}」，但随身${ctx.curName}不足（需 ${askPrice}）`;
          extra = { verdict: { decision: "refuse", reason: msg } };
        } else {
          nextItems = npcPay.items;
          const meGain = adjustCurrencyItem(nextItems, ctx.me, ctx.curName, askPrice, round);
          nextItems = meGain.items;
          if (isCityRelic(it)) {
            if (!transferCityRelic(nextItems, it.cityRelic.id, ctx.me, npc, round))
              return NextResponse.json({ ok: false, error: "原物无法交割，未收款" }, { status: 409 });
          } else {
            const left = it.quantity - 1;
            if (left <= 0) nextItems = nextItems.filter((x) => !((x.owner || "主角") === ctx.me && x.name === it.name && !("manuscript" in x)));
            else {
              const pIdx = nextItems.findIndex((x) => (x.owner || "主角") === ctx.me && x.name === it.name);
              if (pIdx >= 0) nextItems[pIdx] = { ...nextItems[pIdx], quantity: left };
            }
            nextItems.push({ name: it.name, quantity: 1, category: it.category, owner: npc, source: `购自${ctx.me}`, acquiredRound: round, price: it.price, description: it.description });
          }
          msg = `兜售成功！${npc}付了 ${askPrice} ${ctx.curName}买走「${it.name}」`;
          if (courtItem && shouldReportCourtGear(sh)) {
            nextJustice = reportCourtGear(ctx.ext.justice, { me: ctx.me, witness: npc, itemName: it.name, itemId: it.craft?.id, action: "私售宫服", round });
            msg += `；但${npc}收下后转头向官府举报了你（宫禁重罪立案）`;
          }
          extra = { verdict };
          await saveAll();
        }
      } else {
        msg = `${npc}：${verdict.reason}`;
        if (courtItem && shouldReportCourtGear(sh)) {
          nextJustice = reportCourtGear(ctx.ext.justice, { me: ctx.me, witness: npc, itemName: it.name, itemId: it.craft?.id, action: "兜售宫服", round });
          msg += `；${npc}转身向官府举报了你（宫禁重罪立案）`;
          await saveAll();
        }
        extra = { verdict };
      }
    } else if (action === "buyCloth") {
      const gid = String(body?.goodId || "");
      const good = CLOTH_SHOP_CATALOG.find((g) => g.id === gid);
      if (!good) return NextResponse.json({ ok: false, error: "衣铺没有这件货" }, { status: 404 });
      const pay = adjustCurrencyItem(nextItems, ctx.me, ctx.curName, -good.price, round);
      if (!pay.ok) return NextResponse.json({ ok: false, error: pay.error || "资金不足" }, { status: 400 });
      nextItems = pay.items;
      const existIdx = nextItems.findIndex((i) => (i.owner || "主角") === ctx.me && i.name === good.name);
      if (existIdx >= 0) nextItems[existIdx] = { ...nextItems[existIdx], quantity: nextItems[existIdx].quantity + 1 };
      else {
        nextItems.push({
          name: good.name,
          quantity: 1,
          category: good.subCategory === "器具" ? "tool" : "clothing",
          owner: ctx.me,
          source: "霓裳阁购入",
          acquiredRound: round,
          price: good.price,
          description: `${good.subCategory} · ${good.note}`,
        });
      }
      msg = `已购入「${good.name}」（实付 ${good.price} ${ctx.curName}），已放入统一物品栏`;
      await saveAll();
    } else if (action === "clothRecommend") {
      const pref = String(body?.pref || "");
      extra = { clothGoods: recommendClothGoods(pref) };
      msg = `已根据偏好「${pref || "全品类"}」精选 ${recommendClothGoods(pref).length} 件推荐货品`;
    } else if (action === "sellCloth") {
      const itemName = String(body?.name || "").trim();
      const idx = nextItems.findIndex((i) => (i.owner || "主角") === ctx.me && i.name === itemName && !i.captiveId && i.category !== "currency" && !("manuscript" in i) && !i.manorTitle && i.name !== "裴宅地契" && !String(i.source||"").startsWith("托运/") && i.quantity > 0);
      if (idx < 0) return NextResponse.json({ ok: false, error: "背包里没有这件衣物" }, { status: 400 });
      const it = nextItems[idx];
      const courtSale = Boolean(it.craft?.id?.startsWith("wf:court:") || forbiddenOrder(it.name));
      const payout = Math.max(10, Math.round((Number(it.price) || 80) * 0.6));
      const left = it.quantity - 1;
      if (isCityRelic(it)) {
        if (!transferCityRelic(nextItems, it.cityRelic.id, ctx.me, "霓裳阁·收购", round))
          return NextResponse.json({ok:false,error:"原物已不在手上，未结算"}, {status:409});
      } else if (left <= 0) nextItems.splice(idx, 1);
      else nextItems[idx] = { ...it, quantity: left };
      const gain = adjustCurrencyItem(nextItems, ctx.me, ctx.curName, payout, round);
      nextItems = gain.items;
      msg = `已将「${itemName}」售予霓裳阁，实收 ${payout} ${ctx.curName}`;
      if (courtSale && shouldReportCourtGear(ctx.sheets["锦娘"])) {
        nextJustice = reportCourtGear(ctx.ext.justice, { me: ctx.me, witness: "锦娘", itemName: it.name, itemId: it.craft?.id, action: "私售宫服", round });
        msg += "；但掌柜收下后向官府举报了你（宫禁重罪立案）";
      }
      await saveAll();
    } else {
      return NextResponse.json({ ok: false, error: `不支持的 action: ${action}` }, { status: 400 });
    }

    return NextResponse.json({
      ok: true,
      msg,
      currency: ctx.curName,
      balance: readCurrencyAmount(nextItems, ctx.me, ctx.curName),
      shop: nextShop,
      myItems: nextItems.filter((i) => (i.owner || "主角") === ctx.me && !i.captiveId && i.category !== "currency" && !("manuscript" in i) && !i.manorTitle && i.name !== "裴宅地契" && !String(i.source||"").startsWith("托运/") && i.quantity > 0),
      ...extra,
    });
  } catch (e: any) {
    return NextResponse.json({ ok: false, error: e?.message || "黑市经营请求失败" }, { status: 500 });
  }
}
