// @vitest-environment jsdom
import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { GameAssistantPanel } from "./GameAssistantPanel";

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  localStorage.clear();
});

it("统计跟随后台调用更新，助手的本地小计不重复累加，收起后暂停", async () => {
  vi.useFakeTimers();
  localStorage.setItem("game_assistant_usage_book", JSON.stringify({ total: 7, calls: 1 }));
  let total = 320;
  const fetchUsage = vi.fn(async () => Response.json({
    total, today: 20, prompt: 200, completion: 120, calls: 6, unreported: 1,
  }));
  vi.stubGlobal("fetch", fetchUsage);
  const panel = (open: boolean) => <GameAssistantPanel open={open} sagaId="book" onClose={() => {}} />;
  const { rerender } = render(panel(false));
  expect(fetchUsage).not.toHaveBeenCalled();
  await act(async () => { rerender(panel(true)); });
  fireEvent.click(screen.getByRole("button", { name: /统计.*320/ }));
  expect(screen.getByText("320")).toBeInTheDocument();
  expect(screen.getByText(/本书助手.*7/)).toBeInTheDocument();
  total = 510;
  await act(async () => { await vi.advanceTimersByTimeAsync(2200); });
  expect(screen.getByText("510")).toBeInTheDocument();
  rerender(panel(false));
  const count = fetchUsage.mock.calls.length;
  await act(async () => { await vi.advanceTimersByTimeAsync(3000); });
  expect(fetchUsage).toHaveBeenCalledTimes(count);
});
