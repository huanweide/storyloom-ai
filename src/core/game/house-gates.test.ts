import {it,expect} from "vitest";
import {brothelSheetsSeed,emptyBrothelState,ensureBrothelCast,normalizeBrothelState} from "./brothel";
import {visitAction,visitState} from "./town-visit";
import {towerStep,towerView} from "./rain-tower";
import {rainPost} from "./workshop-presence";
import type {RainState} from "./rain-house";

function start():RainState {
 return {session:"front",round:2,me:"阿青",sheets:{...brothelSheetsSeed(),
  阿青:{status:{stamina:80},rainCareer:{tower:{sponsor:"九娘"}}}},
  ext:{justice:{masked:true},townBag:{面具:1},clock:{day:3,period:2,clockVersion:2},
   brothel:{...emptyBrothelState(),entered:true},townVisit:visitState({venue:"brothel",room:"hall"})}};
}

it("青楼旧驻场可识别，九娘不冒领听雨楼主头衔",()=>{
 const old={...brothelSheetsSeed(),九娘:{origin:"brothel-seed",role:"楼主",title:"听雨楼 · 楼主",
   status:{location:"听雨楼·花厅"},money:90,relationState:{history:["旧情"]}}};
 const {sheets,upgraded}=ensureBrothelCast(old);
 expect(sheets.九娘).toMatchObject({role:"青楼掌事",title:"青楼 · 掌事",money:90,
   relationState:{history:["旧情"]},status:{location:"青楼·花厅"}});
 expect(upgraded).toContain("九娘");
 expect(ensureBrothelCast(sheets).upgraded).toEqual([]);
 expect(old.九娘.role).toBe("楼主");
 expect(ensureBrothelCast({九娘:{role:"先生"}}).sheets.九娘.role).toBe("先生");
 expect(brothelSheetsSeed().九娘.role).toBe("青楼掌事");
 expect(rainPost({sheets,ext:{}},"九娘","落石镇")).toBe(true);
 expect(normalizeBrothelState({houseName:"听雨楼"})?.houseName).toBe("青楼");
 expect(normalizeBrothelState({houseName:"梨园"})?.houseName).toBe("梨园");
});
it("蒙面过花厅与后巷有盘问，雅间花阁浴房须摘面",()=>{
 const s=start();
 const enter=(room:string)=>visitAction(s.ext,s.me,s.sheets,{op:"enter",venue:"brothel",room},s.round,0.1);
 expect(enter("hall").msg).toContain("护院");
 expect(enter("alley").msg).toContain("盘问");
 for(const room of ["chamber","loft","bath"])expect(()=>enter(room)).toThrow("露面");
 expect(s.ext.townVisit.room).toBe("hall");
 s.ext.justice.masked=false;
 expect(enter("chamber").patch.townVisit.room).toBe("chamber");
});
it("九娘的引荐不绕过楼上验脸，暗门不会直接打开拍卖会",()=>{
 const s=start();
 const up=()=>towerStep(s,{op:"tower_stairs"});
 expect(up()).toContain("摘面");
 expect(towerView(s)?.upper).toBeUndefined();
 s.ext.justice.masked=false;
 up();
 s.ext.justice.masked=true;
 expect(towerStep(s,{op:"tower_answer",id:"sponsor"})).toContain("摘面");
 expect(towerView(s)?.upper).toBeUndefined();
 s.ext.justice.masked=false;
 if(towerView(s)?.place==="floor")up();
 towerStep(s,{op:"tower_answer",id:"sponsor"});
 expect(towerView(s)?.upper).toBeTruthy();
 s.ext.justice.masked=true;
 expect(towerView(s)?.upper).toBeUndefined();
});

