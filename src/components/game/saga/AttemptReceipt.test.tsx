// @vitest-environment jsdom
import { describe, it, expect, afterEach } from "vitest";
import { render, fireEvent, cleanup } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { AttemptReceipt } from "./AttemptReceipt";

afterEach(() => cleanup());
const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8");

describe("AttemptReceipt 回执条：默认一行、点开看依据与下一步", () => {
  it("只显示一行标签；点开才出现 判定依据 + hint + fail-forward 下一步", () => {
    const { container, getByRole } = render(
      <AttemptReceipt
        outcome="undecided"
        label="本轮未落定 · 还能继续"
        note="这一步还没落定——过程写在这儿，结果留到后面。"
        hint="没结算好感 / 物品 / 生死——事情还在走，下一轮接着来。"
      />
    );
    expect(container.textContent).toContain("本轮未落定 · 还能继续");
    expect(container.textContent).not.toContain("判定依据");
    const btn = getByRole("button");
    fireEvent.click(btn);
    expect(container.textContent).toContain("判定依据");
    expect(container.textContent).toContain("下一步：");
    expect(container.textContent).toContain("换个对象、换个法子");
    fireEvent.click(btn);
    expect(container.textContent).not.toContain("判定依据");
  });

  it("没有 label 的旧回合不渲染任何东西", () => {
    const { container } = render(<AttemptReceipt outcome="undecided" />);
    expect(container.innerHTML).toBe("");
  });

  it("五档语气都渲染出标签且不出现宣判式措辞", () => {
    const rows: Array<[string, string]> = [
      ["gained", "这一步得手了"],
      ["costly", "到手了，但有代价"],
      ["blocked", "这一步没顺，还有下文"],
      ["fatal", "有人没能站起来"],
      ["undecided", "本轮未落定 · 还能继续"],
    ];
    for (const [outcome, label] of rows) {
      const { container } = render(<AttemptReceipt outcome={outcome} label={label} note="n" />);
      expect(container.textContent).toContain(label);
      expect(container.textContent).not.toMatch(/你失败了|游戏结束|你死了/);
      cleanup();
    }
  });

  it("接线：saga 页在正文之后渲染 AttemptReceipt，且 game_done 的 attemptOutcome 进了 turns", () => {
    const src = read("src/app/gamesaga/[sagaId]/page.tsx");
    expect(src).toContain("<AttemptReceipt");
    expect(src).toContain('import { AttemptReceipt } from "@/components/game/saga/AttemptReceipt"');
    expect(src).toContain("attemptOutcome: done.attemptOutcome");
    expect(src).toContain("attemptOutcome: t.attemptOutcome");
    expect(src).toContain("source={t.attemptSource}");
    expect(src).toContain("animate={t.round === turns[turns.length - 1]?.round}");
    expect(src).toContain("gameAudio.attemptReveal(");
  });

  it("展开后显示「判定来源」人话说明；未知来源不外显", () => {
    const { container, getByRole } = render(
      <AttemptReceipt outcome="undecided" label="本轮未落定 · 还能继续" source="result_line" note="n" />
    );
    fireEvent.click(getByRole("button"));
    expect(container.textContent).toContain("判定来源：正文里的 RESULT 结果行");
    cleanup();
    const dirty = render(
      <AttemptReceipt outcome="undecided" label="本轮未落定 · 还能继续" source="hacked" note="n" />
    );
    fireEvent.click(dirty.getByRole("button"));
    expect(dirty.container.textContent).not.toContain("判定来源");
  });

  it("animate=false（旧回合）不带入场动画类；默认带入场动画类", () => {
    const { container, unmount } = render(<AttemptReceipt outcome="gained" label="这一步得手了" animate={false} />);
    expect(container.querySelector(".nv-attempt-enter")).toBeNull();
    expect(container.querySelector(".nv-attempt-dot")).toBeNull();
    unmount();
    const fresh = render(<AttemptReceipt outcome="gained" label="这一步得手了" />);
    expect(fresh.container.querySelector(".nv-attempt-enter")).toBeTruthy();
    expect(fresh.container.querySelector(".nv-attempt-dot")).toBeTruthy();
  });

  it("v3.28.0 同步：工作台游戏模式也有回执条、键盘游标、草稿续存", () => {
    const ws = read("src/app/workspace/[projectId]/game/[nodeId]/page.tsx");
    expect(ws).toContain('import { AttemptReceipt } from "@/components/game/saga/AttemptReceipt"');
    expect(ws).toContain("<AttemptReceipt");
    expect(ws).toContain("data-nv-opt={oi}");
    expect(ws).toContain("is-cursor");
    expect(ws).toContain("optionCursorHint(state.options.length, optionCursor)");
    expect(ws).toContain("resolveOptionKey(e, { count: state.options.length, cursor: optionCursor })");
    expect(ws).toContain("loadActionDraft(storage, state.sessionId)");
    expect(ws).toContain("saveActionDraft(storage, state.sessionId, customInput)");
    const hook = read("src/components/game/page/useGamePage.ts");
    expect(hook).toContain("attemptOutcome: doneData.attemptOutcome");
    expect(hook).toContain("attemptLabel: doneData.attemptLabel");
    const reconcile = read("src/core/game/reconcile.ts");
    expect(reconcile).toContain("attemptLabel: t.attemptLabel");
  });
});
