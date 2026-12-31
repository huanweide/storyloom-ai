// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { readFileSync } from "node:fs";
import path from "node:path";
import { begin, resolveExchange, step, type Context } from "./battle-exchange";
import { stances, type FieldView } from "./battle-formation";
import { impactOf } from "./study-loadout";
import { FormationStage } from "@/components/game/saga/FormationStage";
import { ArtImpact } from "@/components/game/saga/ArtImpact";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  localStorage.clear();
});

function sampleCtx(): Context {
  return {
    me: "沈青",
    sheets: {
      沈青: { speed: 20, abilities: ["穿云掌", "回浪剑", "凌波微步"], place: "市集" },
      陆云: { speed: 12, abilities: ["断念拳", "飞花剑谱"], place: "市集" },
      韩七: { speed: 18, abilities: ["穿云掌"], place: "市集" },
    },
    items: [
      { name: "青锋剑", owner: "主角", quantity: 1, equipped: true },
    ],
    ext: { places: { current: "市集" }, partyMembers: ["韩七"] },
    sagaId: "s-feel",
    sessionId: "sess-feel",
    round: 1,
  };
}

describe("战斗博弈三角与多段连演内核", () => {
  it("虚招破守势：撕开防御、高额穿透并令目标露破绽", () => {
    const c = sampleCtx();
    let b = begin(c, { left: ["沈青"], right: ["陆云"], mode: "spar" });
    b = step(c, b, { kind: "attack", target: "p1", skill: "穿云掌", stance: "steady", battleId: b.id, revision: b.revision });
    b.fighters[1].guard = true;
    const steadyDef = step(c, b, { kind: "advance", battleId: b.id, revision: b.revision });

    // 重新构造对比：守势下虚招破防 vs 稳打招架
    const c1 = sampleCtx();
    const b1 = begin(c1, { left: ["沈青"], right: ["陆云"], mode: "spar" });
    b1.fighters[1].guard = true;
    const rSteady = step(c1, b1, { kind: "attack", target: "p1", skill: "穿云掌", stance: "steady", battleId: b1.id, revision: b1.revision });

    const c2 = sampleCtx();
    const b2 = begin(c2, { left: ["沈青"], right: ["陆云"], mode: "spar" });
    b2.fighters[1].guard = true;
    const rFeint = step(c2, b2, { kind: "attack", target: "p1", skill: "穿云掌", stance: "feint", battleId: b2.id, revision: b2.revision });

    const mSteady = rSteady.rounds.at(-1)!.moves[0];
    const mFeint = rFeint.rounds.at(-1)!.moves[0];
    expect(mSteady.effect).toContain("招架");
    expect(mFeint.effect).toContain("破防");
    expect(mFeint.phase).toBe("break");
    expect(mFeint.damage!).toBeGreaterThan(mSteady.damage!);
    expect(rFeint.fighters[1].exposed).toBe(1);
    expect(impactOf(mFeint)).toBe("hit");
    expect(steadyDef.revision).toBeGreaterThan(0);
  });

  it("重击撞招架：卸力反制，攻方露破绽并生成独立反击段", async () => {
    const c = sampleCtx();
    const b = begin(c, { left: ["沈青"], right: ["陆云"], mode: "spar" });
    const next = await resolveExchange(
      c,
      b,
      { kind: "attack", target: "p1", skill: "穿云掌", stance: "heavy", battleId: b.id, revision: b.revision },
      async () => JSON.stringify({ action: "block", words: "先卸你这股猛劲！" }),
    );
    const moves = next.rounds.at(-1)!.moves;
    expect(moves.length).toBeGreaterThanOrEqual(2);
    expect(moves[0].effect).toContain("招架");
    expect(moves[0].actor).toBe("沈青");
    expect(moves[1]).toMatchObject({ actor: "陆云", target: "沈青", phase: "counter", effect: "反击" });
    expect(moves[1].damage).toBeGreaterThan(0);
    expect(next.fighters[0].hp).toBeLessThan(next.fighters[0].max);
    expect(next.fighters[0].exposed).toBe(1);
  });

  it("对轰产生独立反击动作：moves[0] 保持主攻，moves[1] 为反击", async () => {
    const c = sampleCtx();
    const b = begin(c, { left: ["沈青"], right: ["陆云"], mode: "spar" });
    const next = await resolveExchange(
      c,
      b,
      { kind: "attack", target: "p1", skill: "穿云掌", stance: "steady", battleId: b.id, revision: b.revision },
      async () => JSON.stringify({ action: "counter", move: "断念拳", words: "来得好！" }),
    );
    const moves = next.rounds.at(-1)!.moves;
    expect(moves).toHaveLength(2);
    expect(moves[0]).toMatchObject({ actor: "沈青", target: "陆云", move: "穿云掌" });
    expect(moves[1]).toMatchObject({ actor: "陆云", target: "沈青", move: "断念拳", phase: "counter", effect: "反击" });
  });

  it("重击压制对轰 vs 虚招被对轰截击", async () => {
    const run = async (stance: "heavy" | "feint") => {
      const c = sampleCtx();
      const b = begin(c, { left: ["沈青"], right: ["陆云"], mode: "spar" });
      return resolveExchange(
        c,
        b,
        { kind: "attack", target: "p1", skill: "穿云掌", stance, battleId: b.id, revision: b.revision },
        async () => JSON.stringify({ action: "counter", move: "断念拳" }),
      );
    };
    const heavyRes = await run("heavy");
    const feintRes = await run("feint");
    const hMoves = heavyRes.rounds.at(-1)!.moves;
    const fMoves = feintRes.rounds.at(-1)!.moves;
    expect(hMoves[0].damage!).toBeGreaterThan(fMoves[0].damage!);
    expect(fMoves[1].damage!).toBeGreaterThan(hMoves[1].damage!);
    expect(feintRes.fighters[0].exposed).toBe(1);
  });

  it("势满或命中破绽触发乘势追击 combo 段", async () => {
    const c = sampleCtx();
    const b = begin(c, { left: ["沈青"], right: ["陆云"], mode: "spar" });
    b.fighters[0].momentum = 2;
    const next = await resolveExchange(
      c,
      b,
      { kind: "attack", target: "p1", skill: "穿云掌", stance: "steady", battleId: b.id, revision: b.revision },
      async () => JSON.stringify({ action: "pass" }),
    );
    const moves = next.rounds.at(-1)!.moves;
    expect(moves.length).toBeGreaterThanOrEqual(2);
    expect(moves[1]).toMatchObject({ actor: "沈青", target: "陆云", phase: "combo", effect: "追击" });
    expect(moves[1].damage).toBeGreaterThan(0);
  });

  it("挡刀 protect 记录 phase=protect 与被护同伴 ally", async () => {
    const c = sampleCtx();
    const b = begin(c, { left: ["沈青", "韩七"], right: ["陆云"], mode: "spar" });
    b.queue = ["p2", "p0", "p1"];
    const pending = await resolveExchange(
      c,
      b,
      { kind: "advance", battleId: b.id, revision: b.revision },
      async () => JSON.stringify({ action: "attack", target: "p1", move: "断念拳", stance: "heavy" }),
    );
    expect(pending.pending?.stance).toBe("heavy");
    const next = step(c, pending, { kind: "respond", choice: "protect", battleId: b.id, revision: pending.revision });
    const m = next.rounds.at(-1)!.moves[0];
    expect(m.phase).toBe("protect");
    expect(m.ally).toBe("韩七");
    expect(m.target).toBe("沈青");
  });

  it("反震特性触发独立 recoil 段", async () => {
    const c = sampleCtx();
    c.sheets.陆云.sectArts = { 护体硬功: [{ kind: "反震", power: 2 }] };
    c.sheets.陆云.abilities = ["护体硬功", "断念拳"];
    const b = begin(c, { left: ["沈青"], right: ["陆云"], mode: "spar" });
    const next = await resolveExchange(
      c,
      b,
      { kind: "attack", target: "p1", skill: "穿云掌", stance: "steady", battleId: b.id, revision: b.revision },
      async () => JSON.stringify({ action: "pass" }),
    );
    const recoil = next.rounds.at(-1)!.moves.find((m) => m.phase === "recoil");
    expect(recoil).toMatchObject({ actor: "陆云", target: "沈青", effect: "反震" });
    expect(recoil!.damage).toBeGreaterThan(0);
  });

  it("stances 词表提供极简短词", () => {
    expect(stances.heavy.cue).toBe("来势沉猛");
    expect(stances.feint.cue).toBe("虚实难测");
    expect(stances.steady.cue).toBe("直逼中门");
  });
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

  it("FormationStage 默认特效开，可切换，并逐段播放攻+反击两条动作", async () => {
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
        return Response.json({ field: cmd.kind === "read" ? field : nextField });
      }),
    );
    render(<FormationStage initial={field} sagaId="s" onClose={() => {}} />);
    const stage = await screen.findByRole("dialog");
    expect(stage.getAttribute("data-fx")).toBe("on");
    const fxBtn = screen.getByRole("button", { name: "特效开" });
    expect(fxBtn.getAttribute("aria-pressed")).toBe("true");

    fireEvent.click(screen.getByRole("button", { name: "重击" }));
    fireEvent.click(screen.getByRole("button", { name: "穿云掌" }));
    fireEvent.click(document.querySelector('[data-seat="p1"]')!);

    await waitFor(() => {
      const impact = document.querySelector(".art-impact");
      expect(impact).toBeTruthy();
      expect(impact?.getAttribute("data-phase")).toBe("strike");
    });

    await waitFor(
      () => {
        const impact = document.querySelector(".art-impact");
        expect(impact?.getAttribute("data-phase")).toBe("counter");
      },
      { timeout: 1800 },
    );

    fireEvent.click(fxBtn);
    expect(stage.getAttribute("data-fx")).toBe("off");
    expect(screen.getByRole("button", { name: "特效关" }).getAttribute("aria-pressed")).toBe("false");
  });
});
