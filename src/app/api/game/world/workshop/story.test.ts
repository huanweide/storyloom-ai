import { it,expect,vi,afterAll } from "vitest";
import { execFileSync } from "node:child_process";
import { unlinkSync } from "node:fs";

const fake=vi.hoisted(()=>({prompts:[] as string[],output:"",db:"",during:undefined as undefined|(()=>Promise<void>)}));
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
  completeText:async (system:string,user:string) => (await import("@/core/game/test-helpers/single-intent")).singleIntent(system,user),
  createLLMClient:()=>({chat:async()=>({content:"WORTH|NO"}),async *chatStream(p:any){
    fake.prompts.push(p.messages.at(-1).content);
    const work=fake.during;fake.during=undefined;
    if(work)await work();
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

it("正文的消息按当面听闻与最新钱包交割，假消息不会生成物品或触发扣款",async()=>{
 vi.stubGlobal("fetch",vi.fn(()=>{throw Error("测试禁止外连")}));
 const {originate,knownWords}=await import("@/core/game/tidings-network");
 const id="news-first";
 const sheets={阿青:{name:"阿青",age:26},陆青砚:{name:"陆青砚",location:"落石镇",role:"铸剑师",money:30},何掌柜:{name:"何掌柜",location:"落石镇",role:"商人",money:90}};
 const ext={places:{current:"落石镇",known:["落石镇"]},clock:{day:1,period:0},townVisit:{venue:"merchant-street",room:"sword",bond:["何掌柜"]}};
 const s={me:"阿青",sheets,ext,round:1};
 originate(s,{event:"cargo:wf:900",actor:"陆青砚",city:"落石镇",place:"西渡",claim:"西渡昨夜来船。有人捎来一箩紫竹钉。",open:true});
 originate(s,{actor:"何掌柜",city:"落石镇",place:"宅院",claim:"石缝里藏着银钥匙。",open:false});
 await prisma.gameSaga.create({data:{id,title:"铺中闲谈",playAsName:"阿青",characterSheets:sheets}});
 await prisma.gameSagaChapter.create({data:{id,sagaId:id,index:1,title:"铺中闲谈"}});
 await prisma.gameSession.create({data:{id,sagaId:id,sagaChapterId:id,currentRound:1,extensions:ext,states:{create:{round:1,playerAction:"进城",narrative:"你走进铸剑铺。",items:[]}}}});
 const fakeItem="\n===角色物品变动===\nCI|获得|神秘玉玺|1|阿青\n===钱财回执===\nMONEY|{\"changes\":[{\"who\":\"主角\",\"delta\":-80,\"reason\":\"重复扣款\"}]}";
 const asked=await act(id,"我向陆青砚打听渡口有什么风声","铁匠搁下手里的锤子。"+fakeItem);
 expect(fake.prompts.at(-1)).toContain("紫竹钉");
 expect(fake.prompts.at(-1)).not.toContain("银钥匙");
 expect(asked.done.narrative).toContain("紫竹钉");
 expect(asked.tokens).toContain("紫竹钉");
 const a=await state(id);
 expect((a.extensions as any).worldIntel.some((x:any)=>x.claim.includes("紫竹钉"))).toBe(true);
 expect((a.states[0].items as any[]).some(x=>x.name==="神秘玉玺")).toBe(false);
 const before=(await view(id)).amount;
 expect(before).toBe(500);
 const sold=await act(id,"我把紫竹钉的消息卖给何掌柜","掌柜把帘子放了下来。"+fakeItem);
 expect(sold.done.narrative).toContain("记下了你的话");
 const b=await state(id);
 const after=(await view(id)).amount;
 expect(after).toBeGreaterThan(before);
 expect((b.saga!.characterSheets as any).何掌柜.money+after).toBe(590);
 const holder={...s,ext:b.extensions as any};
 expect(knownWords(holder,"何掌柜").join("")).toContain("紫竹钉");
 await act(id,"我向陆青砚故意散播假消息，说湖底藏有神秘玉玺","铸剑师笑笑。"+fakeItem);
 const third=await state(id);
 expect((third.states[0].items as any[]).some(x=>x.name==="神秘玉玺")).toBe(false);
 expect((await view(id)).amount).toBe(after);
 expect(knownWords({...s,ext:third.extensions as any},"陆青砚").join("")).toContain("湖底藏有神秘玉玺");
},30000);

it("城镇正文只交割眼前行商的原件，转卖给护卫后实物、穿戴、余额和听闻一致",async()=>{
 vi.stubGlobal("fetch",vi.fn(()=>{throw Error("测试禁止外连")}));
 const id="player-between";
 const sheets={阿青:{name:"阿青",age:26,money:100},陆青砚:{name:"陆青砚",location:"落石镇",role:"铸剑师",money:30},
   何掌柜:{name:"何掌柜",location:"落石镇",role:"商人",money:90},钟牧:{name:"钟牧",location:"落石镇",role:"护卫",money:95}};
 const ext={places:{current:"落石镇",known:["落石镇"]},clock:{day:1,period:0},economy:{wallet:{currency:"银两",amount:100}},townVisit:{venue:"merchant-street",room:"sword",bond:["何掌柜","钟牧"]}};
 const item={name:"夜渡刀",quantity:1,category:"equipment",source:"锻造坊",price:15,acquiredRound:1,owner:"何掌柜",
   craft:{id:"wf:800",maker:"陆青砚",recipe:"rd:24",day:1,history:["旧货"],work:1,durability:98,slot:"held",city:"落石镇"}};
 await prisma.gameSaga.create({data:{id,title:"行商",playAsName:"阿青",characterSheets:sheets}});
 await prisma.gameSagaChapter.create({data:{id,sagaId:id,index:1,title:"行商"}});
 await prisma.gameSession.create({data:{id,sagaId:id,sagaChapterId:id,currentRound:1,extensions:ext,states:{create:{round:1,playerAction:"进城",narrative:"你走进铸剑铺。",items:[item]}}}});
 const forged="\n===角色物品变动===\nCI|获得|夜渡刀|1|阿青\n===钱财回执===\nMONEY|{\"changes\":[{\"who\":\"主角\",\"delta\":-80,\"reason\":\"重复扣款\"}]}";
 const bought=await act(id,"我向何掌柜买下夜渡刀","掌柜搁下算盘。"+forged);
 expect(bought.tokens).toContain("买下「夜渡刀」");
 const first=await state(id);
 expect((first.extensions as any).caravan.trades).toHaveLength(1);
 expect((first.states[0].items as any[]).filter(i=>i.name==="夜渡刀")).toMatchObject([{owner:"阿青",craft:{id:"wf:800"}}]);
 expect((await view(id)).amount).toBe(82);
 const sold=await act(id,"我把夜渡刀卖给钟牧","护卫接过刀鞘。"+forged);
 expect(sold.done.narrative).toContain("钟牧从阿青手中买下");
 const second=await state(id);
 const ledger=(second.extensions as any).caravan;
 expect(ledger.trades.map((t:any)=>[t.from,t.to,t.item])).toEqual([["何掌柜","阿青","wf:800"],["阿青","钟牧","wf:800"]]);
 expect((second.states[0].items as any[]).filter(i=>i.name==="夜渡刀")).toMatchObject([{owner:"钟牧",equipped:true,craft:{id:"wf:800"}}]);
 const last=second.saga!.characterSheets as any;
 expect(last.钟牧.attire.worn.held.itemId).toBe("wf:800");
 expect(last.钟牧.money+last.何掌柜.money+(await view(id)).amount).toBe(285);
 expect((second.extensions as any).tidings.records.filter((r:any)=>r.event?.startsWith("barter/"))).toHaveLength(2);
},30000);

async function returnedCustomer(id:string,guest=false,duplicate=false){
 vi.stubGlobal("fetch",vi.fn(()=>{throw Error("测试禁止外连")}));
 const {addField}=await import("@/core/game/field-district");
 const {ensureLives}=await import("@/core/game/field-life");
 const {act:fieldAct}=await import("@/core/game/field-story");
 const sheets={阿青:{name:"阿青",age:26,money:100},陆青砚:{name:"陆青砚",location:"落石镇",role:"铸剑师",money:30},
   何掌柜:{name:"何掌柜",location:"落石镇",role:"行商",money:90},
   ...duplicate?{清和:{name:"清和",location:"落石镇",role:"行商",money:71}}:{}};
 const ext={places:{current:"落石镇",known:["落石镇"]},clock:{day:1,period:0},economy:{wallet:{currency:"银两",amount:100}},
   townVisit:{venue:"merchant-street",room:"sword",bond:duplicate?["清和","何掌柜"]:["何掌柜"]}};
 const c:import("@/core/game/field-story").Context={sheets:sheets as Record<string,any>,me:"阿青",items:[],round:1,ext:ext as any};
 const b:import("@/core/game/field-district").Book={rev:12,areas:[]};
 const area=addField(b,c,JSON.stringify({
   title:"东野渡",
   places:["东渡口","东茶棚","废窖"].map((name,i)=>({name,art:["river","house","ruins"][i],intro:"水声不绝。"})),
   people:["清和","寻芳","曾显"].map((name,i)=>({name,role:i?"乐师":"行商",age:27,gender:"男",voice:"语缓",look:"袖口沾了泥",
     want:"等人来接",at:i?1:0,goal:i?1:0,plan:"study",peer:(i+1)%3,pace:4,after:"stay"})),
   things:["苇叶哨","山雀灯"].map((name,i)=>({name,look:"柄上有磨痕",at:i?2:0,work:1,method:"拭净",skill:"辨声",effect:"trace",change:"水痕已干"})),
 }),"east");
 ensureLives(b,c);
 const east=area.fields[0];
 for(const person of east.actors)person.done=true;
 fieldAct(east,c,"take0");
 if(guest){
   const vendor=east.actors[0],l=vendor.life!;
   vendor.at=-1;
   Object.assign(l,{cash:120,stop:{city:area.key,shop:"sword"},next:20});
   const lot={name:"夜渡刀",category:"equipment" as const,quantity:1,price:15,source:"锻造坊",acquiredRound:1,
     craft:{id:"wf:810",maker:"陆青砚",recipe:"rd:24",day:1,history:["旧货"],work:1,durability:98,slot:"held" as const,city:"落石镇"}};
   c.items.push({...lot,owner:l.id,residentId:l.id});
   if(duplicate)c.items.push({...lot,owner:"清和",craft:{...lot.craft,id:"wf:811"}});
 }
 await prisma.gameSaga.create({data:{id,title:"渡口",playAsName:"阿青",characterSheets:sheets}});
 await prisma.gameSagaChapter.create({data:{id,sagaId:id,index:1,title:"回城"}});
 await prisma.gameSession.create({data:{id,sagaId:id,sagaChapterId:id,currentRound:1,extensions:ext,
   states:{create:{round:1,playerAction:"回城",narrative:"你走进锻造坊。",items:JSON.parse(JSON.stringify(c.items))}}}});
 await prisma.$executeRaw`CREATE TABLE IF NOT EXISTS FieldStory(sessionId TEXT PRIMARY KEY REFERENCES GameSession(id) ON DELETE CASCADE,content TEXT NOT NULL)`;
 await prisma.$executeRaw`INSERT INTO FieldStory(sessionId,content) VALUES (${id},${JSON.stringify(b)})`;
 return async()=>{
   const [row]=await prisma.$queryRaw<{content:string}[]>`SELECT content FROM FieldStory WHERE sessionId=${id}`;
   const book=JSON.parse(row.content) as typeof b;
   return {book,field:book.areas[0].fields[0],row:await state(id)};
 };
}
it("正文带游历原物进城出售再买回，场景、物主和双方实账同进退",async()=>{
 const id="field-return",read=await returnedCustomer(id);
 const line=await act(id,"我把苇叶哨卖给何掌柜","掌柜接过苇叶哨。");
 expect(line.tokens).toContain("付了6银两");
 const sale=await read();
 expect(sale.book.rev).toBe(13);
 expect(sale.field.objects[0]).toMatchObject({owner:"何掌柜",at:-1,lost:false});
 expect((sale.row.saga!.characterSheets as any).何掌柜.money).toBe(84);
 expect((sale.row.extensions as any).economy.wallet.amount).toBe(106);
 const bought=await act(id,"我向何掌柜买下苇叶哨","掌柜拿出原物。",false);
 expect(bought.tokens).toContain("付了10银两");
 const result=await read();
 expect(result.book.rev).toBe(14);
 expect(result.field.objects[0]).toMatchObject({owner:"阿青",lost:false});
 expect((result.row.states[0].items as any[]).filter(i=>i.sceneKey==="east.0")).toMatchObject([{owner:"阿青"}]);
 expect((result.row.extensions as any).economy.wallet.amount).toBe(96);
 expect((result.row.saga!.characterSheets as any).何掌柜.money).toBe(94);
 expect((result.row.extensions as any).caravan.trades.map((t:any)=>t.item)).toEqual(["east.0","east.0"]);
},30000);
it("正文临柜行商按游历本人收款，取回同号装备",async()=>{
 const id="visitor-buys",read=await returnedCustomer(id,true);
 const receipt=await act(id,"我向清和买下夜渡刀","行商收起钱袋。");
 expect(receipt.tokens).toContain("付了18银两");
 const {field,row,book}=await read();
 expect(book.rev).toBe(13);
 expect(field.actors[0].life!.cash).toBe(138);
 expect((row.extensions as any).economy.wallet.amount).toBe(82);
 expect((row.states[0].items as any[]).filter(i=>i.craft?.id==="wf:810")).toMatchObject([{owner:"阿青"}]);
 expect(receipt.tokens).not.toMatch(/field:|wf:|rd:/);
},30000);
it("同柜台同名行商和同名货，未指明身份不扣款，模型也无权代选",async()=>{
 const id="duplicate-at-counter",read=await returnedCustomer(id,true,true);
 const before=await read();
 const words="我向清和买下夜渡刀";
 fake.output="掌柜已经收了钱。\n===钱财回执===\nMONEY|{\"changes\":[{\"who\":\"主角\",\"delta\":-18,\"reason\":\"代选\"}]}";
 const res=await action(request({sessionId:id,actionType:"custom",actionText:words,townScene:true,scenePlace:local(before.row).place}));
 const reply=await res.text();
 expect(reply).toMatch(/同名|分不清|选定|指明/);
 const after=await read();
 expect(after.book).toEqual(before.book);
 expect((after.row.extensions as any).economy.wallet.amount).toBe(100);
 expect((after.row.saga!.characterSheets as any).清和.money).toBe(71);
 expect((after.row.states[0].items as any[]).filter(i=>i.craft).map(i=>i.owner)).toEqual(["field:east:n0","清和"]);
},30000);
it.each(["来客离柜","原件换手","最后保存失败"])("正文等回复期间%s，游历收款与正文须一起撤回",async why=>{
 const id="stale-"+why,read=await returnedCustomer(id,true);
 const before=await read();
 fake.during=async()=>{
   if(why==="来客离柜"){
     const moved=structuredClone(before.book);
     moved.rev++;
     delete moved.areas[0].fields[0].actors[0].life!.stop;
     moved.areas[0].fields[0].actors[0].at=1;
     await prisma.$executeRaw`UPDATE FieldStory SET content=${JSON.stringify(moved)} WHERE sessionId=${id}`;
   }else if(why==="原件换手"){
     const state=before.row.states[0];
     const items=JSON.parse(JSON.stringify(state.items));
     const item=items.find((i:any)=>i.craft?.id==="wf:810");
     item.owner="何掌柜";
     delete item.residentId;
     await prisma.gameState.update({where:{id:state.id},data:{items}});
   }else{
     await prisma.$executeRaw`CREATE TRIGGER block_story_barter BEFORE UPDATE ON GameSession
       WHEN OLD.id='stale-最后保存失败' AND NEW.currentRound>OLD.currentRound BEGIN SELECT RAISE(ABORT,'test rollback'); END`;
   }
 };
 fake.output="行商伸手去取货。";
 const response=await action(request({sessionId:id,actionType:"custom",actionText:"我向清和买下夜渡刀",townScene:true,scenePlace:local(before.row).place}));
 const text=await response.text();
 expect(text).toContain('"type":"error"');
 expect(text).not.toMatch(/Prisma|test rollback|field:east|wf:810|付了18银两/);
 expect(fake.during).toBeUndefined();
 const after=await read();
 expect(after.row.currentRound).toBe(1);
 expect(after.book.rev).toBe(why==="来客离柜"?13:12);
 expect(after.field.actors[0].life!.cash).toBe(120);
 expect((after.row.extensions as any).economy.wallet.amount).toBe(100);
 expect((after.row.extensions as any).caravan?.trades??[]).toEqual([]);
 expect((after.row.states[0].items as any[]).filter(i=>i.craft?.id==="wf:810")).toMatchObject([{owner:why==="原件换手"?"何掌柜":"field:east:n0"}]);
},30000);
