// @vitest-environment jsdom
/**
 * 阵前舞台 · 战录重演（2027-01-02 三轮）
 * 战录里每条回合可「重演」：按原样重放一击——出动画、出位移，但不动当前血量。
 */
import { afterEach, expect, it, vi } from "vitest";
import { contactDuration, ROUND_GAP_MS } from "@/core/game/battle-choreography";
import { ULTIMATE_TIMING } from "@/core/game/battle-ultimate";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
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
  const seat = document.querySelector('[data-seat="p1"]');
  fireEvent.click(replay);

  // jsdom 里没有 WAAPI，命中回调同步触发 → 被击中的棋子立刻带上位移标记
  await waitFor(() => expect(document.querySelector('[data-seat="p1"]')?.getAttribute("data-motion")).toBe("hit"));
  expect(document.querySelector('[data-seat="p1"]')).toBe(seat);
  // 掉血演出不该发生：血量读数还是满的
  expect(document.querySelector('[data-seat="p1"]')?.textContent).toContain("100/100");
  expect(document.querySelector('[data-seat="p1"]')?.getAttribute("data-hp-hit")).toBeNull();
});

it("整场连播：从第一回合一路演到第二回合，跨回合依次播放", async () => {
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

it("战录跳镜、回看和退出不会发送战斗指令或改血量", async () => {
  const f = field();
  const first = f.rounds[0];
  f.rounds.push({ ...first, index: 2, moves: [] }, {
    ...first, index: 3, moves: [{ ...first.moves[0], actor: "陆云", target: "沈青", effect: "擦中", damage: 4 }],
  });
  const request = vi.fn(async () => Response.json({ field: f }));
  vi.stubGlobal("fetch", request);
  render(<FormationStage initial={f} sagaId="s" onClose={() => {}} />);
  await waitFor(() => expect(screen.getByRole("button", { name: "收起" })).toBeEnabled());
  fireEvent.click(screen.getByRole("button", { name: "战录" }));
  const calls = request.mock.calls.length;
  fireEvent.click(screen.getByText("整场连播"));
  const slider = screen.getByRole("slider", { name: "战录逐镜" });
  expect(slider).toHaveAttribute("max", "2");
  fireEvent.change(slider, { target: { value: "2" } });
  expect(slider).toHaveAttribute("aria-valuetext", expect.stringContaining("第3回合"));
  expect(document.querySelector('[data-seat="p0"]')).toHaveAttribute("data-motion", "graze");
  fireEvent.change(slider, { target: { value: "1" } });
  expect(document.querySelector('[data-seat="p1"]')).toHaveAttribute("data-motion", "hit");
  fireEvent.click(screen.getByText("结束回放"));
  expect(document.querySelector(".art-impact")).toBeNull();
  expect(document.querySelector(".bf-hit-pop")).toBeNull();
  expect(document.querySelector('[data-seat="p0"]')).toHaveTextContent("100/100");
  expect(request).toHaveBeenCalledTimes(calls);
});

it("切屏期间不出手，上一镜回位后跨回合留出完整停顿", async () => {
  const f = field();
  const first = f.rounds[0];
  const strike = first.moves[0];
  first.moves[0] = { ...strike, ultimate: true, phase: "break", effect: "破防" };
  f.rounds.push({ ...first, index: 2, moves: [{ ...strike, actor: "陆云", target: "沈青" }] });
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({ field: f })));
  render(<FormationStage initial={f} sagaId="s" onClose={() => {}} />);
  await waitFor(() => expect(screen.getByRole("button", { name: "收起" })).toBeEnabled());
  fireEvent.click(screen.getByRole("button", { name: "战录" }));
  vi.useFakeTimers();
  try {
    fireEvent.click(screen.getByText("整场连播"));
    expect(document.querySelector(".bf-ult-reply")).toHaveAttribute("data-response", "break");
    expect(document.querySelector(".bf-ult-reply")).toHaveTextContent("陆云");
    const advance = (ms: number) => act(() => { vi.advanceTimersByTime(ms); });
    advance(ULTIMATE_TIMING.cutinMs - 1);
    expect(document.querySelector(".art-impact")).toBeNull();
    advance(1);
    expect(document.querySelector(".bf-ult")).toBeNull();
    expect(document.querySelector(".art-impact")).toHaveAttribute("data-phase", "break");
    advance(contactDuration(first.moves[0]));
    advance(ROUND_GAP_MS - 1);
    expect(screen.getByRole("slider")).toHaveValue("1");
    advance(1);
    expect(screen.getByRole("slider")).toHaveValue("2");
    expect(document.querySelector('[data-seat="p0"]')).toHaveAttribute("data-motion", "hit");
  } finally {
    vi.useRealTimers();
  }
});
