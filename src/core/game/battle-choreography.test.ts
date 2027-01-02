import { describe, expect, it } from "vitest";
import { advancePose, contactDuration, planContact, responseOf, type FighterBox } from "./battle-choreography";
import { ULTIMATE_TIMING } from "./battle-ultimate";
import type { BattleMove } from "./battle-types";

const box = (x: number, y: number, w = 100, h = 94): FighterBox => ({
  x, y, width: w, height: h, left: x - w / 2 - 4, right: x + w / 2 + 4,
  top: y - h / 2 - 4, bottom: y + h / 2 + 38,
});
const move: BattleMove = { actor: "甲", target: "乙", side: "left", move: "穿云掌", damage: 38, effect: "破防", phase: "break", text: "" };
const duel = { from: box(480, 510), to: box(480, 90), width: 960, height: 630, move, visual: "attack" as const };
const zero = { x: 0, y: 0 };

describe("双人落点", () => {
  it.each([
    [duel.from, duel.to], [duel.to, duel.from], [box(135, 480), box(820, 130)],
    [box(820, 130), box(135, 480)], [box(130, 230, 80, 72), box(830, 230, 120, 112)],
  ])("纵向、反向、对角和异尺寸都贴合，末拍不脱离", (from, to) => {
    const p = planContact({ ...duel, from, to });
    for (const at of p.beatTimes) {
      const f = p.poses.find((v) => v.at === at)!;
      const dx = Math.abs(from.x + f.attacker.x - to.x - f.defender.x);
      const dy = Math.abs(from.y + f.attacker.y - to.y - f.defender.y);
      const gap = Math.max(dx - (from.width + to.width) / 2, dy - (from.height + to.height) / 2);
      expect(gap).toBeLessThanOrEqual(0);
      expect(gap).toBeGreaterThanOrEqual(-6);
    }
    expect(p.poses[0]).toEqual({ at: 0, attacker: zero, defender: zero });
    expect(p.poses.at(-1)).toEqual({ at: contactDuration(move), attacker: zero, defender: zero });
  });

  it("末拍保持完整停顿，连打时两人一同跟进", () => {
    for (const [m, n, hold] of [
      [{ ...move, phase: "strike", effect: "受击", damage: 10 }, 1, 140],
      [move, 2, 195], [{ ...move, ultimate: true }, 3, 270],
    ] as const) {
      const plan = planContact({ ...duel, move: m });
      expect(plan.beatTimes).toEqual(Array.from({ length: n }, (_, i) => plan.hitAt + i * ULTIMATE_TIMING.stepMs));
      const peak = plan.poses.find((v) => v.at === plan.beatTimes.at(-1))!;
      expect(plan.poses.find((v) => v.at === plan.release)).toEqual({ ...peak, at: peak.at + hold });
      if (n > 1) expect(peak.defender.y).toBeLessThan(0);
    }
  });
  it("卡顿后不能追帧跳位，任一拍不被跨过", () => {
    const { poses } = planContact({ ...duel, from: box(120, 500), to: box(1650, 120), width: 1800 });
    let time = 0;
    for (const [i, frame] of poses.entries()) {
      if (!i) continue;
      const prev = poses[i - 1];
      const speed = Math.hypot(frame.attacker.x - prev.attacker.x, frame.attacker.y - prev.attacker.y) / (frame.at - prev.at);
      while (time < frame.at) {
        const then = advancePose(poses, time, 640);
        expect(then).toBeGreaterThan(time);
        expect(then - time).toBeLessThanOrEqual(1000/30+.001);
        expect((then - time) * speed).toBeLessThanOrEqual(Math.max(18, speed*(frame.at-prev.at)/14)+.001);
        time = then;
      }
      expect(time).toBe(frame.at);
    }
  });
  it("飞刀和远攻不飞身，原地护体不推走自己", () => {
    for (const visual of ["ranged", "hidden"] as const) {
      const p = planContact({ ...duel, visual });
      expect(p.impact).toMatchObject({ x: duel.to.x, y: duel.to.y });
      expect(Math.abs(p.poses[2].attacker.y)).toBeLessThanOrEqual(14);
    }
    const self = planContact({ ...duel, from: duel.to, move: { ...move, actor: "乙", phase: "strike", effect: "护住" } });
    for (const f of self.poses) expect(f.defender).toEqual(zero);
  });
  it("飞刀被闪开、剑气被挡住，出手者都留在远处", () => {
    for (const [name, visual, effect] of [["小李飞刀","light","闪避"], ["剑气","guard","招架"]] as const) {
      const p = planContact({ ...duel, visual, move: { ...move, move:name, phase:"strike", effect } });
      expect(Math.abs(p.poses[2].attacker.y)).toBeLessThanOrEqual(14);
    }
    const alias = planContact({ ...duel, visual:"attack", move:{ ...move, move:"追风", effects:{delivery:"hidden"} } });
    expect(Math.abs(alias.poses[2].attacker.y)).toBeLessThanOrEqual(14);
  });
  it("挡刀在来路中点迎上，爆点跟到挡刀者", () => {
    const p = planContact({ ...duel, to: box(200, 300), ally: duel.to, move: { ...move, phase: "protect", effect: "挡刀", ally: "丙" } });
    expect(p.poses[2].defender).toEqual({ x: 280, y: 0 });
    expect(p.impact.x).toBeCloseTo(480);
    expect(p.impact.y).toBeGreaterThan(300);
  });
  it("身法闪避比普通闪避远，硬擦只偏半步；旧档没有标记也能回放", () => {
    const action = (effect: string, byFootwork?: boolean) => planContact({
      ...duel, move: { ...move, phase: "strike", effect, effects: { byFootwork } },
    });
    const foot = action("闪避", true), step = action("闪避"), graze = action("擦中 · 轻伤", false);
    expect(foot.response).toBe("footwork");
    expect(step.response).toBe("dodge");
    expect(graze.response).toBe("graze");
    expect(Math.abs(foot.poses[2].defender.x)).toBeGreaterThan(Math.abs(step.poses[2].defender.x));
    expect(Math.abs(step.poses[2].defender.x)).toBeGreaterThan(Math.abs(graze.poses[2].defender.x));
    expect(responseOf({ ...move, phase: "strike", effect: "擦中" })).toBe("graze");
  });
  it("贴边闪身翻向空位，强击不能推出擂台", () => {
    const edge = { ...duel, from: box(112, 480), to: box(112, 58), width: 185 };
    const dodge = planContact({ ...edge, move: { ...move, effect: "闪避", phase: "strike", effects: { byFootwork: true } } });
    expect(dodge.poses[2].defender.x).toBeLessThan(0);
    const hit = planContact(edge);
    expect(hit.bound).toBe(true);
    for (const p of [...dodge.poses, ...hit.poses]) {
      expect(p.defender.x + edge.to.left).toBeGreaterThanOrEqual(5);
      expect(p.defender.y + edge.to.top).toBeGreaterThanOrEqual(5);
    }
  });
});
