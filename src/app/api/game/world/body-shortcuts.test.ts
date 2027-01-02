import { beforeEach, expect, it, vi } from "vitest";
import { POST as visit } from "./visit/route";
import { POST as shadow } from "./shadow/route";
import { POST as place } from "./place/route";
import { POST as town } from "./town/route";

const db=vi.hoisted(()=>({ player:{} as Record<string,unknown>, generate:vi.fn(), commit:vi.fn() }));
vi.mock("@/lib/prisma",()=>({prisma:{gameSession:{findUnique:async()=>({
  id:"s",status:"active",sagaId:"a",currentRound:2,extensions:{},
  saga:{id:"a",status:"active",playAsName:"陆遥",characterSheets:{陆遥:db.player}},
})}}}));
vi.mock("@/lib/game-scene",()=>({loadScene:async()=>({scene:{present:[],place:"街头"}})}));
vi.mock("@/core/llm/game-client",()=>({completeText:db.generate}));
vi.mock("@/core/game/capsule-memory",async actual=>({
  ...await actual<typeof import("@/core/game/capsule-memory")>(),saveCapsule:db.commit,
}));
vi.mock("@/core/game/world-write",()=>({saveWorldChange:db.commit}));
vi.mock("@/core/game/state-write",async actual=>{
  const mod=await actual<typeof import("@/core/game/state-write")>();
  return {...mod,stateWriter:{...mod.stateWriter,updateSession:async(_:string,fn:Function)=>{
    const out=await fn({ext:{},round:2,stateId:"r",items:[]});
    const changes=out?.withSheets?.settle({陆遥:db.player});
    if(changes?.patch||out?.patch)db.commit();
    return {result:out?.result};
  }}};
});
beforeEach(()=>{db.player={};vi.clearAllMocks()});
const req=(body:object)=>new Request("http://localhost/",{method:"POST",body:JSON.stringify({sessionId:"s",...body})});
it("悬吊中不能靠直接进门或探索地点跳过正文",async()=>{
  db.player={attire:{restraints:["suspension"]}};
  for(const r of [await visit(req({op:"enter",venue:"inn",revision:0})),await place(req({action:"explore"}))]){
    expect(r.status).toBe(409);
    expect((await r.json()).error).toMatch(/悬|吊|离地/);
  }
  expect(db.commit).not.toHaveBeenCalled();
});
it("暗中路径不能蒙眼踩点",async()=>{
  db.player={attire:{restraints:["blindfold"]}};
  const r=await shadow(req({op:"scout",targetName:"周掌柜",token:"a"}));
  expect(r.status).toBe(409);
  expect((await r.json()).error).toMatch(/眼罩|看清|视线|蒙眼/);
  expect(db.commit).not.toHaveBeenCalled();
});
it("昏迷中不能在城镇直接行动",async()=>{
  db.player={trainingState:{fainted:true}};
  const r=await town(req({venue:"town",text:"我走到街头"}));
  expect(r.status).toBe(409);
  expect(db.generate).not.toHaveBeenCalled();
  expect(db.commit).not.toHaveBeenCalled();
});
