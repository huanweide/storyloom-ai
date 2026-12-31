import { describe, expect, it } from "vitest";
import { addField, project, type Book } from "./field-district";
import { draft, start, view, type Context } from "./field-story";
import { collectFieldPlaces, returnToField } from "./field-travel";
import { addPlaceSites, EMPTY_PLACES } from "./place-ledger";

const SITES = [
  { name: "山门", tier: "outer" as const, intro: "山道尽头的石坊，执帖者在此验名。", purpose: "验明资格" },
  { name: "看台", tier: "inner" as const, intro: "青石垒起的看台。", gate: "持帖或随人入场", purpose: "观战、结交" },
  { name: "擂台", tier: "core" as const, intro: "四面无遮的方圆石台。", gate: "报名或夺下上一场胜者", purpose: "下场比武" },
];

/** 模型照地图三层出的稿（地名故意写歪，验证服务端按地图账压回三层） */
function rawStory() {
  return JSON.stringify({
    title: "华山",
    places: ["石坊", "高台", "石坪"].map((name, i) => ({
      name,
      intro: ["山道尽头。", "看台临风。", "石台层叠。"][i],
      art: ["sect", "stronghold", "sanctum"][i],
    })),
    people: ["清和", "寻芳", "曾显"].map((name, i) => ({
      name,
      role: i ? "乐师" : "行商",
      age: 27,
      gender: "男",
      voice: "说话很慢",
      look: "衣角有水渍",
      want: "不愿提起的旧账",
      at: i ? 1 : 0,
      goal: 0,
      plan: "study",
      peer: (i + 1) % 3,
      pace: 4,
    })),
    things: ["苇叶哨", "山雀灯"].map((name, i) => ({
      name,
      look: "柄上有道磨痕",
      at: i ? 2 : 0,
      work: 1,
      method: "拭净",
      skill: "辨声",
      effect: "trace",
      change: "水痕已干",
    })),
  });
}

const fresh = (): Context => ({
  me: "行客",
  round: 3,
  sheets: {},
  items: [],
  ext: { causality: [], goals: [], declaredFacts: [] },
});

describe("现场三处地点＝地图那一处的内部三层（2026-12-31 二轮）", () => {
  it("draft 带上三层后把地名钉死（照抄地名，不增删）", () => {
    const p = draft("华山", SITES);
    expect(p).toContain("补正");
    expect(p).toContain("0. 山门");
    expect(p).toContain("1. 看台");
    expect(p).toContain("持帖或随人入场");
    // 没有层级时照旧，不添补正
    expect(draft("落霞镇")).not.toContain("补正");
  });

  it("start：地名/画面/门槛/用途以地图账为准，标题仍是那处地方", () => {
    const c = fresh();
    const s = start(rawStory(), c, "f1", "华山", SITES);
    expect(s.w.title).toBe("华山");
    expect(s.w.places.map((p) => p.name)).toEqual(["山门", "看台", "擂台"]);
    expect(s.w.places[0].intro).toBe(SITES[0].intro);
    expect(s.w.places[1].gate).toBe("持帖或随人入场");
    expect(s.w.places[2].purpose).toBe("下场比武");
    expect(s.w.places.map((p) => p.tier)).toEqual(["outer", "inner", "core"]);
  });

  it("现场站点卡带上门槛/用途/层位；还没走到的内层不提前露出来", () => {
    const c = fresh();
    const s = start(rawStory(), c, "f1", "华山", SITES);
    const v = view(s, c);
    expect(v.sites.map((x) => x.name)).toContain("山门");
    expect(v.sites.some((x) => x.name === "看台")).toBe(false); // 还没探
    const gate = (v.sites[0] as { gate?: string }).gate;
    expect(gate).toBeUndefined();
    expect((v.sites[0] as { tier?: string }).tier).toBe("outer");
  });

  it("addField 铺进区域后：现场三层归到那处地方名下（地图上在里面）", () => {
    const c: Context = { ...fresh(), ext: { ...fresh().ext, places: addPlaceSites(EMPTY_PLACES, "华山", SITES) } };
    const book: Book = { rev: 0, areas: [] };
    addField(book, c, rawStory(), "f1", "华山", SITES);
    const s = book.areas[0].fields[0];
    s.nearbyKnown = true; // 先到看台，看台算知道
    collectFieldPlaces(book, c);
    expect(c.ext.places?.parents?.["山门"]).toBe("华山");
    expect(c.ext.places?.parents?.["看台"]).toBe("华山");
    expect(c.ext.places?.fieldRegions?.["山门"]).toBe(book.areas[0].key);
  });

  it("再次「进入」同一处地方：按标题认回原来那场现场，不重开新场", () => {
    const c: Context = { ...fresh(), ext: { ...fresh().ext, places: addPlaceSites(EMPTY_PLACES, "华山", SITES) } };
    const book: Book = { rev: 0, areas: [] };
    addField(book, c, rawStory(), "f1", "华山", SITES);
    const again = returnToField(book, c, "华山");
    expect(again).toBe(book.areas[0]);
    expect(book.areas[0].fields).toHaveLength(1);
  });

  it("project 给前端的站点保留层级信息（层位/门槛）", () => {
    const c: Context = {
      ...fresh(),
      ext: {
        causality: [],
        goals: [],
        declaredFacts: [],
        places: addPlaceSites(EMPTY_PLACES, "华山", SITES),
      },
    };
    const book: Book = { rev: 0, areas: [] };
    const area = addField(book, c, rawStory(), "f1", "华山", SITES);
    area.fields[0].nearbyKnown = true;
    const seen = project(book, c)!;
    const hall = seen.sites.find((x) => x.id === "s0p1") as { tier?: string; gate?: string } | undefined;
    expect(hall?.tier).toBe("inner");
    expect(hall?.gate).toBe("持帖或随人入场");
  });
});
