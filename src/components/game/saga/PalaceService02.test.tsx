// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { createElement } from "react";
import { palaceCast } from "@/core/game/palace";
import { makeHousehold, royalSeats } from "@/core/game/royal-house";
import { visitView } from "@/core/game/town-visit";
import type { publicVisit } from "@/core/game/night-story-server";
import { PalaceService } from "./PalaceService";

vi.mock("./RoyalFigure", () => ({ default: () => null }));

const me = "陆岑";
function mount(opts: { inside?: boolean; withWitness?: boolean } = {}) {
  const rows = royalSeats.map((s, i) => ({
    seat: s.id,
    name: "叶" + "一二三四五六七八九十甲乙丙丁戊己庚辛壬癸天地"[i],
    age: 25,
    price: 8,
    profile: "从前曾得过公主照应。",
    goal: "想问西殿近况。",
    disposition: "open",
  }));
  const sheets: Record<string, any> = { ...palaceCast({}, me), [me]: { name: me, age: 25, gender: "男" } };
  Object.assign(sheets, makeHousehold(rows, sheets, me));
  if (opts.withWitness === false) {
    for (const k of Object.keys(sheets)) {
      if (/都督|校尉|剑侍|卫统领/.test(sheets[k].title || "")) sheets[k].fainted = true;
    }
  }
  const person = rows.find((r) => r.seat === "orchid")!.name;
  const maid = Object.keys(sheets).find((n) => sheets[n].maidRoom === "orchid")!;
  const shift = {
    day: 2,
    person,
    maid,
    room: "orchid",
    phase: "served",
    practised: true,
    flirted: true,
    invited: true,
    lookout: true,
    accord: null,
  };
  const ext = {
    clock: { day: 2, period: opts.inside ? 3 : 1 },
    economy: { wallet: { amount: 200, currency: "银两" } },
    townVisit: {
      day: 2,
      period: opts.inside ? 3 : 1,
      venue: "palace",
      room: opts.inside ? "orchid" : "court",
      palace: { holder: me, day: 2, grants: opts.inside ? ["orchid"] : [], service: { role: opts.inside ? "false" : "", shift: opts.inside ? shift : null } },
    },
  };
  const x = visitView(ext, me, sheets) as ReturnType<typeof publicVisit>;
  const act = vi.fn().mockResolvedValue(true);
  render(createElement(PalaceService, { x, act, busy: false, currency: "银两" }));
  return { act, x };
}

describe("02 · PalaceService 界面", () => {
  afterEach(cleanup);

  it("统一称尚衣局，彻底移除直购按钮与旧价，显示非购买找衣方式与重罪举报提示", () => {
    mount();
    const btn = screen.getByRole("button", { name: /尚衣局/ });
    fireEvent.click(btn);
    expect(screen.queryByText(/买下并换上|补齐并换上/)).toBeNull();
    expect(screen.getByRole("button", { name: "托内侍潜取" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "潜入尚衣局" })).toBeTruthy();
    expect(screen.getByText(/重罪.*举报/)).toBeTruthy();
    expect(screen.queryByText(/还差\s*\d+/)).toBeNull();
  });

  it("布尔 risk 正确渲染为文字说明，无百分比与算式", () => {
    mount({ inside: true, withWitness: true });
    fireEvent.click(screen.getByRole("button", { name: /西窗留灯/ }));
    expect(document.body.textContent).not.toMatch(/\d+%/);
    expect(screen.getByText(/有巡防当值|被撞见/)).toBeTruthy();
    cleanup();

    mount({ inside: true, withWitness: false });
    fireEvent.click(screen.getByRole("button", { name: /西窗留灯/ }));
    expect(document.body.textContent).not.toMatch(/\d+%/);
    expect(screen.getByText(/未见巡防|眼下未见值守/)).toBeTruthy();
  });
});
