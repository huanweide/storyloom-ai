import {beforeEach,expect,it,vi} from "vitest";
import {royalSeats} from "./royal-house";
import {commissionHousehold} from "./royal-house-server";

const stub=vi.hoisted(()=>({chat:vi.fn(),sheets:{} as Record<string,any>}));
vi.mock("@/core/llm/game-client",()=>({createLLMClient:()=>({chat:stub.chat}),getEffectiveConfig:()=>null}));
vi.mock("@/core/llm/town-gemini",()=>({townWriter:()=>({writerModel:"test-writer"})}));
vi.mock("./state-write",()=>({stateWriter:{updateSheets:async(_id:string,fn:Function)=>{
  const out=fn({sheets:stub.sheets});
  if(out.sheets)stub.sheets=out.sheets;
  return {sheets:stub.sheets};
}}}));
const people=royalSeats.map((seat,i)=>({seat:seat.id,name:"乔"+"白黄绿蓝紫红青墨丹松鹤云玉清春秋江海风林明辰"[i],age:24,
  profile:"随军回京，在城南安顿旧部。",goal:"想查边饷去向",price:8}));
const ask=()=>commissionHousehold("book","裴兰",stub.sheets,new AbortController().signal);
beforeEach(()=>{
  stub.sheets={乔熙:{title:"天子",age:48}};
  stub.chat.mockReset();
});
it("同书同时请宫籍只发一次，重读时不再调用，新增人物不会被覆盖",async()=>{
  stub.chat.mockResolvedValueOnce({content:JSON.stringify({people})});
  const first=ask(),second=ask();
  stub.sheets.章太医={age:73};
  const [a,b]=await Promise.all([first,second]);
  expect(a).toEqual(b);
  expect(a.章太医.age).toBe(73);
  expect(a.乔白.royalSeat).toBe("eastPalace");
  expect(a.乔紫.palaceStation).toBe("orchid");
  expect((await ask()).乔白).toEqual(a.乔白);
  expect(stub.chat).toHaveBeenCalledTimes(1);
  expect(stub.chat.mock.calls[0][0].messages[1].content).toContain("乔熙");
});
it("生成中断或缺人不写半本宫籍，下次可重试",async()=>{
  stub.chat.mockResolvedValueOnce({content:"{"}).mockResolvedValueOnce({content:JSON.stringify({people:people.slice(1)})}).mockResolvedValueOnce({content:JSON.stringify({people})});
  await expect(ask()).rejects.toThrow(/缺页/);
  await expect(ask()).rejects.toThrow(/不全/);
  expect(Object.keys(stub.sheets)).toEqual(["乔熙"]);
  expect(Object.keys(await ask())).toHaveLength(royalSeats.length+1);
});
