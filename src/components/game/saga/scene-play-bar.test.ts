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
    expect(bar).toContain("createPortal(reader(true), document.body)");
    expect(bar).toContain("scene-original");
    expect(bar).not.toContain("linear-gradient");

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

  it("聊天/推演记录自动贴底：展开看正文、全屏大画布、开始推演时新挂载的记录区也滚到最新一条", () => {
    const bar = read("src/components/game/saga/ScenePlayBar.tsx");
    // 复用既有贴底写法：scrollTop = scrollHeight（商店/城镇/地牢/衣柜/互动/竞技场/洞府共用本组件）
    expect(bar).toContain("el.scrollTop = el.scrollHeight");
    // 旧 deps 漏了 expanded / busy / turns，点「看正文」挂载后停在最早一条——回归护栏锁住依赖表
    expect(bar).toContain("}, [streamed, turns, expanded, busy, theaterOpen]);");
    expect(bar).toContain("requestAnimationFrame(stickBottom)");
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
