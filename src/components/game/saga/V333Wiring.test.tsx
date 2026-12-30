// @vitest-environment jsdom
/**
 * v3.33.0 接线回归：世界动静栏、当面互动五方式的地点/物品、骰子成功/失败色温、骰子弃用告警。
 */
import { describe, it, expect } from "vitest";
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";

const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8");

describe("v3.33.0 页面接线", () => {
  it("v3.86.0 传音内部挂上 WorldFeed：页面不再外显，每轮仍传入刷新键", () => {
    const page = read("src/app/gamesaga/[sagaId]/page.tsx");
    const chat = read("src/components/game/saga/ChatCenter.tsx");
    expect(page).not.toMatch(/<WorldFeed\b/);
    expect(page).toContain("refreshKey={turns.length}");
    expect(chat).toContain('import { WorldFeed } from "./WorldFeed"');
    expect(chat).toContain("<WorldFeed");
    expect(chat).toContain("refreshKey={refreshKey}");
    expect(chat).toContain('setView("chat")');
  });

  it("页面给骰子传成功率：落定结果按成功/失败显青玉/灰暗", () => {
    const page = read("src/app/gamesaga/[sagaId]/page.tsx");
    expect(page).toContain("<DiceCubes3D rolling={false} d100={dice.result.d100} successRate={dice.result.successRate ?? 55} />");
  });

  it("页面把此刻所在与到过的地方传给互动抽屉（地点可选）", () => {
    const page = read("src/app/gamesaga/[sagaId]/page.tsx");
    expect(page).toContain("places={[places.current || \"\", ...(places.known || [])].filter(Boolean)}");
  });
});

describe("v3.33.0 骰子（真 d10）", () => {
  it("新几何/色温/测试文件都在，且不再用已弃用的 PCFSoftShadowMap", () => {
    for (const f of ["DiceCubes3D.tsx", "DiceD10.ts", "DiceTone.ts", "DiceCubes3D.test.tsx", "DiceD10.test.tsx"]) {
      expect(existsSync(join(process.cwd(), "src/components/game/saga", f))).toBe(true);
    }
    const cube = read("src/components/game/saga/DiceCubes3D.tsx");
    expect(cube).not.toContain("THREE.PCFSoftShadowMap");
    expect(cube).toContain("successRate");
  });
});

describe("v3.33.0 世界动静 / 交易 / NPC 探针内核就位", () => {
  it("世界动态只读聚合接口与面板存在", () => {
    expect(existsSync(join(process.cwd(), "src/app/api/game/world/feed/route.ts"))).toBe(true);
    expect(existsSync(join(process.cwd(), "src/components/game/saga/WorldFeed.tsx"))).toBe(true);
  });
  it("交易纯函数内核与 NPC 探针内核存在", () => {
    expect(existsSync(join(process.cwd(), "src/core/game/trade.ts"))).toBe(true);
    expect(existsSync(join(process.cwd(), "src/core/game/npc-probe.ts"))).toBe(true);
  });
});
