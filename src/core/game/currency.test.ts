import { describe, expect, it } from "vitest";
import {
  ANCHOR_PRICE,
  CURRENCY_NAMES,
  anchorPriceOf,
  applyMoneyChanges,
  clampGeneratedPrice,
  detectCurrency,
  formatMoney,
  normalizePriceScale,
  normalizeWallet,
  parseMoneyReceipt,
  type MoneyChange,
  type MoneyState,
} from "./currency";

describe("detectCurrency 从设定文本认主币", () => {
  it("认得锚价表列出的每一种币名", () => {
    expect(detectCurrency("此界坊市皆以灵石结算。")).toBe("灵石");
    expect(detectCurrency("镖局走货用银两。")).toBe("银两");
    expect(detectCurrency("巷口茶摊只收铜钱。")).toBe("铜钱");
    expect(detectCurrency("西洋商船带来金币。")).toBe("金币");
    expect(detectCurrency("账房先生只认银子。")).toBe("银子");
    expect(detectCurrency("港口钱庄发行金镑。")).toBe("金镑");
    expect(CURRENCY_NAMES).toEqual(["灵石", "银两", "铜钱", "金币", "银子", "金镑"]);
  });

  it("同时出现多种币名时按 CURRENCY_NAMES 的顺序取先者", () => {
    expect(detectCurrency("坊市用银两，也收铜钱。")).toBe("银两");
    expect(detectCurrency("灵石才是硬通货，银两也收。")).toBe("灵石");
    expect(detectCurrency("通用金币，也收银子。")).toBe("金币");
    expect(detectCurrency("先收铜钱，后铸金币。")).toBe("铜钱");
    expect(detectCurrency("银子与金镑并行。")).toBe("银子");
  });

  it("找不到币名、空文本或非字符串时回退灵石", () => {
    expect(detectCurrency("山中无历日，以物易物。")).toBe("灵石");
    expect(detectCurrency("")).toBe("灵石");
    expect(detectCurrency(undefined as unknown as string)).toBe("灵石");
  });
});

describe("normalizePriceScale 宏观物价系数", () => {
  it("缺省与非法值回退 1", () => {
    expect(normalizePriceScale(undefined)).toBe(1);
    expect(normalizePriceScale(null)).toBe(1);
    expect(normalizePriceScale(Number.NaN)).toBe(1);
    expect(normalizePriceScale(Number.POSITIVE_INFINITY)).toBe(1);
    expect(normalizePriceScale("很贵")).toBe(1);
    expect(normalizePriceScale(true)).toBe(1);
    expect(normalizePriceScale({})).toBe(1);
  });

  it("合法数值夹在 0.5–2.0", () => {
    expect(normalizePriceScale(0.3)).toBe(0.5);
    expect(normalizePriceScale(0)).toBe(0.5);
    expect(normalizePriceScale(-3)).toBe(0.5);
    expect(normalizePriceScale(5)).toBe(2);
    expect(normalizePriceScale(2.01)).toBe(2);
    expect(normalizePriceScale(0.5)).toBe(0.5);
    expect(normalizePriceScale(1.5)).toBe(1.5);
    expect(normalizePriceScale(2)).toBe(2);
  });

  it("保留两位小数并接受数字字符串", () => {
    expect(normalizePriceScale(1.236)).toBe(1.24);
    expect(normalizePriceScale(0.6666)).toBe(0.67);
    expect(normalizePriceScale("1.234")).toBe(1.23);
    expect(normalizePriceScale(" 1.25 ")).toBe(1.25);
  });
});

describe("normalizeWallet 钱包归一", () => {
  it("老档没有钱包时按传入币名归零", () => {
    expect(normalizeWallet(undefined)).toEqual({ currency: "灵石", amount: 0 });
    expect(normalizeWallet(undefined, "银两")).toEqual({ currency: "银两", amount: 0 });
    expect(normalizeWallet(null, "金币")).toEqual({ currency: "金币", amount: 0 });
    expect(normalizeWallet("不是钱包", "铜钱")).toEqual({ currency: "铜钱", amount: 0 });
  });

  it("已有钱包保留其币名，缺失或空白币名才回退", () => {
    expect(normalizeWallet({ currency: "金币", amount: 1250 })).toEqual({ currency: "金币", amount: 1250 });
    expect(normalizeWallet({ currency: "银两", amount: 80 }, "金币")).toEqual({ currency: "银两", amount: 80 });
    expect(normalizeWallet({ amount: 20 }, "铜钱")).toEqual({ currency: "铜钱", amount: 20 });
    expect(normalizeWallet({ currency: "  ", amount: 20 }, "铜钱")).toEqual({ currency: "铜钱", amount: 20 });
  });

  it("amount 归一到非负整数", () => {
    expect(normalizeWallet({ currency: "银两", amount: 12.6 })).toEqual({ currency: "银两", amount: 13 });
    expect(normalizeWallet({ currency: "银两", amount: "88.4" })).toEqual({ currency: "银两", amount: 88 });
    expect(normalizeWallet({ currency: "银两", amount: -50 })).toEqual({ currency: "银两", amount: 0 });
    expect(normalizeWallet({ currency: "银两", amount: Number.NaN })).toEqual({ currency: "银两", amount: 0 });
    expect(normalizeWallet({ currency: "银两", amount: Number.POSITIVE_INFINITY })).toEqual({ currency: "银两", amount: 0 });
    expect(normalizeWallet({ currency: "银两", amount: "很多" })).toEqual({ currency: "银两", amount: 0 });
  });

  it("兼容旧版直接存数字余额的形态，极小数封顶在安全整数", () => {
    expect(normalizeWallet(300, "银两")).toEqual({ currency: "银两", amount: 300 });
    expect(normalizeWallet({ currency: "银两", amount: 1e30 })).toEqual({
      currency: "银两",
      amount: Number.MAX_SAFE_INTEGER,
    });
  });
});

describe("anchorPriceOf 锚价 × 品级 × 物价系数", () => {
  it("一档、系数 1 时就是锚价表上的底价", () => {
    expect(anchorPriceOf("food")).toBe(30);
    expect(anchorPriceOf("cloth")).toBe(300);
    expect(anchorPriceOf("weapon")).toBe(30000);
    expect(anchorPriceOf("medicine")).toBe(80);
    expect(anchorPriceOf("book")).toBe(200);
    expect(anchorPriceOf("service")).toBe(50);
    expect(anchorPriceOf("custom")).toBe(100);
    expect(ANCHOR_PRICE.food).toBe(30);
    expect(ANCHOR_PRICE.weapon).toBe(30000);
  });

  it("品级每升一档加五成，tier 夹在 1–5", () => {
    expect(anchorPriceOf("food", 2)).toBe(45);
    expect(anchorPriceOf("food", 3)).toBe(60);
    expect(anchorPriceOf("food", 5)).toBe(90);
    expect(anchorPriceOf("food", 9)).toBe(90);
    expect(anchorPriceOf("food", 0)).toBe(30);
    expect(anchorPriceOf("food", -4)).toBe(30);
    expect(anchorPriceOf("food", Number.NaN)).toBe(30);
    expect(anchorPriceOf("food", 1.5)).toBe(38);
  });

  it("物价系数生效并先归一，结果四舍五入", () => {
    expect(anchorPriceOf("food", 1, 0.5)).toBe(15);
    expect(anchorPriceOf("food", 1, 2)).toBe(60);
    expect(anchorPriceOf("food", 1, 0.3)).toBe(15);
    expect(anchorPriceOf("food", 1, 5)).toBe(60);
    expect(anchorPriceOf("cloth", 2, 1.5)).toBe(675);
    expect(anchorPriceOf("weapon", 5, 2)).toBe(180000);
    expect(anchorPriceOf("medicine", 2, 1.33)).toBe(160);
    expect(anchorPriceOf("book", 1, Number.NaN)).toBe(200);
  });
});

describe("clampGeneratedPrice 把模型报价夹回锚价的 0.3–3 倍", () => {
  it("低于下限抬到下限，高于上限压到上限，区间内保留并取整", () => {
    expect(clampGeneratedPrice(10000, "food")).toBe(90);
    expect(clampGeneratedPrice(1, "food")).toBe(9);
    expect(clampGeneratedPrice(30, "food")).toBe(30);
    expect(clampGeneratedPrice(45.4, "food")).toBe(45);
    expect(clampGeneratedPrice(45.6, "food")).toBe(46);
    expect(clampGeneratedPrice(0, "food")).toBe(9);
    expect(clampGeneratedPrice(-500, "food")).toBe(9);
  });

  it("按品级与物价系数算出的锚价同步缩放边界", () => {
    // 食粮二品：锚价 45，下限 13.5，上限 135
    expect(clampGeneratedPrice(1000, "food", 2)).toBe(135);
    expect(clampGeneratedPrice(1, "food", 2)).toBe(14);
    // 布衣二品、系数 1.5：锚价 675，下限 202.5，上限 2025
    expect(clampGeneratedPrice(99999, "cloth", 2, 1.5)).toBe(2025);
    expect(clampGeneratedPrice(1, "cloth", 2, 1.5)).toBe(203);
    // 物价系数 0.3 先归一到 0.5：食粮锚价 15，上下限 4.5 / 45
    expect(clampGeneratedPrice(1000, "food", 1, 0.3)).toBe(45);
    expect(clampGeneratedPrice(1, "food", 1, 0.3)).toBe(5);
  });

  it("非法报价回退到当前锚价", () => {
    expect(clampGeneratedPrice(Number.NaN, "food")).toBe(30);
    expect(clampGeneratedPrice(Number.POSITIVE_INFINITY, "food")).toBe(30);
    expect(clampGeneratedPrice(Number.NEGATIVE_INFINITY, "weapon", 2)).toBe(45000);
    expect(clampGeneratedPrice("100" as unknown as number, "cloth")).toBe(300);
    expect(clampGeneratedPrice(undefined as unknown as number, "book")).toBe(200);
  });
});

describe("formatMoney 金额与单位", () => {
  it("默认用文，显式币名照用", () => {
    expect(formatMoney(1250)).toBe("1250 文");
    expect(formatMoney(0)).toBe("0 文");
    expect(formatMoney(1250, "灵石")).toBe("1250 灵石");
    expect(formatMoney(88, "银两")).toBe("88 银两");
    expect(formatMoney(88, "  ")).toBe("88 文");
  });

  it("对非法或带小数的金额保持整数格式", () => {
    expect(formatMoney(12.6, "铜钱")).toBe("13 铜钱");
    expect(formatMoney(-50, "金币")).toBe("0 金币");
    expect(formatMoney(Number.NaN)).toBe("0 文");
  });
});

describe("parseMoneyReceipt 解析最后一行 MONEY 回执", () => {
  it("解析正常回执并保留理由", () => {
    const raw = [
      "主角在坊市转了一圈，买好干粮便回客栈。",
      'MONEY|{"changes":[{"who":"主角","delta":-30,"reason":"买了干粮"}]}',
    ].join("\n");
    expect(parseMoneyReceipt(raw)).toEqual([{ who: "主角", delta: -30, reason: "买了干粮" }]);
  });

  it("支持多笔收支、正负零与边界金额，reason 可省略", () => {
    const raw = [
      'MONEY|{"changes":[',
      '{"who":"主角","delta":999999,"reason":"卖了法宝"},',
      '{"who":"掌柜","delta":-999999},',
      '{"who":"主角","delta":0},',
      '{"who":"主角","delta":-5,"reason":"  "}',
      "]}",
    ].join("");
    expect(parseMoneyReceipt(raw)).toEqual([
      { who: "主角", delta: 999999, reason: "卖了法宝" },
      { who: "掌柜", delta: -999999 },
      { who: "主角", delta: 0 },
      { who: "主角", delta: -5 },
    ]);
  });

  it("容错 markdown 代码围栏、CRLF、行首空白及前后废话", () => {
    const fenced = [
      "好的，结算如下：",
      "```json",
      '  MONEY|{"changes":[{"who":"主角","delta":-30,"reason":"买了干粮"}]}  ',
      "```",
      "愿道友此去平安。",
    ].join("\r\n");
    expect(parseMoneyReceipt(fenced)).toEqual([{ who: "主角", delta: -30, reason: "买了干粮" }]);

    const inline = '先说一句废话。结算：MONEY|{"changes":[{"who":"主角","delta":50}]}，完毕。';
    expect(parseMoneyReceipt(inline)).toEqual([{ who: "主角", delta: 50 }]);
  });

  it("合法空清单返回空数组", () => {
    expect(parseMoneyReceipt('MONEY|{"changes":[]}')).toEqual([]);
    expect(parseMoneyReceipt('```json\r\nMONEY|{"changes":[]}\r\n```')).toEqual([]);
  });

  it("只认最后一行回执", () => {
    const raw = [
      'MONEY|{"changes":[{"who":"主角","delta":-30}]}',
      "中间插一句叙述。",
      'MONEY|{"changes":[{"who":"主角","delta":50,"reason":"卖符"}]}',
    ].join("\n");
    expect(parseMoneyReceipt(raw)).toEqual([{ who: "主角", delta: 50, reason: "卖符" }]);
    expect(parseMoneyReceipt('MONEY|{"changes":[{"who":"主角","delta":50}]}\nMONEY|{坏掉')).toBeNull();
  });

  it("没有回执、坏 JSON 或非对象一律返回 null", () => {
    expect(parseMoneyReceipt("今日无账。")).toBeNull();
    expect(parseMoneyReceipt("")).toBeNull();
    expect(parseMoneyReceipt(undefined as unknown as string)).toBeNull();
    expect(parseMoneyReceipt("MONEY|没有账目")).toBeNull();
    expect(parseMoneyReceipt('MONEY|{"changes":[{"who":"主角","delta":-30}')).toBeNull();
    expect(parseMoneyReceipt("MONEY|{坏掉}")).toBeNull();
    expect(parseMoneyReceipt('MONEY|[{"who":"主角","delta":-30}]')).toBeNull();
    expect(parseMoneyReceipt('MONEY|{"changes":"没有"}')).toBeNull();
  });

  it("缺 changes 或缺条目字段时整张回执无效", () => {
    expect(parseMoneyReceipt('MONEY|{"changes":null}')).toBeNull();
    expect(parseMoneyReceipt("MONEY|{}")).toBeNull();
    expect(parseMoneyReceipt('MONEY|{"changes":[{"delta":-30}]}')).toBeNull();
    expect(parseMoneyReceipt('MONEY|{"changes":[{"who":"主角"}]}')).toBeNull();
    expect(parseMoneyReceipt('MONEY|{"changes":[{"who":"   ","delta":-30}]}')).toBeNull();
    expect(parseMoneyReceipt('MONEY|{"changes":[null]}')).toBeNull();
    expect(parseMoneyReceipt('MONEY|{"changes":[{"who":"主角","delta":-30,"reason":123}]}')).toBeNull();
  });

  it("delta 必须是 -999999..999999 的整数", () => {
    expect(parseMoneyReceipt('MONEY|{"changes":[{"who":"主角","delta":-999999}]}')).toEqual([
      { who: "主角", delta: -999999 },
    ]);
    expect(parseMoneyReceipt('MONEY|{"changes":[{"who":"主角","delta":-30.5}]}')).toBeNull();
    expect(parseMoneyReceipt('MONEY|{"changes":[{"who":"主角","delta":"-30"}]}')).toBeNull();
    expect(parseMoneyReceipt('MONEY|{"changes":[{"who":"主角","delta":1000000}]}')).toBeNull();
    expect(parseMoneyReceipt('MONEY|{"changes":[{"who":"主角","delta":-1000000}]}')).toBeNull();
    expect(parseMoneyReceipt('MONEY|{"changes":[{"who":"主角","delta":null}]}')).toBeNull();
  });
});

describe("applyMoneyChanges 逐笔过账，不透支", () => {
  const wallet: MoneyState = { currency: "银两", amount: 100 };

  it("主角的收入与支出都入账，原 state 不被修改", () => {
    const changes: MoneyChange[] = [
      { who: "主角", delta: 30, reason: "卖药" },
      { who: "主角", delta: -20, reason: "吃面" },
      { who: "主角", delta: -70, reason: "买书" },
    ];
    const result = applyMoneyChanges(wallet, changes);
    expect(result.next).toEqual({ currency: "银两", amount: 40 });
    expect(result.accepted).toEqual(changes);
    expect(result.rejected).toEqual([]);
    expect(wallet).toEqual({ currency: "银两", amount: 100 });
    expect(result.next).not.toBe(wallet);
  });

  it("恰好花光可以，支出超过余额则整笔拒绝并说明余额不足", () => {
    expect(applyMoneyChanges(wallet, [{ who: "主角", delta: -100 }]).next.amount).toBe(0);

    const result = applyMoneyChanges(wallet, [
      { who: "主角", delta: -80, reason: "买粮" },
      { who: "主角", delta: -30, reason: "买剑穗" },
    ]);
    expect(result.next).toEqual({ currency: "银两", amount: 20 });
    expect(result.accepted).toEqual([{ who: "主角", delta: -80, reason: "买粮" }]);
    expect(result.rejected).toEqual([
      { who: "主角", delta: -30, reason: "买剑穗", why: "余额不足" },
    ]);
  });

  it("余额不足只拒那笔支出，之后合法收入仍照常入账", () => {
    const result = applyMoneyChanges(wallet, [
      { who: "主角", delta: -101 },
      { who: "主角", delta: 40 },
    ]);
    expect(result.next.amount).toBe(140);
    expect(result.accepted).toEqual([{ who: "主角", delta: 40 }]);
    expect(result.rejected).toHaveLength(1);
    expect(result.rejected[0].why).toBe("余额不足");
  });

  it("旁人的收支完全忽略，即便数额非法或巨大也不进两个清单", () => {
    const changes: MoneyChange[] = [
      { who: "掌柜", delta: -1000 },
      { who: "主角", delta: 20 },
      { who: "掌柜", delta: 999 },
      { who: "主角的同门", delta: 1.5 },
    ];
    const result = applyMoneyChanges(wallet, changes);
    expect(result.next).toEqual({ currency: "银两", amount: 120 });
    expect(result.accepted).toEqual([{ who: "主角", delta: 20 }]);
    expect(result.rejected).toEqual([]);
  });

  it("ownerName 可指定为其他人", () => {
    const result = applyMoneyChanges(
      wallet,
      [
        { who: "李四", delta: -20, reason: "买干粮" },
        { who: "主角", delta: 999, reason: "旁人入账不算" },
      ],
      "李四",
    );
    expect(result.next).toEqual({ currency: "银两", amount: 80 });
    expect(result.accepted).toEqual([{ who: "李四", delta: -20, reason: "买干粮" }]);
    expect(result.rejected).toEqual([]);
  });

  it("非法 delta 一律拒绝且不动余额", () => {
    const bad: MoneyChange[] = [
      { who: "主角", delta: 1.5 },
      { who: "主角", delta: Number.NaN },
      { who: "主角", delta: Number.POSITIVE_INFINITY },
      { who: "主角", delta: "-30" as unknown as number },
    ];
    const result = applyMoneyChanges(wallet, bad);
    expect(result.next).toEqual(wallet);
    expect(result.accepted).toEqual([]);
    expect(result.rejected).toHaveLength(4);
    for (const item of result.rejected) {
      expect(item.why).toBe("金额必须为整数");
    }
    expect(result.rejected[0]).toEqual({ who: "主角", delta: 1.5, why: "金额必须为整数" });
  });

  it("delta 为 0 是合法整数，入账但不改余额", () => {
    const result = applyMoneyChanges(wallet, [{ who: "主角", delta: 0, reason: "抹零" }]);
    expect(result.next.amount).toBe(100);
    expect(result.accepted).toEqual([{ who: "主角", delta: 0, reason: "抹零" }]);
    expect(result.rejected).toEqual([]);
  });

  it("初始余额先归一到非负整数，入账后不会出现负数或小数", () => {
    expect(applyMoneyChanges({ currency: "铜钱", amount: 12.6 }, []).next).toEqual({
      currency: "铜钱",
      amount: 13,
    });
    expect(applyMoneyChanges({ currency: "铜钱", amount: -50 }, []).next).toEqual({
      currency: "铜钱",
      amount: 0,
    });
    const result = applyMoneyChanges({ currency: "铜钱", amount: -50 }, [{ who: "主角", delta: 8 }]);
    expect(result.next).toEqual({ currency: "铜钱", amount: 8 });
    expect(Number.isInteger(result.next.amount)).toBe(true);
  });

  it("入账超过安全整数上限时拒绝，避免余额失真", () => {
    const rich: MoneyState = { currency: "灵石", amount: Number.MAX_SAFE_INTEGER };
    const result = applyMoneyChanges(rich, [
      { who: "主角", delta: 1, reason: "再赚一文" },
      { who: "主角", delta: -1, reason: "花掉一文" },
    ]);
    expect(result.next.amount).toBe(Number.MAX_SAFE_INTEGER - 1);
    expect(result.accepted).toEqual([{ who: "主角", delta: -1, reason: "花掉一文" }]);
    expect(result.rejected).toEqual([
      { who: "主角", delta: 1, reason: "再赚一文", why: "余额超出上限" },
    ]);
  });
});
