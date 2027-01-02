// @vitest-environment jsdom
/**
 * 阵前舞台 · 战录重演（2027-01-02 三轮）
 * 战录里每条回合可「重演」：按原样重放一击——出动画、出位移，但不动当前血量。
 */
import { afterEach, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { FieldView } from "@/core/game/battle-formation";
import { FormationStage } from "./FormationStage";

afterEach(() => vi.unstubAllGlobals());

function field(): FieldView {
  return {
    id: "battle", sessionId: "session", revision: 4, venue: "arena", place: "擂台", clock: "早", night: false,
    fighters: ["沈青", "陆云"].map((name, i) => ({
      name, id: "p" + i, hp: 100, max: 100, masked: false, side: i ? "right" : "left", portrait: "/portrait.webp",
    })),
    queue: ["p0"], me: "p0",
    spent: {}, skills: ["穿云掌"], aliases: {}, bag: [], ground: [],
    rounds: [
      {
        index: 1,
        moves: [
          {
            actor: "沈青", target: "陆云", side: "left", move: "穿云掌",
            damage: 12, effect: "受击", phase: "strike", text: "沈青一掌拍在陆云肩头。",
          },
        ],
        narration: "沈青一步踏前，穿云掌拍在陆云肩头。",
      },
    ],
  };
}

it("战录里点重演：重放一击的位移，但当前血量一分不动", async () => {
  const f = field();
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({ ok: true, field: f })));
  render(<FormationStage initial={f} sagaId="s" onClose={() => {}} />);
  await waitFor(() => expect(screen.getByRole("button", { name: "收起" })).toBeEnabled());

  fireEvent.click(screen.getByRole("button", { name: "战录" }));
  const replay = screen.getByRole("button", { name: "重演" });
  expect(replay).toBeEnabled();
  fireEvent.click(replay);

  // jsdom 里没有 WAAPI，命中回调同步触发 → 被击中的棋子立刻带上位移标记
  await waitFor(() => expect(document.querySelector('[data-seat="p1"]')?.getAttribute("data-motion")).toBe("hit"));
  // 掉血演出不该发生：血量读数还是满的
  expect(document.querySelector('[data-seat="p1"]')?.textContent).toContain("100/100");
  expect(document.querySelector('[data-seat="p1"]')?.getAttribute("data-hp-hit")).toBeNull();
});

it("整场连播：从第一回合一路演到第二回合，跨回合不断拍", async () => {
  const f = field();
  f.rounds = [
    {
      index: 1,
      moves: [
        {
          actor: "沈青", target: "陆云", side: "left", move: "穿云掌",
          damage: 12, effect: "受击", phase: "strike", text: "沈青一掌拍在陆云肩头。",
        },
      ],
      narration: "第一回合：沈青先手。",
    },
    {
      index: 2,
      moves: [
        {
          actor: "陆云", target: "沈青", side: "right", move: "断山刀",
          damage: 20, effect: "受击", phase: "strike", text: "陆云一刀劈向沈青。",
        },
      ],
      narration: "第二回合：陆云还手。",
    },
  ];
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({ ok: true, field: f })));
  render(<FormationStage initial={f} sagaId="s" onClose={() => {}} />);
  await waitFor(() => expect(screen.getByRole("button", { name: "收起" })).toBeEnabled());

  fireEvent.click(screen.getByRole("button", { name: "战录" }));
  const all = screen.getByRole("button", { name: "整场连播" });
  expect(all).toBeEnabled();
  fireEvent.click(all);

  // 第一拍来自第一回合：陆云挨打
  await waitFor(() =>
    expect(document.querySelector('[data-seat="p1"]')?.getAttribute("data-motion")).toBe("hit"),
  );
  // 连播继续走到第二回合：沈青挨打（单回合重演到不了这里）
  await waitFor(
    () => expect(document.querySelector('[data-seat="p0"]')?.getAttribute("data-motion")).toBe("hit"),
    { timeout: 4000 },
  );
  // 连播同样只放演出，一分血都不动
  expect(document.querySelector('[data-seat="p0"]')?.textContent).toContain("100/100");
  expect(document.querySelector('[data-seat="p1"]')?.textContent).toContain("100/100");
}, 8000);

it("没有可演招式的回合 / 特效关掉时，重演钮是禁用的", async () => {
  const f = { ...field(), rounds: [{ index: 1, moves: [], narration: "只有旁白。" }] };
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({ ok: true, field: f })));
  render(<FormationStage initial={f} sagaId="s" onClose={() => {}} />);
  await waitFor(() => expect(screen.getByRole("button", { name: "收起" })).toBeEnabled());
  fireEvent.click(screen.getByRole("button", { name: "战录" }));
  expect(screen.getByRole("button", { name: "重演" })).toBeDisabled();
});
