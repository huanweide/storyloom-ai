// @vitest-environment jsdom
/**
 * 阵前舞台 · 闪身钮（2027-01-02 四轮）
 * 应对拍多一枚「闪身」：点下去发的是 { kind:"respond", choice:"dodge" }，
 * 选择身法时把身法一并带上（靠身法补速度差）。
 */
import { afterEach, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { FieldView } from "@/core/game/battle-formation";
import { FormationStage } from "./FormationStage";

afterEach(() => vi.unstubAllGlobals());

function field(): FieldView {
  return {
    id: "battle", sessionId: "session", revision: 2, venue: "arena", place: "擂台", clock: "早", night: false,
    fighters: ["沈青", "陆云"].map((name, i) => ({
      name, id: "p" + i, hp: 100, max: 100, masked: false, side: i ? "right" : "left", portrait: "/portrait.webp",
    })),
    queue: ["p0"], me: "p0",
    pending: { actor: "p1", target: "p0", move: "断山刀" },
    spent: {}, skills: ["穿云掌", "凌波微步"], footwork: ["凌波微步"], aliases: {}, bag: [], ground: [], rounds: [],
  };
}

function mount(f: FieldView) {
  const sent: Record<string, unknown>[] = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body || "{}"));
    if (String(url).includes("/api/game/battle") || String(url).includes("/api/game/world/arena")) sent.push(body);
    return Response.json({ ok: true, field: f });
  }));
  render(<FormationStage initial={f} sagaId="s" onClose={() => {}} />);
  return sent;
}

it("应对拍有「闪身」钮；点下去发 respond / dodge", async () => {
  const sent = mount(field());
  await waitFor(() => expect(screen.getByRole("button", { name: "收起" })).toBeEnabled());
  const dodge = screen.getByRole("button", { name: "闪身" });
  expect(dodge).toBeEnabled();
  fireEvent.click(dodge);
  await waitFor(() => expect(sent.some((c) => c.kind === "respond" && c.choice === "dodge")).toBe(true));
  const cmd = sent.find((c) => c.kind === "respond" && c.choice === "dodge")!;
  expect(cmd.skill).toBeFalsy(); // 没选身法时不带身法
});

it("先点选身法「凌波微步」再点闪身：身法跟着一起发出去", async () => {
  const sent = mount(field());
  await waitFor(() => expect(screen.getByRole("button", { name: "收起" })).toBeEnabled());
  fireEvent.click(screen.getByRole("button", { name: "凌波微步" }));
  fireEvent.click(screen.getByRole("button", { name: "闪身" }));
  await waitFor(() => expect(sent.some((c) => c.kind === "respond" && c.choice === "dodge")).toBe(true));
  expect(sent.find((c) => c.choice === "dodge")!.skill).toBe("凌波微步");
});
