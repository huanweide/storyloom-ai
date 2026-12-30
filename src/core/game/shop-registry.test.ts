import { describe, expect, it } from "vitest";
import {
  buildTownLoreBoard,
  createReplacementManager,
  normalizeShopRegistry,
  resolveActiveManager,
} from "./shop-registry";

describe("v3.91 shop-registry", () => {
  it("阵亡或被囚绝不诈尸，可随机补派新真卡接掌", () => {
    const reg = normalizeShopRegistry(undefined);
    const sheets: Record<string, any> = {
      沈老三: { name: "沈老三", relationState: { dead: true } },
      柳姨: { name: "柳姨", relationState: { imprisoned: true } },
    };

    const r1 = resolveActiveManager(reg.shop, sheets);
    expect(r1.vacant).toBe(true);
    expect(r1.reason).toBe("dead");

    const r2 = resolveActiveManager(reg.erotic, sheets);
    expect(r2.vacant).toBe(true);
    expect(r2.reason).toBe("imprisoned");

    const rep = createReplacementManager(sheets, reg.shop, 42);
    expect(rep.name).not.toBe("沈老三");
    expect(rep.sheet.isTownNpc).toBe(true);
    expect(rep.sheet.townVenue).toBe("shop");
  });

  it("buildTownLoreBoard 明确人尽皆知街市 vs 需门路去处与店铺归属", () => {
    const reg = normalizeShopRegistry({
      shop: { name: "青云药庄", managerName: "阮白", ownerName: "阮白", stockTheme: "pills" },
    });
    const text = buildTownLoreBoard(reg, {}, "阮白");
    expect(text).toContain("人尽皆知的街市");
    expect(text).toContain("需门路才可出入之处");
    expect(text).toContain("青云药庄");
    expect(text).toContain("归你名下");
    expect(text).toContain("灵丹妙药");
  });
});
