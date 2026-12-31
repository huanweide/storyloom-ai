// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { begin, resolveExchange, step, type Context } from "./battle-exchange";
import { formationSlots, type FieldView } from "./battle-formation";
import { profileFighterCombat } from "./battle-persona";
import { FormationStage } from "@/components/game/saga/FormationStage";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  localStorage.clear();
});

function mk4WayCtx(): Context {
  return {
    me: "沈青",
    sheets: {
      沈青: { role: "快剑游侠", speed: 24, abilities: ["小李飞刀", "追风刺"], place: "市集" },
      韩七: { role: "护卫", speed: 18, abilities: ["穿云掌"], place: "市集" },
      陆云: { role: "丐帮帮主", speed: 15, abilities: ["降龙十八掌"], place: "市集" },
      燕五: { role: "西毒", personality: "阴狠毒辣", speed: 12, abilities: ["蛤蟆功"], place: "市集" },
      黄药师: { role: "东邪宗师", personality: "孤傲儒雅，精通奇门", speed: 16, abilities: ["落英神剑掌"], place: "市集" },
    },
    items: [{ name: "薄刃飞刀", owner: "主角", quantity: 1, equipped: true }],
    ext: { places: { current: "市集" }, partyMembers: ["韩七"] },
    sagaId: "s-4way",
    sessionId: "sess-4way",
    round: 1,
  };
}

describe("4 人群战逻辑验证（2v2 与 1v3）", () => {
  it("2v2：四人站位不重叠、队列有序、挡刀保护队友、击倒一人不提前结束直到全清", async () => {
    const c = mk4WayCtx();
    let b = begin(c, { left: ["沈青", "韩七"], right: ["陆云", "燕五"], mode: "battle" });
    expect(b.fighters).toHaveLength(4);
    expect(formationSlots(4, b.fighters)).toEqual(["s", "w1", "n", "e1"]);
    expect(b.queue).toHaveLength(4);

    // 队友韩七被攻击时，主角可以 protect 挡刀
    b.queue = ["p2", "p0", "p1", "p3"];
    const pending = await resolveExchange(
      c,
      b,
      { kind: "advance", battleId: b.id, revision: b.revision },
      async () => JSON.stringify({ action: "attack", target: "p1", move: "降龙十八掌", stance: "steady" }),
    );
    const protectedRes = step(c, pending, { kind: "respond", choice: "protect", battleId: b.id, revision: pending.revision });
    expect(protectedRes.rounds.at(-1)!.moves[0]).toMatchObject({
      phase: "protect",
      ally: "韩七",
      target: "沈青",
    });

    // 击倒一名敌人（p2 陆云），因为 p3 燕五还站着，战斗绝不能提前结束，且队列剔除 p2
    protectedRes.fighters[2].hp = 1;
    protectedRes.queue = ["p0", "p2", "p3", "p1"];
    const koOne = await resolveExchange(
      c,
      protectedRes,
      { kind: "attack", target: "p2", skill: "小李飞刀", battleId: b.id, revision: protectedRes.revision },
      async () => JSON.stringify({ action: "pass" }),
    );
    expect(koOne.fighters[2].hp).toBe(0);
    expect(koOne.result).toBeUndefined();
    expect(koOne.queue).not.toContain("p2");
    expect(koOne.queue).toContain("p3");

    // 再击倒最后一名敌人（p3 燕五），此时才结算左方得胜
    koOne.fighters[3].hp = 1;
    koOne.queue = ["p0", "p3", "p1"];
    const koAll = await resolveExchange(
      c,
      koOne,
      { kind: "attack", target: "p3", skill: "小李飞刀", battleId: b.id, revision: koOne.revision },
      async () => JSON.stringify({ action: "pass" }),
    );
    expect(koAll.fighters[3].hp).toBe(0);
    expect(koAll.outcome).toBe("left");
    expect(koAll.result).toContain("得胜");
    expect(koAll.queue).toHaveLength(0);
  });

  it("1v3 地下擂台：三人对手分属不同流派、可自由切换目标并逐个击倒", async () => {
    const c = mk4WayCtx();
    const arena = {
      id: "ar_4way",
      leftName: "沈青",
      rightName: "陆云",
      leftHp: 140,
      leftMaxHp: 140,
      rightHp: 100,
      rightMaxHp: 100,
      rules: "spar" as const,
      status: "ready" as const,
      playerSide: "left" as const,
      rounds: [],
      turn: 0,
      createdAt: Date.now(),
      leaderboard: [],
      leftOdds: 1.5,
      rightOdds: 1.5,
    };
    let b = begin(c, { challengers: ["燕五", "黄药师"] }, arena as any);
    expect(b.fighters).toHaveLength(4);
    expect(new Set(formationSlots(4, b.fighters)).size).toBe(4);
    // 验证三位对手流派各不相同
    const styles = new Set([
      profileFighterCombat("陆云", c.sheets.陆云, []).archetype,
      profileFighterCombat("燕五", c.sheets.燕五, []).archetype,
      profileFighterCombat("黄药师", c.sheets.黄药师, []).archetype,
    ]);
    expect(styles.size).toBe(3);

    // 切换目标直接打第 3 名敌人黄药师（p3）
    b.queue = ["p0", "p1", "p2", "p3"];
    const hitHuang = await resolveExchange(
      c,
      b,
      { kind: "attack", target: "p3", skill: "小李飞刀", battleId: b.id, revision: b.revision },
      async () => JSON.stringify({ action: "pass" }),
    );
    expect(hitHuang.fighters[3].hp).toBeLessThan(hitHuang.fighters[3].max);
    expect(hitHuang.fighters[1].hp).toBe(100);
    expect(hitHuang.result).toBeUndefined();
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

    // 1) 飞行中段（t = 220ms < 1380 * 0.44 ≈ 607ms）：绝不能提前掉血！
    act(() => {
      vi.advanceTimersByTime(220);
    });
    expect(enemySeat.textContent).toContain("100/100");
    expect(document.querySelector(".bf-hit-pop")).toBeNull();

    // 2) 推进到命中顿挫瞬间（t = 650ms >= 607ms）：血量立刻砍到 62/100，并弹出破防大跳字！
    act(() => {
      vi.advanceTimersByTime(430);
    });
    expect(enemySeat.textContent).toContain("62/100");
    const pop = document.querySelector(".bf-hit-pop");
    expect(pop).toBeTruthy();
    expect(pop?.textContent).toContain("破防");
    expect(pop?.textContent).toContain("38");
    expect(animateSpy).toHaveBeenCalled();
  });
});
