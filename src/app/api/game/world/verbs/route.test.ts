import {beforeEach,describe,expect,it,vi} from "vitest";
import type {StateStore} from "@/core/game/state-write";

const db = vi.hoisted(()=>({sheets:{} as Record<string,any>, ext:{} as Record<string,any>, items:[] as any[],
  decide:vi.fn(),writes:0}));
vi.mock("@/lib/prisma",()=>({prisma:{gameSession:{findUnique:async()=>structuredClone({
  id:"s",sagaId:"a",currentRound:2,extensions:db.ext,
  saga:{playAsName:"陆遥",characterSheets:db.sheets},states:[{id:"gs",items:db.items}],
})}}}));
vi.mock("@/lib/game-scene",()=>({loadScene:async()=>({scene:{present:["周掌柜"]}})}));
vi.mock("@/core/llm/game-client",()=>({completeText:db.decide}));
vi.mock("@/core/game/state-write",async actual=>{
  const mod=await actual<typeof import("@/core/game/state-write")>();
  const store:StateStore={
    readSession:async()=>structuredClone({raw:db.ext,round:2,stateId:"gs",stateItems:db.items,updatedAt:new Date(0)}),
    readSheets:async()=>({sheets:structuredClone(db.sheets),updatedAt:new Date(0)}),
    commitSession:async(_,next,writes,card)=>{
      db.writes++;
      db.ext=next as typeof db.ext;
      if(writes.length) db.items=writes[0].items;
      if(card) db.sheets=card.sheets;
    },
    commitSheets:async()=>{throw Error("赠礼应一同提交");},
  };
  return {...mod,stateWriter:mod.createStateWriter(store)};
});
import {GET,POST} from "./route";

const url="http://localhost/api/game/world/verbs?sessionId=s&target=周掌柜";
const give=(giftRev?:number)=>POST(new Request(url,{method:"POST",body:JSON.stringify({
  sessionId:"s",target:"周掌柜",itemName:"青玉",money:12,verb:"gift",giftRev})}));
beforeEach(()=>{
  db.writes=0;
  db.sheets={陆遥:{money:500},周掌柜:{money:300,role:"掌柜",personality:"他知道密信藏在何处"}};
  db.ext={economy:{wallet:{currency:"文",amount:500}}};
  db.items=[{name:"青玉",category:"material",owner:"主角",quantity:2}];
  db.decide.mockReset().mockResolvedValue(JSON.stringify({npcSay:"收下了。",accepted:true,warmth:3}));
});

const perform=(verb:string,words="")=>POST(new Request(url,{method:"POST",body:JSON.stringify({
  sessionId:"s",target:"周掌柜",verb,words,
})}));
describe("即时行动约束",()=>{
  it.each([
    ["talk", {attire:{restraints:["gag"]}}],
    ["look", {attire:{restraints:["blindfold"]}}],
    ["gift", {attire:{restraints:["wrist"]}}],
    ["touch", {trainingState:{fainted:true}}],
    ["invite", {attire:{restraints:["suspension"]}}],
  ] as const)("菜单与实际提交都拦下 %s，不扣钱、不写关系、不请求模型",async(verb,condition)=>{
    Object.assign(db.sheets.陆遥,condition);
    const menu=(await (await GET(new Request(url))).json()).menu;
    const option=menu.groups.flatMap((g:any)=>g.verbs).find((v:any)=>v.id===verb);
    expect(option).toMatchObject({enabled:false,reason:expect.any(String)});
    const response=await (verb==="gift"?give(0):perform(verb));
    expect(response.status).toBe(409);
    expect((await response.json()).error).toBe(option.reason);
    expect(db.writes).toBe(0);
    expect(db.decide).not.toHaveBeenCalled();
  });
  it("蒙眼不可观察但仍能答话，无法透过菜单偷看相貌",async()=>{
    db.sheets.陆遥.attire={restraints:["blindfold"]};
    db.sheets.周掌柜.appearance="鬓边一枝银钗";
    const data=await (await GET(new Request(url))).json();
    expect(JSON.stringify(data)).not.toContain("鬓边一枝银钗");
    const verbs=data.menu.groups.flatMap((g:any)=>g.verbs);
    expect(verbs.find((v:any)=>v.id==="talk").enabled).toBe(true);
    expect(verbs.find((v:any)=>v.id==="leave").enabled).toBe(true);
  });
  it("递礼时身体状态在决策后改变，交割前重读，不扣钱物",async()=>{
    db.decide.mockImplementationOnce(async()=>{
      db.sheets.陆遥.trainingState={fainted:true};
      return JSON.stringify({npcSay:"收下了。",accepted:true,warmth:3});
    });
    expect((await give(0)).status).toBe(409);
    expect(db.writes).toBe(0);
    expect(db.items[0].quantity).toBe(2);
  });
});

describe("互动台递礼一次",()=>{
  it("连点两次仅扣一份，接收人和关系与钱物一起保存",async()=>{
    const offer=await (await GET(new Request(url))).json();
    expect(JSON.stringify(offer)).not.toContain("密信");
    const result=await Promise.all([give(offer.giftRev),give(offer.giftRev)]);
    expect(result.map(r=>r.status).sort()).toEqual([200,409]);
    expect(db.decide).toHaveBeenCalledOnce();
    expect(db.writes).toBe(1);
    expect(db.sheets.周掌柜.money).toBe(312);
    expect(db.ext.economy.wallet.amount).toBe(488);
    expect(db.ext.npcEvents).toHaveLength(1);
    expect(db.items.find(i=>i.owner==="周掌柜" && i.name==="青玉")).toMatchObject({quantity:1});
    const updated=await (await GET(new Request(url))).json();
    expect(updated.giftRev).not.toEqual(offer.giftRev);
    expect((await give(updated.giftRev)).status).toBe(200);
    expect(db.sheets.周掌柜.money).toBe(324);
    expect(db.items.filter(i=>i.name==="青玉"&&i.owner==="周掌柜")).toHaveLength(2);
  });
  it("对方拒收，一句口信入记忆，两边钱物都不动",async()=>{
    db.decide.mockResolvedValue(JSON.stringify({npcSay:"不必。",accepted:false,warmth:-1}));
    const before=structuredClone({items:db.items,sheets:db.sheets});
    const result=await (await give(0)).json();
    expect(result.outcome.status).toBe("refused");
    expect({items:db.items,sheets:db.sheets}).toEqual(before);
    expect(db.ext.npcEvents.at(-1).line).toContain("推了回来");
    expect(db.ext.economy.wallet.amount).toBe(500);
    expect((await give(0)).status).toBe(409);
  });
  it("蒙面送礼只知席上称呼，不记实名交情",async()=>{
    db.ext.townBag={面具:1};
    db.ext.justice={masked:true};
    expect((await give(0)).status).toBe(200);
    expect(db.ext.npcEvents.at(-1).line).toContain("蒙面人");
    expect(JSON.stringify(db.ext.npcEvents)).not.toContain("陆遥");
    expect(db.sheets.周掌柜.relationState).toBeUndefined();
    expect(db.sheets.周掌柜.money).toBe(312);
    expect(db.items.find(i=>i.owner==="周掌柜" && i.name==="青玉").from).toBe("蒙面人");
  });
});

