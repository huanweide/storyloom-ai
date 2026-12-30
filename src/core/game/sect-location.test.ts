import { expect, it } from "vitest";
import { createSect, autonomousPlan, type SectWorld } from "./sect-life";
import { parseExtensions } from "./session-extensions";
import { roomScene } from "./sect-scene";
import { atBusiness, enterSect, canFoundHere, canAskHere } from "./sect-location";

function setup() {
  const w: SectWorld = {
    me: "赵青",
    sheets: { 赵青: { name: "赵青", location: "燕回渡", age: 26 } },
    round: 1,
    session: "s",
    day: 1,
    items: [],
    ext: parseExtensions({ places: { current: "燕回渡", known: ["燕回渡"] } }),
  };
  const plan = autonomousPlan(w, "长河门", { base: "燕回渡" });
  plan.members[0].name = w.me;
  return { w, o: createSect(w, plan, [w.me]) };
}
it("地点、房间、现场凭据均从存档核验；旧屋、改名、异地、赶路均拦截", () => {
  const { w, o } = setup();
  const hall = enterSect(w, o, "议事堂");
  expect(atBusiness(w, o, "motion", hall)).toBe(true);
  expect(atBusiness(w, o, "recruit", hall)).toBe(false);
  expect(atBusiness(w, o, "deposit", hall)).toBe(false);
  const forge = enterSect(w, o, "锻造坊");
  expect(atBusiness(w, o, "motion", hall)).toBe(false);
  expect(atBusiness(w, o, "return", { ...forge, room: "驿站" })).toBe(false);
  expect(atBusiness(w, o, "许愿", { ...forge, note: "兵器：无名刀" })).toBe(true);
  expect(atBusiness(w, o, "许愿", { ...forge, note: "功法：听风术" })).toBe(false);
  expect(atBusiness(w, o, "upgrade", { ...forge, note: "码头" })).toBe(false);
  w.ext.places!.current = "外地";
  expect(atBusiness(w, o, "craft", forge)).toBe(false);
  w.ext.places!.current = o.base;
  w.ext.journey = {} as any;
  expect(atBusiness(w, o, "craft", forge)).toBe(false);
  expect(() => enterSect(w, o, "山门")).toThrow();
});
it("门口办理投帖，造物须到作坊，旁人不能闯进私库", () => {
  const { w, o } = setup();
  w.me = "路人甲";
  w.sheets[w.me] = { name: w.me, location: o.base };
  o.sites[0].discoveredBy.push(w.me);
  w.ext.acquaintances = [{ a: w.me, b: o.members[0].name, round: 1, from: "seen" }];
  const gate = enterSect(w, o, "山门");
  expect(atBusiness(w, o, "apply", gate)).toBe(true);
  expect(atBusiness(w, o, "窃银", gate)).toBe(false);
  expect(atBusiness(w, o, "擒人", { ...gate, note: o.members[0].name })).toBe(false);
  const wall = enterSect(w, o, "仓廪门外");
  expect(atBusiness(w, o, "窃银", wall)).toBe(true);
  expect(atBusiness(w, o, "盗宝", wall)).toBe(true);
  expect(atBusiness(w, o, "deposit", wall)).toBe(false);
  expect(atBusiness(w, o, "recruit", gate)).toBe(false);
  expect(() => roomScene(w, o, "账房与仓廪")).toThrow();
  expect(atBusiness(w, o, "dispatch", gate)).toBe(false);
});
it("没有驻地的空地才可立门，打听须身在酒馆大堂或告示牌前", () => {
  const { w, o } = setup();
  expect(canFoundHere(w, o.base)).toBe(false);
  w.ext.places!.current = "石竹峰";
  w.sheets[w.me].orderId = undefined;
  expect(canFoundHere(w, "石竹峰")).toBe(true);
  expect(canFoundHere(w, "别处")).toBe(false);
  expect(canAskHere(w)).toBe(false);
  w.ext.places!.current = "南津镇";
  w.ext.townVisit = { venue: "inn", room: "lobby" } as any;
  expect(canAskHere(w)).toBe(true);
  w.ext.townVisit = { venue: "inn", room: "plum" } as any;
  expect(canAskHere(w)).toBe(false);
});
