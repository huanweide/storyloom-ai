import { mutualInvitation, speakInside } from "./rain-test-seat";
import { describe, it, expect } from "vitest";
import { brothelSheetsSeed, emptyBrothelState } from "./brothel";
import { worldStep, worldView, inference } from "./rain-world";
import type { RainState } from "./rain-house";
const at = (name = "柳眠", gender = "女") => {
  const s: RainState = {
    session: "灯",
    me: "阿青",
    round: 1,
    sheets: { ...brothelSheetsSeed(), 阿青: { name: "阿青", age: 24, gender, status: { stamina: 90 } } },
    ext: {
      brothel: { ...emptyBrothelState(), entered: true },
      economy: { wallet: { amount: 500, currency: "灵石" } },
    },
  };
  worldStep(s, { op: "book", name });
  return s;
};
const invite = mutualInvitation;
describe("明席与私席", () => {
  it("邀约之前不下发项目，不能跳过选择", () => {
    const s = at();
    expect(worldView(s).choices).toEqual([]);
    expect(inference(s, { op: "talk", text: "听琴" })?.context.choices).toEqual([]);
    expect(() => worldStep(s, { op: "invite", id: "footjob" }, { consent: true })).toThrow();
    expect(() => worldStep(s, { op: "move", id: "footjob" })).toThrow();
  });
  it("普通席点曲、行令和打赏各自入账，不自动应允", () => {
    const s = at();
    for (const id of ["show", "odd", "tip"]) worldStep(s, { op: "parlor", name: "柳眠", id });
    expect(worldView(s).balance).toBe(430);
    expect(worldView(s).moves).toEqual([]);
    expect(() => worldStep(s, { op: "parlor", name: "柳眠", id: "even" })).toThrow();
    expect(() => worldStep(s, { op: "parlor", name: "柳眠", id: "tip" })).toThrow();
    expect(worldView(s).balance).toBe(430);
  });
  it("男客主动，女方接应，方向进入推演与回执", () => {
    const s = at("谢折枝");
    invite(s);
    const cmd = { op: "move", id: "vaginal", lead: "partner" };
    expect(inference(s, cmd)?.context.action).toContain("谢折枝主动");
    worldStep(s, cmd, { delta: 12 });
    expect(worldView(s).seat?.lines.at(-1)?.text).toContain("谢折枝主动");
    expect(worldView(s).actor.stamina).toBe(80);
    worldStep(s, { op: "stop" });
    expect(worldView(s).choices).toEqual([]);
    expect(worldView(s).seat?.seen).not.toContain("云雨");
    expect(worldView(s).seat?.lines.some((x) => x.text.includes("云雨"))).toBe(false);
  });
  it("女女两个方向都可用，拒绝不扣本次体力，重新打开也不能重邀", () => {
    const s = at();
    invite(s);
    const ids = worldView(s).moves.map((x) => x.id);
    expect(ids).toContain("cunnilingus");
    expect(ids).not.toContain("vaginal");
    worldStep(s, { op: "move", id: "cunnilingus", lead: "me" });
    const before = worldView(s).actor.stamina;
    worldStep(s, { op: "move", id: "cunnilingus", lead: "partner" }, { consent: false });
    expect(worldView(s).actor.stamina).toBe(before);
    expect(worldView(s).moves).toEqual([]);
    expect(() => invite(structuredClone(s))).toThrow();
  });
  it("受邀方明确拒绝就收回入口，普通相处仍然可用", () => {
    const s = at();
    worldStep(s, { op: "invite", name: speakInside(s) }, { consent: false });
    worldStep(s, { op: "stop" });
    expect(() => invite(s)).toThrow();
    expect(() => worldStep(s, { op: "parlor", name: "柳眠", id: "tea" })).not.toThrow();
  });
  it("角色变化或年龄缺失、未成年不能进入私席", () => {
    for (const age of [undefined, 17]) {
      const s = at();
      s.sheets.阿青.age = age;
      expect(() => invite(s)).toThrow();
      expect(() => inference(s, { op: "invite" })).toThrow();
    }
    const s = at();
    invite(s);
    worldStep(s, { op: "move", id: "footjob" });
    s.sheets.柳眠.dead = true;
    expect(worldView(s).seat?.last).toBe("");
    expect(worldView(s).seat?.lines.some((x) => x.text.includes("三寸金莲"))).toBe(false);
    expect(worldView(s).moves).toEqual([]);
    expect(() => worldStep(s, { op: "move", id: "footjob" })).toThrow();
  });
  it("不能对另一位艺人提交旧按钮或伪造主导方", () => {
    const s = at();
    expect(() => worldStep(s, { op: "parlor", name: "谢折枝", id: "tip" })).toThrow();
    invite(s);
    expect(() => worldStep(s, { op: "move", id: "footjob", lead: "other" })).toThrow();
    expect(() => worldStep(s, { op: "parlor", name: "柳眠", id: "tip" })).toThrow();
  });
});
