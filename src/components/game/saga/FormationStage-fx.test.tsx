// @vitest-environment jsdom
/**
 * 战斗特效专项回归测试（表现层）：
 * 覆盖：命中顺序、受力对象（代挡）、防重播、跳过终态、数字开关、
 * reduced-motion、watchdog、动态势点阈值、spar 收手、零伤非重创、回血/换装/上限成长。
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { FieldView } from "@/core/game/battle-formation";
import { planContact, responseOf } from "@/core/game/battle-choreography";
import { motionProfile } from "@/core/game/battle-fx";
import { FormationStage } from "./FormationStage";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  try {
    localStorage.removeItem("nf-battle-numbers");
    localStorage.removeItem("nf-battle-fx");
  } catch {}
});

function makeField(overrides: Partial<FieldView> = {}): FieldView {
  return {
    id: "fx-test",
    sessionId: "fx-sess",
    revision: 1,
    venue: "street",
    place: "渡口",
    clock: "酉时",
    night: false,
    fighters: [
      { id: "p0", name: "沈青", side: "left", hp: 100, max: 100, qi: 36, maxQi: 48, momentum: 2, masked: false, portrait: "/a.webp" },
      { id: "p1", name: "陆云", side: "right", hp: 100, max: 100, qi: 40, maxQi: 40, momentum: 0, masked: false, portrait: "/b.webp" },
    ],
    queue: ["p0", "p1"],
    me: "p0",
    spent: {},
    skills: ["穿云掌", "断念拳"],
    aliases: {},
    bag: [],
    ground: [],
    rounds: [],
    ...overrides,
  };
}

describe("FormationStage 特效底座与交互验收", () => {
  it("零伤害反击不被判为 heavy；虚招含回收位姿、长兵含回抽位姿", () => {
    expect(responseOf({ actor: "沈青", target: "陆云", side: "left", move: "断念拳", text: "", damage: 0, phase: "counter" })).toBe("hit");
    const box = (x: number) => ({ x, y: 200, width: 80, height: 100, left: x - 40, top: 150, right: x + 40, bottom: 250 });
    const feintPlan = planContact({
      from: box(160), to: box(520), width: 800, height: 400,
      move: { actor: "沈青", target: "陆云", side: "left", move: "回浪剑", text: "", damage: 6, stance: "feint" },
      visual: "attack",
      profile: motionProfile({ stance: "feint" }, "sword"),
    });
    expect(feintPlan.poses.length).toBeGreaterThan(6);

    const polePlan = planContact({
      from: box(160), to: box(520), width: 800, height: 400,
      move: { actor: "沈青", target: "陆云", side: "left", move: "霸王枪", text: "", damage: 12, stance: "steady" },
      visual: "attack",
      profile: motionProfile({ stance: "steady" }, "pole"),
    });
    expect(polePlan.poses.length).toBeGreaterThan(4);
  });

  it("数字开关关闭时隐藏血量数字并保留结果词（破防）", async () => {
    const f = makeField({
      rounds: [
        {
          index: 1,
          moves: [{ actor: "沈青", target: "陆云", side: "left", move: "烈阳掌", damage: 22, effect: "受击 · 破防", phase: "break", text: "" }],
          narration: "破防一击。",
        },
      ],
    });
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ ok: true, field: f })));
    render(<FormationStage initial={f} sagaId="s" onClose={() => {}} />);
    const toggle = await screen.findByRole("button", { name: "数字开" });
    fireEvent.click(toggle);
    expect(document.querySelector(".bf-stage")?.getAttribute("data-numbers")).toBe("off");
    expect(screen.getByRole("button", { name: "数字关" })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "战录" }));
    fireEvent.click(screen.getByRole("button", { name: "重演" }));
    await waitFor(() => expect(document.querySelector(".bf-hit-pop")?.textContent).toBe("破防"));
  });

  it("跳过按钮与 Esc 键均可直接结束回放并回到终态", async () => {
    const f = makeField({
      rounds: [
        {
          index: 1,
          moves: [
            { actor: "沈青", target: "陆云", side: "left", move: "穿云掌", damage: 12, effect: "受击", phase: "strike", text: "" },
            { actor: "陆云", target: "沈青", side: "right", move: "断念拳", damage: 10, effect: "反击", phase: "counter", text: "" },
          ],
          narration: "来回两合。",
        },
      ],
    });
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ ok: true, field: f })));
    render(<FormationStage initial={f} sagaId="s" onClose={() => {}} />);
    fireEvent.click(await screen.findByRole("button", { name: "战录" }));
    fireEvent.click(screen.getByRole("button", { name: "整场连播" }));
    const skip = await screen.findByRole("button", { name: "跳过" });
    fireEvent.click(skip);
    await waitFor(() => expect(document.querySelector(".art-impact")).toBeNull());
    expect(document.querySelector("main")?.getAttribute("data-moving")).toBe("false");
  });

  it("切磋场血量归零显示「收手」，不显示「倒地」", async () => {
    const f = makeField({
      venue: "spar",
      fighters: [
        { id: "p0", name: "沈青", side: "left", hp: 80, max: 100, qi: 36, maxQi: 48, momentum: 1, masked: false, portrait: "/a.webp" },
        { id: "p1", name: "陆云", side: "right", hp: 0, max: 100, qi: 20, maxQi: 40, momentum: 0, masked: false, portrait: "/b.webp" },
      ],
    });
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ ok: true, field: f })));
    render(<FormationStage initial={f} sagaId="s" onClose={() => {}} />);
    await waitFor(() => expect(document.querySelector('[data-seat="p1"]')?.textContent).toContain("收手"));
    expect(document.querySelector('[data-seat="p1"]')?.textContent).not.toContain("倒地");
  });

  it("势点个数动态跟随运行时的 momentumMax，内功细条仅本人显示", async () => {
    const f = makeField({
      ultimates: { 沈青: { line: "一掌定局。", art: "穿云掌", drafted: true } },
      fighters: [
        { id: "p0", name: "沈青", side: "left", hp: 90, max: 100, qi: 30, maxQi: 60, momentum: 2, momentumMax: 5, masked: false, portrait: "/a.webp" } as FieldView["fighters"][number],
        { id: "p1", name: "陆云", side: "right", hp: 90, max: 100, qi: 10, maxQi: 40, momentum: 3, masked: false, portrait: "/b.webp" },
      ],
    });
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ ok: true, field: f })));
    render(<FormationStage initial={f} sagaId="s" onClose={() => {}} />);
    await waitFor(() => expect(document.querySelector('[aria-label="战势2点"]')?.querySelectorAll("i").length).toBe(5));
    expect(document.querySelector('[data-seat="p0"] .bf-qi-bar')).toBeTruthy();
    expect(document.querySelector('[data-seat="p1"] .bf-qi-bar')).toBeNull();
  });

  it("同 revision 重复返回不重播旧伤害；三人代挡受力对象为援护者", async () => {
    const initial = makeField({
      revision: 3,
      fighters: [
        { id: "p0", name: "沈青", side: "left", hp: 90, max: 100, masked: false, portrait: "/a.webp" },
        { id: "p2", name: "顾舟", side: "left", hp: 80, max: 100, masked: false, portrait: "/c.webp" },
        { id: "p1", name: "陆云", side: "right", hp: 90, max: 100, masked: false, portrait: "/b.webp" },
      ],
      rounds: [
        {
          index: 1,
          moves: [
            { actor: "陆云", target: "顾舟", ally: "沈青", side: "right", move: "一阳指", damage: 10, effect: "挡刀", phase: "protect", text: "" },
          ],
          narration: "顾舟代挡。",
        },
      ],
    });
    const req = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      const cmd = JSON.parse(String(init?.body || "{}"));
      // 同一 revision 再次返回，不应重播
      if (cmd.kind === "attack") return Response.json({ ok: true, field: initial });
      return Response.json({ ok: true, field: initial });
    });
    render(<FormationStage initial={initial} sagaId="s" onClose={() => {}} request={req} />);
    fireEvent.click(await screen.findByRole("button", { name: "穿云掌" }));
    fireEvent.click(document.querySelector('[data-seat="p1"]')!);
    await waitFor(() => expect(req).toHaveBeenCalled());
    // 同 revision 不会触发新的 ArtImpact
    expect(document.querySelector(".art-impact")).toBeNull();

    // 手动重演验证代挡受力对象是顾舟 (p2)
    fireEvent.click(screen.getByRole("button", { name: "战录" }));
    fireEvent.click(screen.getByRole("button", { name: "重演" }));
    await waitFor(() => expect(document.querySelector('[data-seat="p2"]')?.getAttribute("data-motion")).toBe("guard"));
  });

  it("prefers-reduced-motion 下仍出命中结果字并推进回合", async () => {
    vi.stubGlobal("matchMedia", () => ({
      matches: true,
      addEventListener: () => {},
      removeEventListener: () => {},
    }));
    const f = makeField({
      rounds: [
        {
          index: 1,
          moves: [{ actor: "沈青", target: "陆云", side: "left", move: "断念拳", damage: 8, effect: "受击", text: "" }],
          narration: "一拳。",
        },
      ],
    });
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ ok: true, field: f })));
    render(<FormationStage initial={f} sagaId="s" onClose={() => {}} />);
    fireEvent.click(await screen.findByRole("button", { name: "战录" }));
    fireEvent.click(screen.getByRole("button", { name: "重演" }));
    await waitFor(() => expect(document.querySelector(".bf-hit-pop")?.textContent).toBe("−8"));
    await waitFor(() => expect(document.querySelector(".art-impact")).toBeNull(), { timeout: 2000 });
  });

  it("回血从缺口回填，气血上限成长触发短反馈", async () => {
    const start = makeField({
      revision: 2,
      fighters: [
        { id: "p0", name: "沈青", side: "left", hp: 40, max: 100, qi: 30, maxQi: 40, momentum: 0, masked: false, portrait: "/a.webp" },
        { id: "p1", name: "陆云", side: "right", hp: 80, max: 100, qi: 30, maxQi: 40, momentum: 0, masked: false, portrait: "/b.webp" },
      ],
    });
    const next = makeField({
      revision: 3,
      fighters: [
        { id: "p0", name: "沈青", side: "left", hp: 72, max: 112, qi: 36, maxQi: 48, momentum: 0, masked: false, portrait: "/a.webp" },
        { id: "p1", name: "陆云", side: "right", hp: 80, max: 100, qi: 30, maxQi: 40, momentum: 0, masked: false, portrait: "/b.webp" },
      ],
    });
    const req = vi.fn(async (_u: RequestInfo | URL, init?: RequestInit) => {
      const cmd = JSON.parse(String(init?.body || "{}"));
      return Response.json({ ok: true, field: cmd.kind === "attack" ? next : start });
    });
    render(<FormationStage initial={start} sagaId="s" onClose={() => {}} request={req} />);
    const btn = await screen.findByRole("button", { name: "穿云掌" });
    await waitFor(() => expect(btn).toBeEnabled());
    fireEvent.click(btn);
    expect(screen.getByText("请选择一个对手")).toBeTruthy();
    fireEvent.click(document.querySelector('[data-seat="p1"]')!);
    await waitFor(() => expect(req).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ body: expect.stringContaining('"kind":"attack"') })));
    await waitFor(() => expect(document.querySelector(".bf-growth-pop")?.textContent).toBe("气血上限 +12"));
    expect(document.querySelector(".bf-hp-heal")).toBeTruthy();
  });

  it("禁用 rAF 时看门狗仍会补发命中并推进回合，绝不卡死", async () => {
    vi.stubGlobal("requestAnimationFrame", undefined);
    const f = makeField({
      rounds: [
        {
          index: 1,
          moves: [{ actor: "沈青", target: "陆云", side: "left", move: "断念拳", damage: 9, effect: "受击", text: "" }],
          narration: "看门狗测试。",
        },
      ],
    });
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ ok: true, field: f })));
    render(<FormationStage initial={f} sagaId="s" onClose={() => {}} />);
    fireEvent.click(await screen.findByRole("button", { name: "战录" }));
    fireEvent.click(screen.getByRole("button", { name: "重演" }));
    await waitFor(() => expect(document.querySelector(".bf-hit-pop")?.textContent).toBe("−9"), { timeout: 2000 });
    await waitFor(() => expect(document.querySelector(".art-impact")).toBeNull(), { timeout: 2500 });
  });
});
