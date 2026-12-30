import {it,expect,vi,afterEach} from "vitest";
import {models} from "@/core/novel-gemini/compose";
import {POST} from "./route";
const base="http://127.0.0.1:3001";
const call=(model:string=models[0],origin=base)=>POST(new Request(base,{method:"POST",headers:{host:"127.0.0.1:3001",origin,"content-type":"application/json"},body:JSON.stringify({model,instruction:"写作",body:"试写"})}));
afterEach(()=>{vi.unstubAllGlobals();vi.unstubAllEnvs()});
it("拦截跨站、无效模型和缺失密钥",async()=>{
 vi.stubEnv("GEMINI_API_KEY","");
 expect((await call(models[0],"https://example.com")).status).toBe(403);
 expect((await call("other")).status).toBe(400);
 expect((await call()).status).toBe(503);
});
it("仅接收完整回复，限流不切换模型",async()=>{
 vi.stubEnv("GEMINI_API_KEY","fixture");
 const mock=vi.fn().mockResolvedValueOnce(Response.json({choices:[{finish_reason:"stop",message:{content:"来信"}}]})).mockResolvedValueOnce(Response.json({choices:[{finish_reason:"length",message:{content:"截断"}}]})).mockResolvedValueOnce(new Response("",{status:429}));
 vi.stubGlobal("fetch",mock);
 expect(await (await call()).json()).toEqual({text:"来信"});
 expect((await call()).status).toBe(502);
 expect((await call()).status).toBe(429);
 expect(mock).toHaveBeenCalledTimes(3);
 expect(JSON.parse(mock.mock.calls[0][1].body).messages[0].role).toBe("system");
});
