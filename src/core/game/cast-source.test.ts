import {it,expect} from "vitest";
import {readFileSync,readdirSync} from "node:fs";
import {join} from "node:path";
import {importRoleCard, readProfile} from "./cast-source";
import {buildSagaPayload} from "./world-setup";
import {seedBoons,settleBoons,readBoons,boonContext} from "./boon";
import {prepareCast,castRepute,visitingCast} from "./cast-world";
import {palaceCast} from "./palace";
import {seatCourt,courtView,speak} from "./rain-inner";
import {setupAcquaintances,isAcquainted} from "./world-acquaintance";
import {planRelic,applyRelic} from "./boon-inventory";

function start(snapshot:any,hero:string,cast:any={}) {
  prepareCast(snapshot,hero,cast);
  const sheets=seedBoons(snapshot,hero);
  const items:any[]=[];
  const text="今夜有雨。";
  settleBoons({sheets,hero,items,receipt:readBoons(sheets,hero,text),session:"a",round:1,text});
  return {sheets,items};
}

it("君主和楼主都可另选、可外出，亲近与声名各自有凭据",()=>{
  const setup={characters:[
    {name:"顾青",role:"主角",background:"身份：掌柜。"},
    {name:"旧君",role:"皇帝",background:"曾掌兵。"},
    {name:"林杏",role:"医师",background:"性格：温柔；外貌：青衣；已掌握：渡水。"},
    {name:"卫然",role:"将军",background:"王朝：东川王朝；亲密关系：与主角是兄弟。"}
  ]};
  const {sheets}=start(setup,"顾青",{emperor:"卫然",owner:"林杏"});
  expect(sheets.卫然.role).toBe("皇帝");
  expect(sheets.旧君.role).not.toBe("皇帝");
  expect(sheets.顾青.dynasty).toBe("东川王朝");
  expect(sheets.卫然.relationNote).toContain("兄弟");
  expect(isAcquainted(setupAcquaintances(setup),"顾青","卫然")).toBe(true);
  expect(Object.values(palaceCast(sheets,"顾青")).some((x:any)=>x.role==="天子")).toBe(false);
  const s:any={sheets,me:"顾青",ext:{clock:{day:1,period:"morning"}},round:1};
  seatCourt(s);
  const person=courtView(s).find(p=>p.name==="林杏")!;
  expect(person.label).toBe("林杏");
  expect(person.image).not.toContain("shenzhaowei");
  expect(sheets.林杏.abilities).toEqual(["渡水"]);
  expect(sheets.林杏.appearance).toBe("青衣");
  expect(JSON.stringify(speak(s,"林杏","闲话",false))).not.toContain("沈照微");
  expect(sheets.沈照微).toBeUndefined();
  s.ext.clock={day:5,period:2};
  expect(courtView(s).map(p=>p.name)).not.toContain("林杏");
  expect(courtView(s).length).toBeGreaterThan(1);
  expect(visitingCast(sheets,s.ext.clock,"茶馆","顾青")).toEqual(["林杏"]);
  s.ext.clock.period=3;
  expect(visitingCast(sheets,s.ext.clock,"长街","顾青")).toEqual(["卫然"]);
  expect(courtView(s).map(p=>p.name)).toContain("林杏");
  expect(castRepute(sheets).chars.卫然.fame).toBeGreaterThan(70);
  expect(boonContext(sheets,"顾青")).toContain("东川王朝");
});
it("普通设定不把解说中的皇帝变成本人",()=>{
  expect(readProfile("身份：内侍；替皇帝拿衣服。").sovereign).toBe(false);
});
it("道具真实效用与是否识破分开",()=>{
  const setup={characters:[{name:"顾青",background:"随身物品：迷魂香、隔音符、留影镜、匿形符。"}]};
  const {sheets,items}=start(setup,"顾青");
  sheets.守卫={name:"守卫",realm:"化神"};
  const use=planRelic(items,"顾青","我放出迷魂香","守卫",["守卫"],sheets);
  expect(use?.prompt).toContain("真品");
  expect(use?.prompt).toContain("化神");
  expect(use?.prompt).not.toContain("必定昏迷");
  applyRelic(use,items,sheets,"顾青",false,2);
  expect(items.some(i=>i.name==="迷魂香")).toBe(false);
  expect(sheets.守卫.relicState).toBeTruthy();
  expect(planRelic(items,"顾青","我放出迷魂香","守卫",["守卫"],sheets)).toBeUndefined();
  expect(planRelic(items,"顾青","我不使用隔音符","",[],sheets)).toBeUndefined();
});
const cards=process.env.STORYLOOM_CARD_FIXTURES;
it.skipIf(!cards)("玩家提供的五绝与三张配套卡",()=>{
  const files=readdirSync(cards!).filter(f=>/^角色卡-.*(?:（巅峰期）|（清醒堕落·绿帽奴系统线）|（关系巅峰期·阿飞线）|（阿飞专属）)\.md$/.test(f));
  expect(files.length).toBe(8);
  const list=files.map(f=>importRoleCard(readFileSync(join(cards!,f),"utf8")));
  const setup=buildSagaPayload(list,{playAsCardId:list.find(x=>x.name==="阿飞")!.id});
  expect(setup.playAsName).toBe("阿飞");
  const {sheets,items}=start(setup,"阿飞");
  for(const [name,art] of [["段智兴","一阳指"],["欧阳锋","蛤蟆功"],["王重阳","先天纯阳功"],["洪七公","降龙十八掌"],["黄药师","弹指神通"]]) {
    expect(sheets[name]?.abilities,name).toContain(art);
    expect(castRepute(sheets).chars[name].fame).toBeGreaterThan(70);
  }
  expect(sheets.段智兴.role).toBe("皇帝");
  expect(sheets.段智兴.aliases).toContain("南帝");
  expect(sheets.阿飞.dynasty).toBe("大理皇朝");
  expect(sheets.阿飞.abilities).toEqual(expect.arrayContaining(["小李飞刀","无锋直刺"]));
  expect(sheets.阿飞.abilities).not.toContain("匿影步");
  expect(sheets.林仙儿.relationNote).toContain("女友");
  expect(sheets.姬绯.companion.host).toBe("阿飞");
  expect(boonContext(sheets,"阿飞")).toContain("破限半拍");
  const owned=items.filter(x=>x.owner==="阿飞").map(x=>x.name);
  expect(owned).toEqual(expect.arrayContaining(["迷魂香","匿形符","微型留影镜","疗伤丹","三寸七分薄刃飞刀"]));
  expect(owned).not.toContain("升级版迷魂香");
  expect(owned).not.toContain("隔音符");
  const text="【姬绯·发放】物品「升级版迷魂香」；物品「隔音符」；掌握《匿影步》；修为+100。";
  settleBoons({sheets,hero:"阿飞",items,text,receipt:readBoons(sheets,"阿飞",text),round:2,session:"a"});
  expect(items.find(x=>x.name==="隔音符")?.source).toBe("姬绯");
  expect(sheets.阿飞.abilities).toContain("匿影步");
  expect(items.find(x=>x.name==="迷魂香")?.description).toContain("金丹");
});
