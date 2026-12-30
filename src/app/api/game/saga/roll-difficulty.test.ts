import { beforeEach, describe, expect, it, vi } from "vitest";
import { PATCH } from "./[sagaId]/route";
import { POST as roll } from "../roll/route";

const { update, findUnique } = vi.hoisted(() => ({ update: vi.fn(), findUnique: vi.fn() }));
vi.mock("@/lib/prisma", () => ({ prisma: { gameSaga: { update, findUnique } } }));

const patch = (rollDifficulty: unknown) => PATCH(new Request("http://localhost/api/game/saga/demo", {
  method: "PATCH", body: JSON.stringify({ rollDifficulty }),
}), { params: Promise.resolve({ sagaId: "demo" }) });
const reroll = () => roll(new Request("http://localhost/api/game/roll", {
  method: "POST", body: JSON.stringify({ sagaId: "demo", isReroll: true, actionType: "custom" }),
}));

describe("游戏本顶栏难度", () => {
  beforeEach(() => { vi.clearAllMocks(); });
  it.each(["easy", "hard", "real"])("保存 %s 时不改已经消耗的重骰次数", async (rollDifficulty) => {
    // 修改顶栏前会先从该游戏本读取角色可见性。
    findUnique.mockResolvedValueOnce({characterSheets:{},playAsName:"陆遥",sessions:[]});
    update.mockResolvedValue({ rollDifficulty });
    expect((await patch(rollDifficulty)).status).toBe(200);
    expect(update).toHaveBeenCalledWith({ where: { id: "demo" }, data: { rollDifficulty } });
  });
  it("不存在的游戏本不能修改难度",async()=>{
    findUnique.mockResolvedValueOnce(null);
    expect((await patch("hard")).status).toBe(404);
    expect(update).not.toHaveBeenCalled();
  });
  it("不认识的档位不能写入", async () => {
    expect((await patch("free")).status).toBe(400);
    expect(update).not.toHaveBeenCalled();
  });
  it.each([["real", 3], ["hard", 0]])("不可重骰或已经用完时禁止再投 %s", async (rollDifficulty, rerollsLeft) => {
    findUnique.mockResolvedValue({ rollMode: "tabletop", rollDifficulty, rollStats: { rerollsLeft } });
    expect((await reroll()).status).toBe(400);
    expect(update).not.toHaveBeenCalled();
  });
});
