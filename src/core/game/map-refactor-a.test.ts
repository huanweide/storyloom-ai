import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  cleanPlaceName,
  detectTravelIntent,
  stripPlaceHintParens,
  TITLE_ONLY_PLACE,
} from "./place-ledger";
import { buildTravelActionPayload, isContainerOnlyNode } from "./travel";
import { verifyIntent } from "./jev";
import { buildPlaceTree, breadcrumbOf } from "./place-tree";
import { parseGeoChain } from "./geo-chain";

const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8");

describe("方案 A · 单数据源地图与前往闭环回归", () => {
  it("头衔黑名单：拦「魔尊」「神君」等纯人物头衔，不误伤「魔尊殿」「神君府」", () => {
    expect(TITLE_ONLY_PLACE.test("魔尊")).toBe(true);
    expect(TITLE_ONLY_PLACE.test("神君")).toBe(true);
    expect(TITLE_ONLY_PLACE.test("长老")).toBe(true);
    expect(cleanPlaceName("魔尊")).toBe("");
    expect(cleanPlaceName("魔尊殿")).toBe("魔尊殿");
    expect(cleanPlaceName("神君府")).toBe("神君府");
    expect(cleanPlaceName("长老院")).toBe("长老院");
  });

  it("括号备注不污染移动意图：「前往藏经阁（先不去正殿）」正常识别为去藏经阁", () => {
    expect(stripPlaceHintParens("前往藏经阁（先不去正殿）")).toBe("前往藏经阁");
    expect(
      detectTravelIntent("前往藏经阁（先不去正殿，等明天再说）", ["藏经阁", "正殿", "后山柴房"], "后山柴房"),
    ).toBe("藏经阁");
    // 真正的否定句仍被拦
    expect(detectTravelIntent("我不去藏经阁", ["藏经阁", "后山柴房"], "后山柴房")).toBe("");
  });

  it("容器界域保护：界/域级且有下级不可直接落脚，具体建筑/叶子允许前往", () => {
    expect(isContainerOnlyNode(0, 2)).toBe(true); // 九霄修仙界
    expect(isContainerOnlyNode(1, 1)).toBe(true); // 魔域
    expect(isContainerOnlyNode(1, 0)).toBe(false); // 孤立域无子时允许
    expect(isContainerOnlyNode(4, 3)).toBe(false); // 玄天神宫 / 揽月殿
    expect(isContainerOnlyNode(5, 0)).toBe(false); // 后山柴房
  });

  it("buildTravelActionPayload 统一显式传 travelTo", () => {
    expect(buildTravelActionPayload("云桥", "绕开守卫")).toEqual({
      actionType: "custom",
      actionText: "前往云桥（绕开守卫）",
      travelTo: "云桥",
    });
    expect(buildTravelActionPayload("云桥")).toEqual({
      actionType: "custom",
      actionText: "前往云桥",
      travelTo: "云桥",
    });
  });

  it("verifyIntent 在沉浸模式下放行显式 travelTo，不被 reachable 409 误拦", () => {
    const blockedWithoutExplicit = verifyIntent(
      { actionType: "custom", actionText: "前往万骨渊" },
      { reachable: [{ name: "云桥" }] },
      { mode: "first", knownPlaces: ["云桥"] },
    );
    expect(blockedWithoutExplicit.ok).toBe(false);

    const allowedWithExplicit = verifyIntent(
      { actionType: "custom", actionText: "前往万骨渊（别走正路）" },
      { reachable: [{ name: "云桥" }] },
      { mode: "first", knownPlaces: ["云桥"], travelTo: "万骨渊" },
    );
    expect(allowedWithExplicit.ok).toBe(true);
  });

  it("独立地图页：共用 SagaMapFull、传 travelTo、完整解析 SSE error 不吞错", () => {
    const mapPage = read("src/app/gamesaga/[sagaId]/map/page.tsx");
    expect(mapPage).toContain("SagaMapFull");
    expect(mapPage).not.toContain("ExploreMap");
    expect(mapPage).not.toContain("autoHierarchy");
    expect(mapPage).toContain("travelTo: name");
    expect(mapPage).toContain('ev?.type === "error"');
    expect(mapPage).toContain('ev?.type === "game_done"');
    expect(mapPage).toContain("if (sseError || !gotDone)");
  });

  it("地图接口：单趟查库（不再反复调 loadScene），含 geoChain 补种与旧 exploreMap 只读迁移", () => {
    const mapRoute = read("src/app/api/game/map/route.ts");
    expect(mapRoute).not.toContain("loadScene(");
    expect(mapRoute).toContain("parseGeoChain(");
    expect(mapRoute).toContain("ext.exploreMap");
    expect(mapRoute).toContain("isContainerOnlyNode(");
    expect(mapRoute).toContain("estimateTravel(");
    expect(mapRoute).toContain("acceptPlaceName(raw, peopleNames, raw === current || landmarks.has(raw))");
    expect(read("src/core/game/map-place-admission.ts")).toContain("TITLE_ONLY_PLACE");
    expect(mapRoute).toContain("loadMs: Date.now() - started");
  });

  it("geoChain 一维纯地名数组解析为一条完整嵌套链", () => {
    const geo = parseGeoChain(["九霄修仙界", "玄天神宫", "寝殿"]);
    expect(geo.chains).toEqual([["九霄修仙界", "玄天神宫", "寝殿"]]);
    expect(geo.parents).toEqual({ 玄天神宫: "九霄修仙界", 寝殿: "玄天神宫" });
  });

  it("同层显式嵌套不丢失：九霄修仙界 › 玄天神宫 › 揽月殿 › 寝殿", () => {
    const tree = buildPlaceTree(
      ["九霄修仙界", "玄天神宫", "揽月殿", "寝殿"],
      { 玄天神宫: "九霄修仙界", 揽月殿: "玄天神宫", 寝殿: "揽月殿" },
    );
    expect(breadcrumbOf(tree, "寝殿")).toEqual(["九霄修仙界", "玄天神宫", "揽月殿", "寝殿"]);
  });

  it("游戏页内弹层直连 + 跑团联动：原地打开 SagaMapFull，带 travelTo，并复用账本广播", () => {
    const playPage = read("src/app/gamesaga/[sagaId]/page.tsx");
    expect(playPage).toContain("<SagaMapFull");
    expect(playPage).toContain("setMapOpen(true)");
    expect(playPage).toContain("travelTo: name");
    expect(playPage).toContain('notifyLedgerChanged("place")');
  });
});
