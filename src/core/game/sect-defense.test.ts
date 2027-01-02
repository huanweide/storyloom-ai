import { it, expect } from "vitest";
import { begin, ledger, step, view, type Exchange } from "./battle-exchange";
import { formationSlots } from "./battle-formation";
import { battleFactsOf } from "./battle-ledger";
import { autonomousPlan, createSect, type SectWorld } from "./sect-life";
import { admit } from "./orders";
import { parseExtensions } from "./session-extensions";
import { gateAction } from "./sect-gate";
import { sectView } from "./sect-view";
import type { GateBattle, GateContext } from "./sect-defense";

function open(action: string, count: number) {
  const me = "陆青",
    base = "山间";
  const w: SectWorld = {
    session: "s",
    me,
    round: 1,
    day: 1,
    items: [],
    sheets: { 陆青: { name: me, location: base, realm: "大乘", abilities: ["登峰造极"] } },
    ext: parseExtensions({ places: { current: base, known: [base] } }),
  };
  const o = createSect(w, autonomousPlan(w, "北斗门", { base }));
  o.sites[0].discoveredBy = [me];
  for (let i = 7; i < count; i++)
    admit(o, { name: "后援" + i, skill: "刀法", motive: "守山", realm: "凡人" }, w.sheets, 1, "recruit");
  const target = o.members[0].name;
  w.ext.acquaintances = [{ a: me, b: target, round: 1, from: "seen" }];
  const { guards } = gateAction(w, o, action, target);
  const c: GateContext & { gateDefense: GateBattle["defense"] } = {
    sagaId: "saga",
    sessionId: "s",
    round: 1,
    me,
    sheets: w.sheets,
    items: w.items,
    ext: w.ext,
    gateDefense: { orderId: o.id, target, intent: action, fielded: guards },
  };
  const b = begin(c, { left: [me], right: guards });
  return { c, b, o, w, target };
}
function attack(c: GateContext, b: Exchange) {
  const enemy = b.fighters.find((f) => f.side === "right" && f.hp > 0 && !f.out)!;
  return step(c, b, { kind: "attack", battleId: b.id, revision: b.revision, target: enemy.id });
}
it("回战阵入口仅指向本门本回合尚未结束的山门战斗", () => {
  const { w, o, b } = open("屠宗", 9);
  const fighting = () => sectView(w, o, () => true)?.fighting;
  expect(fighting()).toBe(true);
  expect(sectView(w, { ...o, id: "旁门" }, () => true)?.fighting).toBe(false);
  w.round++;
  expect(fighting()).toBe(false);
  w.round--;
  delete b.defense;
  expect(fighting()).toBe(false);
});

it("攻山九席，击倒后新援入队，血气与旧队列延续，未到场者不透出", () => {
  const { c, b, w } = open("屠宗", 11);
  const screen = view(c, b);
  expect(new Set(formationSlots(9, screen.fighters)).size).toBe(9);
  expect(JSON.stringify(screen)).not.toContain("后援10");
  b.fighters[0].hp = 47;
  b.fighters[1].hp = 1;
  const first = b.fighters[1].name;
  const next = attack(c, JSON.parse(JSON.stringify(b)));
  expect(next.fighters[0].hp).toBe(47);
  expect(next.fighters[1].name).not.toBe(first);
  expect(w.sheets[first].dead).toBe(true);
  expect(next.queue).toContain(next.fighters[1].id);
  expect(next.result).toBeUndefined();
  expect(() => step(c, next, { kind: "advance", battleId: b.id, revision: 0 })).toThrow();
});
it("全员倒下才停业；擒人另按胜负落卡与行囊", () => {
  for (const intent of ["屠宗", "擒人"]) {
    const { c, b, o, w, target } = open(intent, 7);
    for (const f of b.fighters.slice(1)) f.hp = 0;
    b.fighters[1].hp = 1;
    const won = attack(c, b);
    expect(won.outcome).toBe("left");
    if (intent === "屠宗") {
      expect(o.society!.fallen).toBe(true);
      expect(o.society!.buildings.every((x) => x.state === "停用")).toBe(true);
    } else {
      expect(w.sheets[target].battleCaptive.holder).toBe(w.me);
      expect(c.items.some((i) => i.captiveId === w.sheets[target].battleCaptive.id)).toBe(true);
      expect(o.society!.fallen).toBeFalsy();
    }
  }
});
it("守卫换班后，原先被击倒的人留在战录，九席只显示现阵，候补不透名",()=>{
  const {c,b}=open("窃银",11);
  const first=b.fighters[1].name;
  b.fighters[1].hp=1;
  const next=attack(c,JSON.parse(JSON.stringify(b)));
  const replacement=next.fighters[1].name;
  expect(replacement).not.toBe(first);
  const record=ledger(c,next);
  expect(record.formation?.fighters).toHaveLength(9);
  expect(record.right).toHaveLength(9);
  expect(record.right[0]).toBe(first);
  expect(record.right).toContain(replacement);
  expect(record.hp[first]).toBe(0);
  expect(record.title).toContain(first);
  expect(JSON.stringify(record)).not.toContain("后援10");
  const completed={...record,status:"finished" as const,result:"来人退走。"};
  expect(battleFactsOf(completed)[0].line).toMatch(/^山门交锋/);
});
it("蒙面守卫退下后，战录继续用当时的称呼",()=>{
  const {c,b}=open("窃银",10);
  const name=b.fighters[1].name;
  c.sheets[name].marketMask={source:'黑市',paid:16,worn:true,round:1};
  b.fighters[1].masked=true;
  b.fighters[1].name="蒙面客·乙";
  b.fighters[1].hp=1;
  const next=attack(c,JSON.parse(JSON.stringify(b)));
  const record=ledger(c,next);
  expect(record.right).toContain("蒙面客·乙");
  expect(record.right).not.toContain(name);
  expect(record.knownBy).not.toContain(name);
});
