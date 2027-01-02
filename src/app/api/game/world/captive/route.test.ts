import {beforeEach,expect,it,vi} from "vitest";
import {GET,POST} from "./route";
import {GET as ledger,POST as show} from "./oaths/route";
import {completeText} from "@/core/llm/game-client";

const db=vi.hoisted(()=>({s:{} as any}));
vi.mock("@/lib/prisma",()=>({prisma:{gameSession:{findUnique:async()=>structuredClone(db.s)}}}));
vi.mock("@/core/llm/game-client",()=>({completeText:vi.fn()}));
vi.mock("@/core/game/state-write",async(importOriginal)=>{
 const module=await importOriginal<typeof import("@/core/game/state-write")>();
 return {...module,stateWriter:module.createStateWriter({
  async readSession(){
   const {extensions,currentRound,status,saga,states}=structuredClone(db.s);
   return {raw:extensions,updatedAt:new Date(),player:saga.playAsName,status,round:currentRound,stateId:states[0].id,stateItems:states[0].items};
  },
  async readSheets(){return {sheets:structuredClone(db.s.saga.characterSheets),updatedAt:new Date()}},
  async commitSession(_id,raw,writes,sheet){
   db.s.extensions=JSON.parse(JSON.stringify(raw));
   if(writes[0])db.s.states[0].items=writes[0].items;
   if(sheet)db.s.saga.characterSheets=sheet.sheets;
  },
  async commitSheets(){throw Error("禁止单独写卡")}
 })};
});
beforeEach(()=>{
 vi.mocked(completeText).mockReset();
 db.s={status:"active",currentRound:2,extensions:{},saga:{id:"g",playAsName:"阿飞",characterSheets:{
 阿飞:{},徐凤年:{role:"世子",realm:"金丹中期",battleCaptive:{id:"k",holder:"阿飞",alias:"世子"},relationState:{axes:{fear:12}}}}},
 states:[{id:"a",items:[{name:"龟甲缚 · 徐凤年",owner:"阿飞",quantity:1,captiveId:"k",bound:"阿飞",category:"quest"}]}]};
});
const read=async()=> (await GET(new Request("http://local/?sessionId=s&id=k"))).json();
const post=(revision:string,mode:string,text="")=>POST(new Request("http://local/",{method:"POST",
 body:JSON.stringify({sessionId:"s",id:"k",revision,mode,text})}));
it("旧档用真名，跨回合记住传音和承诺，放人兑现并撤销权限",async()=>{
 const {card}=await read();
 expect(card).toMatchObject({name:"徐凤年",fear:12,price:1660});
 vi.mocked(completeText).mockResolvedValueOnce(JSON.stringify({agree:true,reply:"好，先给我松绑。",promises:[{by:"player",what:"放人"}]}));
 const res=await (await post(card.revision,"threat","说出来，我就放人。")).json();
 expect(res.ok).toBe(true);
 expect(res.card.fear).toBeGreaterThan(12);
 expect((await post(card.revision,"threat","重复提交")).status).toBe(409);
 expect(res.card.revision).toBe((await read()).card.revision);
 vi.mocked(completeText).mockResolvedValueOnce(JSON.stringify({reply:"我记得，先松绑。"}));
 const another=await post(res.card.revision,"talk","还记得我刚才说的话吗？");
 expect(another.status).toBe(200);
 expect((await another.json()).card.messages).toHaveLength(4);
 db.s.currentRound++;
 const next=(await read()).card;
 expect(next.messages.at(-1).text).toContain("松绑");
 expect(next.promises[0].status).toBe("open");
 expect((await post(next.revision,"release")).status).toBe(200);
 expect(db.s.extensions.promises[0].status).toBe("kept");
 expect(db.s.states[0].items).toHaveLength(0);
 expect(db.s.saga.characterSheets.徐凤年.captiveHistory.at(-1).line).toContain("受缚之辱");
 expect((await read()).ok).toBe(false);
});
it("换人和无效请求既不能拿卡也不能叫模型",async()=>{
 expect((await post("bad","promise","")).status).toBe(400);
 db.s.saga.playAsName="徐骁";
 expect((await read()).ok).toBe(false);
 expect((await post("bad","talk","我来")).status).toBe(409);
 expect(completeText).not.toHaveBeenCalled();
});

it("列表按编号显示多名真人，引用人物立绘，排除同名假凭据与他人所持",async()=>{
 const s=db.s.saga.characterSheets;
 s.徐凤年.avatarVersion=3;
 s.陆云={portrait:"/portraits/ancient/runner.webp",role:"少主",battleCaptive:{id:"k2",holder:"阿飞",alias:"陆少主"}};
 s.路人={battleCaptive:{id:"k3",holder:"旁人",alias:"路人"}};
 db.s.states[0].items.push({name:"山门所获",owner:"阿飞",quantity:1,captiveId:"k2",hidden:true},
   {name:"龟甲缚 · 假人",owner:"阿飞",quantity:1},
   {name:"龟甲缚 · 路人",owner:"旁人",quantity:1,captiveId:"k3"});
 const list=await (await GET(new Request("http://local/?sessionId=s"))).json();
 expect(list.captives?.map((r:any)=>r.name)).toEqual(["徐凤年","陆云"]);
 expect(list.captives[1].avatarUrl).toBe("/portraits/ancient/runner.webp");
 s.陆云.portrait="//external.invalid/a.png";
 s.陆云.latestOutfitShot={url:"/api/game/saga/g/outfit?name=陆云"};
 const reread=await (await GET(new Request("http://local/?sessionId=s"))).json();
 expect(reread.captives[1].avatarUrl).toBe(s.陆云.latestOutfitShot.url);
 expect(list.captives[0].avatarUrl).toContain("/characters/avatar?name="+encodeURIComponent("徐凤年")+"&v=3");
 expect(JSON.stringify(list)).not.toContain("relationState");
 expect((await read()).card.avatarUrl).toBe(list.captives[0].avatarUrl);
});
const bargain=(revision:string,mode:string,venue:string,extra={})=>POST(new Request("http://local/",{method:"POST",
 body:JSON.stringify({sessionId:"s",id:"k",revision,mode,venue,...extra})}));
it("只看卡不泄密，不在场不能隔空问价或成交",async()=>{
 const {card}=await read();
 expect(card.markets.map((m:any)=>m.venue).sort()).toEqual(["blackmarket","brothel","rain"]);
 expect(card.markets.every((m:any)=>!m.here && !m.buyer)).toBe(true);
 for(const mode of ["quote","sell"]) expect((await bargain(card.revision,mode,"brothel",{buyer:"掌柜",price:1660})).status).toBe(409);
 expect(db.s.extensions.npcEvents).toBeUndefined();
 expect(completeText).not.toHaveBeenCalled();
});

it("未确认不改师门，重开原约可签定，客户端不能偷换条款、重复签定",async()=>{
 const {card}=await read();
 const send=(fields:any)=>POST(new Request("http://local/",{method:"POST",body:JSON.stringify({sessionId:"s",id:"k",...fields})}));
 vi.mocked(completeText).mockResolvedValueOnce(JSON.stringify({decision:"accept",reply:"我愿拜师。"}));
 const offered=await (await send({mode:"propose",revision:card.revision,kind:"disciple",mine:"不再转卖",heaven:false})).json();
 expect(offered.card.draft.decision).toBe("accept");
 expect(db.s.extensions.links?.length||0).toBe(0);
 const next=(await read()).card;
 expect(next.draft.id).toBe(offered.card.draft.id);
 const request={revision:next.revision,draftId:next.draft.id,mode:"sign",terms:"改后的条件"};
 const signed=await (await send(request)).json();
 expect(signed.card.oaths[0].terms).toBe(next.draft.terms);
 expect(db.s.extensions.links[0].bond).toBe("disciple");
 expect((await send(request)).status).toBe(409);
 expect(completeText).toHaveBeenCalledTimes(1);
});
it("放人后仍能出示原约，远方人不能见证，背约仅扣一次，天道不能主动毁约",async()=>{
 const s=db.s.saga.characterSheets;
 s.阿飞.location="渡口";s.徐骁={location:"渡口"};s.路人={location:"远方"};
 db.s.states[0].narrative="";db.s.extensions.places={current:"渡口"};
 const o={id:"p",kind:"settlement",partyA:"阿飞",partyB:"徐凤年",terms:"徐凤年不再追究阿飞此次擒拿之事。",round:2,heaven:false,status:"active",knownBy:["阿飞","徐凤年"]};
 s.徐凤年.captiveOaths=[o,{...o,id:"sky",heaven:true}];
 expect((await post((await read()).card.revision,"release")).status).toBe(200);
 const get=()=>ledger(new Request("http://local/?sessionId=s")).then(r=>r.json());
 const act=(fields:any)=>show(new Request("http://local/",{method:"POST",body:JSON.stringify({sessionId:"s",id:"p",mode:"reveal",...fields})}));
 expect((await get()).oaths).toHaveLength(2);
 expect((await act({to:"路人"})).status).toBe(409);
 expect((await act({to:"徐骁"})).status).toBe(200);
 expect((await act({mode:"break",id:"sky",reason:"不愿",confirm:true})).status).toBe(409);
 expect((await act({mode:"break",reason:"不愿",confirm:true})).status).toBe(200);
 const data=await get();
 expect(data.oaths[0].status).toBe("broken");
 expect(data.oaths[0].breach.witnessedBy).toBeUndefined();
 expect((await act({mode:"break",reason:"又来",confirm:true})).status).toBe(409);
 db.s.saga.playAsName="路人";
 expect((await get()).oaths).toEqual([]);
});
function arrive(cautious=false){
 db.s.extensions={clock:{day:2,period:2,clockVersion:2},townVisit:{venue:"blackmarket",room:"slave"},economy:{wallet:{amount:35,currency:"银两"}}};
 Object.assign(db.s.saga.characterSheets.徐凤年,{role:"北凉世子",realm:"金丹中期"});
 db.s.saga.characterSheets.陆九爷={personality:cautious?"天性胆小，怕事":"胆大逐利"};
}
it("现场问价才留下知情记录，核准真实报价后只可交人一次",async()=>{
 arrive();
 const {card}=await read();
 expect(card.markets.find((m:any)=>m.here)).toMatchObject({buyer:"陆九爷",venue:"blackmarket"});
 const terms={buyer:"陆九爷",price:1660};
 expect((await bargain(card.revision,"sell","blackmarket",terms)).status).toBe(409);
 const r=await (await bargain(card.revision,"quote","blackmarket")).json();
 expect(r.quote).toMatchObject({...terms,available:true});
 expect(db.s.saga.characterSheets.徐凤年.battleCaptive.witnesses).toContain("陆九爷");
 expect(db.s.states[0].items[0].owner).toBe("阿飞");
 expect((await bargain(r.card.revision,"sell","blackmarket",{...terms,price:9999})).status).toBe(409);
 const sold=await bargain(r.card.revision,"sell","blackmarket",terms);
 expect(sold.status).toBe(200);
 expect(db.s.saga.characterSheets.徐凤年.battleCaptive.holder).toBe("陆九爷");
 expect(db.s.extensions.economy.wallet.amount).toBe(1695);
 expect((await bargain(r.card.revision,"sell","blackmarket",terms)).status).toBe(409);
 expect((await (await GET(new Request("http://local/?sessionId=s"))).json()).captives).toHaveLength(0);
});
it("拒收也保留目击，不能用猜到的价格强行交割",async()=>{
 arrive(true);
 const {card}=await read();
 const r=await (await bargain(card.revision,"quote","blackmarket")).json();
 expect(r.quote).toMatchObject({available:false,reason:expect.any(String)});
 expect(db.s.extensions.npcEvents.at(-1).knownBy).toEqual(["阿飞","徐凤年","陆九爷"]);
 expect((await bargain(r.card.revision,"sell","blackmarket",{buyer:"陆九爷",price:1660})).status).toBe(409);
 expect(db.s.extensions.economy.wallet.amount).toBe(35);
});
