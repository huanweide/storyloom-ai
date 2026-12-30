import {expect,it} from "vitest";
import {readFileSync,readdirSync} from "node:fs";
import {join} from "node:path";
import {importRoleCard,readProfile} from "./cast-source";
import {seedBoons} from "./boon";
import {prepareCast,castRepute} from "./cast-world";
import {advanceWorldAutoEvents,guardianToCharacterSheet,type WorldAutoState} from "./world-auto-events";
import {materializeTreasureItem} from "./world-substance";

const hero="方圆";
function setup(cast:any[]) {
  const snapshot={characters:[{name:hero,background:"身份：跑堂"},...cast]};
  prepareCast(snapshot,hero);
  return seedBoons(snapshot,hero);
}
function draw(sheets:Record<string,any>,fame?:number) {
  let total=0,related=0,people=0,treasures=0,factions=0,stories=0;
  const byName:Record<string,number>={};
  const repute=castRepute(sheets);
  if(fame!==undefined) for (const name of Object.keys(sheets)) repute.chars[name]={name,fame};
  let inspected=false;
  for(let seed=1;seed<=50;seed++){
    let state:WorldAutoState|undefined;
    let x=seed;
    const rng=()=>((x=Math.imul(x,1664525)+1013904223)>>>0)/4294967296;
    for(let month=0;month<24;month++){
      const input={clock:{day:month*30+1,period:1,clockVersion:2},rng,factions:["元平会","松风坞"],
        cast:{sheets,repute,seed:"对照"+seed,hero}};
      const result=advanceWorldAutoEvents(state,input);
      state=result.state;
      for(const e of result.spawned){
        total++;
        const from=e.inspiration;
        if (!from) continue;
        related++;
        byName[from.name]=(byName[from.name]||0)+1;
        if (e.factions.includes(from.faction)) factions++;
        if (e.guardian?.faction===from.faction && e.guardian.background.includes(from.name)) people++;
        if (e.treasure.desc.includes(from.name)) treasures++;
        if (e.detailLine.includes(from.name)) stories++;
        if(!inspected && e.guardian){
          const sheet=guardianToCharacterSheet(e.guardian,e.place,1).sheet;
          expect(sheet.faction).toBe(from.faction);
          expect(sheet.background).toContain(from.name);
          expect(sheet.name).not.toBe(from.name);
          expect(e.knownByPlayer).toBe(false);
          expect(materializeTreasureItem(e.treasure,hero,1).name).toBe(e.treasure.name);
          inspected=true;
        }
      }
    }
  }
  return {total,related,people,treasures,factions,stories,byName};
}
it("陌生人名、组织与名望独立改变真实月度事件",()=>{
  const cast=["铜鹤","柳焰","海棠","观澜","远山"].map((name,i)=>({name,role:"掌印官",background:"势力："+["铜灯社","夜航局","星河会","百泉堂","渡海盟"][i]+"。名声：举世闻名。已掌握：云潮"+i+"式。"}));
  const sheets=setup(cast);
  const empty=draw({}),low=draw(sheets,5),high=draw(sheets,95);
  console.log("替换卡对照",JSON.stringify({empty,low,high}));
  expect(empty.related).toBe(0);
  expect(high.total).toBe(empty.total);
  expect(low.related).toBeGreaterThan(0);
  expect(high.related).toBeGreaterThan(low.related*1.5);
  expect(high.related).toBeLessThan(high.total*.75);
  expect(Object.keys(high.byName)).toHaveLength(5);
  expect(high.people).toBeGreaterThan(0);
  expect(high.stories).toBe(high.related);
  expect(high.treasures).toBeGreaterThan(0);
  expect(high.factions).toBe(high.related);
  expect(draw(sheets,95)).toEqual(high);
});
it("同名号无资历不封帝、不加名望",()=>{
  const unknown=readProfile("身份：说书人。世人戏称南帝。","南帝");
  expect(unknown.famous).toBe(false);
  expect(readProfile("身份：南帝。外号由来不详。").sovereign).toBe(false);
});
const root=process.env.STORYLOOM_CARD_FIXTURES;
it.skipIf(!root)("真实五张原卡与同卡低名望对照",()=>{
  const cast=readdirSync(root!).filter(f=>f.endsWith("（巅峰期）.md")).map(f=>importRoleCard(readFileSync(join(root!,f),"utf8")));
  const sheets=setup(cast.map(c=>({name:c.name,role:c.role,background:c.content})));
  const groups=cast.map(c=>sheets[c.name!].faction);
  const low=draw(sheets,5),actual=draw(sheets);
  console.log("五卡对照",JSON.stringify({groups,low,actual}));
  expect(groups).toEqual(expect.arrayContaining(["丐帮","大理皇朝","全真道门","桃花岛","白驼山庄"]));
  expect(actual.related).toBeGreaterThan(low.related*1.5);
  expect(Object.keys(actual.byName)).toHaveLength(5);
});
