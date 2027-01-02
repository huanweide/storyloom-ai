import { describe, expect, it } from "vitest";
import { resolveSceneMarkers, markerCooldownKey } from "./scene-markers";

const base = {
  venue: "manor",
  room: "",
  day: 3,
  period: 3,
  outside: true,
  closed: false,
  infiltrated: false,
  people: ["沈照棠", "陆青"],
  residentNames: ["沈照棠", "陆青", "裴砚庭", "裴知微"],
  clueCount: 0,
  hasActiveScene: false,
  restricted: false,
};

describe("scene-markers · ! / ? 频率、冷却与角色绑定", () => {
  it("裴宅首访门前必出 ! 隔窗秘闻并绑定真实角色卡，忽略后本时段冷却不再出现", () => {
    const list = resolveSceneMarkers(base);
    expect(list).toHaveLength(1);
    expect(list[0].kind).toBe("!");
    expect(list[0].actors).toEqual(["沈照棠", "陆青"]);
    expect(list[0].title).toContain("隔窗");

    const id = markerCooldownKey("manor", "", 3, 3, "!");
    const after = resolveSceneMarkers({ ...base, dismissed: new Set([id]) });
    expect(after.some((m) => m.kind === "!")).toBe(false);
  });

  it("裴宅潜入后必出 ! 偷情抓现行；已有见闻或受限时不再重复弹出", () => {
    const inside = resolveSceneMarkers({ ...base, outside: false, infiltrated: true, clueCount: 2 });
    expect(inside[0]).toMatchObject({ kind: "!", title: "窗内私情现行", actors: ["沈照棠", "陆青"] });
    expect(resolveSceneMarkers({ ...base, hasActiveScene: true })).toEqual([]);
    expect(resolveSceneMarkers({ ...base, restricted: true })).toEqual([]);
  });

  it("普通公共地点不是每次必刷，20 天内存在平静时段、? 线索与 ! 突发事件", () => {
    let bang = 0, ask = 0, calm = 0;
    for (let day = 1; day <= 40; day++) {
      const m = resolveSceneMarkers({
        venue: "market",
        room: "tea",
        day,
        period: 1,
        outside: false,
        closed: false,
        infiltrated: false,
        people: ["周伯"],
        residentNames: [],
        clueCount: 0,
        hasActiveScene: false,
        restricted: false,
      });
      if (!m.length) calm++;
      else if (m[0].kind === "!") bang++;
      else ask++;
    }
    expect(calm).toBeGreaterThan(5);
    expect(bang).toBeGreaterThan(0);
    expect(ask).toBeGreaterThan(0);
  });

  it("问号与叹号可同屏出现，各自独立掷点且都绑定真实在场人物", () => {
    let both = 0;
    let bound = 0;
    for (let day = 1; day <= 40; day++) {
      const list = resolveSceneMarkers({
        venue: "market",
        room: "tea",
        day,
        period: 1,
        outside: false,
        closed: false,
        infiltrated: false,
        people: ["周景深", "叶锦书"],
        residentNames: [],
        clueCount: 0,
        hasActiveScene: false,
        restricted: false,
      });
      if (list.some((m) => m.kind === "!") && list.some((m) => m.kind === "?")) both++;
      if (list.length && list.every((m) => m.actors.some((a) => ["周景深", "叶锦书"].includes(a)))) bound++;
    }
    expect(both).toBeGreaterThan(0);
    expect(bound).toBeGreaterThan(0);
  });
});
