// @vitest-environment jsdom
/**
 * 互动页「说话」（v3.32.0）· jsdom 测试
 * 口径（斯瑞）：互动本身就是面对面，在右侧互动里说；结果推演全部反应在正文；传音是远程。
 * 所以这个组件不聊天、不收气泡：只把想说的话合成「面对面 · 说话推演意图」交给 onSpeak（→正文）。
 */
import { describe, it, expect, afterEach, vi } from "vitest";
import { render, fireEvent, cleanup } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { InteractionTalk } from "./InteractionTalk";

const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8");
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const baseProps = {
  actorName: "阮白",
  targetName: "墨渊",
  near: true,
  placeLabel: "揽月殿",
  timeLabel: "第3日·午",
};

describe("InteractionTalk · 面对面说话 → 正文推演", () => {
  it("当面（near）：写一句 → 预览合成意图 → 点「说出口 · 交给正文」→ onSpeak 拿到完整意图（不直接聊天、不发请求）", () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    const onSpeak = vi.fn();
    render(<InteractionTalk {...baseProps} onSpeak={onSpeak} />);
    expect(document.querySelector(".it-sub")?.textContent).toContain("当面");
    expect(document.querySelector(".it-far")).toBeNull();
    const input = document.querySelector(".it-input") as HTMLTextAreaElement;
    const send = document.querySelector(".it-send") as HTMLButtonElement;
    expect(send.disabled).toBe(true); // 没写话不能发
    expect(document.querySelector(".it-preview")).toBeNull();
    fireEvent.change(input, { target: { value: "神君今日可还顺心？" } });
    expect(document.querySelector(".it-preview-text")?.textContent).toContain("阮白当面对墨渊开口，想说的是：「神君今日可还顺心？」");
    expect(send.disabled).toBe(false);
    fireEvent.click(send);
    expect(onSpeak).toHaveBeenCalledTimes(1);
    const intent = onSpeak.mock.calls[0][0] as string;
    expect(intent).toContain("【面对面 · 说话推演意图");
    expect(intent).toContain("「神君今日可还顺心？」");
    expect(intent).toContain("此刻在：揽月殿（第3日·午）。");
    expect(intent).toContain("不是既定事实");
    expect(document.querySelector(".it-sent")?.textContent).toContain("会演在正文里");
    expect(document.querySelector(".it-sent")?.textContent).toContain("墨渊");
    expect(fetchSpy).not.toHaveBeenCalled(); // 不走传音接口
  });

  it("语气是可选开关：点一下进意图、再点一下取消；换词后旧的「已送出」提示清掉", () => {
    const onSpeak = vi.fn();
    render(<InteractionTalk {...baseProps} onSpeak={onSpeak} />);
    const tones = Array.from(document.querySelectorAll(".it-tone")) as HTMLButtonElement[];
    const soft = tones.find((b) => b.textContent === "轻声")!;
    fireEvent.change(document.querySelector(".it-input")!, { target: { value: "过来。" } });
    fireEvent.click(soft);
    expect(soft.getAttribute("aria-pressed")).toBe("true");
    expect(document.querySelector(".it-preview-text")?.textContent).toContain("（轻声）");
    fireEvent.click(document.querySelector(".it-send")!);
    expect(document.querySelector(".it-sent")).toBeTruthy();
    fireEvent.click(soft);
    expect(document.querySelector(".it-preview-text")?.textContent).not.toContain("（轻声）");
    expect(document.querySelector(".it-sent")).toBeNull();
    expect(onSpeak).toHaveBeenCalledTimes(1);
  });

  it("不在身边（near=false）：面对面说不了——输入与按钮都禁用，提示走传音（远程），可点「打开传音」", () => {
    const onSpeak = vi.fn();
    const onOpenRemote = vi.fn();
    render(<InteractionTalk {...baseProps} near={false} onSpeak={onSpeak} onOpenRemote={onOpenRemote} />);
    expect(document.querySelector(".it-far")?.textContent).toContain("不在你身边");
    expect(document.querySelector(".it-far")?.textContent).toContain("传音");
    expect((document.querySelector(".it-input") as HTMLTextAreaElement).disabled).toBe(true);
    expect((document.querySelector(".it-send") as HTMLButtonElement).disabled).toBe(true);
    const remote = document.querySelector(".it-remote") as HTMLButtonElement;
    expect(remote.textContent).toContain("打开传音");
    fireEvent.click(remote);
    expect(onOpenRemote).toHaveBeenCalledTimes(1);
    expect(onSpeak).not.toHaveBeenCalled();
  });

  it("disabled（正文生成中）：输入禁用，并提示等这一轮落定", () => {
    render(<InteractionTalk {...baseProps} disabled onSpeak={vi.fn()} />);
    expect((document.querySelector(".it-input") as HTMLTextAreaElement).disabled).toBe(true);
    expect(document.querySelector(".it-note")?.textContent).toContain("等这一轮落定");
  });

  it("没有 onOpenRemote 就不显示「打开传音」按钮", () => {
    render(<InteractionTalk {...baseProps} near={false} onSpeak={vi.fn()} />);
    expect(document.querySelector(".it-remote")).toBeNull();
  });
});

describe("InteractionTalk · 接线（v3.32.0 口径）", () => {
  it("互动抽屉的个人页挂着说话：仅非自己；near 合并额外在场者，发言直达 onAct（→ 正文）", () => {
    const hub = read("src/components/game/saga/InteractionHub.tsx");
    expect(hub).toContain("townPeer={!!inTown && nearby}");
    expect(hub).toContain("const nearby = !loading && !!activeName && local.has(activeName)");
    expect(hub).not.toContain("|| extraPresent.includes(activeName)");
    expect(hub).toContain("near={nearby}");
    expect(hub).toMatch(/onIntent=\{\(text\)\s*=>\s*onAct\(text,\s*\{\s*target:\s*activeName\s*\}\)\}/);
    const panel = read("src/components/game/saga/MarketVerbPanel.tsx");
    expect(panel).toContain("onIntent(full);");
    expect(panel).toContain("onClick={submitSpeak}");
    expect(hub).not.toContain("<InteractionTalk");
  });

  it("说话不走独立的聊天接口 / SSE——结果全部交给正文回合机器（页面 onAct → act(\"custom\", …)）", () => {
    const talk = read("src/components/game/saga/InteractionTalk.tsx");
    expect(talk).not.toContain("fetch(");
    expect(talk).not.toContain("/api/game/world/chat");
    expect(talk).not.toContain("EventSource");
    const page = read("src/app/gamesaga/[sagaId]/page.tsx");
    expect(page).toContain('onAct={(t) => { void act("custom", t); }}');
  });

  it("样式在 globals.css：面板、语气 chip、说出口按钮", () => {
    const css = read("src/app/globals.css");
    for (const cls of [".it-panel", ".it-input", ".it-tone.is-on", ".it-send", ".it-sent", ".it-far"]) {
      expect(css).toContain(cls);
    }
  });
});
