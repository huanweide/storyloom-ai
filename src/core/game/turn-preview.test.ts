import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const engine = readFileSync(join(process.cwd(), "src/core/game/game-engine.ts"), "utf8");
const page = readFileSync(join(process.cwd(), "src/app/gamesaga/[sagaId]/page.tsx"), "utf8");
const css = readFileSync(join(process.cwd(), "src/app/globals.css"), "utf8");

describe("早揭示（v3.24.0 流式优先第一步）：判定与选项先到，结算随后", () => {
  it("引擎在正文解析后、任何尾账 await 之前 yield 一个 preview 事件", () => {
    const at = engine.indexOf('type: "preview"');
    expect(at).toBeGreaterThan(0);
    const doneAt = engine.indexOf('type: "game_done"');
    expect(at).toBeLessThan(doneAt);
    // 第一个尾账 await（relay 改写）之前就已发出——这段等待正是要遮住的
    const relayAt = engine.indexOf("const npcDramaLines = await npcDramaPromise;");
    expect(relayAt).toBeGreaterThan(at);
    const block = engine.slice(at, relayAt);
    expect(block).toContain("options: finalOptions,");
    expect(block).toContain("attemptOutcome: attempt.outcome,");
    expect(block).toContain("attemptNote: attempt.note,");
    expect(block).toContain("attemptNextStep: attemptNextStep(attempt.outcome),");
    expect(block).toContain("youLines: consequences.you,");
  });

  it("preview 只是快照：不含落库/事务，不改变「以 game_done 为准」", () => {
    const at = engine.indexOf('type: "preview"');
    const semi = engine.indexOf("};", at);
    const yieldBlock = engine.slice(at - 40, semi);
    expect(yieldBlock).not.toContain("prisma.");
    expect(yieldBlock).not.toContain("transaction");
  });

  it("页面消费 preview：只在生成中显示预览回执 + 不可点的选项，状态离开生成中即让位给正式回合", () => {
    expect(page).toContain('else if (event.type === "preview")');
    expect(page).toContain("setTurnPreview(event)");
    expect(page).toContain("if (status !== \"generating\") setTurnPreview(null)");
    expect(page).toContain("setTurnPreview(null);");
    expect(page).toContain("outcome={turnPreview.attemptOutcome}");
    expect(page).toContain("label={turnPreview.attemptLabel}");
    expect(page).toContain("hint={turnPreview.attemptHint}");
    expect(page).toContain("turnPreview.options.map(");
    expect(page).toContain("落定中…");
  });

  it("预览选项一眼看出不可点（不抢鼠标、虚线分隔），正式选项仍是按钮", () => {
    expect(css).toContain(".zm-opt.is-preview {");
    expect(css).toContain("pointer-events: none;");
    expect(page).toContain("zm-opt is-preview");
  });
});
