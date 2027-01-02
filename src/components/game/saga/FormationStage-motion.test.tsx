// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { readFileSync } from "node:fs";
import path from "node:path";
import type { FieldView } from "@/core/game/battle-formation";
import { contactDuration, HIT_FRAME } from "@/core/game/battle-choreography";
import { FormationStage } from "./FormationStage";
import { ArtImpact } from "./ArtImpact";

const animate = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "animate");
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  if (animate) Object.defineProperty(HTMLElement.prototype, "animate", animate);
  else Reflect.deleteProperty(HTMLElement.prototype, "animate");
  localStorage.clear();
});

describe("独立特效开关与解除 prefers-reduced-motion 屏蔽", () => {
  it("CSS 不再用 prefers-reduced-motion 隐藏或锁死 .bf-stage[data-fx='on']", () => {
    const globals = readFileSync(path.resolve("src/app/globals.css"), "utf8");
    const artCss = readFileSync(path.resolve("src/components/game/saga/art-impact.css"), "utf8");
    const formCss = readFileSync(path.resolve("src/components/game/saga/formation.css"), "utf8");
    expect(globals).toContain(':not(.bf-stage[data-fx="on"])');
    expect(artCss).not.toContain("prefers-reduced-motion");
    expect(artCss).toContain('.bf-stage[data-fx="off"] .art-impact{display:none}');
    expect(formCss).not.toContain("prefers-reduced-motion");
    expect(formCss).toContain('.bf-stage[data-fx="off"] *');
  });

  it("系统 reduced-motion 为 true 时，fx=true 仍执行动画，fx=false 才跳过", () => {
    vi.stubGlobal("matchMedia", vi.fn().mockReturnValue({ matches: true }));
    const animateSpy = vi.fn(() => ({ cancel: vi.fn() }));
    Object.defineProperty(HTMLElement.prototype, "animate", {
      value: animateSpy,
      configurable: true,
      writable: true,
    });
    const field: FieldView = {
      id: "b1",
      sessionId: "s1",
      revision: 1,
      venue: "spar",
      place: "渡口",
      clock: "早",
      night: false,
      fighters: [
        { id: "p0", name: "沈青", side: "left", hp: 100, max: 100, masked: false, portrait: "/a.png" },
        { id: "p1", name: "陆云", side: "right", hp: 80, max: 100, masked: false, portrait: "/b.png" },
      ],
      queue: ["p0", "p1"],
      me: "p0",
      spent: {},
      skills: ["穿云掌"],
      aliases: {},
      bag: [],
      ground: [],
      rounds: [],
    };
    const move = { actor: "沈青", target: "陆云", side: "left" as const, move: "穿云掌", text: "打中", damage: 20, effect: "受击" };
    const { rerender } = render(
      <div className="bf-stage" data-fx="on">
        <main>
          <button className="bf-piece" data-seat="p0" />
          <button className="bf-piece" data-seat="p1" />
          <ArtImpact
            field={field}
            contact={{ id: "1-0", move, revision: 1, stepIndex: 0, totalSteps: 1, sound: false, fx: true, art: "穿云掌", visual: "attack", duration: 700 }}
          />
        </main>
      </div>,
    );
    expect(animateSpy).toHaveBeenCalled();

    animateSpy.mockClear();
    rerender(
      <div className="bf-stage" data-fx="off">
        <main>
          <button className="bf-piece" data-seat="p0" />
          <button className="bf-piece" data-seat="p1" />
          <ArtImpact
            field={field}
            contact={{ id: "1-1", move, revision: 1, stepIndex: 1, totalSteps: 1, sound: false, fx: false, art: "穿云掌", visual: "attack", duration: 700 }}
          />
        </main>
      </div>,
    );
    expect(animateSpy).not.toHaveBeenCalled();
  });

  it.each([false,true])("最后一击和反击结束才通知结算，关特效也只通知一次 · 关闭=%s", async (skip) => {
    const field: FieldView = {
      id: "battle",
      sessionId: "session",
      revision: 4,
      venue: "street",
      place: "渡口",
      clock: "早",
      night: false,
      fighters: [
        { name: "沈青", id: "p0", hp: 100, max: 100, masked: false, side: "left", portrait: "/a.png" },
        { name: "陆云", id: "p1", hp: 100, max: 100, masked: false, side: "right", portrait: "/b.png" },
      ],
      queue: ["p0", "p1"],
      me: "p0",
      spent: {},
      skills: ["穿云掌"],
      aliases: {},
      bag: [],
      ground: [],
      rounds: [],
    };
    const nextField: FieldView = {
      ...field,
      revision: 5,
      result: "比试结束",
      fighters: [
        { ...field.fighters[0], hp: 82 },
        { ...field.fighters[1], hp: 78 },
      ],
      rounds: [
        {
          index: 1,
          narration: "双方对轰。",
          moves: [
            { actor: "沈青", target: "陆云", side: "left", move: "穿云掌", text: "命中", damage: 22, effect: "受击", phase: "strike" },
            { actor: "陆云", target: "沈青", side: "right", move: "断念拳", text: "反击", damage: 18, effect: "反击", phase: "counter" },
          ],
        },
      ],
    };
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url, init) => {
        const cmd = JSON.parse(init.body);
        // 伪时钟只负责交手动画，避免 Response 流的调度与渲染计时互相竞争。
        return {ok:true, json: async () => ({ field: cmd.kind === "read" ? field : nextField })};
      }),
    );
    const settled=vi.fn();
    render(<FormationStage initial={field} sagaId="s" onClose={() => {}} onChange={settled} />);
    const stage = await screen.findByRole("dialog");
    expect(stage.getAttribute("data-fx")).toBe("on");
    const fxBtn = screen.getByRole("button", { name: "特效开" });
    expect(fxBtn.getAttribute("aria-pressed")).toBe("true");

    // 等初始 read 完成再选招，加载中的点击会被禁用按钮丢弃。
    await waitFor(() => expect(screen.getByRole("button", { name: "收起" })).toBeEnabled());
    fireEvent.click(screen.getByRole("button", { name: "重击" }));
    fireEvent.click(screen.getByRole("button", { name: "穿云掌" }));
    expect(document.querySelector('[data-seat="p1"]')).toHaveAttribute("data-aim", "true");
    vi.useFakeTimers();
    await act(async () => {
      fireEvent.click(document.querySelector('[data-seat="p1"]')!);
    });
    const phase = () => document.querySelector(".art-impact")?.getAttribute("data-phase");
    expect(phase()).toBe("strike");
    expect(settled).not.toHaveBeenCalled();
    const advance = (ms: number) => act(() => { vi.advanceTimersByTime(ms); });
    advance(contactDuration(nextField.rounds[0].moves[0]) - 1);
    expect(phase()).toBe("strike");
    advance(1);
    advance(50);
    expect(phase()).toBe("counter");

    expect(settled).not.toHaveBeenCalled();
    if (!skip) {
      advance(contactDuration(nextField.rounds[0].moves[1]));
      advance(50);
      expect(settled).toHaveBeenCalledTimes(1);
    }
    fireEvent.click(fxBtn);
    expect(settled).toHaveBeenCalledTimes(1);
    expect(document.querySelector(".art-impact")).toBeNull();
    expect(stage.getAttribute("data-fx")).toBe("off");
    expect(screen.getByRole("button", { name: "特效关" }).getAttribute("aria-pressed")).toBe("false");
  });
});

describe("飞行中不提前掉血 + 命中顿挫瞬间减血与实体大跳字 UI", () => {
  it("单段招式飞行中目标血量保持旧值，命中时刻（44%）立刻扣减并弹出 .bf-hit-pop", async () => {
    vi.useFakeTimers();
    const animateSpy = vi.fn(() => ({ cancel: vi.fn() }));
    Object.defineProperty(HTMLElement.prototype, "animate", {
      value: animateSpy,
      configurable: true,
      writable: true,
    });
    const field: FieldView = {
      id: "battle-hitstop",
      sessionId: "sess",
      revision: 1,
      venue: "arena",
      place: "地下擂台",
      clock: "晚",
      night: true,
      fighters: [
        { id: "p0", name: "沈青", hp: 100, max: 100, masked: false, side: "left", portrait: "/a.png" },
        { id: "p1", name: "陆云", hp: 100, max: 100, masked: false, side: "right", portrait: "/b.png" },
        { id: "p2", name: "燕五", hp: 100, max: 100, masked: false, side: "right", portrait: "/c.png" },
        { id: "p3", name: "黄药师", hp: 100, max: 100, masked: false, side: "right", portrait: "/d.png" },
      ],
      queue: ["p0", "p1", "p2", "p3"],
      me: "p0",
      spent: {},
      skills: ["小李飞刀"],
      aliases: {},
      bag: [],
      ground: [],
      rounds: [],
    };
    const nextField: FieldView = {
      ...field,
      revision: 2,
      fighters: [
        field.fighters[0],
        { ...field.fighters[1], hp: 62 },
        field.fighters[2],
        field.fighters[3],
      ],
      rounds: [
        {
          index: 1,
          narration: "飞刀破空直取陆云。",
          moves: [
            {
              actor: "沈青",
              target: "陆云",
              side: "left",
              move: "小李飞刀",
              text: "破防命中",
              damage: 38,
              effect: "破防",
              phase: "break",
            },
          ],
        },
      ],
    };
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url, init) => {
        const cmd = JSON.parse(init.body);
        return Response.json({ field: cmd.kind === "read" ? field : nextField });
      }),
    );

    render(<FormationStage initial={field} sagaId="s" onClose={() => {}} />);
    // 等待 portal 显示
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    const enemySeat = document.querySelector<HTMLButtonElement>('[data-seat="p1"]')!;
    expect(enemySeat.textContent).toContain("100/100");

    // 选招并点击敌人发起单段破防攻击
    fireEvent.click(screen.getByRole("button", { name: "小李飞刀" }));
    await act(async () => {
      fireEvent.click(enemySeat);
      await Promise.resolve();
      await Promise.resolve();
    });

    // 把时间精确推进至命中前 1ms，目标仍须满血。
    const hitAt = Math.round(contactDuration(nextField.rounds[0].moves[0]) * HIT_FRAME);
    act(() => { vi.advanceTimersByTime(hitAt - 1); });
    expect(enemySeat.textContent).toContain("100/100");
    expect(document.querySelector(".bf-hit-pop")).toBeNull();

    act(() => { vi.advanceTimersByTime(1); });
    expect(document.querySelector('[data-seat="p1"]')).toBe(enemySeat);
    expect(enemySeat.textContent).toContain("62/100");
    const pop = document.querySelector(".bf-hit-pop");
    expect(pop).toBeTruthy();
    expect(pop?.textContent).toContain("破防");
    expect(pop?.textContent).toContain("38");
    expect(animateSpy).toHaveBeenCalled();
  });
});
