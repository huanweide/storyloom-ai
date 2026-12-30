// @vitest-environment jsdom
/**
 * v3.107 · 商店 / 城镇 / 地牢 / 衣柜 / 互动 / 竞技场 / 洞府共用的 ScenePlayBar：
 * 点「看正文」新挂载的记录区必须自动贴在最新一条（scrollTop = scrollHeight），不能停在最早一条。
 */
import { describe, it, expect, afterEach, vi } from "vitest";
import { render, fireEvent, cleanup, act } from "@testing-library/react";
import { ScenePlayBar } from "./ScenePlayBar";

const origScrollHeight = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "scrollHeight");

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  if (origScrollHeight) Object.defineProperty(HTMLElement.prototype, "scrollHeight", origScrollHeight);
  else delete (HTMLElement.prototype as unknown as Record<string, unknown>).scrollHeight;
});

describe("ScenePlayBar · 推演记录自动贴底", () => {
  it("展开「看正文」后新挂载的记录区滚到最底（最新一条），而不是停在 scrollTop=0", async () => {
    Object.defineProperty(HTMLElement.prototype, "scrollHeight", { configurable: true, get() { return 640; } });
    const turns = [
      { round: 1, playerAction: "最初一句", narrative: "最早的那段推演。" },
      { round: 2, playerAction: "中间一句", narrative: "中间的那段推演。" },
      { round: 3, playerAction: "最近一句", narrative: "最新的那段推演。" },
    ];
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, json: async () => ({ summary: { turns, options: [] } }) })));
    const { container, getByText } = render(<ScenePlayBar sessionId="s1" sceneLabel="药铺" tone="dark" />);
    // 等 loadRecent 落定
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
    // 内嵌形态默认收起：此时还没有记录区
    expect([...container.querySelectorAll("div")].filter((d) => d.style.overflowY === "auto").length).toBe(0);
    // 点「看正文 (3)」→ 记录区此时才挂载
    fireEvent.click(getByText(/看正文/));
    const feed = [...container.querySelectorAll("div")].find((d) => d.style.overflowY === "auto");
    expect(feed).toBeTruthy();
    // 下一帧再贴一次底（旧依赖表漏了 expanded/busy/turns，这里会停在 0）
    await act(async () => { await new Promise((r) => setTimeout(r, 30)); });
    expect(feed!.scrollTop).toBe(640);
    expect(feed!.textContent).toContain("最新的那段推演。");
  });
});
