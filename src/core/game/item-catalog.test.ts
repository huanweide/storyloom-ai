/**
 * AI 自定义物品测试（用户 2026-12-19：AI 编的道具要能真的进游戏、能改）。
 */
import { describe, it, expect } from "vitest";
import { createCustomItem, editCustomItem, listCustomItems, markAsCustom } from "./item-catalog";
import type { GameItem } from "./types";

const base = (over: Partial<GameItem> = {}): GameItem => ({
  name: "加速器",
  quantity: 1,
  category: "other",
  source: "第3轮获得",
  acquiredRound: 3,
  owner: "主角",
  ...over,
});

describe("createCustomItem · 玩家/AI 造物", () => {
  it("造出一件带 custom=true、来源、归属的真实物品", () => {
    const it = createCustomItem({ name: "九阴真经", round: 7, description: "上古秘籍", price: 1200, icon: "book" });
    expect(it.name).toBe("九阴真经");
    expect(it.custom).toBe(true);
    expect(it.quantity).toBe(1);
    expect(it.owner).toBe("主角");
    expect(it.acquiredRound).toBe(7);
    expect(it.source).toContain("第7轮");
    expect(it.description).toBe("上古秘籍");
    expect(it.price).toBe(1200);
    expect(it.icon).toBe("book");
  });

  it("空名拒绝；非法品类回落 other；非法数量回落 1", () => {
    expect(() => createCustomItem({ name: "  " })).toThrow();
    const it = createCustomItem({ name: "回春丹", category: "bogus", quantity: -3 });
    expect(it.category).toBe("other");
    expect(it.quantity).toBe(1);
  });
});

describe("editCustomItem · 修改器", () => {
  it("改名、换图标、写描述、定价、改品类、改加成", () => {
    const items = [base()];
    const out = editCustomItem(items, { name: "加速器" }, {
      name: "九阴真经", icon: "📖", description: "内力暴涨", price: 900, category: "quest", effect: { atk: 5 },
    });
    expect(out[0].name).toBe("九阴真经");
    expect(out[0].icon).toBe("📖");
    expect(out[0].description).toBe("内力暴涨");
    expect(out[0].price).toBe(900);
    expect(out[0].category).toBe("quest");
    expect(out[0].effect?.atk).toBe(5);
    expect(items[0].name).toBe("加速器"); // 原数组不动
  });

  it("按归属隔离：别人的同名物品不被改", () => {
    const items = [base({ owner: "主角" }), base({ owner: "苏绾", price: 1 })];
    const out = editCustomItem(items, { name: "加速器", owner: "主角" }, { price: 99 });
    expect(out[0].price).toBe(99);
    expect(out[1].price).toBe(1);
  });

  it("找不到时原样返回", () => {
    const items = [base()];
    expect(editCustomItem(items, { name: "不存在" }, { price: 1 })).toEqual(items);
  });
});

describe("listCustomItems / markAsCustom", () => {
  it("只列 custom=true 的；markAsCustom 可补标", () => {
    const items: GameItem[] = [base({ custom: true }), base({ name: "普通铁剑", custom: undefined })];
    expect(listCustomItems(items).map((i) => i.name)).toEqual(["加速器"]);
    const marked = markAsCustom(items, "普通铁剑");
    expect(listCustomItems(marked).map((i) => i.name)).toEqual(["加速器", "普通铁剑"]);
  });
});
