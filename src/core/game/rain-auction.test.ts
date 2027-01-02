import { describe, expect, it } from "vitest";
import { brothelSheetsSeed, emptyBrothelState } from "./brothel";
import { towerStep, towerView } from "./rain-tower";
import { visitState } from "./town-visit";
import { buildMerchantShop } from "./merchant";
import { renderPendingEventsBoard } from "./world-memory";
import { purse } from "./trade-wallet";
import { normalizeRainAuction } from "./rain-auction";
import { advanceRainMarket, auctionView, auctionStep, type AuctionContext } from "./rain-auction-game";

function table(): AuctionContext {
  const c: AuctionContext = {
    session: "tower0session", round: 2, me: "阿青",
    sheets: {
      ...brothelSheetsSeed(), 阿青: { age: 27, status: { stamina: 80 } },
      薛掌柜: { role: "掌柜", city: "落石镇", money: 30 },
      柳二: { role: "药商", city: "落石镇", money: 40, marketMask:{source:"黑市",paid:16,worn:true,round:1} },
    },
    ext: {
      clock: { day: 3, period: 2 }, brothel: { ...emptyBrothelState(), entered: true },
      townVisit: visitState({ venue: "brothel", room: "hall" }),
      economy: { wallet: { currency: "银两", amount: 300 } },
    },
    items: [
      { name: "赤参", owner: "薛掌柜", quantity: 2, category: "material", source: "药田", price: 20, acquiredRound: 1 },
      { name: "玉扣", owner: "我", quantity: 1, category: "other", source: "旧物", price: 30, acquiredRound: 1 },
    ],
  };
  c.sheets[c.me].rainCareer = { tower: { sponsor: "九娘" } };
  towerStep(c, { op: "tower_stairs" });
  towerStep(c, { op: "tower_answer", id: "sponsor" });
  expect(towerView(c)?.upper).toBeDefined();
  return c;
}
function start(c: AuctionContext) {
  auctionStep(c, { op: "open", key: auctionView(c).lots[0].key });
}
const total = (c: AuctionContext) => Object.keys(c.sheets).reduce((v,n) => v + (purse(c,n) ?? 0), 0);
describe("情报阁拍卖", () => {
  it("旧档、损坏的标书都不能凭空生成财物", () => {
    expect(normalizeRainAuction(null)).toBeUndefined();
    expect(normalizeRainAuction({ serial: -1, active: { price: -2 } })).toBeUndefined();
    const c = table();
    const before = structuredClone(c);
    expect(auctionView(c).lots[0].name).toBe("赤参");
    expect(c).toEqual(before);
  });
  it("读写重验当次登楼凭据", () => {
    const c = table();
    start(c);
    c.ext.clock.day++;
    expect(() => auctionView(c)).toThrow(/登楼/);
    expect(() => auctionStep(c, { op: "pass" })).toThrow(/登楼/);
  });
  it("只准行囊实物寄拍，禁拍货币、藏品、装备和信物", () => {
    const c = table();
    for (const patch of [{ name:"银两" }, { hidden:true }, { equipped:true }, { bound:"家传" }, { category:"quest" }]) {
      c.items.push({ ...c.items[1], ...patch });
    }
    expect(auctionView(c).goods).toHaveLength(1);
    expect(() => auctionStep(c, { op:"consign", key:"fake", reserve:1 })).toThrow();
    expect(() => auctionStep(c, { op:"consign", key:auctionView(c).goods[0].key, reserve:-1 })).toThrow();
  });
  it("退场读档能续价，NPC 应价，落槌只转一件并同步余额", () => {
    const c = table();
    const cash = total(c);
    start(c);
    auctionStep(c, { op:"bid", steps:1, text:"我出一口。" });
    expect(auctionView(c).active?.price).toBeGreaterThan(auctionView(c).active!.reserve);
    c.ext.rainAuction = normalizeRainAuction(JSON.parse(JSON.stringify(c.ext.rainAuction)));
    for (let i = 0; i < 8 && auctionView(c).active; i++) auctionStep(c, { op:"bid", steps:5 });
    const receipt = auctionView(c).ledger[0];
    expect(receipt.buyer).toBe(c.me);
    expect(purse(c,c.me)).toBe(300-receipt.price);
    expect(purse(c,"薛掌柜")).toBe(30+receipt.price);
    expect(total(c)).toBe(cash);
    expect(c.items.filter(i => i.name==="赤参").map(i=>i.quantity)).toEqual([1,1]);
    expect(c.items.find(i=>i.owner===c.me && i.name==="银两")?.quantity).toBe(300-receipt.price);
    expect(() => auctionStep(c, { op:"bid", steps:1 })).toThrow();
  });
  it("暗拍没有赠品面具，口述或按钮都要当场查实物",()=>{
    const c=table();
    expect(()=>auctionStep(c,{op:"mask"})).toThrow("黑市");
    expect(()=>auctionStep(c,{op:"declare",text:"蒙面"})).toThrow("黑市");
    c.ext.townBag={面具:1};
    auctionStep(c,{op:"mask"});
    expect(auctionView(c).masked).toBe(true);
    c.ext.townBag={};
    expect(auctionView(c).masked).toBe(false);
  });
  it("蒙面发言、应价、记忆与公示均不带姓名，隐去小像和预算", () => {
    const c = table();
    c.ext.townBag={面具:1};
    auctionStep(c, {op:"mask"});
    start(c);
    c.ext.npcEvents = [];
    auctionStep(c, {op:"bid",steps:1,text:"阿青问柳二，敢跟吗？"});
    auctionStep(c, {op:"pass"});
    expect(JSON.stringify(auctionView(c))).not.toMatch(/阿青|柳二|ceiling|budget/);
    expect(JSON.stringify(c.ext.npcEvents)).not.toMatch(/阿青|柳二/);
    expect(JSON.stringify(c.ext.npcEvents)).toContain("敢跟吗");
    expect(c.ext.npcEvents.some((e:{knownBy:string[]})=>e.knownBy.includes("薛掌柜"))).toBe(true);
  });
  it("寄拍禁自抬，流拍仅返一件，重寄能收款", () => {
    const c = table();
    const cash = total(c);
    const post = (reserve:number) => auctionStep(c,{op:"consign",key:auctionView(c).goods[0].key,reserve});
    post(5000);
    expect(() => auctionStep(c,{op:"bid",steps:1})).toThrow();
    auctionStep(c,{op:"call"});
    expect(auctionView(c).ledger[0].price).toBe(0);
    expect(c.items.filter(i=>i.name==="玉扣")).toHaveLength(1);
    post(5);
    auctionStep(c,{op:"call"});
    const sale = auctionView(c).ledger[0];
    expect(sale.price).toBeGreaterThanOrEqual(5);
    expect(purse(c,c.me)).toBe(300+sale.price);
    expect(total(c)).toBe(cash);
    expect(auctionView(c).goods).toHaveLength(0);
  });
  it("空行囊仍有同城行商的真库存，交割一件同步扣货", () => {
    const c = table();
    c.items = [];
    const first = auctionView(c).lots.find(x => x.seller === "薛掌柜")!;
    expect(first).toBeDefined();
    for (const lot of auctionView(c).lots) expect(lot.host.name).toBe(lot.seller);
    const stock = () => buildMerchantShop({name:first.seller,title:"掌柜"},
      c.ext.economy.merchant?.shops[first.seller],c.round,1).goods.find(x=>x.name===first.name)!.stock;
    const before = stock();
    const cash = total(c);
    auctionStep(c,{op:"open",key:first.key});
    expect(stock()).toBe(before);
    auctionStep(c,{op:"pass"});
    expect(stock()).toBe(before-1);
    expect(c.items.filter(x=>x.name===first.name)).toHaveLength(1);
    expect(total(c)).toBe(cash);
  });
  it("原柜售罄后旧标书作废", () => {
    const c = table();
    c.items = [];
    const first = auctionView(c).lots[0];
    start(c);
    c.ext.economy.merchant = {shops:{[first.seller]:{roundBought:{round:2,items:{[first.name]:99}}}}};
    expect(auctionView(c).active?.voided).toBe(true);
    auctionStep(c,{op:"pass"});
    expect(c.items).toHaveLength(0);
  });
  it("钱不足或标价越界拒绝，登记物移走则撤单，不补发", () => {
    const c = table();
    start(c);
    c.ext.economy.wallet.amount=0;
    const copy = structuredClone(c);
    for (const steps of [1,0,NaN,1.5,999]) expect(()=>auctionStep(c,{op:"bid",steps})).toThrow();
    expect(c).toEqual(copy);
    c.items.shift();
    expect(auctionView(c).active?.voided).toBe(true);
    auctionStep(c,{op:"pass"});
    expect(c.items.some(i=>i.name==="赤参")).toBe(false);
    expect(purse(c,"薛掌柜")).toBe(30);
  });
});

function say(c: AuctionContext, text: string, target?: string) {
  auctionStep(c, {op:"declare", text, target});
}
function tomorrow(c: AuctionContext, days = 1) {
  c.ext.clock.day += days;
  advanceRainMarket(c);
  towerStep(c,{ op:"tower_stairs" });
  towerStep(c,{ op:"tower_answer", id:"sponsor" });
}
describe("拍卖会的自由声明与市道", () => {
  it("报价可议，确认才收物付钱，赎回同一件并守恒", () => {
    const c=table(), cash=total(c);
    say(c,"把玉扣押在柜上，活当三天");
    expect(purse(c,c.me)).toBe(300);
    const quote=auctionView(c).quote!;
    expect(quote.amount).toBeGreaterThan(0);
    say(c,"再加一点");
    expect(auctionView(c).quote!.amount).toBeGreaterThan(quote.amount);
    say(c,"成交");
    expect(auctionView(c).goods).toHaveLength(0);
    const balance=purse(c,c.me);
    expect(balance).toBeGreaterThan(300);
    say(c,"成交");
    expect(purse(c,c.me)).toBe(balance);
    say(c,"赎回玉扣");
    expect(auctionView(c).goods[0].name).toBe("玉扣");
    expect(total(c)).toBe(cash);
    expect(c.items.filter(i=>i.name==="玉扣")).toHaveLength(1);
    expect(renderPendingEventsBoard(c.ext.npcEvents)).toContain("赎回");
  });
  it("穿着的衣服明确脱下后才能押，逾期变成可买回的拍品", () => {
    const c=table();
    c.sheets[c.me].attire={worn:{outer:{slot:"outer",name:"冰青外袍",state:"worn"}},off:{},insertables:[]};
    say(c,"把冰青外袍活当一天");
    expect(auctionView(c).quote).toBeFalsy();
    say(c,"脱下冰青外袍押在柜上，活当一天");
    say(c,"成交");
    expect(c.sheets[c.me].attire.worn.outer).toBeUndefined();
    tomorrow(c,2);
    const lot=auctionView(c).lots.find(x=>x.name==="冰青外袍")!;
    auctionStep(c,{op:"open",key:lot.key});
    say(c,"出价 150");
    expect(c.items.some(x=>x.name==="冰青外袍"&&x.owner===c.me)).toBe(true);
  });
  it("下场寄拍到期上台，不能自抬，离线流拍归还原物",()=>{
    const c=table();
    say(c,"下次拍卖会寄拍玉扣，底价999");
    expect(auctionView(c).upcoming).toHaveLength(1);
    expect(auctionView(c).goods).toHaveLength(0);
    tomorrow(c);
    say(c,"开拍玉扣");
    expect(auctionView(c).active?.mine).toBe(true);
    say(c,"出价1000");
    expect(purse(c,c.me)).toBe(300);
    tomorrow(c);
    expect(auctionView(c).goods[0].name).toBe("玉扣");
    expect(auctionView(c).ledger[0].price).toBe(0);
    expect(advanceRainMarket(c)).toBe(false);
  });
  it("永久承诺进暗拍，同席记住条款，无伪造实物",()=>{
    const c=table();
    say(c,"下次暗拍承诺：云梦天宫永久客卿，底价10");
    tomorrow(c);
    say(c,"开拍云梦天宫永久客卿");
    expect(auctionView(c).active?.sealed).toBe(true);
    say(c,"落槌");
    expect(c.ext.promises.at(-1).what).toContain("永久客卿");
    expect(c.ext.promises.at(-1).knownBy.length).toBeGreaterThan(2);
    expect(c.items.some(i=>i.name.includes("客卿"))).toBe(false);
    expect(c.ext.rainAuction.contracts[0].permanent).toBe(true);
  });
  it("NPC 承诺密标只交一次，蒙面不泄露身份",()=>{
    const c=table();
    c.sheets.铁牛.role="杀手";
    c.ext.townBag={面具:1};say(c,"蒙面");
    const offer=auctionView(c).lots.find(x=>x.name.includes("出手一次"))!;
    auctionStep(c,{op:"open",key:offer.key});
    expect(auctionView(c).active?.price).toBe(0);
    say(c,"递暗标 280");
    expect(auctionView(c).active).toBeNull();
    expect(auctionView(c).ledger[0].buyer).toBe("蒙面人");
    expect(JSON.stringify(c.ext.promises)).not.toContain("阿青");
    expect(purse(c,c.me)).toBe(20);
  });
  it("恐吓、挑衅进关系和下轮正文，伪造目标无效",()=>{
    const c=table();
    start(c);
    const target=auctionView(c).seats.find(p=>!p.mine&&!p.seller&&p.role)!;
    c.ext.worldIntel=[{about:target.name,verdict:"confirmed",claim:"私扣过一笔货款"}];
    say(c,"我把那封密信拍在桌上，问她还想不想让九娘知道",target.key);
    say(c,"当众笑他连花牌都买不起",target.key);
    expect(c.ext.npcEvents.slice(-2).map((e:{action:string})=>e.action)).toEqual(["intimidate","provoke"]);
    expect(c.sheets[target.name].relationState.axes.trust).toBeLessThan(22);
    expect(renderPendingEventsBoard(c.ext.npcEvents)).toContain(target.name);
    const before=JSON.stringify(c.sheets);
    say(c,"威胁他","fake");
    expect(JSON.stringify(c.sheets)).toBe(before);
  });
  it("暗用必须有实物或真本事，消耗一次，空手不再生效",()=>{
    const c=table();
    c.items.push({...c.items[1],name:"香粉",category:"consumable"});
    c.sheets[c.me].abilities=["暗技"];
    start(c);
    const target=auctionView(c).seats.find(p=>!p.mine&&!p.seller)!;
    say(c,"我趁倒酒把香粉弹进他杯里",target.key);
    expect(c.items.some(x=>x.name==="香粉")).toBe(false);
    expect(c.ext.npcEvents.at(-1).action).toBe("covert_use");
    const count=c.ext.npcEvents.length;
    say(c,"暗中用香粉",target.key);
    expect(c.ext.npcEvents).toHaveLength(count);
    say(c,"暗中施展暗技",target.key);
    expect(c.ext.npcEvents).toHaveLength(count+1);
  });
});

describe("席间交割边界",()=>{
  it("领价者被压退后可继续竞价",()=>{
    const c=table();
    start(c);
    c.sheets.柳二.marketMask.worn=false;
    say(c,"出价16");
    const leader=auctionView(c).seats.find(x=>x.leading)!;
    c.ext.worldIntel=[{about:leader.name,verdict:"confirmed",claim:"有旧账"}];
    say(c,"施压",leader.key);
    expect(auctionView(c).lines.at(-1)).toContain("收了号牌");
    say(c,"跳价100");
    expect(auctionView(c).ledger[0].buyer).toBe("阿青");
  });
  it("默认衣装可押，赎回后不能把同件衣服重复变现",()=>{
    const c=table();
    const coat=auctionView(c).assets.find(x=>x.worn)!;
    say(c,"脱下"+coat.name+"活当三天");
    say(c,"成交");
    expect(auctionView(c).assets.some(x=>x.name===coat.name)).toBe(false);
    say(c,"赎回"+coat.name);
    expect(auctionView(c).assets.filter(x=>x.name===coat.name)).toHaveLength(1);
  });
  it("跨日离场明暗两份一起结，重放不重复扣款",()=>{
    const c=table(),cash=total(c);
    say(c,"下次寄拍玉扣，底价5");
    say(c,"下次暗拍承诺：护送商队一次，底价10");
    tomorrow(c,3);
    expect(auctionView(c).ledger).toHaveLength(2);
    expect(auctionView(c).contracts).toHaveLength(1);
    expect(advanceRainMarket(c)).toBe(false);
    expect(total(c)).toBe(cash);
  });
  it("不能代签他人的永久契，不能代扣他人衣物",()=>{
    const c=table();
    say(c,"下次暗拍承诺：柳眠的永久奴隶契");
    say(c,"死当薛掌柜的赤参");
    expect(auctionView(c).upcoming).toEqual([]);
    expect(auctionView(c).quote).toBeNull();
  });
});

describe("暗约与身份",()=>{
  it("蒙面立长契，摘面仍能履约，不能重复卖出同一长契",()=>{
    const c=table();
    c.ext.townBag={面具:1};say(c,"蒙面");
    say(c,"下次暗拍承诺：永久客卿，底价10");
    tomorrow(c,2);
    say(c,"摘面");
    say(c,"履行永久客卿");
    expect(auctionView(c).lines.at(-1)).toContain("长契依然有效");
    say(c,"下次暗拍承诺：永久客卿，底价10");
    expect(auctionView(c).upcoming).toHaveLength(0);
  });
  it("角色卡自愿出约，玩家不得代作履行标记",()=>{
    const c=table();
    c.sheets.白蘅.auctionPromise="花楼伴游一夜";
    const offer=auctionView(c).lots.find(x=>x.name==="花楼伴游一夜")!;
    expect(offer.sealed).toBe(true);
    auctionStep(c,{op:"open",key:offer.key});
    say(c,"暗标 280");
    say(c,"履行花楼伴游一夜");
    expect(c.ext.promises.at(-1).status).toBe("open");
  });
  it("普通人无法把组织职位当成已授予的任命，公开席不收暗标",()=>{
    const c=table();
    c.street=true;
    say(c,"下次暗拍承诺：奴隶契永久");
    expect(auctionView(c).upcoming).toHaveLength(0);
    expect(auctionView(c).lots.every(x=>!x.sealed)).toBe(true);
    expect(c.ext.factions).toBeUndefined();
  });
});

describe("旁席的眼睛",()=>{
  it("暗探在场只见客称，识破后有风声，查出假货压低应价",()=>{
    const c=table();
    c.sheets.铁牛.role="护院暗探";
    c.items[0].source="来路不明";
    start(c);
    expect(JSON.stringify(auctionView(c))).not.toContain("暗探");
    say(c,"验货");
    expect(c.ext.worldIntel.at(-1).claim).toContain("落款有异");
    say(c,"放弃");
    expect(auctionView(c).ledger[0].price).toBe(0);
  });
});

describe("失物和去处",()=>{
  function stolen(c:AuctionContext,number:number,owner="失主"){
    const row=c.items.find(x=>x.name==="玉扣")!;
    Object.assign(row,{source:"stolen",from:owner,hidden:true,tradeLot:"lot:"+number,
      origin:{kind:"stolen",owner,place:"集市",day:1,round:1}});
    return row;
  }
  it("普通藏物不曝光，原主亲自把关就识物，拒收不增钱",()=>{
    const c=table(), row=stolen(c,1,"钱算子");
    c.items.push({name:"私藏",owner:"我",quantity:1,category:"other",hidden:true,source:"家传",acquiredRound:1});
    const v=auctionView(c);
    expect(v.assets.some(x=>x.name==="玉扣")).toBe(true);
    expect(v.assets.some(x=>x.name==="私藏")).toBe(false);
    say(c,"把玉扣押在柜上");
    expect(auctionView(c).quote).toBeFalsy();
    expect(auctionView(c).lines.at(-1)).toContain("认出");
    expect(c.ext.npcEvents.at(-1).knownBy).toContain("钱算子");
    expect(row.owner).toBe("我");
    expect(purse(c,c.me)).toBe(300);
  });
  it("估价会压低或退回，重报不会反复抽签，赎回仍是原来那一件",()=>{
    const clean=table();
    say(clean,"把玉扣押在柜上");
    const normal=clean.ext.rainAuction.quote.amount;
    let yes=0,no=0;
    for(let k=1;k<=30;k++){
      const c=table(), row=stolen(c,k);
      say(c,"把玉扣押在柜上");
      const q=c.ext.rainAuction.quote;
      say(c,"把玉扣押在柜上");
      expect(!!c.ext.rainAuction.quote).toBe(!!q);
      if(!q){no++;continue}
      yes++;
      expect(q.amount).toBeLessThan(normal);
      say(c,"成交");
      expect(row.owner).toMatch(/^柜存#/);
      say(c,"赎回玉扣");
      expect(row).toMatchObject({owner:c.me,source:"stolen",hidden:true,tradeLot:"lot:"+k});
      expect(c.items.filter(i=>i.name==="玉扣")).toHaveLength(1);
    }
    expect(yes).toBeGreaterThan(0);
    expect(no).toBeGreaterThan(0);
  });
  it("寄拍通过才入柜，流拍退还，不经普通拍品绕开查验",()=>{
    let accepted=0,rejected=0;
    for(let k=1;k<=24;k++){
      const c=table(),row=stolen(c,k);
      expect(auctionView(c).goods.some(x=>x.name==="玉扣")).toBe(false);
      say(c,"下次寄拍玉扣，底价9999");
      const ticket=c.ext.rainAuction.tickets[0];
      if(ticket){
        accepted++;
        expect(ticket.value).toBeLessThan(30);
        c.ext.clock.day+=2;
        advanceRainMarket(c);
        expect(row).toMatchObject({owner:c.me,hidden:true,source:"stolen"});
      }else{
        rejected++;
        expect(row.owner).toBe("我");
      }
      expect(purse(c,c.me)).toBe(300);
      expect(c.items.filter(i=>i.name==="玉扣")).toHaveLength(1);
    }
    expect(accepted).toBeGreaterThan(0);
    expect(rejected).toBeGreaterThan(0);
  });
  it("花厅的临场行动不把异地或楼主内室的人召来",()=>{
    const c=table();
    c.street=true;
    c.sheets.沈照微={origin:"rain-inner",role:"听雨楼楼主",city:"落石镇",townVenue:"brothel",status:{location:"听雨楼·楼主内室"}};
    const seats=auctionView(c).seats.map(x=>x.name);
    expect(seats).not.toContain("沈照微");
    expect(seats).not.toContain("薛掌柜");
  });
});
describe("暗标与换押的整段后果",()=>{
 function sealed(){
  const c=table();
  c.sheets.白蘅.auctionPromise="护送账册一程";
  const x=auctionView(c).lots.find(i=>i.name==="护送账册一程")!;
  auctionStep(c,{op:"open",key:x.key});
  return c;
 }
 it("未学暗技，交假标被识破只封本场号牌，旧指令不能扣款；揭标还原下一场",()=>{
  const c=sealed();
  const cash=purse(c,c.me);
  say(c,"我递一张假标");
  expect(auctionView(c).lines.at(-1)).toMatch(/封住|收走/);
  expect(auctionView(c).active?.barred).toBe(true);
  c.ext.rainAuction=normalizeRainAuction(JSON.parse(JSON.stringify(c.ext.rainAuction)));
  say(c,"递暗标 260");
  expect(auctionView(c).active).toBeTruthy();
  expect(purse(c,c.me)).toBe(cash);
  expect(c.ext.npcEvents?.some((x:{action:string})=>x.action==="auction_seal")).toBe(true);
  say(c,"揭标");
  expect(auctionView(c).active).toBeNull();
  start(c);
  expect(auctionView(c).active?.barred).toBe(false);
 });
 it("暗技截标移除一名对手的本场报价，不写死拍价也不能重试",()=>{
  const c=sealed();
  c.sheets[c.me].abilities=["易容术","巧手"];
  const sum=total(c);
  say(c,"趁席间声乱，截标");
  expect(auctionView(c).lines.at(-1)).toMatch(/封标|标书/);
  const seat=c.ext.rainAuction!.active!.interference?.seat;
  expect(seat).toBeTruthy();
  expect(auctionView(c).active?.price).toBe(0);
  say(c,"截标");
  expect(auctionView(c).lines.at(-1)).toContain("已验封");
  expect(c.ext.rainAuction!.active!.interference?.seat).toBe(seat);
  c.ext.rainAuction=normalizeRainAuction(JSON.parse(JSON.stringify(c.ext.rainAuction)));
  say(c,"递暗标 101");
  expect(auctionView(c).ledger[0]?.buyer).not.toBe(seat);
  expect(total(c)).toBe(sum);
 });
 it("明拍不能截标，暗拍假标也不能代付或让对手透支",()=>{
  const c=table();start(c);
  say(c,"交假标");
  expect(auctionView(c).lines.at(-1)).toContain("明拍");
  const d=sealed();
  d.sheets[d.me].abilities=["伪装","易容"];
  const sum=total(d);
  say(d,"递假标");
  expect(d.ext.rainAuction?.active?.interference?.kind).toBe("feint");
  expect(auctionView(d).ledger).toHaveLength(0);
  say(d,"揭标");
  expect(total(d)).toBe(sum);
  for (const n of Object.keys(d.sheets))expect(purse(d,n)??0).toBeGreaterThanOrEqual(0);
 });
 it("换押须二次确认；旧债、原期限和钱包不变，赎回的是新物",()=>{
  const c=table();
  c.items.push({name:"银簪",owner:"主角",quantity:1,source:"旧物",price:65,category:"other",acquiredRound:1});
  say(c,"活当玉扣三天");say(c,"成交");
  const before=purse(c,c.me),t=auctionView(c).pawns[0];
  expect(t).toBeTruthy();
  say(c,"用银簪换押玉扣");
  expect(auctionView(c).quote?.replacing).toBe("玉扣");
  expect(auctionView(c).pawns).toEqual([t]);
  c.ext.rainAuction=normalizeRainAuction(JSON.parse(JSON.stringify(c.ext.rainAuction)));
  say(c,"成交");
  expect(purse(c,c.me)).toBe(before);
  expect(c.items.find(i=>i.name==="玉扣")?.owner).toBe(c.me);
  expect(auctionView(c).pawns).toEqual([{...t,name:"银簪"}]);
  say(c,"成交");
  expect(purse(c,c.me)).toBe(before);
  say(c,"赎回银簪");
  expect(auctionView(c).pawns).toHaveLength(0);
  expect(c.items.filter(i=>i.owner===c.me&&/玉扣|银簪/.test(i.name))).toHaveLength(2);
 });
 it("换押不足、旧票失效、重复确认都不拿新物",()=>{
  const c=table();
  c.items.push({name:"木片",owner:"主角",quantity:1,source:"旧物",price:1,category:"other",acquiredRound:1},
    {name:"银簪",owner:"主角",quantity:1,source:"旧物",price:80,category:"other",acquiredRound:1});
  say(c,"活当玉扣三天");say(c,"成交");
  say(c,"拿木片换押玉扣");expect(auctionView(c).quote).toBeNull();
  expect(auctionView(c).lines.at(-1)).toContain("不足");
  say(c,"拿银簪换押玉扣");say(c,"赎回玉扣");
  const balance=purse(c,c.me);
  say(c,"成交");
  expect(purse(c,c.me)).toBe(balance);
  expect(auctionView(c).pawns).toHaveLength(0);
  expect(c.items.find(i=>i.name==="银簪")?.owner).toBe("主角");
 });
});
