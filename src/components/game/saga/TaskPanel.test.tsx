// @vitest-environment jsdom
import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { TaskPanel } from "./TaskPanel";

vi.mock("./RoleCard", () => ({
  RoleCardIndex: ({ card }: { card: { name: string } }) => <span>{card.name}</span>,
  RoleCardPortrait: () => null,
  roleCardToSheetData: () => ({}),
}));

const offer = { id: "a", kind: "bounty", title: "寻书", giver: "书商", giverTitle: "掌柜",
  location: "旧巷", summary: "找回遗失的书", basePay: 40, currentPay: 55, info: [], state: "negotiating" };
const view = { ok: true, wallet: { currency: "文", amount: 70 }, offers: [offer], day: 1,
  negotiations: { a: { currentPay: 55, messages: [], revealed: [] } }, history: [], active: [], refreshLeft: 0 };
const reply = (data: unknown) => ({ json: async () => data });
afterEach(() => { vi.unstubAllGlobals(); });

describe("悬赏榜", () => {
  it("恢复洽谈只读旧报价，不误判为已接，也不重复发起洽谈", async () => {
    const fetcher = vi.fn().mockResolvedValue(reply(view));
    vi.stubGlobal("fetch", fetcher);
    render(<TaskPanel sessionId="game" initialTaskId="a" />);
    expect(await screen.findByText("就按 55 文 接下")).toBeEnabled();
    expect(screen.queryByText(/已经在手上/)).toBeNull();
    fireEvent.click(screen.getByText("还个价"));
    fireEvent.keyDown(screen.getByRole("textbox"), { key: "Enter", isComposing: true });
    expect(fetcher).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByText("返回榜单"));
    expect(screen.getByText("本轮已用完")).toBeDisabled();
    expect(screen.getByText("接着谈")).toHaveFocus();
  });
  it("同一时间只接一份，取消弃单不发写请求", async () => {
    const fetcher = vi.fn().mockResolvedValue(reply({ ...view,
      active: [{ ...offer, id: "b", stage: "accepted", details: [], pay: 50, currency: "文" }] }));
    vi.stubGlobal("fetch", fetcher);
    render(<TaskPanel sessionId="game" />);
    fireEvent.click(await screen.findByText("弃单"));
    fireEvent.click(screen.getByText("继续履约"));
    fireEvent.click(screen.getByText("接着谈"));
    expect(screen.getByText("就按 55 文 接下")).toBeDisabled();
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
  it("取榜失败能重试，洽谈失败能回榜重选", async () => {
    const fetcher = vi.fn().mockRejectedValueOnce(Error("离线"))
      .mockResolvedValueOnce(reply({ ...view, offers: [{ ...offer, state: "open" }], negotiations: {} }))
      .mockResolvedValueOnce(reply({ ok: false, error: "告示已更新" }));
    vi.stubGlobal("fetch", fetcher);
    render(<TaskPanel sessionId="game" />);
    fireEvent.click(await screen.findByText("重新揭榜"));
    fireEvent.click(await screen.findByText("去洽谈"));
    expect(await screen.findByRole("alert")).toHaveTextContent("告示已更新");
    expect(screen.getByText("去洽谈")).toBeEnabled();
    expect(screen.queryByText(/正在等/)).toBeNull();
  });
});
