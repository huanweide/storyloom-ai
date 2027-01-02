import { expect, it, vi } from "vitest";
vi.mock("@/lib/prisma",()=>({prisma:{}}));
import { applyWorldPatchToSheet } from "./game-engine";
import { bodyState, bodyMessages, possibleOptions } from "./body-state";
import { extractWorldPatch } from "./world-status";
import { ailmentsOf } from "./battle-profile";

it("身体补丁独立落卡，再交给正文、判定和战斗",()=>{
  const input={status:{hp:80,location:"渡口"},attire:{restraints:["blindfold"],worn:{}}};
  const {patch}=extractWorldPatch('她中毒昏倒。<world_patch>{"conditions":{"poisoned":true,"unconscious":true},"attire":{"pose":"lie"}}</world_patch>');
  const result=applyWorldPatchToSheet(input,patch,"她中毒昏倒。","沈青");
  expect(result.sheet.status).toEqual({...input.status,unconscious:true,poisoned:true});
  expect(result.sheet.attire.pose).toBe("lie");
  expect(ailmentsOf(result.sheet,100).some(v=>v.kind==="poison")).toBe(true);
  const next=applyWorldPatchToSheet(result.sheet,{conditions:{unconscious:false}},"沈青醒了。","沈青");
  expect(bodyState(next.sheet)).toMatchObject({blind:true,unconscious:false,poisoned:true});
});
it("生成期间的新限制与姿态优先；明确重绑不能被早先的解除句覆盖",()=>{
  const start={pose:"stand",restraints:[]};
  const latest={pose:"sit",restraints:["blindfold"]};
  const a=applyWorldPatchToSheet({attire:latest},{initialAttire:start,attire:{pose:"kneel",clearAllRestraints:true}},"你取下眼罩。","沈青");
  expect(a.sheet.attire).toEqual(latest);
  const b=applyWorldPatchToSheet({attire:start},{attire:{addRestraint:["blindfold"]}},"你摘下眼罩。","沈青");
  expect(bodyState(b.sheet).blind).toBe(true);
});
it("最终系统层保留约束，用户末尾核对，并过滤不可行选项",()=>{
  const me={attire:{restraints:["blindfold","gag"]}};
  const [sys,user]=bodyMessages("旧世界与文风","本轮动作","甲",me);
  expect(sys.role).toBe("system");
  expect(sys.content).toContain("视线被遮断");
  expect(sys.content).toContain("惊讶");
  expect(user.role).toBe("user");
  expect(user.content).toMatch(/本轮动作[\s\S]*身体核对/);
  expect(possibleOptions(me,[{index:1,text:"看清他的脸"},{index:2,text:"侧耳听声"}]).map(o=>o.text)).toEqual(["侧耳听声","等待"]);
  expect(possibleOptions({unconscious:true},[{index:1,text:"打量来人"}])).toEqual([{index:1,text:"等待救援"}]);
});
