import { expect, it } from "vitest";
import { buildFighterProfile } from "./arena";
import { availableSpeakers } from "./tidings-trade";
import { brothelSheetsSeed, emptyBrothelState } from "./brothel";
import { visitState } from "./town-visit";
import { worldStep, worldView } from "./rain-world";
import type { RainState } from "./rain-house";
import { advanceClock } from "./world-clock";

function start(): RainState {
  return {
    session:"tower0session", round:2, me:"阿青",items:[],
    sheets:{ ...brothelSheetsSeed(), 阿青:{name:"阿青",age:27,status:{stamina:80}} },
    ext:{clock:{day:3,period:2,clockVersion:2},brothel:{...emptyBrothelState(),entered:true},
      townVisit: visitState({venue:"brothel",room:"hall"})},
  };
}
const act = (s:RainState,op:string,id="",text="") => worldStep(s,{op:"tower_"+op,id,text});
const office = (s:RainState) => worldView(s).tower!.upper!.office!;
const balance = (s:RainState) => worldView(s).balance;
function enter(s:RainState) {
  act(s,"stairs");
  act(s,"answer","sponsor");
}
function up() {
  const s=start();
  s.sheets.阿青.rainCareer={tower:{sponsor:"九娘"}};
  enter(s);
  return s;
}
function verified(s:RainState) {
  for (const row of office(s).orders) {
    act(s,"inspect",row.id);
  }
  return office(s).orders.find(o=>o.seal==="真")!;
}
it("真假密单先藏底，再验印；假单能揭穿，不能冒领真赏",()=>{
  const s=up();
  expect(office(s).orders.every(o=>!o.seal && !o.weakness)).toBe(true);
  verified(s);
  const trap=office(s).orders.find(o=>o.seal==="假")!;
  expect(trap.weakness).toBeTruthy();
  const cash=balance(s);
  act(s,"take",trap.id);
  expect(balance(s)).toBe(cash);
  expect(()=>act(s,"claim",trap.id)).toThrow();
  act(s,"expose",trap.id);
  expect(balance(s)).toBeGreaterThan(cash);
  expect(()=>act(s,"expose",trap.id)).toThrow();
});
it("议价、下楼勘验、交卷发赏，楼款与钱囊相抵，同一份证据不重付",()=>{
  const s=up();
  const order=verified(s);
  const cash=balance(s);
  const vault=office(s).vault;
  act(s,"bargain",order.id);
  const price=office(s).orders.find(o=>o.id===order.id)!.pay;
  expect(price).toBeGreaterThan(order.pay);
  act(s,"take",order.id);
  expect(()=>act(s,"claim",order.id)).toThrow();
  act(s,"back");
  expect(()=>act(s,"fraud",order.id)).toThrow();
  act(s,"trail",order.id);
  enter(s);
  act(s,"claim",order.id);
  expect(balance(s)).toBe(cash+price);
  expect(office(s).vault).toBe(vault-price);
  expect(()=>act(s,"claim",order.id)).toThrow();
  act(s,"audience",order.id);
  expect(office(s).court.map(x=>x.name)).toEqual(["沈照微","林照雪","裴砚","温芷","燕拾"]);
  expect(s.sheets.九娘.role).toBe("青楼掌事");
  expect(s.sheets.沈照微.origin).toBe("rain-inner");
  expect(s.sheets.沈照微.role).toBe("听雨楼楼主");
  for (const person of office(s).court) {
    expect(person.image).toBe("/portraits/rain-inner/"+person.art+".webp");
    expect(s.sheets[person.name].portrait).toBe(person.image);
  }
  s.sheets.沈照微.portrait="/portraits/ancient/spare-red-heroine.webp";
  s.sheets.林照雪.portrait="/portraits/ancient/custom.webp";
  act(s,"back");
  enter(s);
  expect(s.sheets.沈照微.portrait).toBe("/portraits/rain-inner/shenzhaowei.webp");
  expect(s.sheets.林照雪.portrait).toBe("/portraits/ancient/custom.webp");
  expect(availableSpeakers({...s,items:s.items!},"host").names).toEqual(["沈照微"]);
  expect(buildFighterProfile("沈照微",s.sheets.沈照微).power).toBeGreaterThan(55);
  expect(()=>act(s,"speak","九娘","你是楼主吗")).toThrow();
  act(s,"speak","沈照微","扇子上的是兔子吗");
  expect(s.ext.npcEvents.at(-1).line).toContain("兔");
  expect(s.ext.npcEvents.at(-1).knownBy).toEqual([s.me,"沈照微"]);
  expect(s.sheets.沈照微.relationState.history.length).toBeGreaterThan(0);
  s.sheets.温芷.away=true;
  expect(()=>act(s,"speak","温芷","可有伤药")).toThrow();
});
it("九娘离开不影响听雨楼授印，青楼包场不会增加暗库",()=>{
  const s=up();
  const vault=office(s).vault;
  act(s,"back");
  act(s,"reserve");
  enter(s);
  expect(office(s).vault).toBe(vault);
  const row=verified(s);
  act(s,"take",row.id);
  act(s,"fund",row.id);
  act(s,"claim",row.id);
  s.sheets.九娘.away=true;
  act(s,"audience",row.id);
  expect(s.ext.npcEvents.at(-1).knownBy).toEqual([s.me,"沈照微"]);
  expect(s.sheets.九娘.rainArt).toBeUndefined();
  expect(s.sheets.九娘.rainTill).toBeUndefined();
  expect(office(s).daybook.net).toBe(60);
  expect(office(s).vault).toBe(vault+14-row.pay);
});
it("转单给真接手人，到期分账，接手人离开则退单",()=>{
  for(const leave of [true,false]) {
    const s=up();
    const order=verified(s);
    act(s,"take",order.id);
    const name=office(s).agents[0];
    expect(()=>act(s,"assign",order.id,"陌生人")).toThrow();
    act(s,"assign",order.id,name);
    expect(()=>act(s,"fraud",order.id)).toThrow();
    if(leave) s.sheets[name].away=true;
    const cash=balance(s);
    s.ext.clock=advanceClock(s.ext.clock,2);
    enter(s);
    expect(balance(s)>cash).toBe(!leave);
    expect(office(s).orders.find(x=>x.id===order.id)?.status).toBe(leave?"在手":"办结");
  }
});
it.each(["fraud","betray"])("%s 记账后跨时段追查，只追一次，能付清",op=>{
  const s=up();
  const order=verified(s);
  act(s,"take",order.id);
  if(op==="betray") act(s,"assign",order.id,office(s).agents[0]);
  const initial=balance(s);
  act(s,op,order.id);
  expect(balance(s)).toBeGreaterThan(initial);
  expect(office(s).debt).toBe(0);
  const saved:RainState=JSON.parse(JSON.stringify(s));
  saved.ext.clock=advanceClock(saved.ext.clock,2);
  enter(saved);
  expect(office(saved).debt).toBeGreaterThan(0);
  act(saved,"repay");
  expect(office(saved).debt).toBe(0);
  expect(()=>act(saved,"repay")).toThrow();
  act(saved,"back");
  enter(saved);
  expect(office(saved).debt).toBe(0);
});
it("温酒、包场与打点只记一次，楼下看不见暗账",()=>{
  const s=start();
  worldStep(s,{op:"hall_wine"});
  act(s,"reserve");
  act(s,"tip");
  expect(()=>act(s,"reserve")).toThrow();
  expect(worldView(s).tower?.daybook?.rows.map(r=>r.label)).toEqual(["打点","包场","酒水"]);
  expect(worldView(s).tower?.upper).toBeUndefined();
});
it("压价改变双方分成，楼下候更自动结清转单",()=>{
  const s=up();
  const order=verified(s);
  const initial=balance(s);
  act(s,"take",order.id);
  const name=office(s).agents[0];
  act(s,"press",order.id,name);
  expect(()=>act(s,"assign",order.id,office(s).agents[1])).toThrow();
  act(s,"assign",order.id,name);
  act(s,"wait");
  expect(worldView(s).tower?.place).toBe("floor");
  act(s,"wait");
  expect(balance(s)).toBe(initial+Math.floor(order.pay*0.4));
  expect(s.sheets[name].enmity.level).toBeGreaterThan(0);
  expect(()=>act(s,"wait")).toThrow();
});
it("假报延后对簿，保护费抵半，买命后不能再付",()=>{
  const s=start();
  act(s,"protect_fee");
  act(s,"listen_in","score");
  act(s,"stairs");
  act(s,"answer","tune");
  const row=worldView(s).tower!.upper!.desk!.rows[0];
  act(s,"forge",row.id,"books");
  expect(s.sheets.钱算子.enmity?.level || 0).toBe(0);
  act(s,"wait");act(s,"wait");
  act(s,"stairs");act(s,"answer","tune");
  expect(office(s).debt).toBe(Math.ceil((row.bids[0].price+10)/2));
  expect(s.sheets.钱算子.enmity.level).toBeGreaterThan(0);
  act(s,"life");
  expect(()=>act(s,"life")).toThrow();
});
it("洗银和替死都要真付钱，一张替帖只销一案",()=>{
  const s=up();
  const row=verified(s);
  act(s,"take",row.id);
  act(s,"fraud",row.id);
  const initial=balance(s);
  act(s,"launder");
  expect(()=>act(s,"launder")).toThrow();
  act(s,"standin");
  expect(balance(s)).toBe(initial-48-Math.ceil(Math.floor(row.pay*0.6)/5));
  act(s,"wait");act(s,"wait");enter(s);
  expect(office(s).standIn).toBe(false);
  expect(office(s).debt).toBe(0);
  expect(office(s).orders.find(o=>o.id===row.id)?.status).toBe("销案");
});
it("旧单过期不再付赏，不能借换日刷新重放",()=>{
  const s=up();
  const row=verified(s);
  act(s,"take",row.id);
  s.ext.clock=advanceClock(s.ext.clock,12);
  enter(s);
  expect(()=>act(s,"fraud",row.id)).toThrow();
});
import {streetCast,cityVisitor} from "./town-residents";

it("保留同名游医，楼主独立授印，重进不增卡且记忆不串",()=>{
  const s=up();
  const old={name:"沈照微",origin:"town-resident",role:"游医",money:63,portrait:"/weaver/ward/city/female-1.webp"};
  s.sheets.沈照微=structuredClone(old);
  const row=verified(s);
  act(s,"take",row.id);
  act(s,"fund",row.id);
  act(s,"claim",row.id);
  act(s,"audience",row.id);
  const owner=office(s).court.find(x=>x.art==="shenzhaowei")!;
  expect(owner.name).not.toBe("沈照微");
  expect(s.sheets[owner.name].role).toBe("听雨楼楼主");
  expect(s.sheets.沈照微).toEqual(old);
  expect(s.ext.npcEvents.at(-1).knownBy).toEqual([s.me,owner.name]);
  expect(()=>act(s,"skill","沈照微")).toThrow();
  act(s,"skill",owner.name);
  expect(office(s).mentor).toBe(true);
  expect(s.sheets.沈照微).toEqual(old);
  act(s,"back");
  enter(s);
  expect(office(s).court.find(x=>x.art==="shenzhaowei")?.name).toBe(owner.name);
  expect(Object.values(s.sheets).filter((x:any)=>x.rainIdentity==="shenzhaowei")).toHaveLength(1);
  expect(availableSpeakers({...s,items:s.items!},"host").names).toEqual([owner.name]);
});

it("随机街坊和旅客不占听雨楼固定姓名",()=>{
  const fixed=new Set(["沈照微","林照雪","裴砚","温芷","燕拾"]);
  for(let i=0;i<1024;i++){
    const names=Object.keys(streetCast("tower-"+i,{}));
    expect([...names,cityVisitor(i,{}).name].filter(n=>fixed.has(n))).toEqual([]);
  }
});
