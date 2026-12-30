import { expect, it } from "vitest";
import { townEncounter } from "./town-encounter";
import { visitTime,visitView } from "./town-visit";

it("普通行动可能平静，主动留意可触发线索，关门后只在门外",()=>{
 const base={townVisit:{venue:"merchant-street",room:"shop"}};
 const open=visitView({...base,clock:{day:1,period:1,clockVersion:2}},"我",{});
 const shut=visitView({...base,clock:{day:1,period:5,clockVersion:2}},"我",{});
 expect(townEncounter(open,"走走",.75)).toBe("");
 expect(townEncounter(open,"留意此地的动静",.75)).toContain("线索");
 expect(townEncounter(shut,"留意此地的动静",0)).toContain("门外");
 expect(townEncounter(open,"想休息",.01)).toBe("");
 expect(townEncounter({...open,people:["甲"],sleeping:["甲"]},"留意此地的动静",.95)).not.toContain("甲");
});
it("新一轮只写入当前门牌，普通行动不产生推演记录",()=>{
 const first=visitTime({townVisit:{venue:"market",room:"tea"}},1,2);
 const next=visitTime({...first,townVisit:{...first.townVisit,room:"watch"}},1,3);
 expect(visitView(next,"我",{}).roomRounds).toEqual([3]);
 const back=visitTime({...next,townVisit:{...next.townVisit,room:"tea"}},1);
 expect(visitView(back,"我",{}).roomRounds).toEqual([2]);
 expect(visitView(visitTime(back,1,2),"我",{}).roomRounds).toEqual([2]);
});
