// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { ChatCenter } from "./ChatCenter";
import { BackstageDrawer } from "./WorldFeed";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

function stubRequests() {
  const fetchMock = vi.fn(async (url: string) => ({
    json: async () => url.includes("/feed?") ? {
      ok: true, items: [], contacts: [{ name: "小满" }],
      scenes: [{ id: "s", cast: ["小满", "陌生人"], title: "茶棚", body: "临窗有雨。", turns: [] }],
    } : {
      ok: true,
      sessions: [
        { id: "a", title: "小满", unread: 0, lastText: "旧信" },
        { id: "b", title: "清明", unread: 11, lastText: "新信" },
      ],
    },
  }));
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

const ids = { sessionId: "session", sagaId: "saga" };

describe("传音与幕后各自独立", () => {
  it("传音只读来信，保留会话未读，不渲染幕后或其计数", async () => {
    const requests = stubRequests();
    const chat = render(<ChatCenter {...ids} open initialWith="小满" onClose={vi.fn()} />);
    await waitFor(() => expect(chat.container.querySelector(".zc-dot")?.textContent).toBe("11"));
    expect(chat.queryByText("幕后")).toBeNull();
    expect(chat.queryByTestId("backstage-tab-count")).toBeNull();
    expect(requests.mock.calls.every(([url]) => url.startsWith("/api/game/world/thread"))).toBe(true);
  });

  it("从幕后点另一人，重新打开传音不再请求旧联系人", async () => {
    const requests = stubRequests();
    const chat = render(<ChatCenter {...ids} open initialWith="小满" onClose={vi.fn()} />);
    await chat.findByText("新信");
    chat.rerender(<ChatCenter {...ids} open={false} onClose={vi.fn()} />);
    requests.mockClear();
    chat.rerender(<ChatCenter {...ids} open initialWith="清明" onClose={vi.fn()} />);
    await waitFor(() => expect(requests.mock.calls.some(([url]) => url.endsWith(encodeURIComponent("清明")))).toBe(true));
    expect(requests.mock.calls.filter(([url]) => url.includes("?sessionId=")).map(([url]) => decodeURIComponent(url)))
      .toEqual(["/api/game/world/thread?sessionId=session&with=清明"]);
  });

  it("独立幕后只读场景，从已知联系人进入指定会话，支持遮罩与 Esc 关闭", async () => {
    const requests = stubRequests();
    const close = vi.fn();
    const contact = vi.fn();
    const panel = render(<BackstageDrawer {...ids} onClose={close} onOpenChat={contact} />);
    await panel.findByText("临窗有雨。");
    expect(requests.mock.calls.every(([url]) => url.startsWith("/api/game/world/feed?"))).toBe(true);
    expect(panel.queryByRole("button", { name: "传音给陌生人" })).toBeNull();
    fireEvent.click(panel.getByRole("button", { name: "传音给小满" }));
    expect(contact).toHaveBeenCalledWith("小满");
    expect(close).not.toHaveBeenCalled();
    fireEvent.click(panel.getByRole("button", { name: "收起幕后" }));
    fireEvent.click(panel.getByRole("dialog", { name: "幕后" }).parentElement!);
    fireEvent.keyDown(window, { key: "Escape" });
    expect(close).toHaveBeenCalledTimes(3);
  });
});
