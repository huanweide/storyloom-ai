// @vitest-environment node
/**
 * 天地层级（v3.40.0）：界域 › 洲 › 域 › 地标/势力 › 场所 › 房间
 * 念的是：模型给的嵌套纲目能读；没有就说没有；搭到旧地图上时旧地点不丢、平铺的同名地点被收进父级；
 * here 自纠错；放不下如实记 skipped；同名不瞎挪；源码接线（地图页直接推演、上一级/下一级）。
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  EXPLORE_MAX_DEPTH,
  bootstrapExploreMap,
  applyExpansion,
  exploreLayerTrail,
  reconcileExploreHere,
  type ExploreMapState,
} from "./explore-map";
import {
  HIERARCHY_TIERS,
  normalizeTier,
  tierLabel,
  parseHierarchyAnswer,
  buildHierarchyPrompt,
  applyHierarchy,
  type HierarchyDraft,
} from "./place-hierarchy";

const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8");

const OUTLINE = {
  root: {
    name: "九州",
    tier: "洲",
    kind: "九州",
    note: "天下九州",
    children: [
      {
        name: "东域",
        tier: "域",
        kind: "域",
        children: [
          {
            name: "雷神宗",
            tier: "势力",
            kind: "宗门",
            children: [
              { name: "丹房", tier: "房间", kind: "房", note: "炉火不熄" },
              { name: "洗浴房", tier: "房间", kind: "房" },
              { name: "地牢", tier: "房间", kind: "牢" },
            ],
          },
          {
            name: "深秋峡谷",
            tier: "地标",
            kind: "峡谷",
            children: [
              { name: "无上悬崖", tier: "地标", kind: "悬崖" },
              { name: "死亡秘境", tier: "地标", kind: "秘境" },
              { name: "雷神传承", tier: "场所", kind: "传承地" },
            ],
          },
          {
            name: "雷霆皇朝",
            tier: "势力",
            kind: "皇朝",
            children: [
              {
                name: "皇都",
                tier: "势力",
                kind: "城",
                children: [{ name: "皇城根", tier: "场所", kind: "巷" }],
              },
              {
                name: "大盐城",
                tier: "势力",
                kind: "城",
                children: [{ name: "小渔村", tier: "场所", kind: "村" }],
              },
            ],
          },
        ],
      },
      { name: "中州", tier: "域", kind: "域", children: [{ name: "西域", tier: "域", kind: "域" }] },
    ],
  },
};

function parsed(): HierarchyDraft {
  const p = parseHierarchyAnswer(JSON.stringify(OUTLINE));
  if (!p.draft) throw new Error("outline should parse");
  return p.draft;
}

describe("天地层级 · 档位与解析", () => {
  it("七档：界域→洲→域→地标→势力→场所→房间，有中文标签", () => {
    expect(HIERARCHY_TIERS).toEqual(["realm", "continent", "region", "landmark", "power", "site", "room"]);
    expect(tierLabel("realm")).toBe("界域");
    expect(tierLabel("power")).toBe("势力");
    expect(tierLabel("room")).toBe("房间");
    expect(tierLabel("nonsense")).toBe("");
    expect(normalizeTier("宗门", "雷神宗", "宗")).toBe("power");
    expect(normalizeTier("房间", "丹房", "房")).toBe("room");
    expect(normalizeTier("", "深秋峡谷", "峡谷")).toBe("landmark");
    expect(normalizeTier("", "灵界", "")).toBe("realm");
    expect(normalizeTier("", "东域", "")).toBe("region");
    expect(normalizeTier("", "雷霆皇朝", "皇朝")).toBe("power");
    expect(normalizeTier("weird", "某处", "处")).toBe("site");
  });

  it("读嵌套纲目：剥围栏、留父子、补档位", () => {
    const raw = "好的：\n```json\n" + JSON.stringify(OUTLINE) + "\n```\n以上。";
    const p = parseHierarchyAnswer(raw);
    expect(p.draft?.name).toBe("九州");
    expect(p.draft?.tier).toBe("continent");
    const east = p.draft!.children[0];
    expect(east.name).toBe("东域");
    expect(east.children.map((c) => c.name)).toEqual(["雷神宗", "深秋峡谷", "雷霆皇朝"]);
    expect(east.children[0].children.map((c) => c.name)).toEqual(["丹房", "洗浴房", "地牢"]);
    const big = east.children[2].children.find((c) => c.name === "大盐城")!;
    expect(big.children[0].name).toBe("小渔村");
    // 模型没给 tier 也能按地名/类型推
    const p2 = parseHierarchyAnswer(JSON.stringify({ root: { name: "凡界", kind: "界", children: [{ name: "丹房", kind: "房" }] } }));
    expect(p2.draft?.tier).toBe("realm");
    expect(p2.draft?.children[0].tier).toBe("room");
  });

  it("模型说没有 / 读不懂：none，不硬造", () => {
    expect(parseHierarchyAnswer('{"none":true,"reason":"世界观没有写地理"}')).toMatchObject({ none: true, reason: "世界观没有写地理" });
    expect(parseHierarchyAnswer("完全不是 JSON").none).toBe(true);
    expect(parseHierarchyAnswer("").none).toBe(true);
    expect(parseHierarchyAnswer('{"root":{"children":[]}}').none).toBe(true);
  });

  it("超过最深 8 层：截断并如实记 dropped", () => {
    // 从外到内串起来
    let deep: any = { name: "第11层" };
    for (let i = 10; i >= 0; i--) deep = { name: `第${i}层`, tier: i === 0 ? "界域" : undefined, children: [deep] };
    const p = parseHierarchyAnswer(JSON.stringify({ root: deep }));
    expect(p.draft).toBeTruthy();
    let d = 0;
    let cur: HierarchyDraft | undefined = p.draft;
    while (cur?.children[0]) {
      cur = cur.children[0];
      d++;
    }
    expect(d).toBe(EXPLORE_MAX_DEPTH);
    expect(p.dropped || 0).toBeGreaterThan(0);
  });

  it("提示词：世界观摘录、已知地名、七档规矩、不许编、拿不准就挂根/不写、none 出口", () => {
    const pr = buildHierarchyPrompt({ world: "白兔炉鼎", worldview: "东域有雷神宗，上临深秋峡谷。", knownPlaces: ["丹房", "小渔村"], here: "丹房" });
    expect(pr.system).toContain("界域");
    expect(pr.system).toContain("绝不编造");
    expect(pr.system).toContain("已知地名");
    expect(pr.system).toContain("直接挂到 root 下");
    expect(pr.system).toContain('{"none":true');
    expect(pr.user).toContain("东域有雷神宗");
    expect(pr.user).toContain("丹房、小渔村");
    expect(pr.user).toContain("主角此刻所在】丹房");
  });
});

describe("天地层级 · 搭到格子地图上", () => {
  it("搭出多层：九州 › 东域 › 雷神宗 ›（丹房可停在那里），每层仍是 7×5 格子、档位带到层上", () => {
    const base = bootstrapExploreMap({ world: "白兔炉鼎", places: [], currentPlace: "", now: 1 });
    const res = applyHierarchy(base, parsed(), 2);
    const s = res.state;
    expect(s.hierarchyBuilt).toBe(true);
    expect(s.layers.root.tier).toBe("continent");
    const rootNode = Object.values(s.nodes).find((n) => n.name === "东域")!;
    expect(rootNode.tier).toBe("region");
    expect(rootNode.layerId).toBe("root");
    const eastLayer = s.layers[rootNode.childLayerId!];
    expect(eastLayer.name).toBe("东域");
    expect(eastLayer.tier).toBe("region");
    expect(eastLayer.parentNodeId).toBe(rootNode.id);
    const eastKids = eastLayer.nodeIds.map((id) => s.nodes[id].name).sort();
    expect(eastKids).toEqual(["深秋峡谷", "雷霆皇朝", "雷神宗"].sort());
    // 中州与东域平级，都在 root（九州）这一层
    expect(s.layers.root.nodeIds.map((id) => s.nodes[id].name).sort()).toEqual(["中州", "东域"].sort());
    const lei = Object.values(s.nodes).find((n) => n.name === "雷神宗")!;
    const leiLayer = s.layers[lei.childLayerId!];
    expect(leiLayer.name).toBe("雷神宗");
    expect(leiLayer.tier).toBe("power");
    expect(leiLayer.nodeIds.map((id) => s.nodes[id].name)).toEqual(["丹房", "洗浴房", "地牢"]);
    // 每一层的格子都在 7×5 内且不重叠
    for (const l of Object.values(s.layers)) {
      const seen = new Set<string>();
      for (const id of l.nodeIds) {
        const n = s.nodes[id];
        expect(n.x).toBeGreaterThanOrEqual(0);
        expect(n.x).toBeLessThan(7);
        expect(n.y).toBeGreaterThanOrEqual(0);
        expect(n.y).toBeLessThan(5);
        const k = `${n.x}:${n.y}`;
        expect(seen.has(k)).toBe(false);
        seen.add(k);
      }
    }
    // 深秋峡谷 里三处都在；大盐城 里有小渔村
    const gorge = Object.values(s.nodes).find((n) => n.name === "深秋峡谷")!;
    expect(s.layers[gorge.childLayerId!].nodeIds.map((id) => s.nodes[id].name)).toEqual(["无上悬崖", "死亡秘境", "雷神传承"]);
    const salt = Object.values(s.nodes).find((n) => n.name === "大盐城")!;
    expect(s.nodes[s.layers[salt.childLayerId!].nodeIds[0]].name).toBe("小渔村");
    // 面包屑：层名 + 档位
    const trail = exploreLayerTrail(s, leiLayer.id);
    expect(trail.map((t) => t.name)).toEqual(["白兔炉鼎", "东域", "雷神宗"]);
    expect(trail.map((t) => tierLabel(s.layers[t.id].tier))).toEqual(["洲", "域", "势力"]);
    expect(res.layersAdded).toBeGreaterThanOrEqual(6);
  });

  it("旧地图里平铺的同名地点（丹房）被收进真正的父级：全图只剩一个丹房、且在雷神宗层里", () => {
    const base = bootstrapExploreMap({ world: "白兔炉鼎", places: ["雷神宗", "丹房", "小渔村"], currentPlace: "", now: 1 });
    expect(Object.values(base.nodes).filter((n) => n.name === "丹房")).toHaveLength(1);
    const res = applyHierarchy(base, parsed(), 3);
    const dangs = Object.values(res.state.nodes).filter((n) => n.name === "丹房");
    expect(dangs).toHaveLength(1);
    const lei = Object.values(res.state.nodes).find((n) => n.name === "雷神宗")!;
    expect(dangs[0].layerId).toBe(lei.childLayerId);
    // 小渔村也被收进大盐城里
    const fish = Object.values(res.state.nodes).find((n) => n.name === "小渔村")!;
    const salt = Object.values(res.state.nodes).find((n) => n.name === "大盐城")!;
    expect(fish.layerId).toBe(salt.childLayerId);
    // 没有任何节点被丢掉：都在某处
    expect(res.skipped).toEqual([]);
  });

  it("自纠错：here 原本是 root 上平铺的丹房 → 搬进雷神宗后 here 跟着指到新的丹房；到没探明的地方原样不动", () => {
    const base = bootstrapExploreMap({ world: "白兔炉鼎", places: ["雷神宗", "丹房"], currentPlace: "丹房", now: 1 });
    expect(base.layers.root.nodeIds.map((id) => base.nodes[id].name)).toContain("丹房");
    const res = applyHierarchy(base, parsed(), 4);
    const here = res.state.nodes[res.state.hereNodeId];
    expect(here?.name).toBe("丹房");
    const lei = Object.values(res.state.nodes).find((n) => n.name === "雷神宗")!;
    expect(here.layerId).toBe(lei.childLayerId);
    expect(res.state.layerId).toBe(here.layerId);
    // 没探明的地方：不在图上，reconcile 原样返回，不瞎加节点
    const before = Object.keys(res.state.nodes).length;
    const same = reconcileExploreHere(res.state, "从没听说过的秘境", 5);
    expect(same).toBe(res.state);
    expect(Object.keys(res.state.nodes).length).toBe(before);
    // 故事走到图上的「大盐城」：here 自己挪过去（跨层也能找到）
    const moved = reconcileExploreHere(res.state, "大盐城", 6);
    expect(moved.nodes[moved.hereNodeId].name).toBe("大盐城");
    // 同名地点有两处时不乱挪：here 在其中一个「后院」，故事仍说「后院」→ 保持不动
    const outline = { root: { name: "界", tier: "界域", children: [{ name: "甲院", tier: "场所", children: [{ name: "后院", tier: "房间" }] }, { name: "乙院", tier: "场所", children: [{ name: "后院", tier: "房间" }] }] } };
    const r2 = applyHierarchy(bootstrapExploreMap({ world: "界", places: [], currentPlace: "", now: 1 }), parseHierarchyAnswer(JSON.stringify(outline)).draft!, 7).state;
    const yards = Object.values(r2.nodes).filter((n) => n.name === "后院");
    expect(yards).toHaveLength(2);
    expect(yards[0].layerId).not.toBe(yards[1].layerId);
    const at = { ...r2, hereNodeId: yards[1].id, layerId: yards[1].layerId, updatedAt: 8 };
    expect(reconcileExploreHere(at, "后院", 9).hereNodeId).toBe(yards[1].id);
  });

  it("已有的内层（旧扩展生成的「天工阁·内」）不被改名，只往里补层级；新层挂到同一个 childLayerId", () => {
    let s: ExploreMapState = bootstrapExploreMap({ world: "九霄", places: ["揽月殿"], currentPlace: "", now: 1 });
    const ex = applyExpansion(s, { layerId: "root", x: 2, y: 2, draft: { name: "天工阁", kind: "阁", note: "", rooms: [{ name: "机括房", kind: "房" }], interiorName: "天工阁·内" }, now: 2 });
    expect(ex.error).toBeUndefined();
    s = ex.state;
    const tg = Object.values(s.nodes).find((n) => n.name === "天工阁")!;
    const oldLayer = tg.childLayerId!;
    const outline = { root: { name: "九霄", tier: "域", children: [{ name: "天工阁", tier: "势力", kind: "阁", children: [{ name: "机括房", tier: "房间" }, { name: "藏兵库", tier: "房间" }] }] } };
    const res = applyHierarchy(s, parseHierarchyAnswer(JSON.stringify(outline)).draft!, 3);
    const tg2 = Object.values(res.state.nodes).find((n) => n.name === "天工阁")!;
    expect(tg2.childLayerId).toBe(oldLayer);
    expect(res.state.layers[oldLayer].name).toBe("天工阁·内");
    expect(res.state.layers[oldLayer].tier).toBe("power");
    expect(res.state.layers[oldLayer].nodeIds.map((id) => res.state.nodes[id].name).sort()).toEqual(["机括房", "藏兵库"].sort());
  });

  it("一层 35 格放不下：不删旧节点、不越界，放不下的如实记进 skipped", () => {
    const places = Array.from({ length: 35 }, (_, i) => `旧地${i + 1}`);
    const base = bootstrapExploreMap({ world: "小界", places, currentPlace: "", now: 1 });
    expect(base.layers.root.nodeIds.length).toBe(35);
    const outline = { root: { name: "小界", tier: "域", children: [{ name: "新来的一处", tier: "场所" }] } };
    const res = applyHierarchy(base, parseHierarchyAnswer(JSON.stringify(outline)).draft!, 2);
    expect(Object.keys(res.state.nodes).length).toBe(35);
    expect(res.added).toBe(0);
    expect(res.skipped.join("；")).toContain("格子满了");
    expect(res.skipped.join("；")).toContain("新来的一处");
  });

  it("已探尽的层不再往里加（尊重「没有就没有」，不硬造）", () => {
    const base = bootstrapExploreMap({ world: "小界", places: ["东域"], currentPlace: "", now: 1 });
    const exhaust = { ...base, layers: { ...base.layers, root: { ...base.layers.root, exhausted: true, exhaustedNote: "荒芜" } } };
    const res = applyHierarchy(exhaust, parsed(), 2);
    expect(res.added).toBe(0);
    expect(res.skipped.join("；")).toContain("已探尽");
  });
});

describe("天地层级 · 源码接线（v3.40.0）", () => {
  it("格子地图深度放到 8；normalize 认得 tier 与 hierarchyBuilt；reconcile 同名不瞎挪", () => {
    expect(EXPLORE_MAX_DEPTH).toBe(8);
    const em = read("src/core/game/explore-map.ts");
    expect(em).toContain("hierarchyBuilt?: boolean;");
    expect(em).toContain("tier?: string;");
    expect(em).toContain("hierarchyBuilt: true");
    expect(em).toContain("hits.find((n) => n.id === state.hereNodeId)");
  });
  it("地图组件：autoHierarchy 自动梳理、growHierarchy POST hierarchy、面包屑带档位、上一级 / 下一级按钮", () => {
    const tsx = read("src/components/game/saga/ExploreMap.tsx");
    expect(tsx).toContain("autoHierarchy?: boolean;");
    expect(tsx).toContain("const growHierarchy = useCallback(");
    expect(tsx).toContain('action: "hierarchy"');
    expect(tsx).toContain("tierLabel(");
    expect(tsx).toContain("em-trcrumb");
    expect(tsx).toContain("上一级");
    expect(tsx).toContain("下一级");
    expect(tsx).toContain("em-down");
    expect(tsx).toContain("按世界观梳理天地层级");
    expect(tsx).toContain("if (autoHierarchy && !m.hierarchyBuilt && !hierTriedRef.current)");
  });
  it("独立地图页：前往直接 POST /api/game/action 推演并等流结束回故事页；带 autoHierarchy；有推演浮层与再试", () => {
    const page = read("src/app/gamesaga/[sagaId]/map/page.tsx");
    expect(page).toContain('fetch("/api/game/action"');
    expect(page).toContain('actionType: "custom"');
    expect(page).toContain("actionText: text");
    expect(page).toContain("window.location.href = backHref");
    expect(page).toContain("autoHierarchy");
    expect(page).toContain("em-going");
    expect(page).toContain("再试一次");
    expect(page).not.toContain("goto: text");
  });
  it("探索接口认 hierarchy 动作：提示词→解析→在最新地图上 applyHierarchy→只覆盖 exploreMap 落库", () => {
    const route = read("src/app/api/game/explore/route.ts");
    expect(route).toContain('action !== "expand" && action !== "hierarchy"');
    expect(route).toContain("buildHierarchyPrompt({");
    expect(route).toContain("parseHierarchyAnswer(rawH)");
    expect(route).toContain("applyHierarchy(freshMap, parsedH.draft, Date.now())");
    expect(route).toContain("await saveMap(sessionId, next)");
    expect(route).toContain("hierarchyBuilt: true");
  });
  it("样式：层级档位标、上下级按钮、推演浮层都在 globals.css", () => {
    const css = read("src/app/globals.css");
    for (const cls of [".em-tiertag", ".em-nav", ".em-sub.em-down", ".em-sub.em-hier", ".em-going", ".em-going-card", ".em-going-err"]) {
      expect(css).toContain(cls);
    }
  });
});
