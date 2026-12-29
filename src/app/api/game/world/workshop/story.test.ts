import { it,expect,vi,afterAll } from "vitest";
import { execFileSync } from "node:child_process";
import { unlinkSync } from "node:fs";

const fake=vi.hoisted(()=>({prompts:[] as string[],output:"",db:""}));
vi.mock("@/lib/prisma",async()=>{
  const {PrismaClient}=await import("@/generated/prisma/client");
  const {PrismaBetterSqlite3}=await import("@prisma/adapter-better-sqlite3");
  const {tmpdir}=await import("node:os"),{join}=await import("node:path");
  const {randomUUID}=await import("node:crypto");
  fake.db=join(tmpdir(),"storyloom-craft-"+randomUUID()+".db");
  const url="file:"+fake.db.replaceAll("\\","/");
  const ddl=execFileSync(process.execPath,["node_modules/prisma/build/index.js","migrate","diff","--from-empty","--to-schema","prisma/schema.prisma","--script"],
    {encoding:"utf8",env:{...process.env,DATABASE_URL:url,CHECKPOINT_DISABLE:"1"}});
  const {DatabaseSync}=await import("node:sqlite");
  const db=new DatabaseSync(fake.db);db.exec(ddl);db.close();
  return {prisma:new PrismaClient({adapter:new PrismaBetterSqlite3({url})})};
});
vi.mock("@/core/llm/game-client",()=>({
  getEffectiveConfig:async()=>({writerModel:"fixture",provider:"fixture"}),
  completeText:async()=>"",
  createLLMClient:()=>({async *chatStream(p:any){
    fake.prompts.push(p.messages.at(-1).content);
    for(const s of fake.output.match(/.{1,5}|\n/gu)||[])yield {content:s};
  }}),
}));
import {prisma} from "@/lib/prisma";
import {visitView} from "@/core/game/town-visit";
import {POST as action} from "../../action/route";
import {POST as visit} from "../visit/route";
import {GET as shop} from "./route";
afterAll(async()=>{await prisma.$disconnect();if(fake.db)unlinkSync(fake.db);vi.unstubAllGlobals()});
const request=(body:unknown)=>new Request("http://localhost/",{method:"POST",body:JSON.stringify(body)});
const view=async(id:string)=>(await shop(new Request("http://localhost/?sessionId="+id))).json();
const state=(id:string)=>prisma.gameSession.findUniqueOrThrow({where:{id},include:{saga:true,states:{take:1,orderBy:{round:"desc"}}}});
const local=(row:Awaited<ReturnType<typeof state>>)=>visitView(row.extensions as any,"阿青",row.saga!.characterSheets as any);
async function act(id:string,words:string,output:string,town=true){
 const v=local(await state(id));
 fake.output=output;
 const status=await action(request({sessionId:id,actionType:"custom",actionText:words,...town?{townScene:true,scenePlace:v.place}:{}}));
 const data=await status.text();
 expect(status.status,data.slice(0,250)).toBe(200);
 const events=data.split("\n").filter(s=>s.startsWith("data: ")).map(s=>JSON.parse(s.slice(6)));
 expect(events.find(e=>e.type==="error")).toBeUndefined();
 const done=events.find(e=>e.type==="game_done");
 expect(done).toBeTruthy();
 const tokens=events.filter(e=>e.type==="token").map(e=>e.content).join("");
 expect(tokens).not.toContain("CRAFT|");
 return {tokens,done};
}
it.each([
 ["sword","玄铁令","accessory",["玄铁"],"铁砧上锤出三道山纹。","请锻一枚玄铁令，背面刻山纹"],
 ["cloth","飞燕夜行披肩","outer",["净布","丝线"],"领口缝双层暗袋，绣燕纹。","夜路要把信藏在领子里，替我想个做法"]
] as const)("真实回合与落库：%s 自由委托到交货",async(room,name,slot,needs,method,words)=>{
 vi.stubGlobal("fetch",vi.fn(()=>{throw Error("测试禁止外连")}));
 const id="test-"+room;
 const sheets={阿青:{name:"阿青",age:26},陆青砚:{name:"陆青砚",location:"落石镇"},锦娘:{name:"锦娘",location:"落石镇"},何掌柜:{name:"何掌柜",location:"落石镇",money:120}};
 await prisma.gameSaga.create({data:{id,title:"测试",playAsName:"阿青",characterSheets:sheets}});
 await prisma.gameSagaChapter.create({data:{id,sagaId:id,index:1,title:"出门"}});
 await prisma.gameSession.create({data:{id,sagaId:id,sagaChapterId:id,currentRound:1,extensions:{places:{current:"落石镇",known:["落石镇"]},clock:{day:1,period:0},townVisit:{venue:"merchant-street",room}},states:{create:{round:1,playerAction:"进城",narrative:"你来到了铺子。",items:[]}}}});
 const counterfeit="\n===角色物品变动===\nCI|gain|"+name+"|1|阿青\nMONEY|{\"changes\":[{\"who\":\"主角\",\"delta\":-80,\"reason\":\"重复扣款\"}]}";
 const first=await act(id,words,"师傅铺开一张纸，描下轮廓。\nCRAFT|"+JSON.stringify({name,slot,needs,method})+counterfeit);
 expect(fake.prompts.at(-1)).toContain("CRAFT|");
 expect(first.tokens).toContain("工钱");
 const proposal=await view(id);expect(proposal.quote?.name).toBe(name);expect(proposal.amount).toBe(500);
 expect((await state(id)).states[0].items).not.toContainEqual(expect.objectContaining({name}));
 const pay="照这个价，托你包办（工单"+proposal.quote.id+"）";
 const confirmed=await act(id,pay,"师傅点头，把样纸收进了抽屉。"+counterfeit,room==="sword");
 expect(confirmed.done.narrative).toContain("包办");
 const paid=await view(id);
 expect(paid.amount).toBe(500-proposal.quote.fee);expect(paid.orders).toHaveLength(1);
 expect(paid.gear).toHaveLength(0);
 for(let i=0;i<proposal.quote.days;i++){
   const now=local(await state(id));
   const r=await visit(request({sessionId:id,op:"dawn",revision:now.v.revision}));
   expect(r.status,(await r.text()).slice(0,200)).toBe(200);
 }
 const got=await view(id);
 expect(got.gear).toHaveLength(1);expect(got.gear[0]).toMatchObject({name,owner:"阿青",craft:{maker:proposal.keeper}});
 expect(got.orders).toHaveLength(0);
 await act(id,"拿起来看看工艺。","你细看成品，手指抚过纹路。");
 expect(fake.prompts.at(-1)).toContain(got.gear[0].craft.id);
 expect((await view(id)).amount).toBe(paid.amount);
 expect((await view(id)).gear).toHaveLength(1);
 expect(got.trades.length).toBeGreaterThan(0);
 const row=await state(id);
 const sale=got.trades[0];
 expect(row.states[0].items).toContainEqual(expect.objectContaining({name:sale.name,owner:sale.buyer,craft:expect.objectContaining({id:sale.id})}));
 expect((row.saga!.characterSheets as any)[sale.buyer].money).toBeDefined();
},30000);

it("真实推演写账，师傅自拟新样、跨日上架、正文购买与下轮回忆",async()=>{
 vi.stubGlobal("fetch",vi.fn(()=>{throw Error("测试禁止外连")}));
 const id="test-research";
 const sheets={阿青:{name:"阿青",age:26},陆青砚:{name:"陆青砚",location:"落石镇",craftKnowledge:85,craftSkill:86,money:21},裴九:{name:"裴九",role:"护卫",needs:{risk:100},location:"落石镇",money:100}};
 await prisma.gameSaga.create({data:{id,title:"测试",playAsName:"阿青",characterSheets:sheets}});
 await prisma.gameSagaChapter.create({data:{id,sagaId:id,index:1,title:"出门"}});
 await prisma.gameSession.create({data:{id,sagaId:id,sagaChapterId:id,currentRound:1,extensions:{places:{current:"落石镇",known:["落石镇"]},clock:{day:1,period:0},townVisit:{venue:"merchant-street",room:"sword"}},states:{create:{round:1,playerAction:"进城",narrative:"你来到了铺子。",items:[]}}}});
 const draft={research:true,name:"回风甲",slot:"armor",method:"侧缝叠甲挡刀，后背仍须留心。",needs:["精铁","皮革"]};
 const extra="\n===角色物品变动===\nCI|gain|回风甲|1|阿青\nMONEY|{\"changes\":[{\"who\":\"主角\",\"delta\":-80,\"reason\":\"重复扣款\"}]}";
 const first=await act(id,"师傅，最近在研发什么？","他提笔画出甲片。\nCRAFT|"+JSON.stringify(draft)+extra);
 expect(first.done.narrative).toContain("尚待试制");
 expect(fake.prompts.at(-1)).toContain('"research":true');
 const initial=await view(id);expect(initial.amount).toBe(500);expect(initial.quote).toBeUndefined();
 expect(initial.innovation.client).toBe("裴九");expect(initial.gear).toHaveLength(0);
 for(let i=0;i<5&&!(await view(id)).innovation.shelf.length;i++){
   const now=local(await state(id));
   const r=await visit(request({sessionId:id,op:"dawn",revision:now.v.revision}));
   expect(r.status,(await r.text()).slice(0,200)).toBe(200);
 }
 const [offer]=(await view(id)).innovation.shelf;
 expect(offer?.name).toBe("回风甲");
 const sold=await act(id,"买下回风甲","他把甲递了过来。"+extra);
 expect(sold.done.narrative).toContain(offer.id);
 const after=await view(id);expect(after.amount).toBe(500-offer.price);
 expect(after.gear).toHaveLength(1);expect(after.gear[0].craft.id).toBe(offer.id);
 expect(after.innovation.works[0].sold).toBe(1);
 expect(JSON.stringify(after.gear)).not.toContain("侧缝叠甲");
 await act(id,"我穿这身方便转身吗？","他指了指护肩。");
 expect(fake.prompts.at(-1)).toContain(offer.id);
 expect(fake.prompts.at(-1)).toContain(offer.purpose);
 expect((await view(id)).amount).toBe(500-offer.price);
},30000);

it("在衣坊看到锦娘穿着自己买的铁坊新甲，离店看不见她的私人物品",async()=>{
 vi.stubGlobal("fetch",vi.fn(()=>{throw Error("测试禁止外连")}));
 const id="test-traded-armor";
 const sheets={阿青:{name:"阿青",age:26},陆青砚:{name:"陆青砚",location:"落石镇",craftKnowledge:85,craftSkill:90,money:20},锦娘:{name:"锦娘",location:"落石镇",needs:{risk:99},money:100}};
 const {advanceWorkshops}=await import("@/core/game/workshop-story");
 const c={me:"阿青",round:1,sheets,items:[] as any[],ext:{places:{current:"落石镇",known:["落石镇"]},clock:{day:1,period:0},townVisit:{venue:"merchant-street",room:"sword"}}};
 advanceWorkshops(c,true);c.ext.clock.day=6;advanceWorkshops(c,false);
 const armor=c.items.find(i=>i.owner==="锦娘"&&i.equipped&&i.craft?.slot==="armor");
 expect(armor).toBeTruthy();
 c.ext.townVisit.room="cloth";
 await prisma.gameSaga.create({data:{id,title:"测试",playAsName:"阿青",characterSheets:sheets}});
 await prisma.gameSagaChapter.create({data:{id,sagaId:id,index:1,title:"出门"}});
 await prisma.gameSession.create({data:{id,sagaId:id,sagaChapterId:id,currentRound:1,extensions:c.ext,states:{create:{round:1,playerAction:"进城",narrative:"你来到了衣坊。",items:c.items}}}});
 await act(id,"锦娘，你肩上的东西是谁打的？","她拍拍护肩。");
 const prompt=fake.prompts.at(-1)!;
 expect(prompt.includes(armor.name+"〔"+armor.craft.id+"〕落石镇陆青砚制，现归锦娘")).toBe(true);
 expect(prompt.includes("近身挡击")).toBe(true);
 const {workshopPrompt,bookFor}=await import("@/core/game/workshop");
 expect(workshopPrompt(c.items,bookFor(c),{city:"落石镇",me:c.me,present:[]})).not.toContain(armor.craft.id);
 armor.equipped=false;
 expect(workshopPrompt(c.items,bookFor(c),{city:"落石镇",me:c.me,present:["锦娘"]})).not.toContain(armor.craft.id);
},30000);
