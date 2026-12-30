import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { applyMoneyChanges } from "./economy";

const routeSrc = () => fs.readFileSync(path.resolve(process.cwd(), "src/app/api/game/world/verbs/route.ts"), "utf8");

describe("v3.70.0 候选5：普通动词进账也走账本", () => {
  it("路由里不再有绕开账本的直接加法，正向进账交给 applyMoneyChanges", () => {
    const src = routeSrc();
    expect(src).not.toMatch(/wallet\.amount\s*\+\s*outcome\.moneyDelta/);
    expect(src).toMatch(/applyMoneyChanges\(econNow\.wallet,\s*\[\{\s*who:\s*"主角",\s*delta:\s*outcome\.moneyDelta/);
  });
  it("账本护栏：超上限的进账整笔拒绝、余额不变；合法进账才加", () => {
    const wallet = { currency: "灵石", amount: Number.MAX_SAFE_INTEGER - 5 };
    const bad = applyMoneyChanges(wallet, [{ who: "主角", delta: 10, reason: "来往所得 · 青鸾" }]);
    expect(bad.rejected.length).toBe(1);
    expect(bad.rejected[0].why).toBe("余额超出上限");
    expect(bad.next.amount).toBe(wallet.amount);
    const ok = applyMoneyChanges({ currency: "灵石", amount: 500 }, [{ who: "主角", delta: 12, reason: "来往所得 · 青鸾" }]);
    expect(ok.rejected.length).toBe(0);
    expect(ok.next.amount).toBe(512);
    expect(ok.accepted[0].reason).toBe("来往所得 · 青鸾");
  });
  it("路由送礼与普通动词都走 stateWriter.updateSession，不再自己整包写回", () => {
    const src = routeSrc();
    expect(src).not.toMatch(/mergeExtensions\(data\.session\.extensions/);
    expect(src).not.toMatch(/prisma\.gameSession\.update\(/);
    const calls = src.match(/stateWriter\.updateSession\(/g) || [];
    expect(calls.length).toBe(2);
    // 旧实现只写送礼者的剩余物品。现在必须在同一事务写入双方行囊和人物卡。
    expect(src).toContain("deliverGift(c,target,itemName,amount)");
    expect(src).toMatch(/stateWrites:\s*\[\{id:stateId,items:c.items\}\],saveSheets:true/);
    expect(src).toContain("withSheets:");
  });
});
