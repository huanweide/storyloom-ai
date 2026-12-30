import { expect, it, vi } from "vitest";
import { POST } from "@/app/api/game/saga/[sagaId]/assistant/apply/route";

const update = vi.hoisted(() => vi.fn());
vi.mock("@/lib/prisma", () => ({ prisma: { gameSaga: {
  findUnique: async () => ({
    characterSheets: { 林舟: {} },
    sourceSnapshot: JSON.stringify({characters:[{name:"沈青"}]}),
  }),
  update,
} } }));

it.each([
  {op:"rename_character", name:"林舟", newName:"沈青"},
  {op:"delete_character", name:"叶霜"},
  {op:"update_character", name:"叶霜", patch:{age:20}},
  {op:"add_character", name:"沈青"},
])("拒绝过期或冲突的角色提案 $op", async op => {
  const response = await POST(new Request("http://localhost/", {
    method:"POST", body: JSON.stringify({op}),
  }), {params: Promise.resolve({sagaId:"test"})});
  expect(response.status).toBe(400);
  expect((await response.json()).error).toMatch(/占用|未找到|已.*存在/);
  expect(update).not.toHaveBeenCalled();
});
