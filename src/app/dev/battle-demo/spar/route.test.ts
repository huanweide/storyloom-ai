import { describe, expect, it, vi, afterEach } from "vitest";
import { POST } from "./route";
const f = vi.hoisted(()=>({chat:vi.fn()}));
vi.mock("@/core/llm/game-client",()=>({
  getEffectiveConfig: async()=>({architectModel:"integration-fixture"}),
  createLLMClient:()=>({chat:f.chat}),
}));
const req=(body:object,id="00000000-0000-4000-9000-000000000777")=>POST(new Request("http://127.0.0.1:3001/dev/battle-demo/spar",{
  method:"POST",headers:{"x-spar-instance":id,"Content-Type":"application/json"},body:JSON.stringify(body),
}));
const result=(x:object)=>({content:JSON.stringify(x),usage:{totalTokens:100}});
afterEach(async()=>{
  await req({kind:"close"});
  vi.unstubAllEnvs(); f.chat.mockReset();
});
describe("独立试招场",()=>{
  it("同拍只提交一次，重读不重放、不调用模型、不重复扣物品",async()=>{
    vi.stubEnv("NODE_ENV","development");
    const r=await req({kind:"read",temperament:"patient"});
    const initial=await r.json();
    expect(initial.temperament).toBe("patient");
    const cmd={kind:"bag",op:"use",item:"护心符",target:"p1",battleId:initial.field.id,revision:0};
    let done!:(x:unknown)=>void;
    f.chat.mockImplementationOnce(()=>new Promise(resolve=>{done=resolve}));
    const first=req(cmd);
    await vi.waitFor(()=>expect(f.chat).toHaveBeenCalledTimes(1));
    expect((await req(cmd)).status).toBe(409);
    done(result({action:"reply",words:"护心符？"}));
    const j=await (await first).json();
    expect(j.field.fighters[0].guard).toBe(true);
    expect(j.field.bag.find((i:{name:string})=>i.name==="护心符").quantity).toBe(1);
    expect((await req(cmd)).status).toBe(409);
    const read=await (await req({kind:"read"})).json();
    expect(read.field.rounds).toEqual(j.field.rounds);
    expect(f.chat).toHaveBeenCalledTimes(1);
    expect((await req(cmd,"00000000-0000-4000-9000-000000000778")).status).toBe(409);
  });
  it("无有效模型回答时原拍保留，不能自动用固定策略出手",async()=>{
    vi.stubEnv("NODE_ENV","development");
    const field=(await (await req({kind:"read"})).json()).field;
    f.chat.mockResolvedValueOnce(result({action:"invent",damage:999}));
    const cmd={kind:"attack",battleId:field.id,revision:0,target:"p1",skill:"穿云掌"};
    expect((await req(cmd)).status).toBe(502);
    const read=await (await req({kind:"read"})).json();
    expect(read.field).toEqual(field);
    f.chat.mockResolvedValueOnce(result({action:"dodge",move:"踏雪无痕",words:"慢了。"}));
    const next=await (await req(cmd)).json();
    expect(next.field.revision).toBe(1);
    expect(next.calls[0].action).toBe("dodge");
  });
});
