/**
 * 闪身判定测试（2027-01-02 四轮）
 * 两层：① 纯函数 dodgeOutcome 的阈值与文案分支；② 真走一遍 step()：
 * 守势 → 对手追打 → 选「闪身」——看判定层真的把「躲开」接上了。
 */
import { describe, it, expect } from "vitest";
import { DODGE, dodgeOutcome } from "./battle-dodge";
import { begin, step, type Context } from "./battle-exchange";

const speeds = (a: number, d: number) => ({
  attackerSpeed: a,
  defenderSpeed: d,
  footwork: false,
});

describe("闪身 · 纯判定", () => {
  it("速度不吃亏：闪得干净，零伤害", () => {
    const o = dodgeOutcome(speeds(20, 20));
    expect(o.kind).toBe("evade");
    expect(o.dmgScale).toBe(0);
    expect(o.line).toContain("让过来势");
  });

  it("速度吃亏但会使身法、差距在 footworkGrace 内：靠身法闪开", () => {
    const o = dodgeOutcome({ ...speeds(24, 20), footwork: true });
    expect(o.kind).toBe("evade");
    expect(o.byFootwork).toBe(true);
    expect(o.line).toContain("身法");
  });

  it("速度吃亏且没身法、差距不大：只擦中半边（×0.45）", () => {
    const o = dodgeOutcome(speeds(25, 21)); // gap = -4
    expect(o.kind).toBe("graze");
    expect(o.dmgScale).toBe(DODGE.grazeScale);
    expect(o.line).toContain("擦中");
  });

  it("速度被甩开一大截：擦中也只卸掉三分劲（×0.7）", () => {
    const o = dodgeOutcome(speeds(40, 20));
    expect(o.kind).toBe("graze");
    expect(o.dmgScale).toBe(DODGE.heavyGrazeScale);
  });

  it("被境界压制（crush）：闪不开，硬擦（×0.75）", () => {
    const o = dodgeOutcome({ ...speeds(20, 30), footwork: true, crush: true });
    expect(o.kind).toBe("graze");
    expect(o.dmgScale).toBe(DODGE.crushGrazeScale);
    expect(o.line).toContain("钉死");
  });

  it("同一次抽样下，速度和身法均能改变避开大招的结果", () => {
    const ok = dodgeOutcome({ ...speeds(20, 22), footwork: true, ultimate: true,roll:0.53 });
    expect(ok.kind).toBe("evade");
    const slow = dodgeOutcome({ ...speeds(20, 18), footwork: true, ultimate: true,roll:0.53 });
    expect(slow.kind).toBe("graze");
    expect(slow.dmgScale).toBe(DODGE.ultimateGrazeScale);
    const bare = dodgeOutcome({ ...speeds(20, 22), footwork: false, ultimate: true,roll:0.53 });
    expect(bare.kind).toBe("graze");
  });

  it("确定性：同样的输入永远得同样的结果（可回放）", () => {
    const a = dodgeOutcome({ ...speeds(26, 22), footwork: true });
    const b = dodgeOutcome({ ...speeds(26, 22), footwork: true });
    expect(a).toEqual(b);
  });
});

function sample(meSpeed = 20, foeSpeed = 14): Context {
  return {
    me: "沈青",
    sheets: {
      沈青: { speed: meSpeed, abilities: ["穿云掌", "凌波微步"], place: "市集", realm: "后天" },
      陆云: { speed: foeSpeed, abilities: ["断山刀法"], place: "市集", realm: "后天" },
    },
    items: [],
    ext: { places: { current: "市集" }, partyMembers: [] },
    sagaId: "s",
    sessionId: "a",
    round: 1,
  };
}
const open = (c: Context) => begin(c, { left: [c.me], right: ["陆云"], mode: "battle" });
const play = (c: Context, b: ReturnType<typeof open>, cmd: Record<string, unknown>) =>
  step(c, b, { battleId: b.id, revision: b.revision, ...cmd });

/** 玩家守势 → 对手追打（推进一拍）→ 玩家应对 */
function faceBlow(c: Context) {
  const initial=open(c);initial.id="seed";
  let b = play(c, initial, { kind: "defend" });
  b = play(c, b, { kind: "advance" });
  expect(b.pending?.target).toBe("p0");
  return b;
}

describe("闪身 · 接进实战判定（battle-exchange）", () => {
  it("速度不吃亏时选闪身：判定为闪避，零伤害，战报写明闪开", () => {
    const c = sample(30, 12);
    const b = faceBlow(c);
    const after = play(c, b, { kind: "respond", choice: "dodge" });
    const move = after.rounds.at(-1)!.moves.find((m) => m.effect === "闪避");
    expect(move).toBeTruthy();
    expect(move!.damage || 0).toBe(0);
    expect(after.rounds.at(-1)!.narration).toContain("让过来势");
    expect(move!.actor).toBe("陆云");
    expect(move!.target).toBe("沈青");
  });

  it("速度吃亏又没带身法：闪不干净，只擦中半边（有伤但不重）", () => {
    const c = sample(5, 25);
    c.sheets.沈青.abilities = ["穿云掌"];
    const b = faceBlow(c);
    const after = play(c, b, { kind: "respond", choice: "dodge" });
    const move = after.rounds.at(-1)!.moves.find((m) => m.actor === "陆云" && m.target === "沈青");
    expect(move?.effect).toBe("擦中");
    expect(move?.effects?.byFootwork).toBe(false);
    expect(move?.damage || 0).toBeGreaterThan(0);
  });

  it("速度略吃亏但踏出身法（凌波微步）：靠身法闪开", () => {
    const c = sample(18, 22); // gap = -4，在 footworkGrace 内
    const b = faceBlow(c);
    const after = play(c, b, { kind: "respond", choice: "dodge", skill: "凌波微步" });
    const round = after.rounds.at(-1)!;
    const move = round.moves.find((m) => m.effect === "闪避");
    expect(move).toBeTruthy();
    expect(move!.damage || 0).toBe(0);
    expect(move?.effects?.byFootwork).toBe(true);
    expect(round.narration).toContain("身法");
  });

  it("闪身不是身法招不能硬塞：选了别派招式当身法会被拒", () => {
    const c = sample(18, 22);
    const b = faceBlow(c);
    expect(() => play(c, b, { kind: "respond", choice: "dodge", skill: "穿云掌" })).toThrow(/须选身法/);
  });
});
