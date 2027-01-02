import { expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { POST } from "./route";

const mocks = vi.hoisted(() => ({
  findUnique: vi.fn(), updateSheets: vi.fn(), completeText: vi.fn(),
}));
vi.mock("@/lib/prisma", () => ({ prisma: { gameSaga: { findUnique: mocks.findUnique } } }));
vi.mock("@/core/game/state-write", () => ({ stateWriter: { updateSheets: mocks.updateSheets } }));
vi.mock("@/core/llm/client", () => ({ completeText: mocks.completeText }));

it("未出手的对手不准代查、重写、换招，不能根据错误区分有无底牌", async () => {
  const characterSheets = { 沈青: { ultimate:{line:"自己", source:"llm"} }, 陆云: { ultimate:{line:"藏锋不露", source:"llm"} } };
  mocks.findUnique.mockResolvedValue({ playAsName:"沈青", characterSheets });
  const ask=(name:string, extra={})=>POST(new NextRequest("http://localhost/api/game/ultimate", {
    method:"POST",body:JSON.stringify({ sagaId:"s", name,...extra }),
  }));
  for (const name of ["陆云","无此人"]) for (const body of [{},{regenerate:true},{newArt:"穿云掌"}]) {
    const result = await ask(name,body);
    expect(result.status).toBe(403);
    expect(await result.text()).not.toContain("藏锋不露");
  }
  expect(await (await ask("沈青")).json()).toMatchObject({ok:true,line:"自己"});
  expect(mocks.completeText).not.toHaveBeenCalled();
  expect(mocks.updateSheets).not.toHaveBeenCalled();
});

it("徒手即可选择四种招意，换招只保留一式，伪造招式不落卡也不调用模型",async()=>{
  const characterSheets={沈青:{} as Record<string,any>};
  mocks.findUnique.mockResolvedValue({playAsName:"沈青",characterSheets});
  mocks.updateSheets.mockImplementation(async (_id,fn)=>fn({sheets:characterSheets}));
  const ask=(form:string,newArt="直拳")=>POST(new NextRequest("http://localhost/api/game/ultimate",{
    method:"POST",body:JSON.stringify({name:"沈青",sagaId:"s",createTechnique:true,newArt,form}),
  }));
  for(const form of ["透劲","追影","回澜","摧锋"]){
    expect((await ask(form)).status).toBe(200);
    expect(characterSheets.沈青.ultimate.signature).toMatchObject({art:"直拳",form});
  }
  expect((await ask("虚构")).status).toBe(400);
  expect((await ask("透劲","未学神掌")).status).toBe(400);
  expect(characterSheets.沈青.ultimate.signature.form).toBe("摧锋");
  expect(mocks.completeText).not.toHaveBeenCalled();
});
