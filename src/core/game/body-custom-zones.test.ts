import { describe, it, expect } from "vitest";
import {
  BODY_CUSTOM_ZONES_KEY,
  BODY_CUSTOM_ZONES_MAX,
  addCustomZone,
  customZoneText,
  loadCustomZones,
  normalizeCustomZones,
  removeCustomZone,
  saveCustomZones,
  type BodyCustomZone,
} from "./body-custom-zones";

function memoryStorage(): { getItem(k: string): string | null; setItem(k: string, v: string): void; removeItem(k: string): void; map: Map<string, string> } {
  const map = new Map<string, string>();
  return {
    map,
    getItem: (k) => (map.has(k) ? map.get(k)! : null),
    setItem: (k, v) => void map.set(k, v),
    removeItem: (k) => void map.delete(k),
  };
}

function zone(over: Partial<BodyCustomZone> = {}): BodyCustomZone {
  return { id: "cz-1", name: "后颈", text: "", gender: "female", side: "back", x: 1100, y: 300, ...over };
}

describe("自定义身体部位（v3.30.0）：玩家自己起名、写文案、在模特上选落点", () => {
  it("坏数据一律吞掉：非数组 / 非 JSON / 缺名字 / 坐标非法都要丢", () => {
    expect(normalizeCustomZones(null)).toEqual([]);
    expect(normalizeCustomZones("not json")).toEqual([]);
    expect(normalizeCustomZones("{}")).toEqual([]);
    expect(
      normalizeCustomZones([
        { name: "", x: 1, y: 2 },
        { name: "锁骨", x: "abc", y: 2 },
        { name: "尾椎", x: 99999, y: 2 },
        { name: "后颈", x: 1100, y: 300 },
        "junk",
      ]).map((z) => z.name),
    ).toEqual(["后颈"]);
  });

  it("合法项补默认值、去重 id、夹到最多 30 个", () => {
    expect(normalizeCustomZones("[]")).toEqual([]);
    expect(
      normalizeCustomZones([
        { id: "a", name: "后颈", x: 1100, y: 300 },
        { id: "a", name: "重复的", x: 1100, y: 300 },
        { name: "锁骨", x: 320, y: 300, gender: "male", side: "front", text: "吻了吻{n}的锁骨" },
      ]),
    ).toEqual([
      { id: "a", name: "后颈", text: "", gender: "female", side: "front", x: 1100, y: 300 },
      { id: "cz-2-锁骨", name: "锁骨", text: "吻了吻{n}的锁骨", gender: "male", side: "front", x: 320, y: 300 },
    ]);
    const many = Array.from({ length: 40 }, (_, i) => ({ name: `p${i}`, x: 100 + i, y: 200 }));
    expect(normalizeCustomZones(many).length).toBe(BODY_CUSTOM_ZONES_MAX);
  });

  it("addCustomZone：名字必填（截 12 字），坐标必须有限；返回新数组且不改原数组", () => {
    const base: BodyCustomZone[] = [];
    expect(addCustomZone(base, { name: "  ", gender: "female", side: "front", x: 1, y: 2 }).added).toBeNull();
    expect(addCustomZone(base, { name: "后颈", gender: "female", side: "front", x: Number.NaN, y: 2 }).added).toBeNull();
    const res = addCustomZone(base, {
      name: "这是一个超过十二个字的特别长部位名称",
      text: "吻了吻{n}的后颈",
      gender: "male",
      side: "back",
      x: 1100.4,
      y: 300.6,
    });
    expect(base.length).toBe(0);
    expect(res.added).not.toBeNull();
    expect(res.added!.id).toMatch(/^cz-/);
    expect(Array.from(res.added!.name).length).toBe(12);
    expect(res.added!.text).toBe("吻了吻{n}的后颈");
    expect(res.added!.gender).toBe("male");
    expect(res.added!.side).toBe("back");
    expect(res.added!.x).toBe(1100);
    expect(res.added!.y).toBe(301);
    expect(res.zones.length).toBe(1);
  });

  it("removeCustomZone 只删指定的那个", () => {
    const zones = [zone({ id: "a" }), zone({ id: "b", name: "锁骨" })];
    expect(removeCustomZone(zones, "a").map((z) => z.id)).toEqual(["b"]);
    expect(removeCustomZone(zones, "不存在").length).toBe(2);
  });

  it("customZoneText：{n} 换成对象名；没写文案用默认一句；没对象用「对方」", () => {
    expect(customZoneText(zone({ text: "吻了吻{n}的后颈" }), "墨渊")).toBe("吻了吻墨渊的后颈");
    expect(customZoneText(zone({ text: "" }), "墨渊")).toBe("指尖落在墨渊的后颈上，轻轻碰了碰");
    expect(customZoneText(zone({ text: "{n}的耳根红了" }), "")).toBe("对方的耳根红了");
  });

  it("存/读往返；清空时删键；坏 JSON / 存储抛错都安全降级", () => {
    const st = memoryStorage();
    expect(loadCustomZones(st)).toEqual([]);
    const zones = [zone({ id: "a" }), zone({ id: "b", name: "锁骨" })];
    saveCustomZones(st, zones);
    expect(st.map.has(BODY_CUSTOM_ZONES_KEY)).toBe(true);
    expect(loadCustomZones(st)).toEqual(zones);
    saveCustomZones(st, []);
    expect(st.map.has(BODY_CUSTOM_ZONES_KEY)).toBe(false);
    st.setItem(BODY_CUSTOM_ZONES_KEY, "{broken");
    expect(loadCustomZones(st)).toEqual([]);
    const throwing = {
      getItem() {
        throw new Error("denied");
      },
      setItem() {
        throw new Error("quota");
      },
      removeItem() {
        throw new Error("denied");
      },
    };
    expect(loadCustomZones(throwing)).toEqual([]);
    expect(() => saveCustomZones(throwing, zones)).not.toThrow();
    expect(loadCustomZones(null)).toEqual([]);
    expect(() => saveCustomZones(null, zones)).not.toThrow();
  });
});
