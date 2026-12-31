import { describe, expect, it } from "vitest";
import {
  allWants,
  arcClashes,
  arcWants,
  collideWants,
  type WantClash,
} from "./world-wants";
import { nextArc, normalizeArc, seedArcs, type WorldArc } from "./world-arcs";

const base = { sessionId: "sess-wants", round: 2, knownPlaces: ["落石镇"] };

describe("诉求网络 · 地 / 人 / 物各带诉求，撞到一起自己出戏", () => {
  it("三类实体都带诉求：地点有用途、人物有想要、物品有它自己要什么", () => {
    const arcs = seedArcs(base);
    for (const arc of arcs) {
      const nodes = arcWants(arc);
      expect(nodes.some((n) => n.kind === "place")).toBe(true);
      expect(nodes.some((n) => n.kind === "person")).toBe(true);
      expect(nodes.some((n) => n.kind === "thing")).toBe(true);
      for (const n of nodes) expect(n.want.trim().length).toBeGreaterThanOrEqual(2);
      // 每条诉求都挂在真实存在的弧与地方上
      for (const n of nodes) {
        expect(n.arcId).toBe(arc.id);
        expect(n.place).toBe(arc.place);
      }
    }
  });

  it("首批三条弧每条都撞得出至少一处（争 / 取 / 寻）", () => {
    for (const arc of seedArcs(base)) {
      const clashes = arcClashes(arc);
      expect({ title: arc.title, n: clashes.length }).toEqual({ title: arc.title, n: expect.any(Number) });
      expect(clashes.length).toBeGreaterThanOrEqual(1);
    }
    // 长期事件：主事人 / 上届魁首 / 挑战者都盯上「旧约」→ 争
    const long = seedArcs(base).find((a) => a.kind === "long")!;
    const longClash = arcClashes(long).find((c) => c.kind === "contest")!;
    expect(longClash.about).toBe("旧约");
    expect(longClash.who.length).toBeGreaterThanOrEqual(2);
    expect(longClash.text).toContain("旧约");
  });

  it("撞点只写到碰面为止：不写结局、不写谁赢、不给玩家选项", () => {
    const clashes = collideWants(seedArcs(base));
    expect(clashes.length).toBeGreaterThanOrEqual(3);
    for (const c of clashes) {
      expect(c.text).not.toMatch(/结局|选择了|结果|最终|必然|一定会赢|你必须|选项/);
      expect(c.text.length).toBeGreaterThan(8);
      expect(c.who.length).toBeGreaterThanOrEqual(1);
      expect(c.place.length).toBeGreaterThan(0);
    }
  });

  it("确定性：同输入两次撞点完全相同（id 与文本）", () => {
    const a = collideWants(seedArcs(base));
    const b = collideWants(seedArcs(base));
    expect(a.map((c) => `${c.id}:${c.text}`)).toEqual(b.map((c) => `${c.id}:${c.text}`));
  });

  it("有主之物 → 取；无主之物 → 寻；隐藏弧的撞点照样隐藏", () => {
    const spark = seedArcs(base).find((a) => a.kind === "spark")!;
    const held: WorldArc = normalizeArc({
      ...spark,
      id: "arc_held",
      kind: "spark",
      hidden: true,
      actors: [
        { name: "甲", role: "取物人", want: "把「断纹兵刃」拿到手", stance: "rival", power: 50 },
        { name: "乙", role: "守物人", want: "守住这柄兵刃", stance: "guardian", power: 60 },
      ],
      things: [{ name: "断纹兵刃", want: "只认第一个握住它的人", holder: "乙" }],
    })!;
    const take = arcClashes(held).find((c) => c.kind === "take")!;
    expect(take.who).toEqual(["甲", "乙"]);
    expect(take.hidden).toBe(true);
    expect(take.text).toContain("从乙手里取");

    const ownerless: WorldArc = normalizeArc({
      ...held,
      id: "arc_ownerless",
      actors: [{ name: "甲", role: "取物人", want: "把「断纹兵刃」拿到手", stance: "rival", power: 50 }],
      things: [{ name: "断纹兵刃", want: "只认第一个握住它的人" }],
    })!;
    const hunt = arcClashes(ownerless).find((c) => c.kind === "hunt")!;
    expect(hunt.who).toEqual(["甲"]);
    expect(hunt.text).toContain("只认第一个握住它的人");
  });

  it("物品池扩到 10 条：新起的随机事件标题不与在场弧重复，且每条都过意识检查", () => {
    let arcs: WorldArc[] = seedArcs(base);
    for (let i = 0; i < 8; i++) {
      const n = nextArc(arcs, { ...base, round: 3 + i }, i);
      expect(arcs.some((a) => a.id === n.id)).toBe(false);
      const activeTitles = arcs.filter((a) => a.stage !== "expired" && a.stage !== "resolved").map((a) => a.title);
      expect(activeTitles).not.toContain(n.title);
      expect(n.things.length).toBeGreaterThan(0);
      expect(n.things.every((t) => t.want.trim().length >= 3)).toBe(true);
      arcs = [...arcs, n];
    }
    const hidden = collideWants(arcs).filter((c) => c.hidden);
    expect(hidden.length).toBeGreaterThan(0);
    const all: WantClash[] = collideWants(arcs);
    expect(all.length).toBeGreaterThanOrEqual(6);
    // 全部节点：三类的数量都对
    const nodes = allWants(arcs);
    expect(nodes.filter((n) => n.kind === "thing").length).toBeGreaterThanOrEqual(arcs.length);
  });
});
