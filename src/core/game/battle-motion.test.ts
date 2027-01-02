import { describe, expect, it } from "vitest";
import { knockVector, comboBeats, dodgeVector } from "./battle-motion";

describe("打击位移物理：按伤害与站位算推距", () => {
  it("方向跟 dir 走，dx 与倾角都带符号", () => {
    const r = knockVector({ kind: "heavy", damage: 20, dir: 1, posPct: 50 });
    const l = knockVector({ kind: "heavy", damage: 20, dir: -1, posPct: 50 });
    expect(r.dx).toBeGreaterThan(0);
    expect(l.dx).toBeLessThan(0);
    expect(Math.abs(r.dx)).toBe(Math.abs(l.dx));
    expect(r.rot).toBeGreaterThan(0);
    expect(l.rot).toBeLessThan(0);
  });

  it("伤害越重推得越远（同种、同站位的单调性）", () => {
    const a = knockVector({ kind: "hit", damage: 4, dir: 1, posPct: 30 });
    const b = knockVector({ kind: "hit", damage: 18, dir: 1, posPct: 30 });
    const c = knockVector({ kind: "hit", damage: 40, dir: 1, posPct: 30 });
    expect(b.dx).toBeGreaterThan(a.dx);
    expect(c.dx).toBeGreaterThan(b.dx);
  });

  it("同伤害下 破防 > 重击 > 轻击", () => {
    const at = (kind: "hit" | "heavy" | "break") => knockVector({ kind, damage: 20, dir: 1, posPct: 30 }).dx;
    expect(at("break")).toBeGreaterThan(at("heavy"));
    expect(at("heavy")).toBeGreaterThan(at("hit"));
  });

  it("闪身不看伤害，固定一套位移、不腾空", () => {
    const a = knockVector({ kind: "dodge", damage: 0, dir: -1, posPct: 50 });
    const b = knockVector({ kind: "dodge", damage: 99, dir: -1, posPct: 50 });
    expect(a).toEqual(b);
    expect(a.dx).toBeLessThan(0);
    expect(a.arc).toBe(false);
    expect(a.lift).toBeGreaterThan(0);
  });

  it("推到舞台边就夹住：不出界，标记 clamped", () => {
    const v = knockVector({ kind: "break", damage: 40, dir: 1, posPct: 94, stageWidth: 960, margin: 22, pieceHalf: 26 });
    // 右边余量 = 6% * 960 - 22 - 26 = 9.6px
    expect(v.dx).toBeLessThanOrEqual(9.6 + 1e-6);
    expect(v.clamped).toBe(true);
    // 居中人推同样一下不会被夹
    const mid = knockVector({ kind: "break", damage: 40, dir: 1, posPct: 50, stageWidth: 960 });
    expect(mid.clamped).toBe(false);
    expect(mid.dx).toBeGreaterThan(v.dx);
  });

  it("只有重击与破防走腾空弧线，破防会踉跄", () => {
    expect(knockVector({ kind: "hit", damage: 12, dir: 1 }).arc).toBe(false);
    expect(knockVector({ kind: "hit", damage: 12, dir: 1 }).lift).toBe(0);
    const heavy = knockVector({ kind: "heavy", damage: 26, dir: 1, posPct: 30 });
    const brk = knockVector({ kind: "break", damage: 26, dir: 1, posPct: 30 });
    expect(heavy.arc).toBe(true);
    expect(brk.arc).toBe(true);
    expect(brk.lift).toBeGreaterThan(heavy.lift);
    expect(Math.abs(brk.rot)).toBeGreaterThan(Math.abs(heavy.rot));
  });

  it("退化输入不炸：NaN / 负伤 / 越界站位都给有限值", () => {
    const v = knockVector({ kind: "heavy", damage: Number.NaN, dir: 1, posPct: 999, stageWidth: -1 });
    for (const n of [v.dx, v.lift, v.rot, v.ms]) expect(Number.isFinite(n)).toBe(true);
    expect(v.dx).toBeGreaterThanOrEqual(0);
    const edge = knockVector({ kind: "hit", damage: 10, dir: 1, posPct: 100, stageWidth: 960 });
    expect(edge.dx).toBe(0);
    expect(edge.clamped).toBe(true);
  });
});

describe("连击多拍：一手打中之后按拍追加位移", () => {
  it("破防默认两拍、第一拍满、第二拍递减", () => {
    const beats = comboBeats({ kind: "break", damage: 38, dir: 1, posPct: 40 });
    expect(beats).toHaveLength(2);
    expect(beats[0].dx).toBeGreaterThan(beats[1].dx);
    expect(beats[1].dx).toBeCloseTo(beats[0].dx * 0.62, 4);
    expect(beats[0].kind).toBe("break");
  });

  it("大招（势满重击）传 beats=3 出三拍，递减且都被边界夹住", () => {
    const beats = comboBeats({ kind: "heavy", damage: 30, dir: 1, posPct: 40, beats: 3 });
    expect(beats).toHaveLength(3);
    expect(beats[0].dx).toBeGreaterThan(beats[1].dx);
    expect(beats[1].dx).toBeGreaterThan(beats[2].dx);
    // 贴着右边界：每一拍都不出界
    const nearEdge = comboBeats({ kind: "heavy", damage: 30, dir: 1, posPct: 96, beats: 3 });
    for (const b of nearEdge) expect(Math.abs(b.dx)).toBeLessThanOrEqual(9.6 + 1e-6);
  });

  it("普通一击默认只 1 拍；拍数被夹在 1–5", () => {
    expect(comboBeats({ kind: "hit", damage: 8, dir: -1 })).toHaveLength(1);
    expect(comboBeats({ kind: "hit", damage: 8, dir: -1, beats: 0 })).toHaveLength(1);
    expect(comboBeats({ kind: "hit", damage: 8, dir: -1, beats: 99 })).toHaveLength(5);
    expect(comboBeats({ kind: "hit", damage: 8, dir: -1, beats: 2.9 })).toHaveLength(2);
  });
});

describe("闪身方向解算：外侧不够往内闪", () => {
  it("场地中央：照原方向闪，不翻转", () => {
    const v = dodgeVector({ dir: 1, posPct: 50, stageWidth: 960 });
    expect(v.flipped).toBe(false);
    expect(v.dx).toBeGreaterThan(0);
    expect(Math.abs(v.dx)).toBeCloseTo(38, 4);
  });

  it("贴着右边界（dir=+1）：外侧只剩 9.6px 不够闪 → 翻向往里闪 38px", () => {
    const v = dodgeVector({ dir: 1, posPct: 96, stageWidth: 960 });
    expect(v.flipped).toBe(true);
    expect(v.dx).toBeLessThan(0);
    expect(Math.abs(v.dx)).toBeCloseTo(38, 4);
  });

  it("贴着左边界（dir=-1）：同样翻往右闪", () => {
    const v = dodgeVector({ dir: -1, posPct: 4, stageWidth: 960 });
    expect(v.flipped).toBe(true);
    expect(v.dx).toBeGreaterThan(0);
  });

  it("离边界够远（90% 但还有 50px 余地）不翻转", () => {
    const out = knockVector({ kind: "dodge", dir: 1, posPct: 90, stageWidth: 960 });
    expect(Math.abs(out.dx)).toBeGreaterThanOrEqual(24);
    const v = dodgeVector({ dir: 1, posPct: 90, stageWidth: 960 });
    expect(v.flipped).toBe(false);
    expect(v.dx).toBeGreaterThan(0);
  });
});
