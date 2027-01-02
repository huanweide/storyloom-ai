import { describe, expect, it } from "vitest";
import { ATTIRE_POSES, normalizeAttire } from "./attire";
import { applyAttirePatch, buildWorldPatchInstruction, extractWorldPatch, inferNarrativeAttirePatch, inferTownNarrativePatch } from "./world-status";

describe("回合身体状态回执", () => {
  it("只有三种布尔状态可以升降，不允许模型改气血和其余人物字段", () => {
    const { patch, cleanText } = extractWorldPatch('落地。<world_patch>{"conditions":{"unconscious":false,"poisoned":true,"immobilized":"true","hp":88},"attire":{"pose":"kneel","addRestraint":["wrist","unknown"]}}</world_patch>');
    expect(cleanText).toBe("落地。");
    expect(patch?.conditions).toEqual({unconscious:false,poisoned:true});
    expect(applyAttirePatch({},patch?.attire)).toMatchObject({pose:"kneel",restraints:["wrist"]});
    expect(extractWorldPatch('<world_patch>{"conditions":{"unconscious":0}}</world_patch>').patch?.conditions).toBeUndefined();
    const help = buildWorldPatchInstruction();
    for(const key of ["unconscious","poisoned","immobilized",...ATTIRE_POSES]) expect(help).toContain(key);
  });

  it("只接受已有姿势，字符串 false 不得清空束缚", () => {
    const current = normalizeAttire({pose:"sit",restraints:["ankle"]});
    for (const pose of ATTIRE_POSES) expect(applyAttirePatch(current,{pose}).pose).toBe(pose);
    const {patch}=extractWorldPatch('<world_patch>{"attire":{"pose":"任意字","clearAllRestraints":"false"}}</world_patch>');
    expect(applyAttirePatch(current,patch?.attire)).toMatchObject({pose:"sit",restraints:["ankle"]});
  });

  it("口球有双份记录时一起移除，保留独立来源和无关物件",()=>{
    const a=normalizeAttire({insertables:[{name:"口球",where:"mouth"},{name:"封喉符",where:"mouth"}],restraints:["gag"]});
    const released=applyAttirePatch(a,{removeRestraint:["gag"]});
    expect(released.restraints).toEqual([]);
    expect(released.insertables.map(i=>i.name)).toEqual(["封喉符"]);
  });
  it("变化按字段合并，保留旧伤、旧毒来源、训练体力和并发写入",async()=>{
    const {applyBodyTransition}=await import("./body-transition");
    const old = { status:{injury:"擦伤",poison:"旧毒",unconscious:true},trainingState:{fainted:true} };
    expect(applyBodyTransition(old,{unconscious:true})).toBe(old);
    expect(applyBodyTransition(old,{poisoned:false})).toBe(old);
    const next=applyBodyTransition(old,{unconscious:false,poisoned:true});
    expect(next.status).toEqual({injury:"擦伤",poison:"旧毒",unconscious:false,poisoned:true});
    expect(next.trainingState).toBe(old.trainingState);
    expect(old.status.unconscious).toBe(true);
    expect(applyBodyTransition(next,{poisoned:false,unconscious:true},old)).toBe(next);
    expect(applyBodyTransition(next,{immobilized:true},old).status.immobilized).toBe(true);
  });

  it("迟到的姿势与全解不能覆盖手动改变的姿势或束缚",async()=>{
    const {protectBodyPatch}=await import("./body-transition");
    const old=normalizeAttire({pose:"kneel",restraints:["wrist","collar"]});
    const current=normalizeAttire({pose:"sit",restraints:["blindfold","collar"]});
    const safe=protectBodyPatch(current,old,{pose:"stand",clearAllRestraints:true,addRestraint:["wrist","ankle"]});
    expect(applyAttirePatch(current,safe)).toMatchObject({pose:"sit",restraints:["blindfold","ankle"]});
    expect(protectBodyPatch(current,old,{pose:"lie",removeRestraint:["blindfold"]})).toBeUndefined();
    expect(protectBodyPatch(current,old,{pose:"lie",wear:[],remove:[]})).toBeUndefined();
  });

  it("城镇对话和正文共用解除规则，不因旁人取下自己的物品而改档",()=>{
    const base=normalizeAttire({restraints:["gag"]});
    expect(inferTownNarrativePatch("青鸾取下自己的口球。",base)).toBeNull();
    expect(inferTownNarrativePatch("“你取下口球。”",base)).toBeNull();
    expect(inferTownNarrativePatch("周伯取下了你嘴里的口球。",base)?.attire?.removeRestraint).toEqual(["gag"]);
  });

  it("解除按人物和具体物件归属，不混淆普通绳缚与五花大绑",()=>{
    const active=normalizeAttire({restraints:["rope","bound","blindfold"]});
    expect(inferNarrativeAttirePatch("你解开了五花大绑。",active,"沈青")).toEqual({removeRestraint:["bound"]});
    expect(inferNarrativeAttirePatch("沈青摘下自己的眼罩。",active,"沈青")).toEqual({removeRestraint:["blindfold"]});
    expect(inferNarrativeAttirePatch("你说要摘下自己的眼罩。",active,"沈青")).toBeNull();
    expect(inferNarrativeAttirePatch("沈青眼里的青鸾取下自己的眼罩。",active,"沈青")).toBeNull();
  });

  it("解除只认本人已发生的那件事，排除对白、疑问、其他人物和重绑",()=>{
    const current=normalizeAttire({restraints:["blindfold","gag"]});
    const infer=(line:string)=>inferNarrativeAttirePatch(line,current,"沈青");
    for(const line of ["她说：“沈青取下了眼罩。”","你取下了眼罩吗？","你想要取下眼罩。","青鸾的眼罩早已取下。","你替青鸾取下眼罩。","青鸾摘下她的眼罩。","沈青没有摘下眼罩。","你取下眼罩，又重新戴上眼罩。","你取下眼罩，又把眼罩系好。","沈青取下眼罩的念头消散了。","你摘下帽子时仍戴着眼罩。","沈青看到青鸾取下眼罩。","沈青摘下眼罩，又戴了回去。","你决定取下眼罩。","你摘下眼罩后又重新戴上。"]) expect(infer(line),line).toBeNull();
    expect(infer("青鸾取下了沈青的眼罩。")).toEqual({removeRestraint:["blindfold"]});
    expect(infer("沈青的眼罩已被取下。")).toEqual({removeRestraint:["blindfold"]});
    expect(infer("青鸾替沈青取下眼罩。")).toEqual({removeRestraint:["blindfold"]});
    expect(infer("你取下口球却仍戴着眼罩。")).toEqual({removeRestraint:["gag"]});
  });
});
