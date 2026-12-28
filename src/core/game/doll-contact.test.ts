import { CLOUD_SET, CLOUD_SLOTS, pinkLayersFromAttire } from "./pink-layers";
import { buildDungeonChatPrompt } from "./dungeon-chat";
import { normalizeTrainingState } from "./training-buttons";
import { markDetails } from "./mark-heal";
import {describe,it,expect} from "vitest";
import {createContactTrack, traceInk, traceWeight} from "./doll-contact";
import {addAttireMark} from "./mark-heal";
import {defaultAttire,normalizeAttire, type MarkPoint} from "./attire";

describe("动作接触和局部痕迹",()=>{
  it.each(["vagina","anus"] as const)("持续动作、同点重触发和独立的结束事件 %s",kind=>{
    const track=createContactTrack(),dt=1/60;
    let last=0,low=1,high=0;
    for(let i=0;i<1800;i++){
      const f=track.step(kind,Math.floor(i/300),{actorGauge:69,targetGauge:52},dt);
      if(i>1000){low=Math.min(low,f.depth);high=Math.max(high,f.depth)}
      expect(Math.abs(f.depth-last)).toBeLessThan(.005);
      expect(f.width>=0 && f.width<=f.radius).toBe(true);
      expect(f.dripAge).toBe(-1);
      last=f.depth;
    }
    expect(high-low).toBeGreaterThan(.04);
    expect(track.state.stage).toBe("loop");
    for(let i=0;i<60;i++)track.step(kind,7,{targetPeak:true},dt);
    expect(track.state.response).toBeGreaterThan(.5);
    expect(track.state.stage).toBe("loop");
    const stages=new Set(),depths=[];
    let dripped=false,open=false;
    for(let i=0;i<600;i++){
      const f=track.step(kind,8,{actorPeak:true},dt);
      stages.add(f.stage);
      if(i>45 && i<95)depths.push(f.depth);
      if(!f.tool && f.width>.002)open=true;
      if(f.dripAge>0)dripped=true;
    }
    expect([...stages]).toEqual(["hold","withdraw","recover","done"]);
    expect(Math.max(...depths)-Math.min(...depths)).toBeLessThan(.004);
    expect(dripped&&open).toBe(true);
    expect(track.state).toMatchObject({active:false,width:0,depth:0});
  });
  it("停止不触发结束事件，切换部位和穿回衣物均清空上次表现",()=>{
    const t=createContactTrack();
    for(let i=0;i<100;i++)t.step("anus",1,{},.05);
    for(let i=0;i<160;i++)expect(t.step("anus",1,{stopping:true},.05).dripAge).toBe(-1);
    expect(t.state.active).toBe(false);
    expect(t.step("vagina",2,{},.01).depth).toBeLessThan(.001);
    expect(t.step("none",2,{},.01)).toMatchObject({active:false,tool:false,width:0});
  });
  it("双方独立响应，无释放的结算不生成液滴",()=>{
    const t=createContactTrack();
    let a=0,b=0;
    for(let i=0;i<780;i++){
      const f=t.step("vagina",1,{actorPeak:true,targetPeak:true,emitsFluid:false},1/60);
      a=Math.max(a,f.actorResponse);
      b=Math.max(b,f.contraction);
      expect(f.dripAge).toBe(-1);
    }
    expect(a).toBeGreaterThan(.9);
    expect(b).toBeGreaterThan(.85);
    expect(t.state.stage).toBe("done");
  });
  it("同点逐次加深，邻点衰减，远处不累积",()=>{
    expect(traceWeight(0)).toBe(1);
    expect(traceWeight(.01)).toBeGreaterThan(traceWeight(.03));
    expect(traceWeight(.06)).toBe(0);
    expect(traceInk(1,0)).toBeLessThan(traceInk(1,.25));
    for(let i=1;i<6;i++)expect(traceInk(i,.25)).toBeLessThan(traceInk(i+1,.25));
    expect(traceInk(50,1)).toBe(traceInk(6,1));
    expect(traceInk(4,30)).toBeLessThan(traceInk(4,.25));
  });
  it("重载保留同部位不同坐标，旧记录能追加，剔除无效点，限制历史",()=>{
    const p:MarkPoint=[.02,1.12,-.066],q:MarkPoint=[-.047,1.158,-.07];
    const hit={kind:"鞭痕",part:"背",point:p};
    let state=addAttireMark(defaultAttire(),hit).attire;
    delete state.marks![0].traces;
    state=addAttireMark(state,{...hit,point:q}).attire;
    state=normalizeAttire(JSON.parse(JSON.stringify(state)));
    expect(state.marks![0].traces).toEqual([p,q]);
    for(let i=0;i<10;i++)state=addAttireMark(state,hit).attire;
    expect(state.marks).toHaveLength(1);
    expect(state.marks![0].traces).toHaveLength(8);
    state.marks![0].traces=[p,[0,99,0],[0,1,NaN]];
    expect(normalizeAttire(state).marks![0].traces).toEqual([p]);
  });
});

describe("云汐分层与地牢反馈",()=>{
  it("完整套装、混搭、内外分开与重新穿好",()=>{
    const worn:Record<string,{name:string;state:string}>=Object.fromEntries(CLOUD_SLOTS.map(slot=>[slot,{name:CLOUD_SET[slot],state:"worn"}]));
    const initial=pinkLayersFromAttire({worn});
    expect(Object.keys(initial.xianxia!)).toHaveLength(8);
    expect(initial.lowerOpen).toBe(false);
    worn.top.name="普通衫";
    worn.underwear.state="half";
    expect(pinkLayersFromAttire({worn}).lowerOpen).toBe(false);
    worn.bottom.state="off";
    const changed=pinkLayersFromAttire({worn});
    expect(changed.xianxia?.top).toBeUndefined();
    expect(changed.xianxia?.bottom).toBeUndefined();
    expect(changed.xianxia?.underwear).toBe("half");
    expect(changed.lowerOpen).toBe(true);
    worn.bottom.state="worn";
    expect(pinkLayersFromAttire({worn}).lowerOpen).toBe(false);
    expect(pinkLayersFromAttire(null).xianxia).toBeUndefined();
  });
  it("中断后接触宽度归零，后侧峰值小于前侧",()=>{
    const sizes=["vagina","anus"].map(kind=>{
      const t=createContactTrack();
      for(let i=0;i<600;i++)t.step(kind as "anus"|"vagina",1,{},1/60);
      const size=t.state.width;
      for(let i=0;i<450;i++)t.step(kind as "anus"|"vagina",1,{stopping:true},1/60);
      expect(t.state.width).toBe(0);
      return size;
    });
    expect(sizes[1]).toBeLessThan(sizes[0]*.8);
  });
  it("多落点随存档恢复，聊天输入读取人物卡",()=>{
    let a=defaultAttire();
    for(const x of [.1,.11,.08,.1])a=addAttireMark(a,{kind:"掌印",part:"左臂",point:[x,1.18,-.04]}).attire;
    const saved=normalizeAttire(JSON.parse(JSON.stringify(a)));
    expect(saved.marks?.[0].traces).toHaveLength(4);
    const chat=buildDungeonChatPrompt({target:"乙",actor:"甲",round:1,text:"现在怎么样？",state:normalizeTrainingState({}),recent:markDetails(saved)});
    expect(chat.user).toContain("左臂·掌印·4次·重");
    expect(chat.user).not.toContain("1.18");
  });
});

it("待选中保持当前动作，确认后平滑收尾，同类动作可以中断后重开",()=>{
 const track=createContactTrack();
 for(let i=0;i<140;i++)track.step("vagina",1,{},1/60);
 const depth=track.state.depth;
 for(let i=0;i<90;i++)track.step("vagina",1,{waiting:true},1/60);
 expect(track.state.depth).toBe(depth);
 expect(track.state.dripAge).toBe(-1);
 track.step("vagina",1,{stopping:true},.1);
 expect(track.state.stage).toBe("withdraw");
 track.step("vagina",2,{},.1);
 expect(track.state.stage).toBe("approach");
});
