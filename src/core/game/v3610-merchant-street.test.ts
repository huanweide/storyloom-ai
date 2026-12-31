import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  MERCHANT_MARKUP,
  MERCHANT_MAX_SHOPS,
  buildMerchantStreet,
  buildMerchantShop,
  buildMerchantPrompt,
  haggleVerdict,
  inferMerchantTheme,
  merchantDiscountWord,
  merchantShopName,
  parseMerchantReaction,
  pickMerchants,
  stockMerchantBuy,
  stockMerchantHaggle,
  stockMerchantTalk,
  type MerchantCandidate,
} from "./merchant";
import { applyMoneyChanges, normalizeEconomy, normalizeMerchantBook } from "./economy";

const PEOPLE: MerchantCandidate[] = [
  { name: "顾砚", title: "青阳少主", label: "道侣", score: 45, affinity: 6 },
  { name: "青鸾", title: "大侍女", label: "贴身护卫", score: 3, affinity: 0 },
  { name: "周伯", title: "老仆", label: "相识", score: 2, affinity: 0 },
  { name: "当铺老头", title: "老掌柜", label: "相识", score: 0, affinity: 0 },
  { name: "柳记妇人", title: "柳记东家", label: "相识", score: 0, affinity: 0 },
  { name: "矮胖少年", title: "同门", label: "相识", score: 0, affinity: 0 },
  { name: "花无瑕", title: "少主", label: "相识", score: 1, affinity: 0 },
  { name: "厉无殇", title: "少主", label: "相识", score: 1, affinity: 0 },
  { name: "墨渊", title: "神君", label: "相识", score: 0, affinity: 0 },
  { name: "谢长歌", title: "少主", label: "相识", score: 0, affinity: 0 },
  { name: "扫阁老者", title: "扫阁翁", label: "相识", score: 0, affinity: 0 },
  { name: "送药人", title: "柳记送药人", label: "相识", score: 0, affinity: 0 },
];

describe("v3.61.0 行商街 · 认铺子与选掌柜", () => {
  it("按人物认营生：顾砚卖兵刃、青鸾卖布、柳记卖药、当铺收杂货，陌生名字也能稳定认出", () => {
    expect(inferMerchantTheme("顾砚", "青阳少主")).toBe("arms");
    expect(inferMerchantTheme("青鸾", "大侍女")).toBe("cloth");
    expect(inferMerchantTheme("柳记妇人", "柳记东家")).toBe("herb");
    expect(inferMerchantTheme("当铺老头", "老掌柜")).toBe("curio");
    expect(inferMerchantTheme("矮胖少年", "同门")).toBe("food");
    expect(inferMerchantTheme("新来的药铺掌柜")).toBe("herb");
    expect(inferMerchantTheme("卖花姑娘")).toBe("adorn");
    expect(inferMerchantTheme("铁匠")).toBe("arms");
    expect(inferMerchantTheme("书斋先生")).toBe("books");
    const a = inferMerchantTheme("不知名的人");
    expect(inferMerchantTheme("不知名的人")).toBe(a);
    expect(["herb", "food", "cloth", "arms", "adorn", "tea", "curio", "books"]).toContain(a);
  });

  it("铺名：认得的人有定做招牌，生名字按主题配且稳定", () => {
    expect(merchantShopName("顾砚", "arms")).toBe("青砚剑斋");
    expect(merchantShopName("当铺老头", "curio")).toBe("当古斋");
    expect(merchantShopName("柳记妇人", "herb")).toBe("柳记药铺");
    expect(merchantShopName("青鸾", "cloth")).toBe("青鸾绣坊");
    expect(merchantShopName("阿九", "herb")).toBe(merchantShopName("阿九", "herb"));
    expect(merchantShopName("阿九", "herb").length).toBeGreaterThan(1);
  });

  it("选掌柜：最多六位、营生不重样、优先有铺子气质与交情的人，重复名字只留一个", () => {
    const picked = pickMerchants([...PEOPLE, { name: "顾砚", title: "重复" }]);
    expect(picked.length).toBe(MERCHANT_MAX_SHOPS);
    expect(new Set(picked.map((p) => p.name)).size).toBe(picked.length);
    const themes = picked.map((p) => inferMerchantTheme(p.name, p.title));
    expect(new Set(themes).size).toBe(picked.length);
    expect(picked.map((p) => p.name)).toContain("柳记妇人");
    expect(picked.map((p) => p.name)).toContain("当铺老头");
    expect(picked.map((p) => p.name)).toContain("顾砚");
    expect(picked.map((p) => p.name)).toContain("周伯");
    // 同一份名单两次排序完全一致
    expect(pickMerchants(PEOPLE).map((p) => p.name)).toEqual(picked.map((p) => p.name));
  });

  it("候选不足六位时有多少摆多少，不会凭空造人", () => {
    const tiny = pickMerchants([{ name: "甲" }, { name: "乙" }]);
    expect(tiny.length).toBe(2);
    expect(pickMerchants([])).toEqual([]);
  });
});

describe("v3.61.0 行商街 · 铺子、货架与余货", () => {
  const cand = PEOPLE[0];

  it("每间铺子五样货、五样各不同，价钱=基价×物价系数×掌柜加价，余货 2–5 件", () => {
    const shop = buildMerchantShop(cand, undefined, 1, 1);
    expect(shop.shopName).toBe("青砚剑斋");
    expect(shop.theme).toBe("arms");
    expect(shop.keeper).toBe("顾砚");
    expect(shop.goods.length).toBe(5);
    expect(new Set(shop.goods.map((g) => g.name)).size).toBe(5);
    expect(shop.deal).toBeNull();
    for (const g of shop.goods) {
      expect(g.price).toBeGreaterThan(0);
      expect(Number.isInteger(g.price)).toBe(true);
      expect(g.stock).toBeGreaterThanOrEqual(2);
      expect(g.stock).toBeLessThanOrEqual(5);
      expect(g.stock).toBe(g.baseStock);
      expect(g.listPrice).toBeUndefined();
    }
    const dearer = buildMerchantShop(cand, undefined, 1, 2);
    const cheap = buildMerchantShop(cand, undefined, 1, 0.5);
    const base = buildMerchantShop(cand, undefined, 1, 1);
    const gName = base.goods[0].name;
    const p1 = base.goods.find((g) => g.name === gName)!.price;
    const p2 = dearer.goods.find((g) => g.name === gName)!.price;
    const pc = cheap.goods.find((g) => g.name === gName)!.price;
    expect(p2).toBeGreaterThan(p1);
    expect(pc).toBeLessThan(p1);
    expect(MERCHANT_MARKUP).toBeGreaterThan(1);
  });

  it("本轮买过的货会扣余货，下一轮自动补满；别的轮次的旧账不影响今天", () => {
    const fresh = buildMerchantShop(cand, undefined, 3, 1);
    const name = fresh.goods[0].name;
    const before = fresh.goods[0].stock;
    const bought = buildMerchantShop(cand, { roundBought: { round: 3, items: { [name]: 2 } } }, 3, 1);
    expect(bought.goods[0].stock).toBe(before - 2);
    expect(bought.boughtToday).toBe(2);
    const nextRound = buildMerchantShop(cand, { roundBought: { round: 3, items: { [name]: 2 } } }, 4, 1);
    expect(nextRound.goods[0].stock).toBe(before);
    expect(nextRound.boughtToday).toBe(0);
  });

  it("掌柜应下的折扣：整间铺子都折、原价留档、到期就收回去", () => {
    const base = buildMerchantShop(cand, undefined, 2, 1);
    const dealShop = buildMerchantShop(cand, { deal: { factor: 0.8, untilRound: 3 } }, 2, 1);
    expect(dealShop.deal).toEqual({ factor: 0.8, untilRound: 3 });
    for (const g of dealShop.goods) {
      const orig = base.goods.find((x) => x.name === g.name)!;
      expect(g.price).toBe(Math.max(1, Math.round(orig.price * 0.8)));
      expect(g.listPrice).toBe(orig.price);
    }
    const lastRound = buildMerchantShop(cand, { deal: { factor: 0.8, untilRound: 3 } }, 3, 1);
    expect(lastRound.deal).not.toBeNull();
    const expired = buildMerchantShop(cand, { deal: { factor: 0.8, untilRound: 3 } }, 4, 1);
    expect(expired.deal).toBeNull();
    expect(expired.goods.every((g) => g.listPrice === undefined)).toBe(true);
  });

  it("熟客：累计买满三件才算；只聊不买不算熟客，但回来时掌柜还记得上一句", () => {
    const once = buildMerchantShop(cand, { boughtTotal: 1, lastLine: "下回还来啊。" }, 2, 1);
    expect(once.regular).toBe(false);
    expect(once.lastLine).toBe("下回还来啊。");
    expect(buildMerchantShop(cand, { talks: 4, boughtTotal: 2 }, 2, 1).regular).toBe(false);
    const regular = buildMerchantShop(cand, { talks: 2, boughtTotal: 3, spentTotal: 180 }, 2, 1);
    expect(regular.regular).toBe(true);
    expect(regular.talks).toBe(2);
    expect(regular.boughtTotal).toBe(3);
    expect(regular.spentTotal).toBe(180);
    expect(regular.greeting).toContain("熟客");
  });

  it("一轮只应一次价：已经讲过的这一轮 haggled=true，下一轮重新可讲", () => {
    expect(buildMerchantShop(cand, {}, 5, 1).haggled).toBe(false);
    expect(buildMerchantShop(cand, { lastHaggleRound: 5 }, 5, 1).haggled).toBe(true);
    expect(buildMerchantShop(cand, { lastHaggleRound: 5 }, 6, 1).haggled).toBe(false);
  });

  it("整条街：给一份名单就长出各自的铺子，货与招牌不串门", () => {
    const street = buildMerchantStreet(PEOPLE, undefined, 1, 1);
    expect(street.length).toBe(MERCHANT_MAX_SHOPS);
    expect(new Set(street.map((s) => s.id)).size).toBe(street.length);
    expect(new Set(street.map((s) => s.theme)).size).toBe(street.length);
    for (const s of street) {
      expect(s.goods.length).toBe(5);
      expect(s.glyph.length).toBe(1);
      expect(s.greeting.length).toBeGreaterThan(4);
    }
    expect(street.find((s) => s.keeper === "顾砚")?.shopName).toBe("青砚剑斋");
  });
});

describe("v3.61.0 行商街 · 讲价", () => {
  it("交情越深、越熟，掌柜越容易松口；情面再大也有上限", () => {
    const cold = haggleVerdict({ keeper: "顾砚", round: 1, score: 0, affinity: 0, talks: 0, boughtTotal: 0, roll: 0.5 });
    const warm = haggleVerdict({ keeper: "顾砚", round: 1, score: 45, affinity: 6, talks: 5, boughtTotal: 6, roll: 0.5 });
    expect(cold.chance).toBeLessThan(warm.chance);
    expect(cold.granted).toBe(false);
    expect(warm.granted).toBe(true);
    const maxed = haggleVerdict({ keeper: "顾砚", round: 1, score: 100, affinity: 20, talks: 50, boughtTotal: 50 });
    expect(maxed.chance).toBeLessThanOrEqual(0.92);
    const hostile = haggleVerdict({ keeper: "顾砚", round: 1, score: -40, affinity: -8, talks: 0, boughtTotal: 0 });
    expect(hostile.chance).toBeGreaterThanOrEqual(0.08);
  });

  it("成了看情分给档：交情厚让到八折，交情薄抹个零头九折；没成一分不让", () => {
    const big = haggleVerdict({ keeper: "顾砚", round: 2, score: 45, affinity: 6, talks: 2, boughtTotal: 3, roll: 0 });
    expect(big.granted).toBe(true);
    expect(big.tier).toBe("big");
    expect(big.factor).toBe(0.8);
    const small = haggleVerdict({ keeper: "路人", round: 2, score: 0, affinity: 0, talks: 0, boughtTotal: 0, roll: 0 });
    expect(small.granted).toBe(true);
    expect(small.tier).toBe("small");
    expect(small.factor).toBe(0.9);
    const no = haggleVerdict({ keeper: "顾砚", round: 2, score: 45, affinity: 6, talks: 2, boughtTotal: 3, roll: 0.999 });
    expect(no.granted).toBe(false);
    expect(no.tier).toBe("no");
    expect(no.factor).toBe(1);
  });

  it("不注入骰子时，同一位掌柜同一轮结果稳定，下一轮重新掷", () => {
    const a = haggleVerdict({ keeper: "青鸾", round: 4, score: 3, talks: 1, boughtTotal: 0 });
    const b = haggleVerdict({ keeper: "青鸾", round: 4, score: 3, talks: 1, boughtTotal: 0 });
    expect(a).toEqual(b);
    expect(a.roll).toBeGreaterThanOrEqual(0);
    expect(a.roll).toBeLessThan(1);
    // 骰子只看掌柜与轮次：搭话/买货不会把同一轮的手气改坏，只会抬高成的机会
    const moreTalks = haggleVerdict({ keeper: "青鸾", round: 4, score: 3, talks: 3, boughtTotal: 2 });
    expect(moreTalks.roll).toBe(a.roll);
    expect(moreTalks.chance).toBeGreaterThan(a.chance);
  });

  it("深交（夫妻/道侣）开口多半能成：顾砚第一轮空手来也愿让到八折", () => {
    const v = haggleVerdict({ keeper: "顾砚", round: 1, score: 45, affinity: 6, talks: 0, boughtTotal: 0 });
    expect(v.roll).toBeLessThan(v.chance);
    expect(v.granted).toBe(true);
    expect(v.tier).toBe("big");
    expect(v.factor).toBe(0.8);
  });

  it("折扣中文：八折 / 九折 / 少见折扣带小数；没折扣不说折", () => {
    expect(merchantDiscountWord(0.8)).toBe("八折");
    expect(merchantDiscountWord(0.9)).toBe("九折");
    expect(merchantDiscountWord(1)).toBe("");
    expect(merchantDiscountWord(null)).toBe("");
    expect(merchantDiscountWord(0.75)).toContain("7.5");
  });
});

describe("v3.61.0 行商街 · 保底台词、解析与提示词", () => {
  const cand = PEOPLE[0];
  const shop = buildMerchantShop(cand, undefined, 1, 1);

  it("保底台词各有味道：搭话有来有回；讲价让利说八折、不松口不答应；买货说清件数与实付", () => {
    const talk = stockMerchantTalk(shop);
    expect(talk.npcSay.length).toBeGreaterThan(6);
    expect(talk.npcBody.length).toBeGreaterThan(6);
    expect(talk.mood.length).toBeGreaterThan(0);
    const big = haggleVerdict({ keeper: "顾砚", round: 1, score: 45, affinity: 6, boughtTotal: 3, roll: 0 });
    const bigLine = stockMerchantHaggle(shop, big);
    expect(bigLine.npcSay).toContain("八折");
    expect(bigLine.npcSay).toContain("下一轮");
    const no = haggleVerdict({ keeper: "顾砚", round: 1, score: 45, affinity: 6, boughtTotal: 3, roll: 0.999 });
    const denyLine = stockMerchantHaggle(shop, no);
    expect(denyLine.npcSay).not.toContain("八折");
    expect(denyLine.npcSay).toContain("小本买卖");
    const dealShop = buildMerchantShop(cand, { deal: { factor: 0.8, untilRound: 2 } }, 1, 1);
    const buyLine = stockMerchantBuy(dealShop, dealShop.goods[0].name, 1, 99, "灵石");
    expect(buyLine.npcSay).toContain("折后");
    expect(buyLine.npcSay).toContain("99");
    const plainLine = stockMerchantBuy(shop, shop.goods[0].name, 2, 120, "灵石");
    expect(plainLine.npcSay).toContain("2");
    expect(plainLine.npcSay).toContain("120");
  });

  it("掌柜回的 JSON 无论有没有代码块/前后废话都能收干净；收不到对白就交还 null", () => {
    const raw = '好的：\n```json\n{"npcSay":"「来了？」她抬眼。","npcBody":"手里的剪刀没停。","mood":"清淡"}\n```';
    const r = parseMerchantReaction(raw);
    expect(r).toEqual({ npcSay: "「来了？」她抬眼。", npcBody: "手里的剪刀没停。", mood: "清淡" });
    const alt = parseMerchantReaction('{"say":"嗯。","body":"点头。","feeling":"平静"}');
    expect(alt?.npcSay).toBe("嗯。");
    expect(alt?.npcBody).toBe("点头。");
    expect(alt?.mood).toBe("平静");
    expect(parseMerchantReaction("今天天气不错")).toBeNull();
    expect(parseMerchantReaction('{"npcSay":""}')).toBeNull();
    expect(parseMerchantReaction("{坏掉的 json")).toBeNull();
    expect(parseMerchantReaction(null)).toBeNull();
    const long = parseMerchantReaction(JSON.stringify({ npcSay: "话".repeat(500), npcBody: "动".repeat(500), mood: "情绪".repeat(20) }));
    expect(long!.npcSay.length).toBeLessThanOrEqual(300);
    expect(long!.npcBody.length).toBeLessThanOrEqual(240);
    expect(long!.mood.length).toBeLessThanOrEqual(12);
  });

  it("提示词把掌柜当人：带人设、玩家身份、关系、旧事、铺子货架与事实；严禁把熟客写成陌生人", () => {
    const known = buildMerchantPrompt({
      mode: "haggle", me: "阮白", keeper: "顾砚", shopName: "青砚剑斋", themeLabel: "兵刃", tagline: "炉火虽歇。",
      personaLine: "你是顾砚，青阳少主。", playerLine: "阮白，神宫炉鼎。", relationNote: "道侣，誓约情深。", historyLine: "你们近来在揽月殿同住。",
      stranger: false, goodsLine: "青钢长剑（每柄170灵石，余3柄）", memoryLine: "此前买过3件；已是熟客。", factLine: "你答应按八折卖。",
    });
    expect(known.system).toContain("顾砚");
    expect(known.system).toContain("青砚剑斋");
    expect(known.system).toContain("顾砚，青阳少主");
    expect(known.system).toContain("不许写成素不相识");
    expect(known.system).toContain("不能改口");
    expect(known.user).toContain("阮白，神宫炉鼎");
    expect(known.user).toContain("道侣，誓约情深");
    expect(known.user).toContain("揽月殿");
    expect(known.user).toContain("青钢长剑");
    expect(known.user).toContain("熟客");
    expect(known.user).toContain("八折");
    expect(known.user).not.toContain("素未谋面");
  });

  it("素未谋面的客人：提示词要求客气疏离、不自来熟，但也不无故逐客", () => {
    const fresh = buildMerchantPrompt({
      mode: "talk", me: "阮白", keeper: "神秘掌柜", shopName: "百草庐", themeLabel: "药铺", tagline: "药香。",
      stranger: true, goodsLine: "止血草", memoryLine: "头一回来。", factLine: "对方来搭话。",
    });
    expect(fresh.system).toContain("素未谋面");
    expect(fresh.system).toContain("别自来熟");
    expect(fresh.system).toContain("不无故逐客");
  });
});

describe("v3.61.0 行商街 · 账本、扣款与接线", () => {
  it("钱囊只走 applyMoneyChanges：扣款成功才带中文回执，余额不足不透支", () => {
    const wallet = { currency: "灵石", amount: 500 };
    const ok = applyMoneyChanges(wallet, [{ who: "主角", delta: -72, reason: "在「青砚剑斋」买青钢长剑×1" }]);
    expect(ok.rejected).toEqual([]);
    expect(ok.next.amount).toBe(428);
    const fail = applyMoneyChanges(wallet, [{ who: "主角", delta: -9999, reason: "买贵重物品" }]);
    expect(fail.next.amount).toBe(500);
    expect(fail.rejected.length).toBeGreaterThan(0);
    expect(String(fail.rejected[0]?.why || "")).toMatch(/不够|不足|透支|余额/);
  });

  it("经济账本收得干净：聊天/买卖/折扣/上回的话都留住；坏数据丢掉，旧存档无 merchant 时不乱加", () => {
    const raw = {
      wallet: { currency: "银两", amount: 320 }, priceScale: 1.2,
      merchant: { shops: {
        "顾砚": {
          talks: 2.9, boughtTotal: -3, spentTotal: 88, lastLine: "  下回还来。  ",
          roundBought: { round: 3, items: { "青钢长剑": 2, "坏货": -1, "空": 0 } },
          deal: { factor: 0.8, untilRound: 4 }, lastHaggleRound: 3, lastTalkRound: 3, garbage: "x",
        },
        "坏掌柜": "不是对象",
      } },
    };
    const book = normalizeMerchantBook(raw.merchant)!;
    expect(Object.keys(book.shops)).toEqual(["顾砚"]);
    const m = book.shops["顾砚"];
    expect(m.talks).toBe(2);
    expect(m.boughtTotal).toBe(0);
    expect(m.lastLine).toBe("下回还来。");
    expect(m.roundBought).toEqual({ round: 3, items: { "青钢长剑": 2 } });
    expect(m.deal).toEqual({ factor: 0.8, untilRound: 4 });
    expect((m as unknown as Record<string, unknown>).garbage).toBeUndefined();
    const badDeal = normalizeMerchantBook({ shops: { 某: { deal: { factor: 9, untilRound: 2 }, roundBought: { round: "x", items: {} } } } })!;
    expect(badDeal.shops["某"].deal).toBeUndefined();
    expect(badDeal.shops["某"].roundBought).toBeUndefined();
    expect(normalizeMerchantBook("x")).toBeUndefined();
    expect(normalizeMerchantBook({ shops: [] })).toBeUndefined();

    const eco = normalizeEconomy(raw);
    expect(eco.wallet).toEqual({ currency: "银两", amount: 320 });
    expect(eco.priceScale).toBe(1.2);
    expect(eco.merchant?.shops["顾砚"].talks).toBe(2);

    const plain = normalizeEconomy(undefined);
    expect(plain.wallet).toEqual({ currency: "灵石", amount: 500 });
    expect(plain.priceScale).toBe(1);
    expect(plain.merchant).toBeUndefined();
    expect(normalizeEconomy({ wallet: { currency: "灵石", amount: 10 }, merchant: { shops: {} } }).merchant).toBeUndefined();
  });

  it("路由把行商做成真账：GET 现算街、POST 三件事、扣钱/记事件/写账本都不缺", () => {
    const route = readFileSync(resolve(__dirname, "../../app/api/game/world/merchant/route.ts"), "utf8");
    expect(route).toContain('action === "talk"');
    expect(route).toContain('action === "haggle"');
    expect(route).toContain("buildMerchantStreet(");
    expect(route).toContain("buildNpcKnowledge(");
    expect(route).toContain("resolveTies(");
    expect(route).toContain("buildMerchantPrompt(");
    expect(route).toContain("parseMerchantReaction(");
    expect(route).toContain("stockMerchantTalk(");
    expect(route).toContain("stockMerchantHaggle(");
    expect(route).toContain("stockMerchantBuy(");
    expect(route).toContain("haggleVerdict(");
    expect(route).toContain("applyMoneyChanges(");
    expect(route).toContain('kind: "trade"');
    expect(route).toContain('weight: "notable"');
    expect(route).toContain("lastHaggleRound === ctx.round");
    expect(route).toContain("appendEvent(");
    expect(route).toContain("trade.settle(");
    expect(route).not.toContain("prisma.gameSession.update");
    expect(route).toContain("completeText(");
    expect(route).toContain("钱不够");
    expect(route).toContain("receipt: { name: good.name, qty, unit, total, currency: cur }");
  });

  it("前端：钱囊里有行商街入口，面板挂到 body、有街景/店铺/搭话/讲价/买货/回执/钱包同步", () => {
    const money = readFileSync(resolve(__dirname, "../../components/game/saga/MoneyPanel.tsx"), "utf8");
    expect(money).toContain('import { MerchantPanel } from "./MerchantPanel"');
    expect(money).toContain('import { createPortal } from "react-dom"');
    expect(money).toContain("ec-merchant-go");
    expect(money).toContain("逛行商街");
    expect(money).toContain("createPortal(");
    expect(money).toContain("document.body");
    expect(money).toContain("onWallet");
    const ui = readFileSync(resolve(__dirname, "../../components/game/saga/MerchantPanel.tsx"), "utf8");
    expect(ui).toContain("/api/game/world/merchant");
    expect(ui).toContain('data-act="talk"');
    expect(ui).toContain('data-act="haggle"');
    expect(ui).toContain("data-buy=");
    expect(ui).toContain('action: "buy"');
    expect(ui).toContain("data-theme=");
    expect(ui).toContain("mn-panel-open");
    expect(ui).toContain("receipt");
    expect(ui).toContain("onWallet?.(j.wallet)");
    const css = readFileSync(resolve(__dirname, "../../app/globals.css"), "utf8");
    expect(css).toContain("v3.61.0 · 行商街");
    expect(css).toContain("body.mn-panel-open .nv-gbar-dock{display:none!important}");
    expect(css).toContain("width:min(940px,calc(100vw - 500px))");
    expect(css).toContain(".mn-panel *{box-sizing:border-box}");
  });
});
