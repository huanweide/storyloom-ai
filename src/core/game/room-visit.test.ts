import { describe, expect, it } from "vitest";
import { visitAction, visitView } from "./town-visit";
import { mergeExtensions, parseExtensions } from "./session-extensions";
import { roomReply, settleRoomAction } from "./room-dialogue-server";
import { publicVisit } from "./night-story-server";

function bedroom() {
  const sheets:Record<string,any>={
    林岚:{age:29,gender:"女",skills:["飞檐步法"],luck:20},
    阿云:{age:26,gender:"女",spouse:"沈青",attire:{worn:{outer:{name:"月白外袍",state:"worn"},underwear:{name:"内衫",state:"worn"}}}},
    沈青:{age:28,gender:"男",spouse:"阿云"},
    李七:{age:22,careerPost:"patrol_runner"},
  };
  let ext:any=parseExtensions({clock:{day:3,period:5,clockVersion:2},townBag:{面具:1}});
  const view=()=>visitView(ext,"林岚",sheets);
  const go=(op:string,data:Record<string,unknown>={})=>{
    const res=visitAction(ext,"林岚",sheets,{op,...data},1,0.99);
    ext=parseExtensions(mergeExtensions(ext,res.patch));return res.msg;
  };
  go("enter",{venue:"homes",room:"mill"});
  const door=view();
  go("sneak");
  const scene=view().sleepScene;
  expect(scene.actors).toHaveLength(2);
  const [a,b]=scene.actors.map(p=>p.name);
  const act=(kind:string,extra:Record<string,unknown>={})=>go("roomAction",{
    kind,roomKey:(view().crime as any).roomKey,target:b,requestId:"req-00001",...extra
  });
  return {view,go,act,door,a,b,sheets,ext:()=>ext};
}

describe("寝房以此刻同屋的人为准",()=>{
  it("门外没有可选目标，进门按在场人物提供两个目标和可见衣物",()=>{
    const {view,door,a,b}=bedroom();
    expect((door.crime as any).targets).toEqual([]);
    const crime=view().crime as any;
    expect(crime.targets.map((p:any)=>p.name)).toEqual([a,b]);
    expect(crime.targets.find((p:any)=>p.name==="阿云").visibleClothes).toEqual([{slot:"outer",name:"月白外袍"}]);
  });
  it("不得操作不在房内的角色，也不能沿用旧房间",()=>{
    const {go,view,b}=bedroom();
    expect(()=>go("nightRummage",{target:"李七"})).toThrow(/不在|目标/);
    expect(()=>go("nightSteal",{target:b,roomKey:"旧房"})).toThrow(/房间|地点/);
    expect(view().v.night.acted).toHaveLength(0);
  });
  it("唤醒第二人，第一人继续睡；重放不重复，离开后旧操作失效",()=>{
    const {act,view,a,b,go}=bedroom();
    const roomKey=(view().crime as any).roomKey;
    act("wake");
    expect(view().sleeping).toContain(a);
    expect(view().sleeping).not.toContain(b);
    expect(view().sleepScene.actors.find(x=>x.name===b)?.awake).toBe(true);
    expect(()=>act("wake")).toThrow(/重复|已处理/);
    go("withdraw");
    expect(()=>act("inspect",{roomKey,requestId:"req-00002"})).toThrow(/室内|不在|房间/);
  });
  it("沉默蒙面没有真名，问句不执行动作，记录只在房内出现",()=>{
    const {act,go,view,sheets,b,ext}=bedroom();
    go("nightMask",{masked:true});
    act("wake");
    act("chat",{text:"能抱一下吗？",requestId:"req-00002"});
    const v=publicVisit(view(),sheets);
    const crime=v.crime as any;
    expect(crime.lastCue?.kind).not.toBe("hug");
    expect(crime.dialogue.some((m:any)=>m.target===b&&m.line==="能抱一下吗？"&&m.speaker==="蒙面人")).toBe(true);
    expect(JSON.stringify(ext().townVisit.roomHistory)).not.toContain("林岚");
    go("withdraw");
    expect((publicVisit(view(),sheets).crime as any).dialogue).toEqual([]);
  });
  it("聊天记录按角色隔离，只有明确邀请后的对应动作能执行一次",async()=>{
    const f=bedroom();f.act("wake");
    const role=f.b;
    const send=async(text:string,id:string,reply?:string)=>{
      const v=f.view(), body={op:"roomAction",kind:"chat",roomKey:v.crime.roomKey,target:role,text,requestId:id};
      let prompt="";
      const result=await settleRoomAction(f.ext(),v,"林岚",f.sheets,body,3,[],new AbortController().signal,
        async (_sys,input)=>{prompt=input;return reply||'{"line":"今晚不方便。","invitation":"none"}'});
      Object.assign(f.ext(),parseExtensions(mergeExtensions(f.ext(),result.patch)));
      return {result,prompt};
    };
    await send("今天过得怎么样？","room-02");
    const {prompt,result}=await send("可以拥抱吗？","room-03",'{"line":"嗯，抱一下吧。","invitation":"hug"}');
    expect(prompt).toContain("今天过得怎么样");
    expect(result.visit.crime.targets.find(t=>t.name===role)?.canHug).toBe(true);
    expect(result.visit.crime.targets.find(t=>t.name===f.a)?.canHug).toBe(false);
    expect(result.visit.v.roomHistory).toEqual([]);
    expect(result.visit.crime.lastCue?.kind).toBe("chat");
    const next=await send("我抱住她","room-04");
    expect(next.prompt).toBe("");
    expect(next.result.visit.crime.lastCue?.kind).toBe("hug");
    expect(next.result.visit.crime.targets.find(t=>t.name===role)?.canHug).toBe(false);
    await expect(send("我抱住她","room-05")).rejects.toThrow(/应允/);
  });
  it("不可信的回复不能赋予权限；请求失败后可原地重试",async()=>{
    const f=bedroom();f.act("wake");
    const v=f.view(),body={kind:"chat",roomKey:v.crime.roomKey,target:f.b,text:"你好",requestId:"say-2"};
    const gen=(raw:string)=>roomReply(v,"林岚",f.sheets,body,new AbortController().signal,async()=>raw);
    await expect(gen("不是有效回复")).rejects.toThrow(/回应/);
    expect((await gen('{"line":"不行，别靠近。","invitation":"kiss"}'))?.invitation).toBe("none");
    expect((await gen('{"line":"我先走了。","invitation":"hug"}'))?.invitation).toBe("none");
  });
  it("蒙面交谈不把真名和旧关系传给对话方",async()=>{
    const f=bedroom();f.go("nightMask",{masked:true}); f.act("wake");
    const v=f.view(),body={kind:"chat",roomKey:v.crime.roomKey,target:f.b,text:"你认识我吗？",requestId:"say-3"};
    let prompt="";
    const answer=await roomReply(v,"林岚",f.sheets,body,new AbortController().signal,
      async(sys,raw)=>{prompt=sys+raw;return '{"line":"来者何人？","invitation":"none"}'});
    expect(prompt).toContain("蒙面人");expect(prompt).not.toContain("林岚");
    expect(answer?.line).toBe("来者何人？");
  });
  it("退到门外再进来，不能拿上一次的邀请或旧操作继续，不丢私下记忆",()=>{
    const f=bedroom();
    f.act("wake");
    const v=f.view(), agreed=visitAction(f.ext(),"林岚",f.sheets,
      {op:"roomAction",kind:"chat",text:"能抱一下吗？",roomKey:v.crime.roomKey,target:f.b,requestId:"second-msg"},
      1,undefined,[],{line:"来，抱一下吧。",invitation:"hug"});
    Object.assign(f.ext(),parseExtensions(mergeExtensions(f.ext(),agreed.patch)));
    expect(f.view().crime.targets.find(a=>a.name===f.b)?.canHug).toBe(true);
    f.go("withdraw");
    f.go("sneak");
    expect(f.view().crime.roomKey).not.toBe(v.crime.roomKey);
    expect(f.view().crime.targets.find(a=>a.name===f.b)?.canHug).toBe(false);
    expect(f.view().v.roomHistory.some(m=>m.words==="能抱一下吗？")).toBe(true);
    expect(()=>f.act("inspect",{requestId:"req-late",roomKey:v.crime.roomKey})).toThrow(/房间/);
  });
  it("角色在谈论别人、附条件、引用或婉拒时，不采信模型错给的邀请",async()=>{
    const f=bedroom();f.act("wake");
    const v=f.view(),body={kind:"chat",roomKey:v.crime.roomKey,target:f.b,text:"你怎么想？",requestId:"notinvite"};
    for(const line of ["我只是听她说，抱一下吧。","明天再抱吧。","如果你答应我，就来抱我。","我喜欢抱猫。","我记得他常抱着他的孩子。","现在请你放开我，昨天已经抱过了。"]){
      const ans=await roomReply(v,"林岚",f.sheets,body,new AbortController().signal,async()=>JSON.stringify({line,invitation:"hug"}));
      expect(ans?.invitation,line).toBe("none");
    }
  });
  it("蒙面自述名字不能落成被认出的事实或越权告知第三人",async()=>{
    const f=bedroom();f.go("nightMask",{masked:true});f.act("wake");
    const v=f.view();
    const {patch}=await settleRoomAction(f.ext(),v,"林岚",f.sheets,
      {op:"roomAction",kind:"chat",roomKey:v.crime.roomKey,target:f.b,text:"见过林岚吗？",requestId:"masked-2"},
      2,[],new AbortController().signal,async()=>'{"line":"来者何人？"}');
    const memo=patch.npcEvents?.at(-1);
    expect(memo?.who).toEqual(["蒙面人",f.b]);
    expect(memo?.line).not.toContain("林岚");
    expect(memo?.knownBy).not.toContain(f.a);
    expect(patch.townVisit.roomHistory.at(-1)?.words).not.toContain("林岚");
  });
  it("玩家和对方任一人失去行动能力都不能执行亲密动作",()=>{
    for(const field of ["unconscious","bound","fainted"])for(const person of ["player","npc"]){
      const f=bedroom();f.act("wake");
      const v=f.view();
      const res=visitAction(f.ext(),"林岚",f.sheets,
        {op:"roomAction",kind:"chat",text:"今天心情可好？",roomKey:v.crime.roomKey,target:f.b,requestId:"ask-123"},
        1,undefined,[],{line:"来，抱一下吧。",invitation:"hug"});
      Object.assign(f.ext(),parseExtensions(mergeExtensions(f.ext(),res.patch)));
      f.sheets[person==="player"?"林岚":f.b][field]=true;
      expect(()=>f.act("hug",{requestId:"hug-123"})).toThrow(/清醒|应允/);
    }
  });
  it("进城补齐商户、街坊和在岗官员不会改变当前卧室人员，空房也不补陌生人",()=>{
    const f=bedroom();
    const initial=f.view().sleepScene.actors.map(p=>p.name);
    for(let i=0;i<18;i++){
      Object.assign(f.sheets,{["张"+"一二三四五六七八九十天地玄黄宇宙洪荒"[i]]:{origin:"town-resident",streetSlot:i,role:"街坊",age:30}});
    }
    Object.assign(f.sheets,{苏婉:{isTownNpc:true,townVenue:"blackmarket",age:24},周砚秋:{origin:"ward-career",age:21},小满:{townVenue:"brothel",age:24}});
    expect(f.view().sleepScene.actors.map(p=>p.name)).toEqual(initial);
    delete f.sheets[f.a];delete f.sheets[f.b];
    const empty=f.view();
    expect(empty.sleepScene.active).toBe(false);
    expect(empty.crime.targets).toEqual([]);
    expect(empty.people).toEqual([]);
  });
  it("不接受客户端伪造的亲密许可",()=>{
    const {act}=bedroom();
    expect(()=>act("kiss",{agreed:true})).toThrow(/应允|睡|清醒/);
  });
});
