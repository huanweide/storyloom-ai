import { describe, expect, it } from "vitest";
import type { GameItem } from "./types";
import {
  mentionedRelic, applyCityRelicChange, cityRelicById, cityRelicHints, seedCityRelics, transferCityRelic,
} from "./city-relic";
import { applyFrontendItemChanges } from "./reconcile";
import { buildUnifiedInventory } from "./unified-inventory";
import { normalizeBlackMarketShop, settleConsignmentRound } from "./black-market-shop";
import { mergeExtensions, parseExtensions } from "./session-extensions";

const spec = { name: "鹤纹银扣", mark: "边缘有两道短刻痕" };
function sample() {
  const sheets: Record<string, any> = {
    江榆: { origin: "town-resident", streetId: "舟7", secret: "前来寻亲" },
    方遥: { origin: "town-resident", streetId: "坊8" },
    店主: { origin: "town-night", streetId: "茶摊" },
  };
  const items: GameItem[] = [];
  seedCityRelics(items, sheets, 3, ["江榆"], spec);
  const id = sheets.江榆.cityRelicId as string;
  return { sheets, items, id };
}

describe("随身旧物", () => {
  it("首遇青瓷片保留原名，不替换成未出现的物品",()=>{
    const line="魏瑶光的手指摩挲着桌上的一枚残缺青瓷片。"
    const sh={魏瑶光:{origin:"town-resident",streetId:"舟7"}}
    const proposal=mentionedRelic(line,{name:"残缺青瓷片",mark:"有一条窑裂。"},sh)
    expect(proposal?.name).toBe("残缺青瓷片")
    const items:GameItem[]=[]
    seedCityRelics(items,sh,1,["魏瑶光"],proposal)
    expect(items.map(i=>i.name)).toEqual(["残缺青瓷片"])
    expect(mentionedRelic(line,{name:"双鱼铜镜",mark:"底沿嵌着三点青釉"},sh)).toBeUndefined()
  })
  it("只发给指定人物，读档、重进、离手和销毁后均不补发", () => {
    const { items, sheets, id } = sample();
    expect(items).toHaveLength(1);
    expect(cityRelicById(items, id)).toMatchObject({ name: spec.name, quantity: 1, owner: "江榆" });
    expect(seedCityRelics(items, sheets, 4, ["店主", "江榆", "江榆"])).toBe(0);
    expect(transferCityRelic(items, id, "江榆", "主角", 5)).toBe(true);
    const saved = JSON.parse(JSON.stringify(items));
    delete sheets.江榆.cityRelicId;
    expect(seedCityRelics(saved, sheets, 6, ["江榆"])).toBe(0);
    expect(sheets.江榆.cityRelicId).toBe(id);
    expect(seedCityRelics([], sheets, 8, ["江榆"])).toBe(0);
  });

  it("同名候选各有标识，隐情、姓名和契据不作为公开外观", () => {
    const { items, sheets, id } = sample();
    seedCityRelics(items, sheets, 3, ["方遥"], spec);
    expect(items[0].name).not.toBe(items[1].name);
    expect(sheets.方遥.cityRelicId).not.toBe(id);
    const other = sample();
    seedCityRelics(other.items, other.sheets, 5, ["方遥"], { name: "江榆定情玉佩", mark: "刻有妻子的名字" });
    expect(JSON.stringify(other.items)).not.toMatch(/定情|妻子|秘密|寻亲/);
  });

  it("转手保留旧物原貌与编号，重复获得、超量、错误来源和重复回执不增发", () => {
    const { items, id } = sample();
    const gain = { operation: "gain", name: spec.name, owner: "主角" };
    expect(applyCityRelicChange(items, gain, 4)).toBe(true);
    expect(transferCityRelic(items, id, "方遥", "主角", 4)).toBe(false);
    const change = { ...gain, operation: "transfer", fromOwner: "江榆" };
    applyCityRelicChange(items, { ...change, quantity: 2 }, 4);
    expect(items[0].owner).toBe("江榆");
    const moved = applyFrontendItemChanges(items, [change, change, gain], 5);
    expect(items[0].owner).toBe("江榆");
    expect(moved).toHaveLength(1);
    expect(cityRelicById(moved, id)).toMatchObject({ owner: "主角", from: "江榆", fromRound: 5 });
    expect(buildUnifiedInventory({items:moved,owner:"主角"})[0]).toMatchObject({id,description:spec.mark});
    expect(transferCityRelic(moved, id, "主角", "方遥", 6)).toBe(true);
    expect(cityRelicById(moved, id)?.description).toBe(spec.mark);
    expect(applyCityRelicChange(moved,{...gain,name:"一瓶酒"},7)).toBe(false);
  });

  it("无关者不知旧主，隐匿时不提示，在场旧主只可能认出特征", () => {
    const {items, sheets, id} = sample();
    expect(cityRelicHints(items, sheets, ["江榆"], "主角")).toContain(spec.mark);
    transferCityRelic(items, id, "江榆", "方遥", 5);
    expect(cityRelicHints(items, sheets, ["方遥"], "主角")).not.toMatch(/江榆|寻亲|舟7/);
    expect(cityRelicHints(items, sheets, ["江榆"], "主角")).toBe("");
    expect(cityRelicHints(items, sheets, ["江榆","方遥"], "主角")).toContain("可能认得");
    items[0].hidden=true;
    expect(cityRelicHints(items, sheets, ["江榆","方遥"], "主角")).toBe("");
  });

  it("寄售记录读档仍指向同一件原物，正文不能再取走寄售物", () => {
    const {items,id}=sample();
    const shop=normalizeBlackMarketShop({});
    transferCityRelic(items,id,"江榆","黑市寄售·s1",4);
    shop.shelf.push({
      id:"s1", name:spec.name, cityRelicId:id, category:"goods", rarity:"fine",
      askPrice:50, marketValue:60, qty:1, listedRound:4, appeal:70,
    });
    const saved=parseExtensions(mergeExtensions({}, {blackMarketShop:shop}));
    const result=settleConsignmentRound({shop:saved.blackMarketShop!,currentRound:5,rollFn:()=>0});
    expect(result.receipts[0]).toMatchObject({cityRelicId:id,shelfId:"s1"});
    expect(result.shop.shelf).toEqual([]);
    applyCityRelicChange(items,{operation:"transfer",name:spec.name,owner:"主角"},5);
    expect(items[0].owner).toBe("黑市寄售·s1");
  });
});
