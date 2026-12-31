import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  STARTING_MONEY, buildEconomyBoard, normalizeEconomy, settleMoneyReceipt, formatMoney, anchorPriceOf,
} from "./economy";
import { parseGameOutput } from "./game-prompts";
import { composeOutwardLook, normalizeExplicitLevel, EXPLICIT_LEVEL_LABEL } from "./outfit-shot";
import { normalizeAttire } from "./attire";

const SRC = resolve(__dirname, "../..");
const read = (p: string) => readFileSync(resolve(SRC, p), "utf8");

describe("v3.49.0 P5 · 经济层（钱包 / 物价 / 钱财回执）", () => {
  it("老档没有经济账：发开局盘缠 500 文，主币按世界文本认", () => {
    const e = normalizeEconomy(undefined, "此界通用银两与铜钱，寻常人家使碎银。");
    expect(e.wallet.amount).toBe(STARTING_MONEY);
    expect(e.wallet.currency).toBe("银两");
    expect(e.priceScale).toBe(1);
    expect(normalizeEconomy(undefined, "只有贝壳")?.wallet.currency).toBe("灵石");
  });

  it("已有钱包保留币名与余额；非法系数夹回 0.5–2.0", () => {
    const e = normalizeEconomy({ wallet: { currency: "灵石", amount: 1234 }, priceScale: 5 });
    expect(e.wallet).toEqual({ currency: "灵石", amount: 1234 });
    expect(e.priceScale).toBe(2);
    expect(normalizeEconomy({ priceScale: 0.1 }).priceScale).toBe(0.5);
  });

  it("MONEY 回执：进账与花销都过账，透支整笔拒绝", () => {
    const econ = normalizeEconomy({ wallet: { currency: "银两", amount: 100 } });
    const spent = settleMoneyReceipt(econ, '{"changes":[{"who":"主角","delta":-30,"reason":"买了干粮"}]}');
    expect(spent.economy.wallet.amount).toBe(70);
    expect(spent.accepted).toHaveLength(1);
    const earn = settleMoneyReceipt(spent.economy, '{"changes":[{"who":"主角","delta":120,"reason":"卖药"}]}');
    expect(earn.economy.wallet.amount).toBe(190);
    const broke = settleMoneyReceipt(econ, '{"changes":[{"who":"主角","delta":-9999,"reason":"买宝剑"}]}');
    expect(broke.economy.wallet.amount).toBe(100);
    expect(broke.rejected[0]?.why).toBe("余额不足");
  });

  it("别人的钱只进叙事，不进主角钱包；没有回执则分文不动", () => {
    const econ = normalizeEconomy({ wallet: { currency: "银两", amount: 100 } });
    const res = settleMoneyReceipt(econ, '{"changes":[{"who":"顾砚","delta":-500,"reason":"请客"}]}');
    expect(res.economy.wallet.amount).toBe(100);
    expect(res.accepted).toHaveLength(0);
    expect(settleMoneyReceipt(econ, null).economy.wallet.amount).toBe(100);
  });

  it("银钱段：主币、余额、锚价（× 物价系数）与回执格式都写给模型", () => {
    const econ = normalizeEconomy({ wallet: { currency: "灵石", amount: 800 }, priceScale: 2 });
    const text = buildEconomyBoard(econ);
    expect(text).toContain("灵石");
    expect(text).toContain("800");
    expect(text).toContain("吃食 60");
    expect(text).toContain("兵刃 60000");
    expect(text).toContain("MONEY|");
    expect(text).toContain("钱财回执");
    expect(text).toContain("钱不够就是买不起");
    expect(formatMoney(1250)).toContain("1250");
    expect(anchorPriceOf("food", 1, 2)).toBe(60);
  });

  it("parseGameOutput 抽出 ===钱财回执=== 的 MONEY 行并从正文剥掉", () => {
    const raw = "她数出三十文钱递过去，接过那包干粮。\n【情节进度：20%】\nRESULT|成功|买到了干粮\n1. 赶路\n2. 歇一晚\n===钱财回执===\nMONEY|{\"changes\":[{\"who\":\"主角\",\"delta\":-30,\"reason\":\"买了干粮\"}]}";
    const p = parseGameOutput(raw);
    expect(p.moneyRaw).toBe('{"changes":[{"who":"主角","delta":-30,"reason":"买了干粮"}]}');
    expect(p.narrative).not.toContain("MONEY|");
    expect(p.narrative).not.toContain("钱财回执");
    expect(p.narrative).toContain("干粮");
    const res = settleMoneyReceipt(normalizeEconomy(undefined), p.moneyRaw);
    expect(res.economy.wallet.amount).toBe(STARTING_MONEY - 30);
  });

  it("内联一行 MONEY 也认，同样从正文剥离", () => {
    const raw = "正文一段。\nMONEY|{\"changes\":[{\"who\":\"主角\",\"delta\":50,\"reason\":\"领赏\"}]}\n1. 收下\n2. 推辞";
    const p = parseGameOutput(raw);
    expect(p.moneyRaw).toContain('"delta":50');
    expect(p.narrative).not.toContain("MONEY");
  });

  it("无钱财回执时 moneyRaw 为 null（不罚正文）", () => {
    const p = parseGameOutput("她坐在窗前，什么也没买。\n1. 走过去\n2. 离开");
    expect(p.moneyRaw).toBeNull();
    expect(p.narrative).toContain("窗前");
  });

  it("接线：引擎注入 economyBoard、过账钱财回执、写回 extForWrite / extMerged；提示词有第 23 条", () => {
    const engine = read("core/game/game-engine.ts");
    expect(engine).toContain("ctx.economyBoard = buildEconomyBoard(");
    expect(engine).toContain("settleMoneyReceipt(");
    expect(engine).toContain("economy: economyStep.economy,");
    expect(engine).toContain("economy: extForWrite.economy,");
    const prompts = read("core/game/game-prompts.ts");
    expect(prompts).toContain("23. **钱财回执");
    expect(prompts).toContain("===钱财回执===");
    expect(prompts).toContain("MONEY|");
    expect(prompts).toContain("ctx.economyBoard");
    const ext = read("core/game/session-extensions.ts");
    expect(ext).toContain("normalizeEconomy");
    expect(ext).toContain("economy?: EconomyState");
    const types = read("core/game/types.ts");
    expect(types).toContain("economyBoard?: string;");
  });

  it("接线：经济接口与行商店铺接口都在", () => {
    const eco = read("app/api/game/world/economy/route.ts");
    expect(eco).toContain("currentEconomy(");
    // v3.66.0 左转：钱囊只读——没有改系数/凭空加钱/重置的 POST
    expect(eco).toContain("export async function GET");
    expect(eco).not.toContain("export async function POST");
    expect(eco).not.toContain('action === "setScale"');
    expect(eco).not.toContain('action === "adjust"');
    expect(eco).not.toContain("applyMoneyChanges");
    const shop = read("app/api/game/world/shop/route.ts");
    for (const fn of ["createShop", "buyIncoming", "setPrice", "putOnShelf", "takeOffShelf", "refundItem", "roundArrivals", "grantDiscount", "chapterIncoming"]) {
      expect(shop).toContain(fn);
    }
    expect(shop).toContain('tradeRequest("shop", body).settle(');
    expect(read("core/game/trade-settlement.ts")).toContain("stateWriter.updateSession");
  });
});

describe("v3.49.0 色色向 · 外化描述露骨度", () => {
  it("三档：soft 默认含蓄不添笔；sensual / explicit 依次更直白", () => {
    const base = normalizeAttire({ worn: { outer: { name: "月白罗衫", state: "worn" }, top: { name: "水色小袄", state: "worn" }, bottom: { name: "同色下裙", state: "worn" } }, off: {}, insertables: [] });
    const soft = composeOutwardLook({ name: "阮白", gender: "女", attire: base });
    const sensual = composeOutwardLook({ name: "阮白", gender: "女", attire: base, level: "sensual" });
    const explicit = composeOutwardLook({ name: "阮白", gender: "女", attire: base, level: "explicit" });
    expect(soft).not.toContain("身段");
    expect(sensual).toContain("身段");
    expect(explicit).toContain("胸口随呼吸起伏");
    expect(explicit.length).toBeGreaterThan(soft.length);
    expect(EXPLICIT_LEVEL_LABEL.explicit).toBe("直白");
  });

  it("露骨度只管文字观感：forImage 的生图那份不添油加醋，避免画歪", () => {
    const base = normalizeAttire({ worn: { top: { name: "薄纱里衣", state: "worn" } }, off: {}, insertables: [] });
    const a = composeOutwardLook({ name: "阮白", gender: "女", attire: base, forImage: true, level: "explicit" });
    const b = composeOutwardLook({ name: "阮白", gender: "女", attire: base, forImage: true });
    expect(a).toBe(b);
  });

  it("normalizeExplicitLevel 容错；shot 路由把 level 透传给外化描述", () => {
    expect(normalizeExplicitLevel("sensual")).toBe("sensual");
    expect(normalizeExplicitLevel("污秽不堪")).toBe("soft");
    const route = read("app/api/game/world/attire/shot/route.ts");
    expect(route).toContain("normalizeExplicitLevel(body?.level)");
    expect(route).toContain("composeOutwardLook({ name, gender, attire, level })");
    expect(route).toContain("normalizeExplicitLevel(url.searchParams.get(\"level\"))");
  });
});
