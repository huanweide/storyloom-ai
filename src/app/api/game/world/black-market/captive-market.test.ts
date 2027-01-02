import { beforeEach, describe, expect, it, vi } from "vitest";
import { GET, POST } from "./route";

const mocks = vi.hoisted(() => ({ read: vi.fn(), write: vi.fn() }));
vi.mock("@/lib/prisma", () => ({ prisma: { gameSession: { findUnique: mocks.read } } }));
vi.mock("@/core/game/state-write", () => ({ stateWriter: { updateSession: mocks.write } }));

describe("战俘凭据不能按普通货物转手", () => {
  const name = "龟甲缚 · 徐凤年";
  beforeEach(() => {
    mocks.write.mockClear();
    mocks.read.mockResolvedValue({
      saga: { playAsName: "阿飞", characterSheets: { 陆九爷: {} } },
      states: [{ id: "st", items: [{ captiveId: "a1", name, quantity: 1, owner: "阿飞", bound: "阿飞", category: "quest" }] }],
    });
  });
  it("货架只选实物", async () => {
    const response = await GET(new Request("http://localhost/?sessionId=s"));
    expect((await response.json()).myItems).toEqual([]);
  });
  it.each(["listShelf", "sellCloth", "pitchNpc"])("伪造 %s 也不扣押物或付钱", async action => {
    const response = await POST(new Request("http://localhost/", {
      method: "POST", body: JSON.stringify({ action, sessionId: "s", name, npc: "陆九爷", askPrice: 7 }),
    }));
    expect(response.status).toBe(409);
    expect(mocks.write).not.toHaveBeenCalled();
  });
});
