// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { fixedPortraitOf } from "@/core/game/portrait-library";
import { OPEN_CHARACTER_CARD_EVENT } from "@/core/game/character-card-bus";
import { parseExtensions, mergeExtensions } from "@/core/game/session-extensions";
import { visitAction, visitView } from "@/core/game/town-visit";
import { InnStage, InnCast, type InnStageProps } from "./InnStage";

afterEach(cleanup);

// 每次点击都经过实际城镇结算和存档编解码，避免仅断言按钮文案。
function inn(room: string, period = 1, extra: Record<string, unknown> = {}) {
  const sheets: Record<string, object> = { 程照: { age: 28 } };
  let ext: Record<string, any> = {
    clock: { day: 7, period, clockVersion: 2 },
    economy: { wallet: { amount: 200, currency: "灵石" } },
    ...extra,
  };
  function run(op: string, payload = {}) {
    const result = visitAction(ext, "程照", sheets, { op, ...payload }, 1, .97);
    ext = parseExtensions(JSON.parse(JSON.stringify(mergeExtensions(ext, result.patch))));
  }
  run("enter", { venue: "inn", room });
  const view = () => visitView(ext, "程照", sheets) as InnStageProps["x"];
  const p: InnStageProps = {
    x: view(), sessionId: "test", busy: false, selected: "",
    select: name => { p.selected = name; ui.rerender(scene()); },
    act: vi.fn((op, data) => { run(op, data); update(); }),
    enter: vi.fn((venue, room, zone) => {
      if (venue === "inn") { run("enter", { venue, room, zone }); update(); }
    }),
    submit: vi.fn(), talk: vi.fn(), avatars: {},
    wallet: ext.economy.wallet,
  };
  function scene() {
    return <><InnStage {...p} /><InnCast {...p} /></>;
  }
  const ui = render(scene());
  function update() {
    p.wallet = ext.economy.wallet;
    p.x = view();
    ui.rerender(scene());
  }
  return { p, view, ui, sheets, update, render: () => ui.rerender(scene()) };
}

const click = (name: RegExp) => fireEvent.click(screen.getByRole("button", { name }));

describe("栖云酒楼入景", () => {
  it("按座次选人，名帖带真年龄和背景，请茶入账、留门、同日不重复扣款", () => {
    const { p, ui, view } = inn("lobby");
    const guest = p.x.tavern!.cards.find(c => c.room)!;
    expect(ui.container.querySelectorAll(".iv-seat")).toHaveLength(p.x.tavern!.cards.length);
    expect(ui.container.querySelector(".iv-cast-aside")).toBeNull();
    click(new RegExp("选中" + guest.name));
    expect(ui.container.querySelector(".iv-seat[aria-pressed=true]")?.textContent).toContain(guest.age + "岁");
    const show = vi.fn();
    window.addEventListener(OPEN_CHARACTER_CARD_EVENT, show, { once: true });
    click(new RegExp("查看" + guest.name + "角色卡"));
    expect(show.mock.calls[0][0].detail.sheet).toMatchObject({ age: guest.age, background: guest.bio });
    click(/^请茶/);
    expect(p.wallet.amount).toBe(194);
    expect(view().tavern?.invitations).toContainEqual({ name: guest.name, room: guest.room });
    expect(screen.queryByRole("button", { name: /^请茶/ })).toBeNull();
    click(/^等到夜里赴约/);
    click(/^赴约/);
    expect(p.enter).toHaveBeenCalledWith("inn", guest.room);
    expect(view().entry.outside).toBe(true);
    click(/^应约入内/);
    expect(view().entry.outside).toBe(false);
    click(/^察看随身物/);
    expect(view().v.night.clues.some(note => note.startsWith(guest.name))).toBe(true);
    expect(screen.queryByRole("button", { name: /^察看随身物/ })).toBeNull();
    click(/^退回门外/);
    expect(view().entry.outside).toBe(true);
  });
  it("门外可读记事，次数用尽显示原因，租房后只留一处入睡入口", () => {
    const { p, render, view } = inn("bamboo", 3);
    p.x.watch.doorReason = "今日机会已尽";
    render();
    expect(screen.getByText(/今日机会已尽/)).toBeTruthy();
    expect(screen.getByRole("button", { name: /^潜入/ }).hasAttribute("disabled")).toBe(true);
    click(/^记事/);
    expect(screen.getByRole("button", { name: /下一时段/ })).toBeTruthy();
    click(/^回到.*门前/);
    click(/^租下/);
    expect(view().entry.paid).toBe(true);
    click(/^一觉到天亮/);
    expect(view().v.room).toBe("lobby");
    expect(view().clock.day).toBe(8);
  });
  it("柜房按真背包展示杂务，旧托管可选结款或退款，显示进度和跨店指路", () => {
    const { p, view } = inn("coffer", 1, {
      townBag: { 短货凭据: 1, 散票根: 1, 未开密匣: 1, 榫木匣: 1 },
      townVisit: { escrow: 20, job: "checked" },
    });
    expect(screen.getByText(/0\/6/)).toBeTruthy();
    for (const c of p.x.choices) {
      expect(screen.getByRole("button", { name: new RegExp(c.label) })).toBeTruthy();
    }
    for (const action of [/^凭短货单/, /^核销散票根/, /^交出密匣/, /^替柜房配押运/, /^凭验货单结款/]) click(action);
    expect(view().v.escrow).toBe(0);
    expect(p.wallet.amount).toBe(280);
    expect(screen.getByText(/4\/6/)).toBeTruthy();
    expect(view().roomItems).not.toContain("未开密匣");
    const link = p.x.site!.links.find(l => !l.shut)!;
    click(new RegExp(link.place + ".*" + link.item));
    expect(p.enter).toHaveBeenCalledWith(link.venue, link.room, link.zone);
  });
  it("夜里柜房歇业，记事可以回来，等开门后领票、核销并退还旧押金", () => {
    const { view, p } = inn("coffer", 5, { townVisit: { escrow: 20 } });
    expect(screen.queryByText(/领一摞/)).toBeNull();
    click(/^记事/);
    click(/^回到柜房/);
    click(/^等到开柜/);
    expect(view().closed).toBe(false);
    click(/^领一摞/);
    expect(view().roomItems).toContain("散票根");
    click(/^核销散票根/);
    click(/^退回托管/);
    expect(p.wallet.amount).toBe(229);
  });
  it("营业时的存取沿用原柜房，超额拒绝、存取完成后能查看新余额", () => {
    const { p, view } = inn("coffer");
    click(/^存入/);
    const amount = screen.getByTestId("coffer-amount");
    fireEvent.change(amount, { target: { value: "201" } });
    expect(screen.getByTestId("coffer-confirm").hasAttribute("disabled")).toBe(true);
    fireEvent.change(amount, { target: { value: "35" } });
    click(/^确认存入/);
    expect([p.wallet.amount, view().vault?.demand]).toEqual([165, 35]);
    click(/^取出/);
    fireEvent.change(screen.getByTestId("coffer-amount"), { target: { value: "16" } });
    click(/^确认取出/);
    expect([p.wallet.amount, view().vault?.demand]).toEqual([181, 19]);
  });
  it("酒单、醒酒、到店采买与自由输入分别走对应动作，切换人物不记行动", () => {
    const { p, view } = inn("");
    click(/^选中罗掌柜/);
    expect(p.act).not.toHaveBeenCalled();
    click(/^酒单/);
    click(/^桂花酿/);
    expect(view().tavern?.wine).toBe(1);
    click(/^醒酒汤/);
    expect(view().tavern?.wine).toBe(0);
    click(/^购夜行囊/);
    expect(view().entry.n.kit).toBe(1);
    expect(p.wallet.amount).toBe(182);
    fireEvent.change(screen.getByLabelText("现场行动"), { target: { value: "  问掌柜昨日旧事  " } });
    click(/^推演/);
    expect(p.submit).toHaveBeenCalledWith("问掌柜昨日旧事");
  });
  it("满座客人只列一次，资料不全显示年岁不详，头像加载失败回姓名", () => {
    const { p, ui, render } = inn("lobby");
    const table = p.x.tavern!.cards;
    const spare = table[0];
    while (table.length < 7) table.push({
      ...spare, name: "风客" + table.length, age: undefined, portrait: "/missing.webp",
    });
    render();
    expect(ui.container.querySelectorAll(".iv-seat")).toHaveLength(7);
    const seat = screen.getByRole("button", { name: /^选中风客6 · 年岁不详/ });
    fireEvent.error(seat.querySelector("img")!);
    expect(seat.querySelector(".iv-initial")?.textContent).toBe("风");
    fireEvent.click(seat);
    expect(screen.getByRole("button", { name: "查看风客6角色卡" })).toBeTruthy();
  });
  it("往来只在有可联动的城镇人物时显示，换席不跳回上一页", () => {
    const { p, ui, update, sheets } = inn("lobby");
    expect(screen.queryByRole("button", { name: /^往来/ })).toBeNull();
    for (const c of p.x.tavern!.cards) sheets[c.name] = { origin: "town-night", name: c.name, age: c.age, role: c.role };
    update();
    const [first, second] = p.x.city.rows;
    click(new RegExp("选中" + first.name));
    click(/^往来/);
    expect(ui.container.querySelector("[data-company-panel]")?.getAttribute("data-company-panel")).toBe(first.name);
    click(new RegExp("选中" + second.name));
    expect(ui.container.querySelector("[data-company-panel]")?.getAttribute("data-company-panel")).toBe(second.name);
    expect(p.act).not.toHaveBeenCalled();
  });
  it("已入库头像优先于酒楼旧图，玩家头像失败后退回固定肖像", () => {
    const { p, render } = inn("lobby");
    const portrait = () => screen.getByRole("button", { name: /^选中罗掌柜/ }).querySelector("img")!;
    expect(portrait().getAttribute("src")).toBe(fixedPortraitOf("罗掌柜"));
    p.avatars.罗掌柜 = "/player/luo.webp";
    render();
    expect(portrait().getAttribute("src")).toBe("/player/luo.webp");
    fireEvent.error(portrait());
    expect(portrait().getAttribute("src")).toBe(fixedPortraitOf("罗掌柜"));
  });
});
