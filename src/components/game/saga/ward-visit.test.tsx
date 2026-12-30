// @vitest-environment jsdom
import { expect, it, vi, afterEach } from "vitest";
import { render, cleanup } from "@testing-library/react";
import {visitView} from "@/core/game/town-visit";
import { TownSandbox } from "./TownSandbox";
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
it("重新打开仍取存档时辰，夜间显示全名按钮", async () => {
  const visit = {
    ...visitView({clock:{day:4,period:5,clockVersion:2}},"我",{}),
    clock: { day: 4, period: 5, clockVersion: 2 },
    time: "第四日 · 夜",
    place: "集市",
    doors: [],
    zones: [],
    people: [],
    sleeping: [],
    choices: [],
    goal: { label: "接单" },
  };
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => ({
      ok: true,
      json: async () => ({
        ok: true,
        visit,
        cards: [],
        capsules: [],
        wallet: { amount: 0 },
        attitude: {},
      }),
    })),
  );
  for (let i = 0; i < 2; i++) {
    const screen = render(
      <TownSandbox sessionId="preview" onClose={() => {}} />,
    );
    await screen.findByText("第四日 · 夜", { selector: '[data-testid="town-clock"]' });
    expect(document.querySelector(".ts-bg-img")?.getAttribute("src")).toBe(
      "/weaver/ward/129.webp",
    );
    expect(
      document.querySelector('[data-venue="courtyard"]')?.textContent,
    ).toBe("庭院");
    expect(document.querySelectorAll(".fv-nav [data-venue]")).toHaveLength(14);
    expect(document.querySelector('[data-venue="palace"]')?.textContent).toBe("皇城");
    expect(document.querySelector('[data-night="observe"]')?.textContent).toContain("观察");
    screen.unmount();
  }
});
