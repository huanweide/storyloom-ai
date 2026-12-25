import { describe, it, expect } from "vitest";
import {
  BODY_PINS,
  quickZoneKeys,
  zoneHintForKey,
  zoneHintForSlug,
  zoneKeyForSlug,
  zoneLabelForKey,
  zoneTextForKey,
} from "./body-zones";

describe("身体分区（v3.30.0）：开源肌肉 slug → 玩家点得动的部位", () => {
  it("相邻肌肉归到同一个可点区块；不认识的 slug 原样返回", () => {
    expect(zoneKeyForSlug("quadriceps")).toBe("thigh");
    expect(zoneKeyForSlug("adductors")).toBe("thigh_inner");
    expect(zoneKeyForSlug("gluteal")).toBe("butt");
    expect(zoneKeyForSlug("hamstring")).toBe("hamstring");
    expect(zoneKeyForSlug("upper-back")).toBe("back");
    expect(zoneKeyForSlug("lower-back")).toBe("lowerback");
    expect(zoneKeyForSlug("trapezius")).toBe("shoulder");
    expect(zoneKeyForSlug("abs")).toBe("belly");
    expect(zoneKeyForSlug("unknown-slug")).toBe("unknown-slug");
  });

  it("归一后的 key 都有中文名（标准十部位 + 补充分区 + 私密处）", () => {
    expect(zoneLabelForKey("lip")).toBe("唇");
    expect(zoneLabelForKey("ear")).toBe("耳");
    expect(zoneLabelForKey("thigh")).toBe("腿");
    expect(zoneLabelForKey("butt")).toBe("臀");
    expect(zoneLabelForKey("thigh_inner")).toBe("腿心");
    expect(zoneLabelForKey("vagina")).toBe("玉门");
    expect(zoneLabelForKey("anus")).toBe("后庭");
    expect(zoneLabelForKey("penis")).toBe("玉茎");
    expect(zoneLabelForKey("shoulder")).toBe("肩");
  });

  it("每个 key 都有一句带对象名的话；标准十部位与 bodyPlayHints 同一口径", () => {
    for (const g of ["female", "male"] as const) {
      for (const key of quickZoneKeys(g)) {
        const text = zoneTextForKey(key, "墨渊");
        expect(text.length).toBeGreaterThan(4);
        expect(text).toContain("墨渊");
        expect(text).not.toContain("{n}");
      }
    }
    expect(zoneTextForKey("thigh", "墨渊")).toContain("腿线");
    expect(zoneTextForKey("vagina", "阮白")).toContain("玉门");
    expect(zoneTextForKey("anus", "阮白")).toContain("后庭");
    expect(zoneTextForKey("penis", "墨渊")).toContain("玉茎");
    // 没给对象名时用「对方」兜底
    expect(zoneTextForKey("lip", "")).toContain("对方");
  });

  it("点开一块肌肉 = 点对应部位：zoneHintForSlug 与 zoneHintForKey 一致", () => {
    const a = zoneHintForSlug("quadriceps", "墨渊");
    const b = zoneHintForKey("thigh", "墨渊");
    expect(a).toEqual(b);
    expect(a.label).toBe("腿");
    expect(zoneHintForSlug("gluteal", "墨渊").label).toBe("臀");
  });

  it("快捷部位：女有 小穴、男有 阳物；不互相串", () => {
    expect(quickZoneKeys("female")).toContain("vagina");
    expect(quickZoneKeys("female")).not.toContain("penis");
    expect(quickZoneKeys("male")).toContain("penis");
    expect(quickZoneKeys("male")).not.toContain("vagina");
    for (const g of ["female", "male"] as const) {
      const keys = quickZoneKeys(g);
      expect(new Set(keys).size).toBe(keys.length);
      expect(keys).toContain("anus");
    }
  });

  it("模特身上的光点：女/男各自的私密处都在正确朝向；label 与部位名一致", () => {
    expect(BODY_PINS.female.front.map((p) => p.key)).toEqual(["lip", "ear", "vagina"]);
    expect(BODY_PINS.female.back.map((p) => p.key)).toEqual(["anus"]);
    expect(BODY_PINS.male.front.map((p) => p.key)).toEqual(["lip", "ear", "penis"]);
    expect(BODY_PINS.male.back.map((p) => p.key)).toEqual(["anus"]);
    for (const g of ["female", "male"] as const) {
      for (const s of ["front", "back"] as const) {
        for (const pin of BODY_PINS[g][s]) {
          expect(pin.label).toBe(zoneLabelForKey(pin.key));
          expect(Number.isFinite(pin.x) && Number.isFinite(pin.y)).toBe(true);
        }
      }
    }
  });
});
