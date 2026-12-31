import { describe, expect, it } from "vitest";
import {
  AUTO_ITEM_IMAGE_TIER_OPTIONS,
  DEFAULT_AUTO_ITEM_IMAGE_MIN_TIER,
  composeItemImageNote,
  itemHasDescription,
  resolveMinTierRank,
  shouldAutoItemImage,
  tierRankOf,
} from "./auto-item-image";

describe("物品卡自动生图策略（按品质阈值，先有作用+外表描述）", () => {
  const high = { tier: "legend", effect: "破护体真气", appearance: "玄铁铸就、重逾数百斤的暗沉长剑" };
  const low = { tier: "common", effect: "切物", appearance: "一柄普通铁刀" };

  it("档位表按低到高排序，默认阈值落在红色/传说以上", () => {
    expect(AUTO_ITEM_IMAGE_TIER_OPTIONS.length).toBeGreaterThanOrEqual(8);
    expect(AUTO_ITEM_IMAGE_TIER_OPTIONS[0].key).toBe("white");
    expect(AUTO_ITEM_IMAGE_TIER_OPTIONS.find((t) => t.key === "legend")).toBeTruthy();
    expect(DEFAULT_AUTO_ITEM_IMAGE_MIN_TIER).toBe("legend");
    expect(tierRankOf("legend")).toBeGreaterThan(tierRankOf("purple"));
    expect(tierRankOf("传说")).toBe(tierRankOf("legend"));
    expect(tierRankOf("绝")).toBe(tierRankOf("legend")); // rarity 四档的「绝」= 传说档
    expect(resolveMinTierRank("bogus")).toBe(tierRankOf(DEFAULT_AUTO_ITEM_IMAGE_MIN_TIER));
  });

  it("作用+外表描述两者都要有，缺一不可", () => {
    expect(itemHasDescription(high)).toBe(true);
    expect(itemHasDescription({ ...high, effect: "" })).toBe(false);
    expect(itemHasDescription({ ...high, appearance: "" })).toBe(false);
    expect(itemHasDescription({ description: "玄铁长剑，破护体真气" })).toBe(false);
  });

  it("开关关：再高品也不自动生图", () => {
    expect(shouldAutoItemImage(high, { enabled: false, minTier: "legend" })).toBe(false);
  });

  it("达到阈值且描述齐全：自动生图", () => {
    expect(shouldAutoItemImage(high, { enabled: true, minTier: "legend" })).toBe(true);
    expect(shouldAutoItemImage({ ...high, tier: "epic" }, { enabled: true, minTier: "legend" })).toBe(true);
    expect(shouldAutoItemImage({ ...high, tier: "gold" }, { enabled: true, minTier: "purple" })).toBe(true);
  });

  it("低于阈值 / 无品质 / 缺描述：不自动生图", () => {
    expect(shouldAutoItemImage(low, { enabled: true, minTier: "legend" })).toBe(false);
    expect(shouldAutoItemImage({ effect: "破防", appearance: "长剑" }, { enabled: true, minTier: "legend" })).toBe(false);
    expect(shouldAutoItemImage({ ...high, appearance: "" }, { enabled: true, minTier: "legend" })).toBe(false);
    expect(shouldAutoItemImage({ ...high, tier: "purple" }, { enabled: true, minTier: "gold" })).toBe(false);
  });

  it("阈值可改：调低后中档物品也会自动生图", () => {
    const mid = { tier: "purple", effect: "疗伤续命", appearance: "泛着幽光的白玉瓶" };
    expect(shouldAutoItemImage(mid, { enabled: true, minTier: "legend" })).toBe(false);
    expect(shouldAutoItemImage(mid, { enabled: true, minTier: "purple" })).toBe(true);
  });

  it("生图说明同时带上外表与作用", () => {
    const note = composeItemImageNote(high);
    expect(note).toContain("外表：玄铁铸就");
    expect(note).toContain("作用：破护体真气");
  });
});
