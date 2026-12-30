import {describe,it,expect} from "vitest";
import {issueUniform,inspectUniform,wearUniform,restoreUniform,uniforms} from "./palace-uniform";
import {parseExtensions} from "./session-extensions";
import {openCase,emptyJusticeState} from "./justice";
import {visitAction,visitView,walkTo,townDestination} from "./town-visit";
import {setCraftWorn} from "./workshop-gear";
import {attireOfSheetGendered} from "./attire";
const me="云舟",hero={name:me,age:29,gender:"男"};
const law=openCase(emptyJusticeState(),{crime:"theft",round:1,identityConfirmed:true}).state;
const gate={op:"enter",venue:"palace"};
describe.each(["eunuch","guard"] as const)("制式实物 %s",kind=>{
  const other=kind==="eunuch"?"guard":"eunuch";
  const suit=()=>wearUniform(kind,me,hero,issueUniform(kind,me,[],1,1,1));
  it("槽位不重叠，领到未穿无效，两个职业不能混用，换回原装不造物",()=>{
    const {sheet,items,previous}=suit();
    const count=kind==="eunuch"?5:7;
    expect(uniforms[kind]).toHaveLength(count);
    expect(new Set(items.map(i=>i.craft!.slot)).size).toBe(count);
    expect(inspectUniform(kind,me,hero,items).active).toBe(false);
    expect(inspectUniform(kind,me,sheet,items).active).toBe(true);
    expect(inspectUniform(other,me,sheet,items).active).toBe(false);
    expect(items.every(i=>i.equipped)).toBe(true);
    const back=restoreUniform(me,sheet,items,previous);
    expect(back.sheet.attire.worn).toEqual(attireOfSheetGendered(hero).worn);
    expect(back.items).toHaveLength(count);expect(back.items.every(i=>!i.equipped)).toBe(true);
  });
  it("任何一件缺失、同名顶替、破损、转手、松开、重复编号或错槽都不能过",()=>{
    const {sheet,items}=suit();
    for(const i of items){
      const worn=sheet.attire.worn[i.craft!.slot]!;
      const test=(s:any,list:any[])=>expect(inspectUniform(kind,me,s,list).active,i.name).toBe(false);
      test(setCraftWorn(sheet,i,false),items);
      for(const change of [{equipped:false},{owner:"旁人"},{damaged:true},{hidden:true},{quantity:0},{quantity:2},{equipped:true,craft:undefined},
       {name:i.name+"仿品"},...[{durability:0},{slot:"intimate"},{recipe:"仿制"},{id:"wf:fake"}].map(b=>({craft:{...i.craft,...b}}))])
        test(sheet,items.map(j=>j===i?{...i,...change}:j));
      test(sheet,[...items,{...i,owner:"旁人"}]);
      const loose=structuredClone(sheet);
      loose.attire.worn[i.craft!.slot]!.state="loose";
      test(loose,items);expect(worn.state).toBe("worn");
    }
  });
  it("穿齐自动进内苑，读档保留，跨日看衣，摘帽收回资格；有实名通缉到门直接押往公堂",()=>{
    const {sheet,items}=suit();
    const cast={[me]:sheet};
    // 未通缉：穿齐进内苑，读档保留，跨日看衣，伪造/摘帽收回资格
    const cleanExt={justice:emptyJusticeState(),clock:{day:1,period:3}};
    const {patch}=visitAction(cleanExt,me,cast,gate,3,0,items);
    const saved=parseExtensions(JSON.parse(JSON.stringify({...cleanExt,...patch})));
    const live=visitView(saved,me,cast,items);
    expect(live.v.room).toBe("garden");
    expect(live.palace?.access.uniform).toBe(kind);
    expect(live.palace?.allowed.includes("throne")).toBe(kind==="guard");
    expect(live.palace?.allowed).not.toContain("gaol");
    expect(live.palace?.allowed).not.toContain("orchid");
    expect(visitView({...saved,clock:{day:2,period:0}},me,cast,items).v.room).toBe("garden");
    const copy=structuredClone(sheet),imitation=structuredClone(items);
    for(const i of imitation){
      const slot=i.craft!.slot;
      i.craft!.id="wf:court:"+kind+":"+slot+":仿制";
      copy.attire.worn[slot]!.itemId=i.craft!.id;
    }
    expect(visitView(saved,me,{[me]:copy},imitation).v.room).toBe("court");
    const bare={[me]:setCraftWorn(sheet,items.find(i=>i.craft?.slot==="accessory")!,false)};
    expect(visitView(saved,me,bare,items).v.room).toBe("court");
    expect(()=>visitAction(saved,me,bare,{...gate,room:"garden"},4,.999,items)).toThrow();
    expect(walkTo(cleanExt,townDestination("我走进皇宫",undefined),me,cast,items).townVisit.room).toBe("garden");
    // 实名通缉：即使穿齐制式衣，到宫门或走入皇宫也直接押往公堂并沿用原案
    const wantedExt={justice:law,clock:{day:1,period:3}};
    const arrested=visitAction(wantedExt,me,cast,gate,3,0,items).patch as any;
    expect(arrested.townVisit.venue).toBe("justice");
    expect(arrested.justice.cases[0].status).toBe("custody");
    const walked=walkTo(wantedExt,townDestination("我走进皇宫",undefined),me,cast,items);
    expect(walked.townVisit.venue).toBe("justice");
    expect(walked.justice.cases[0].status).toBe("custody");
  });
});
