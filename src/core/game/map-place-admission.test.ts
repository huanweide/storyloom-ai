import { describe, expect, it } from "vitest";
import { acceptPlaceName } from "./map-place-admission";
import { normalizePlaces, registerPlace, travelTo } from "./place-ledger";
import { buildPlaceTree } from "./place-tree";

describe("地牢追查与地图共用的地名准入", () => {
  it.each(["青云宗", "柳溪村", "柳溪村子", "王家房子", "陈家老屋", "临江渡口", "水月河", "清溪河岸", "青阳河流", "烟波江", "柳湾溪"])(
    "%s 在出发前就可入图，抵达后沿用同一个节点",
    (name) => {
      const before = normalizePlaces({ current: "青石城", known: ["青石城"] });
      const known = registerPlace(before, name);
      const tree = buildPlaceTree(known.known.filter((n) => acceptPlaceName(n)));
      expect(tree.nodes[name]?.name).toBe(name);
      expect(known.current).toBe(before.current);
      expect(known.visits[name] || 0).toBe(0);
      const arrived = travelTo(known, name, 3);
      expect(arrived.next.current).toBe(name);
      expect(arrived.next.visits[name]).toBe(1);
      expect(arrived.next.known.filter((n) => n === name)).toHaveLength(1);
    },
  );

  it.each(["宗门", "村子", "房子", "河流", "河边", "渡口", "某个山里的村子", "一间破房子", "听说，青云宗", "李江", "叶村", "掌门", "城志"])(
    "拒绝泛称、叙述片段、人物和书名 %s",
    (name) => expect(acceptPlaceName(name, new Set(["李江", "叶村"]))).toBe(false),
  );

  it("兼容旧档的罕见地名，强制保留不覆盖身份过滤", () => {
    const people = new Set(["叶村"]);
    expect(acceptPlaceName("朱雀台北", people, true)).toBe(true);
    for (const name of ["叶村", "掌门", "城志"]) expect(acceptPlaceName(name, people, true)).toBe(false);
  });
});
