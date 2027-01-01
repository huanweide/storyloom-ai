// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { DeclaredFactsPanel } from "./DeclaredFactsPanel";

/**
 * 「一句话立设定」面板守卫（2027-01-01）。
 *
 * 钉死的不变量：
 *  1. 读的是 /api/game/extensions 的 declaredFacts；无 sessionId 时整块不渲染、绝不发请求；
 *  2. 本地先过 validateDeclaredFact：太短 / 带输出标记 → 不发 POST、原因写在面板上；
 *  3. 合法一句 → 恰好一次 POST {sessionId, op:"addFact", text}，回来后列表多一条、输入框清空；
 *  4. 点撤销 → POST {sessionId, op:"removeFact", id}，该条从列表消失。
 */

function jsonRes(body: unknown, status = 200) {
  return { ok: status < 400, status, json: async () => body } as unknown as Response;
}

describe("DeclaredFactsPanel · 一句话立设定", () => {
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
      const body = init?.body ? JSON.parse(String(init.body)) : null;
      if (body?.op === "addFact") {
        return jsonRes({
          ok: true,
          extensions: {
            declaredFacts: [
              { id: "df_1_a", text: "老黄左腿有旧伤", declaredRound: 1 },
              { id: "df_2_b", text: String(body.text), declaredRound: 2 },
            ],
          },
        });
      }
      if (body?.op === "removeFact") {
        return jsonRes({
          ok: true,
          extensions: {
            declaredFacts: [{ id: "df_2_b", text: "城西有一座废弃的钟楼", declaredRound: 1 }],
          },
        });
      }
      return jsonRes({
        ok: true,
        extensions: {
          declaredFacts: [
            { id: "df_1_a", text: "老黄左腿有旧伤", declaredRound: 1 },
            { id: "df_2_b", text: "城西有一座废弃的钟楼", declaredRound: 2 },
          ],
        },
      });
    });
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("无 sessionId 时整块不渲染，也不发请求", () => {
    const { container } = render(<DeclaredFactsPanel sessionId={null} round={1} />);
    expect(container.innerHTML).toBe("");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("读取已立设定：列出原文与条数；空数组显示空态", async () => {
    render(<DeclaredFactsPanel sessionId="s1" round={1} />);
    expect(await screen.findByText("老黄左腿有旧伤")).toBeTruthy();
    expect(screen.getByText("城西有一座废弃的钟楼")).toBeTruthy();
    expect(screen.getByText(/2 条已立/)).toBeTruthy();

    fetchMock.mockImplementationOnce(async () =>
      jsonRes({ ok: true, extensions: { declaredFacts: [] } })
    );
    render(<DeclaredFactsPanel sessionId="s2" round={1} />);
    expect(await screen.findByText(/还没立过设定/)).toBeTruthy();
  });

  it("单字 / 输出标记：本地拦下，不发 POST，原因写在面板上", async () => {
    render(<DeclaredFactsPanel sessionId="s1" round={1} />);
    await screen.findByText("老黄左腿有旧伤");
    const input = screen.getByPlaceholderText(/例：/);

    fireEvent.change(input, { target: { value: "剑" } });
    fireEvent.click(screen.getByRole("button", { name: "立下" }));
    expect(await screen.findByText("声明内容太短，至少 2 个字")).toBeTruthy();
    expect(fetchMock).toHaveBeenCalledTimes(1); // 只有最初那次 GET

    fireEvent.change(input, { target: { value: "====== 设定 ======" } });
    fireEvent.click(screen.getByRole("button", { name: "立下" }));
    expect(await screen.findByText(/声明不能包含输出标记/)).toBeTruthy();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("合法一句：恰好一次 POST addFact，列表多一条、输入框清空", async () => {
    render(<DeclaredFactsPanel sessionId="s1" round={1} />);
    await screen.findByText("老黄左腿有旧伤");
    const input = screen.getByPlaceholderText(/例：/) as HTMLInputElement;
    fireEvent.change(input, { target: { value: "  河神庙的签从来不灵  " } });
    fireEvent.click(screen.getByRole("button", { name: "立下" }));

    await waitFor(() => expect(screen.getByText("河神庙的签从来不灵")).toBeTruthy());
    const postCalls = fetchMock.mock.calls.filter(([, init]) => init?.method === "POST");
    expect(postCalls).toHaveLength(1);
    const sent = JSON.parse(String(postCalls[0][1]!.body));
    expect(sent).toEqual({ sessionId: "s1", op: "addFact", text: "河神庙的签从来不灵" });
    expect(input.value).toBe("");
  });

  it("撤销一条：POST removeFact 带 id，该条从列表消失", async () => {
    render(<DeclaredFactsPanel sessionId="s1" round={1} />);
    await screen.findByText("老黄左腿有旧伤");
    fireEvent.click(screen.getByRole("button", { name: "撤销设定：老黄左腿有旧伤" }));

    await waitFor(() => expect(screen.queryByText("老黄左腿有旧伤")).toBeNull());
    const postCalls = fetchMock.mock.calls.filter(([, init]) => init?.method === "POST");
    expect(postCalls).toHaveLength(1);
    expect(JSON.parse(String(postCalls[0][1]!.body))).toEqual({
      sessionId: "s1",
      op: "removeFact",
      id: "df_1_a",
    });
    expect(screen.getByText("城西有一座废弃的钟楼")).toBeTruthy();
  });

  it("收束后（disabled）：输入与按钮不可用，并说明原因", async () => {
    render(<DeclaredFactsPanel sessionId="s1" round={1} disabled />);
    await screen.findByText("老黄左腿有旧伤");
    expect((screen.getByPlaceholderText(/例：/) as HTMLInputElement).disabled).toBe(true);
    expect((screen.getByRole("button", { name: "立下" }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText(/暂不可改/)).toBeTruthy();
  });
});
