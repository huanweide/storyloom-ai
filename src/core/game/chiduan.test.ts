import { describe, it, expect } from "vitest";
import {
  chiduanCueKey,
  chiduanHash,
  chiduanPreset,
  chiduanSinkFor,
  chiduanSinkSelector,
  chiduanStamp,
  CHIDUAN_DEDUPE_MS,
  CHIDUAN_SINK_LABEL,
  type ChiduanKind,
} from "./chiduan";

describe("翅端 · 纯模型", () => {
  it("同一件东西两次是同一道光；不同东西会分开", () => {
    const a = chiduanPreset({ kind: "item", name: "灰褐棉衫" });
    const b = chiduanPreset({ kind: "item", name: "灰褐棉衫" });
    expect(a).toEqual(b);
    const c = chiduanPreset({ kind: "item", name: "素锦鹤氅" });
    expect([a.glyph, a.hue, a.pattern, a.bow].join("|")).not.toEqual(
      [c.glyph, c.hue, c.pattern, c.bow].join("|"),
    );
  });

  it("每张物品卡都有自己的一种光（样张里至少三种纹样/命格字）", () => {
    const cards = ["灰褐棉衫", "素锦鹤氅", "半张残页", "配好的药", "青竹剑", "流云玉佩"];
    const shapes = new Set(cards.map((n) => {
      const p = chiduanPreset({ kind: "item", name: n });
      return `${p.pattern}|${p.glyph}|${p.hue}`;
    }));
    expect(shapes.size).toBeGreaterThanOrEqual(4);
  });

  it("世界书与物品底色不同，落点各归各位", () => {
    expect(chiduanSinkFor("item")).toBe("bag");
    expect(chiduanSinkFor("world")).toBe("world");
    expect(chiduanSinkFor("character")).toBe("person");
    expect(chiduanSinkFor("clue")).toBe("foreshadow");
    expect(chiduanSinkFor("time")).toBe("plot");
    const item = chiduanPreset({ kind: "item", name: "任意" });
    const world = chiduanPreset({ kind: "world", name: "任意" });
    expect(item.hue).not.toBe(world.hue);
  });

  it("空名字 / 未识别类别也给出合法预设（不抛错）", () => {
    const p = chiduanPreset({ kind: "nope" as unknown as ChiduanKind, name: "  " });
    expect(p.hue).toBeGreaterThanOrEqual(0);
    expect(p.hue).toBeLessThan(360);
    expect(p.tail).toBeGreaterThan(0.2);
    expect(p.tail).toBeLessThan(0.6);
    expect(p.sink).toBeTruthy();
    expect(CHIDUAN_SINK_LABEL[p.sink]).toBeTruthy();
  });

  it("落点选择器固定为 data-chiduan-sink 属性", () => {
    expect(chiduanSinkSelector("bag")).toBe('[data-chiduan-sink="bag"]');
  });

  it("落章文字带落点名，超长会截", () => {
    expect(chiduanStamp({ kind: "item", name: "灰褐棉衫" })).toBe("已入行装 · 灰褐棉衫");
    const long = chiduanStamp({ kind: "world", name: "一二三四五六七八九十一二三四五六" });
    expect(long.startsWith("已录世界书 · ")).toBe(true);
    expect(long.endsWith("…")).toBe(true);
  });

  it("哈希是稳定的 32 位无符号数", () => {
    expect(chiduanHash("翅端")).toBe(chiduanHash("翅端"));
    expect(chiduanHash("翅端")).toBeGreaterThanOrEqual(0);
    expect(chiduanHash("翅端")).toBeLessThanOrEqual(0xffffffff);
  });

  it("同一条发现只演一次：去重键按名字归一，不吃前后空白与大小写", () => {
    expect(chiduanCueKey({ name: " 灰褐棉衫 " })).toBe("灰褐棉衫");
    expect(chiduanCueKey({ name: "", text: "Cotton" })).toBe("cotton");
    // 流里 cue.name 与结算里拆出来的 text 是同一个名字 → 同一个键
    expect(chiduanCueKey({ name: "灰褐棉衫", text: "灰褐棉衫" })).toBe(
      chiduanCueKey({ name: "", text: "灰褐棉衫" }),
    );
    expect(CHIDUAN_DEDUPE_MS).toBeGreaterThanOrEqual(10000);
  });
});
