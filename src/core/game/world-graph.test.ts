import { describe, it, expect } from "vitest";
import {
  WORLD_PLAYER_ID,
  WORLD_EVIDENCE_LADDER,
  WorldGraphError,
  activeEdges,
  applyWorldMutation,
  buildWorldGraphFromFacts,
  createWorldGraph,
  isHoldingEdge,
  isPlacementEdge,
  projectWorldGraph,
  type WorldGraph,
  type WorldMutation,
} from "./world-graph";

function baseGraph(): WorldGraph {
  // 玩家在「临江渡酒馆」，掌柜在场；玩家拿着「半块玉佩」；有一条线索「城南旧案」
  const m: WorldMutation = {
    summary: "玩家抵达临江渡酒馆，见到掌柜。",
    entities: {
      upsert: [
        { id: WORLD_PLAYER_ID, kind: "actor", label: "你" },
        { id: "loc:临江渡酒馆", kind: "location", label: "临江渡酒馆" },
        { id: "actor:掌柜", kind: "actor", label: "掌柜" },
        { id: "item:半块玉佩", kind: "item", label: "半块玉佩" },
        { id: "evidence:城南旧案", kind: "evidence", label: "城南旧案" },
      ],
    },
    edges: {
      upsert: [
        { fromId: WORLD_PLAYER_ID, type: "at", toId: "loc:临江渡酒馆", value: { role: "placement" } },
        { fromId: "actor:掌柜", type: "at", toId: "loc:临江渡酒馆", value: { role: "placement" } },
        { fromId: WORLD_PLAYER_ID, type: "holding", toId: "item:半块玉佩", value: { role: "holding" } },
      ],
    },
    stateSlots: {
      upsert: [
        { id: "slot:clock", kind: "timer", label: "游戏内时间", value: "第1日·午" },
        { id: "slot:hp", ownerEntityId: WORLD_PLAYER_ID, kind: "resource", label: "你·气血", value: 100 },
        { id: "slot:affinity:actor:掌柜", ownerEntityId: WORLD_PLAYER_ID, kind: "relation", label: "掌柜·好感", value: 12 },
      ],
    },
  };
  return applyWorldMutation(createWorldGraph(), m, { turn: 1, rawInput: "走进酒馆" }).graph;
}

function codeOf(fn: () => unknown): string | undefined {
  try {
    fn();
    return undefined;
  } catch (e) {
    return e instanceof WorldGraphError ? e.code : `OTHER:${(e as Error)?.message}`;
  }
}

describe("world-graph: 基础", () => {
  it("空图：版本 1、四本账为空、无有效边", () => {
    const g = createWorldGraph();
    expect(g.version).toBe(1);
    expect(g.entities).toEqual([]);
    expect(g.edges).toEqual([]);
    expect(g.slots).toEqual([]);
    expect(g.events).toEqual([]);
    expect(activeEdges(g)).toEqual([]);
  });

  it("角色识别：placement/holding 边按 role 或 type 都认", () => {
    expect(isPlacementEdge({ type: "at", value: { role: "placement" } })).toBe(true);
    expect(isPlacementEdge({ type: "within" })).toBe(true);
    expect(isPlacementEdge({ type: "relationship", value: { role: "relation" } })).toBe(false);
    expect(isHoldingEdge({ type: "holding" })).toBe(true);
    expect(isHoldingEdge({ type: "holds" })).toBe(true);
    expect(isHoldingEdge({ type: "holding", value: { role: "holding" } })).toBe(true);
    expect(isHoldingEdge({ type: "at" })).toBe(false);
  });

  it("applyWorldMutation：不改传入的图，返回新图并追加事件", () => {
    const before = baseGraph();
    const snapshot = JSON.stringify(before);
    const res = applyWorldMutation(
      before,
      { summary: "推门进来，掌柜抬头看了一眼。", entities: { upsert: [{ id: "actor:掌柜", kind: "actor", label: "掌柜", status: "打量中" }] } },
      { turn: 2, rawInput: "推门" }
    );
    expect(JSON.stringify(before)).toBe(snapshot);
    expect(res.graph).not.toBe(before);
    expect(res.event).toEqual({
      id: "evt-2",
      turn: 2,
      actionKind: "custom",
      rawInput: "推门",
      outcomeSummary: "推门进来，掌柜抬头看了一眼。",
    });
    expect(res.graph.events.map((e) => e.id)).toEqual(["evt-1", "evt-2"]);
    const shopkeeper = res.graph.entities.find((e) => e.id === "actor:掌柜")!;
    expect(shopkeeper.status).toBe("打量中");
    expect(shopkeeper.createdEventId).toBe("evt-1");
    expect(shopkeeper.updatedEventId).toBe("evt-2");
  });

  it("实体缺少 id/label 被拒（WORLD_ENTITY_INVALID）", () => {
    expect(codeOf(() => applyWorldMutation(createWorldGraph(), { summary: "x", entities: { upsert: [{ id: "", kind: "actor", label: "" }] } }, { turn: 1, rawInput: "" }))).toBe("WORLD_ENTITY_INVALID");
  });

  it("同 id 事件重复提交时覆盖而不是堆两条", () => {
    const g = baseGraph();
    const again = applyWorldMutation(g, { summary: "改主意了。" }, { turn: 1, rawInput: "重来" }).graph;
    expect(again.events).toHaveLength(1);
    expect(again.events[0]!.outcomeSummary).toBe("改主意了。");
  });
});

describe("world-graph: 证据阶梯", () => {
  it("证据只能沿阶梯前进：unknown → collected → verified", () => {
    const g = baseGraph();
    const r1 = applyWorldMutation(
      g,
      { summary: "翻到一页旧档。", evidence: { transitions: [{ entityId: "evidence:城南旧案", from: "unknown", to: "collected" }] } },
      { turn: 2, rawInput: "翻档案" }
    );
    expect(r1.graph.entities.find((e) => e.id === "evidence:城南旧案")!.status).toBe("collected");
    const r2 = applyWorldMutation(
      r1.graph,
      { summary: "问到了活人作证。", evidence: { transitions: [{ entityId: "evidence:城南旧案", to: "verified" }] } },
      { turn: 3, rawInput: "找人作证" }
    );
    expect(r2.graph.entities.find((e) => e.id === "evidence:城南旧案")!.status).toBe("verified");
  });

  it("证据状态倒退被拒（WORLD_EVIDENCE_BACKWARDS）并带当前状态", () => {
    const g = baseGraph();
    const t = applyWorldMutation(g, { summary: "x", evidence: { transitions: [{ entityId: "evidence:城南旧案", to: "verified" }] } }, { turn: 2, rawInput: "x" }).graph;
    try {
      applyWorldMutation(t, { summary: "x", evidence: { transitions: [{ entityId: "evidence:城南旧案", to: "seen" }] } }, { turn: 3, rawInput: "x" });
      expect.unreachable("应当抛错");
    } catch (e) {
      expect(e).toBeInstanceOf(WorldGraphError);
      const err = e as WorldGraphError;
      expect(err.code).toBe("WORLD_EVIDENCE_BACKWARDS");
      expect(err.details).toMatchObject({ current: "verified", to: "seen" });
    }
  });

  it("from 与当前状态不一致被拒（WORLD_EVIDENCE_TRANSITION_MISMATCH）", () => {
    const g = baseGraph();
    expect(
      codeOf(() =>
        applyWorldMutation(g, { summary: "x", evidence: { transitions: [{ entityId: "evidence:城南旧案", from: "collected", to: "verified" }] } }, { turn: 2, rawInput: "x" })
      )
    ).toBe("WORLD_EVIDENCE_TRANSITION_MISMATCH");
  });

  it("非证据类实体不能做证据推进（WORLD_EVIDENCE_ENTITY_TYPE）", () => {
    const g = baseGraph();
    expect(
      codeOf(() =>
        applyWorldMutation(g, { summary: "x", evidence: { transitions: [{ entityId: "item:半块玉佩", to: "collected" }] } }, { turn: 2, rawInput: "x" })
      )
    ).toBe("WORLD_EVIDENCE_ENTITY_TYPE");
  });

  it("未知目标状态被拒（WORLD_EVIDENCE_STATUS_INVALID）", () => {
    const g = baseGraph();
    expect(
      codeOf(() =>
        applyWorldMutation(g, { summary: "x", evidence: { transitions: [{ entityId: "evidence:城南旧案", to: "proven" as never }] } }, { turn: 2, rawInput: "x" })
      )
    ).toBe("WORLD_EVIDENCE_STATUS_INVALID");
  });

  it("阶梯是完整的 8 档且单调", () => {
    expect([...WORLD_EVIDENCE_LADDER]).toEqual(["unknown", "hinted", "seen", "collected", "verified", "weaponized", "exposed", "exhausted"]);
    // clue / claim / proof_chain 也是证据类
    for (const kind of ["clue", "claim", "proof_chain"] as const) {
      const m: WorldMutation = { summary: "x", entities: { upsert: [{ id: "e:" + kind, kind, label: kind }] }, evidence: { transitions: [{ entityId: "e:" + kind, to: "seen" }] } };
      const g = applyWorldMutation(createWorldGraph(), m, { turn: 1, rawInput: "x" }).graph;
      expect(g.entities[0]!.status).toBe("seen");
    }
  });
});

describe("world-graph: 边与引用", () => {
  it("边端点必须存在（WORLD_REFERENCE_MISSING）", () => {
    const g = baseGraph();
    expect(codeOf(() => applyWorldMutation(g, { summary: "x", edges: { upsert: [{ fromId: "actor:不存在", type: "holding", toId: "item:半块玉佩" }] } }, { turn: 2, rawInput: "x" }))).toBe("WORLD_REFERENCE_MISSING");
    expect(codeOf(() => applyWorldMutation(g, { summary: "x", edges: { upsert: [{ fromId: WORLD_PLAYER_ID, type: "at", toId: "loc:不存在" }] } }, { turn: 2, rawInput: "x" }))).toBe("WORLD_REFERENCE_MISSING");
  });

  it("同回合 upsert 的新实体可以作为边端点", () => {
    const g = baseGraph();
    const next = applyWorldMutation(
      g,
      {
        summary: "掌柜把一块令牌放在柜台上。",
        entities: { upsert: [{ id: "item:旧令牌", kind: "item", label: "旧令牌" }] },
        edges: { upsert: [{ fromId: "actor:掌柜", type: "holding", toId: "item:旧令牌", value: { role: "holding" } }] },
      },
      { turn: 2, rawInput: "看柜台" }
    ).graph;
    expect(activeEdges(next).some((e) => e.fromId === "actor:掌柜" && e.toId === "item:旧令牌")).toBe(true);
  });

  it("实体不能持有自己（WORLD_HOLDING_SELF）", () => {
    const g = baseGraph();
    expect(codeOf(() => applyWorldMutation(g, { summary: "x", edges: { upsert: [{ fromId: "actor:掌柜", type: "holding", toId: "actor:掌柜", value: { role: "holding" } }] } }, { turn: 2, rawInput: "x" }))).toBe("WORLD_HOLDING_SELF");
  });

  it("结束不存在的边被拒（WORLD_EDGE_MISSING）", () => {
    const g = baseGraph();
    expect(codeOf(() => applyWorldMutation(g, { summary: "x", edges: { expire: ["edge:no-such"] } }, { turn: 2, rawInput: "x" }))).toBe("WORLD_EDGE_MISSING");
  });

  it("过期边保留在历史里但不再 active；重新 upsert 同 id 会开新一段有效期", () => {
    const g = baseGraph();
    const edgeId = `edge:holding:${WORLD_PLAYER_ID}->item:半块玉佩`;
    // 交出玉佩：先给它一个新去向（掌柜持有），原持有边到期
    const handed = applyWorldMutation(
      g,
      {
        summary: "把玉佩交给掌柜。",
        edges: {
          expire: [edgeId],
          upsert: [{ fromId: "actor:掌柜", type: "holding", toId: "item:半块玉佩", value: { role: "holding" } }],
        },
      },
      { turn: 2, rawInput: "递过去" }
    ).graph;
    const oldEdge = handed.edges.find((e) => e.id === edgeId)!;
    expect(oldEdge.validUntilEventId).toBe("evt-2");
    expect(oldEdge.validFromEventId).toBe("evt-1");
    expect(activeEdges(handed).some((e) => e.id === edgeId)).toBe(false);
    // 拿回来：同 id upsert → 新有效期从 evt-3 开始
    const taken = applyWorldMutation(
      handed,
      {
        summary: "又把玉佩拿回来。",
        edges: {
          upsert: [{ fromId: WORLD_PLAYER_ID, type: "holding", toId: "item:半块玉佩", value: { role: "holding" } }],
        },
      },
      { turn: 3, rawInput: "拿回来" }
    ).graph;
    const revived = taken.edges.find((e) => e.id === edgeId)!;
    expect(revived.validFromEventId).toBe("evt-3");
    expect(revived.validUntilEventId).toBeNull();
    expect(taken.edges.filter((e) => e.id === edgeId)).toHaveLength(1);
  });
});

describe("world-graph: 位置/持有连续性", () => {
  it("玩家离开酒馆却没登记新地点 → WORLD_PLACEMENT_UNRESOLVED（点出受影响实体）", () => {
    const g = baseGraph();
    const playerAt = activeEdges(g).find((e) => e.fromId === WORLD_PLAYER_ID && isPlacementEdge(e))!;
    try {
      applyWorldMutation(g, { summary: "转眼不见。", edges: { expire: [playerAt.id] } }, { turn: 2, rawInput: "离开" });
      expect.unreachable("应当抛错");
    } catch (e) {
      const err = e as WorldGraphError;
      expect(err.code).toBe("WORLD_PLACEMENT_UNRESOLVED");
      expect(err.details?.affected).toEqual([WORLD_PLAYER_ID]);
    }
  });

  it("旧位置到期 + 同回合登记新地点 → 通过", () => {
    const g = baseGraph();
    const playerAt = activeEdges(g).find((e) => e.fromId === WORLD_PLAYER_ID && isPlacementEdge(e))!;
    const next = applyWorldMutation(
      g,
      {
        summary: "出了酒馆，走到江边。",
        entities: { upsert: [{ id: "loc:临江渡口", kind: "location", label: "临江渡口" }] },
        edges: {
          expire: [playerAt.id],
          upsert: [{ fromId: WORLD_PLAYER_ID, type: "at", toId: "loc:临江渡口", value: { role: "placement" } }],
        },
      },
      { turn: 2, rawInput: "出去走走" }
    ).graph;
    expect(activeEdges(next).some((e) => e.fromId === WORLD_PLAYER_ID && e.toId === "loc:临江渡口")).toBe(true);
    expect(activeEdges(next).some((e) => e.fromId === WORLD_PLAYER_ID && e.toId === "loc:临江渡酒馆")).toBe(false);
  });

  it("被持物失去旧持有边：无新去向且无状态变化 → 拒绝；给了状态变化（如损毁）→ 通过", () => {
    const g = baseGraph();
    const holdEdge = activeEdges(g).find((e) => e.fromId === WORLD_PLAYER_ID && e.toId === "item:半块玉佩")!;
    expect(codeOf(() => applyWorldMutation(g, { summary: "玉佩没了。", edges: { expire: [holdEdge.id] } }, { turn: 2, rawInput: "丢" }))).toBe("WORLD_PLACEMENT_UNRESOLVED");
    const ok = applyWorldMutation(
      g,
      {
        summary: "玉佩碎在石阶上。",
        entities: { upsert: [{ id: "item:半块玉佩", kind: "item", label: "半块玉佩", status: "损毁" }] },
        edges: { expire: [holdEdge.id] },
      },
      { turn: 2, rawInput: "摔" }
    ).graph;
    expect(ok.entities.find((e) => e.id === "item:半块玉佩")!.status).toBe("损毁");
    expect(activeEdges(ok).some((e) => e.id === holdEdge.id)).toBe(false);
  });

  it("状态没变（同名状态重复写入）不算解释去向", () => {
    const g = baseGraph();
    const withStatus = applyWorldMutation(
      g,
      { summary: "x", entities: { upsert: [{ id: "item:半块玉佩", kind: "item", label: "半块玉佩", status: "完好" }] } },
      { turn: 2, rawInput: "x" }
    ).graph;
    const holdEdge = activeEdges(withStatus).find((e) => e.toId === "item:半块玉佩" && isHoldingEdge(e))!;
    expect(codeOf(() => applyWorldMutation(withStatus, { summary: "x", entities: { upsert: [{ id: "item:半块玉佩", kind: "item", label: "半块玉佩", status: "完好" }] }, edges: { expire: [holdEdge.id] } }, { turn: 3, rawInput: "x" }))).toBe("WORLD_PLACEMENT_UNRESOLVED");
  });
});

describe("world-graph: 从事实投影", () => {
  const facts = {
    round: 3,
    playerName: "沈青",
    clock: { day: 2, period: 3 },
    places: { current: "临江渡酒馆", known: ["临江渡酒馆", "渡口"] },
    characters: [
      { name: "沈青", status: { hp: 80, spirit: 42, desire: 10, location: "临江渡酒馆" } },
      { name: "掌柜", status: { hp: 100, location: "临江渡酒馆" } },
      { name: "阿九", status: { location: "渡口", spirit: 30 } },
      { name: "老赵", status: { dead: true, deadRound: 2 } },
    ],
    items: [
      { name: "半块玉佩", quantity: 1, owner: "主角" },
      { name: "碎银", quantity: 12, owner: "沈青" },
      { name: "账本", quantity: 1, owner: "掌柜" },
    ],
    relations: { 掌柜: { level: 25, reason: "打听旧案" }, 阿九: 5 },
    timeline: [
      { round: 1, action: "醒来", summary: "在客栈睁眼。" },
      { round: 2, action: "走进酒馆", summary: "掌柜抬头看了一眼。" },
      { round: 3, action: "打听旧案", summary: "掌柜压低了声音。" },
    ],
  };

  it("玩家、角色、地点、持有边都按 id 稳定生成", () => {
    const g = buildWorldGraphFromFacts(facts);
    expect(g.version).toBe(1);
    const ids = g.entities.map((e) => e.id);
    expect(ids).toContain(WORLD_PLAYER_ID);
    expect(ids).toContain("actor:掌柜");
    expect(ids).toContain("actor:阿九");
    expect(ids).toContain("loc:临江渡酒馆");
    expect(ids).toContain("loc:渡口");
    expect(ids).toContain("item:半块玉佩");
    // 玩家卡并入 actor_player，不再另起一个 actor:沈青
    expect(ids).not.toContain("actor:沈青");
    // 死亡状态保留
    expect(g.entities.find((e) => e.id === "actor:老赵")!.status).toBe("dead");
    // 两次构建完全一致
    expect(JSON.stringify(buildWorldGraphFromFacts(facts))).toBe(JSON.stringify(g));
  });

  it("持有边：主角/空归属/玩家名都归玩家；别人的归别人", () => {
    const g = buildWorldGraphFromFacts(facts);
    const holderOf = (itemLabel: string) => {
      const item = g.entities.find((e) => e.kind === "item" && e.label === itemLabel)!;
      const edge = activeEdges(g).find((e) => e.toId === item.id && isHoldingEdge(e))!;
      return edge.fromId;
    };
    expect(holderOf("半块玉佩")).toBe(WORLD_PLAYER_ID);
    expect(holderOf("碎银")).toBe(WORLD_PLAYER_ID);
    expect(holderOf("账本")).toBe("actor:掌柜");
  });

  it("事件只留最近 12 轮并按轮次排序", () => {
    const many = Array.from({ length: 20 }, (_, i) => ({ round: i + 1, action: `a${i + 1}`, summary: `s${i + 1}` }));
    const g = buildWorldGraphFromFacts({ ...facts, timeline: many });
    expect(g.events).toHaveLength(12);
    expect(g.events[0]!.turn).toBe(9);
    expect(g.events[11]!.turn).toBe(20);
  });

  it("投影：所在、在场、持有、状态、关系、时间、证据都能读出来", () => {
    const g = buildWorldGraphFromFacts({
      ...facts,
      evidence: [{ name: "城南旧案", status: "collected" }, { name: "假药方", status: "whatever" as never }],
    });
    const p = projectWorldGraph(g);
    expect(p.time).toBe("第1年1月2日·下午");
    expect(p.playerLabel).toBe("沈青");
    expect(p.location).toEqual(["临江渡酒馆"]);
    expect(p.present).toContain("掌柜");
    expect(p.present).not.toContain("阿九");
    expect(p.holding).toContain("半块玉佩");
    expect(p.holding).toContain("碎银（×12）");
    expect(p.holding).not.toContain("账本");
    expect(p.status).toEqual(expect.arrayContaining(["气血：80", "灵力：42", "欲念：10"]));
    expect(p.relations.join("；")).toContain("掌柜·好感：25（打听旧案）");
    expect(p.evidence).toEqual(["城南旧案：已收集", "假药方：未知"]);
    expect(p.brief).toContain("【世界状态】");
    expect(p.brief).toContain("时间：第1年1月2日·下午");
    expect(p.brief).toContain("沈青 所在：临江渡酒馆");
    expect(p.brief).toContain("在场：掌柜");
    expect(p.brief).toContain("持有：半块玉佩、碎银（×12）");
  });

  it("空世界：不编造地点/在场，持有显示（空）", () => {
    const p = projectWorldGraph(buildWorldGraphFromFacts({ round: 0 }));
    expect(p.playerLabel).toBe("你");
    expect(p.location).toEqual([]);
    expect(p.present).toEqual([]);
    expect(p.holding).toEqual([]);
    expect(p.time).toBeNull();
    expect(p.brief).toContain("尚未明确");
    expect(p.brief).toContain("持有：（空）");
  });

  it("presentNames 里没有人物卡的人也会补 actor 并站到玩家所在地", () => {
    const g = buildWorldGraphFromFacts({
      round: 1,
      places: { current: "临江渡酒馆", known: [] },
      presentNames: ["阿九", "掌柜"],
    });
    const p = projectWorldGraph(g);
    expect(p.present).toEqual(expect.arrayContaining(["阿九", "掌柜"]));
    expect(g.entities.map((e) => e.id)).toContain("actor:阿九");
  });
});
