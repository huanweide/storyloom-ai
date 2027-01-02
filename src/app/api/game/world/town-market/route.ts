/**
 * /api/game/world/town-market —— 沙盒商店重构 API（v3.89.0）
 *
 * 一次打通三大真实买卖闭环（不碰旧 shop/route.ts）：
 *   1. 商业街（沈老三）：双向买卖透明（标价 / 你持有 / 收价 40%）；
 *   2. 黑市（陆九爷）：禁忌货 + 调教器具（皮鞭解锁暗牢重鞭刑 / 玉塞直通妆阁体内物 / 项圈持续压自尊）；
 *   3. 奴隶市场：买入真卡即置 relationState.imprisoned=true 进暗牢；
 *      **出售严格要求 trainingState.branded === true（先在地牢热铁烙印），保留真卡与「被转卖」记忆。**
 */
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { parseExtensions } from "@/core/game/session-extensions";
import { stateWriter, StateWriteError } from "@/core/game/state-write";
import { applyMoneyChanges, normalizeEconomy } from "@/core/game/economy";
import { normalizeConsequenceState } from "@/core/game/consequence-state";
import { recordTransgression, deriveWorldAttitude } from "@/core/game/transgression";
import { registerImprisonment, markDungeonReleased, listPrisoners } from "@/core/game/dungeon";
import { normalizeTrainingState } from "@/core/game/training-buttons";
import { seedRelationState } from "@/core/game/relation-state";
import { ensureAllTownNpcs } from "@/core/game/town-npc";
import { appendEvent } from "@/core/game/world-memory";
import { distillCapsuleLine, saveCapsule } from "@/core/game/capsule-memory";
import { memoryTiersOf } from "@/core/game/npc-profile-seed";
import { attireOfSheetGendered } from "@/core/game/attire";
import {
  activeShopBuffs,
  applyAttirePatch,
  applyShopBuffsToPrice,
  consumeShopBuff,
  hasGagRestraint,
  hasSpreaderRestraint,
  isNudeAttire,
  normalizeShopBuffs,
  normalizeTradeContracts,
  normalizeWorldStats,
} from "@/core/game/world-status";
import {
  createReplacementManager,
  normalizeShopRegistry,
  resolveActiveManager,
  STOCK_THEME_LABEL,
  type ManagedShopId,
  type StockThemeId,
} from "@/core/game/shop-registry";
import {
  DYNAMIC_GOODS,
  dynamicPricesFor,
  normalizePartyBuffs,
  normalizePartyMembers,
} from "@/core/game/town-gameplay";
import { blackMarketEroticDrop, isEroticTool } from "@/core/game/erotic-tool";
import { captiveOffers, settleCaptiveSale } from "@/core/game/captive-market";
import type { GameItem } from "@/core/game/types";

export const dynamic = "force-dynamic";

type Rec = Record<string, any>;

export const SHOP_GOODS = Object.freeze([
  { id: "qi_pill", name: "聚气丹", grade: "下品", buyPrice: 30, sellPrice: 12, unit: "瓶", note: "日常修炼补气" },
  { id: "heal_powder", name: "回春散", grade: "下品", buyPrice: 18, sellPrice: 7, unit: "包", note: "止血生肌，疗外伤" },
  { id: "calm_incense", name: "凝神香", grade: "中品", buyPrice: 85, sellPrice: 34, unit: "根", note: "宁神静心，防走火" },
  { id: "bone_salve", name: "续骨膏", grade: "中品", buyPrice: 120, sellPrice: 48, unit: "盒", note: "接骨续筋，重伤必用" },
]);

// 情趣插入器具（假阳具/肛塞/拉珠等）已收口到黑市小概率刷新池（见 erotic-tool.ts），
// 不再作为幽阁/黑市常驻货架，必须前往黑市、碰运气刷出才可得。
export const EROTIC_GOODS = Object.freeze([
  { id: "soft_gag", name: "软皮口球", price: 55, heat: 2, tag: "堵口道具", restraint: "gag", note: "戴上后无法清晰吐字，店内可试戴" },
  { id: "steel_spreader", name: "精钢分腿器", price: 140, heat: 3, tag: "步态限制", restraint: "spreader", note: "架上后双腿无法并拢，走动极别扭" },
  { id: "sheer_veil", name: "透明薄纱", price: 90, heat: 2, tag: "露出装束", wearSlot: "outer", note: "若隐若现，穿出门仍易引人窥视" },
  { id: "velvet_blindfold", name: "丝绒眼罩", price: 40, heat: 1, tag: "感官道具", restraint: "blindfold", note: "蒙住双眼，只余听觉与触觉" },
  { id: "red_leash", name: "绯红项圈牵绳", price: 110, heat: 3, tag: "从属道具", restraint: "collar", note: "戴上后外人一眼能看出从属意味" },
]);
export const BLACK_GOODS = Object.freeze([
  { id: "whip_tool", name: "皮鞭", price: 150, heat: 3, tag: "暗牢前置", note: "解锁暗牢「重鞭（需皮鞭）」" },
  { id: "red_rope", name: "朱红缚绳", price: 45, heat: 2, tag: "束缚器具", note: "暗牢束缚与妆阁通用" },
  { id: "iron_collar", name: "玄铁项圈", price: 85, heat: 3, tag: "持续器具", note: "佩戴持续压低自尊" },
  { id: "seal_talisman", name: "禁制符", price: 180, heat: 5, tag: "禁忌", note: "黑市专供，压制反抗" },
  { id: "rot_powder", name: "蚀骨散", price: 95, heat: 5, tag: "毒散", note: "黑市专供，慎用" },
]);

function readBag(ext: Rec): Record<string, number> {
  const out: Record<string, number> = {};
  const src = ext.townBag;
  if (src && typeof src === "object" && !Array.isArray(src)) {
    for (const [k, v] of Object.entries(src as Rec)) {
      const n = Math.max(0, Math.trunc(Number(v) || 0));
      if (k && n > 0) out[k] = n;
    }
  }
  return out;
}

function readProps(ext: Rec): string[] {
  return Array.isArray(ext.townProps) ? Array.from(new Set(ext.townProps.map((x) => String(x || "").trim()).filter(Boolean))) : [];
}

function estimateSlaveSellPrice(sheet: Rec): number {
  const st = normalizeTrainingState(sheet?.trainingState, sheet?.relationState?.axes);
  const base = Number(sheet?.slavePrice) || 700;
  const skillSum = Object.values(st.skills || {}).reduce((acc, v) => acc + (Number(v) || 0), 0);
  const tamingBonus = Math.round(st.taming * 4 + skillSum * 1.6);
  const despairPenalty = Math.round(st.despair * 2.5);
  return Math.max(260, Math.round((base * 0.72 + tamingBonus - despairPenalty) / 10) * 10);
}

export async function GET(req: Request) {
  try {
    const url = new URL(req.url);
    const sessionId = String(url.searchParams.get("sessionId") || "").trim();
    if (!sessionId) return NextResponse.json({ ok: false, error: "缺少 sessionId" }, { status: 400 });

    const session = await prisma.gameSession.findUnique({
      where: { id: sessionId },
      select: {
        id: true,
        sagaId: true,
        currentRound: true,
        states: { orderBy: { round:"desc" }, take:1, select:{ items:true } },
        extensions: true,
        saga: { select: { id: true, playAsName: true, characterSheets: true, sourceSnapshot: true } },
      },
    });
    if (!session || !session.saga) return NextResponse.json({ ok: false, error: "找不到会话" }, { status: 404 });

    const sagaId = session.sagaId || session.saga.id;
    const me = String(session.saga.playAsName || "主角").trim();
    const rawSheets = (session.saga.characterSheets && typeof session.saga.characterSheets === "object" ? session.saga.characterSheets : {}) as Record<string, Rec>;
    const ensured = ensureAllTownNpcs(rawSheets);
    // 清理旧临时名「无面郎」（若已存在旧卡保留不删，UI 只显示最新陆九爷）
    const sheets = ensured.sheets;
    if (ensured.createdNames.length > 0) {
      await stateWriter.updateSheets(sagaId, ({ sheets: latest }) => {
        const res = ensureAllTownNpcs(latest as Record<string, Rec>);
        return res.createdNames.length > 0 ? { sheets: res.sheets, result: res.createdNames } : { result: [] };
      }).catch(() => {});
    }

    const ext = parseExtensions(session.extensions) as Rec;
    const econ = normalizeEconomy(ext.economy, typeof session.saga.sourceSnapshot === "string" ? session.saga.sourceSnapshot : "");
    const cons = normalizeConsequenceState(ext.consequences);
    const bag = readBag(ext);
    const props = readProps(ext);
    const att = deriveWorldAttitude(cons.transgression);

    const forSaleSlaves = Object.entries(sheets)
      .filter(([name, s]) => name !== me && s?.forSale === true && !s.battleCaptive && !s?.dead && !s?.relationState?.imprisoned && !s?.relationState?.dead)
      .map(([name, s]) => {
        const st = normalizeTrainingState(s.trainingState, s.relationState?.axes);
        return {
          name,
          title: String(s.title || "待售"),
          role: String(s.role || ""),
          bio: String(s.bio || ""),
          price: Number(s.slavePrice) || 700,
          taming: st.taming,
          pride: st.pride,
          trait: st.trait,
          avatarUrl: `/api/game/saga/${encodeURIComponent(sagaId)}/characters/avatar?name=${encodeURIComponent(name)}`,
        };
      });

    const prisoners = listPrisoners(cons.dungeon, sheets);
    const sellablePrisoners = prisoners.filter(p=>!sheets[p.name]?.battleCaptive).map((p) => {
      const s = sheets[p.name] || {};
      const st = normalizeTrainingState(s.trainingState, p.axes);
      return {
        name: p.name,
        branded: st.branded,
        sellPrice: estimateSlaveSellPrice(s),
        taming: st.taming,
        pride: st.pride,
        despair: st.despair,
      };
    });

    const roundNow = Math.max(1, Number(session.currentRound) || 1);
    const shopBuffs = normalizeShopBuffs(ext.shopBuffs);
    const tradeContracts = normalizeTradeContracts(ext.tradeContracts);
    const meSheet = sheets[me] || {};
    const meAttire = attireOfSheetGendered(meSheet);
    const meStats = normalizeWorldStats(meSheet.worldStats);
    const meTags: string[] = [];
    if (isNudeAttire(meAttire)) meTags.push("全裸");
    if (hasSpreaderRestraint(meAttire)) meTags.push("分腿器");
    if (hasGagRestraint(meAttire)) meTags.push("口球");
    if ((meAttire.restraints || []).includes("blindfold")) meTags.push("蒙眼");
    if ((meAttire.restraints || []).includes("collar")) meTags.push("项圈");
    const priceFor = (base: number, keeper: string) => {
      const r = applyShopBuffsToPrice(base, shopBuffs, keeper, roundNow);
      return { effectivePrice: r.finalPrice, appliedBuffLabel: r.appliedBuff?.label || null, freeNext: r.freeUsed };
    };
    const shopRegistry = normalizeShopRegistry(ext.shopRegistry);
    const shops = (["shop", "erotic", "black"] as ManagedShopId[]).map((sid) => {
      const e = shopRegistry[sid];
      const mgr = resolveActiveManager(e, sheets);
      return {
        ...e,
        stockThemeLabel: STOCK_THEME_LABEL[e.stockTheme],
        vacant: mgr.vacant,
        vacantReason: mgr.reason,
        ownedByMe: e.ownerName === me,
      };
    });
    const managerCandidates = Object.entries(sheets)
      .filter(([n, s]) => n && !s?.dead && !s?.relationState?.dead && !s?.relationState?.imprisoned && !s?.battleCaptive)
      .map(([n, s]) => ({ name: n, isSelf: n === me, title: String(s?.title || "") }));
    const mgrOf = (sid: ManagedShopId) => shopRegistry[sid].managerName;

    const partyMembers = normalizePartyMembers(ext.partyMembers);
    const partyBuffs = normalizePartyBuffs(ext.partyBuffs);
    const dynGoods = DYNAMIC_GOODS.map((g) => {
      const p = dynamicPricesFor(g, roundNow, att.enforcementAttention);
      return {
        ...g,
        buyPrice: p.buyPrice,
        sellPrice: p.sellPrice,
        trend: p.trend,
        owned: bag[g.name] || 0,
        ...priceFor(p.buyPrice, mgrOf("shop")),
      };
    });
    const bagList = Object.entries(bag)
      .filter(([, n]) => n > 0)
      .map(([name, count]) => {
        const def = DYNAMIC_GOODS.find((g) => g.name === name);
        const p = def ? dynamicPricesFor(def, roundNow, att.enforcementAttention) : null;
        return {
          name,
          count,
          sellPrice: p ? p.sellPrice : 10,
          trend: p ? p.trend : "flat",
          useLabel: def?.useEffect?.label || null,
        };
      });

    return NextResponse.json({
      ok: true,
      me,
      round: roundNow,
      wallet: econ.wallet,
      attitude: { enforcementAttention: att.enforcementAttention, levelLabel: att.levelLabel },
      shopGoods: SHOP_GOODS.map((g) => ({ ...g, owned: bag[g.name] || 0, ...priceFor(g.buyPrice, mgrOf("shop")) })),
      dynGoods,
      bagList,
      partyMembers,
      partyBuffs,
      blackGoods: BLACK_GOODS.map((g) => ({ ...g, owned: props.includes(g.name), ...priceFor(g.price, mgrOf("black")) })),
      eroticGoods: EROTIC_GOODS.map((g) => ({ ...g, owned: props.includes(g.name), ...priceFor(g.price, mgrOf("erotic")) })),
      // 黑市本轮小概率刷出的情趣器具（需前往黑市碰运气；不常驻货架）
      eroticDrop: (() => {
        const d = blackMarketEroticDrop({ sessionId, round: roundNow });
        return d ? { ...d, id: d.id, owned: props.includes(d.name), ...priceFor(d.price, mgrOf("black")), rareDrop: true } : null;
      })(),
      forSaleSlaves,
      captiveOffers: captiveOffers({ me, ext, sheets, session:sessionId,round:session.currentRound,
        items: Array.isArray(session.states?.[0]?.items) ? session.states[0].items as unknown as GameItem[] : [] }),
      sellablePrisoners,
      ownedProps: props,
      shopBuffs: shopBuffs.filter((b) => !b.expiresRound || roundNow <= b.expiresRound),
      tradeContracts: tradeContracts.filter((c) => c.status === "active"),
      meStats,
      meTags,
      shops,
      managerCandidates,
      stockThemes: Object.entries(STOCK_THEME_LABEL).map(([id, label]) => ({ id, label })),
    });
  } catch (e: any) {
    return NextResponse.json({ ok: false, error: e?.message || "读取商店失败" }, { status: 500 });
  }
}

import {isShut,visitTime,visitView} from "@/core/game/town-visit";
import { marketPartyAct } from "@/core/game/town-companion";
import {normalizeClock} from "@/core/game/world-clock";
export async function POST(req: Request) {
  try {
    const body = (await req.json().catch(() => ({}))) as Rec;
    const sessionId = String(body.sessionId || "").trim();
    const op = String(body.op || "").trim();
    if (!sessionId || !op) return NextResponse.json({ ok: false, error: "缺少参数" }, { status: 400 });

    const meta = await prisma.gameSession.findUnique({ where: { id: sessionId }, select: { sagaId: true } });
    if (!meta?.sagaId) return NextResponse.json({ ok: false, error: "找不到会话" }, { status: 404 });
    const sagaId = String(meta.sagaId);

    const out = await stateWriter.updateSession<Rec>(sessionId, async ({ ext: rawExt, round, items, stateId, player, status }) => {
      const ext = rawExt as Rec;
      const sagaRow = await prisma.gameSaga.findUnique({ where: { id: sagaId }, select: { playAsName: true, characterSheets: true, sourceSnapshot: true } });
      const me = String(sagaRow?.playAsName || "主角").trim();
      if (op === "captive_sell") {
        if (!stateId || !player || player !== me || status !== "active")
          throw new StateWriteError("当前无法交割。", 409);
        const result: Rec = {};
        return { result, withSheets:{ sagaId, settle(sheets) {
          // 老版货架只允许按本次在黑市问过的原价交人，不能借此绕开掌柜意愿。
          const verified=captiveOffers({ext,sheets,items,me,session:sessionId,round}).some(
            o=>o.id===body.id && o.buyer===body.buyer && o.price===body.price);
          if(!verified || (body.venue && body.venue!=="blackmarket"))throw new StateWriteError("请在黑市重新问价。",409);
          const sale = settleCaptiveSale({ext, sheets, items, me}, body, round, String(sagaRow?.sourceSnapshot || ""));
          Object.assign(result, {ok:true, msg:sale.msg});
          return {saveSheets:true, patch:sale.patch, stateWrites:[{id:stateId,items:sale.items}]};
        } } };
      }
      // v3.92.0（P4）：胶囊按角色分级留存——core 16 条 / regular 3 条，溢出按角色归档不删。
      const tiersForCapsules = memoryTiersOf(
        (sagaRow?.characterSheets && typeof sagaRow.characterSheets === "object" ? sagaRow.characterSheets : null) as Record<string, any> | null,
        me,
      );
      const econ = normalizeEconomy(ext.economy, typeof sagaRow?.sourceSnapshot === "string" ? sagaRow.sourceSnapshot : "");
      const cons = normalizeConsequenceState(ext.consequences);
      const bag = readBag(ext);
      const props = readProps(ext);
      const nowIso = new Date().toISOString();
      const shopForTime=op.startsWith("erotic_")?"erotic":op.startsWith("black_")||op.startsWith("slave_")?"black":"shop";
      if(["shop_buy","shop_sell","dyn_buy","dyn_sell","black_buy","slave_buy","slave_sell","erotic_buy","erotic_try","heal_service","buy_shop"].includes(op)&&isShut(shopForTime,normalizeClock(ext.clock).period))return {result:{ok:false,error:"此刻已打烊，请等开门再来。"}};
      const charge = (delta: number, reason: string) => ({ ...econ, wallet: applyMoneyChanges(econ.wallet, [{ who: "主角", delta, reason }]).next });

      if (op === "shop_buy" || op === "shop_sell") {
        const good = SHOP_GOODS.find((g) => g.name === body.name || g.id === body.name);
        if (!good) return { result: { ok: false, error: "货架上没有这件东西" } };
        if (op === "shop_buy") {
          const curBuffs = normalizeShopBuffs(ext.shopBuffs);
          const pr = applyShopBuffsToPrice(good.buyPrice, curBuffs, "沈老三", round);
          const pay = pr.finalPrice;
          if (econ.wallet.amount < pay) return { result: { ok: false, error: `${econ.wallet.currency}不足（需要 ${pay}）` } };
          const nextEcon = pay > 0 ? charge(-pay, `商业街购入${good.name}`) : econ;
          const nextBuffs = pr.appliedBuff ? consumeShopBuff(curBuffs, pr.appliedBuff.id) : curBuffs;
          bag[good.name] = (bag[good.name] || 0) + 1;
          const discNote = pr.appliedBuff ? `（已用优惠「${pr.appliedBuff.label}」，原价 ${good.buyPrice}）` : "";
          const summary = distillCapsuleLine({ venue: "shop", actor: me, target: "沈老三", action: `购入「${good.name}」(-${pay})${discNote}` });
          saveCapsule({ sagaId, sessionId, venue: "shop", round, actor: me, target: "沈老三", action: `购入${good.name}`, detail: summary, summary, visibility: "witnessed", knownBy: [me, "沈老三"], effects: { coinsDelta: -pay } }, { tiers: tiersForCapsules });
          const nextEvents = appendEvent(ext.npcEvents, { line: summary, kind: "trade", who: [me, "沈老三"], knownBy: [me, "沈老三"], round, weight: "notable" });
          return { patch: { ...visitTime(ext,1), economy: nextEcon, townBag: bag, shopBuffs: nextBuffs, npcEvents: nextEvents }, result: { ok: true, msg: `购入「${good.name}」(-${pay} ${econ.wallet.currency})${discNote}`, summary } };
        }
        if ((bag[good.name] || 0) <= 0) return { result: { ok: false, error: `你手头没有「${good.name}」可卖` } };
        const nextEcon = charge(good.sellPrice, `商业街售出${good.name}`);
        bag[good.name] = bag[good.name] - 1;
        if (bag[good.name] <= 0) delete bag[good.name];
        const summary = distillCapsuleLine({ venue: "shop", actor: me, target: "沈老三", action: `售出「${good.name}」(+${good.sellPrice})` });
        saveCapsule({ sagaId, sessionId, venue: "shop", round, actor: me, target: "沈老三", action: `售出${good.name}`, detail: summary, summary, visibility: "witnessed", knownBy: [me, "沈老三"], effects: { coinsDelta: good.sellPrice } }, { tiers: tiersForCapsules });
        const nextEvents = appendEvent(ext.npcEvents, { line: summary, kind: "trade", who: [me, "沈老三"], knownBy: [me, "沈老三"], round, weight: "notable" });
        return { patch: { ...visitTime(ext,1), economy: nextEcon, townBag: bag, npcEvents: nextEvents }, result: { ok: true, msg: `售出「${good.name}」(+${good.sellPrice} ${econ.wallet.currency})`, summary } };
      }

      if (op === "erotic_buy" || op === "erotic_try") {
        const good = EROTIC_GOODS.find((g) => g.name === body.name || g.id === body.name);
        if (!good) return { result: { ok: false, error: isEroticTool(body.name) ? "这类情趣器具不在幽阁常驻，需前往黑市碰运气刷新" : "幽阁货架没有这件器具" } };
        if (op === "erotic_try") {
          const patch: any = {};
          if ("restraint" in good && good.restraint) patch.addRestraint = [good.restraint];
          if ("wearSlot" in good && good.wearSlot) patch.wear = [{ slot: good.wearSlot, name: good.name }];
          await stateWriter.updateSheets(sagaId, ({ sheets: latest }) => {
            const curMe = (latest as Record<string, Rec>)[me] || {};
            return { sheets: { ...(latest as Record<string, Rec>), [me]: { ...curMe, attire: applyAttirePatch(curMe.attire, patch), updatedAt: nowIso } }, result: true };
          });
          const summary = distillCapsuleLine({ venue: "blackmarket", actor: me, target: "柳姨", action: `在幽阁试戴「${good.name}」` });
          saveCapsule({ sagaId, sessionId, venue: "blackmarket", round, actor: me, target: "柳姨", action: `试戴${good.name}`, detail: summary, summary, visibility: "secret", knownBy: [me, "柳姨"] }, { tiers: tiersForCapsules });
          return { result: { ok: true, msg: `已当场试戴「${good.name}」——状态已真实同步到本人 attire，柳姨与出门推演都会看见！`, summary } };
        }
        if (props.includes(good.name)) return { result: { ok: false, error: `你已经入手「${good.name}」了` } };
        const curBuffs = normalizeShopBuffs(ext.shopBuffs);
        const pr = applyShopBuffsToPrice(good.price, curBuffs, "柳姨", round);
        const pay = pr.finalPrice;
        if (econ.wallet.amount < pay) return { result: { ok: false, error: `${econ.wallet.currency}不足（需要 ${pay}）` } };
        const nextEcon = pay > 0 ? charge(-pay, `幽阁购入${good.name}`) : econ;
        const nextBuffs = pr.appliedBuff ? consumeShopBuff(curBuffs, pr.appliedBuff.id) : curBuffs;
        const nextProps = [...props, good.name];
        const discNote = pr.appliedBuff ? `（已用优惠「${pr.appliedBuff.label}」，原价 ${good.price}）` : "";
        const summary = distillCapsuleLine({ venue: "blackmarket", actor: me, target: "柳姨", action: `购入「${good.name}」(-${pay})${discNote}` });
        saveCapsule({ sagaId, sessionId, venue: "blackmarket", round, actor: me, target: "柳姨", action: `购入${good.name}`, detail: summary, summary, visibility: "secret", knownBy: [me, "柳姨"], effects: { coinsDelta: -pay, itemsAdded: [good.name] } }, { tiers: tiersForCapsules });
        const nextEvents = appendEvent(ext.npcEvents, { line: summary, kind: "trade", who: [me, "柳姨"], knownBy: [me, "柳姨"], round, weight: "notable" });
        return { patch: { ...visitTime(ext,1), economy: nextEcon, townProps: nextProps, shopBuffs: nextBuffs, npcEvents: nextEvents }, result: { ok: true, msg: `幽阁入手「${good.name}」(-${pay} ${econ.wallet.currency})${discNote}，可随时试戴或回暗牢使用。`, summary } };
      }

      if (op === "black_buy") {
        // 情趣器具只认本轮黑市小概率刷出的那一件，常驻货架不再供应
        const drop = blackMarketEroticDrop({ sessionId, round });
        const good = BLACK_GOODS.find((g) => g.name === body.name || g.id === body.name)
          || (drop && (drop.name === body.name || drop.id === body.name) ? drop : null);
        if (!good) {
          return { result: { ok: false, error: isEroticTool(body.name) ? "黑市这轮没刷出这件器具，改日再来碰运气" : "黑市没有这件东西" } };
        }
        if (props.includes(good.name)) return { result: { ok: false, error: `你已经买过「${good.name}」了` } };
        const curBuffs = normalizeShopBuffs(ext.shopBuffs);
        const pr = applyShopBuffsToPrice(good.price, curBuffs, "陆九爷", round);
        const pay = pr.finalPrice;
        if (econ.wallet.amount < pay) return { result: { ok: false, error: `${econ.wallet.currency}不足（需要 ${pay}）` } };
        const nextEcon = pay > 0 ? charge(-pay, `黑市购入${good.name}`) : econ;
        const nextBuffs = pr.appliedBuff ? consumeShopBuff(curBuffs, pr.appliedBuff.id) : curBuffs;
        const nextProps = [...props, good.name];
        const tg = recordTransgression(cons.transgression, { kind: "contract", severity: good.heat >= 4 ? 2 : 1, actor: me, target: "陆九爷", label: `在黑市购入禁忌物「${good.name}」`, round, at: nowIso });
        const nextCons = { ...cons, transgression: tg.next };
        const discNote = pr.appliedBuff ? `（已用优惠「${pr.appliedBuff.label}」，原价 ${good.price}）` : "";
        const summary = distillCapsuleLine({ venue: "blackmarket", actor: me, target: "陆九爷", action: `购入「${good.name}」(-${pay})${discNote}` });
        saveCapsule({ sagaId, sessionId, venue: "blackmarket", round, actor: me, target: "陆九爷", action: `购入${good.name}`, detail: summary, summary, visibility: "secret", knownBy: [me, "陆九爷"], effects: { coinsDelta: -pay, itemsAdded: [good.name] } }, { tiers: tiersForCapsules });
        const nextEvents = appendEvent(ext.npcEvents, { line: summary, kind: "trade", who: [me, "陆九爷"], knownBy: [me, "陆九爷"], round, weight: "notable" });
        return { patch: { ...visitTime(ext,1), economy: nextEcon, townProps: nextProps, shopBuffs: nextBuffs, consequences: nextCons, npcEvents: nextEvents }, result: { ok: true, msg: `黑市入手「${good.name}」(-${pay} ${econ.wallet.currency})${discNote}，已同步暗牢/妆阁。`, summary } };
      }

      if (op === "slave_buy") {
        const targetName = String(body.name || "").trim();
        if (!targetName) return { result: { ok: false, error: "缺少人选" } };
        const sheetsNow = (sagaRow?.characterSheets && typeof sagaRow.characterSheets === "object" ? sagaRow.characterSheets : {}) as Record<string, Rec>;
        const target = sheetsNow[targetName];
        if (!target || target.battleCaptive || target.forSale !== true) return { result: { ok: false, error: `${targetName}不在待售名册里` } };
        const price = Number(target.slavePrice) || 700;
        if (econ.wallet.amount < price) return { result: { ok: false, error: `${econ.wallet.currency}不足（需要 ${price}）` } };

        const nextEcon = charge(-price, `黑市购入奴隶${targetName}`);
        const nextDungeon = registerImprisonment(cons.dungeon, targetName, round, nowIso);
        const tg = recordTransgression(cons.transgression, { kind: "captivity", severity: 2, actor: me, target: targetName, label: `在黑市购入${targetName}并押入暗牢`, round, at: nowIso });
        const nextCons = { ...cons, dungeon: nextDungeon, transgression: tg.next };
        const summary = distillCapsuleLine({ venue: "blackmarket", actor: me, target: targetName, action: `以 ${price} ${econ.wallet.currency}买下押入暗牢` });
        await stateWriter.updateSheets(sagaId, ({ sheets: latest }) => {
          const cur = (latest as Record<string, Rec>)[targetName] || target;
          const rs = seedRelationState({ existing: cur.relationState });
          const nextRs = {
            ...rs,
            imprisoned: true,
            imprisonedAt: nowIso,
            history: [...(rs.history || []), { at: nowIso, kind: "slave_buy", text: summary, deltas: {} }].slice(-8),
            updatedAt: nowIso,
          };
          return {
            sheets: { ...(latest as Record<string, Rec>), [targetName]: { ...cur, forSale: false, relationState: nextRs, updatedAt: nowIso } },
            result: true,
          };
        });
        saveCapsule({ sagaId, sessionId, venue: "blackmarket", round, actor: me, target: targetName, action: `买下${targetName}`, detail: summary, summary, visibility: "secret", knownBy: [me, "陆九爷", targetName], effects: { coinsDelta: -price } }, { tiers: tiersForCapsules });
        const nextEvents = appendEvent(ext.npcEvents, { line: summary, kind: "betray", who: [me, targetName, "陆九爷"], knownBy: [me, targetName, "陆九爷"], round, weight: "notable" });
        return { patch: { ...visitTime(ext,1), economy: nextEcon, consequences: nextCons, npcEvents: nextEvents }, result: { ok: true, msg: `已买下「${targetName}」，押入暗牢总览！`, summary } };
      }

      if (op === "slave_sell") {
        const targetName = String(body.name || "").trim();
        if (!targetName || targetName === me) return { result: { ok: false, error: "不能出售此人" } };
        const sheetsNow = (sagaRow?.characterSheets && typeof sagaRow.characterSheets === "object" ? sagaRow.characterSheets : {}) as Record<string, Rec>;
        const target = sheetsNow[targetName];
        if (!target || target.battleCaptive || !target.relationState?.imprisoned) return { result: { ok: false, error: `${targetName}不在暗牢在押名册里` } };
        const st = normalizeTrainingState(target.trainingState, target.relationState?.axes);
        if (!st.branded) {
          return { result: { ok: false, error: `出售前置未满足：必须先在地牢对「${targetName}」执行「热铁烙印」，才能合法挂牌出售。` } };
        }
        const sellPrice = estimateSlaveSellPrice(target);
        const nextEcon = charge(sellPrice, `黑市出售已烙印奴隶${targetName}`);
        const nextDungeon = markDungeonReleased(cons.dungeon, targetName, nowIso, `${targetName}被你挂牌转卖给了黑市。`);
        const tg = recordTransgression(cons.transgression, { kind: "captivity", severity: 3, actor: me, target: targetName, label: `将已烙印的${targetName}转卖给黑市`, round, at: nowIso });
        const nextCons = { ...cons, dungeon: nextDungeon, transgression: tg.next };
        const summary = distillCapsuleLine({ venue: "blackmarket", actor: me, target: targetName, action: `转卖给黑市(+${sellPrice})，对方记下被转卖之恨` });
        await stateWriter.updateSheets(sagaId, ({ sheets: latest }) => {
          const cur = (latest as Record<string, Rec>)[targetName] || target;
          const rs = seedRelationState({ existing: cur.relationState });
          const nextRs = {
            ...rs,
            imprisoned: false,
            axes: { ...rs.axes, affection: Math.max(0, rs.axes.affection - 20), trust: Math.max(0, rs.axes.trust - 30), fear: Math.min(100, rs.axes.fear + 10) },
            history: [...(rs.history || []), { at: nowIso, kind: "slave_sold", text: summary, deltas: { affection: -20, trust: -30 } }].slice(-8),
            updatedAt: nowIso,
          };
          // 保留真实角色卡与全部记忆（将来可再遇、赎回或反咬！）
          return {
            sheets: { ...(latest as Record<string, Rec>), [targetName]: { ...cur, forSale: true, slavePrice: Math.round(sellPrice * 1.25), relationState: nextRs, updatedAt: nowIso } },
            result: true,
          };
        });
        saveCapsule({ sagaId, sessionId, venue: "blackmarket", round, actor: me, target: targetName, action: `转卖${targetName}`, detail: summary, summary, visibility: "secret", knownBy: [me, "陆九爷", targetName], effects: { coinsDelta: sellPrice } }, { tiers: tiersForCapsules });
        const nextEvents = appendEvent(ext.npcEvents, { line: summary, kind: "betray", who: [me, targetName, "陆九爷"], knownBy: [me, targetName, "陆九爷"], round, weight: "notable" });
        return { patch: { ...visitTime(ext,1), economy: nextEcon, consequences: nextCons, npcEvents: nextEvents }, result: { ok: true, msg: `已出售「${targetName}」(+${sellPrice} ${econ.wallet.currency})；其真卡与被转卖记忆已保留。`, summary } };
      }

      if (op === "dyn_buy" || op === "dyn_sell") {
        const good = DYNAMIC_GOODS.find((g) => g.name === body.name || g.id === body.name);
        if (!good) return { result: { ok: false, error: "货架上没有此物" } };
        const attNow = deriveWorldAttitude(cons.transgression);
        const dp = dynamicPricesFor(good, round, attNow.enforcementAttention);
        const shopReg = normalizeShopRegistry(ext.shopRegistry);
        const keeper = String(body.keeper || shopReg.shop.managerName || "沈老三");
        if (op === "dyn_buy") {
          const curBuffs = normalizeShopBuffs(ext.shopBuffs);
          const pr = applyShopBuffsToPrice(dp.buyPrice, curBuffs, keeper, round);
          const pay = pr.finalPrice;
          if (econ.wallet.amount < pay) return { result: { ok: false, error: `${econ.wallet.currency}不足` } };
          const nextEcon = pay > 0 ? charge(-pay, `购入${good.name}`) : econ;
          const nextBuffs = pr.appliedBuff ? consumeShopBuff(curBuffs, pr.appliedBuff.id) : curBuffs;
          bag[good.name] = (bag[good.name] || 0) + 1;
          return { patch: { ...visitTime(ext,1), economy: nextEcon, townBag: bag, shopBuffs: nextBuffs }, result: { ok: true, msg: `购入${good.name} -${pay} ${econ.wallet.currency}` } };
        }
        if ((bag[good.name] || 0) <= 0) return { result: { ok: false, error: "行囊里没有此物" } };
        const nextEcon = charge(dp.sellPrice, `售出${good.name}`);
        bag[good.name] -= 1;
        if (bag[good.name] <= 0) delete bag[good.name];
        return { patch: { ...visitTime(ext,1), economy: nextEcon, townBag: bag }, result: { ok: true, msg: `售出${good.name} +${dp.sellPrice} ${econ.wallet.currency}` } };
      }

      if (op === "use_item") {
        const good = DYNAMIC_GOODS.find((g) => g.name === body.name || g.id === body.name);
        if (!good || (bag[good.name] || 0) <= 0) return { result: { ok: false, error: "行囊里没有此物" } };
        if (!good.useEffect) return { result: { ok: false, error: "此物无法直接使用，可留着倒卖或送人" } };
        bag[good.name] -= 1;
        if (bag[good.name] <= 0) delete bag[good.name];
        const curBuffs = normalizePartyBuffs(ext.partyBuffs);
        let msg = `已使用${good.name}`;
        let nextPartyBuffs = curBuffs;
        if (good.useEffect.kind === "tea_hp") {
          nextPartyBuffs = [...curBuffs, { id: `pb_${Date.now().toString(36)}`, label: good.useEffect.label, hpBonus: good.useEffect.value, uses: 1 }].slice(-8);
          msg = `饮下${good.name}，${good.useEffect.label}`;
        } else if (good.useEffect.kind === "tea_dmg") {
          nextPartyBuffs = [...curBuffs, { id: `pb_${Date.now().toString(36)}`, label: good.useEffect.label, dmgBonus: good.useEffect.value, uses: 1 }].slice(-8);
          msg = `饮下${good.name}，${good.useEffect.label}`;
        } else if (good.useEffect.kind === "heal") {
          nextPartyBuffs = [...curBuffs, { id: `pb_${Date.now().toString(36)}`, label: good.useEffect.label, hpBonus: Math.round(good.useEffect.value / 2), uses: 1 }].slice(-8);
          msg = `服下${good.name}，气血回暖`;
        } else if (good.useEffect.kind === "calm") {
          msg = `燃起${good.name}，心绪平复`;
        }
        return { patch: { townBag: bag, partyBuffs: nextPartyBuffs }, result: { ok: true, msg } };
      }

      if (op === "heal_service") {
        const fee = 35;
        if (econ.wallet.amount < fee) return { result: { ok: false, error: `${econ.wallet.currency}不足` } };
        const nextEcon = charge(-fee, "药铺治疗");
        const curBuffs = normalizePartyBuffs(ext.partyBuffs);
        const nextBuffs = [...curBuffs, { id: `pb_heal_${Date.now().toString(36)}`, label: "药铺调理 · 气血+30", hpBonus: 30, uses: 1 }].slice(-8);
        return { patch: { ...visitTime(ext,1), economy: nextEcon, partyBuffs: nextBuffs }, result: { ok: true, msg: `掌柜替你施针敷药，气息平稳 -${fee} ${econ.wallet.currency}` } };
      }

      if (op === "invite_party" || op === "leave_party") {
        const who = String(body.name || "").trim();
        const sheets = (sagaRow?.characterSheets || {}) as Rec;
        const draft = { ...ext };
        let msg: string;
        try {
          msg = marketPartyAct(draft, me, sheets, visitView(ext, me, sheets), op, who);
        } catch (error) {
          return { result: { ok: false, error: error instanceof Error ? error.message : "无法变更队伍" } };
        }
        const next = draft.partyMembers;
        if (op === "leave_party") return { patch: { partyMembers: next }, result: { ok: true, msg } };
        const nextEvents = appendEvent(ext.npcEvents, { line: `${who}应邀与${me}同行。`, kind: "help", who: [me, who], knownBy: [me, who], round, weight: "notable" });
        return { patch: { partyMembers: next, npcEvents: nextEvents }, result: { ok: true, msg } };
      }

      if (op === "buy_shop" || op === "rename_shop" || op === "set_theme" || op === "set_manager" || op === "replace_manager") {
        const sid = (["shop", "erotic", "black"].includes(String(body.shopId)) ? String(body.shopId) : "shop") as ManagedShopId;
        const reg = normalizeShopRegistry(ext.shopRegistry);
        const curShop = reg[sid];
        if (op === "buy_shop") {
          if (curShop.ownerName === me) return { result: { ok: false, error: "此铺已归你名下" } };
          if (econ.wallet.amount < curShop.buyPrice) return { result: { ok: false, error: `${econ.wallet.currency}不足` } };
          const nextEcon = charge(-curShop.buyPrice, `收购「${curShop.name}」`);
          const nextReg = { ...reg, [sid]: { ...curShop, ownerName: me } };
          return { patch: { ...visitTime(ext,1), economy: nextEcon, shopRegistry: nextReg }, result: { ok: true, msg: `已买下「${curShop.name}」` } };
        }
        if (op === "replace_manager") {
          const sheetsNow = (sagaRow?.characterSheets && typeof sagaRow.characterSheets === "object" ? sagaRow.characterSheets : {}) as Record<string, Rec>;
          const rep = createReplacementManager(sheetsNow, curShop);
          await stateWriter.updateSheets(sagaId, ({ sheets: latest }) => ({
            sheets: { ...(latest as Record<string, Rec>), [rep.name]: rep.sheet },
            result: true,
          }));
          const nextReg = { ...reg, [sid]: { ...curShop, managerName: rep.name } };
          return { patch: { shopRegistry: nextReg }, result: { ok: true, msg: `${rep.name}已接手「${curShop.name}」` } };
        }
        if (curShop.ownerName !== me) return { result: { ok: false, error: "先买下此铺再做调整" } };
        if (op === "rename_shop") {
          const nm = String(body.name || "").trim().slice(0, 16);
          if (!nm) return { result: { ok: false, error: "招牌不能为空" } };
          return { patch: { shopRegistry: { ...reg, [sid]: { ...curShop, name: nm } } }, result: { ok: true, msg: `招牌已改为「${nm}」` } };
        }
        if (op === "set_theme") {
          const theme = String(body.theme || "") as StockThemeId;
          if (!(theme in STOCK_THEME_LABEL)) return { result: { ok: false, error: "未知货类" } };
          return { patch: { shopRegistry: { ...reg, [sid]: { ...curShop, stockTheme: theme } } }, result: { ok: true, msg: `进货方向已改为「${STOCK_THEME_LABEL[theme]}」` } };
        }
        const mgr = String(body.managerName || "").trim();
        if ((sagaRow?.characterSheets as Rec)?.[mgr]?.battleCaptive) return {result:{ok:false,error:"被俘之人不能坐堂。"}};
        if (!mgr) return { result: { ok: false, error: "请指定掌柜" } };
        return { patch: { shopRegistry: { ...reg, [sid]: { ...curShop, managerName: mgr } } }, result: { ok: true, msg: `已委任「${mgr}」坐堂` } };
      }

      return { result: { ok: false, error: `未知操作：${op}` } };
    });

    const result = out.result || { ok: false, error: "交易失败" };
    return NextResponse.json(result, { status: result.ok ? 200 : 400 });
  } catch (e: any) {
    if (e instanceof StateWriteError) return NextResponse.json({ ok: false, error: e.message }, { status: e.status });
    return NextResponse.json({ ok: false, error: e?.message || "商店操作失败" }, { status: 500 });
  }
}
