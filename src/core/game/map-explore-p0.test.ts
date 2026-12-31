import { describe, it, expect } from "vitest";
import { normalizePlaces, recordFind, setPlaceAlias, EMPTY_PLACES } from "./place-ledger";
import { collectFieldPlaces } from "./field-travel";
import type { Book } from "./field-district";
import type { Context } from "./field-story";

function fakeBook(over?: { discovered?: boolean }): Book {
  const field = {
    id: "f1",
    site: "p0",
    log: [],
    nearbyKnown: false,
    discovered: over?.discovered !== false,
    w: {
      title: "落石镇",
      places: [
        { name: "客栈", intro: "檐下挂着一盏旧灯", art: "house" },
        { name: "街口", intro: "青石路被雨泡得发亮", art: "town" },
        { name: "后山", intro: "一条通往山坳的土路", art: "ruins" },
      ],
      people: [],
      things: [],
    },
  };
  return { rev: 1, areas: [{ key: "落石镇", fields: [field], active: 0, order: [] }] } as unknown as Book;
}

describe("游历发现回写地图（2026-12-31）", () => {
  it("已知的 site 写 fieldRegions / parents / sources / seen / states，未知的 site 不写", () => {
    const c = { round: 12, ext: {}, snapshot: null } as unknown as Context;
    collectFieldPlaces(fakeBook(), c);
    const p = c.ext.places!;
    expect(p.fieldRegions?.["客栈"]).toBe("落石镇");
    expect(p.parents?.["客栈"]).toBe("落石镇");
    expect(p.sources?.["客栈"]).toBe("field");
    expect(p.seen?.["客栈"]).toBe(12);
    expect(p.states?.["客栈"]?.brief).toBe("檐下挂着一盏旧灯");
    // p1（街口）没走到过 → 不写
    expect(p.fieldRegions?.["街口"]).toBeUndefined();
    expect(p.sources?.["街口"]).toBeUndefined();
    // p2（后山，discovered）→ 写
    expect(p.fieldRegions?.["后山"]).toBe("落石镇");
    expect(p.states?.["后山"]?.brief).toBe("一条通往山坳的土路");
  });

  it("幂等：再跑一遍不覆盖已记的 seen / states，也不重复", () => {
    const c = { round: 12, ext: {}, snapshot: null } as unknown as Context;
    collectFieldPlaces(fakeBook(), c);
    const first = c.ext.places!;
    const c2 = { round: 20, ext: { places: first }, snapshot: null } as unknown as Context;
    collectFieldPlaces(fakeBook(), c2);
    const p = c2.ext.places!;
    expect(p.seen?.["客栈"]).toBe(12);
    expect(p.states?.["客栈"]?.brief).toBe("檐下挂着一盏旧灯");
    expect(Object.keys(p.fieldRegions || {}).sort()).toEqual(["客栈", "后山"].sort());
  });
});

describe("recordFind · 此地出过什么（不预设物产表）", () => {
  it("拿到才记、同名去重", () => {
    let p = recordFind(EMPTY_PLACES, "后山", "松烟墨", 12);
    expect(p.finds?.["后山"]).toEqual([{ name: "松烟墨", round: 12 }]);
    p = recordFind(p, "后山", "松烟墨", 14);
    expect(p.finds?.["后山"]).toHaveLength(1);
    p = recordFind(p, "后山", "野菊", 14);
    expect(p.finds?.["后山"]?.map((f) => f.name)).toEqual(["松烟墨", "野菊"]);
  });

  it("脏值不落账（空地名 / 空物名）", () => {
    const p = recordFind({ ...EMPTY_PLACES, known: [] }, "", "药", 1);
    expect(p.finds).toBeUndefined();
    const q = recordFind(EMPTY_PLACES, "后山", "  ", 1);
    expect(q.finds).toBeUndefined();
  });

  it("每地最多留 12 条（最近那 12 条）", () => {
    let p = EMPTY_PLACES;
    for (let i = 0; i < 15; i += 1) p = recordFind(p, "后山", "物" + i, i + 1);
    expect(p.finds?.["后山"]).toHaveLength(12);
    expect(p.finds?.["后山"]?.[0]?.name).toBe("物3");
  });
});

describe("setPlaceAlias · 玩家自己起的名", () => {
  it("原名→别名；与原名相同 / 空别名 一律忽略", () => {
    const p = setPlaceAlias(EMPTY_PLACES, "后山", "老鸦岭");
    expect(p.aliases?.["后山"]).toBe("老鸦岭");
    expect(setPlaceAlias(p, "后山", "后山").aliases?.["后山"]).toBe("老鸦岭");
    expect(setPlaceAlias(p, "后山", "  ").aliases?.["后山"]).toBe("老鸦岭");
  });
});

describe("normalizePlaces 容错 · 新字段", () => {
  it("sources / seen / finds / aliases 原样读回，脏条目丢掉", () => {
    const p = normalizePlaces({
      current: "后山",
      known: ["后山"],
      sources: { 后山: "field", "": "x", bad: 3 },
      seen: { 后山: 7, 坏值: "abc" },
      finds: { 后山: [{ name: "松烟墨", round: 7 }, { name: "松烟墨", round: 8 }, { name: "", round: 1 }] },
      aliases: { 后山: "老鸦岭", 别的: "别的" },
    });
    expect(p.sources).toEqual({ 后山: "field" });
    expect(p.seen).toEqual({ 后山: 7 });
    expect(p.finds?.["后山"]).toEqual([{ name: "松烟墨", round: 7 }]);
    expect(p.aliases).toEqual({ 后山: "老鸦岭" });
  });
});
