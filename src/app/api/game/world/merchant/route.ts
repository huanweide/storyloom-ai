/**
 * 行商街 API（v3.61.0）
 *
 * GET  ?sessionId=…                         → 街上的铺子（每位 NPC 掌柜一间，货价余货按轮次与物价现算）
 * POST { sessionId, action, shopId, … }
 *      action = "talk"   → 与掌柜搭句话（按身份/交情/旧事/性子回你一两句，记一条往来）
 *      action = "haggle" → 讲价（一轮一次；成了整间铺子让到下一轮，没成不伤和气）
 *      action = "buy"    → { name, qty? } 买一件/几件（钱只走 applyMoneyChanges；记 trade）
 *
 * 这一层不碰旧的「行商店铺」（玩家自己开店那套）；两条线各管各的账，只在 MoneyPanel 里做邻居。
 */
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { completeText } from "@/core/llm/game-client";
import { currentEconomy, tradeRequest, type Trade } from "@/core/game/trade-settlement";
import { parseExtensions, type GameExtensions } from "@/core/game/session-extensions";
import { appendEvent } from "@/core/game/world-memory";
import { applyMoneyChanges, type EconomyState, type MerchantBook, type MerchantShopMemory } from "@/core/game/economy";
import { playerRelationships } from "@/core/game/bond-stage";
import { findLink } from "@/core/game/world-contacts";
import { resolveTies, buildNpcKnowledge, type ResolvedTies } from "@/core/game/interaction-context";
import {
  buildMerchantStreet,
  buildMerchantShop,
  merchantDiscountWord,
  haggleVerdict,
  parseMerchantReaction,
  buildMerchantPrompt,
  stockMerchantBuy,
  stockMerchantHaggle,
  stockMerchantTalk,
  MERCHANT_MAX_SHOPS,
  type MerchantCandidate,
  type MerchantShopView,
  type MerchantReaction,
  type HaggleVerdict,
} from "@/core/game/merchant";

type Rec = Record<string, any>;

export const dynamic = "force-dynamic";

function snapshotPeople(raw: unknown): Record<string, Rec> {
  let obj: any = raw;
  if (typeof raw === "string") {
    try { obj = JSON.parse(raw); } catch { obj = null; }
  }
  const out: Record<string, Rec> = {};
  const arr = Array.isArray(obj?.characters) ? obj.characters : [];
  for (const c of arr) {
    const name = String(c?.name || "").trim();
    if (name) out[name] = c as Rec;
  }
  return out;
}

function worldTextOf(raw: unknown): string {
  if (typeof raw === "string") return raw;
  try { return JSON.stringify(raw ?? ""); } catch { return ""; }
}

async function loadContext(sessionId: string) {
  const id = String(sessionId || "").trim();
  if (!id) return null;
  const session = await prisma.gameSession.findUnique({
    where: { id },
    select: {
      id: true,
      extensions: true,
      currentRound: true,
      states: { orderBy: { round:"desc" }, take:1, select:{items:true} },
      sagaId: true,
      saga: { select: { updatedAt:true, playAsName: true, characterSheets: true, sourceSnapshot: true, relations: true } },
    },
  });
  if (!session) return null;
  const saga = session.saga;
  const ext = parseExtensions(session.extensions);
  const items = session.states?.[0]?.items;
  const econ = currentEconomy(ext.economy, Array.isArray(items) ? items as any[] : [],
    saga?.playAsName || "主角", worldTextOf(saga?.sourceSnapshot));
  return contextFor(saga || {}, ext, econ, session.currentRound);
}

function contextFor(saga: Rec, ext: Pick<GameExtensions, "tradeReceipts" | "npcEvents" | "links">, econ: EconomyState, currentRound: number) {
  const sheets = ((saga.characterSheets && typeof saga.characterSheets === "object" ? saga.characterSheets : {}) as Record<string, Rec>);
  const snaps = snapshotPeople(saga.sourceSnapshot);
  const me = String(saga.playAsName || "").trim() || "主角";
  const round = Math.max(1, Math.trunc(Number(currentRound)) || 1);
  const events = (Array.isArray(ext.npcEvents) ? ext.npcEvents : []) as Rec[];
  const rows = (() => {
    try { return playerRelationships({ playerName: me, links: ext.links, events: ext.npcEvents } as never) as Rec[]; }
    catch { return [] as Rec[]; }
  })();

  const names: string[] = [];
  const seen = new Set<string>();
  for (const k of Object.keys(sheets)) {
    const n = String(k || "").trim();
    if (!n || n === me || seen.has(n)) continue;
    seen.add(n); names.push(n);
  }
  for (const r of rows) {
    const n = String(r?.name || "").trim();
    if (!n || n === me || seen.has(n)) continue;
    seen.add(n); names.push(n);
  }

  const candidates: MerchantCandidate[] = [];
  const tiesByKeeper = new Map<string, ResolvedTies>();
  const candidateByKeeper = new Map<string, MerchantCandidate>();
  for (const name of names) {
    const targetSheet = sheets[name] || {};
    const targetSnapshot = snaps[name] || null;
    const link = findLink(ext.links, me, name) as Rec | null | undefined;
    const row = rows.find((r) => r?.name === name) as Rec | undefined;
    let ties: ResolvedTies;
    try {
      ties = resolveTies({
        me, target: name,
        link: link || null,
        row,
        events: events as never,
        targetSheet: targetSheet as Rec,
        targetSnapshot: targetSnapshot as Rec | null,
        sagaRelations: (saga.relations || null) as Rec | null,
      });
    } catch {
      ties = { bondKind: null, bondSource: "none", stage: null, score: 0, eventScore: 0, affinity: 0, affinityReason: "", notes: [], label: "相识" } as unknown as ResolvedTies;
    }
    tiesByKeeper.set(name, ties);
    const title = [targetSheet.title, targetSheet.role, targetSnapshot?.title, targetSnapshot?.identity]
      .map((x) => String(x ?? "").trim()).find((x) => x.length > 0) || "";
    const known = ties.label && ties.label !== "未识";
    const candidate: MerchantCandidate = {
      name, title,
      label: known ? ties.label : "相识",
      score: known ? ties.score : 0,
      affinity: known ? ties.affinity : 0,
    };
    candidates.push(candidate);
    candidateByKeeper.set(name, candidate);
  }

  const book: MerchantBook = econ.merchant && typeof econ.merchant === "object" ? econ.merchant : { shops: {} };
  const shops = buildMerchantStreet(candidates, book, round, econ.priceScale);
  return { ext, saga, sheets, snaps, econ, me, round, events, tiesByKeeper, candidateByKeeper, book, shops };
}

type Ctx = NonNullable<Awaited<ReturnType<typeof loadContext>>>;

function knowledgeFor(ctx: Ctx, keeper: string) {
  const ties = ctx.tiesByKeeper.get(keeper) || ({ label: "相识", bondKind: null, score: 0, affinity: 0, notes: [] } as unknown as ResolvedTies);
  try {
    return buildNpcKnowledge({
      me: ctx.me, target: keeper,
      meSheet: ctx.sheets[ctx.me] as Rec | undefined,
      targetSheet: (ctx.sheets[keeper] || {}) as Rec,
      meSnapshot: ctx.snaps[ctx.me] || null,
      targetSnapshot: ctx.snaps[keeper] || null,
      ties,
      events: ctx.events as never,
    });
  } catch {
    return { personaLine: "", playerLine: "", relationNote: "", historyLine: "", stranger: false };
  }
}

function goodsLineOf(shop: MerchantShopView, currency: string): string {
  return shop.goods.map((g) => `${g.name}（${g.kind}，每${g.unit}${g.price}${currency}${g.listPrice ? `，原价${g.listPrice}${currency}` : ""}，余${g.stock}${g.unit}）${g.note}`).join("；");
}

function memoryLineOf(shop: MerchantShopView, mem: MerchantShopMemory, currency: string): string {
  const talks = Math.max(0, Math.trunc(Number(mem.talks) || 0));
  const bought = Math.max(0, Math.trunc(Number(mem.boughtTotal) || 0));
  const spent = Math.max(0, Math.trunc(Number(mem.spentTotal) || 0));
  const bits = [`此前搭过 ${talks} 回话`, `买过 ${bought} 件`, `花过 ${spent} ${currency}`];
  if (shop.regular) bits.push("已是常来照顾的熟客");
  else if (bought > 0) bits.push("有过一回买卖");
  else if (talks > 0) bits.push("聊过几句，还不算熟客");
  else bits.push("头一回来敲这扇门");
  return bits.join("；") + "。";
}

interface PromptArgs {
  mode: "talk" | "haggle" | "buy";
  shop: MerchantShopView;
  mem: MerchantShopMemory;
  factLine: string;
  dealLine?: string;
  currency: string;
}

async function actorReact(ctx: Ctx, args: PromptArgs): Promise<MerchantReaction | null> {
  const { shop, mem } = args;
  try {
    const k = knowledgeFor(ctx, shop.keeper);
    const prompt = buildMerchantPrompt({
      mode: args.mode,
      me: ctx.me,
      keeper: shop.keeper,
      shopName: shop.shopName,
      themeLabel: shop.themeLabel,
      tagline: shop.tagline,
      personaLine: k.personaLine,
      playerLine: k.playerLine,
      relationNote: k.relationNote,
      historyLine: k.historyLine,
      stranger: k.stranger,
      goodsLine: goodsLineOf(shop, args.currency),
      memoryLine: memoryLineOf(shop, mem, args.currency),
      dealLine: args.dealLine || "",
      factLine: args.factLine,
    });
    const raw = await completeText(prompt.system, prompt.user, { temperature: 0.88, maxTokens: 220, json: true }).catch(() => "");
    return parseMerchantReaction(raw);
  } catch {
    return null;
  }
}

function viewFor(ctx: Ctx, keeper: string, mem: MerchantShopMemory): MerchantShopView {
  const cand = ctx.candidateByKeeper.get(keeper) || { name: keeper, label: "相识" };
  return buildMerchantShop(cand, mem, ctx.round, ctx.econ.priceScale);
}

function economyWith(ctx: Ctx, keeper: string, mem: MerchantShopMemory, wallet: EconomyState["wallet"]): EconomyState {
  const nextEcon: EconomyState = {
    ...ctx.econ,
    wallet,
    merchant: { shops: { ...(ctx.book.shops || {}), [keeper]: mem } },
  };
  return nextEcon;
}

export async function GET(req: Request) {
  try {
    const url = new URL(req.url);
    const ctx = await loadContext(url.searchParams.get("sessionId") || "");
    if (!ctx) return NextResponse.json({ ok: false, error: "找不到这个存档" }, { status: 404 });
    return NextResponse.json({
      ok: true,
      me: ctx.me,
      round: ctx.round,
      wallet: ctx.econ.wallet,
      currency: ctx.econ.wallet.currency || "灵石",
      priceScale: ctx.econ.priceScale,
      maxShops: MERCHANT_MAX_SHOPS,
      shops: ctx.shops,
    });
  } catch (e) {
    return NextResponse.json({ ok: false, error: `行商街没开张：${String((e as Error)?.message || e).slice(0, 120)}` }, { status: 500 });
  }
}

export async function POST(req: Request) {
  let body: Rec = {};
  try { body = (await req.json()) as Rec; } catch { return NextResponse.json({ ok: false, error: "请求格式不对" }, { status: 400 }); }
  const action = String(body.action || "").trim();
  if (!["talk", "haggle", "buy"].includes(action)) {
    return NextResponse.json({ ok: false, error: "行商街上只有三件事：搭话、讲价、买货。" }, { status: 400 });
  }
  try {
    const ctx = await loadContext(String(body.sessionId || ""));
    if (!ctx) return NextResponse.json({ ok: false, error: "找不到这个存档" }, { status: 404 });
    const trade = tradeRequest("merchant", body);
    const saved = trade.replay(ctx.ext, ctx.econ);
    if (saved) return saved;
    const quote = planDeal(ctx, body);
    if (quote instanceof NextResponse) return quote;
    // 台词可以慢。轮到本单再核价、验库存，不能用等回复前的钱包成交。
    const reaction = await actorReact(ctx, quote.prompt);
    return await trade.settle((current, economy) => {
      if (ctx.me !== current.player || ctx.round !== Math.max(1, current.round)) {
        return NextResponse.json({ok:false,error:"时过境迁，请重新看货。"}, {status:409});
      }
      const fresh = contextFor(ctx.saga, current.ext, economy, current.round);
      const deal = planDeal(fresh, body, reaction);
      if (deal instanceof NextResponse) return deal;
      if (deal.total !== quote.total || deal.reply.factor !== quote.reply.factor ||
          deal.reply.granted !== quote.reply.granted || deal.prompt.currency !== quote.prompt.currency) {
        return NextResponse.json({ok:false,error:"柜上行情有变，请重新核价。"}, {status:409});
      }
      return deal;
    }, worldTextOf(ctx.saga.sourceSnapshot), ctx.saga.updatedAt);
  } catch (e) {
    return NextResponse.json({ ok: false, error: `掌柜一时没接上话：${String((e as Error)?.message || e).slice(0, 160)}` }, { status: 500 });
  }
}

function goodCategory(kind: string) {
  if (kind === "药材" || kind === "干粮") return "consumable";
  if (kind === "兵刃" || kind === "饰品") return "equipment";
  return "other";
}

function planDeal(ctx: Ctx, body: Rec, response?: MerchantReaction | null): (Trade & {prompt: PromptArgs; total?: number}) | NextResponse {
  const action = String(body.action).trim();
  const key = String(body.shopId ?? body.keeper ?? "").trim();
  const shop = ctx.shops.find((s) => s.id === key || s.keeper === key);
  if (!key || !shop) return NextResponse.json({ ok: false, error: "这条街上没有这位掌柜的铺子。" }, { status: 404 });
  const keeper = shop.keeper;
  const cur = ctx.econ.wallet.currency || "灵石";
  const oldMem: MerchantShopMemory = ctx.book.shops?.[keeper] || {};
  const mem: MerchantShopMemory = { ...oldMem };

  if (action === "talk") {
    const nextTalks = Math.max(0, Math.trunc(Number(mem.talks) || 0)) + 1;
    const factLine = `顾客${ctx.me}走到柜台前，主动同你搭话。你此刻正守在自己的铺子里。请自然接话：可以回应对方的来意、说说自己的生意或近况，也可以带出你们之间的一件旧事或你此刻的一点心思；不要只干巴巴回一句「欢迎光临」，也不要替对方把话说完。`;
    const prompt: PromptArgs = {
      mode: "talk", shop, mem, currency: cur, factLine,
      dealLine: shop.deal ? `你此前已应下${merchantDiscountWord(shop.deal.factor)}的价，这一轮还没过完。` : "",
    };
    const reaction = response || stockMerchantTalk(shop);
    const nextMem: MerchantShopMemory = { ...mem, talks: nextTalks, lastTalkRound: ctx.round, lastLine: reaction.npcSay.slice(0, 220) };
    const nextEvents = appendEvent(ctx.events as never, {
      line: `${ctx.me}在「${shop.shopName}」同掌柜${keeper}搭了话。`,
      kind: "talk", who: [ctx.me, keeper], round: ctx.round,
      weight: mem.lastTalkRound === ctx.round ? "minor" : "notable",
      seed: nextTalks * 131 + ctx.round,
      knownBy: [ctx.me, keeper],
    } as never);
    const updated = viewFor(ctx, keeper, nextMem);
    const nextEcon = economyWith(ctx, keeper, nextMem, ctx.econ.wallet);
    return {
      prompt, economy: nextEcon, events: nextEvents,
      reply: {
        ok: true, action: "talk", reaction, shop: updated,
        wallet: ctx.econ.wallet, round: ctx.round, msg: `你同${keeper}搭了句话。`,
      },
    };
  }

  if (action === "haggle") {
    if (mem.lastHaggleRound === ctx.round) {
      const reaction: MerchantReaction = {
        npcSay: "「方才已经让过价了——一轮只应一次，再磨下去，我可要涨回去了。」",
        npcBody: `${keeper}笑着摆了摆手，把账本往怀里收了收。`,
        mood: "笑而不让",
      };
      return NextResponse.json({ ok: true, action: "haggle", outcome: "already", reaction, shop, wallet: ctx.econ.wallet, round: ctx.round, msg: "这一轮已经同掌柜讲过价了，下回再来。" });
    }
    const ties = ctx.tiesByKeeper.get(keeper);
    const verdict: HaggleVerdict = haggleVerdict({
      keeper, round: ctx.round,
      score: ties?.score || 0, affinity: ties?.affinity || 0,
      talks: mem.talks || 0, boughtTotal: mem.boughtTotal || 0,
    });
    const word = merchantDiscountWord(verdict.factor);
    const factLine = verdict.granted
      ? verdict.tier === "big"
        ? `顾客${ctx.me}笑着同你讲了价。你被说得动了心，又看在彼此的交情上，答应把整间铺子的货按${word}卖，一直到下一轮结束。钱还没付，但折扣已成定局，不能反悔；你嘴上可以嫌自己亏了、叮嘱对方别声张。`
        : `顾客${ctx.me}笑着同你讲了价。你被磨得没法，答应把整间铺子的货按${word}卖（抹个零头），一直到下一轮结束。钱还没付，但折扣已成定局，不能反悔；你嘴上可以仍嫌利薄。`
      : `顾客${ctx.me}笑着同你讲了价。你没有答应让价——铺子里的标价一分不让。请按你的性子与彼此的交情说明为何不肯松口（小本利薄，或觉得还没熟到那个份上），可以带点打趣或把话头推回来，但不许答应折扣、不许说「给你便宜」之类的话。`;
    const prompt: PromptArgs = {
      mode: "haggle", shop, mem, currency: cur, factLine,
      dealLine: shop.deal ? `之前已应下的${merchantDiscountWord(shop.deal.factor)}仍在生效。` : "",
    };
    const reaction = response || stockMerchantHaggle(shop, verdict);
    let nextDeal = mem.deal || null;
    if (verdict.granted) {
      const existingActive = mem.deal && mem.deal.untilRound >= ctx.round ? mem.deal : null;
      nextDeal = existingActive && Number(existingActive.factor) <= verdict.factor ? existingActive : { factor: verdict.factor, untilRound: ctx.round + 1 };
    }
    const nextMem: MerchantShopMemory = { ...mem, lastHaggleRound: ctx.round, deal: nextDeal, lastLine: reaction.npcSay.slice(0, 220) };
    const updated = viewFor(ctx, keeper, nextMem);
    return { prompt, economy:economyWith(ctx, keeper, nextMem, ctx.econ.wallet), reply:{
      ok: true, action: "haggle",
      outcome: verdict.tier === "no" ? "no" : verdict.tier === "big" ? "big" : "small",
      granted: verdict.granted, factor: verdict.factor, reaction, shop: updated, wallet: ctx.econ.wallet, round: ctx.round,
      msg: verdict.granted
        ? `掌柜应下了${word}的价——这间铺子的货，到下一轮结束前都按这个价。`
        : "掌柜没松口。买卖不成仁义在——下回混熟了再试，或是多来照顾几回。",
    } };
  }

  // buy
  const wanted = String(body.name ?? body.item ?? "").trim();
  const good = shop.goods.find((g) => g.name === wanted);
  if (!good) return NextResponse.json({ ok: false, error: "柜上没有这件货。", shop, wallet: ctx.econ.wallet }, { status: 400 });
  const qty = Number(body.qty ?? 1);
  if (!Number.isSafeInteger(qty) || qty < 1 || qty > 99) {
    return NextResponse.json({ok:false, error:"请核对购买数量。"}, {status:400});
  }
  if (good.stock <= 0) return NextResponse.json({ ok: false, error: `「${good.name}」今日已经售罄，下一轮补货再来。`, shop, wallet: ctx.econ.wallet }, { status: 400 });
  if (qty > good.stock) return NextResponse.json({ ok: false, error: `「${good.name}」今日只剩 ${good.stock}${good.unit}了。`, shop, wallet: ctx.econ.wallet }, { status: 400 });
  const total = good.price * qty;
  if (ctx.econ.wallet.amount < total) {
    return NextResponse.json({ ok: false, error: `钱不够——「${good.name}」${qty}${good.unit}要 ${total} ${cur}，钱囊里只有 ${ctx.econ.wallet.amount} ${cur}。`, shop, wallet: ctx.econ.wallet }, { status: 400 });
  }
  const paid = applyMoneyChanges(ctx.econ.wallet, [{ who: "主角", delta: -total, reason: `在「${shop.shopName}」买${good.name}×${qty}` }]);
  if (paid.rejected.length) {
    return NextResponse.json({ ok: false, error: paid.rejected[0]?.why || "钱不够。", shop, wallet: ctx.econ.wallet }, { status: 400 });
  }
  const roundItemsPrev = mem.roundBought && mem.roundBought.round === ctx.round ? { ...(mem.roundBought.items || {}) } : {};
  const nextRoundItems = { ...roundItemsPrev, [good.name]: Math.max(0, Math.trunc(Number(roundItemsPrev[good.name]) || 0)) + qty };
  const nextBoughtTotal = Math.max(0, Math.trunc(Number(mem.boughtTotal) || 0)) + qty;
  const nextSpentTotal = Math.max(0, Math.trunc(Number(mem.spentTotal) || 0)) + total;
  const dryMem: MerchantShopMemory = { ...mem, roundBought: { round: ctx.round, items: nextRoundItems }, boughtTotal: nextBoughtTotal, spentTotal: nextSpentTotal };
  const preview = viewFor(ctx, keeper, dryMem);
  const unit = good.unit || "件";
  const factLine = `你方才卖给${ctx.me}「${good.name}」${qty}${unit}，收下 ${total} ${cur}${good.listPrice ? `（原价每${unit} ${good.listPrice} ${cur}，是照你应下的折扣算的）` : ""}。钱已付清，货已交到对方手里。${preview.regular ? "对方已是一位常来照顾的熟客。" : "对方还是个需要慢慢熟络的客人。"} 请演出收钱交货这一刻的话与神态。`;
  const prompt: PromptArgs = {
    mode: "buy", shop: preview, mem: dryMem, currency: cur, factLine,
    dealLine: preview.deal ? `你已应下${merchantDiscountWord(preview.deal.factor)}的价，这一轮还没过完。` : "",
  };
  const reaction = response || stockMerchantBuy(preview, good.name, qty, total, cur);
  const nextMem: MerchantShopMemory = { ...dryMem, lastLine: reaction.npcSay.slice(0, 220) };
  const updated = viewFor(ctx, keeper, nextMem);
  const nextEvents = appendEvent(ctx.events as never, {
    line: `${ctx.me}在「${shop.shopName}」买了${good.name}×${qty}，付了 ${total} ${cur}。`,
    kind: "trade", who: [ctx.me, keeper], round: ctx.round, weight: "notable",
    seed: nextBoughtTotal * 97 + ctx.round,
    knownBy: [ctx.me, keeper],
  } as never);
  const nextEcon = economyWith(ctx, keeper, nextMem, paid.next);
  return {
    prompt, total, economy: nextEcon, events: nextEvents,
    delivery: {
      name:good.name, quantity:qty, owner:ctx.me, acquiredRound:ctx.round,
      category: goodCategory(good.kind),
      source:shop.shopName,
    },
    reply: {
      ok: true, action: "buy", reaction,
      shop: updated, wallet: paid.next, round: ctx.round,
      receipt: { name: good.name, qty, unit, total, currency: cur },
      msg: `买下「${good.name}」×${qty}，花去 ${total} ${cur}。`,
    },
  };
}
