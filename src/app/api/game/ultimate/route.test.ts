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
