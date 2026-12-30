import { describe, expect, it } from "vitest";
import { applyShopBuffsToPrice, normalizeShopBuffs } from "./world-status";
import { isPlaceInsideTown } from "./town-travel";

describe("溢价/折扣联动 & 城内进出免推演", () => {
  it("normalizeShopBuffs 与 applyShopBuffsToPrice 同时支持降价折扣（正数）与涨价溢价（负数）", () => {
    const markupBuffs = normalizeShopBuffs([
      { shopkeeper: "陆九爷", label: "坐地起价", discountPct: -30, freeNext: false, expiresRound: 10 },
    ]);
    expect(markupBuffs[0].discountPct).toBe(-30);
    const prUp = applyShopBuffsToPrice(100, markupBuffs, "陆九爷", 2);
    expect(prUp.finalPrice).toBe(130);
    expect(prUp.appliedBuff?.label).toBe("坐地起价");

    const discountBuffs = normalizeShopBuffs([
      { shopkeeper: "沈老三", label: "熟客八折", discountPct: 20, freeNext: false, expiresRound: 10 },
    ]);
    const prDown = applyShopBuffsToPrice(100, discountBuffs, "沈老三", 2);
    expect(prDown.finalPrice).toBe(80);
  });

  it("isPlaceInsideTown 正确识别城镇内各处（免多余出行推演），区分城外地点", () => {
    expect(isPlaceInsideTown("落石镇")).toBe(true);
    expect(isPlaceInsideTown("坊市")).toBe(true);
    expect(isPlaceInsideTown("回春堂")).toBe(true);
    expect(isPlaceInsideTown("幽阁")).toBe(true);
    expect(isPlaceInsideTown("暗牢")).toBe(true);
    expect(isPlaceInsideTown("奴隶市场")).toBe(true);
    expect(isPlaceInsideTown("黑门暗铺")).toBe(true);
    expect(isPlaceInsideTown("荒山破庙")).toBe(false);
    expect(isPlaceInsideTown("青阳宗后山")).toBe(false);
    expect(isPlaceInsideTown("")).toBe(false);
  });
});
