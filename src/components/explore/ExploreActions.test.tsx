// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { ExploreActions } from "./ExploreActions";
import { gameAudio } from "@/components/game/saga/game-audio";

vi.mock("@/components/game/saga/game-audio", () => ({
  gameAudio: { playSfx: vi.fn(), getSfxMuted: () => false, getSfxVolume: () => 0.4 },
}));
afterEach(() => { cleanup(); localStorage.clear(); vi.clearAllMocks(); });
const a = { id: "a", title: "夜雾", content: "夜晚起雾" };
const b = { ...a, id: "b", title: "前史" };

it("恢复不响，批量收卡、更新、达成条件分别反馈，删除不响", () => {
  const view = (items: typeof a[], ready = false) => <ExploreActions items={items} ready={ready} onOpen={vi.fn()} />;
  const { rerender } = render(view([]));
  rerender(view([a]));
  expect(gameAudio.playSfx).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("自己写"));
  rerender(view([a, b, { ...a, id: "c" }]));
  expect(screen.getByRole("status").textContent).toContain("2 条");
  rerender(view([a, { ...b, title: "更新" }]));
  expect(screen.getByRole("status").textContent).toContain("已更新");
  rerender(view([a, b, { ...a, id: "d" }], true));
  rerender(view([a]));
  expect(vi.mocked(gameAudio.playSfx).mock.calls).toEqual([["story"], ["story"], ["seal"]]);
});
it("流式回复结束一次提示，静音仍有文字，重新进入保留偏好", () => {
  const props = { items: [], onOpen: vi.fn() };
  const { rerender, unmount } = render(<ExploreActions {...props} streaming />);
  rerender(<ExploreActions {...props} candidateCount={3} />);
  expect(screen.getByRole("status").textContent).toContain("3 张");
  fireEvent.click(screen.getByText("音效开"));
  rerender(<ExploreActions {...props} items={[a]} />);
  expect(screen.getByRole("status").textContent).toContain("夜雾");
  expect(gameAudio.playSfx).toHaveBeenCalledTimes(1);
  unmount();
  render(<ExploreActions {...props} />);
  expect(screen.getByText("音效关")).toBeTruthy();
});
