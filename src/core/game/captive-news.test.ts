import { expect, it } from "vitest";
import { ambush, begin, step, type Context } from "./battle-exchange";
import { advanceCaptives, captiveKnownBy, captivePrompt, custodyStamp, mergeTurnEvents, protectedCaptiveChange } from "./captive-news";
import { normalizeNpcEvents } from "./world-memory";
import type { GameItem } from "./types";
import { afterView, actAfter } from "./battle-aftermath";
import { present, type Scene } from "./commission-actions";

function caught(watchers:string[]=[]){
  const c:Context={me:"阿飞",sessionId:"章",sagaId:"书",round:1,
    sheets:{
      阿飞:{speed:99,age:25},徐凤年:{speed:1,age:23,relationState:{axes:{fear:12}}},
      徐骁:{role:"徐凤年之父",age:58},旁观者:{},盲者:{blind:true},倒地者:{unconscious:true},死者:{dead:true},
    },items:[],ext:{places:{current:"集市"},economy:{wallet:{amount:0,currency:"钱"}}}};
  const b=begin(c,{left:["阿飞"],right:["徐凤年"],mode:"battle"});
  const foe=b.fighters.at(-1)!;
  foe.hp=1;
  b.bystanders=watchers;
  step(c,b,{battleId:b.id,revision:0,kind:"attack",target:foe.id});
  const v=afterView(c);
  actAfter(c,{op:"capture",token:v.token,battleId:v.battleId,target:v.choices[0].id},{});
  return c;
}

it("擒住写实在场见证、畏惧和私有凭据，不按闹市补全城",()=>{
  const c=caught(["徐骁","盲者","倒地者","死者","失踪人"]);
  expect(c.ext.npcEvents.at(-1).knownBy).toEqual(["阿飞","徐凤年","徐骁"]);
  expect(c.sheets.徐凤年.relationState.axes.fear).toBeGreaterThan(12);
  expect(c.items.at(-1)?.hidden).toBe(true);
});

it("向在场人出示真人，凭据不配或看不见均不能认人",()=>{
  const c=caught();
  const w={...c,book:{seals:[]},cityAt:{people:["徐骁","盲者"]}} as unknown as Scene;
  const name=c.items.at(-1)!.name;
  expect(()=>present(w,name,"盲者")).toThrow();
  expect(present(w,name,"徐骁")).toContain("徐凤年本人");
  expect(c.sheets.徐凤年.battleCaptive.witnesses).toContain("徐骁");
  c.items.at(-1)!.captiveId="伪造";
  expect(()=>present(w,name,"徐骁")).toThrow();
});

function world(c:Context){
  return {...c,items:c.items as GameItem[],place:"集市",session:c.sessionId,present:["徐骁"]};
}
it("旧档仅通过最新抓获后的真实出示追认知情人",()=>{
  const c=caught(),card=c.sheets.徐凤年;
  const {id,alias,holder}=card.battleCaptive;
  card.battleCaptive={id,alias,holder};
  const show={kind:"witness",who:["阿飞","徐骁"],knownBy:["阿飞","徐骁"],line:"阿飞向徐骁出示「龟甲缚 · 徐凤年」，徐骁看过后把它还给了你。"};
  expect(captiveKnownBy(card,[show,...c.ext.npcEvents])).not.toContain("徐骁");
  c.ext.npcEvents.push(show);
  expect(captiveKnownBy(card,c.ext.npcEvents)).toContain("徐骁");
  expect(captivePrompt(world(c))).toContain("徐骁为救人");
});
it("无目击不泄露、正常看守不自逃，失去意识才同步解除",()=>{
  const c=caught();
  for(let i=0;i<20;i++){c.round++;advanceCaptives(world(c));}
  expect(ambush(c)).toBeUndefined();
  expect(c.sheets.徐凤年.battleCaptive.witnesses).toEqual(["阿飞","徐凤年"]);
  c.sheets.阿飞.unconscious=true;
  advanceCaptives(world(c));
  expect(c.sheets.徐凤年.battleCaptive).toBeUndefined();
  expect(c.items.some(i=>i.captiveId)).toBe(false);
  expect(c.sheets.徐凤年.captiveHistory.at(-1).line).toContain("受缚之辱");
});
it("只向有来往的亲信传一跳，未在场不能瞬移劫人",()=>{
  const c=caught(["旁观者"]);
  c.sheets.旁观者.faction=c.sheets.徐凤年.faction=c.sheets.徐骁.faction="北凉";
  c.sheets.旁观者.location=c.sheets.徐骁.location="异地";
  advanceCaptives(world(c));
  expect(c.sheets.徐凤年.battleCaptive.witnesses).toContain("徐骁");
  expect(ambush(c)).toBeUndefined();
  expect(c.ext.npcEvents.at(-1).knownBy).toEqual(["旁观者","徐骁"]);
});
it("救援者真实击败看守后才能带走本人，旧战不能重复营救",()=>{
  const c=caught(["徐骁"]);c.round++;
  c.sheets.徐骁.location="集市";
  advanceCaptives(world(c));
  expect(ambush(c)?.names).toEqual(["徐骁"]);
  const fight=begin(c,{left:["阿飞"],right:["徐骁"],mode:"battle"});
  expect(ambush(c)).toBeUndefined();
  fight.fighters[0].hp=1;
  const first=step(c,fight,{battleId:fight.id,revision:0,kind:"advance"});
  const end=first.pending?step(c,first,{battleId:fight.id,revision:1,kind:"respond",choice:"block"}):first;
  expect(end.outcome).toBe("right");
  expect(c.sheets.徐凤年.battleCaptive).toBeUndefined();
  expect(c.rescue?.name).toBe("徐凤年");
  expect(c.items.some(i=>i.captiveId)).toBe(false);
});
it("正文物品指令不能复制或转走凭据",()=>{
  expect(protectedCaptiveChange([],"龟甲缚 · 徐凤年")).toBe(true);
  expect(protectedCaptiveChange([{name:"旧物",captiveId:"a"} as GameItem],"旧物")).toBe(true);
  expect(protectedCaptiveChange([],"龟甲")).toBe(false);
});

it("未应战的同地追兵跨回合持续，实际开战后不再触发，离开范围则中止",()=>{
  const c=caught(["徐骁"]);
  c.sheets.徐骁.location="集市";
  advanceCaptives(world(c));
  expect(ambush(c)?.names).toEqual(["徐骁"]);
  c.round++;
  expect(ambush(c)?.names).toEqual(["徐骁"]);
  advanceCaptives(world(c));
  expect(ambush(c)?.names).toEqual(["徐骁"]);
  c.sheets.徐骁.location="北凉";
  expect(ambush(c)).toBeUndefined();
  c.sheets.徐骁.location="集市";
  begin(c,{left:["阿飞"],right:["徐骁"],mode:"battle"});
  c.round++;
  advanceCaptives(world(c));
  expect(ambush(c)).toBeUndefined();
  expect(captivePrompt(world(c))).not.toContain("追到眼前");
});
it("城镇地点空缺按主角人物卡核对追索范围，失去凭据就中止",()=>{
  const c=caught(["徐骁"]);
  c.ext.places.current="";
  c.sheets.阿飞.location=c.sheets.徐骁.location="王府";
  advanceCaptives({...world(c),place:"",present:[]});
  expect(ambush(c)?.names).toEqual(["徐骁"]);
  c.items=[];
  expect(ambush(c)).toBeUndefined();
});
it("提到远方人名、人物档案未定位，均不能当面出示",()=>{
  const c=caught(),name=c.items.at(-1)!.name;
  const w={...c,book:{seals:[]},narrative:"他想起远在北凉的徐骁。",entities:["徐骁"]} as unknown as Scene;
  expect(()=>present(w,name,"徐骁")).toThrow("不在场");
  expect(c.sheets.徐凤年.battleCaptive.witnesses).not.toContain("徐骁");
  w.narrative="";
  expect(()=>present(w,name,"徐骁")).toThrow("不在场");
  w.narrative="徐骁站在你面前，低头打量。";
  expect(present(w,name,"徐骁")).toContain("徐凤年本人");
  c.sheets.徐骁.location="集市";
  w.narrative="";
  expect(present(w,name,"徐骁")).toContain("徐凤年本人");
});
it("已脱身者只在本人到场时带回受俘记忆",()=>{
  const c=caught();
  c.sheets.阿飞.unconscious=true;
  advanceCaptives(world(c));
  expect(captivePrompt(world(c))).not.toContain("受缚之辱");
  expect(captivePrompt({...world(c),present:["徐凤年"]})).toContain("受缚之辱");
});

it("并发出示的证词与本轮转述合并，不因主回合覆盖而遗忘",()=>{
  const c=caught(),before=custodyStamp(c.sheets);
  const generated=structuredClone(c.ext.npcEvents);
  generated.at(-1).knownBy.push("旁观者");
  const w={...c,book:{seals:[]},cityAt:{people:["徐骁"]}} as unknown as Scene;
  present(w,c.items.at(-1)!.name,"徐骁");
  expect(custodyStamp(c.sheets)).not.toBe(before);
  expect(normalizeNpcEvents(c.ext)).toEqual([]);
  const events=mergeTurnEvents(c.ext,generated);
  expect(events.at(-1)?.line).toContain("徐骁");
  expect(captiveKnownBy(c.sheets.徐凤年,events)).toEqual(expect.arrayContaining(["徐骁","旁观者"]));
});

it("目击人可传音请护卫，护卫答应之后仍要有真实到场证据",()=>{
  const c=caught(["徐骁"]);c.sheets.徐骁.location="北凉";c.sheets.徐骁.faction="王府";
  c.ext.links=[{id:["徐骁","陈风"].sort().join("|"),a:"徐骁",b:"陈风",status:"accepted"}];
  c.sheets.陈风={guardFor:"徐骁",faction:"王府",role:"护卫",location:"北凉"};
  advanceCaptives(world(c));
  const cap=c.sheets.徐凤年.battleCaptive;
  expect(cap.rescueRequest).toMatchObject({from:"徐骁",to:"陈风",accepted:true});
  expect(c.ext.npcEvents.slice(-2).map((e:any)=>e.line).join(" ")).toMatch(/传音.*回音/);
  expect(ambush(c)).toBeUndefined();c.round++;advanceCaptives(world(c));
  expect(ambush(c)).toBeUndefined();c.sheets.陈风.location="集市";advanceCaptives(world(c));
  expect(ambush(c)?.names).toEqual(["陈风"]);
  delete c.sheets.陈风.location;expect(ambush(c)).toBeUndefined();
});
it("同轮追索不能把追索者自己补回在场名单",()=>{
  const c=caught(["徐骁"]);advanceCaptives(world(c));
  expect(c.sheets.徐凤年.battleCaptive.pursuit.actor).toBe("徐骁");
  expect(ambush(c)).toBeUndefined();
  c.scene={source:"story",place:"集市",people:["徐骁"],key:"story:集市"};
  expect(ambush(c)?.names).toEqual(["徐骁"]);
});
