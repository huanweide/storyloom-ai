import { describe, expect, it } from "vitest";
import {
  EMPTY_PLACES,
  addPlaceSites,
  enterPlaceSite,
  normalizePlaces,
  recordSiteVisit,
} from "./place-ledger";
import { buildInterior } from "./site-interior";

const arcSites = [
  { name: "山门", tier: "outer" as const, intro: "山道尽头的石坊，执帖者在此验名。", purpose: "验明资格、打听本轮对手与赛程" },
  { name: "看台", tier: "inner" as const, intro: "青石垒起的看台。", gate: "持帖或随人入场", purpose: "观战、结交、押注" },
  { name: "擂台", tier: "core" as const, intro: "四面无遮的方圆石台。", gate: "报名或夺下上一场胜者", purpose: "下场比武" },
];

function withSites() {
  return addPlaceSites(EMPTY_PLACES, "华山", arcSites);
}

describe("地点内部构造（buildInterior）", () => {
  it("没有内部层级的地点返回 null（不凭空造层）", () => {
    expect(buildInterior("华山", EMPTY_PLACES)).toBeNull();
    expect(buildInterior("", withSites())).toBeNull();
    expect(buildInterior("北原", withSites())).toBeNull();
  });

  it("层级按 外层→中层→深层 排好，带门槛/用途，入口是最外一层", () => {
    // 故意打乱存入顺序，验证排序不靠写入顺序
    const places = normalizePlaces({
      ...withSites(),
      sites: {
        华山: [arcSites[2], arcSites[0], arcSites[1]],
      },
    });
    const it0 = buildInterior("华山", places)!;
    expect(it0.levels.map((l) => l.name)).toEqual(["山门", "看台", "擂台"]);
    expect(it0.levels.map((l) => l.tierLabel)).toEqual(["外层", "中层", "深层"]);
    expect(it0.levels[1].gate).toBe("持帖或随人入场");
    expect(it0.levels[2].purpose).toBe("下场比武");
    expect(it0.entry).toBe("山门");
    expect(it0.total).toBe(3);
    expect(it0.enteredCount).toBe(0);
  });

  it("踏入过的层点亮，计数跟着变", () => {
    let places = withSites();
    places = enterPlaceSite(places, "华山", "山门", 8);
    places = recordSiteVisit(places, "华山", "看台", 9);
    const it0 = buildInterior("华山", places)!;
    expect(it0.levels.map((l) => l.entered)).toEqual([true, true, false]);
    expect(it0.enteredCount).toBe(2);
    expect(it0.levels[0].visits).toBe(1);
    expect(it0.levels[2].visits).toBe(0);
  });
});

describe("走进地方的层级（enterPlaceSite / recordSiteVisit）", () => {
  it("进入：当前位置挪到这里、到访 +1、对应层记一次；其它账不动", () => {
    const before = withSites();
    const places = enterPlaceSite(before, "华山", "山门", 8);
    expect(places.current).toBe("华山");
    expect(places.visits["华山"]).toBe(1);
    expect(places.siteVisits?.["华山"]?.["山门"]).toBe(1);
    expect(places.lastRound).toBe(8);
    expect(places.sites?.["华山"]).toHaveLength(3);
    // 再进一次：到访与层都累加，只此一层
    const again = enterPlaceSite(places, "华山", "山门", 10);
    expect(again.visits["华山"]).toBe(2);
    expect(again.siteVisits?.["华山"]?.["山门"]).toBe(2);
    expect(again.siteVisits?.["华山"]?.["看台"]).toBeUndefined();
  });

  it("给不存在的层/地点记踏入是空操作（不脏账）", () => {
    const before = withSites();
    expect(recordSiteVisit(before, "华山", "后山", 8)).toEqual(normalizePlaces(before));
    expect(recordSiteVisit(before, "没有这地方", "山门", 8)).toEqual(normalizePlaces(before));
    expect(enterPlaceSite(before, "", "山门", 8)).toEqual(normalizePlaces(before));
    // 没给层名也照常进地方（没有层的普通地方）
    const plain = enterPlaceSite(EMPTY_PLACES, "客栈", undefined, 3);
    expect(plain.current).toBe("客栈");
    expect(plain.visits["客栈"]).toBe(1);
    expect(plain.siteVisits).toBeUndefined();
  });

  it("脏存档归一：siteVisits 只留该地确实有的层，非正数丢掉", () => {
    const places = normalizePlaces({
      ...withSites(),
      siteVisits: {
        华山: { 山门: 2, 不存在层: 5, 看台: 0, 擂台: -1 },
        别处: { 山门: 1 },
      },
    });
    expect(places.siteVisits).toEqual({ 华山: { 山门: 2 } });
  });
});
