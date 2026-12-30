/**
 * 太吾式格子探索地图 · 纯函数测试（v3.32.0）
 * 这里念的都是「格子怎么移 / 地点怎么摆 / 模型推演的结果怎么落进格子 / 没有了怎么记」。
 */
import { describe, it, expect } from "vitest";
import {
  EXPLORE_COLS,
  EXPLORE_ROWS,
  EXPLORE_MAX_DEPTH,
  moveExploreCursor,
  inExploreGrid,
  exploreSpiralOrder,
  exploreCenter,
  exploreCellKey,
  exploreNodeId,
  exploreKindOfName,
  bootstrapExploreMap,
  nodeAtCell,
  hereNodeOf,
  exploreLayerDepth,
  exploreLayerTrail,
  parseExpansion,
  applyExpansion,
  markExploreLayerExhausted,
  reconcileExploreHere,
  normalizeExploreMap,
  type ExploreMapState,
} from "./explore-map";

describe("explore-map · 格子与光标（太吾式 WASD）", () => {
  it("7×5 = 35 格；W/A/S/D 四向移动，到边界就 blocked 且坐标不动", () => {
    expect(EXPLORE_COLS * EXPLORE_ROWS).toBe(35);
    expect(exploreCenter()).toEqual({ x: 3, y: 2 });
    const c = exploreCenter();
    expect(moveExploreCursor(c, "up")).toEqual({ x: 3, y: 1, blocked: false });
    expect(moveExploreCursor(c, "down")).toEqual({ x: 3, y: 3, blocked: false });
    expect(moveExploreCursor(c, "left")).toEqual({ x: 2, y: 2, blocked: false });
    expect(moveExploreCursor(c, "right")).toEqual({ x: 4, y: 2, blocked: false });
    expect(moveExploreCursor({ x: 0, y: 0 }, "up").blocked).toBe(true);
    expect(moveExploreCursor({ x: 0, y: 0 }, "left")).toEqual({ x: 0, y: 0, blocked: true });
    expect(moveExploreCursor({ x: 6, y: 4 }, "right")).toEqual({ x: 6, y: 4, blocked: true });
    expect(moveExploreCursor({ x: 6, y: 4 }, "down")).toEqual({ x: 6, y: 4, blocked: true });
    expect(inExploreGrid(7, 0)).toBe(false);
    expect(inExploreGrid(0, 5)).toBe(false);
    expect(inExploreGrid(6, 4)).toBe(true);
  });

  it("spiral 格序从中心开始、覆盖全部 35 格且不重复；第二格贴着中心", () => {
    const order = exploreSpiralOrder();
    expect(order.length).toBe(35);
    expect(order[0]).toEqual(exploreCenter());
    expect(new Set(order.map((p) => exploreCellKey(p.x, p.y))).size).toBe(35);
    expect(order[1]).toEqual({ x: 3, y: 1 });
  });
});

describe("explore-map · 建档（bootstrap）", () => {
  const state = bootstrapExploreMap({
    world: "九霄",
    places: ["藏经阁", "魔域", "揽月殿", "藏经阁"],
    currentPlace: "揽月殿",
    now: 111,
  });

  it("当前所在放正中心，其余地点按 spiral 铺开；重名去重；root 是外部层", () => {
    expect(state.version).toBe(1);
    expect(state.world).toBe("九霄");
    const here = hereNodeOf(state)!;
    expect(here.name).toBe("揽月殿");
    expect(here.x).toBe(3);
    expect(here.y).toBe(2);
    expect(state.hereNodeId).toBe(here.id);
    expect(here.id).toBe(exploreNodeId("root", 3, 2));
    expect(state.layers.root.name).toBe("九霄");
    expect(state.layers.root.kind).toBe("outer");
    expect(state.layers.root.nodeIds.length).toBe(3);
    expect(state.updatedAt).toBe(111);
    expect(nodeAtCell(state, "root", 3, 1)?.name).toBe("藏经阁");
    expect(nodeAtCell(state, "root", 3, 3)?.name).toBe("魔域");
  });

  it("没给 currentPlace 时没有 here；地名类型由尾字推（推不出给「处」）", () => {
    const s = bootstrapExploreMap({ places: ["无名之地"], now: 1 });
    expect(s.hereNodeId).toBe("");
    expect(s.world).toBe("");
    expect(s.layers.root.name).toBe("天下");
    expect(exploreKindOfName("藏经阁").length).toBeGreaterThan(0);
    expect(exploreKindOfName("无名之地")).toBeTruthy();
  });
});

describe("explore-map · 模型推演的解析（parseExpansion）", () => {
  it("剥掉 ```json 围栏后读出 name/kind/note/rooms/interiorName", () => {
    const raw = '```json\n' + JSON.stringify({
      name: "青云书院",
      kind: "书院",
      note: "青瓦白墙，檐下挂着旧匾。",
      interiorName: "书院内院",
      rooms: [
        { name: "讲学堂", kind: "堂", note: "几排旧木案" },
        { name: "藏书楼", kind: "楼" },
        { name: "讲学堂" },
        { name: "" },
      ],
    }) + "\n```";
    const p = parseExpansion(raw);
    expect(p.none).toBeUndefined();
    expect(p.draft?.name).toBe("青云书院");
    expect(p.draft?.kind).toBe("书院");
    expect(p.draft?.interiorName).toBe("书院内院");
    expect(p.draft?.rooms?.map((r) => r.name)).toEqual(["讲学堂", "藏书楼"]);
  });

  it("none:true 或读不懂 → none + reason（不再硬造）", () => {
    expect(parseExpansion('{"none":true,"reason":"此地荒芜，无路可走"}')).toEqual({ none: true, reason: "此地荒芜，无路可走" });
    expect(parseExpansion('{"none":true}').none).toBe(true);
    expect(parseExpansion("完全不像是 JSON").none).toBe(true);
    expect(parseExpansion("").none).toBe(true);
    expect(parseExpansion('{"kind":"殿"}').none).toBe(true);
  });
});

describe("explore-map · 把扩展落进格子（applyExpansion）", () => {
  const base = bootstrapExploreMap({ world: "九霄", places: ["揽月殿", "魔域"], currentPlace: "揽月殿", now: 1 });

  it("空地 → 新地点；层里多一个 id；原 state 不被改（不可变）", () => {
    const res = applyExpansion(base, {
      layerId: "root",
      x: 2,
      y: 2,
      draft: { name: "听雪巷", kind: "巷", note: "窄而深的一条小巷" },
      now: 7,
    });
    expect(res.error).toBeUndefined();
    expect(res.node?.name).toBe("听雪巷");
    expect(res.node?.id).toBe(exploreNodeId("root", 2, 2));
    expect(res.node?.childLayerId).toBeUndefined();
    expect(res.state.layers.root.nodeIds.length).toBe(3);
    expect(nodeAtCell(res.state, "root", 2, 2)?.name).toBe("听雪巷");
    expect(base.layers.root.nodeIds.length).toBe(2);
    expect(base.nodes[res.node!.id]).toBeUndefined();
    expect(res.state.updatedAt).toBe(7);
  });

  it("带 rooms → 顺手建出内层地图（inner:节点id），节点挂 childLayerId；房间从中心往外摆", () => {
    const res = applyExpansion(base, {
      layerId: "root",
      x: 3,
      y: 3,
      draft: {
        name: "天工阁",
        kind: "阁",
        note: "机括声不断",
        interiorName: "天工阁·一层",
        rooms: [{ name: "机括房" }, { name: "丹室" }, { name: "静室" }],
      },
      now: 9,
    });
    expect(res.error).toBeUndefined();
    const node = res.node!;
    expect(node.childLayerId).toBe(`inner:${node.id}`);
    const child = res.state.layers[node.childLayerId!];
    expect(child.kind).toBe("inner");
    expect(child.parentNodeId).toBe(node.id);
    expect(child.name).toBe("天工阁·一层");
    expect(child.nodeIds.length).toBe(3);
    expect(res.state.nodes[child.nodeIds[0]].x).toBe(3);
    expect(res.state.nodes[child.nodeIds[0]].y).toBe(2);
    expect(exploreLayerDepth(res.state, child.id)).toBe(1);
    expect(exploreLayerTrail(res.state, child.id).map((t) => t.name)).toEqual(["九霄", "天工阁·一层"]);
    // 内层里还能再扩展（再套一层）
    const inner = applyExpansion(res.state, {
      layerId: child.id,
      x: 1,
      y: 1,
      draft: { name: "密道", kind: "道", note: "往下的石阶", rooms: [{ name: "暗室" }] },
      now: 10,
    });
    expect(inner.error).toBeUndefined();
    expect(exploreLayerDepth(inner.state, inner.childLayer!.id)).toBe(2);
  });

  it("已占的格子、出界、未知层、层已尽、没名字 → 拒绝且不改原 state", () => {
    expect(applyExpansion(base, { layerId: "root", x: 3, y: 2, draft: { name: "甲", kind: "", note: "" } }).error).toContain("已经有地方");
    expect(applyExpansion(base, { layerId: "root", x: 9, y: 0, draft: { name: "甲", kind: "", note: "" } }).error).toContain("出界");
    expect(applyExpansion(base, { layerId: "nope", x: 0, y: 0, draft: { name: "甲", kind: "", note: "" } }).error).toContain("没有这一层");
    expect(applyExpansion(base, { layerId: "root", x: 0, y: 0, draft: { name: "  ", kind: "", note: "" } }).error).toContain("没有名字");
    const done = markExploreLayerExhausted(base, "root", "这一带再无去处", 3);
    expect(done.layers.root.exhausted).toBe(true);
    expect(done.layers.root.exhaustedNote).toBe("这一带再无去处");
    expect(applyExpansion(done, { layerId: "root", x: 0, y: 0, draft: { name: "甲", kind: "", note: "" } }).error).toContain("探尽");
    expect(base.layers.root.exhausted).toBeUndefined();
  });

  it("最多嵌 EXPLORE_MAX_DEPTH 层：到底了再扩就报错", () => {
    // 手工接一条 L0 → L1 … → L5 的链
    const state: ExploreMapState = { version: 1, world: "层界", hereNodeId: "", layerId: "root", layers: {}, nodes: {}, updatedAt: 1 };
    state.layers.root = { id: "root", name: "层界", kind: "outer", nodeIds: [] };
    let cur = "root";
    for (let d = 1; d <= EXPLORE_MAX_DEPTH; d++) {
      const pid = exploreNodeId(cur, 3, 2);
      const cid = `inner:${pid}`;
      state.nodes[pid] = { id: pid, name: `入口${d}`, kind: "殿", note: "", x: 3, y: 2, layerId: cur, childLayerId: cid };
      state.layers[cur].nodeIds.push(pid);
      state.layers[cid] = { id: cid, name: `第${d}层`, kind: "inner", parentNodeId: pid, nodeIds: [] };
      cur = cid;
    }
    expect(exploreLayerDepth(state, cur)).toBe(EXPLORE_MAX_DEPTH);
    const tooDeep = applyExpansion(state, { layerId: cur, x: 0, y: 0, draft: { name: "再深", kind: "", note: "" } });
    expect(tooDeep.error).toContain("最深");
  });
});

describe("explore-map · 你在这 / 存档归一（reconcile · normalize）", () => {
  const base = bootstrapExploreMap({ world: "九霄", places: ["揽月殿", "魔域"], currentPlace: "揽月殿", now: 1 });

  it("reconcileExploreHere：故事挪到别处，地图上的「你在这」跟着走；不认识的原地名不动", () => {
    const moved = reconcileExploreHere(base, "魔域", 5);
    expect(moved.hereNodeId).toBe(Object.values(base.nodes).find((n) => n.name === "魔域")!.id);
    expect(moved.updatedAt).toBe(5);
    expect(reconcileExploreHere(base, "没听过的地方", 5)).toBe(base);
    expect(reconcileExploreHere(base, "", 5)).toBe(base);
    expect(reconcileExploreHere(moved, "魔域", 6)).toBe(moved);
  });

  it("normalizeExploreMap：JSON 往返不变；坏数据返回 null；顺手把层里的 nodeIds 对齐", () => {
    const rt = normalizeExploreMap(JSON.parse(JSON.stringify(base)))!;
    expect(rt).not.toBeNull();
    expect(Object.keys(rt.nodes).sort()).toEqual(Object.keys(base.nodes).sort());
    expect(rt.layers.root.nodeIds.sort()).toEqual(base.layers.root.nodeIds.slice().sort());
    expect(rt.hereNodeId).toBe(base.hereNodeId);
    expect(normalizeExploreMap(null)).toBeNull();
    expect(normalizeExploreMap({ layers: {}, nodes: {} })).toBeNull();
    const messy = JSON.parse(JSON.stringify(base));
    delete messy.layers.root.nodeIds;
    messy.nodes["root:9:9"] = { name: "出界者", x: 9, y: 9, layerId: "root" };
    const fixed = normalizeExploreMap(messy)!;
    expect(fixed.layers.root.nodeIds.length).toBe(2); // 节点都补回本层
    expect(fixed.nodes["root:9:9"]).toBeUndefined();
  });
});
