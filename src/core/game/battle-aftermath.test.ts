import { expect, it } from "vitest";
import { begin, step, view, type Context } from "./battle-exchange";
import { mergeExtensions, parseExtensions } from "./session-extensions";
import { listPrisoners } from "./dungeon";
import { performShadow, shadowView } from "./shadow-actions";
import { afterView, actAfter, planAfter, type AfterCommand } from "./battle-aftermath";

function fight(ally=false,mode="battle",place="落石镇集市") {
  const c:Context={
    me:"沈青",sessionId:"s1",sagaId:"b1",round:1,
    sheets:{
      沈青:{age:26,gender:"男",speed:ally?20:99,realm:"炼气初期"},
      顾云:{age:29,gender:"男",speed:ally?99:20,money:7},
      江白:{age:25,gender:"男",speed:1,money:6,weapons:["铜剑"],attire:{worn:{outer:{name:"青袍",slot:"outer",state:"worn"}}}},
    },
    ext:{places:{current:place},partyMembers:ally?["顾云"]:[],economy:{wallet:{amount:10,currency:"灵石"}}},
    items:[
      {owner:"江白",name:"铜剑",quantity:1,equipped:true,category:"equipment"},
      {owner:"江白",name:"密信",quantity:1,hidden:true,category:"quest"},
      {owner:"江白",name:"药",quantity:2,category:"consumable"},
    ],
  };
  const b=begin(c,{left:ally?["沈青","顾云"]:["沈青"],right:["江白"],mode});
  const foe=b.fighters.at(-1)!;
  foe.hp=1;
  return {c,b,foe};
}
function win(ally=false,mode="battle",place?:string) {
  const {c,b,foe}=fight(ally,mode,place);
  if(ally) {
    const guard=step(c,b,{battleId:b.id,revision:0,kind:"defend"});
    const incoming=step(c,guard,{battleId:b.id,revision:1,kind:"advance"});
    const counter=step(c,incoming,{battleId:b.id,revision:2,kind:"respond",choice:"block"});
    step(c,counter,{battleId:b.id,revision:3,kind:"advance"});
  } else step(c,b,{battleId:b.id,revision:0,kind:"attack",target:foe.id});
  return c;
}
function command(c:Context,op:string,extra:Partial<AfterCommand>={}):AfterCommand {
  const v=afterView(c);
  return {op,token:v.token,battleId:v.battleId,target:v.choices[0]?.id,...extra};
}
function act(c:Context,op:string,extra:Partial<AfterCommand>={},reply:Record<string,unknown>={}) {
  return actAfter(c,command(c,op,extra),reply);
}
function reload(c:Context) {
  c.ext=parseExtensions(JSON.parse(JSON.stringify(mergeExtensions({},c.ext))));
}

it("击倒归实际出手人，旧战、逃跑、擂台、竞技、切磋均不开放",()=>{
  const c=win();
  expect(afterView(c).choices[0]).toMatchObject({winner:"沈青",name:"江白",mine:true});
  expect(view(c,c.ext.battleMemory.current).aftermath).toHaveLength(1);
  for (const d of [win(false,"spar"),win(false,"battle","地下擂台"),win(false,"battle","竞技场")])
    expect(afterView(d).choices).toEqual([]);
  const {c:ran,b}=fight();
  step(ran,b,{battleId:b.id,revision:0,kind:"run"});
  expect(afterView(ran).choices).toEqual([]);
  const old=structuredClone(c);
  delete old.ext.battleMemory.current.defeats;
  expect(afterView(old).choices).toEqual([]);
  expect(afterView({...c,sessionId:"else"}).choices).toEqual([]);
  c.round++;
  expect(afterView(c).choices).toEqual([]);
});
it("反击者拿处置权，同归于尽不产生处置",()=>{
  for(const mutual of [false,true]){
    const {b,c,foe}=fight();
    b.queue=[foe.id,"p0"];
    if(mutual)b.fighters[0].hp=1;
    const pending=step(c,b,{battleId:b.id,revision:0,kind:"advance"});
    step(c,pending,{battleId:b.id,revision:1,kind:"respond",choice:"counter"});
    expect(afterView(c).choices.map(x=>x.winner)).toEqual(mutual?[]:["沈青"]);
  }
});
it("多人胜利分开记功，一人逃走或被释放不替别人受罚",()=>{
  const {c}=fight(true);
  delete c.ext.battleMemory;
  c.sheets.陈舟={gender:"男",age:34,speed:2};
  let b=begin(c,{left:["沈青","顾云"],right:["江白","陈舟"]});
  b.fighters[2].hp=b.fighters[3].hp=1;
  b=step(c,b,{kind:"attack",battleId:b.id,revision:0,target:"p2"});
  expect(afterView(c).choices).toHaveLength(0);
  b=step(c,b,{kind:"advance",battleId:b.id,revision:1});
  b=step(c,b,{kind:"respond",choice:"block",battleId:b.id,revision:2});
  step(c,b,{kind:"advance",battleId:b.id,revision:3});
  expect(afterView(c).choices.map(x=>[x.id,x.winner,x.mine])).toEqual([["p2","沈青",true],["p3","顾云",false]]);
  expect(()=>act(c,"capture",{target:"p3"})).toThrow();
  act(c,"release",{target:"p2"});
  expect(afterView(c).choices.map(i=>i.id)).toEqual(["p3"]);
});
it("集市只写镇名仍能逃跑，实名不进入蒙面案卷和战后台词",()=>{
  const {c}=fight(false,"battle","落石镇");
  delete c.ext.battleMemory;
  c.ext.townVisit={venue:"market",room:""};
  c.ext.townBag={面具:1};c.ext.justice={masked:true};
  const b=begin(c,{left:["沈青"],right:["江白"]});
  expect(b.fighters[0].name).toBe("蒙面刺客");
  b.fighters[1].hp=1;
  step(c,b,{battleId:b.id,revision:0,kind:"attack",target:"p1"});
  act(c,"kill");
  expect(c.ext.justice.cases[0].identityConfirmed).toBe(false);
  expect(JSON.stringify(c.ext.justice.cases[0])).not.toContain("沈青");
  expect(c.ext.npcEvents.at(-1).line).not.toContain("沈青");
  expect(JSON.stringify(c.ext.npcEvents.at(-1))).not.toContain("沈青");
  expect(afterView(c).choices[0].actions).toContain("flee");
  act(c,"flee");
  expect(c.ext.townVisit.venue).not.toBe("market");
});
it("失去目标、物品变化或旧版本都必须重新确认",()=>{
  const c=win(), req=command(c,"kill");
  c.items.pop();
  expect(()=>actAfter(c,req,{})).toThrow();
  c.sheets.江白.dead=true;
  expect(afterView(c).choices).toEqual([]);
});
it("败者移动、失踪、被别人收押后，重新取令牌也不能再处置",()=>{
  for(const change of [{location:"东市"},{missing:true},{imprisoned:true},{away:true}]){
    const c=win();
    Object.assign(c.sheets.江白,change);
    expect(afterView(c).choices).toEqual([]);
    expect(()=>act(c,"kill",{target:"p1"})).toThrow();
  }
});
it("真实蒙面行刺获胜后保留同场证人、杀人案和匿名悬赏",()=>{
  const {c}=fight();
  delete c.ext.battleMemory;
  c.ext.townBag={面具:1};
  const street={...c,place:"集市",present:["江白","顾云"],day:1,skill:2,luck:1,
    items:[{name:"铜剑",owner:"江白",category:"equipment",source:"铁铺",quantity:1,acquiredRound:1}]};
  performShadow(street,"江白","mask",shadowView(street,"江白").token);
  performShadow(street,"江白","strike",shadowView(street,"江白").token);
  const b=street.ext.battleMemory.current;
  b.fighters[1].hp=1;
  step(street,b,{battleId:b.id,revision:0,kind:"attack",target:"p1"});
  reload(street);
  act(street,"kill");
  const record=street.ext.justice.cases.find((k:any)=>k.crime==="homicide");
  expect(record.identityConfirmed).toBe(false);
  expect(record.evidence[0].witnessName).toBe("顾云");
  expect(JSON.stringify(record)).not.toContain("沈青");
  expect(street.ext.worldMarks.at(-1).target).toBe("蒙面刺客");
});
it("模型故障走本地对话，契约仍需明确答复",async()=>{
  const c=win();
  const ask=command(c,"talk",{text:"还有话说吗？"});
  const reply=await planAfter(c,ask,async()=>{throw Error("offline")});
  expect(actAfter(c,ask,reply).stock).toBe(true);
  const req=command(c,"contract");
  const result=await planAfter(c,req,async()=>({line:"我不答应",agree:false}));
  expect(actAfter(c,req,result).line).toContain("拒绝");
  expect(c.sheets.江白.practice).toBeUndefined();
  expect(c.sheets.江白.serviceBond).toBeUndefined();
});
it("队友胜利只接受建议，模型可放人，不能替他杀人或拿走遗物",async()=>{
  const c=win(true);
  expect(afterView(c).choices[0]).toMatchObject({winner:"顾云",mine:false,actions:["advise"]});
  expect(()=>act(c,"kill")).toThrow();
  const req=command(c,"advise",{text:"兄弟，杀了他"});
  const reply=await planAfter(c,req,async prompt=>{
    expect(prompt).toContain("兄弟，杀了他");
    return {choice:"release",line:"走吧。"};
  });
  actAfter(c,req,reply);
  expect(c.sheets.江白.dead).toBeFalsy();
  expect(afterView(c).choices).toHaveLength(0);
  const other=win(true);
  act(other,"advise",{text:"你决定"},{choice:"kill"});
  expect(other.sheets.江白.dead).toBe(true);
  expect(other.items.some(i=>i.owner==="沈青")).toBe(false);
  expect(other.ext.justice?.wanted || "clear").toBe("clear");
});
it("击杀掉落、装备去重、选择部分领取、钱袋守恒，逃离保留命案",()=>{
  const c=win();
  const cmd=command(c,"kill");
  actAfter(c,cmd,{});
  expect(()=>actAfter(c,cmd,{})).toThrow();
  reload(c);
  expect(c.sheets.江白).toMatchObject({dead:true,alive:false});
  const offer=afterView(c).choices[0];
  expect(offer.loot.map(i=>i.name).sort()).toEqual(["灵石","铜剑","青袍","密信","药"].sort());
  expect(c.items.some(i=>i.owner==="江白"&&i.quantity>0)).toBe(false);
  expect(c.sheets.江白.money).toBe(0);
  expect(c.ext.justice.cases.at(-1).crime).toBe("homicide");
  expect(()=>act(c,"take",{loot:["bad"]})).toThrow();
  const ids=offer.loot.filter(i=>["灵石","药"].includes(i.name)).map(i=>i.id);
  expect(()=>act(c,"take",{loot:[ids[0],ids[0]]})).toThrow();
  const pick=command(c,"take",{loot:ids});
  actAfter(c,pick,{});
  expect(()=>actAfter(c,pick,{})).toThrow();
  expect(c.ext.economy.wallet.amount).toBe(16);
  expect(afterView(c).choices[0].loot.length).toBe(3);
  expect(c.items.find(i=>i.owner==="沈青"&&i.name==="药")?.quantity).toBe(2);
  act(c,"flee");
  expect(c.ext.justice.cases.at(-1).status).toBe("wanted");
  expect(afterView(c).choices).toEqual([]);
});
it("安葬与交官各自收尾，余物仍有去向",()=>{
  for(const op of ["bury","report"]) {
    const c=win();
    act(c,"kill");
    act(c,op);
    expect(c.sheets.江白.corpse.disposition).toBe(op);
    expect(afterView(c).choices).toHaveLength(0);
  }
});
it("旧行囊 qty 不丢，索取的实物不从卡面库存再次掉落",()=>{
  const c=win();
  c.sheets.江白.inventory=[{name:"铜剑",quantity:1}];
  c.items.push({name:"旧钱票",owner:"江白",qty:3});
  act(c,"demand",{item:"铜剑"},{agree:true});
  act(c,"kill");
  const drops=afterView(c).choices[0].loot;
  expect(drops.find(i=>i.name==="旧钱票")?.quantity).toBe(3);
  expect(drops.some(i=>i.name==="铜剑")).toBe(false);
});
it("藏物和他人财物不会由模型直接指定交割",async()=>{
  const c=win();
  const req=command(c,"demand",{text:"交出值钱的东西"});
  const answer=await planAfter(c,req,async()=>({item:"密信",agree:true,line:"给你。"}));
  expect(()=>actAfter(c,req,answer)).toThrow();
  expect(c.items.find(i=>i.name==="密信")?.owner).toBe("江白");
});
it("无衣装的旧卡不会凭空掉落默认套装，持有两件同名实物都保留",()=>{
  const c=win();
  delete c.sheets.江白.attire;
  c.items.push({owner:"江白",name:"铜剑",quantity:1,category:"equipment",tradeLot:"lot:2"});
  act(c,"kill");
  expect(afterView(c).choices[0].loot.map(i=>i.name).sort()).toEqual(["铜剑","铜剑","药","灵石","密信"].sort());
});
it("多轮对话延续，索要只认已知物，不同意不扣物，同意仅转一件",async()=>{
  const c=win();
  expect(afterView(c).choices[0].known).not.toContain("密信");
  act(c,"talk",{text:"你从哪里来？"},{line:"我从北渡来。"});
  reload(c);
  const request=command(c,"talk",{text:"谁指使的？"});
  const reply=await planAfter(c,request,async prompt=>{
    expect(prompt).toContain("北渡");
    expect(prompt).not.toContain("密信");
    return {line:"我自己。"};
  });
  actAfter(c,request,reply);
  expect(afterView(c).choices[0].dialogue).toHaveLength(2);
  expect(()=>act(c,"demand",{item:"密信"},{agree:true})).toThrow();
  act(c,"demand",{item:"药"},{agree:false,line:"不给。"});
  expect(c.items[2].quantity).toBe(2);
  act(c,"demand",{text:"给我一份药"},{agree:true,item:"药"});
  expect(c.items[2].quantity).toBe(1);
  expect(c.items.at(-1)?.owner).toBe("沈青");
  expect(c.ext.npcEvents.every((e:any)=>e.turnId===null)).toBe(true);
});
it("羞辱有反应，阉割只允许明确男性且不可重复",()=>{
  const c=win();
  act(c,"humiliate",{text:"败军之将"},{line:"这笔账我记下了。"});
  expect(c.ext.npcEvents.at(-1).line).toContain("这笔账");
  for(const gender of ["女","未详"]){
    c.sheets.江白.gender=gender;
    expect(()=>act(c,"castrate")).toThrow();
  }
  c.sheets.江白.gender="男";
  act(c,"castrate");
  expect(c.sheets.江白.eunuch).toBe(true);
  expect(()=>act(c,"castrate")).toThrow();
});
it("被俘人形物与真卡同号，入牢消耗实物，跨战仍可移交",()=>{
  const c=win();
  act(c,"capture");
  reload(c);
  const captive=afterView(c).captives[0];
  expect(c.items.find(i=>i.captiveId===captive.id)).toMatchObject({quantity:1,owner:"沈青"});
  expect(c.sheets.江白.attire.restraints).toContain("rope");
  delete c.ext.battleMemory.current;
  const req=command(c,"jail",{target:captive.id});
  actAfter(c,req,{});
  expect(listPrisoners(c.ext.consequences.dungeon,c.sheets).map(p=>p.name)).toContain("江白");
  expect(c.items.some(i=>i.captiveId)).toBe(false);
  expect(()=>actAfter(c,req,{})).toThrow();
});
it("奴隶契可拒，签下后隔轮召回，可再离队召回，不能隔空召死人",()=>{
  const c=win();
  act(c,"contract",{},{agree:false});
  expect(afterView(c).summons).toHaveLength(0);
  act(c,"contract",{},{agree:true});
  c.round++;
  const target=afterView(c).summons[0].id;
  act(c,"summon",{target});
  expect(c.ext.partyMembers).toContain("江白");
  expect(()=>act(c,"summon",{target})).toThrow();
  c.ext.partyMembers=[];
  act(c,"summon",{target});
  c.sheets.江白.dead=true;
  expect(afterView(c).summons).toHaveLength(0);
});
it("双修按选定方式结算，男男与女女各有记录，修为和经验只结一次",()=>{
  for(const gender of ["男","女"]){
    const c=win();
    c.sheets.沈青.gender=c.sheets.江白.gender=gender;
    const req=command(c,"dual",{essence:false});
    actAfter(c,req,{});
    reload(c);
    expect(c.ext.repute.chars.沈青.marks).toContain(gender==="男"?"龙阳之好":"磨镜之好");
    expect(c.sheets.沈青.practice.xp.dual).toBe(1);
    expect(c.sheets.沈青.cultivation.points).toBeGreaterThan(0);
    expect(()=>actAfter(c,req,{agree:true})).toThrow();
  }
});
it("离线续问不复读，也不编造去处或在场人",async()=>{
  const c=win();
  for(const text of ["从哪里来？","你记得谁？","你记得谁？"]){
    const ask=command(c,"talk",{text});
    actAfter(c,ask,await planAfter(c,ask));
  }
  const history=afterView(c).choices[0].dialogue;
  expect(history).toHaveLength(3);
  expect(new Set(history.map(x=>x.reply)).size).toBe(3);
  expect(history[2].reply).toMatch(/问过|又问|说过/);
});
it("先交谈再选精元，一次结清双方，重入可看上一次回执", async()=>{
  const c=win();
  c.sheets.沈青.status={hp:86,spirit:34};
  c.sheets.江白.status={hp:62,spirit:20};
  c.sheets.江白.cultivation={points:1};
  const req=command(c,"talk",{text:"一起调息一周天？"});
  actAfter(c,req,await planAfter(c,req,async()=>({line:"我们先说好怎么练。"})));
  expect(c.sheets.沈青.practice).toBeUndefined();
  expect(c.sheets.江白.status).toEqual({hp:62,spirit:20});
  reload(c);
  const submit=command(c,"dual",{essence:true,text:"我愿投入精元。"});
  const response=await planAfter(c,submit,async prompt=>{
    expect(prompt).toContain("先说好怎么练");
    expect(prompt).toContain("注入精元");
    return {line:"我愿意，一周天为限。",agree:true,essence:true};
  });
  actAfter(c,submit,response);
  reload(c);
  expect(afterView(c).choices).toHaveLength(0);
  const sheet=afterView(c).settlements[0];
  expect(sheet.essenceCost).toBe(12);
  expect(sheet.people.map(row=>row.name)).toEqual(["沈青","江白"]);
  expect(sheet.people[0].before).toMatchObject({hp:86,spirit:34,experience:0});
  expect(sheet.people[0].after).toMatchObject({hp:81,spirit:30,experience:1});
  expect(sheet.people[1].after).toMatchObject({hp:57,spirit:28,experience:1,points:9});
  expect(c.sheets.沈青.status.spirit).toBe(30);
  expect(c.ext.npcEvents.filter((e:any)=>e.action==="双修")).toHaveLength(1);
  const unchanged=JSON.stringify(c);
  expect(()=>actAfter(c,submit,{})).toThrow();
  expect(JSON.stringify(c)).toBe(unchanged);
});
it("灵力不足不扣资源，普通共修照常结算，商议只保留对话",async()=>{
  const c=win();
  c.sheets.沈青.status={spirit:3};
  expect(afterView(c).choices[0].practice?.canInvest).toBe(false);
  const before=JSON.stringify(c);
  expect(()=>act(c,"dual",{essence:true},{agree:true,line:"愿意。"})).toThrow(/灵力/);
  expect(JSON.stringify(c)).toBe(before);
  act(c,"dual",{essence:false},{agree:true,line:"我愿同练。"});
  expect(afterView(c).settlements[0].essenceCost).toBe(0);
  expect(c.sheets.沈青.status.spirit).toBe(11);
  const d=win();
  const ask=command(d,"talk",{discussion:"invest",text:"注入精元如何？"});
  const reply=await planAfter(d,ask,async()=>({line:"不愿意，还是另议。",agree:true,essence:true}));
  actAfter(d,ask,reply);
  expect(d.sheets.沈青.practice).toBeUndefined();
  expect(d.sheets.江白.practice).toBeUndefined();
  expect(afterView(d).choices[0].dialogue.at(-1)?.reply).toContain("另议");
  expect(d.ext.intimacy).toBeUndefined();
  expect(afterView(d).settlements).toEqual([]);
});
it("男女双方都可主动，只有选择注入且符合家事条件才落候选",()=>{
  for(const genders of [["男","女"],["女","男"],["女","女"],["男","男"]]){
    for(const essence of [false,true]){
      const c=win();
      c.sheets.沈青.gender=genders[0];
      c.sheets.江白.gender=genders[1];
      const possible=essence && genders[0]!==genders[1];
      const r=act(c,"dual",{essence},{agree:true,line:"我愿意。"});
      if(possible)expect(r).toMatchObject({family:{mother:genders[0]==="女"?"沈青":"江白"}});
      else expect(r).not.toHaveProperty("family");
      reload(c);
      expect(c.ext.intimacy).toHaveLength(1);
      expect(c.ext.intimacy[0].pregnancyRisk).toBe(possible?"high":"none");
      expect(afterView(c).settlements[0].pendingFamily).toBe(possible);
    }
  }
});
it("同一性格用本人小传、传音、旧约和已知事实。模型提供台词，分数和断线不代答",async()=>{
  const c=win();
  Object.assign(c.sheets.江白,{personality:"重诺寡言",speech:"自称在下",core:{want:"赎回祖屋"},
    biography:[{text:"曾同沈青守桥。"}],relationState:{axes:{trust:99,affection:97},history:[{text:"一同守夜",at:"昨夜",kind:"chat",deltas:{}}]}});
  c.ext.chatMemory=[{owner:"江白",with:"沈青",from:"沈青",round:1,threadId:"t",text:"带上笛子",weight:2}];
  c.ext.chatMemos=[{npc:"江白",round:1,fact:"约定三更会合"},{npc:"顾云",round:1,fact:"旁人账册"}];
  c.ext.promises=[{by:"江白",to:"沈青",what:"为你守住南门",status:"open",dueRound:8}];
  c.ext.npcEvents=[{id:"e",round:1,who:["沈青","江白"],knownBy:["江白"],weight:"notable",line:"送还家书"},
    {id:"q",round:1,who:["江白"],knownBy:["顾云"],line:"未见暗号",weight:"notable"}];
  const req=command(c,"dual",{text:"可愿同练？"});
  let capture="";
  const result=await planAfter(c,req,async prompt=>{capture=prompt;return {line:"桥上那一回，我还记得。今日免了。",agree:false}});
  expect(result.line).toContain("桥上那一回");
  for(const word of ["重诺寡言","自称在下","赎回祖屋","曾同沈青守桥","带上笛子","三更会合","为你守住南门","送还家书","一同守夜"])
    expect(capture).toContain(word);
  for(const word of ["旁人账册","未见暗号","密信"])expect(capture).not.toContain(word);
  const lost=await planAfter(c,req,async()=>{throw Error("offline")});
  expect(lost.stock).toBe(true);
  const invalid=await planAfter(c,req,async()=>({agree:true,line:""}));
  expect(invalid.stock).toBe(true);
  c.sheets.江白.relationState.axes.trust=2;
  await expect(planAfter(c,req)).rejects.toThrow("战局已变，请重看。");
  const refreshed=command(c,"dual",{text:req.text});
  const answer=await planAfter(c,refreshed,async()=>({line:"我愿同练。"}));
  expect(answer.line).toBe("我愿同练。");
});
it("旧记忆版本失效，角色的对白不替玩家改变双修结算",async()=>{
  const c=win();
  const stale=command(c,"dual");
  c.ext.npcEvents=[{id:"a",who:["江白"],knownBy:["江白"],weight:"notable",line:"老友送来口信",round:c.round}];
  expect(()=>actAfter(c,stale,{agree:true})).toThrow();
  act(c,"talk",{text:"不答应就杀了你。"},{line:"住手，我们可以谈赔偿。"});
  reload(c);
  expect(afterView(c).choices[0].actions).toContain("dual");
  const req=command(c,"dual",{essence:false,text:"还是按说好的吧。"});
  const reply=await planAfter(c,req,async()=>({line:"我不答应。",agree:false}));
  actAfter(c,req,reply);
  expect(c.sheets.江白.practice.xp.dual).toBe(1);
  expect(c.ext.npcEvents.some((e:any)=>e.action==="双修")).toBe(true);
  expect(afterView(c).settlements[0].dialogue.at(-1)?.reply).toBe("我不答应。");
  const legacy=win();
  delete legacy.sheets.沈青.age;
  delete legacy.sheets.江白.age;
  expect(afterView(legacy).choices[0].actions).toContain("dual");
});
it("蒙面对话不用真名的私信和关系，角色自己的说话方式仍保留",async()=>{
  const {c,b,foe}=fight();
  c.ext.townBag={面具:1};c.ext.justice={masked:true};
  b.fighters[0].masked=true;
  b.fighters[0].name="蒙面刺客";
  step(c,b,{battleId:b.id,revision:0,kind:"attack",target:foe.id});
  c.sheets.江白.speech="说话极慢";
  c.ext.chatMemory=[{owner:"江白",with:"沈青",from:"沈青",round:1,threadId:"t",text:"私下约定回廊见",weight:2}];
  let history="";
  await planAfter(c,command(c,"talk",{text:"我是谁？"}),async prompt=>{
    history=prompt;
    return {line:"我看不清你的脸。"};
  });
  expect(history).toContain("说话极慢");
  expect(history).not.toMatch(/沈青|回廊见/);
});
it("先商量精元方式，角色知道所指；一句答复不扣费，改选后按新约单独判定",async()=>{
  const c=win();
  c.sheets.江白.gender="女";
  const talk=command(c,"talk",{text:"你看这样行吗？",discussion:"invest"});
  let prompt="";
  const said=await planAfter(c,talk,async text=>{
    prompt=text;
    return {line:"只合修就好。",agree:true};
  });
  expect(JSON.parse(prompt).商议.方式).toContain("注入精元");
  expect(JSON.parse(prompt).商议.孕育).toContain("可能");
  expect(JSON.parse(prompt).行功).toBeUndefined();
  actAfter(c,talk,said);
  reload(c);
  expect(afterView(c).settlements).toHaveLength(0);
  expect(c.sheets.沈青.practice).toBeUndefined();
  const final=command(c,"dual",{essence:false,text:"那就不注入。"});
  const response=await planAfter(c,final,async text=>{
    prompt=text;
    return {line:"你的邀约我怎会拒绝？我愿意。",agree:true,essence:false};
  });
  expect(JSON.parse(prompt).前文[0][0]).toContain("商议注入精元");
  expect(JSON.parse(prompt).行功.方式).toContain("不注入");
  actAfter(c,final,response);
  expect(afterView(c).settlements[0]).toMatchObject({essenceCost:0,pendingFamily:false});
  expect(view(c,c.ext.battleMemory.current).hasSettlement).toBe(true);
});
it("未附带对话时，选定精元方式即可直接结算",async()=>{
  const c=win();
  const action=command(c,"dual",{essence:true});
  let calls=0;
  const response=await planAfter(c,action,async()=>{ calls++; return {line:"回应"}; });
  expect(calls).toBe(0);
  actAfter(c,action,response);
  expect(afterView(c).settlements[0].essenceCost).toBe(12);
  expect(c.ext.intimacy).toHaveLength(1);
});
it("模型未返回精元方式或返回不同方式时，按玩家提交的方式结算",async()=>{
  for(const requested of [true,false]){
    for(const reply of [{line:"知道了。"}, {agree:false,essence:!requested,line:"换一种吧。"}]){
      const c=win();
      const cmd=command(c,"dual",{essence:requested,text:"开始行功。"});
      const response=await planAfter(c,cmd,async()=>reply);
      actAfter(c,cmd,response);
      const receipt=afterView(c).settlements[0];
      expect(receipt.essenceCost).toBe(requested?12:0);
      expect(receipt.dialogue.at(-1)?.reply).toBe(reply.line);
    }
  }
});
