import { beforeEach, expect, it, vi } from "vitest";
import { POST } from "./route";
import { POST as thread } from "../thread/route";
import { GET as relationRead, POST as relation } from "../relation/route";
import { gagOf, normalizeAttire } from "@/core/game/attire";

const fake=vi.hoisted(()=>({session:{} as Record<string,any>,messages:[] as string[],write:vi.fn(),complete:vi.fn()}));
vi.mock("@/lib/prisma",()=>({prisma:{
  gameSession:{findUnique:async()=>structuredClone(fake.session),
    update:async({data}:{data:object})=>{fake.write();Object.assign(fake.session,data);}},
  gameSaga:{findUnique:async()=>structuredClone(fake.session.saga),update:fake.write},
  gameState:{findMany:async()=>[]},$transaction:(ops:unknown[])=>Promise.all(ops),
}}));
vi.mock("@/lib/game-scene",()=>({loadScene:async()=>({scene:{present:["星河","鹿鸣"]}})}));
vi.mock("@/core/llm/game-client",()=>({
  getEffectiveConfig:async()=>({writerModel:"fixture"}),completeText:fake.complete,
  createLLMClient:()=>({async *chatStream({messages}:{messages:unknown[]}){
    fake.messages.push(JSON.stringify(messages));yield {content:"知道了。<<DELTA>>{}"};
  }}),
}));

const gag={attire:{restraints:["gag"]}};
const down={trainingState:{fainted:true}};
const req=(action:string,who="星河",text="把信送到城门")=>({json:async()=>({sessionId:"demo",with:who,action,text})}) as Parameters<typeof POST>[0];
beforeEach(()=>{
  fake.messages=[];fake.complete.mockClear();fake.write.mockClear();
  fake.session={id:"demo",sagaId:"saga",states:[],currentRound:2,extensions:{},
    saga:{id:"saga",playAsName:"江秋",characterSheets:{"江秋":{},"星河":{},"鹿鸣":{}},relations:{}}};
});
it("束缚和口内物合并判级，封喉优先，解除一项仍保留另一项",()=>{
  const level=(restraints:string[],names:string[])=>gagOf(normalizeAttire({restraints,insertables:names.map(name=>({name,where:"mouth"}))}));
  expect(level(["gag"],[])).toBe("hard");
  expect(level(["gag"],["布团","封喉符"])).toBe("sealed");
  expect(level(["gag"],["布团"])).toBe("hard");
  expect(level([],["布团"])).toBe("soft");
  expect(level([],[])).toBe("none");
});
it.each([gag,down])("受限本人不能借私聊、异步传音或直接交谈发言，仍可读关系",async condition=>{
  fake.session.saga.characterSheets.江秋=condition;
  expect((await POST(req("send"))).status).toBe(403);
  expect((await thread(req("send"))).status).toBe(403);
  expect((await relation(req("chat"))).status).toBe(403);
  expect((await relationRead(new Request("http://localhost/api/game/world/relation?sessionId=demo&with=星河"))).status).toBe(200);
  expect(fake.write).not.toHaveBeenCalled();
  expect(fake.complete).not.toHaveBeenCalled();
  expect(fake.messages).toHaveLength(0);
});
it("昏迷者无口头回复，关系不变，传音不披露对方的病情",async()=>{
  fake.session.saga.characterSheets.星河=down;
  expect((await relation(req("persuade"))).status).toBe(409);
  expect((await relation(req("chat"))).status).toBe(409);
  expect(fake.write).not.toHaveBeenCalled();
  const body=await (await POST(req("send"))).text();
  expect(body).toContain('"silent"');
  expect(body).not.toMatch(/昏迷|晕倒|知道了/);
  expect(fake.messages).toHaveLength(0);
});
it("群聊只由能说话的人回应，群成员不共享他人私密衣物",async()=>{
  fake.session.saga.characterSheets.星河={...down,attire:{worn:{intimate:{name:"不应外传的衣物",state:"worn"}}}};
  fake.session.extensions.threads=[{kind:"group",id:"test",with:"茶会",members:["江秋","星河","鹿鸣"],messages:[],status:"open",round:1}];
  const response=await POST(req("send","茶会","星河和鹿鸣，都在吗"));
  const body=await response.text();
  expect(response.status).toBe(200);
  expect(fake.messages).toHaveLength(1);
  expect(fake.messages[0]).not.toContain("不应外传的衣物");
  expect(body).toContain('"from":"鹿鸣"');
  expect(body).not.toContain('"from":"星河"');
});
