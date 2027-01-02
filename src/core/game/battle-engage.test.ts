import { beforeEach, expect, it, vi } from "vitest";
import type { Context } from "./battle-exchange";
import { engage } from "./battle-engage";

const scene = vi.hoisted(() => ({present:["周伯"], place:"青石广场"}));
const town = vi.hoisted(() => ({people:["巡守"], place:"值房", watch:{held:false},sleepScene:{active:false}, sleeping:[] as string[], v:{night:{}}}));
const sheets = vi.hoisted(() => ({阮白:{location:"青石广场"}, 周伯:{}, 巡守:{}}));
vi.mock("@/lib/game-scene",()=>({loadScene:async()=>({scene})}));
vi.mock("./town-visit",()=>({visitView:()=>town,visitState:()=>({})}));
vi.mock("@/lib/prisma",()=>({prisma:{gameState:{findMany:async()=>[]},gameSession:{findUnique:async()=>({
  sagaId:"s", status:"active", currentRound:9,extensions:{townVisit:{}},saga:{playAsName:"阮白",characterSheets:sheets},
})}}}));
vi.mock("@/core/llm/game-client",()=>({completeText:async()=>{scene.present=[];return '{"decision":"accept"}'}}));
vi.mock("./battle-exchange",()=>({openEncounter:()=>{},ambush:()=>false,battleSceneKey:()=>"site",hiddenNames:()=>new Set(),begin:()=>({fighters:[{id:"r",side:"right"}],rounds:[]})}));
const ctx=()=>({sagaId:"s",me:"阮白",sessionId:"test",round:9,ext:{townVisit:{}},sheets,items:[]}) as unknown as Context;
const attack={triggerRound:9,kind:"attack",with:"周伯",inTown:false};
beforeEach(()=>{scene.present=["周伯"];town.watch.held=false;town.sleeping=[]});
it("离开城镇仍有旧房间记录，正文互动可向眼前的人出手",async()=>{
  await expect(engage(ctx(),attack)).resolves.toHaveProperty("battle");
});
it("两种现场不合并名单，旧客户端保持城内判定",async()=>{
  await expect(engage(ctx(),{...attack,inTown:true})).rejects.toThrow("不在附近");
  await expect(engage(ctx(),{...attack,with:"巡守"})).rejects.toThrow("不在附近");
  await expect(engage(ctx(),{triggerRound:9,kind:"attack",with:"巡守"})).resolves.toHaveProperty("battle");
});
it("约战答复期间目标离场，不生成交锋",async()=>{
  const c=ctx();
  await expect(engage(c,{...attack,kind:"spar"})).rejects.toThrow("不在附近");
  expect(scene.present).toEqual([]);
  expect(c.ext.battleMemory).toBeUndefined();
});
it("切换到正文也不能绕过羁押、昏睡限制",async()=>{
  town.watch.held=true;
  await expect(engage(ctx(),attack)).rejects.toThrow("不在附近");
  town.watch.held=false;town.sleeping=["周伯"];
  await expect(engage(ctx(),attack)).rejects.toThrow("不在附近");
});

it("城镇约战答复按当前房间复核本人，正文里的旧站位不能挤掉本人",async()=>{
  await expect(engage(ctx(),{...attack,kind:"spar",inTown:true,with:"巡守"})).resolves.toHaveProperty("battle");
});
