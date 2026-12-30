import { expect, it } from "vitest";
import { createSect, autonomousPlan, settleSects, sectAction, type SectWorld } from "./sect-life";
import { parseExtensions, serializeExtensions } from "./session-extensions";
import { sectView } from "./sect-view";
import { gateAction, influence, visitors } from "./sect-gate";
import { petition, workPetitions } from "./sect-petition";
import { council } from "./sect-council";
import { normalizeEconomy } from "./economy";
import { admit } from "./orders";

function setup(member = false) {
  const w: SectWorld = {
    session: "gate",
    round: 1,
    day: 1,
    me: "陆青",
    sheets: { 陆青: { name: "陆青", location: "平湖渡", skill: "剑法", age: 30 } },
    items: [],
    ext: parseExtensions({ places: { current: "平湖渡", known: ["平湖渡", "南津镇"] } }),
  };
  const plan = autonomousPlan(w, "问潮门", { base: "平湖渡", town: "南津镇" });
  if (member) plan.members[0].name = w.me;
  const o = createSect(
    w,
    { ...plan, emblem: { mark: "潮", tone: "朱", shape: "菱" } },
    member ? [w.me] : [],
  );
  o.sites[0].discoveredBy = [w.me];
  return { w, o, s: o.society! };
}
it("门徽、议决、与会人各自立场跨读档保留，未出席者无记忆", () => {
  const { w, o, s } = setup(true);
  expect(sectView(w, o, () => true)?.emblem.mark).toBe("潮");
  sectAction(w, o, "motion", "扩建听涛台");
  s.turns = 2;
  council(w, o);
  const e = parseExtensions(JSON.parse(JSON.stringify(serializeExtensions(w.ext))));
  expect(e.orders![0].society!.minutes?.at(-1)?.decision).toContain("扩建");
  expect(w.sheets[o.members[1].name].orderHistory.at(-1)).toContain("听涛台");
  expect(w.sheets[o.members[5].name].orderHistory.at(-1)).not.toContain("听涛台");
});
it("许愿待料，不可凭名称造属性，同拍不重复领料，完工落到装备与招式", () => {
  const { w, o, s } = setup(true);
  petition(w, o, "兵器", "无敌神剑");
  workPetitions(w, o);
  expect(w.items).toHaveLength(0);
  Object.assign(o.treasury.materials, { 精铁: 2, 炭: 1 });
  w.round++;
  workPetitions(w, o);
  const paid = o.silver;
  expect(paid).toBeLessThan(30);
  workPetitions(w, o);
  expect(o.silver).toBe(paid);
  expect(w.items.some((i) => i.craft)).toBe(false);
  w.round++;
  workPetitions(w, o);
  const weapon = w.items.find((i) => i.craft)!;
  expect(weapon.owner).toBe(w.me);
  expect(weapon.effect?.atk).toBeGreaterThan(0);
  expect(weapon.effect?.atk).toBeLessThan(10);
  expect(w.sheets[w.me].attire.worn.held.itemId).toBe(weapon.craft?.id);
  petition(w, o, "功法", "碧潮掌");
  for (let i = 0; i < 4; i++) {
    w.round++;
    workPetitions(w, o);
  }
  expect(w.sheets[w.me].moves).toContain("碧潮掌");
  expect(s.petitions?.at(-1)?.stage).toBe("已成");
});
it("名声随贸易和传承增长；访客有路可循，原卡入门不重建", () => {
  const { w, o, s } = setup();
  const low = influence(o);
  s.market.voyages = 6;
  s.lineage.manuscript = true;
  expect(influence(o)).toBeGreaterThan(low);
  w.sheets.石明 = {
    name: "石明",
    location: s.town,
    goal: "投师拜入问潮门",
    age: 32,
    skill: "水战",
    realm: "金丹",
    keepsake: "旧佩",
  };
  visitors(w, o);
  expect(w.sheets.石明.orderId).toBeUndefined();
  for (let i = 0; i < 5; i++) {
    w.round++;
    s.turns++;
    visitors(w, o);
  }
  expect(w.sheets.石明.orderId).toBe(o.id);
  expect(w.sheets.石明.keepsake).toBe("旧佩");
  expect(w.sheets.石明.foundingOath.agreed).toBe(true);
});
it("无人看守才可直接偷得，钱和物各自守恒，重试、异地与隐藏目标拒绝", () => {
  const { w, o } = setup();
  for (const p of o.members) w.sheets[p.name].injured = true;
  w.ext.economy = { ...normalizeEconomy(undefined), wallet: { amount: 0, currency: "银两" } };
  gateAction(w, o, "窃银");
  expect(o.silver + w.ext.economy!.wallet.amount).toBe(30);
  expect(() => gateAction(w, o, "窃银")).toThrow();
  w.round++;
  const stock = o.treasury.materials.木料;
  gateAction(w, o, "窃料", "木料");
  expect(o.treasury.materials.木料).toBe(stock - 1);
  expect(w.items.find((i) => i.name === "木料")?.owner).toBe(w.me);
  w.round++;
  expect(() => gateAction(w, o, "擒人", o.members[1].name)).toThrow();
  w.ext.places!.current = "山外";
  expect(() => gateAction(w, o, "窃银")).toThrow();
});
it("NPC 在玩家离场后可偷取真实库银；没有得知驻地时不能远程取走", () => {
  const { w, o, s } = setup();
  w.ext.places!.current = "山外";
  for (const p of o.members) w.sheets[p.name].injured = true;
  w.sheets.盗客 = { name: "盗客", age: 33, goal: "盗取库银", location: "别处" };
  visitors(w, o);
  expect(o.silver).toBe(30);
  w.sheets.盗客.location = o.base;
  w.round++;
  s.turns++;
  visitors(w, o);
  expect(o.silver).toBeLessThan(30);
  expect(w.sheets.盗客.money + o.silver).toBe(30);
});
it("开战只取在场门人，增援不复活离场者，普通读档没有未知人名", () => {
  const { w, o } = setup();
  for (let i = 0; i < 4; i++)
    admit(
      o,
      { name: "援兵" + i, skill: "刀法", realm: "金丹", motive: "守门" },
      w.sheets,
      w.round,
      "recruit",
    );
  w.sheets.援兵3.dead = true;
  const gate = gateAction(w, o, "屠宗");
  expect(gate.guards).toHaveLength(8);
  expect(gate.guards).not.toContain("援兵3");
  expect(JSON.stringify(sectView(w, o, () => true))).not.toContain("援兵3");
});
it("NPC 可自主立愿与履约，旧档无新字段也照常运转", () => {
  const { w, o, s } = setup();
  w.ext.places!.current = "南津镇";
  delete s.petitions;
  for (let i = 0; i < 18; i++) {
    w.round++;
    w.day++;
    settleSects(w);
  }
  expect(o.society!.petitions?.some((x) => x.by !== w.me && x.stage === "已成")).toBe(true);
});

it("补料按缺口付款，工银另留，不能采购两次或靠撤愿复制库存", () => {
  const { w, o } = setup(true);
  petition(w, o, "兵器", "秋水");
  o.treasury.materials.精铁 = 1;
  expect(sectAction(w, o, "采买", "")).toContain("已入库");
  expect(o.silver).toBe(18);
  expect(o.treasury.materials.精铁).toBe(2);
  expect(() => sectAction(w, o, "采买", "")).toThrow();
  expect(o.silver).toBe(18);
  workPetitions(w, o);
  expect(o.silver).toBe(12);
  expect(() => sectAction(w, o, "撤愿", "")).toThrow();
});
it("未得本门议决和许愿记录的访客，只可看门口公开消息", () => {
  const { w, o, s } = setup();
  s.news.push("堂中收下了暗河刀的呈帖。");
  expect(JSON.stringify(sectView(w, o, () => true))).not.toContain("暗河刀");
});

it("掌门愿单优先于日常锻造，宝器入库后只能提领一次", () => {
  const { w, o, s } = setup(true);
  o.treasury.silver = o.silver = 80;
  Object.assign(o.treasury.materials, { 精铁: 2, 炭: 1 });
  sectAction(w, o, "许愿", "兵器：回澜剑");
  for (let i = 0; i < 2; i++) {
    w.round++;
    w.day++;
    settleSects(w);
  }
  expect(w.items.some((i) => i.owner === w.me && i.name === "回澜剑")).toBe(true);
  petition(w, o, "宝物", "照水镜");
  workPetitions(w, o);
  w.round++;
  workPetitions(w, o);
  expect(s.vault?.[0]?.name).toBe("照水镜");
  gateAction(w, o, "领宝");
  expect(() => gateAction(w, o, "领宝")).toThrow();
  expect(w.items.filter((i) => i.name === "照水镜")).toHaveLength(1);
});
it("无钱不得采买，跨宗不得代领", () => {
  const { w, o } = setup(true);
  petition(w, o, "兵器", "问潮刀");
  o.silver = o.treasury.silver = 1;
  expect(() => sectAction(w, o, "采买", "")).toThrow();
  expect(o.treasury.materials.精铁).toBeUndefined();
  w.sheets[w.me].orderId = "外派";
  expect(() => gateAction(w, o, "领宝")).toThrow();
});
