import { it,expect } from "vitest";
import { battleDamageRule } from "./battle-profile";
import { effectOf } from "./study-loadout";
import { ultimateReady } from "./battle-ultimate";
import { personalTechnique } from "./battle-personal-technique";

it("跨一级压制到顶，同境十二层仍可补足",()=>{
  expect(battleDamageRule("炼气圆满","筑基初期").band).toBe("crush");
  expect(battleDamageRule("炼气一层","炼气十二层").mul).toBeGreaterThan(.7);
  expect(battleDamageRule("金丹后期","金丹初期").mul).toBeGreaterThan(1);
});
it("空手也能定招，两势可用",()=>{
  expect(personalTechnique({},["直拳"])?.art).toBe("直拳");
  expect(ultimateReady(2)).toBe(true);
});
it("心法精进后增加气血",()=>{
  const hp=(mastery:string)=>effectOf("九阳真经",{powerPanel:{arts:[{name:"九阳真经",mastery}]}}).hp;
  expect(hp("化境")).toBeGreaterThan(hp("登堂"));
});

import {begin,step,settleFighterVitals,view,type Context} from "./battle-exchange";
import {battleStats} from "./study-loadout";
import {finishBout,startingHp,trackVitals,vitality} from "./combat-vitals";
import {fittedLook,fittings} from "./yunxi-fittings";
import {quickStrength,quickResolveBattle} from "./battle-quick";
import type {BattleRecord} from "./battle-types";

function pair(mine:string,other:string,armed=false){
  const c:Context={me:"青",sagaId:"s",sessionId:"se",items:[],round:1,ext:{places:{current:"渡口"}},sheets:{
    青:{speed:20,realm:mine,...armed?{abilities:["穿云掌","九阳真经"],ultimate:{art:"穿云掌"}}:{}},
    乙:{speed:20,powerPanel:{realm:other}}}};
  const b=begin(c,{left:["青"],right:["乙"],mode:"battle"});
  return {c,b};
}
it("无门槛空手绝技，选定其他招式后普通重击不再偷耗战势",()=>{
  for(const bound of [false,true]){
    const {c,b}=pair("金丹","金丹",bound);
    b.fighters[0].momentum=2;
    const q=step(c,b,{kind:"attack",battleId:b.id,revision:0,target:"p1",stance:"heavy"});
    expect(!!q.rounds.at(-1)?.moves[0].ultimate).toBe(!bound);
    expect(q.fighters[0].momentum).toBe(bound?2:0);
  }
});
it("跨境普通一击受温和威压不写死封顶，满势绝技无视威压全额爆发",()=>{
  const {c,b}=pair("炼气圆满","筑基初期",true);
  b.fighters[0].momentum=2;
  const q=step(c,b,{kind:"attack",skill:"穿云掌",battleId:b.id,revision:0,target:"p1",stance:"heavy"});
  expect(q.rounds.at(-1)?.moves[0].ultimate).toBe(true);
  const damage=b.fighters[1].hp-q.fighters[1].hp;
  const normal=pair("炼气圆满","筑基初期",true);
  const a=step(normal.c,normal.b,{kind:"attack",skill:"穿云掌",battleId:normal.b.id,revision:0,target:"p1",stance:"heavy"});
  expect(a.rounds.at(-1)?.moves[0].ultimate).toBeFalsy();
  const normalDmg=normal.b.fighters[1].hp-a.fighters[1].hp;
  expect(damage).toBeGreaterThan(normalDmg);
  expect(view(c,q).fighters[1].momentum).toBeUndefined();
});
it("时装只取衣柜预设，实装叠加一次，全部脱下不加属性",()=>{
  const preset=fittings.female[0],look={name:preset.name,gender:"female",hp:9999};
  const stats=battleStats({battleFashion:look});
  expect(stats.hp).toBe(112);expect(stats.speedBonus).toBe(1);
  expect(fittedLook({...look,name:"伪造"})).toBeUndefined();
  expect(fittedLook({...look,states:Object.fromEntries(Object.keys(preset.pieces).map(k=>[k,"off"]))})).toBeUndefined();
  expect(battleStats({}).hp).toBe(100);
});
it("气血兼容旧栏，消耗与恢复双向更新，结算不重复升级",()=>{
  const s={status:{hp:70},trainingState:{stamina:40,health:90}};
  const sync=trackVitals({青:s});
  s.trainingState.stamina=30;sync({青:s});
  expect(s.status.hp).toBe(30);
  expect(startingHp(s,200)).toBe(60);
  const restore=trackVitals({青:s});s.status.hp=85;restore({青:s});
  expect(s.trainingState.stamina).toBe(85);
  finishBout(s,75,150,"a");finishBout(s,75,150,"a");
  expect(battleStats(s).hp).toBe(100);
  finishBout(s,75,150,"b");expect(battleStats(s).hp).toBe(106);
  expect(vitality(s)).toBe(50);
});
it("同境、小境差、大境差双向实战，弱方可凭所学与绝技破局",()=>{
  for(const [mine,other,armed,won] of [
    ["筑基初期","筑基初期",false,true],
    ["筑基初期","筑基后期",true,true],
    ["炼气圆满","筑基初期",true,true],
    ["筑基初期","炼气圆满",false,true],
  ] as const){
    const match=pair(mine,other,armed);
    let b=match.b;
    for(let i=0;i<80&&!b.result;i++){
      const cmd=b.pending?{kind:"respond",choice:"pass"}:b.queue[0]==="p0"?
        {kind:"attack",target:"p1",skill:armed?"穿云掌":"",stance:(b.fighters[0].momentum||0)>=2?"heavy":"steady"}:{kind:"advance"};
      b=step(match.c,b,{battleId:b.id,revision:b.revision,...cmd});
    }
    expect(b.result).toBeTruthy();
    expect(b.fighters[0].hp>0,mine+" vs "+other).toBe(won);
    settleFighterVitals(match.c,b,match.c.sheets);
    expect(vitality(match.c.sheets.青)).toBeGreaterThan(0);
  }
});
it("快速战斗以相同随机样本比较三种境界差",()=>{
  for(const realm of ["炼气圆满","炼气一层","筑基初期"]){
    let wins=0;
    for(let i=0;i<100;i++){
      const b={left:["甲"],right:["乙"],status:"active",rounds:[],hp:{甲:100,乙:100},maxHp:{甲:100,乙:100}} as unknown as BattleRecord;
      const strength=quickStrength(b,{甲:{realm},乙:{realm:"炼气圆满"}});
      const seq=[(i%10+.5)/10,(Math.floor(i/10)+.5)/10];
      if(quickResolveBattle(b,{strength,rng:()=>seq.shift()!}).outcome==="left")wins++;
    }
    console.log(realm+" 对 炼气圆满，百场胜数",wins);
    if(realm==="筑基初期")expect(wins).toBeGreaterThanOrEqual(95);
    else expect(wins).toBeGreaterThan(0);
  }
});

it("同一主动招式随修习增强，人物卡只有旧式 abilities 也生效",()=>{
 const force=(xp:number)=>effectOf("穿云掌",{abilities:["穿云掌"],study:{lessons:[{name:"穿云掌",xp,need:3,source:"teach"}]}}).force;
 expect(force(8)).toBeGreaterThan(force(3));
});
it("普通对手也会蓄势施展自己的拳招，不提前公开底牌",()=>{
 const {c,b}=pair("筑基","筑基");
 b.fighters[1].momentum=2;
 expect(view(c,b).ultimates?.乙).toBeUndefined();
 let q=step(c,b,{kind:"defend",battleId:b.id,revision:0});
 q=step(c,q,{kind:"advance",battleId:b.id,revision:q.revision});
 expect(q.pending?.signature?.art).toBe("直拳");
 q=step(c,q,{kind:"respond",choice:"pass",battleId:b.id,revision:q.revision});
 expect(q.rounds.at(-1)?.moves[0].ultimate).toBe(true);
 expect(q.fighters[1].momentum).toBe(0);
});
