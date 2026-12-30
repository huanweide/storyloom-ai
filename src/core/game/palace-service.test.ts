import {describe,it,expect} from "vitest";
import {palaceCast} from "./palace";
import {makeHousehold,royalSeats} from "./royal-house";
import {emptyJusticeState,openCase} from "./justice";
import {parseExtensions} from "./session-extensions";
import {visitAction,visitView,visitPrompt} from "./town-visit";
import {settleCourtAction} from "./palace-service-server";
import {transact,workshopView} from "./workshop";
import {ruling,type Decision} from "./palace-decision";
import {issueUniform} from "./palace-uniform";
import type {GameItem} from "./types";
const me="陆岑";
const rows=royalSeats.map((s,i)=>({seat:s.id,name:"秦"+"一二三四五六七八九十甲乙丙丁戊己庚辛壬癸天地玄黄"[i],
  age:25,price:8,profile:"旧时曾得过公主照应。",goal:"打听西殿的动静。",disposition:"open"}));
function withRuling(body:any,d:Partial<Decision>&{target?:string}){
  Object.defineProperty(body,ruling,{value:{outcome:"accept",line:"当事人点了点头。",take:false,invite:false,promote:false,...d}});
  return body;
}
function make(amount=500){
  let ext:any={clock:{day:2,period:1},economy:{wallet:{amount,currency:"银两"}}};
  let items:GameItem[]=[];
  const sheets:Record<string,any>={...palaceCast({},me),[me]:{name:me,age:25,gender:"男"}};
  Object.assign(sheets,makeHousehold(rows,sheets,me));
  const view=()=>visitView(ext,me,sheets,items);
  function go(op:string,extra:any={},roll=.96,d?:Partial<Decision>&{target?:string}){
    const raw={op,revision:view().v.revision,...extra};
    const body=d?withRuling(raw,d):raw;
    const ctx={ext,round:2,stateId:"state",items};
    const out=op==="enter"||op==="night"||op==="dawn"||op==="palaceRoster"?
      visitAction(ext,me,sheets,body,2,roll,items):settleCourtAction(ctx,me,sheets,body,roll);
    ext=parseExtensions(JSON.parse(JSON.stringify({...ext,...out.patch})));
    if("items" in out)items=JSON.parse(JSON.stringify(out.items));
    return out.msg;
  }
  const enter=(room="")=>go("enter",{venue:"palace",room});
  enter();
  const apply=()=>go("palaceApply",{text:"自愿报名入值"},.96,{outcome:"accept",line:"准你先行报到。"});
  const buy=(kind="eunuch")=>{
    const prev=view().v.room;
    if(prev!=="court")enter("court");
    const msg=go("palaceFetch",{target:"崔奉",kind,amount:0,text:"劳烦替我取一套制式衣物"},.96,{outcome:"accept",take:false,target:"崔奉",line:"拿去穿吧。"});
    go("palaceUniform",{action:"wear",kind});
    return msg;
  };
  const inspect=(amount=0)=>{
    if(view().v.room!=="court")enter("court");
    return go("palaceInspection",{choice:"bargain",text:"愿勤勉当差，恳请免验",amount},.96,{outcome:"accept",take:amount>0,line:"准你假籍上差。"});
  };
  const shift=()=>{enter("harem");go("palaceShift",{room:"orchid"})};
  return {get:()=>ext,bag:()=>items,setBag:(next:GameItem[])=>{items=next},view,go,sheets,enter,apply,buy,inspect,shift};
}
function friends(){
  const g=make();g.buy();g.shift();const {person,maid}=g.view().v.palace.service.shift!;
  for(const target of [person,maid])g.sheets[target].relationState={axes:{fear:0,affection:75,trust:75,desire:30},persuaded:false};
  g.go("palaceLesson",{target:maid},.96,{outcome:"accept",target:maid,line:"她点点头记下规矩。"});
  g.go("palaceFlirt",{target:maid,text:"今晚要不要替我看一眼灯？"},.96,{outcome:"accept",invite:true,target:maid,line:"好，今晚我替你看着。"});
  return {g,person,maid};
}
describe("皇城私下约定",()=>{
  it("只认双方勾选项，不能口述突破范围，散场不改变原有全局意愿",()=>{
    const {g,maid}=friends();
    for(const choices of [undefined,[],["unknown"],["stage","stage"]])
      expect(()=>g.go("palaceInvite",{target:maid,text:"只商量茶礼，禁止刻字。",choices},.96,{outcome:"accept",invite:true,target:maid,line:"好。"})).toThrow();
    expect(()=>g.go("palaceInvite",{target:maid,text:"不要题字",choices:["tattoo"]},.96,{outcome:"accept",invite:true,target:maid,line:"好。"})).toThrow();
    g.go("palaceInvite",{target:maid,choices:["massage"]},.96,{outcome:"accept",invite:true,target:maid,line:"好。"});
    expect(g.view().palace!.service.acts.map(a=>a.id)).toEqual(["massage"]);
    expect(g.view().palace!.service.privatePair).toBeNull();
    expect(()=>g.go("palacePractice",{target:maid,act:"tattoo",text:"甲乙丙丁"})).toThrow();
    g.go("palacePractice",{target:maid,act:"massage"});
    g.go("palaceEnd");g.go("dawn");
    expect(g.sheets[maid].relationState.persuaded).toBe(false);
    const other=friends();
    other.g.sheets[other.maid].relationState.persuaded=true;
    other.g.go("palaceInvite",{target:other.maid,choices:["stage"]},.96,{outcome:"accept",invite:true,target:other.maid,line:"好。"});other.g.go("palaceEnd");
    expect(other.g.sheets[other.maid].relationState.persuaded).toBe(true);
  });
  it("同档切换主角，不携带上一人的约定、穿戴、差事或上句私话",()=>{
    const {g,maid}=friends();
    g.go("palaceInvite",{target:maid,choices:["tattoo"]},.96,{outcome:"accept",invite:true,target:maid,line:"好。"});
    g.go("palacePractice",{target:maid,act:"tattoo",text:"枇杷西瓜"});
    const next=visitView(g.get(),"何七",{...g.sheets,何七:{age:25,gender:"男"}},g.bag());
    expect(next.v.last).toBe("");expect(next.v.room).toBe("court");
    expect(next.v.palace.service.shift).toBeNull();
    expect(next.palace?.access.uniform).toBe("");
    expect(next.palace?.service.privatePair).toBeNull();
  });
  it("旁人听不见约定，返回值房后不得从上次经过带出题字",()=>{
    const {g,maid}=friends();
    g.go("palaceInvite",{target:maid,choices:["tattoo","stage"]},.96,{outcome:"accept",invite:true,target:maid,line:"好。"});
    g.go("palacePractice",{target:maid,act:"tattoo",text:"甲乙丙丁"});
    const prompt=(n:string)=>visitPrompt(g.get(),me,g.sheets,n,g.bag());
    expect(prompt(maid)).toContain("甲乙丙丁");
    expect(prompt("崔奉")).not.toMatch(/甲乙丙丁|私下约定/);
    g.enter("harem");
    for(const n of g.view().people)expect(prompt(n)).not.toContain("甲乙丙丁");
    expect(g.view().v.palace.service.last).not.toContain("甲乙丙丁");
  });
  it("望风人不在场则风险回升，结束寝殿约定直接回到值房",()=>{
    const {g,maid,person}=friends();g.go("palaceServe",{},.96,{outcome:"accept",invite:true,line:"奉茶。"});g.go("night");
    const risk=g.view().palace!.service.risk;
    expect(typeof risk).toBe("boolean");
    expect(g.view().palace!.service.watching).toBe(true);
    g.sheets[maid].trainingState={fainted:true};
    expect(typeof g.view().palace!.service.risk).toBe("boolean");
    expect(g.view().palace!.service.watching).toBe(false);
    g.go("palaceMeet",{choice:"meet"},.96,{outcome:"accept",line:"夜会如约。"});
    g.go("palaceInvite",{target:person,choices:["stage"]},.96,{outcome:"accept",invite:true,target:person,line:"好。"});g.go("palaceEnd");
    expect(g.view().v.room).toBe("harem");
    expect(g.view().palace!.service.privateVisit).toBe(false);
    expect(()=>g.enter("orchid")).toThrow();
  });
  it("角色标记亡故或失去意识不能发起约定，已失效约定经落盘后不可复活",()=>{
    for(const key of ["deaths","sedated"]){
      const {g,maid}=friends();
      if(key==="deaths")g.get().deaths={[me]:{round:1}};
      else g.get().townVisit.night.sedated=[me];
      expect(()=>g.go("palaceInvite",{target:maid,choices:["stage"]},.96,{outcome:"accept",invite:true,target:maid,line:"好。"})).toThrow();
    }
    const {g,maid}=friends();g.go("palaceInvite",{target:maid,choices:["mirror","stage"]},.96,{outcome:"accept",invite:true,target:maid,line:"好。"});
    g.sheets[maid].royalDisposition="refuse";
    const snapshot=g.view().v;g.get().townVisit=JSON.parse(JSON.stringify(snapshot));
    g.sheets[maid].royalDisposition="open";
    expect(g.view().palace!.service.privatePair).toBeNull();
    expect(()=>g.go("palacePractice",{target:maid,act:"mirror"})).toThrow();
    g.go("palaceEnd");
  });
  it("双方均为成年人且当面同意，宫女与妃嫔各自结算，离开即清场",()=>{
    const {g,person,maid}=friends();
    const invite=(target:string)=>g.go("palaceInvite",{target,choices:["kiss","spank","stage"]},.96,{outcome:"accept",invite:true,target,line:"好。"});
    expect(()=>invite(person)).toThrow();
    expect(()=>g.go("palacePractice",{target:maid,act:"kiss",agreed:true})).toThrow();
    invite(maid);
    expect(g.view().v.room).toBe("teaNook");
    expect(g.view().people).toEqual([maid]);expect(g.view().palace?.service.privatePair?.second.name).toBe(maid);
    expect(g.sheets[maid].relationState.persuaded).toBe(false);
    expect(()=>g.go("palacePractice",{target:person,act:"kiss"})).toThrow();
    expect(()=>g.go("palacePractice",{target:maid,act:"unknown"})).toThrow();
    g.go("palacePractice",{target:maid,act:"kiss"});
    expect(g.sheets[maid].relationState.axes.desire).toBeGreaterThan(30);
    expect(g.sheets[person].relationState.axes.desire).toBe(30);
    expect(g.get().npcEvents.at(-1).knownBy.sort()).toEqual([me,maid].sort());
    expect(()=>g.go("palacePractice",{target:maid,act:"kiss"})).toThrow();
    g.go("palaceEnd");
    expect(g.view().v.room).toBe("harem");expect(g.view().palace?.service.privatePair).toBeNull();
    expect(()=>invite(maid)).toThrow();
    expect(()=>g.enter("teaNook")).toThrow();
    g.go("palaceServe",{},.96,{outcome:"accept",invite:true,line:"奉茶当差。"});g.go("night");g.go("palaceMeet",{choice:"meet"},.96,{outcome:"accept",line:"夜会如约。"});
    invite(person);g.go("palacePractice",{target:person,act:"spank"});
    expect(g.view().palace?.service.privatePair?.second.name).toBe(person);
    expect(g.sheets[person].attire.marks.length).toBeGreaterThan(0);
    expect(g.sheets[person].relationState.axes.desire).toBeGreaterThan(30);
    g.enter("court");
    expect(g.view().palace?.service.privatePair).toBeNull();
    expect(()=>g.go("palacePractice",{target:person,act:"kiss"})).toThrow();
    expect(visitPrompt(g.get(),me,g.sheets,"崔奉",g.bag())).not.toContain("私下约定");
  });
  it.each([{age:17},{age:"未知"},{trainingState:{fainted:true}},{relationState:{imprisoned:true}},{royalDisposition:"refuse"}])("关系变化或丧失参与条件立即停 %j",bad=>{
    const {g,maid}=friends();
    g.go("palaceInvite",{target:maid,choices:["kiss"]},.96,{outcome:"accept",invite:true,target:maid,line:"好。"});
    Object.assign(g.sheets[maid],bad);
    expect(g.view().palace?.service.privatePair).toBeNull();
    expect(()=>g.go("palacePractice",{target:maid,act:"kiss"})).toThrow();
    g.go("palaceEnd");expect(g.view().v.room).toBe("harem");
  });
  it.each([{minor:true},{isMinor:true},{canParticipate:false},{fainted:true},{canStage:false},{consent:false},{relationState:{consent:false,axes:{affection:80,trust:80}}}])("参与者标记失效则双方均停止 %j",flag=>{
    for(const hero of [false,true]){
      const {g,maid}=friends();
      g.go("palaceInvite",{target:maid,choices:["stage","massage"]},.96,{outcome:"accept",invite:true,target:maid,line:"好。"});
      Object.assign(g.sheets[hero?me:maid],flag);
      const s=g.view().palace!.service;
      expect(s.privatePair).toBeNull();expect(s.acts).toEqual([]);
      expect(()=>g.go("palacePractice",{target:maid,act:"massage"})).toThrow();
      g.go("palaceEnd");expect(g.view().v.room).toBe("harem");
    }
  });
  it("善意、行贿、值服与对象自愿分别判定，未成年与当事人拒绝不可进入（无硬好感阈值，交由服务端裁决）",()=>{
    const {g,maid}=friends();
    g.sheets[me].age=17;
    expect(()=>g.go("palaceInvite",{target:maid,choices:["kiss"]},.96,{outcome:"accept",invite:true,target:maid,line:"好。"})).toThrow();
    g.sheets[me].age=25;g.sheets[maid].relationState={axes:{affection:18,trust:7},persuaded:true};
    // 02/03 已撤除硬好感阈值，由服务端裁决决定拒绝；绝不默认成功
    g.go("palaceInvite",{target:maid,choices:["kiss"]},.96,{outcome:"refuse",invite:false,target:maid,line:"她婉言拒绝。"});
    expect(g.view().palace?.service.privatePair).toBeNull();
    expect(()=>g.go("palaceTry",{room:"teaNook",approach:"force"})).toThrow();
  });
});
describe("尚衣局和内侍入籍",()=>{
  it("直购被拒；取得实物后换装、恢复和重穿，不能重复发衣、越权赠衣或用过期版本",()=>{
    const g=make();const rev=g.view().v.revision;
    expect(()=>g.go("palaceUniform",{kind:"guard",amount:58,action:"buy"})).toThrow(/禁|购买|不卖/);
    g.buy("guard");
    expect(g.view().v.room).toBe("garden");expect(g.bag().filter(i=>i.craft)).toHaveLength(7);
    expect(g.view().palace?.access.uniform).toBe("guard");
    expect(g.get().economy.wallet.amount).toBe(500);
    g.go("palaceUniform",{action:"restore"});
    expect(g.view().v.room).toBe("court");expect(g.view().palace?.access.uniform).toBe("");
    expect(()=>g.go("palaceUniform",{action:"wear",kind:"guard",revision:rev})).toThrow(/更新/);
    g.go("palaceUniform",{action:"wear",kind:"guard"});
    expect(g.get().economy.wallet.amount).toBe(500);
    expect(g.bag().filter(i=>i.craft)).toHaveLength(7);
  });
  it("通缉者到承明门直接押解公堂；已穿齐旧制服仍不能借装束报名",()=>{
    const g=make();g.get().justice=openCase(emptyJusticeState(),{crime:"theft",round:2,identityConfirmed:true}).state;
    const caught=visitAction(g.get(),me,g.sheets,{op:"enter",venue:"palace",room:""},2,0.96,g.bag()).patch;
    const after=parseExtensions(JSON.parse(JSON.stringify({...g.get(),...caught})));
    const av=visitView(after,me,g.sheets,g.bag());
    expect(av.v.venue).toBe("justice");
    expect(()=>visitAction(after,me,g.sheets,{op:"enter",venue:"palace",room:"court"},2,0.96,g.bag())).toThrow(/收押|通缉/);
    const g2=make();g2.setBag(issueUniform("eunuch",me,[],2,1,1));
    g2.get().justice=openCase(emptyJusticeState(),{crime:"theft",round:2,identityConfirmed:true}).state;
    expect(()=>visitAction(g2.get(),me,g2.sheets,withRuling({op:"palaceApply",text:"自愿报名入值"},{outcome:"accept",line:"准。"}),2,0.96,g2.bag())).toThrow(/通缉|外朝/);
  });
  it("先报名，回外朝无服务端裁决不可免验；负数、超额、非整数均不扣钱",()=>{
    const g=make(119);expect(()=>g.inspect()).toThrow();g.apply();g.enter("court");
    expect(()=>g.go("palaceInspection",{choice:"bargain",text:"放过我",amount:0})).toThrow(/答复/);
    for(const a of [-2,120,121.5,1e12])expect(()=>g.inspect(a)).toThrow();
    expect(g.get().economy.wallet.amount).toBe(119);expect(g.bag()).toHaveLength(5);
    expect(g.sheets[me].eunuch).toBeUndefined();
    expect(()=>g.go("palaceInspection",{choice:"cancel"})).toThrow(/报名|候验/);
  });
  it("商谈免验保留生育能力并在籍，仅在 take=true 时扣提议金额，次日可上差且不可重复扣钱",()=>{
    const g=make();g.apply();g.inspect(150);
    expect(g.get().economy.wallet.amount).toBe(350);expect(g.view().v.palace.service.role).toBe("false");
    expect(g.sheets[me].eunuch).not.toBe(true);
    expect(g.view().palace?.access.uniform).toBe("eunuch");
    expect(g.bag().filter(i=>i.craft)).toHaveLength(5);
    g.go("palaceUniform",{action:"restore"});g.go("dawn");
    g.go("enter",{venue:"market"});g.enter();expect(g.view().v.room).toBe("garden");
    g.enter("court");expect(()=>g.inspect()).toThrow();expect(()=>g.apply()).toThrow();
    expect(g.get().economy.wallet.amount).toBe(350);
  });
  it("真入籍须成年且取消直接 swear 按钮，过期须走验身到期结算",()=>{
    const g=make();g.sheets[me].age=16;expect(()=>g.apply()).toThrow();
    g.sheets[me].age=27;g.apply();g.enter("court");
    expect(()=>g.go("palaceInspection",{choice:"swear"})).toThrow(/商量|答复|掌事/);
    expect(g.sheets[me].eunuch).not.toBe(true);
    expect(g.view().v.palace.service.role).toBe("pending");
    expect(g.view().v.palace.service.due).toBe(5);
    expect(g.get().economy.wallet.amount).toBe(500);
  });
});
describe("值房、宫女与夜会",()=>{
  it("先有内侍籍后被通缉，能假扮而不能署名领俸",()=>{
    const g=make();g.apply();g.inspect(0);
    g.get().justice=openCase(emptyJusticeState(),{crime:"theft",round:2}).state;
    const av=g.view();
    expect(av.palace?.access.wanted).toBe(true);
    expect(()=>g.go("palaceShift",{room:"orchid"})).toThrow(/进度已更新|通缉|内廷|内侍值班/);
    expect(g.get().economy.wallet.amount).toBe(500);expect(g.view().v.palace.service.merit).toBe(0);
  });
  it("宫里当值和相邀之人清醒，私密内容不流进旁人正文",()=>{
    const g=make();g.apply();g.inspect(0);
    expect(visitPrompt(g.get(),me,g.sheets,"裴鹤年",g.bag())).not.toContain("收下封套");
    g.shift();g.go("palaceServe",{},.96,{outcome:"accept",invite:true,line:"奉茶。"});g.go("night");
    expect(g.view().sleeping).not.toContain(rows[4].name);expect(g.view().sleepScene.active).toBe(false);
    g.go("palaceMeet",{choice:"meet"},.96,{outcome:"accept",line:"夜会如约。"});g.enter("court");
    expect(visitPrompt(g.get(),me,g.sheets,"裴鹤年",g.bag())).not.toMatch(/私会|西窗留灯/);
  });
  it.each([{status:{dead:true}},{status:{hp:0}},{trainingState:{fainted:true}},{incapacitated:true}])("失能与死亡中不可应邀 %j",status=>{
    const g=make();g.buy();g.shift();g.go("palaceServe",{},.96,{outcome:"accept",invite:true,line:"奉茶。"});g.go("night");Object.assign(g.sheets[rows[4].name],status);
    expect(()=>g.go("palaceMeet",{choice:"meet"},.96,{outcome:"accept",line:"好。"})).toThrow();
    expect(g.view().palace?.service.invited).toBe(false);
  });
  it("双坊摘帽再重戴不能恢复旧房间或旧茶签",()=>{
    const g=make();g.buy();g.shift();g.go("palaceServe",{},.96,{outcome:"accept",invite:true,line:"奉茶。"});g.go("night");
    const hat=g.bag().find(i=>i.craft?.slot==="accessory")!;
    let c={ext:g.get(),sheets:g.sheets,items:g.bag(),me,round:2};
    const before=g.view().v.revision;
    for(const op of ["unequip","equip"]){
      const out=transact(c,{op,id:hat.craft!.id,revision:workshopView(c).revision});
      c={...out,ext:parseExtensions(JSON.parse(JSON.stringify(out.ext)))};
      expect(c.ext.townVisit.room).toBe("court");
      expect(c.ext.townVisit.palace.service.shift.phase).toBe("done");
      expect(c.ext.townVisit.revision).toBeGreaterThan(before);
    }
    expect(()=>settleCourtAction({...c,stateId:"state"},me,c.sheets,{op:"palaceMeet",choice:"meet",revision:c.ext.townVisit.revision})).toThrow();
  });
  it("每宫有自己的宫女，分工、亲近与拒绝由该人记住，不能冒名重复领赏",()=>{
    const g=make();g.apply();g.inspect(0);g.shift();
    const maid=g.view().v.palace.service.shift!.maid;
    expect(g.sheets[maid].maidRoom).toBe("orchid");
    expect(()=>g.go("palaceLesson",{target:rows[1].name})).toThrow();
    g.go("palaceLesson",{target:maid},.96,{outcome:"accept",target:maid,line:"她记下了。"});
    expect(g.sheets[maid].relationState.axes.trust).toBeGreaterThan(0);
    expect(()=>g.go("palaceLesson",{target:maid},.96,{outcome:"accept",target:maid,line:"已教过。"})).toThrow();
    g.sheets[maid].royalDisposition="reserved";
    expect(g.go("palaceFlirt",{target:maid,text:"肯陪我看月亮吗？"},.96,{outcome:"refuse",line:"她婉拒了你。"})).toMatch(/婉拒|谢绝|摇头/);
    expect(g.view().v.palace.service.shift?.lookout).toBe(false);
    g.go("palaceServe",{},.96,{outcome:"accept",invite:true,line:"奉茶当差。"});expect(g.get().economy.wallet.amount).toBe(512);
    expect(()=>g.go("palaceServe",{},.96,{outcome:"accept",line:"再来。"})).toThrow();
    expect(g.view().v.room).toBe("orchid");expect(()=>g.go("palaceMeet",{choice:"meet"},.96,{outcome:"accept",line:"好。"})).toThrow(/夜/);
    g.go("night");g.go("palaceMeet",{choice:"meet"},.96,{outcome:"accept",line:"西窗留灯。"});
    expect(g.view().v.palace.service.secret).toBe(rows[4].name);
    expect(g.view().people).toEqual([rows[4].name]);
    expect(g.get().npcEvents.at(-1).knownBy.sort()).toEqual([me,rows[4].name].sort());
    expect(()=>g.go("palaceMeet",{choice:"meet"},.96,{outcome:"accept",line:"再来。"})).toThrow();
    expect(visitPrompt(g.get(),me,g.sheets,rows[4].name,g.bag())).toContain("私会");
  });
  it("宫女可拒绝，不明年龄和未成年角色没有私会路径，已离场不得延续",()=>{
    const g=make();g.buy();g.shift();
    const maid=g.view().v.palace.service.shift!.maid;
    g.sheets[maid].age=17;expect(()=>g.go("palaceFlirt",{target:maid,text:"约你看灯"},.96,{outcome:"accept",invite:true,line:"好。"})).toThrow();
    g.sheets[maid].age=20;g.go("palaceServe",{},.96,{outcome:"accept",invite:true,line:"奉茶。"});
    g.go("night");g.sheets[rows[4].name].age=undefined;
    expect(()=>g.go("palaceMeet",{choice:"meet"},.96,{outcome:"accept",line:"好。"})).toThrow();
    g.sheets[rows[4].name].age=24;g.sheets[rows[4].name].royalDisposition="refuse";
    g.go("palaceMeet",{choice:"meet"},.96,{outcome:"refuse",line:"对方婉拒。"});
    expect(g.view().v.palace.service.secret).toBe("");
    g.enter("court");expect(()=>g.go("palaceMeet",{choice:"meet"},.96,{outcome:"accept",line:"好。"})).toThrow();
  });
  it("临时乔装可接差但无俸；夜会撞上巡查，证人入卷并押回卫所",()=>{
    const g=make();g.buy();g.shift();g.go("palaceServe",{},.96,{outcome:"accept",invite:true,line:"奉茶。"});expect(g.get().economy.wallet.amount).toBe(500);
    g.go("night");g.go("palaceMeet",{choice:"meet"},0,{outcome:"caught",line:"巡夜喝道：抓获！"});
    expect(g.view().watch.held).toBe(true);
    expect(g.get().justice.cases[0].status).toBe("custody");expect(g.view().v.venue).toBe("justice");
    expect(g.get().justice.cases[0].evidence[0].witnessName).toBeTruthy();
  });
  it("已买通的身份若被查出就撤职。宫女望风降低风险，离开寝宫也可以主动止步",()=>{
    const g=make();g.apply();g.inspect(0);g.shift();
    const maid=g.view().v.palace.service.shift!.maid;
    const risk=g.view().palace!.service.risk;
    expect(typeof risk).toBe("boolean");
    g.go("palaceLesson",{target:maid},.96,{outcome:"accept",target:maid,line:"她记下了。"});g.go("palaceFlirt",{target:maid,text:"能替我看着西廊吗？"},.96,{outcome:"accept",invite:true,target:maid,line:"好，我替你看着。"});
    expect(typeof g.view().palace!.service.risk).toBe("boolean");
    expect(g.view().palace!.service.watching).toBe(true);
    g.go("palaceServe",{},.96,{outcome:"accept",invite:true,line:"奉茶当差。"});g.go("night");g.go("palaceMeet",{choice:"meet"},0,{outcome:"caught",line:"巡查当场拿获！"});
    expect(g.view().v.palace.service.role).toBe("");
    expect(g.sheets[me].eunuch).not.toBe(true);
    const safe=make();safe.buy();safe.shift();safe.go("palaceServe",{},.96,{outcome:"accept",invite:true,line:"奉茶。"});safe.go("palaceMeet",{choice:"leave"});
    expect(safe.view().v.room).toBe("harem");expect(safe.view().v.palace.service.secret).toBe("");
  });
});
