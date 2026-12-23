// @vitest-environment jsdom
/**
 * 太吾式格子地图组件（v3.32.0）· jsdom 行为测试
 * 假 fetch：GET 给一份建好的图（揽月殿=你在这，魔域，天工阁=内有内层）；POST expand 用队列预先放好回答。
 * 念的是：35 格画出来、WASD 移光标、Enter 在已有地点=前往、空地=扩展、none=已尽、内层进出。
 */
import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import type { Mock } from "vitest";
import { render, fireEvent, cleanup, waitFor } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ExploreMap } from "./ExploreMap";
import { bootstrapExploreMap, applyExpansion, markExploreLayerExhausted, type ExploreMapState } from "@/core/game/explore-map";

const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8");
const jsonRes = (obj: any, status = 200) => ({ ok: status < 400, status, json: async () => obj }) as any;

function makeBase(): ExploreMapState {
  const base = bootstrapExploreMap({ world: "九霄", places: ["揽月殿", "魔域"], currentPlace: "揽月殿", now: 1 });
  const res = applyExpansion(base, {
    layerId: "root",
    x: 2,
    y: 2,
    draft: { name: "天工阁", kind: "阁", note: "机括声不断", interiorName: "天工阁·内", rooms: [{ name: "机括房", kind: "房" }, { name: "丹室", kind: "室" }] },
    now: 2,
  });
  return res.state;
}

let map: ExploreMapState;
let postQueue: any[];
let postCalls: any[];
let onGoto: Mock<(name: string, hint?: string) => void>;
let onClose: Mock<() => void>;

beforeEach(() => {
  map = makeBase();
  postQueue = [];
  postCalls = [];
  onGoto = vi.fn<(name: string, hint?: string) => void>();
  onClose = vi.fn<() => void>();
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: any, init?: any) => {
      const url = String(input);
      if (url.startsWith("/api/game/explore?sessionId=")) return jsonRes({ ok: true, map, current: "揽月殿", present: [] });
      if (url === "/api/game/explore" && init?.method === "POST") {
        const body = JSON.parse(String(init.body));
        postCalls.push(body);
        const next = postQueue.shift();
        if (typeof next === "function") return jsonRes(next(body));
        return jsonRes(next ?? { ok: false, error: "没有预置回答" });
      }
      return jsonRes({ ok: false, error: "not found" }, 404);
    })
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

async function mount() {
  render(<ExploreMap open sessionId="s1" sagaId="g1" onClose={onClose} onGoto={onGoto} />);
  await waitFor(() => expect(document.querySelectorAll(".em-cell").length).toBe(35));
}
const cursorCell = () => document.querySelector(".em-cell.is-cursor") as HTMLElement;
const cellAt = (x: number, y: number) => document.querySelector(`.em-cell[data-x="${x}"][data-y="${y}"]`) as HTMLElement;

describe("ExploreMap · 格子地图", () => {
  it("打开就取图：35 格、标题是世界名、当前所在地点带「你」、光标落在自己身上", async () => {
    await mount();
    expect(document.querySelector(".em-title")?.textContent).toBe("九霄");
    expect(document.querySelectorAll(".em-cell.is-node").length).toBe(3);
    expect(document.querySelectorAll(".em-token").length).toBe(1);
    expect(cellAt(3, 2).getAttribute("aria-label")).toContain("揽月殿");
    expect(cellAt(3, 2).getAttribute("aria-label")).toContain("你在这里");
    expect(cursorCell().getAttribute("data-x")).toBe("3");
    expect(cursorCell().getAttribute("data-y")).toBe("2");
    expect(document.querySelector(".em-nname")?.textContent).toContain("揽月殿");
    expect(document.querySelector(".em-status")?.textContent).toContain("你就在此处");
    expect(document.querySelector(".em-go")?.textContent).toBe("就在此处");
    expect((document.querySelector(".em-go") as HTMLButtonElement).disabled).toBe(true);
  });

  it("W/A/S/D 移光标：落在已有地点就显示它，Enter = 前往（onGoto 带地点名）", async () => {
    await mount();
    fireEvent.keyDown(window, { key: "d" }); // (4,2) 空
    expect(cursorCell().getAttribute("data-x")).toBe("4");
    fireEvent.keyDown(window, { key: "a" }); // (3,2)
    fireEvent.keyDown(window, { key: "w" }); // (3,1) 魔域
    expect(cursorCell().textContent).toContain("魔域");
    expect(document.querySelector(".em-nname")?.textContent).toContain("魔域");
    expect(document.querySelector(".em-go")?.textContent).toBe("确认前往");
    fireEvent.keyDown(window, { key: "Enter" });
    expect(onGoto).toHaveBeenCalledTimes(1);
    expect(onGoto).toHaveBeenCalledWith("魔域", undefined);
  });

  it("到边界：再往上移不动，并提示到了边界", async () => {
    await mount();
    fireEvent.keyDown(window, { key: "w" }); // (3,1)
    fireEvent.keyDown(window, { key: "w" }); // (3,0)
    fireEvent.keyDown(window, { key: "w" }); // blocked
    expect(cursorCell().getAttribute("data-y")).toBe("0");
    expect(document.querySelector(".em-msg")?.textContent).toContain("边界");
  });

  it("光标在空地按 Enter = 扩展此地：POST {action:'expand',layerId,x,y,hint}，有结果就落进格子", async () => {
    await mount();
    const res = applyExpansion(map, {
      layerId: "root",
      x: 4,
      y: 2,
      draft: { name: "听雪巷", kind: "巷", note: "窄而深的一条小巷" },
      now: 5,
    });
    postQueue.push({ ok: true, none: false, node: res.node, childLayer: null, map: res.state });
    fireEvent.keyDown(window, { key: "d" }); // (4,2)
    fireEvent.keyDown(window, { key: "Enter" });
    await waitFor(() => expect(cellAt(4, 2).textContent).toContain("听雪巷"));
    expect(postCalls.length).toBe(1);
    expect(postCalls[0]).toMatchObject({ sessionId: "s1", action: "expand", layerId: "root", x: 4, y: 2 });
    expect(cellAt(4, 2).className).toContain("is-node");
    expect(document.querySelector(".em-msg")?.textContent).toContain("探得新区域：听雪巷");
    expect(document.querySelector(".em-nname")?.textContent).toContain("听雪巷");
    expect(document.querySelector(".em-nnote")?.textContent).toContain("窄而深");
  });

  it("模型说没有了（none）→ 这一层记成已尽：空地上写「已尽」，按钮禁用，提示原因", async () => {
    await mount();
    postQueue.push({ ok: true, none: true, reason: "此地荒芜，无路可走", map: markExploreLayerExhausted(map, "root", "此地荒芜，无路可走", 6) });
    fireEvent.keyDown(window, { key: "d" });
    fireEvent.keyDown(window, { key: "Enter" });
    await waitFor(() => expect(document.querySelector(".em-msg")?.textContent).toContain("没有了：此地荒芜"));
    expect(document.querySelectorAll(".em-cell.is-empty").length).toBe(32);
    expect(cellAt(4, 2).textContent).toContain("已尽");
    expect(document.querySelector(".em-go")?.textContent).toBe("此地已尽");
    expect((document.querySelector(".em-go") as HTMLButtonElement).disabled).toBe(true);
    expect(document.querySelector(".em-nnote")?.textContent).toContain("此地已尽：此地荒芜");
    expect((document.querySelector(".em-expand") as HTMLButtonElement)?.disabled).toBe(true);
  });

  it("提示词：写进 input 时按 W/A/S/D 不会移光标；按 Enter 扩展会把 hint 带上", async () => {
    await mount();
    const hintInput = document.querySelector(".em-hint") as HTMLInputElement;
    fireEvent.change(hintInput, { target: { value: "想去一处藏经的地方" } });
    fireEvent.keyDown(hintInput, { key: "d" });
    fireEvent.keyDown(hintInput, { key: "a" });
    expect(cursorCell().getAttribute("data-x")).toBe("3");
    const res = applyExpansion(map, { layerId: "root", x: 3, y: 2 + 1, draft: { name: "藏书角", kind: "楼", note: "旧书架" }, now: 8 });
    postQueue.push({ ok: true, none: false, node: res.node, map: res.state });
    fireEvent.keyDown(window, { key: "s" }); // (3,3) 空
    fireEvent.keyDown(window, { key: "Enter" });
    await waitFor(() => expect(postCalls.length).toBe(1));
    expect(postCalls[0].hint).toBe("想去一处藏经的地方");
    expect(postCalls[0].x).toBe(3);
    expect(postCalls[0].y).toBe(3);
  });

  it("有「内有」的地点：点它 → 点「进入内部」进内层地图；Esc 回外层，Esc 再收起", async () => {
    await mount();
    fireEvent.click(cellAt(2, 2));
    expect(document.querySelector(".em-nname")?.textContent).toContain("天工阁");
    const enterBtn = document.querySelector(".em-enter") as HTMLButtonElement;
    expect(enterBtn.textContent).toContain("进入内部：天工阁·内");
    fireEvent.click(enterBtn);
    await waitFor(() => expect(document.querySelector(".em-trail")?.textContent).toContain("天工阁·内"));
    expect(document.querySelector(".em-board")?.getAttribute("data-layer-kind")).toBe("inner");
    expect(document.querySelector(".em-board")?.getAttribute("data-view-layer")).toContain("inner:");
    expect(document.querySelectorAll(".em-cell.is-node").length).toBe(2);
    expect(document.body.textContent).toContain("机括房");
    expect(document.querySelector(".em-outer")).toBeTruthy();
    // 内层里也可以再扩展（E 在空地上 = 扩展此层）
    fireEvent.keyDown(window, { key: "Escape" });
    await waitFor(() => expect(document.querySelector(".em-trail")?.textContent).toContain("九霄"));
    expect(document.querySelector(".em-board")?.getAttribute("data-view-layer")).toBe("root");
    expect(cursorCell().getAttribute("data-x")).toBe("2");
    fireEvent.keyDown(window, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("E 在可进入的地点 = 进内层；在空地上 = 扩展", async () => {
    await mount();
    fireEvent.click(cellAt(2, 2));
    fireEvent.keyDown(window, { key: "e" });
    await waitFor(() => expect(document.querySelector(".em-trail")?.textContent).toContain("天工阁·内"));
    fireEvent.keyDown(window, { key: "Escape" });
    await waitFor(() => expect(document.querySelector(".em-board")?.getAttribute("data-view-layer")).toBe("root"));
    // 回到外层，光标在 (2,2) 天工阁上 → 先移到 (1,1) 空地再按 E
    fireEvent.click(cellAt(1, 1));
    const res = applyExpansion(map, { layerId: "root", x: 1, y: 1, draft: { name: "药圃", kind: "圃", note: "草药齐齐" }, now: 9 });
    postQueue.push({ ok: true, none: false, node: res.node, map: res.state });
    fireEvent.keyDown(window, { key: "e" });
    await waitFor(() => expect(cellAt(1, 1).textContent).toContain("药圃"));
  });

  it("打开失败会给出提示；关闭（open=false）不渲染", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => jsonRes({ ok: false, error: "找不到这个会话" }, 404)));
    render(<ExploreMap open sessionId="s1" onClose={onClose} onGoto={onGoto} />);
    await waitFor(() => expect(document.querySelector(".em-err")?.textContent).toContain("找不到这个会话"));
    cleanup();
    render(<ExploreMap open={false} sessionId="s1" onClose={onClose} onGoto={onGoto} />);
    expect(document.querySelector(".em-root")).toBeNull();
  });

  it("整页占屏时给 body 挂 em-map-open（收起全局音乐圆钮，免得压在脚注上）；卸载即摘掉", async () => {
    await mount();
    expect(document.body.classList.contains("em-map-open")).toBe(true);
    cleanup();
    expect(document.body.classList.contains("em-map-open")).toBe(false);
  });
});

describe("ExploreMap · 源码接线（v3.32.0）", () => {
  it("地图独立页改挂太吾式格子地图（不再挂旧的 SagaMapFull）", () => {
    const page = read("src/app/gamesaga/[sagaId]/map/page.tsx");
    expect(page).toContain('import { ExploreMap } from "@/components/game/saga/ExploreMap";');
    expect(page).toContain("<ExploreMap");
    expect(page).not.toContain("<SagaMapFull");
    // v3.40.0：前往不再绕回输入框——地图页直接 POST /api/game/action 推演这一程
    expect(page).toContain('fetch("/api/game/action"');
    expect(page).toContain('actionType: "custom"');
    expect(page).toContain("autoHierarchy");
    expect(page).toContain("goDirectly");
  });
  it("存档扩展层认得 exploreMap；接口走 expand / parseExpansion / applyExpansion，并合并最新 extensions", () => {
    const se = read("src/core/game/session-extensions.ts");
    expect(se).toContain("exploreMap?: ExploreMapState;");
    expect(se).toContain("normalizeExploreMap((obj as any).exploreMap)");
    expect(se).toContain("normalizeExploreMap(ext.exploreMap)");
    const route = read("src/app/api/game/explore/route.ts");
    expect(route).toContain('action !== "expand" && action !== "hierarchy"');
    expect(route).toContain("buildHierarchyPrompt(");
    expect(route).toContain("parseHierarchyAnswer(rawH)");
    expect(route).toContain("applyHierarchy(freshMap, parsedH.draft, Date.now())");
    expect(route).toContain("parseExpansion(raw)");
    expect(route).toContain("markExploreLayerExhausted(map, layerId, reason, Date.now())");
    expect(route).toContain("applyExpansion(map, { layerId, x, y, draft: parsed.draft, now: Date.now() })");
    expect(route).toContain("mergeExtensions(fresh?.extensions ?? null, { exploreMap: map })");
    expect(route).toContain("completeText(system, user, { temperature: 0.85, maxTokens: 480, json: true })");
  });
  it("样式：光标格、地图根、内层位置等都在 globals.css 里", () => {
    const css = read("src/app/globals.css");
    for (const cls of [".em-root", ".em-board", ".em-cell.is-cursor", ".em-cell.is-empty", ".em-go", ".em-hint", ".it-panel", ".it-tone.is-on"]) {
      expect(css).toContain(cls);
    }
    // 地图自带暖纸墨色（不随全站深色主题走），且整页时收起全局音乐圆钮
    expect(css).toContain("--em-ink: #2B1F16;");
    expect(css).toContain("--em-zhu: #9B3A2C;");
    expect(css).toContain("body.em-map-open .nv-gbar-dock { display: none !important; }");
    const emBlock = css.slice(css.indexOf(".em-root {"), css.indexOf(".it-panel {"));
    expect(emBlock).not.toContain("var(--nv-text-");
    expect(emBlock).not.toContain("var(--nv-creative)");
  });
});
