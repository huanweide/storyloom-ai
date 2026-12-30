import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  STARTING_MONEY, buildEconomyBoard, normalizeEconomy, settleMoneyReceipt, formatMoney, anchorPriceOf,
  normalizePriceScale, parseMoneyReceipt, applyMoneyChanges, clampGeneratedPrice, detectCurrency,
} from "./economy";
import {
  SHOP_ARRIVALS_PER_ROUND, SHOP_DISCOUNT_CHAPTERS, SHOP_INCOMING_PER_CHAPTER,
  SHOP_PAWN_RATE, SHOP_REFUND_RATE, SHOP_SHELF_CAP, SHOP_WAREHOUSE_CAP,
  buyIncoming, chapterIncoming, createShop, generateIncoming, grantDiscount, pawnValue, putOnShelf,
  refundItem, roundArrivals, sellToCustomer, setPrice, shelfCount, takeOffShelf, totalStock,
} from "./shop-core";
import { parseGameOutput } from "./game-prompts";
import { composeOutwardLook, normalizeExplicitLevel } from "./outfit-shot";
import { normalizeAttire } from "./attire";

const SRC = resolve(__dirname, "../..");
const read = (p: string) => readFileSync(resolve(SRC, p), "utf8");

/** 把「主角花钱/进账」接上钱包，模拟引擎每轮做的事 */
function walletSpend(econ: ReturnType<typeof normalizeEconomy>, delta: number, reason = "test") {
  return settleMoneyReceipt(econ, JSON.stringify({ changes: [{ who: "主角", delta, reason }] }));
}

describe("v3.49.1 · 钱币与物价的深层用例", () => {
  it("连续多轮过账：花、花、进、再想透支被拒，余额始终等于逐笔相加", () => {
    let econ = normalizeEconomy(undefined, "此界通行灵石。");
    expect(econ.wallet.amount).toBe(STARTING_MONEY);
    econ = walletSpend(econ, -30, "买干粮").economy;   // 470
    econ = walletSpend(econ, -300, "买衣裳").economy;  // 170
    econ = walletSpend(econ, 120, "卖药材").economy;   // 290
    const denied = walletSpend(econ, -9999, "买神兵");
    expect(denied.rejected).toHaveLength(1);
    expect(denied.rejected[0].why).toBe("余额不足");
    econ = denied.economy;                              // 仍是 290
    expect(econ.wallet.amount).toBe(290);
    // 把余额正好花到 0 是允许的
    econ = walletSpend(econ, -290, "清空钱袋").economy;
    expect(econ.wallet.amount).toBe(0);
    expect(walletSpend(econ, -1, "一文也拿不出").rejected).toHaveLength(1);
  });

  it("一份回执多笔：同一人两笔（-50 +20）都过账；混入他人的那笔不影响主角钱包", () => {
    const econ = normalizeEconomy({ wallet: { currency: "银两", amount: 100 } });
    const res = settleMoneyReceipt(
      econ,
      JSON.stringify({ changes: [{ who: "主角", delta: -50 }, { who: "主角", delta: 20 }, { who: "顾砚", delta: -999 }] }),
    );
    expect(res.economy.wallet.amount).toBe(70);
    expect(res.accepted).toHaveLength(2);
    expect(res.rejected).toHaveLength(0);
  });

  it("回执容错：带 MONEY| 前缀与前后废话、带代码围栏也能认出；坏 JSON 不动钱", () => {
    const econ = normalizeEconomy({ wallet: { currency: "银两", amount: 100 } });
    const wrapped = "===钱财回执===\nMONEY|{\"changes\":[{\"who\":\"主角\",\"delta\":-10,\"reason\":\"茶钱\"}]}";
    expect(settleMoneyReceipt(econ, wrapped).economy.wallet.amount).toBe(90);
    expect(settleMoneyReceipt(econ, "MONEY|{坏掉}").economy.wallet.amount).toBe(100);
    expect(settleMoneyReceipt(econ, "MONEY|{\"changes\":[{\"who\":\"主角\",\"delta\":\"十文\"}]}").economy.wallet.amount).toBe(100);
    // 小数/非整数进不了钱包
    expect(settleMoneyReceipt(econ, JSON.stringify({ changes: [{ who: "主角", delta: 1.5 }] })).economy.wallet.amount).toBe(100);
  });

  it("物价系数边界：0.5 与 2.0 两端锚价、越界夹取、非法回退 1；生成价再被夹回锚价的 0.3–3 倍", () => {
    expect(normalizePriceScale(0.1)).toBe(0.5);
    expect(normalizePriceScale(99)).toBe(2);
    expect(normalizePriceScale("abc")).toBe(1);
    expect(normalizePriceScale(Number.NaN)).toBe(1);
    expect(anchorPriceOf("food", 1, 0.5)).toBe(15);
    expect(anchorPriceOf("food", 1, 2)).toBe(60);
    expect(anchorPriceOf("weapon", 2, 1)).toBe(45000); // 30000 × 1.5
    // 模型瞎报：太贵拉回 3 倍、太便宜抬到 0.3 倍（四舍五入；锚价 30 → 9..90）
    expect(clampGeneratedPrice(1_000_000, "food")).toBe(90);
    expect(clampGeneratedPrice(1, "food")).toBe(9);
    expect(clampGeneratedPrice(42, "food")).toBe(42);
    expect(clampGeneratedPrice(-5, "food")).toBe(9);
    expect(clampGeneratedPrice(Number.NaN, "food")).toBe(30);
  });

  it("主币识别优先级与回退；formatMoney 各币名可读", () => {
    expect(detectCurrency("通用灵石与银两")).toBe("灵石");
    expect(detectCurrency("只认铜钱")).toBe("铜钱");
    expect(detectCurrency("")).toBe("灵石");
    expect(formatMoney(500, "灵石")).toContain("500");
    expect(formatMoney(500, "灵石")).toContain("灵石");
  });

  it("经济状态往返：normalizeEconomy 幂等、shops 原样保留、负数/小数余额被归整", () => {
    const shop = createShop({ id: "s-x", name: "霓裳衣阁", owner: "主角", chapter: 1 });
    const once = normalizeEconomy({ wallet: { currency: "银两", amount: 1234 }, priceScale: 1.25, shops: { "s-x": shop } });
    const twice = normalizeEconomy(once as unknown);
    expect(twice.wallet).toEqual({ currency: "银两", amount: 1234 });
    expect(twice.priceScale).toBe(1.25);
    expect(Object.keys(twice.shops || {})).toEqual(["s-x"]);
    expect(normalizeEconomy({ wallet: { currency: "银两", amount: -50 } } as never).wallet.amount).toBe(0);
    expect(normalizeEconomy({ wallet: { currency: "银两", amount: 99.6 } } as never).wallet.amount).toBe(100);
  });

  it("银钱段随余额与系数实时更新文字", () => {
    const econ = normalizeEconomy({ wallet: { currency: "银两", amount: 290 }, priceScale: 0.5 });
    const text = buildEconomyBoard(econ, { shopNames: ["霓裳衣阁"] });
    expect(text).toContain("银两");
    expect(text).toContain("290");
    expect(text).toContain("吃食 15");
    expect(text).toContain("兵刃 15000");
    expect(text).toContain("霓裳衣阁");
    expect(text).toContain("0.5");
  });
});

describe("v3.49.1 · 行商店铺的完整经营流程（纯函数）", () => {
  it("开店 → 本期 10 件候选 → 买进 → 定价 → 上架 → 卖给顾客收到钱 → 分成正确", () => {
    let shop = createShop({ id: "s1", name: "霓裳衣阁", owner: "主角", chapter: 1, share: 1 });
    expect(shop.owner).toBe("主角");
    expect(shop.share).toBe(1);
    const incoming = chapterIncoming(shop, 1);
    expect(incoming).toHaveLength(SHOP_INCOMING_PER_CHAPTER);
    const pick = incoming[0];
    let res = buyIncoming(shop, pick, 2);
    expect(res.ok).toBe(true);
    shop = res.shop;
    expect(totalStock(shop)).toBe(2);
    shop = setPrice(shop, pick.name, pick.cost * 2);
    res = putOnShelf(shop, pick.name, 1);
    expect(res.ok).toBe(true);
    shop = res.shop;
    expect(shelfCount(shop)).toBe(1);
    expect(totalStock(shop)).toBe(2); // 上架不增不减
    const sold = sellToCustomer(shop, pick.name, 1, 1);
    expect(sold.ok).toBe(true);
    expect(sold.revenue).toBe(pick.cost * 2);
    expect(sold.playerShare).toBe(pick.cost * 2); // 自任店长 share=1
    expect(sold.storeShare).toBe(0);
    shop = sold.shop;
    expect(totalStock(shop)).toBe(1); // 卖掉 1 件
  });

  it("帮相识之人开的店（代店长 share=0.3）：分成按成交额拆开，店长拿大头", () => {
    let shop = createShop({ id: "s2", name: "顾记杂货", owner: "顾砚", chapter: 1, share: 0.3 });
    const pick = generateIncoming(7, 1)[0];
    shop = buyIncoming(shop, pick, 1).shop;
    shop = setPrice(shop, pick.name, pick.cost * 3);
    shop = putOnShelf(shop, pick.name, 1).shop;
    const sold = sellToCustomer(shop, pick.name, 1, 1);
    expect(sold.ok).toBe(true);
    expect(sold.playerShare + sold.storeShare).toBeCloseTo(sold.revenue, 6);
    expect(sold.playerShare).toBeCloseTo(sold.revenue * 0.3, 2);
  });

  it("特惠气运：八折/一折只作用 12 章；过期恢复原价；一折时店长实收只有一成", () => {
    let shop = createShop({ id: "s3", name: "玄铁铺", owner: "墨渊", chapter: 1 });
    const pick = generateIncoming(3, 1)[0];
    shop = buyIncoming(shop, pick, 1).shop;
    shop = setPrice(shop, pick.name, 1000);
    shop = putOnShelf(shop, pick.name, 1).shop;
    shop = grantDiscount(shop, 0.8, 4); // 到第 4+12=16 章
    expect(shop.discount?.untilChapter).toBe(4 + SHOP_DISCOUNT_CHAPTERS);
    expect(sellToCustomer(shop, pick.name, 1, 10).revenue).toBe(800);
    expect(sellToCustomer(shop, pick.name, 1, 16).revenue).toBe(800);
    expect(sellToCustomer(shop, pick.name, 1, 17).revenue).toBe(1000); // 过期
    shop = grantDiscount(shop, 0.1, 5);
    expect(sellToCustomer(shop, pick.name, 1, 6).revenue).toBe(100);
    // 非法折扣档位不改动
    expect(grantDiscount(shop, 0.5 as never, 6).discount?.factor).toBe(0.1);
    // 不会把「特惠」写到别人的店上以外的状态之外
    expect(shop.shelf[0].price).toBe(1000);
  });

  it("退掉只回收三成进价进钱包；退完店里没这件货就退不掉；钱包变多的正好等于退款", () => {
    let econ = normalizeEconomy({ wallet: { currency: "灵石", amount: 500 } });
    let shop = createShop({ id: "s4", name: "采药行", owner: "主角", chapter: 1 });
    const incoming = generateIncoming(2, 10);
    const pick = incoming[0];
    econ = walletSpend(econ, -pick.cost, `进货 ${pick.name}`).economy;
    expect(econ.wallet.amount).toBe(500 - pick.cost);
    shop = buyIncoming(shop, pick, 1).shop;
    const refunded = refundItem(shop, pick.name);
    expect(refunded.ok).toBe(true);
    const expected = Math.round(pick.cost * SHOP_REFUND_RATE);
    expect(refunded.refund).toBe(expected);
    econ = walletSpend(econ, refunded.refund, `退掉 ${pick.name}`).economy;
    expect(econ.wallet.amount).toBe(500 - pick.cost + expected);
    shop = refunded.shop;
    expect(totalStock(shop)).toBe(0);
    expect(refundItem(shop, pick.name).ok).toBe(false);
    expect(pawnValue(pick.cost)).toBe(Math.round(pick.cost * SHOP_PAWN_RATE));
  });

  it("每轮到店 5 件；货架 15 个货位满了就上不了新货；库房 120 件满了进不了货", () => {
    let shop = createShop({ id: "s5", name: "百宝阁", owner: "主角", chapter: 1 });
    const arrived = roundArrivals(shop, 1);
    expect(arrived.arrived.length).toBeLessThanOrEqual(SHOP_ARRIVALS_PER_ROUND);
    shop = arrived.shop;
    expect(shelfCount(shop)).toBeLessThanOrEqual(SHOP_SHELF_CAP);
    expect(totalStock(shop)).toBeLessThanOrEqual(SHOP_WAREHOUSE_CAP);
    // 塞满货架：每件 1 个货位，15 个不同名
    let full = createShop({ id: "s6", name: "满架", owner: "主角", chapter: 1 });
    const goods = generateIncoming(9, 10).concat(generateIncoming(10, 10));
    const seen = new Set<string>();
    for (const g of goods) {
      if (seen.has(g.name)) continue;
      seen.add(g.name);
      const r = buyIncoming(full, g, 1);
      if (!r.ok) break;
      full = setPrice(r.shop, g.name, g.cost * 2);
      const p = putOnShelf(full, g.name, 1);
      if (!p.ok) { expect(shelfCount(full)).toBe(SHOP_SHELF_CAP); break; }
      full = p.shop;
    }
    expect(shelfCount(full)).toBe(SHOP_SHELF_CAP);
    const extra = generateIncoming(11, 10).find((g) => !full.shelf.some((s) => s.name === g.name) && !full.warehouse.some((w) => w.name === g.name));
    if (extra) {
      const bought = buyIncoming(full, extra, 1);
      expect(bought.ok).toBe(true);
      expect(putOnShelf(bought.shop, extra.name, 1).ok).toBe(false); // 货位满
    }
    // 库房上限：同一种货堆到 120 就再进不了
    let bulk = createShop({ id: "s7", name: "囤货", owner: "主角", chapter: 1 });
    const g0 = generateIncoming(12, 1)[0];
    let n = 0;
    while (n < 130) {
      const r = buyIncoming(bulk, g0, 1);
      if (!r.ok) break;
      bulk = r.shop; n++;
    }
    expect(totalStock(bulk)).toBeLessThanOrEqual(SHOP_WAREHOUSE_CAP);
    expect(buyIncoming(bulk, g0, 1).ok).toBe(false);
  });

  it("下架回库、上架再下架不丢货；不可变：每一步都不改原对象", () => {
    let shop = createShop({ id: "s8", name: "来回倒", owner: "主角", chapter: 1 });
    const g = generateIncoming(4, 1)[0];
    shop = buyIncoming(shop, g, 3).shop;
    const frozen = JSON.stringify(shop);
    const priced = setPrice(shop, g.name, g.cost * 2);
    expect(JSON.stringify(shop)).toBe(frozen);
    const up = putOnShelf(priced, g.name, 2);
    expect(up.ok).toBe(true);
    expect(totalStock(up.shop)).toBe(3);
    const down = takeOffShelf(up.shop, g.name, 1);
    expect(down.ok).toBe(true);
    expect(totalStock(down.shop)).toBe(3);
    expect(down.shop.shelf.find((x) => x.name === g.name)?.stock).toBe(1);
  });
});

describe("v3.49.1 · 引擎 / 提示词 / 界面接线", () => {
  it("露骨度三档在「脱光 / 上身无遮挡 / 衣料齐整 / 松垮」四种处境下都只改文字、不改生图描述", () => {
    const naked = normalizeAttire({ worn: {}, off: { outer: "月白罗衫" }, insertables: [] });
    const softN = composeOutwardLook({ name: "阮白", gender: "女", attire: naked });
    const expN = composeOutwardLook({ name: "阮白", gender: "女", attire: naked, level: "explicit" });
    expect(softN).toContain("一丝不挂");
    expect(expN).not.toContain("胸口随呼吸起伏"); // 没穿衣裳，不写衣料下的轮廓
    const topFree = normalizeAttire({ worn: { bottom: { name: "同色下裙", state: "worn" } }, off: {}, insertables: [] });
    expect(composeOutwardLook({ name: "阮白", gender: "女", attire: topFree })).toContain("上身已无寸缕遮挡");
    const loose = normalizeAttire({ worn: { outer: { name: "月白罗衫", state: "loose" }, top: { name: "水色小袄", state: "worn" } }, off: {}, insertables: [] });
    const ls = composeOutwardLook({ name: "阮白", gender: "女", attire: loose, level: "sensual" });
    expect(ls).toContain("身段");
    expect(ls).not.toContain("胸口随呼吸起伏");
    const le = composeOutwardLook({ name: "阮白", gender: "女", attire: loose, level: "explicit" });
    expect(le).toContain("衣料下的身子自有轮廓");
    const imgA = composeOutwardLook({ name: "阮白", gender: "女", attire: loose, forImage: true, level: "explicit" });
    const imgB = composeOutwardLook({ name: "阮白", gender: "女", attire: loose, forImage: true });
    expect(imgA).toBe(imgB);
    expect(normalizeExplicitLevel(undefined)).toBe("soft");
    expect(normalizeExplicitLevel("EXPLICIT")).toBe("soft");
  });

  it("面板与路由：钱囊入口、露骨度三档按钮、钱囊只读（v3.66 左转）、店铺动作齐全", () => {
    // 2026-12-26：v3.104 起互动页不再挂钱囊（见 v3104-upgrade.test.ts「移除钱囊」）；
    // 钱囊入口统一走页面的坊市（MarketPanel）→ 建筑群（WardCluster）→ 行商街（MerchantPanel），当前余额显示在行商街钱囊位。
    const page = read("app/gamesaga/[sagaId]/page.tsx");
    expect(page).toContain("<MarketPanel sessionId={sessionId}");
    const market = read("components/game/saga/MarketPanel.tsx");
    expect(market).toContain("<WardCluster onEnter={enterBuilding}");
    expect(market).toContain('if (id === "merchant-street") { setMerchantOpen(true); return; }');
    expect(market).toContain("<MerchantPanel");
    const merchant = read("components/game/saga/MerchantPanel.tsx");
    expect(merchant).toContain("钱囊");
    expect(merchant).toContain('data-wallet');
    const panel = read("components/game/saga/MoneyPanel.tsx");
    for (const s of ["/api/game/world/economy", "/api/game/world/shop", "开一家行商店", "特惠气运", "八折 · 店长卖了人情", "一折 · 全店大放血", "本轮到店 5 件", "本期想进的货", "退掉"]) {
      expect(panel).toContain(s);
    }
    const attire = read("components/game/saga/AttirePanel.tsx");
    expect(attire).toContain("EXPLICIT_LEVELS");
    expect(attire).toContain("外化描述露骨度");
    expect(attire).toContain("level: levelRef.current");
    expect(attire).toContain("&level=${levelRef.current}");
    const eco = read("app/api/game/world/economy/route.ts");
    expect(eco).not.toContain("applyMoneyChanges");
    expect(eco).not.toContain('action === "reset"');
    expect(eco).not.toContain("export async function POST");
    expect(panel).not.toContain("一界物价");
    expect(panel).not.toContain("ec-scale");
    expect(panel).not.toContain("ec-anchors");
    const shopRoute = read("app/api/game/world/shop/route.ts");
    expect(shopRoute).toContain("applyMoneyChanges(econ.wallet, [{ who: \"主角\", delta: -cost");
    expect(shopRoute).toContain("res.refund > 0");
    expect(shopRoute).toContain("grantDiscount(shop, factor as 0.1 | 0.8, chapter)");
  });

  it("提示词完整链路：parseGameOutput 抽出 MONEY 后可直接过账（含 ===钱财回执=== 与内联两种写法）", () => {
    const raw = "她把三十文钱排在桌上。\n【情节进度：30%】\nRESULT|成功|买了干粮\n1. 继续赶路\n2. 留下歇脚\n===本性回执===\nTEND|{\"阮白\":{\"kind\":2}}\n===钱财回执===\nMONEY|{\"changes\":[{\"who\":\"主角\",\"delta\":-30,\"reason\":\"买了干粮\"}]}";
    const p = parseGameOutput(raw);
    expect(p.tendencyRaw).toContain("kind");
    expect(p.moneyRaw).toContain("-30");
    expect(p.narrative).not.toContain("MONEY");
    expect(p.narrative).not.toContain("TEND");
    const res = settleMoneyReceipt(normalizeEconomy(undefined), p.moneyRaw, "主角");
    expect(res.economy.wallet.amount).toBe(470);
    expect(res.accepted[0].reason).toBe("买了干粮");
  });
});
