import { describe, it, expect } from "vitest";
import { brothelSheetsSeed, emptyBrothelState } from "./brothel";
import { worldStep, worldView, inference } from "./rain-world";
import type { RainState } from "./rain-house";
const setup = (id = "", name = "谢折枝") => {
  const s: RainState = {
    session: "灯",
    me: "阿青",
    round: 1,
    sheets: { ...brothelSheetsSeed(), 阿青: { name: "阿青", age: 24, gender: "女", status: { stamina: 100 } } },
    ext: {
      brothel: { ...emptyBrothelState(), entered: true },
      economy: { wallet: { amount: 500, currency: "灵石" } },
    },
  };
  worldStep(s, { op: "book", id, name });
  return s;
};
function ready(name = "谢折枝") {
  const s = setup("", name);
  worldStep(s, { op: "invite" }, { consent: true });
  for (let k = 0; k < 3; k++) worldStep(s, { op: "move", name, id: "footjob", lead: "partner" }, { delta: 3 });
  return s;
}
describe("同席听曲与互动", () => {
  it("清席不会被私邀绕过，茶与曲可以并行", () => {
    const s = setup("arts", "柳眠");
    expect(worldView(s).seat?.only).toBe(true);
    for (const id of ["show", "tea", "hookLeft", "potNear", "potFar", "potNear"])
      worldStep(s, { op: "parlor", name: "柳眠", id });
    expect(worldView(s).balance).toBe(440);
    expect(worldView(s).seat?.pot?.length).toBe(3);
    for (const id of ["hookRight", "potNear", "show"])
      expect(() => worldStep(s, { op: "parlor", name: "柳眠", id })).toThrow();
    expect(() => worldStep(s, { op: "invite" }, { consent: true })).toThrow();
  });
  it("临界后停住，留春退回，不能重复结算", () => {
    const s = ready();
    const v = worldView(s);
    expect(v.seat?.beat?.level).toBe(100);
    const hold = { op: "cadence", name: "谢折枝", id: "hold" };
    expect(inference(s, hold)?.context.action).toContain("留春");
    expect(() => worldStep(s, { op: "move", id: "footjob" })).toThrow();
    worldStep(s, hold);
    expect(worldView(s).seat?.beat?.level).toBeLessThan(100);
    expect(() => worldStep(s, hold)).toThrow();
    worldStep(s, { op: "stop" });
    expect(worldView(s).seat?.beat).toBeUndefined();
  });
  it("女女、未达条件、过期请求不得偷换选项", () => {
    const s = ready("柳眠");
    const action = { op: "cadence", name: "柳眠", id: "inside" };
    expect(() => inference(s, action)).toThrow();
    expect(() => worldStep(s, action)).toThrow();
    expect(() => worldStep(s, { ...action, name: "他人", id: "hold" })).toThrow();
    worldStep(s, { ...action, id: "together" });
    expect(worldView(s).seat?.beat?.ended).toBe(true);
    expect(() => worldStep(s, { ...action, id: "together" })).toThrow();
  });
  it("叫停优先于其他回应，撤回后不能再提交", () => {
    const s = ready(),
      act = { op: "cadence", name: "谢折枝", id: "away" };
    worldStep(s, act, { consent: false });
    expect(worldView(s).seat?.agreed).toBe(false);
    expect(() => worldStep(s, act)).toThrow();
  });
  it("临界可说出具体边界，不能借一句话改钱", () => {
    const s = ready();
    const act = { op: "cadence", name: "谢折枝", id: "away", text: "请用帕子" };
    expect(inference(s, act)?.context.action).toContain("帕子");
    worldStep(s, act, { reply: "好。", money: 30000 });
    expect(worldView(s).balance).toBe(445);
    expect(worldView(s).seat?.beat?.ended).toBe(true);
  });
});
it("留春令需要先发起，七成以上可守住，动作结算与体力同步", () => {
  const s = setup();
  worldStep(s, { op: "invite" }, { consent: true });
  const go = (id: string) => worldStep(s, { op: "move", id, tempo: "even" }, { fallback: true });
  expect(() => go("edge_stroke")).toThrow();
  go("edge_start");
  expect(() => go("edge_hold")).toThrow();
  go("edge_stroke");
  expect(worldView(s).seat?.beat?.level).toBe(72);
  go("edge_hold");
  expect(worldView(s).seat?.beat?.level).toBe(44);
  expect(worldView(s).actor.stamina).toBe(82);
  expect(() => go("edge_hold")).toThrow();
  go("handjob");
});
it("恶客违约转冲突，普通客人不能用同一裁定越界", () => {
  for (const bad of [false, true]) {
    const s = ready();
    s.sheets.阿青.rainCareer.seat.host = true;
    s.sheets.谢折枝.personality = bad ? "暴戾" : "温厚";
    worldStep(s, { op: "cadence", id: "away", name: "谢折枝" }, { result: "违约" });
    expect(worldView(s).seat?.agreed).toBe(!bad);
    if (bad) {
      expect(worldView(s).moves).toHaveLength(0);
      expect(worldView(s).seat?.lines.at(-1)?.reply).toContain("护院");
    }
  }
});
it("未明确接受不执行额外约定，离场后旧动作无效", () => {
  const s = setup();
  worldStep(s, { op: "invite" }, { consent: true });
  for (let i = 0; i < 2; i++) worldStep(s, { op: "move", id: "vaginal", tempo: "fast" });
  const act = { op: "cadence", name: "谢折枝", id: "inside" };
  worldStep(s, act, { fallback: true });
  expect(worldView(s).seat?.beat?.level).toBe(100);
  s.sheets.谢折枝.dead = true;
  expect(() => inference(s, act)).toThrow();
});
