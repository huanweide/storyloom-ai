import { describe, it, expect, vi } from "vitest";
const fake = vi.hoisted(() => ({ generate: vi.fn(), update: vi.fn() }));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    gameSaga: {
      findUnique: async () => ({
        characterSheets: { 秦素: { name: "秦素", gender: "女", age: 26, avatarVersion: 3 } },
      }),
      update: fake.update,
    },
    appSettings: { findUnique: async () => ({ imageApiKey: "test-only" }) },
  },
}));
vi.mock("@/core/llm/image-client", () => ({
  generateImage: fake.generate,
  IMAGE_DEFAULTS: { baseUrl: "" },
}));
import { POST } from "./route";
const send = (payload: object) =>
  POST(
    new Request("http://localhost/api/game/saga/preview-test/characters/avatar", {
      method: "POST",
      body: JSON.stringify({ name: "秦素", ...payload }),
    }),
    { params: Promise.resolve({ sagaId: "preview-test" }) },
  );
describe("立绘预览", () => {
  it("预览不落盘，旧候选不能覆盖新版，重绘只请求一次", async () => {
    fake.generate.mockResolvedValueOnce({
      ok: true,
      mime: "png",
      bytes: Buffer.from([137, 80, 78, 71]),
    });
    const res = await send({ preview: true, generate: true, prompt: "青衫，松林" });
    const draft = await res.json();
    expect(draft).toMatchObject({ ok: true, version: 3, prompt: "青衫，松林" });
    expect(fake.generate.mock.calls[0][1]).toBe("青衫，松林");
    const conflict = await send({ adopt: true, image: draft.preview, stage: "", version: 2 });
    expect(conflict.status).toBe(409);
    expect(fake.update).not.toHaveBeenCalled();
    expect(fake.generate).toHaveBeenCalledTimes(1);
  });
  it("生成失败不覆盖旧图", async () => {
    fake.generate.mockResolvedValueOnce({ ok: false, error: "测试失败" });
    const res = await send({ preview: true, generate: true, prompt: "侠客" });
    expect(res.status).toBe(502);
    expect(fake.update).not.toHaveBeenCalled();
  });
});
