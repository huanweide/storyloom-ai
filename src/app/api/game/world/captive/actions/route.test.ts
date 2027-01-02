import {beforeEach,expect,it,vi} from "vitest";
import {POST} from "./route";

const db=vi.hoisted(()=>({s:{} as any, writes:0}));
vi.mock("@/lib/prisma",()=>({prisma:{gameSession:{findUnique:async()=>structuredClone(db.s)}}}));
vi.mock("@/core/game/state-write",async(importOriginal)=>{
 const mod=await importOriginal<typeof import("@/core/game/state-write")>();
 return {...mod,stateWriter:mod.createStateWriter({
  async readSession(){
   const {extensions,currentRound,status,saga,states}=structuredClone(db.s);
   return {raw:extensions,updatedAt:new Date(),player:saga.playAsName,status,round:currentRound,stateId:states[0].id,stateItems:states[0].items};
  },
  async readSheets(){return {sheets:structuredClone(db.s.saga.characterSheets),updatedAt:new Date()}},
  async commitSession(sid,raw,writes,sheet){
   if(sid!=="s" || sheet?.sagaId!=="g" || writes[0]?.id!=="a")throw Error("未共同写档");
   db.s.extensions=JSON.parse(JSON.stringify(raw));
   db.s.states[0].items=writes[0].items;
   db.s.saga.characterSheets=sheet.sheets;
   db.writes++;
  },
  async commitSheets(){throw Error("禁止单独写卡")}
 })};
});
beforeEach(()=>{
 db.writes=0;
 db.s={id:"s",sagaId:"g",status:"active",currentRound:2,extensions:{economy:{wallet:{currency:"灵石",amount:7}},
   places:{current:"静室"},partyMembers:["徐凤年","江白"]},
   saga:{id:"g",playAsName:"阿飞",characterSheets:{
     阿飞:{},江白:{location:"异地"},徐骁:{location:"异地"},
     徐凤年:{gender:"男",money:6,weapons:["铜剑"],battleCaptive:{id:"c",holder:"阿飞",alias:"徐凤年",witnesses:["徐骁"]},
      relationState:{axes:{fear:12}},attire:{restraints:["rope"],worn:{outer:{name:"青袍",slot:"outer",state:"worn"}}}}}},
   states:[{id:"a",items:[
    {name:"龟甲缚 · 徐凤年",owner:"阿飞",quantity:1,captiveId:"c",bound:"阿飞",category:"quest"},
    {name:"铜剑",owner:"徐凤年",quantity:1,equipped:true,category:"equipment",effect:{atk:33}},
    {name:"药",owner:"徐凤年",quantity:2,hidden:true},
    {name:"药",owner:"江白",quantity:1}
   ]}]};
});
function command(mode:string,extra={}){
 return POST(new Request("http://local/",{method:"POST",body:JSON.stringify({sessionId:"s",id:"c",mode,confirm:true,...extra})}));
}

it("同一在押凭据被连续确认两次仅掉落拾取一次，镜像装备不重复，记案不向旧知情人泄露",async()=>{
 const results=await Promise.all([command("kill"),command("kill")]);
 expect(results.map(r=>r.status).sort()).toEqual([200,409]);
 const r=await results.find(r=>r.ok)!.json();
 expect(r.killed).toBe(true);
 expect(r.loot).toHaveLength(4);
 expect(r.loot).toContainEqual({name:"铜剑",quantity:1});
 expect(r.loot).toContainEqual({name:"灵石",quantity:6});
 expect(r.loot).toContainEqual({name:"青袍",quantity:1});
 expect(r.loot).toContainEqual({name:"药",quantity:2});
 expect(db.writes).toBe(1);
 const {saga,states,extensions}=db.s;
 expect(saga.characterSheets.徐凤年).toMatchObject({dead:true,hp:0,alive:false,money:0,exitRound:2});
 expect(saga.characterSheets.徐凤年.battleCaptive).toBeUndefined();
 const bag=states[0].items;
 expect(bag.some((i:any)=>i.captiveId||i.dropKey||i.owner==="场景"||i.owner==="徐凤年")).toBe(false);
 expect(bag.find((i:any)=>i.name==="铜剑")).toMatchObject({owner:"阿飞",equipped:false,effect:{atk:33}});
 expect(bag.find((i:any)=>i.name==="药"&&i.owner==="江白")).toMatchObject({quantity:1});
 expect(extensions.partyMembers).not.toContain("徐凤年");
 expect(extensions.economy.wallet.amount).toBe(13);
 expect(extensions.npcEvents.at(-1).knownBy).not.toContain("徐骁");
 expect(extensions.justice.cases[0]).toMatchObject({identityConfirmed:false,crime:"homicide"});
});
it("依战后规则结算一次，保持在押和实物，记录实际目击",async()=>{
 db.s.saga.characterSheets.徐骁.location="静室";
 db.s.saga.characterSheets.盲者={blind:true,location:"静室"};
 const before=structuredClone(db.s.states);
 const r=await command("castrate");
 expect(r.status).toBe(200);
 expect(await r.json()).toMatchObject({killed:false,fear:32,loot:[]});
 expect(db.s.saga.characterSheets.徐凤年).toMatchObject({eunuch:true,battleCaptive:{id:"c"}});
 expect(db.s.states).toEqual(before);
 expect(db.s.extensions.npcEvents.at(-1).knownBy).toContain("徐骁");
 expect(db.s.extensions.npcEvents.at(-1).knownBy).not.toContain("盲者");
 expect(db.s.extensions.justice.cases[0].crime).toBe("assault");
 expect((await command("castrate")).status).toBe(409);
 expect(db.writes).toBe(1);
});
it("禁止伪造持有人、并发转卖、无确认、非现行章节",async()=>{
 for(const extra of [{id:"别人的"},{confirm:false},{confirm:"true"}])expect((await command("kill",extra)).ok).toBe(false);
 expect((await command("cast")).ok).toBe(false);
 db.s.saga.characterSheets.徐凤年.battleCaptive.holder="乙";
 expect((await command("kill",{name:"徐凤年",holder:"阿飞"})).ok).toBe(false);
 db.s.saga.characterSheets.徐凤年.battleCaptive.holder="阿飞";
 db.s.states[0].items[0].owner="乙";
 expect((await command("kill")).ok).toBe(false);
 db.s.states[0].items[0].owner="阿飞";
 db.s.status="completed";
 expect((await command("kill")).ok).toBe(false);
 expect(db.writes).toBe(0);
});
it("如实物账有误整笔不落档",async()=>{
 db.s.states[0].items[1].quantity=-1;
 const before=structuredClone(db.s);
 expect((await command("kill")).ok).toBe(false);
 expect(db.s).toEqual(before);
 expect(db.writes).toBe(0);
});
it.each([{gender:"女"},{age:16},{age:"不明"},{eunuch:true},{dead:true}])("不合战后资格的处置不提交 %o",async patch=>{
 Object.assign(db.s.saga.characterSheets.徐凤年,patch);
 expect((await command("castrate")).ok).toBe(false);
 expect(db.writes).toBe(0);
});

function oath(terms:string,heaven:boolean){
 db.s.saga.characterSheets.徐凤年.captiveOaths=[{id:"oa",partyA:"阿飞",partyB:"徐凤年",terms,round:1,kind:"custom",
   knownBy:["阿飞","徐凤年","徐骁"],heaven,status:"active"}];
 db.s.saga.characterSheets.徐骁.location="静室";
}
it.each([["kill","阿飞应允：绝不杀你。"],["castrate","阿飞应允：不得阉割徐凤年。"]])("天道约束 %s 不能以在押处置绕过，全部账目不动",async(mode,terms)=>{
 oath(terms,true);
 const original=structuredClone(db.s);
 const res=await command(mode);
 expect(res.status).toBe(409);
 expect((await res.json()).error).toContain("天道");
 expect(db.s).toEqual(original);
 expect(db.writes).toBe(0);
});
it.each([["kill","阿飞应允：绝不杀你。"],["castrate","阿飞应允：不得阉割徐凤年。"]])("普通约 %s 同时落档违约、案卷和处置结果",async(mode,terms)=>{
 oath(terms,false);
 const res=await command(mode);
 expect(res.status).toBe(200);
 const card=db.s.saga.characterSheets.徐凤年;
 expect(card.captiveOaths[0]).toMatchObject({status:"broken",breach:{by:"阿飞",witnessedBy:expect.arrayContaining(["阿飞","徐凤年"])}});
 expect(db.s.extensions.npcEvents.some((e:any)=>e.kind==="deed"&&e.line.includes("违背"))).toBe(true);
 expect(db.s.extensions.justice.cases).toHaveLength(1);
 expect(db.s.extensions.repute).toBeUndefined();
 expect(db.writes).toBe(1);
});
