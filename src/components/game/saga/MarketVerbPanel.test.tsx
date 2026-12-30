// @vitest-environment jsdom
import { describe, it, expect, afterEach, vi } from "vitest";
import { render, fireEvent, cleanup, waitFor } from "@testing-library/react";
import { MarketVerbPanel } from "./MarketVerbPanel";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const PACKET = {
  ok: true,
  me: "林舟",
  relationLabel: "初识",
  wallet: { currency: "灵石", amount: 120 },
  giftItems: ["青玉簪", "桂花糕"],
  target: { id: "npc-1", name: "沈老三", relation: "初识", present: true },
  menu: {
    greyCount: 0,
    groups: [
      {
        name: "交流",
        verbs: [
          { id: "look", label: "观察", group: "交流", enabled: true, hint: "打量" },
          { id: "ask", label: "打听", group: "交流", enabled: true, hint: "打听" },
        ],
      },
      {
        name: "行动",
        verbs: [
          { id: "touch", label: "触碰", group: "行动", enabled: true, hint: "碰一下" },
          { id: "invite", label: "邀请", group: "行动", enabled: true, hint: "相邀" },
        ],
      },
      {
        name: "极端",
        verbs: [
          { id: "steal", label: "偷窃", group: "极端", enabled: false, reason: "时机未到", hint: "" },
          { id: "threaten", label: "威胁", group: "极端", enabled: false, reason: "时机未到", hint: "" },
          { id: "detain", label: "羁留", group: "极端", enabled: false, reason: "时机未到", hint: "" },
          { id: "crossline", label: "侵犯", group: "极端", enabled: false, reason: "时机未到", hint: "" },
        ],
      },
    ],
  },
};

function stubFetch() {
  const fn = vi.fn(async (input: unknown, init?: RequestInit) => {
    const url = String(input);
    if (url.includes("/api/game/world/verbs")) {
      if (init?.method === "POST") {
        const body = JSON.parse(String(init.body || "{}"));
        return {
          ok: true,
          json: async () => ({
            ...PACKET,
            outcome: {
              verb: body.verb,
              status: "done",
              line: "对方收下了。",
              reaction: { mood: "含笑", npcSay: "有心了。", npcBody: "收进袖中。", accepted: true },
            },
          }),
        } as unknown as Response;
      }
      return { ok: true, json: async () => PACKET } as unknown as Response;
    }
    return { ok: true, json: async () => ({ ok: false }) } as unknown as Response;
  });
  vi.stubGlobal("fetch", fn);
  return fn;
}

describe("MarketVerbPanel · 三栏核心互动台（交流 / 来往 / 恶意）", () => {
  it("顶层正好保留三个页签：交流、来往、恶意；不含冗余说明文字", async () => {
    stubFetch();
    const u = render(
      <MarketVerbPanel
        sessionId="s1"
        targetName="沈老三"
        actorName="林舟"
        onIntent={vi.fn()}
        attackSlot={<div data-testid="atk-slot">部位攻击</div>}
      />,
    );
    await waitFor(() => expect(u.getAllByRole("tab").length).toBe(3));
    expect(u.getAllByRole("tab").map((el) => el.textContent)).toEqual(["交流", "来往", "恶意"]);
    expect(u.container.textContent).not.toContain("点一下，对方当场回应");
  });

  it("来往页签封装 交易 / 赠送 / 抚摸（含人偶部位联动）并支持赠送直调服务端", async () => {
    const fn = stubFetch();
    const onIntent = vi.fn();
    const u = render(
      <MarketVerbPanel
        sessionId="s1"
        targetName="沈老三"
        actorName="林舟"
        selectedZoneLabel="左手"
        bag={[{ name: "青玉簪", owner: "林舟" }, { name: "断刀", owner: "沈老三" }]}
        onIntent={onIntent}
        attackSlot={<div data-testid="atk-slot">部位攻击</div>}
      />,
    );
    await waitFor(() => expect(u.getByRole("tab", { name: "来往" })).toBeTruthy());
    fireEvent.click(u.getByRole("tab", { name: "来往" }));

    // 三大核心入口：交易 / 赠送 / 抚摸
    expect(u.getByTestId("mvi-btn-trade").textContent).toContain("交易");
    expect(u.getByTestId("mvi-btn-gift").textContent).toContain("赠送");
    expect(u.getByTestId("mvi-btn-touch").textContent).toContain("抚摸");

    // 交易展开双背包报价板
    fireEvent.click(u.getByTestId("mvi-btn-trade"));
    expect(u.getByTestId("mvi-panel-trade")).toBeTruthy();
    expect(u.getByTestId("mvi-panel-trade").textContent).toContain("我的背包");
    expect(u.getByTestId("mvi-panel-trade").textContent).toContain("沈老三的背包");

    // 抚摸带联动部位
    fireEvent.click(u.getByTestId("mvi-btn-touch"));
    expect(u.container.textContent).toContain("联动部位：左手");

    // 赠送选中物品 + 灵石并发送真实 POST
    fireEvent.click(u.getByTestId("mvi-btn-gift"));
    expect(u.getByTestId("mvi-panel-gift")).toBeTruthy();
    fireEvent.click(u.getByRole("button", { name: "青玉簪" }));
    fireEvent.change(u.getByLabelText("赠送灵石数目"), { target: { value: "10" } });
    fireEvent.change(u.getByLabelText("赠送附言"), { target: { value: "一点心意" } });
    fireEvent.click(u.getByRole("button", { name: "递过去" }));

    await waitFor(() => expect(u.container.textContent).toContain("有心了。"));
    const postCall = fn.mock.calls.find((c) => c[1]?.method === "POST");
    expect(postCall).toBeTruthy();
    expect(JSON.parse(String(postCall![1]?.body))).toEqual({
      sessionId: "s1",
      target: "沈老三",
      verb: "gift",
      itemName: "青玉簪",
      money: 10,
      words: "一点心意",
    });
  });

  it("恶意页签包含 攻击 + 部位攻击槽位，以及原有偷窃/威胁/羁留/侵犯", async () => {
    stubFetch();
    const u = render(
      <MarketVerbPanel
        sessionId="s1"
        targetName="沈老三"
        actorName="林舟"
        onIntent={vi.fn()}
        attackSlot={<div data-testid="atk-slot">部位攻击</div>}
      />,
    );
    await waitFor(() => expect(u.getByRole("tab", { name: "恶意" })).toBeTruthy());
    fireEvent.click(u.getByRole("tab", { name: "恶意" }));
    expect(u.getByTestId("mvi-btn-attack").textContent).toContain("攻击");
    expect(u.getByTestId("atk-slot")).toBeTruthy();
    for (const label of ["偷窃", "威胁", "羁留", "侵犯"]) {
      expect(u.container.textContent).toContain(label);
    }
  });
});
