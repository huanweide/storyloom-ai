// @vitest-environment jsdom
/**
 * 城镇自由推演（ScenePlayBar）接入两段式投掷裁决：
 * 1. 先请求 /api/game/roll（带 scenePlace / townScene / forcedD100），展示 RollPendingView 确认卡；
 * 2. 确认前绝不发起 /api/game/action；改声明退回输入框并保留原话；
 * 3. 确认掷骰 → 揭晓结果 → 点击「继续推演」后携带 preRolled 推演正文；
 * 4. skipped=true 无感直达且带 skipRoll；infeasible=true 留在原处提示原因与替代建议。
 */
import { describe, it, expect, afterEach, vi } from "vitest";
import { render, fireEvent, cleanup, waitFor, screen, act } from "@testing-library/react";
import { ScenePlayBar } from "./ScenePlayBar";

vi.mock("./RollingDiceBox", () => ({ RollingDiceBox: () => <div data-testid="mock-rolling-box" /> }));
vi.mock("./DiceCubes3D", () => ({ DiceCubes3D: ({ d100 }: { d100: number }) => <div data-testid="mock-dice-cubes">{d100}</div> }));

function sseResponse(narrative: string) {
  const chunk = `data: ${JSON.stringify({ type: "game_done", narrative, currentRound: 3, options: [] })}\n\n`;
  return {
    ok: true,
    body: {
      getReader() {
        let sent = false;
        return {
          async read() {
            if (sent) return { done: true, value: undefined };
            sent = true;
            return { done: false, value: new TextEncoder().encode(chunk) };
          },
        };
      },
    },
  };
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("ScenePlayBar · 城镇自由推演与投掷裁决", () => {
  it("先走 /api/game/roll 并弹出确认卡，改声明保留原话，确认并继续推演后才发 preRolled 到 /api/game/action", async () => {
    const calls: Array<{ url: string; body: any }> = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      const body = init?.body ? JSON.parse(String(init.body)) : undefined;
      calls.push({ url, body });
      if (url.includes("/api/game/roll")) {
        return {
          ok: true,
          json: async () => ({
            ok: true,
            d100: 28,
            tier: "success",
            label: "成功",
            successRate: 65,
            reasons: ["熟悉集市巷道"],
            eventGist: "悄悄尾随掌柜",
            rerollsLeft: 1,
            rerollMax: 3,
          }),
        };
      }
      if (url.includes("/api/game/action")) return sseResponse("你贴着檐影跟进了后巷。");
      return { ok: true, json: async () => ({ summary: { turns: [], options: [] } }) };
    }));

    render(<ScenePlayBar sessionId="sess-1" sagaId="saga-1" sceneLabel="集市 · 茶摊" townScene variant="stage" tone="dark" />);
    const input = screen.getByRole("textbox");
    fireEvent.change(input, { target: { value: "悄悄跟在掌柜身后" } });
    fireEvent.submit(input.closest("form")!);

    await waitFor(() => expect(screen.getByRole("dialog", { name: "掷骰前裁定" })).toBeTruthy());
    expect(calls.filter((c) => c.url.includes("/api/game/action"))).toHaveLength(0);
    const rollReq = calls.find((c) => c.url.includes("/api/game/roll"))!;
    expect(rollReq.body).toMatchObject({
      sagaId: "saga-1",
      sessionId: "sess-1",
      scenePlace: "集市 · 茶摊",
      townScene: true,
    });
    expect(screen.getByText(/65/)).toBeTruthy();

    // 改声明：关闭弹窗并保留原话
    fireEvent.click(screen.getByRole("button", { name: "改声明" }));
    expect(screen.queryByRole("dialog", { name: "掷骰前裁定" })).toBeNull();
    expect((screen.getByRole("textbox") as HTMLInputElement).value).toBe("悄悄跟在掌柜身后");

    // 再次提交 → 确认·掷骰 → 等待揭晓 → 继续推演
    fireEvent.submit(input.closest("form")!);
    await waitFor(() => expect(screen.getByRole("button", { name: /确认 · 掷骰/ })).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: /确认 · 掷骰/ }));
    await act(async () => { await new Promise((r) => setTimeout(r, 600)); });
    await waitFor(() => expect(screen.getByRole("button", { name: "继续推演" })).toBeTruthy());
    expect(screen.getByTestId("mock-dice-cubes").textContent).toBe("28");

    fireEvent.click(screen.getByRole("button", { name: "继续推演" }));
    await waitFor(() => expect(screen.getByText("你贴着檐影跟进了后巷。")).toBeTruthy());

    const actReq = calls.find((c) => c.url.includes("/api/game/action"))!;
    expect(actReq.body.preRolled).toMatchObject({ d100: 28, successRate: 65 });
    expect(screen.getByText(/骰点 28 \/ 65% · 成功/)).toBeTruthy();
  });

  it("skipped=true 无感放行并带 skipRoll；infeasible=true 留在原界面提示原因", async () => {
    const calls: Array<{ url: string; body: any }> = [];
    let mode: "skip" | "infeasible" = "skip";
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      const body = init?.body ? JSON.parse(String(init.body)) : undefined;
      calls.push({ url, body });
      if (url.includes("/api/game/roll")) {
        if (mode === "skip") return { ok: true, json: async () => ({ ok: true, skipped: true }) };
        return { ok: true, json: async () => ({ ok: true, infeasible: true, reason: "手里没有钥匙", alternatives: ["先找掌柜借钥匙"] }) };
      }
      if (url.includes("/api/game/action")) return sseResponse("你安然坐下喝茶。");
      return { ok: true, json: async () => ({ summary: { turns: [], options: [] } }) };
    }));

    render(<ScenePlayBar sessionId="sess-1" sagaId="saga-1" sceneLabel="集市 · 茶摊" townScene variant="stage" tone="dark" />);
    const input = screen.getByRole("textbox");
    fireEvent.change(input, { target: { value: "坐下来喝口茶" } });
    fireEvent.submit(input.closest("form")!);
    await waitFor(() => expect(screen.getByText("你安然坐下喝茶。")).toBeTruthy());
    expect(calls.find((c) => c.url.includes("/api/game/action"))!.body.skipRoll).toBe(true);

    mode = "infeasible";
    fireEvent.change(input, { target: { value: "直接打开铁门" } });
    fireEvent.submit(input.closest("form")!);
    await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("手里没有钥匙"));
    expect(screen.getByRole("alert").textContent).toContain("先找掌柜借钥匙");
    expect(calls.filter((c) => c.url.includes("/api/game/action"))).toHaveLength(1);
  });

  it("未传 sagaId 时可从 /api/game/state 兜底读取 sagaId 并触发掷骰", async () => {
    const calls: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      calls.push(url);
      if (url.includes("/api/game/state")) {
        return { ok: true, json: async () => ({ summary: { sagaId: "saga-from-state", turns: [], options: [] } }) };
      }
      if (url.includes("/api/game/roll")) {
        return { ok: true, json: async () => ({ ok: true, d100: 12, tier: "success", label: "大成功", successRate: 70, reasons: ["灵巧"] }) };
      }
      return sseResponse("ok");
    }));

    render(<ScenePlayBar sessionId="sess-2" sceneLabel="集市 · 巷口" townScene variant="stage" tone="dark" />);
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
    const input = screen.getByRole("textbox");
    fireEvent.change(input, { target: { value: "翻墙探看" } });
    fireEvent.submit(input.closest("form")!);
    await waitFor(() => expect(screen.getByRole("dialog", { name: "掷骰前裁定" })).toBeTruthy());
    expect(calls.some((u) => u.includes("/api/game/roll"))).toBe(true);
  });
});
