// @vitest-environment node
/**
 * 交易背包分拣（v3.35.0）· 纯函数测试
 * 斯瑞：交易要能点开她的背包看（我也是）；背包以后东西会很多，排版要注意。
 */
import { describe, it, expect } from "vitest";
import {
  SELF_OWNER_ALIASES,
  TRADE_PICK_MAX,
  bagPeek,
  bagSummary,
  findBagItem,
  isSelfOwner,
  normalizeBag,
  splitBags,
  togglePick,
} from "./trade-bag";

describe("trade-bag · 谁是「我的」", () => {
  it("主角/我/自己/没写 owner 都算我的；本名（如阮白）算我的；别人名下不算", () => {
    expect(SELF_OWNER_ALIASES).toEqual(["主角", "我", "自己"]);
    for (const o of ["主角", "我", "自己", "", null, undefined]) expect(isSelfOwner(o)).toBe(true);
    expect(isSelfOwner("阮白", ["阮白"])).toBe(true);
    expect(isSelfOwner("墨渊", ["阮白"])).toBe(false);
    expect(isSelfOwner("谢长歌")).toBe(false);
  });

  it("normalizeBag：去空名/修数量/同名合并数量相加，保留气运、禁忌、新标记", () => {
    const out = normalizeBag([
      { name: " 半包药材 ", quantity: 0 },
      { name: "玉简", quantity: 2, aura: " 清贵 ", bound: "不可丢弃", isNew: true },
      { name: "玉简", quantity: 3 },
      { name: "   ", quantity: 9 },
      null as unknown as { name: string },
      { name: "早膳", quantity: 1.9 },
    ]);
    expect(out.map((x) => [x.name, x.quantity])).toEqual([
      ["半包药材", 1],
      ["玉简", 5],
      ["早膳", 1],
    ]);
    expect(out[1].aura).toBe("清贵");
    expect(out[1].bound).toBe("不可丢弃");
    expect(out[1].isNew).toBe(true);
  });

  it("splitBags：我的背包收到主角/我/自己/本名/没写 owner 的；对方的背包只收 owner 正好是 TA 的；旁人东西两只都不进", () => {
    const items = [
      { name: "半包药材", quantity: 1, owner: "主角" },
      { name: "缺页簿子", quantity: 1, owner: "谢长歌" },
      { name: "半张残页", quantity: 2, owner: "谢长歌" },
      { name: "早膳", quantity: 1, owner: "阮白" },
      { name: "旧帕子" }, // 没写 owner → 我的
      { name: "旁人的伞", quantity: 1, owner: "路人甲" },
    ];
    const { mine, theirs } = splitBags(items, ["阮白"], "谢长歌");
    expect(mine.map((x) => x.name)).toEqual(["半包药材", "早膳", "旧帕子"]);
    expect(theirs.map((x) => [x.name, x.quantity])).toEqual([
      ["缺页簿子", 1],
      ["半张残页", 2],
    ]);
    // 两只背包不重叠、都不含旁人的伞
    expect(mine.some((x) => x.name === "旁人的伞")).toBe(false);
    expect(theirs.some((x) => x.name === "旁人的伞")).toBe(false);
  });

  it("不知道对方有什么（她的东西没出现在背包里）→ 对方背包为空，不编", () => {
    const { mine, theirs } = splitBags([{ name: "半包药材", owner: "主角" }], ["阮白"], "墨渊");
    expect(mine).toHaveLength(1);
    expect(theirs).toEqual([]);
  });

  it("meNames 可传字符串或数组；不传时只认别名/空 owner", () => {
    expect(splitBags([{ name: "早膳", owner: "阮白" }], "阮白", "墨渊").mine).toHaveLength(1);
    expect(splitBags([{ name: "早膳", owner: "阮白" }], [], "墨渊").mine).toHaveLength(0);
    expect(splitBags([{ name: "早膳", owner: "我" }], [], "墨渊").mine).toHaveLength(1);
  });
});

describe("trade-bag · 折叠态与勾选", () => {
  it("bagSummary：有东西「共 N 件」，空「空着」；bagPeek：前 3 件 + 还有几件", () => {
    expect(bagSummary([])).toBe("空着");
    expect(bagSummary([{ name: "a" }, { name: "b" }])).toBe("共 2 件");
    const items = ["一", "二", "三", "四", "五"].map((name) => ({ name }));
    expect(bagPeek(items)).toEqual({ names: ["一", "二", "三"], more: 2 });
    expect(bagPeek(items, 5)).toEqual({ names: ["一", "二", "三", "四", "五"], more: 0 });
    expect(bagPeek([])).toEqual({ names: [], more: 0 });
  });

  it("togglePick：点一下加、再点取消；到上限（6）不再加；空名忽略；不改原数组", () => {
    expect(TRADE_PICK_MAX).toBe(6);
    const a = togglePick([], "玉简");
    expect(a).toEqual(["玉简"]);
    expect(togglePick(a, "玉简")).toEqual([]);
    expect(a).toEqual(["玉简"]); // 原数组没被动
    const full = ["1", "2", "3", "4", "5", "6"];
    expect(togglePick(full, "七")).toEqual(full);
    expect(togglePick(full, "3")).toEqual(["1", "2", "4", "5", "6"]); // 满了仍可取消
    expect(togglePick(a, "   ")).toEqual(["玉简"]);
  });

  it("findBagItem：按名字找那一行（拿到气运/禁忌/数量）", () => {
    const items = [{ name: "玉简", quantity: 2, aura: "清贵" }];
    expect(findBagItem(items, " 玉简 ")?.aura).toBe("清贵");
    expect(findBagItem(items, "没有")).toBeUndefined();
  });
});
