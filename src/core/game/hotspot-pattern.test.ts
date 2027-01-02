import { describe, it, expect } from "vitest";
import { buildHotspotIndex, hotspotNamesByLength, hotspotPatternFor } from "./hotspot-index";

/** 旧实现（逐段重算）：对照用 */
function legacySplit(text: string, index: Map<string, string>): string[] {
  const uniq = hotspotNamesByLength(index as any);
  if (uniq.length === 0) return [text];
  const escaped = uniq.map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|");
  return text.split(new RegExp(`(${escaped})`, "g"));
}

describe("hotspotPatternFor · 渲染匹配器缓存", () => {
  const index = buildHotspotIndex({
    characters: ["沈观澜", "老黄", "苏绾"],
    entities: [{ name: "青云宗", type: "faction" }, { name: "照夜刀", type: "item" }],
    items: [{ name: "碎银" }],
  });

  it("同一索引对象返回同一份缓存（不重建）", () => {
    const a = hotspotPatternFor(index);
    const b = hotspotPatternFor(index);
    expect(a).toBe(b);
  });

  it("不同索引各建各的", () => {
    const other = buildHotspotIndex({ characters: ["旁人"] });
    expect(hotspotPatternFor(other)).not.toBe(hotspotPatternFor(index));
  });

  it("split 结果与旧实现逐项一致（名字按长度降序优先匹配）", () => {
    const texts = [
      "沈观澜看着老黄，没有说话。",
      "青云宗的照夜刀上有碎银的划痕。",
      "没有热点的普通句子。",
      "苏绾苏绾苏绾——同一个名字出现三次。",
    ];
    const regex = hotspotPatternFor(index).regex!;
    for (const t of texts) {
      expect(t.split(regex)).toEqual(legacySplit(t, index as any));
    }
  });

  it("多次复用同一正则不串状态（不带 g，split 全部命中）", () => {
    const regex = hotspotPatternFor(index).regex!;
    const t1 = "老黄与苏绾。";
    const t2 = "沈观澜与照夜刀。";
    expect(t1.split(regex)).toEqual(legacySplit(t1, index as any));
    expect(t2.split(regex)).toEqual(legacySplit(t2, index as any));
    expect(t1.split(regex)).toEqual(legacySplit(t1, index as any));
  });

  it("空索引：names 空、regex 为 null", () => {
    const empty = buildHotspotIndex({});
    const p = hotspotPatternFor(empty);
    expect(p.names).toEqual([]);
    expect(p.regex).toBeNull();
  });
});
