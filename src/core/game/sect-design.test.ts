import { it, expect } from "vitest";
import { autonomousPlan, createSect, type SectWorld } from "./sect-life";
import { parseExtensions } from "./session-extensions";
import { workPetitions, shortfall, purchase } from "./sect-petition";
import { draftDesign, commissionDesign } from "./sect-design";
import { roomScene } from "./sect-scene";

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
  const o = createSect(w, { ...plan, emblem: { mark: "潮", tone: "朱", shape: "菱" } }, member ? [w.me] : []);
  o.sites[0].discoveredBy = [w.me];
  return { w, o, s: o.society! };
}
const brief = "我要造一把能够留下持续毒性伤害、使对方软绵无力的软剑";
function order(skill: number) {
  const { w, o, s } = setup(true);
  const maker = s.buildings.find((b) => b.kind === "forge")!.keeper!;
  Object.assign(w.sheets[maker], { craftSkill: skill, craftKnowledge: skill });
  o.silver = o.treasury.silver = 100;
  return { w, o, s, maker };
}
async function finish(skill: number) {
  const x = order(skill),
    { w, o, maker } = x;
  const draft = await draftDesign("兵器", "", brief, async () => {
    throw Error("offline");
  });
  commissionDesign(w, o, "锻造坊", maker, draft);
  expect(w.items).toHaveLength(0);
  expect(shortfall(o, w.me)?.total).toBeGreaterThan(20);
  purchase(w, o);
  workPetitions(w, o);
  w.round++;
  workPetitions(w, o);
  return x;
}
it("实物由在场匠人做成，同一份软剑委托有失败、部分成功和完整成品", async () => {
  const bad = await finish(6),
    average = await finish(48),
    good = await finish(94);
  expect(bad.s.petitions?.at(-1)?.stage).toBe("中止");
  expect(bad.w.items.some((x) => x.craft)).toBe(false);
  const made = (w: SectWorld) => w.items.find((i) => i.craft) as any;
  expect(made(average.w).battleTraits).toHaveLength(1);
  expect(made(good.w).battleTraits.map((x: any) => x.kind)).toEqual(["毒伤", "虚弱"]);
  expect(made(good.w).name).toContain("软剑");
  expect(made(good.w).craft.maker).toBe(good.maker);
  expect(good.w.sheets[good.w.me].attire.worn.held.itemId).toBe(made(good.w).craft.id);
});
it("委托绑定真实在场人物，离场不换人代造，不因重读多付工钱", async () => {
  const { w, o, maker } = order(88);
  const draft = await draftDesign("兵器", "青蛇", brief);
  expect(() => commissionDesign(w, o, "制衣坊", maker, draft)).toThrow();
  expect(() => commissionDesign(w, o, "锻造坊", "无名人", draft)).toThrow();
  expect(roomScene(w, o, "锻造坊").actors[0].name).toBe(maker);
  commissionDesign(w, o, "锻造坊", maker, draft);
  purchase(w, o);
  w.sheets[maker].injured = true;
  const money = o.silver;
  workPetitions(w, o);
  expect(o.silver).toBe(money);
  w.sheets[maker].injured = false;
  workPetitions(w, o);
  const paid = o.silver;
  workPetitions(w, o);
  expect(o.silver).toBe(paid);
});
it("自由物件和反向要求可表达，模型伪造数值和不在目录中的机制不能进战阵", async () => {
  const d = await draftDesign("器物", "听潮铃", "要一只可以记录三天潮水声的铃，别带毒", async () =>
    JSON.stringify({ name: "神剑", traits: ["秒杀", "提速"], damage: 9999 }),
  );
  expect(d.name).toBe("听潮铃");
  expect(d.traits).not.toContain("毒伤");
  expect(d.traits).not.toContain("秒杀");
  expect(d).not.toHaveProperty("damage");
  const a = await draftDesign("功法", "青松心法", "回气、护体");
  const { w, o } = order(100);
  const teacher = roomScene(w, o, "藏经阁").actors[0].name;
  Object.assign(w.sheets[teacher], { craftSkill: 100, craftKnowledge: 100 });
  commissionDesign(w, o, "藏经阁", teacher, a);
  if (shortfall(o, w.me)?.total) purchase(w, o);
  workPetitions(w, o);
  w.round++;
  workPetitions(w, o);
  expect(w.sheets[w.me].sectArts["青松心法"]).toHaveLength(2);
  expect(o.society!.manuals?.[0].name).toBe("青松心法");
});

it("同门主动许愿，付足缺料钱和工钱后再出剑", () => {
  const { w, o, s, maker } = order(95);
  s.turns = 6;
  for (const person of Object.values(w.sheets))
    if (person.name !== w.me) person.goal = "我想要一把能留下持续毒伤、使人无力的软剑";
  o.treasury.materials = {};
  workPetitions(w, o);
  const p = s.petitions![0];
  expect(p.by).not.toBe(w.me);
  expect(p.kind).toBe("兵器");
  expect(p.stage).toBe("试制");
  expect(o.silver).toBe(66);
  w.round++;
  s.turns++;
  workPetitions(w, o);
  const made = w.items.find((i) => i.owner === p.by && i.craft?.maker === maker)!;
  expect((made as any).battleTraits.map((t: any) => t.kind)).toEqual(["毒伤", "虚弱"]);
  expect(o.silver).toBe(66);
});
it("成品保留原话，和匠人实际做出的效果分开标注", async () => {
  const { w } = await finish(90);
  const item = w.items.find((i) => i.craft)!;
  expect(item.description).toContain(brief);
  expect(item.description).toContain("毒伤、虚弱");
});
it("宗门匠师按已学锻造接单，未结业的本领和无关功法不能顶替", async () => {
  const forge = async (name: string, studying = false) => {
    const { w, o, s } = setup(true);
    const maker = s.buildings.find((b) => b.kind === "forge")!.keeper!;
    const card = w.sheets[maker];
    card.powerPanel.arts = [{ name, mastery: "熟习" }];
    if (studying) card.study = { lessons: [{ name, source: "manual", xp: 1, need: 3 }] };
    o.silver = o.treasury.silver = 100;
    const design = await draftDesign("兵器", "青篁软剑", brief);
    commissionDesign(w, o, "锻造坊", maker, design);
    purchase(w, o);
    workPetitions(w, o);
    w.round++;
    workPetitions(w, o);
    return w.items.find((i) => i.craft)?.battleTraits?.map((t) => t.kind);
  };
  expect(await forge("烈火刀法与锻造")).toEqual(["毒伤"]);
  expect(await forge("锻造", true)).toEqual([]);
  expect(await forge("炼气心法")).toEqual([]);
  expect(await forge("刺绣")).toEqual([]);
});
