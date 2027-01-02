import {beforeEach,expect,it,vi} from "vitest";
import {POST} from "./route";
import {POST as thread} from "../thread/route";
import {POST as relation} from "../relation/route";
const fake=vi.hoisted(()=>({session:{} as Record<string,any>,write:vi.fn(),complete:vi.fn()}));
vi.mock("@/lib/prisma",()=>({prisma:{
  gameSession:{findUnique:async()=>structuredClone(fake.session),
    update:async({data}:{data:object})=>Object.assign(fake.session,data)},
  gameSaga:{findUnique:async()=>structuredClone(fake.session.saga),
    update:async({data}:{data:object})=>{fake.write();Object.assign(fake.session.saga,data);}},
  gameState:{findMany:async()=>structuredClone(fake.session.states),update:async({data}:{data:object})=>Object.assign(fake.session.states[0],data)},
  $transaction:(ops:unknown[])=>Promise.all(ops),
}}));
vi.mock("@/lib/game-scene",()=>({loadScene:async()=>({scene:{present:[]}})}));
vi.mock("@/core/llm/game-client",()=>({completeText:fake.complete}));
const req=()=>({json:async()=>({sessionId:"demo",with:"徐凤年",text:"不肯给药我就杀了你。" })}) as Parameters<typeof POST>[0];
beforeEach(()=>{
  fake.write.mockClear();fake.complete.mockClear();
  fake.session={id:"demo",sagaId:"saga",status:"active",currentRound:2,extensions:{},
    states:[{id:"s",items:[{name:"龟甲缚 · 徐凤年",owner:"阿飞",quantity:1,captiveId:"x"},{name:"药",owner:"徐凤年",quantity:1}]}],
    saga:{id:"saga",playAsName:"阿飞",characterSheets:{阿飞:{},徐凤年:{battleCaptive:{id:"x",holder:"阿飞",alias:"世子"}}},relations:{}}};
});
it("旧传音直达俘虏，回复、畏惧与财物一同落库",async()=>{
  fake.complete.mockResolvedValueOnce(JSON.stringify({reply:"保命要紧，给你。",agree:true,grant:"药"}));
  const res=await POST(req());
  expect(res.status).toBe(200);
  expect(await res.text()).toContain("保命要紧");
  expect(fake.session.saga.characterSheets.徐凤年.relationState.axes.fear).toBeGreaterThan(0);
  expect(fake.session.states[0].items[1].owner).toBe("阿飞");
  expect(fake.session.extensions.threads[0].messages).toHaveLength(2);
});
it("旁人不能借传音向被俘者问话",async()=>{
  fake.session.saga.playAsName="旁人";
  expect((await POST(req())).status).toBe(403);
  expect(fake.complete).not.toHaveBeenCalled();
  expect(fake.write).not.toHaveBeenCalled();
});
it.each([["关系",relation,"chat"],["异步传音",thread,"send"]] as const)("%s同样走私有对话与畏惧结算",async(_name,route,action)=>{
  const send=()=>route({json:async()=>({...await req().json(),action})} as Parameters<typeof POST>[0]);
  fake.complete.mockResolvedValueOnce(JSON.stringify({reply:"药是家里留给我的。",agree:false,reason:"我得靠它保命。"}));
  const response=await send();
  expect(response.status).toBe(200);
  expect(await response.text()).toContain("我得靠它保命");
  expect(fake.session.saga.characterSheets.徐凤年.relationState.axes.fear).toBeGreaterThan(0);
  expect(fake.session.extensions.threads[0].messages).toHaveLength(2);
  fake.session.saga.playAsName="旁人";
  expect((await send()).status).toBe(403);
  expect(fake.complete).toHaveBeenCalledTimes(1);
});
it("旧私聊列表与详情只展示台词，保留原始的双方记录",async()=>{
 const {GET}=await import("../thread/route");
 const spoken="我还得留一点给家里。";
 const aside=" 对方来意不明，不接这种套话。";
 fake.complete.mockResolvedValueOnce(JSON.stringify({reply:spoken}));
 await POST(req());
 const messages=fake.session.extensions.threads[0].messages;
 messages[1].text+=aside;
 messages[0].text="这是你说的原句吗？"+aside;
 const response=await GET({nextUrl:new URL("http://localhost/?sessionId=demo&with=徐凤年")} as Parameters<typeof GET>[0]);
 const j=await response.json();
 expect(j.detail[0].messages.map((m:any)=>m.text)).toEqual([messages[0].text,spoken]);
 expect(messages[1].text).toBe(spoken+aside);
});
