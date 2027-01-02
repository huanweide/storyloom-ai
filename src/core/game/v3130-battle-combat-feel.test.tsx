import { describe, expect, it } from "vitest";
import { begin, resolveExchange, step, type Context } from "./battle-exchange";
import { stances } from "./battle-formation";
import { impactOf } from "./study-loadout";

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

  it("命中破绽触发乘势追击 combo 段", async () => {
    const c = sampleCtx();
    const b = begin(c, { left: ["沈青"], right: ["陆云"], mode: "spar" });
    b.fighters[1].exposed = 1;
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
