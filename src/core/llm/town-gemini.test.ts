import { afterEach, expect, it, vi } from "vitest";
import { GEMINI_TOWN_MODEL, GEMINI_TOWN_URL, geminiRequest, townWriter } from "./town-gemini";

afterEach(()=>{vi.unstubAllEnvs();vi.unstubAllGlobals()});
it("游戏本推演使用本机配置，显式指定 default 时沿用原设置",()=>{
  vi.stubEnv("GEMINI_API_KEY","test-only");
  vi.stubEnv("STORYLOOM_TOWN_MODEL","");
  expect(townWriter(false)).toBeNull();
  expect(townWriter(true)).toMatchObject({writerModel:GEMINI_TOWN_MODEL,baseURL:GEMINI_TOWN_URL,fallbackModels:[],townGemini:true});
  vi.stubEnv("STORYLOOM_TOWN_MODEL","default");
  expect(townWriter(true)).toBeNull();
  vi.stubEnv("STORYLOOM_TOWN_MODEL","");
  vi.stubEnv("GEMINI_API_KEY","");
  expect(townWriter(true)).toBeNull();
});
it("只用 Google 官方入口、low 和禁止重定向，保留流式请求",async()=>{
  vi.stubEnv("STORYLOOM_GEMINI_PROXY","");
  const fetcher=vi.fn(async (_url:string,_init:RequestInit)=>new Response("ok"));
  vi.stubGlobal("fetch",fetcher);
  const req={body:JSON.stringify({model:GEMINI_TOWN_MODEL,thinking:{type:"disabled"},stream:true})};
  await expect(geminiRequest("https://example.invalid/",req)).rejects.toThrow("地址");
  expect(fetcher).not.toHaveBeenCalled();
  await geminiRequest(GEMINI_TOWN_URL+"/chat/completions",req);
  const init=fetcher.mock.calls[0][1];
  expect(init.redirect).toBe("error");
  expect(JSON.parse(String(init.body))).toEqual({model:GEMINI_TOWN_MODEL,stream:true,reasoning_effort:"low"});
});
