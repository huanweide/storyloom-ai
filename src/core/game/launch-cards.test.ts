import { expect, it } from "vitest";
import { buildSagaPayload } from "./world-setup";
import type { AdoptedItem } from "@/core/explore/types";

const role = (name: string): AdoptedItem => ({id:name, title:name, name, content:name+"是守灯人", kind:"character", step:"protagonist", timestamp:1});
it("手选第二张人物卡，姓名和人设一起进入开局", () => {
  const p = buildSagaPayload([role("苏晴"), role("林舟")], {playAsCardId:"林舟"});
  expect(p.playAsName).toBe("林舟");
  expect(p.characters[0]).toMatchObject({name:"林舟", background:"林舟是守灯人"});
});
it("开局保留直注卡的零层和完整正文", () => {
  const content = "灯塔".repeat(300);
  const p = buildSagaPayload([{id:"rule", title:"夜雾",content, step:"worldview",kind:"world",depth:0,timestamp:1}]);
  expect(p.lore[0]).toMatchObject({depth:0,content});
});

it("地图卡正文只提取层级，地名不重复，细节仍留在原卡", () => {
  const content = "地理层级：青洲大陆东岸 > 雾港 > 北岬灯塔。灯塔坐落于雾港以北。";
  const p = buildSagaPayload([{id:"map",title:"北岬灯塔",content,step:"map",category:"geography",kind:"world",timestamp:1}]);
  expect(p.geoChain).toBe("青洲大陆东岸 > 雾港 > 北岬灯塔");
  expect(p.lore[0].content).toBe(content);
});
