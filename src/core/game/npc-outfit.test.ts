import { expect, it } from "vitest";
import { issueKits, applyNpcGear, outfitContext, restartBag } from "./npc-outfit";
import { beforeBoon, undoBoons } from "./boon-history";
import { seedBoons } from "./boon";
import type { GameItem } from "./types";

function scenario() {
  const sheets = seedBoons({characters:[{ name: "江舟", background: "身份：行商。" }, {name: "柳青", background: "一位女侠。"}]}, "江舟");
  const items: GameItem[] = [{ name: "铜甲", source: "旧物", owner: "柳青", quantity: 1, category: "equipment", slot: "armor", acquiredRound: 0 }];
  return { sheets, items, hero: "江舟", present:["柳青"], narrative:"柳青听了劝，自己穿上铜甲。" };
}

it("只有主回合确认在场本人换装，取自她持有的物品，脱下可再穿，回滚复原", () => {
  const state = scenario();
  const { sheets, items } = state;
  const cmd = [{who:"柳青", slot:"armor", wear:"铜甲"}];
  const undo = beforeBoon(sheets, state.hero, undefined, undefined, state.present);
  expect(outfitContext(sheets, state.present, items)).toContain("铜甲");
  expect(applyNpcGear(state, cmd)).toEqual(["柳青穿上铜甲"]);
  expect(items[0].equipped).toBe(true);
  expect(sheets.柳青.attire.worn.armor.name).toBe("铜甲");
  const changes = undo();
  expect(applyNpcGear(state, cmd)).toEqual([]);
  state.narrative = "柳青卸下铜甲。";
  expect(applyNpcGear(state, [{who:"柳青", slot:"armor", remove:"铜甲"}])).toHaveLength(1);
  expect(items[0].equipped).toBe(false);
  expect(sheets.柳青.attire.off.armor).toBe("铜甲");
  state.narrative = "柳青穿上铜甲。";
  applyNpcGear(state, cmd);
  undoBoons(sheets, changes);
  expect(sheets.柳青.attire.worn.armor).toBeUndefined();
});

it("不在场、拒绝、只提议、别人的装备和虚构物品均不执行", () => {
  const state = scenario();
  const cmd = [{who:"柳青", slot:"armor", wear:"铜甲"}];
  for (const diff of [{present:[]},{narrative:"柳青不愿穿上铜甲。"},{narrative:"我劝柳青穿上铜甲。"},{items:[]},{items:[{...state.items[0],owner:"江舟"}]}]) {
    expect(applyNpcGear({...state,...diff}, cmd)).toEqual([]);
  }
});

it("独立重开首章恢复原卡物品，后续章节和已领过的档不会重发", () => {
  const snapshot = JSON.stringify({characters:[{name:"江舟", startBag:[{name:"银针",description:"随身暗器"}]}]});
  const card = {boonLedger:{sessions:[{id:"旧档",round:1}]}};
  expect(restartBag(snapshot, "江舟", card, "新档", 1).some(g => g.name === "银针")).toBe(true);
  expect(restartBag(snapshot, "江舟", card, "新档", 2)).toEqual([]);
  expect(restartBag(snapshot, "江舟", card, "旧档", 1)).toEqual([]);
});

it("初次建卡给随身行李，衣服另记，消耗后不补发", () => {
  const { sheets } = scenario();
  const bag: GameItem[] = [];
  sheets.柳青.initialPack = ["手札","图纸","长笛","玉瓶"];
  expect(issueKits(sheets, bag, "江舟", 1)).toBe(true);
  expect(bag.map(i=>i.name)).toEqual(["手札","图纸","长笛","玉瓶"]);
  bag.length=0;
  issueKits(sheets,bag,"江舟",2);
  expect(bag).toHaveLength(0);
});

it("换下建卡常服后可取回原件，换装不吞旧衣", () => {
  const state = scenario();
  const old = state.sheets.柳青.attire.worn.outer.name;
  state.items.push({name:"水纹斗篷", slot:"outer", source:"裁衣", acquiredRound:1, owner:"柳青",category:"equipment",quantity:1});
  state.narrative = "柳青换上水纹斗篷。";
  expect(applyNpcGear(state,[{who:"柳青",slot:"outer", wear:"水纹斗篷"}])).toHaveLength(1);
  expect(state.items.filter(i=>i.name===old)).toHaveLength(1);
  state.narrative = "柳青穿上" + old + "。";
  expect(applyNpcGear(state,[{who:"柳青",slot:"outer",wear:old}])).toHaveLength(1);
  expect(state.items.find(i=>i.name==="水纹斗篷")?.equipped).toBe(false);
});
