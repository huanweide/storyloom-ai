import { describe, expect, it } from "vitest";
import { resolveScene } from "./scene-catalog";

describe("地点后缀与场景底图", () => {
  const cases: Array<[string, string, string?]> = [
    ["太初圣地", "sanctum"],
    ["万法圣地附近", "sanctum"],
    ["鬼城", "town"],
    ["寂夜鬼城·北门", "town"],
    ["桃花宗", "sect"],
    ["照水阁", "sect", "桃花宗"],
    ["青刃山门", "sect"],
    ["桃花宗山下的柳溪村", "village"],
    ["野外", "wilds"],
    ["古道岔口", "wilds"],
    ["翡翠森林深处", "forest"],
    ["云海空岛", "sky-isle"],
    ["飞虹浮空城", "sky-isle"],
    ["失落遗迹", "ruins"],
    ["上古机缘", "ruins"],
    ["柳溪河岸", "river"],
    ["白鹿江边附近", "river"],
    ["云津渡", "river"],
    ["茅屋", "home"],
    ["闻澜家", "home"],
    ["琅琊关", "stronghold"],
    ["北营", "stronghold"],
    ["贾府地窖", "chamber"],
    ["玄天圣地密室", "chamber"],
    ["栖云酒楼", "town"],
    ["无字坊商铺", "town"],
    ["未命名处", "sect", "桃花宗"],
    ["某处", "town", "鬼城"],
    ["小径", "forest", "密林"],
  ];
  for (const [name, key, parent] of cases) {
    it(name + " → " + key, () => {
      const scene = resolveScene(name, parent);
      expect(scene.key).toBe(key);
      expect(scene.url).toMatch(/^\/(quest-scenes|dungeon-scenes|weaver)\/.+\.webp$/);
    });
  }

  it("生僻地名分散到不同场景，重访仍一致", () => {
    const names = ["郁离", "萧瑟", "孟诸", "大泽龙庭无名地", "星屑之间", "知否", "北溟之上", "天外天"];
    const selected = names.map(name => resolveScene(name));
    expect(new Set(selected.map(item => item.key)).size).toBeGreaterThan(1);
    expect(names.map(name => resolveScene(name + " "))).toEqual(selected);
  });
});
