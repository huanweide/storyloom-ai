import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const read = (p: string) => readFileSync(resolve(process.cwd(), p), "utf8");

describe("全端同源大画幅 ScenePlayBar 回归护栏", () => {
  it("直连 /api/game/action SSE 与 /api/game/state，正确读 summary.turns/options 且不截断不加硬前缀", () => {
    const src = read("src/components/game/saga/ScenePlayBar.tsx");
    expect(src).toContain("/api/game/action");
    expect(src).toContain("/api/game/state?sessionId=");
    expect(src).toContain("d.summary");
    expect(src).toContain("sum?.turns");
    expect(src).toContain("sum?.options");
    expect(src).toContain("selectedOption");
    expect(src).toContain("scenePlace: sceneLabel");
    expect(src).not.toContain(".slice(-360)");
    expect(src).not.toContain("（${sceneLabel}）");
    expect(src).not.toContain("/api/game/world/");
    expect(src).toContain("storyloom:session-rolled");
    expect(src).toContain("activeSessionId");
  });

  it("支持 GalGame 浮字舞台、头像双态切换（偏向对话 ⇄ 自由推演）与侧栏自动收缩", () => {
    const bar = read("src/components/game/saga/ScenePlayBar.tsx");
    expect(bar).toContain('variant === "stage"');
    expect(bar).toContain("interactionBias");
    expect(bar).toContain("偏向对话 · ");
    expect(bar).toContain("自由推演");
    expect(bar).toContain("展开大画布");
    expect(bar).toContain("全屏大画布");
    expect(bar).toContain("linear-gradient");

    const town = read("src/components/game/saga/TownSandbox.tsx");
    expect(town).toContain("<ScenePlayBar");
    expect(town).toContain('variant="stage"');
    expect(town).toContain("is-autohide");
    expect(town).toContain("quickPeople=");

    const css = read("src/styles/town-sandbox.css");
    expect(css).toContain(".ts-right-dock");
    expect(css).toContain("translateX(100%)");

    const engine = read("src/core/game/game-engine.ts");
    expect(engine).toContain('input.interactionBias === "talk"');

    for (const p of [
      "src/components/game/saga/AttirePanel.tsx",
      "src/components/game/saga/TownMarketDrawer.tsx",
      "src/components/game/saga/InteractionHub.tsx",
      "src/components/game/saga/DungeonPanel.tsx",
      "src/components/game/saga/ArenaDrawer.tsx",
      "src/components/game/saga/PlaybookPanel.tsx",
    ]) {
      expect(read(p)).toContain("<ScenePlayBar");
    }
  });

  it("后端自动重定向旧节 sessionId，不再冷硬报错「游戏已结束」，且主舞台不插「自动续入 第N节」假标题", () => {
    const engine = read("src/core/game/game-engine.ts");
    expect(engine).toContain("activeSessionId: sectionRolled?.newSessionId || session.id");
    expect(engine).toContain('status: "active"');
    expect(engine).toContain("cleanScenePlace");

    const page = read("src/app/gamesaga/[sagaId]/page.tsx");
    expect(page).not.toContain("── 自动续入 ");
    expect(page).toContain("storyloom:session-rolled");
  });
});
