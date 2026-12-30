// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createElement } from "react";
import { generateSelectionBatch } from "@/core/game/palace-selection";
import { palaceCast } from "@/core/game/palace";
import { makeHousehold, royalSeats } from "@/core/game/royal-house";
import { guardRanks } from "@/core/game/palace-access";
import { visitView } from "@/core/game/town-visit";
import { issueUniform, wearUniform } from "@/core/game/palace-uniform";
import type { publicVisit } from "@/core/game/night-story-server";
import { PalaceService } from "./PalaceService";

vi.mock("./RoyalFigure", () => ({ default: () => null }));

const me = "陆岑";
function mount(opts: {
  room?: string;
  day?: number;
  role?: "" | "guard" | "pending" | "applicant" | "sworn" | "false";
  due?: number;
  rank?: number;
  merit?: number;
  lastDay?: number;
  reports?: string[];
  wearGuard?: boolean;
  last?: string;
  error?: string;
  selection?: any;
} = {}) {
  const rows = royalSeats.map((s, i) => ({
    seat: s.id,
    name: "叶" + "一二三四五六七八九十甲乙丙丁戊己庚辛壬癸天地"[i],
    age: 25,
    price: 8,
    profile: "从前曾得公主照应。",
    goal: "想问西殿近况。",
    disposition: "open",
  }));
  const sheets: Record<string, any> = { ...palaceCast({}, me), [me]: { name: me, age: 25, gender: "男" } };
  Object.assign(sheets, makeHousehold(rows, sheets, me));
  let items: any[] = [];
  if (opts.wearGuard) {
    const issued = issueUniform("guard", me, [], 2, 1, 1);
    const dressed = wearUniform("guard", me, sheets[me], issued);
    sheets[me] = dressed.sheet;
    items = dressed.items;
  }
  const day = opts.day ?? 2;
  const room = opts.room ?? "court";
  const ext = {
    clock: { day, period: 1 },
    economy: { wallet: { amount: 200, currency: "银两" } },
    townVisit: {
      day,
      period: 1,
      venue: "palace",
      room,
      palace: {
        holder: me,
        day,
        grants: [],
        service: {
          role: opts.role ?? "",
          due: opts.due ?? 0,
          rank: opts.rank ?? 0,
          merit: opts.merit ?? 0,
          lastDay: opts.lastDay ?? 0,
          reports: opts.reports ?? [],
          last: opts.last ?? "",
          shift: null,
          selection: opts.selection ?? null,
        },
      },
    },
  };
  const x = visitView(ext, me, sheets, items) as ReturnType<typeof publicVisit>;
  const act = vi.fn().mockResolvedValue(true);
  render(createElement(PalaceService, { x, act, busy: false, currency: "银两", error: opts.error }));
  return { act, x };
}

describe("03 · PalaceService 招聘与侍卫营界面", () => {
  afterEach(cleanup);

  it("未入籍可切换应募侍卫与报名内侍；侍卫无银封无概率，内侍明示到期不可逆代价", async () => {
    const candidates = generateSelectionBatch("guard", 4, me, { [me]: { name: me, age: 25, gender: "男" } });
    const { act } = mount({
      day: 4,
      selection: { track: "guard", day: 4, status: "open", quota: 2, candidates, summary: "", results: [] },
    });
    fireEvent.click(screen.getByRole("button", { name: /侍卫营|内侍监/ }));

    // 默认或切换应募侍卫集体选拔
    const guardTab = screen.getByRole("button", { name: /应募侍卫/ });
    fireEvent.click(guardTab);
    expect(document.body.textContent).not.toMatch(/\d+%|心动率|固定价/);
    expect(screen.queryByLabelText(/银封/)).toBeNull();
    fireEvent.change(screen.getByLabelText("应募说辞或本事"), { target: { value: "擅长枪法与守关" } });
    fireEvent.click(screen.getByRole("button", { name: "开始集体考核" }));
    await waitFor(() => expect(act).toHaveBeenCalledWith("palaceSelection", { track: "guard", text: "擅长枪法与守关" }));

    // 切换报名内侍（弹窗未关闭，直接切 tab）
    fireEvent.click(screen.getByRole("button", { name: "报名内侍" }));
    expect(document.body.textContent).toMatch(/生命值.*10|阉人/);
    expect(document.body.textContent).toMatch(/6 进 4/);
  });

  it("pending 候验页明示到期日与不可逆后果，移除旧 bribe/swear，支持自由商谈免验（零银）", async () => {
    const { act } = mount({ role: "pending", day: 3, due: 5 });
    fireEvent.click(screen.getByRole("button", { name: /侍卫营|内侍监/ }));
    expect(document.body.textContent).toContain("第 1 年 · 1 月 5 日");
    expect(document.body.textContent).toMatch(/阉人/);
    expect(screen.queryByRole("button", { name: /确认净身入籍/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /取回报名单/ })).toBeNull();

    fireEvent.change(screen.getByLabelText("交涉说辞"), { target: { value: "念在旧情免去验身" } });
    fireEvent.click(screen.getByRole("button", { name: /自由商谈免验|商谈免验/ }));
    await waitFor(() => expect(act).toHaveBeenCalledWith("palaceInspection", { choice: "bargain", text: "念在旧情免去验身", amount: 0 }));
  });

  it("旧 applicant 保留取回报名单入口", async () => {
    const { act } = mount({ role: "applicant" });
    fireEvent.click(screen.getByRole("button", { name: /侍卫营|内侍监/ }));
    fireEvent.click(screen.getByRole("button", { name: /取回报名单/ }));
    await waitFor(() => expect(act).toHaveBeenCalledWith("palaceInspection", { choice: "cancel" }));
  });

  it("在籍亲卫在庭院/御前可见入口，展示官阶、履历、差事，满级标已至顶品", async () => {
    const { act } = mount({
      room: "garden",
      role: "guard",
      rank: 3,
      merit: 4,
      wearGuard: true,
      reports: ["第1日 · 盘验入宫文牒 · 裴鹤年 · 核验无误 · 擢升"],
    });
    fireEvent.click(screen.getByRole("button", { name: /侍卫营/ }));
    expect(document.body.textContent).toContain(guardRanks[3]);
    expect(document.body.textContent).toContain("已至顶品");
    expect(document.body.textContent).toContain("盘验入宫文牒");

    fireEvent.click(screen.getByRole("button", { name: "调防宫门" }));
    fireEvent.change(screen.getByLabelText("差事处置方案"), { target: { value: "先控火源再封西门" } });
    fireEvent.click(screen.getByRole("button", { name: /呈报上官/ }));
    await waitFor(() => expect(act).toHaveBeenCalledWith("palacePost", expect.objectContaining({ task: "muster", text: "先控火源再封西门" })));
  });

  it("失败保留原话并提示可重试", async () => {
    const candidates = generateSelectionBatch("guard", 4, me, { [me]: { name: me, age: 25, gender: "男" } });
    const { act } = mount({
      day: 4,
      error: "模型超时，本次未结算",
      selection: { track: "guard", day: 4, status: "open", quota: 2, candidates, summary: "", results: [] },
    });
    act.mockResolvedValueOnce(false);
    fireEvent.click(screen.getByRole("button", { name: /侍卫营|内侍监/ }));
    fireEvent.change(screen.getByLabelText("应募说辞或本事"), { target: { value: "留着这段话" } });
    fireEvent.click(screen.getByRole("button", { name: "开始集体考核" }));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("模型超时"));
    expect((screen.getByLabelText("应募说辞或本事") as HTMLInputElement).value).toBe("留着这段话");
  });
});
