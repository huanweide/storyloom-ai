// @vitest-environment jsdom
/**
 * 阵前舞台 · 必杀宣言自动落笔 / 换招 / 对手必杀面板（2027-01-02 二轮）
 */
import { afterEach, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { FieldView } from "@/core/game/battle-formation";
import { FormationStage } from "./FormationStage";

afterEach(() => vi.unstubAllGlobals());

function makeField(ultimates: NonNullable<FieldView["ultimates"]>): FieldView {
  return {
    id: "battle", sessionId: "session", revision: 4, venue: "arena", place: "擂台", clock: "早", night: false,
    fighters: ["沈青", "陆云", "燕五"].map((name, i) => ({
      name, id: "p" + i, hp: 100, max: 100, masked: false, side: i ? "right" : "left", portrait: "/portrait.webp",
    })),
    queue: ["p0"], me: "p0",
    spent: {}, skills: ["穿云掌"], aliases: {}, bag: [], ground: [], rounds: [],
    ultimates,
  };
}

function mount(field: FieldView) {
  const ults: Record<string, unknown>[] = [];
  const cmds: Record<string, unknown>[] = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body || "{}"));
    if (String(url).includes("/api/game/ultimate")) {
      ults.push(body);
      return Response.json({
        ok: true,
        line: body.newArt ? `新招「${body.newArt}」在此！` : `我是${body.name}，这一手，你接不住。`,
        ...(body.newArt ? { art: body.newArt } : {}),
        drafted: true,
      });
    }
    cmds.push(body);
    return Response.json({ field });
  }));
  render(<FormationStage initial={field} sagaId="s" onClose={() => {}} />);
  return { ults, cmds };
}

it("开局自动落笔：只为还没写过、或该换招的人开口（一次一人，已写过的不重复烧模型）", async () => {
  const { ults } = mount(
    makeField({
      沈青: { line: "我这一剑，问过天下。", art: "追风刺", drafted: true },
      陆云: { line: "云在人在。", art: "断云掌", drafted: true },
      燕五: { line: "先手为强。", drafted: false },
    }),
  );
  await waitFor(() => expect(ults).toHaveLength(1));
  expect(ults[0]).toMatchObject({ sagaId: "s", name: "燕五", occasion: "初始" });
  expect(ults[0].newArt).toBeUndefined();
  // 已由本人写过的两位不重复请求
  expect(ults.some((u) => u.name === "沈青" || u.name === "陆云")).toBe(false);
});

it("学成更好的必杀（swapTo）→ 自动请角色换招重拟，并把新招名带上", async () => {
  const { ults } = mount(
    makeField({
      沈青: { line: "追风一刺。", art: "追风刺", drafted: true, swapTo: "断念拳" },
    }),
  );
  await waitFor(() => expect(ults).toHaveLength(1));
  expect(ults[0]).toMatchObject({ name: "沈青", newArt: "断念拳", occasion: "换招" });
  // 落定后界面显示换过的新宣言
  await waitFor(() => expect(screen.getByLabelText("我的必杀技").textContent).toContain("断念拳"));
});

it("对手也有自己的必杀：选中对方 → 本事页签显示 TA 的宣言，可让 TA 自己重说一句", async () => {
  const { ults } = mount(
    makeField({
      沈青: { line: "我这一剑，问过天下。", drafted: true },
      陆云: { line: "云在人在。", drafted: true },
    }),
  );
  fireEvent.click(document.querySelector<HTMLButtonElement>('[data-seat="p1"]')!);
  await waitFor(() => expect(screen.getByLabelText("陆云的必杀技")).toBeTruthy());
  expect(screen.getByLabelText("陆云的必杀技").textContent).toContain("云在人在");
  fireEvent.click(screen.getByRole("button", { name: "让TA重说一句" }));
  await waitFor(() => expect(ults).toHaveLength(1));
  expect(ults[0]).toMatchObject({ name: "陆云", regenerate: true, occasion: "重写" });
  await waitFor(() => expect(screen.getByLabelText("陆云的必杀技").textContent).toContain("陆云"));
});
