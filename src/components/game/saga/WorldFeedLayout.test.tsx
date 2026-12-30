// @vitest-environment jsdom
/**
 * v3.34.0 右侧整栏重做 · jsdom 测试
 * 斯瑞：「本质是消息弹窗嘛……把她做大点的一个前端 UI，把这个右侧栏此身全部占满……整体这里侧边栏重做」
 *   - 整栏停靠右侧（top 0 / bottom 0 / right 走 --zm-drawer-offset，宽 420，与 .zm-drawer.right 同槽）
 *   - 打开时由右侧 zoom-in（scale .955 → 1，transform-origin right center）
 *   - 分类看：全部 / 传音 / 他传 / 交易 / 世事，带各计数；点「他传」只留旁人之间的传音
 *   - 别的大抽屉（此身 / 世情 / 互动 / 传音 / 群像）开着时 WorldFeed 让位（hidden → 不渲染，不叠不混）
 */
import { describe, it, expect, afterEach, vi } from "vitest";
import { render, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { ComponentProps } from "react";
import { WorldFeed, type FeedItem } from "./WorldFeed";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  try {
    window.localStorage.clear();
  } catch {
    /* ignore */
  }
});

const ITEMS: FeedItem[] = [
  { id: "t1", at: 3000, round: 4, kind: "transmission", from: "阮白", to: "厉无殇", preview: "你把神君名帖递去魔域，问一句可还作数。", transcript: [{ from: "阮白", text: "你把神君名帖递去魔域，问一句可还作数。" }] },
  { id: "t2", at: 2000, round: 4, kind: "npc-transmission", from: "墨渊", to: "青鸾", preview: "别嚷嚷。听说了「玄天神宫在藏经阁动手」这话，说给谁听过？", transcript: [{ from: "墨渊", text: "别嚷嚷。听说了「玄天神宫在藏经阁动手」这话，说给谁听过？" }, { from: "青鸾", text: "用不着你提醒。" }] },
  { id: "t3", at: 1500, round: 4, kind: "trade", from: "阮白", to: "周伯", preview: "半包药材换一卷旧经。", transcript: [] },
  { id: "t4", at: 1000, round: 4, kind: "event", from: "藏经阁", preview: "玄天神宫在藏经阁动手了——在山门外讨了个说法。", transcript: [] },
];

function stubFetch(json: unknown) {
  const fn = vi.fn(async () => ({ ok: true, status: 200, json: async () => json }));
  vi.stubGlobal("fetch", fn);
  return fn;
}

function renderFeed(props: Partial<ComponentProps<typeof WorldFeed>> = {}) {
  return render(<WorldFeed sagaId="s" sessionId="x" {...props} />);
}

async function ready(container: HTMLElement) {
  await waitFor(() => expect(container.querySelectorAll(".wf-list > .wf-item").length).toBe(4));
}

describe("WorldFeed · 右侧整栏重做（v3.34.0）", () => {
  it("分类 tab：全部 / 传音 / 他传 / 交易 / 世情，带各自计数；默认全部", async () => {
    stubFetch({ ok: true, items: ITEMS, contacts: [] });
    const { container } = renderFeed();
    await ready(container);
    const tabs = Array.from(container.querySelectorAll(".wf-filter"));
    expect(tabs.map((b) => (b.textContent || "").replace(/\d+$/, ""))).toEqual(["全部", "传音", "他传", "交易", "世情"]);
    expect(tabs.map((b) => b.textContent)).toEqual(["全部4", "传音1", "他传1", "交易1", "世情1"]);
    expect(tabs[0].className).toContain("is-on");
    expect(tabs[0].getAttribute("aria-selected")).toBe("true");
  });

  it("点「他传」只留旁人之间的传音；点「世情」只留世情；再点「全部」全回来", async () => {
    stubFetch({ ok: true, items: ITEMS, contacts: [] });
    const { container } = renderFeed();
    await ready(container);
    const tab = (label: string) => Array.from(container.querySelectorAll<HTMLButtonElement>(".wf-filter")).find((b) => (b.textContent || "").startsWith(label))!;
    fireEvent.click(tab("他传"));
    let li = container.querySelectorAll<HTMLLIElement>(".wf-list > .wf-item");
    expect(li.length).toBe(1);
    expect(li[0].getAttribute("data-kind")).toBe("npc-transmission");
    expect(li[0].textContent).toContain("墨渊 → 青鸾");
    expect(tab("他传").className).toContain("is-on");
    fireEvent.click(tab("世情"));
    li = container.querySelectorAll<HTMLLIElement>(".wf-list > .wf-item");
    expect(li.length).toBe(1);
    expect(li[0].getAttribute("data-kind")).toBe("event");
    expect(li[0].textContent).toContain("藏经阁");
    fireEvent.click(tab("交易"));
    li = container.querySelectorAll<HTMLLIElement>(".wf-list > .wf-item");
    expect(li.length).toBe(1);
    expect(li[0].getAttribute("data-kind")).toBe("trade");
    fireEvent.click(tab("全部"));
    expect(container.querySelectorAll(".wf-list > .wf-item").length).toBe(4);
  });

  it("hidden（别的大抽屉开着）：整栏让位不渲染，不叠不混；关掉后回来", async () => {
    stubFetch({ ok: true, items: ITEMS, contacts: [] });
    const { container, rerender } = renderFeed({ hidden: true });
    expect(container.querySelector(".wf-rail")).toBeNull();
    expect(container.querySelector(".wf-reopen")).toBeNull();
    rerender(<WorldFeed sagaId="s" sessionId="x" />);
    await ready(container);
    expect(container.querySelector(".wf-rail")?.getAttribute("data-open")).toBe("1");
  });

  it("展开态 class 是 wf-rail is-open（整栏样式挂在它上面），收起仍变胶囊", async () => {
    stubFetch({ ok: true, items: ITEMS, contacts: [] });
    const { container } = renderFeed();
    await ready(container);
    expect(container.querySelector(".wf-rail")?.className).toContain("is-open");
    fireEvent.click(container.querySelector(".wf-close")!);
    expect(container.querySelector(".wf-panel")).toBeNull();
    expect(container.querySelector(".wf-rail.is-closed .wf-reopen")).toBeTruthy();
  });

  it("样式：整栏停靠（fixed top 0 bottom 0，right 走 --zm-drawer-offset，宽 420），打开时有 zoom-in 缩放推入", () => {
    const src = readFileSync(join(process.cwd(), "src/components/game/saga/WorldFeed.tsx"), "utf8");
    const css = src.slice(src.indexOf("const WF_CSS"));
    expect(css).toContain(".wf-rail{position:fixed;top:0;bottom:0;right:var(--zm-drawer-offset,56px)");
    expect(css).toContain("width:420px");
    expect(css).toContain("height:100%");
    expect(css).toContain("transform-origin:right center");
    expect(css).toContain("@keyframes wf-zoom-in");
    expect(css).toContain("scale(.955)");
    expect(css).toContain("prefers-reduced-motion");
    expect(css).toContain("background-color:#FBF6EA");
    expect(css).not.toContain("--nv-surface-");
    expect(css).not.toContain("backdrop-filter");
  });

  it("v3.86.0 页面接线：世界动静不再外显成独立浮栏/胶囊，而是嵌在传音抽屉内部成为页签", () => {
    const page = readFileSync(join(process.cwd(), "src/app/gamesaga/[sagaId]/page.tsx"), "utf8");
    const chat = readFileSync(join(process.cwd(), "src/components/game/saga/ChatCenter.tsx"), "utf8");
    const wf = readFileSync(join(process.cwd(), "src/components/game/saga/WorldFeed.tsx"), "utf8");
    expect(page).not.toMatch(/<WorldFeed\b/);
    expect(page).toContain("refreshKey={turns.length}");
    expect(chat).toContain('import { WorldFeed } from "./WorldFeed"');
    expect(chat).toContain("<WorldFeed");
    expect(chat).toContain("embedded");
    expect(chat).toContain("世界动静");
    expect(wf).toContain("embedded?: boolean");
    expect(wf).toContain("wf-embedded");
    expect(wf).toContain(".wf-rail.wf-embedded{position:relative");
  });
});
