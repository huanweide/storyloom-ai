// @vitest-environment jsdom
/**
 * 阵前舞台 · 本人必杀与旧战录知情边界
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
    spent: {}, skills: ultimates.沈青?.swapTo ? ["穿云掌",ultimates.沈青.swapTo] : ["穿云掌"], aliases: {}, bag: [], ground: [], rounds: [],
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

it("开局保留原招，旧战录里的其他人也不改写", async () => {
  const { ults } = mount(
    makeField({
      沈青: { line: "我这一剑，问过天下。", art: "追风刺", drafted: false },
      陆云: { line: "云在人在。", art: "断云掌", drafted: true },
      燕五: { line: "先手为强。", drafted: false },
    }),
  );
  expect(ults).toHaveLength(0);
  expect(ults.some((u) => u.name !== "沈青")).toBe(false);
});

it("旧档换招建议不能覆盖本人所选绝技", async () => {
  const { ults } = mount(
    makeField({
      沈青: { line: "追风一刺。", art: "追风刺", drafted: true, swapTo: "断念拳" },
    }),
  );
  expect(ults).toHaveLength(0);
  expect(screen.getByLabelText("我的必杀技").textContent).not.toContain("断念拳");
});

it("选中对方也看不到旧档未亮出的宣言，不能改写对方", async () => {
  const { ults } = mount(
    makeField({
      沈青: { line: "我这一剑，问过天下。", drafted: true },
      陆云: { line: "云在人在。", drafted: true },
    }),
  );
  fireEvent.click(document.querySelector<HTMLButtonElement>('[data-seat="p1"]')!);
  await waitFor(() => expect(screen.getByLabelText("我的必杀技")).toBeTruthy());
  expect(document.body.textContent).not.toContain("云在人在");
  expect(screen.queryByLabelText("陆云的必杀技")).toBeNull();
  expect(ults).toHaveLength(0);
});
