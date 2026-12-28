import {vi,it,expect} from "vitest";
import {runDissection} from "./engine";
const {chat,update}=vi.hoisted(()=>({chat:vi.fn(),update:vi.fn(async (_arg:unknown)=>({}))}));
vi.mock("@/lib/prisma",()=>({prisma:{dissectionTask:{
  findUnique:async()=>({originalText:"第一章 雨\n"+"雨落在山间。".repeat(20)+"\n第二章 信\n旧信到了。"}),
  update,
}}}));
vi.mock("@/core/llm/client",()=>({getEffectiveConfig:async()=>({writerModel:"test"}),createLLMClient:()=>({chat})}));

it.each(["quick","standard","deep"] as const)("%s 拆书先提炼再分析，未勾选时不发逐章请求",async depth=>{
  for (const enabled of [true,false]){
    chat.mockReset();
    const trace:string[]=[];
    chat.mockImplementation(async ({messages})=>{
      const prompt=messages[1].content;
      trace.push(prompt);
      return {content:prompt.includes("【章节正文】")?'{"summary":"原信封口有蓝蜡"}':"## 故事核心\n雨中来信"};
    });
    const progress:number[]=[];
    await runDissection({taskId:"test",depth,extractChapterSummaries:enabled,onProgress:p=>progress.push(p)});
    expect(progress.at(-1)).toBe(100);
    expect(progress).toEqual([...progress].sort((a,b)=>a-b));
    const count=enabled?2:0;
    expect(trace.filter(s=>s.includes("【章节正文】"))).toHaveLength(count);
    expect(trace.length).toBeGreaterThan(count);
    for(const prompt of trace.slice(count)) expect(prompt.includes("原信封口有蓝蜡")).toBe(enabled);
  }
});
