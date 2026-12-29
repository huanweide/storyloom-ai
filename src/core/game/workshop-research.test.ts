import {describe,it,expect} from "vitest";
import {advanceWorkshops,craftScene,craftReply,craftSettlement,readDraft} from "./workshop-story";
import {workshopView,transact,workshopPrompt,type CraftContext,type Shop} from "./workshop";
import {mergeExtensions,parseExtensions} from "./session-extensions";

function setup(kind="sword",high=true):CraftContext{
 const keeper=kind==="sword"?"陆青砚":"锦娘";
 const people={裴九:{needs:{risk:89,fatigue:5},stage:2},阿三:{needs:{fatigue:22,risk:11}}};
 const maker={name:keeper,role:kind==="sword"?"铸剑师":"裁缝",location:"落石镇",money:50,
   knowledge:high?(kind==="sword"?["淬火","叠锻","铰接"]:["裁剪","绗缝","纳底"]):[],
   skills:high?(kind==="sword"?["千锤百炼","铸甲"]:["刺绣","织锦"]):[],craftSkill:high?88:8};
 const c:CraftContext={me:"阿青",round:3,items:[],ext:{places:{current:"落石镇"},clock:{day:1,period:0},
   townVisit:{venue:"merchant-street",room:kind,city:{people}}},sheets:{阿青:{name:"阿青"},[keeper]:maker,
   裴九:{name:"裴九",role:"巡街护卫",location:"落石镇",money:120},阿三:{name:"阿三",role:"挑夫",location:"落石镇",money:80}}};
 advanceWorkshops(c,true);
 return c;
}
function to(c:CraftContext,day:number){c.ext.clock.day=day;return advanceWorkshops(c,false)}
const store=(c:CraftContext)=>c.ext.workshops.shops[0] as Shop;
describe("手艺人研发",()=>{
 it("护卫遇险驱动护具研究，翌日尚未掌握，读档后制成且可追溯",()=>{
  const c=setup();to(c,2);
  const first=workshopView(c).innovation;
  expect(first?.client).toBe("裴九");
  expect(first?.works).toHaveLength(0);
  const resumed=JSON.parse(JSON.stringify(c));resumed.ext=parseExtensions(mergeExtensions({},resumed.ext));
  to(resumed,7);
  const r=store(resumed).research!.recipes[0];
  expect(r).toMatchObject({author:"陆青砚",client:"裴九",kind:"sword",slot:"armor"});
  expect(r.id).toMatch(/^rd:/); expect(r.needs.length).toBeGreaterThan(1);
  expect(workshopView(resumed).recipes.map(x=>x.id)).not.toContain(r.id);
  const snap=structuredClone(resumed);to(resumed,7);expect(resumed).toEqual(snap);
 });
});


it.each(["买下第 3 号","买下第3号"])("柜台显示的号码可以直接在正文使用 %s",words=>{
 const c=setup();to(c,4);const v=workshopView(c),i=v.innovation!.shelf[0];
 expect(i.id).toBe("wf:3");
 const reply=answer(c,words);expect(reply.scene.decision).toBe("buy");
 expect(workshopView(c).amount).toBe(v.amount-i.price);
 expect(workshopView(c).gear[0].craft.id).toBe(i.id);
 expect(()=>transact(c,{revision:v.revision,address:v.address,op:"buyNovel",id:i.id})).toThrow();
 expect(answer(c,words).scene.decision).toBe("missing");
});
it("每次试成后留一天谈下一张图，没人询问也会自行开工",()=>{
 const c=setup();to(c,4);
 expect(craftScene(c,question)?.lead).toBeUndefined();
 to(c,5);expect(craftScene(c,question)?.lead).toBeDefined();
 const other=structuredClone(c);
 const stock=structuredClone(store(c).stock);answer(c,question,design);
 expect(store(c).stock).toEqual(stock);expect(store(c).research?.project?.origin).toBe("story");
 to(c,6);expect(store(c).research?.project?.progress).toBeGreaterThan(0);
 to(other,6);expect(store(other).research?.project?.origin).toBe("artisan");
 to(other,9);expect(craftScene(other,question)?.lead).toBeDefined();
});


it("同等学识下，不同专长的师傅会改变工法",()=>{
 const a=setup(),b=setup();
 for(const [c,skill] of [[a,"淬火"],[b,"铰接"]] as const){
  Object.assign(c.sheets.陆青砚,{skills:[skill],knowledge:70});
  to(c,2);
 }
 expect(store(a).research?.project?.idea.method).toContain("淬火");
 expect(store(b).research?.project?.idea.method).toContain("铰接");
});

const question="师傅，近来谁给了你灵感？眼下琢磨到哪一步了？";
const design={research:true,name:"雁回甲",slot:"armor",needs:["精铁","皮革"],method:"错缝铆接，转肩更灵活，护不住腰部。"};
function answer(c:CraftContext,action:string,plan?:unknown,prose="我先试试。"){
 const s=craftScene(c,action)!;
 const response=craftReply(s,readDraft(plan?"CRAFT|"+JSON.stringify(plan):"").draft,prose);
 craftSettlement(c,response);return response;
}
it("正文中的灵感归匠人，保留访客未付草图；新作上市后可以点名购买，离场后仍能据实描述",()=>{
 const c=setup();c.ext.economy={wallet:{amount:400,currency:"银两"}};
 answer(c,"替我锻造玄铁令");const before=workshopView(c);
 const idea=answer(c,question,design);
 expect(idea.scene.prompt).toContain("裴九");expect(idea.scene.prompt).toContain('"research":true');
 expect(idea.line).toContain("雁回甲"); expect(store(c).research?.project?.origin).toBe("story");
 expect(workshopView(c).quote).toEqual(before.quote);expect(workshopView(c).amount).toBe(before.amount);
 expect(workshopView(c).gear).toHaveLength(0);
 answer(c,question,{...design,name:"重名甲"});
 expect(store(c).research?.project?.idea.name).toBe("雁回甲");
 to(c,3);const v=workshopView(c),offer=v.innovation!.shelf[0];expect(offer?.name).toBe("雁回甲");
 const study=answer(c,"师傅，铺中最近出了什么新作？能讲讲它的用处吗？");
 expect(study.scene.prompt).toContain("雁回甲");expect(study.scene.prompt).not.toContain("错缝铆接");
 expect(study.protect).toBe(true);
 answer(c,"我不买下雁回甲");answer(c,"买下雁回甲要多少钱？");
 expect(workshopView(c).amount).toBe(before.amount);
 const stale=craftReply(craftScene(c,"买下雁回甲")!,undefined);
 const sold=answer(c,"我买下「雁回甲」。");
 expect(sold.line).toContain("雁回甲");expect(workshopView(c).amount).toBe(before.amount-offer.price);
 expect(workshopView(c).quote).toEqual(before.quote);expect(workshopView(c).gear[0].craft.id).toBe(offer.id);
 expect(()=>craftSettlement(c,stale)).toThrow();
 expect(workshopPrompt(c.items,c.ext.workshops,{me:c.me,city:"帝都",present:[]})).toContain("护住要害");
 expect(answer(c,"买下雁回甲").protect).toBe(true);
});
it("柜台与正文共用同一件实物，玩家不能私自抄图，买后可改制",()=>{
 const c=setup();c.ext.economy={wallet:{amount:400,currency:"银两"}};to(c,4);
 const v=workshopView(c),offer=v.innovation!.shelf[0];expect(offer).toBeTruthy();
 c.ext.townBag={断刃:1};
 const cmd={op:"buyNovel",address:v.address,id:offer.id,revision:v.revision};
 const next=transact(c,cmd);
 expect(()=>transact(next,cmd)).toThrow();
 const after=workshopView(next);
 expect(after.gear[0].forShop).toBe(true);
 expect(()=>transact(next,{...cmd,revision:after.revision,op:"study",recipe:after.gear[0].craft.recipe})).toThrow();
 expect(transact(next,{...cmd,revision:after.revision,op:"refit"}).message).toContain(offer.name);
});
it("手艺不足会耗料返工，学识改变构造，练习后才会掌握",()=>{
 const c=setup("sword",false); to(c,2);
 const p=store(c).research!.project!;expect(p.idea.needs).toContain("断刃");
 to(c,6);expect(store(c).research?.failures).toBe(1);
 expect(store(c).research?.recipes).toHaveLength(0);expect(store(c).stock["皮革"]).toBe(2);
 to(c,14);expect(store(c).research?.recipes[0].name).toBe(p.idea.name);
});
it("衣坊听见脚夫抱怨负重，匠人外出停工，老账缺少新料仍可离场恢复",()=>{
 const c=setup("cloth");c.ext.townVisit.city.people.阿三.needs.fatigue=100;
 store(c).stock={净布:2};to(c,2);expect(store(c).research?.project?.aim).toBe("carry");
 c.sheets.锦娘.away=true;to(c,7);expect(store(c).research?.project?.progress).toBe(0);
 c.sheets.锦娘.away=false;to(c,14);
 expect(store(c).research?.recipes[0]).toMatchObject({client:"阿三",author:"锦娘",slot:"outer"});
 expect(store(c).market?.receipts.some(t=>t.buyer==="阿三"&&t.name===store(c).research?.recipes[0].name)).toBe(true);
});
it("闲聊、拒绝、禁用效果、单一材料或凭空制物不立项",()=>{
 for(const [questionText,changes,prose] of [
 ["今天天气如何",{},""],[question,{},"这活我做不了"],[question,{method:"佩戴者能通行无阻。"},""],
 [question,{needs:["精铁"]},""],[question,{needs:["精铁","星辰"]},""],[question,{research:false},""]
 ] as const) {
  const c=setup();answer(c,questionText,{...design,...changes},prose);
  expect(store(c).research?.project).toBeUndefined();expect(store(c).quote).toBeUndefined();
 }
});
