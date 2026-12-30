import {it,expect} from "vitest";
import {seedBoons} from "./boon";
import {advanceLinks,linkRows,spiritView,canWhisper,knowsVoice,voicePrompt} from "./companions";
import {canStandHere} from "./boon-presence";
import {pickVisitor,pickInfluence} from "./cast-trend";
import {hiddenNames} from "./battle-exchange";

function setup(background="宿主：寒山。只有寒山知道。"){
  return seedBoons({characters:[{name:"我方",background:"身份：茶商"},{name:"寒山",role:"药师",background:"来自北方"},
    {name:"月白",role:"器灵",background}]}, "我方");
}
it("只给宿主显示金手指，旁人没有空栏，私下传音不过界",()=>{
  const cast=setup();
  expect(linkRows(cast,"我方","我方")).toEqual([]);
  expect(linkRows(cast,"寒山","寒山")[0]).toMatchObject({name:"月白",kind:"器灵",direct:true});
  expect(hiddenNames("book","我方",cast,{}).has("月白")).toBe(true);
  expect(linkRows(cast,"寒山","我方")).toEqual([]);
  advanceLinks(cast,"我方","寒山在茶馆喝茶。",["寒山"],1,["寒山"]);
  expect(cast.月白.companion.memory.length).toBeGreaterThan(0);
  const before=cast.月白.companion.memory.length;
  advanceLinks(cast,"我方","又一杯。",["寒山"],1);
  expect(cast.月白.companion.memory).toHaveLength(before);
  expect(voicePrompt(cast,"寒山")).toContain("月白");
  expect(voicePrompt(cast,"我方")).not.toContain("月白");
});
it("相告、投影、开放与收回传音、实体各自判定",()=>{
  const cast=setup();
  const step=(text:string,day:number)=>advanceLinks(cast,"我方",text,["寒山","客人"],day);
  step("寒山没有告诉你月白的事。",1);
  expect(knowsVoice(cast.月白,"我方")).toBe(false);
  step("寒山告诉你，月白是他的器灵。",2);
  expect(knowsVoice(cast.月白,"我方")).toBe(true);
  expect(knowsVoice(cast.月白,"客人")).toBe(false);
  expect(canWhisper(cast.月白,"我方")).toBe(false);
  step("月白从寒山袖中现出投影。",3);
  expect(knowsVoice(cast.月白,"客人")).toBe(true);
  expect(knowsVoice(cast.月白,"路人")).toBe(false);
  expect(canStandHere(cast.月白,"茶馆")).toBe(false);
  expect(spiritView(cast.月白,"我方").companion.memory).toHaveLength(0);
  expect(linkRows(cast,"寒山","我方")[0].phase).toBe("显影");
  step("月白准许你传音。",4);
  expect(canWhisper(cast.月白,"我方")).toBe(true);
  step("月白切断了与你的传音。",5);
  expect(canWhisper(cast.月白,"我方")).toBe(false);
  step("月白重塑肉身，来到你身旁。",6);
  expect(canStandHere(cast.月白,"茶馆")).toBe(true);
});
it("公开背景只给名分和外显状态",()=>{
  const cast=setup("宿主：寒山。公开身份：天下皆知。私密日记。");
  expect(knowsVoice(cast.月白,"过客")).toBe(true);
  expect(JSON.stringify(spiritView(cast.月白,"过客"))).not.toContain("私密日记");
  expect(canWhisper(cast.月白,"过客")).toBe(false);
});
it("同场条件下，提高自建人物与强者现身、牵动奇遇的机会",()=>{
  const row={role:"刀客",castOrigin:true,faction:"岭北营"};
  const sheets={甲方:row,乙方:{...row,realm:"元婴后期"},丙方:{...row,authored:true},远客:{...row,authored:true,status:{location:"山洞"}},囚徒:{...row,imprisoned:true},主角:row};
  const appearances:Record<string,number>={};
  const stories:Record<string,number>={};
  const ctx={sheets,seed:"局",hero:"主角",place:"长街"};
  for(let i=1;i<=2000;i++){
    const name=pickVisitor(ctx,i,[]);
    if(name) appearances[name]=(appearances[name]||0)+1;
    const tie=pickInfluence(ctx,String(i));
    if(tie) stories[tie.name]=(stories[tie.name]||0)+1;
  }
  console.log("出场对照",appearances,stories);
  for(const counts of [appearances,stories]){
    expect(counts.乙方).toBeGreaterThan(counts.甲方*1.5);
    expect(counts.丙方).toBeGreaterThan(counts.甲方*1.5);
    expect(counts.主角).toBeUndefined();
  }
  expect(appearances.远客).toBeUndefined();
  expect(appearances.囚徒).toBeUndefined();
  expect(pickVisitor({...ctx,place:"卧房"},30,[])).toBeUndefined();
});
