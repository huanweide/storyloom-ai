import { dungeonScene } from "./dungeon-scene";
import { describe, expect, it } from "vitest";
import { destinationOf, checkSearch, chooseParty, readyToTravel, trailStatus } from "./dungeon-trail";

describe("地牢口供的地点和同行", () => {
  const clue = { claim:"去临江渡的旧船找匣子", about:"船家" };
  const arrived = { destination:"临江渡", party:["云汐"], origin:"城门", session:"甲" };
  it("旧口供优先明确地名，牵涉人名不当作地名", () => {
    expect(destinationOf(clue, ["江渡","临江渡"])).toBe("临江渡");
    expect(destinationOf(clue, [])).toBe("");
  });
  it("不借内情引入地点，保留新地名", () => {
    expect(destinationOf({...clue, destination:"密室"}, [])).toBe("");
    expect(destinationOf({claim:"我不知道",about:"密室",destination:"密室"},["密室"])).toBe("");
    expect(destinationOf({...clue, destination:"临江渡"}, [])).toBe("临江渡");
  });
  it("独行、结伴都不能伪造队员", () => {
    expect(chooseParty([], ["云汐"])).toEqual([]);
    expect(chooseParty(["云汐"], ["云汐"])).toEqual(["云汐"]);
    expect(chooseParty(["冒名"], ["云汐"])).toBeNull();
    expect(chooseParty(["云汐","云汐"], ["云汐"])).toBeNull();
  });
  it("未出发、读到别局的地点、中途转场都不能寻找", () => {
    expect(checkSearch(undefined, "甲","临江渡",[])).toBeTruthy();
    expect(checkSearch(arrived, "乙","临江渡",["云汐"])).toBeTruthy();
    expect(checkSearch(arrived, "甲","城门",["云汐"])).toBeTruthy();
  });
  it("同伴离队需重新选人，抵达才许可", () => {
    expect(checkSearch(arrived,"甲","临江渡",[])).toContain("离队");
    expect(checkSearch(arrived,"甲","临江渡",["云汐"])).toBe("");
  });
});

it.each([["青萝宗","sect"],["桃花宗柳溪村","village"],["清水村子","village"],["柳溪村陈家老屋","house"],["陈家房子","house"],["碧水河","river"],["红叶渡口","river"],["星河浮空城","sky-isle"],["落日林","forest"],["古战场","ruins"],["落星峰","wilds"],["栖云城门","town"],["玉泉圣地","sanctum"],["西山兵营","stronghold"]])("%s 按当前位置配图",(place,kind)=>{
  expect(dungeonScene(place)).toBe(kind);
});

it("尚在途中不能寻找，实际停靠才能确认位置",()=>{
  expect(trailStatus({to:"海城"},"河口").onRoad).toBe(true);
  expect(trailStatus({waypoint:"河口"},"海城").onRoad).toBe(true);
  expect(trailStatus({waypoint:"河口"},"河口")).toEqual({travelling:true,onRoad:false});
  expect(trailStatus(undefined,"河口")).toEqual({travelling:false,onRoad:false});
});
it("人物卡和关系状态均能阻止不具行动能力的角色出发",()=>{
  expect(readyToTravel({})).toBe(true);
  for(const person of [{dead:true},{relationState:{dead:true}},{relationState:{imprisoned:true}},
    {trainingState:{fainted:true}},{trainingState:{health:30}},{pendingFinish:{}}])expect(readyToTravel(person)).toBe(false);
});
