// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createElement } from "react";
import { palaceCast } from "@/core/game/palace";
import { generateSelectionBatch } from "@/core/game/palace-selection";
import { visitView } from "@/core/game/town-visit";
import type { publicVisit } from "@/core/game/night-story-server";
import { PalaceService } from "./PalaceService";

vi.mock("./RoyalFigure", () => ({ default: () => null }));

const me = "陆岑";
function mount(opts: { day?: number; period?: number; selection?: any } = {}) {
  const day = opts.day ?? 4;
  const period = opts.period ?? 1;
  const sheets: Record<string, any> = { ...palaceCast({}, me), [me]: { name: me, age: 25, gender: "男" } };
  const ext = {
    clock: { day, period },
    economy: { wallet: { amount: 200, currency: "银两" } },
    townVisit: {
      day,
      period,
      venue: "palace",
      room: "court",
      palace: { holder: me, day, grants: [], service: { role: "", selection: opts.selection ?? null } },
    },
  };
  const x = visitView(ext, me, sheets) as ReturnType<typeof publicVisit>;
  const act = vi.fn().mockResolvedValue(true);
  render(createElement(PalaceService, { x, act, busy: false, currency: "银两" }));
  return { act, sheets };
}

describe("集体选拔界面", () => {
  afterEach(cleanup);

  it("非选拔日显示下次开放时间并禁用报名按钮", () => {
    mount({ day: 2, period: 1 });
    fireEvent.click(screen.getByRole("button", { name: /侍卫营与内侍监/ }));
    expect(screen.getByText(/下次开放：第 1 年 · 1 月 4 日 白日/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "报名查看本批名单" })).toBeDisabled();
  });

  it("开放日支持生成同批 6 人名单、提交一次 LLM 集体考核，并展示完整发榜结果", async () => {
    const { act, sheets } = mount({ day: 4, period: 1 });
    fireEvent.click(screen.getByRole("button", { name: /侍卫营与内侍监/ }));
    expect(screen.getByRole("heading", { name: /6 进 2/ })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "报名查看本批名单" }));
    await waitFor(() => expect(act).toHaveBeenCalledWith("palaceSelectBatch", { track: "guard" }));
    cleanup();

    const candidates = generateSelectionBatch("guard", 4, me, sheets);
    const { act: act2 } = mount({ day: 4, period: 1, selection: { track: "guard", day: 4, status: "open", quota: 2, candidates, summary: "", results: [] } });
    fireEvent.click(screen.getByRole("button", { name: /侍卫营与内侍监/ }));
    expect(screen.getByText(/陆岑（你）/)).toBeTruthy();
    expect(screen.getByText(/本批候选（6 人，拟录 2 人）/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText("应募说辞或本事"), { target: { value: "我精通刀法，能查伪牒。" } });
    fireEvent.click(screen.getByRole("button", { name: "开始集体考核" }));
    await waitFor(() => expect(act2).toHaveBeenCalledWith("palaceSelection", { track: "guard", text: "我精通刀法，能查伪牒。" }));
    cleanup();

    const results = candidates.map((c, i) => ({ name: c.name, status: i < 2 ? "admitted" : "rejected", post: "宫门亲卫", comment: i < 2 ? "录取。" : "落选。" }));
    mount({ day: 4, period: 1, selection: { track: "guard", day: 4, status: "done", quota: 2, candidates, summary: "六人同考，录取二人。", results } });
    fireEvent.click(screen.getByRole("button", { name: /侍卫营与内侍监/ }));
    expect(screen.getByText(/六人同考，录取二人/)).toBeTruthy();
    expect(screen.getAllByText(/· 录取/).length).toBe(2);
    expect(screen.getAllByText(/· 落选/).length).toBe(4);
  });
});
