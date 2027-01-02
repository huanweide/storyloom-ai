// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from "vitest";
import { act, render, screen } from "@testing-library/react";
import { StreamingProse, StreamingTurn } from "./StreamingProse";
import { sagaStreamBuffer } from "@/core/game/stream-buffer";

/**
 * 流式正文块守卫（2027-01-02）。
 *
 * 钉死的不变量：
 *  1. 文本按行拆段、末段带打字光标，与改前排版一致；
 *  2. streamed 为空 → StreamingProse 显示 fallback；StreamingTurn 无 pendingTurn 时为 null；
 *  3. 逐 token 更新只重渲染订阅块，兄弟树一次都不跟着重渲染（这正是修掉整页重渲染的凭据）。
 */

let siblingRenders = 0;
function Sibling() {
  siblingRenders++;
  return <div data-testid="sibling">侧栏</div>;
}

beforeEach(() => {
  sagaStreamBuffer.clear();
  siblingRenders = 0;
});

describe("StreamingProse · 流式正文块", () => {
  it("按行拆段、末段带展开光标；空时落到 fallback", () => {
    const { container } = render(<StreamingProse fallback={<div data-testid="fb">空</div>} />);
    expect(screen.getByTestId("fb")).toBeTruthy();

    act(() => { sagaStreamBuffer.set("第一段\n\n第二段"); });
    const ps = container.querySelectorAll("p");
    expect(ps).toHaveLength(2);
    expect(ps[0].textContent).toContain("第一段");
    expect(ps[1].textContent).toContain("第二段");
    // 光标只在末段
    expect(ps[0].querySelector(".nv-typing-caret")).toBeNull();
    expect(ps[1].querySelector(".nv-typing-caret")).not.toBeNull();
    // 已有正文后不再显示 fallback
    expect(screen.queryByTestId("fb")).toBeNull();
  });

  it("逐 token 更新只重渲染流式块，兄弟组件不被牵连", () => {
    render(
      <div>
        <Sibling />
        <StreamingProse />
      </div>
    );
    expect(siblingRenders).toBe(1);

    act(() => { sagaStreamBuffer.set("一"); });
    act(() => { sagaStreamBuffer.set("一二"); });
    act(() => { sagaStreamBuffer.set("一二三"); });
    act(() => { sagaStreamBuffer.clear(); });

    expect(siblingRenders).toBe(1); // 兄弟树没动过
  });
});

describe("StreamingTurn · 回合末尾占位块", () => {
  it("无 pendingTurn 且无流式文本时不渲染任何内容", () => {
    const { container } = render(<StreamingTurn pendingTurn={null} nextRound={3} />);
    expect(container.innerHTML).toBe("");
  });

  it("有 pendingTurn：先显示「你的选择」，流式正文在下面长出来", () => {
    const { container } = render(
      <StreamingTurn pendingTurn={{ round: 4, playerAction: "推门进去" }} nextRound={3} />
    );
    expect(container.textContent).toContain("你的选择");
    expect(container.textContent).toContain("推门进去");
    expect(container.querySelector("#turn-4")).not.toBeNull();

    act(() => { sagaStreamBuffer.set("门开了。\n屋里没人。"); });
    const ps = container.querySelectorAll(".zm-prose p");
    expect(ps).toHaveLength(2);
    expect(ps[0].textContent).toContain("门开了。");
    expect(ps[1].querySelector(".nv-typing-caret")).not.toBeNull();
  });

  it("开场轮（开始游戏/开始本章）不显示「你的选择」头，但正文照常流", () => {
    const { container } = render(
      <StreamingTurn pendingTurn={{ round: 1, playerAction: "开始本章" }} nextRound={1} />
    );
    expect(container.textContent).not.toContain("你的选择");
    act(() => { sagaStreamBuffer.set("夜色压下来。"); });
    expect(container.textContent).toContain("夜色压下来。");
  });
});
