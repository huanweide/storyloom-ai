// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { existsSync } from "node:fs";
import { BROTHEL_ROOM_IDS } from "@/core/game/brothel";
import { cityHere, arrivals } from "@/core/game/city-life";
import { brothelSheetsSeed, emptyBrothelState } from "@/core/game/brothel";
import { worldStep, worldView } from "@/core/game/rain-world";
import type { RainState } from "@/core/game/rain-house";
import { visitState } from "@/core/game/town-visit";
import { rainArt, rainPeople, RainMenu, RainStage } from "./RainVenue";

const card = {
  name: "柳眠",
  avatarUrl: "",
  role: "红倌",
  isSelf: false,
  imprisoned: false,
  dead: false,
  axes: { affection: 14, trust: 19 },
};
const data = { actor: { stamina: 68 }, performers: [{ name: "柳眠", price: 60 }], rank: "清倌", member: true };
function props() {
  return {
    room: "chamber",
    light: "night",
    locked: false,
    people: rainPeople("chamber", [card], []),
    roster: { data, warning: "" },
    go: vi.fn(),
    talk: vi.fn(),
    launch: vi.fn(),
    draft: vi.fn(),
    observe: vi.fn(),
    select: vi.fn(),
    selected: "",
    inspect: { label: "留请柬", cost: 1, hint: "取得本地见闻", run: vi.fn() },
  };
}
// jsdom 无原生弹窗实现，浏览器焦点与遮罩另由 Edge 验证。
if (!HTMLDialogElement.prototype.showModal) {
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function () {
    this.open = false;
  };
}
afterEach(cleanup);
describe("听雨楼城镇场景", () => {
  it.each(["night", "day"])("%s 九区实景文件存在且各不相同", (light) => {
    const pics = BROTHEL_ROOM_IDS.map((id) => rainArt(id, light));
    expect(new Set(pics).size).toBe(9);
    for (const pic of pics) expect(existsSync("public" + pic), pic).toBe(true);
  });
  it("驻场人要有在场角色卡，排除本人、已睡、过世、囚禁和其他房间", () => {
    expect(rainPeople("chamber", [], [])).toEqual([]);
    for (const extra of [{ isSelf: true }, { dead: true }, { imprisoned: true }])
      expect(rainPeople("chamber", [{ ...card, ...extra }], [])).toEqual([]);
    expect(rainPeople("chamber", [card], ["柳眠"])).toEqual([]);
    expect(rainPeople("loft", [card], [])).toEqual([]);
  });
  it("按同一时辰分房，不重复出现，也不进私室", () => {
    const sheets = arrivals("book", 0, {}, "阿青");
    const names = Object.keys(sheets).slice(0, 3);
    expect(names.length).toBe(3);
    for (const name of names) sheets[name].cityPlan = { day: 3, place: "听雨楼", purpose: "听曲" };
    const here = (room: string, absent: string[] = []) =>
      cityHere(visitState({ venue: "brothel", room }), { day: 3, period: 2 }, sheets, "阿青", absent, false);
    const all = here("");
    expect(here("hall")).toEqual(expect.arrayContaining(names));
    expect(here("hall", [names[0]])).not.toContain(names[0]);
    const byRoom = BROTHEL_ROOM_IDS.flatMap((room) => here(room));
    expect(byRoom.sort()).toEqual(all.sort());
    expect(here("quiet")).toEqual([]);
    expect(here("bath")).toEqual([]);
    expect(here("room")).toEqual([]);
    expect(here("hall")).toEqual(here("hall"));
  });
  it("来意与在场卡联动，打开资料不触发交谈，交谈期间不重复放入口", () => {
    const p = props(),
      listener = vi.fn();
    const people = rainPeople(
      "chamber",
      [card],
      [],
      [{ name: "柳眠", signal: "有事找你", activity: "在门边等人" }],
    );
    window.addEventListener("storyloom:open-character-card", listener, { once: true });
    const ui = render(<RainMenu {...p} people={people} />);
    fireEvent.click(screen.getByRole("button", { name: "查看柳眠角色卡" }));
    expect(listener.mock.calls[0][0].detail.name).toBe("柳眠");
    expect(p.talk).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText("听听来意"));
    expect(p.talk).toHaveBeenCalledWith("柳眠");
    ui.rerender(<RainMenu {...p} people={people} meeting />);
    expect(screen.queryByText("听听来意")).toBeNull();
    expect(screen.getByText("在门边等人")).toBeVisible();
  });
  it("场景对话、推演和换房走不同入口", () => {
    const p = props();
    render(
      <>
        <RainStage {...p} />
        <RainMenu {...p} />
      </>,
    );
    fireEvent.click(screen.getByText("交谈"));
    expect(p.talk).toHaveBeenCalledWith("柳眠");
    fireEvent.click(screen.getByText("落座推演"));
    fireEvent.click(screen.getByRole("button", { name: /^推演/ }));
    expect(p.draft).toHaveBeenCalledWith(expect.stringContaining("听雨"));
    fireEvent.click(within(screen.getByRole("navigation", { name: "楼内去处" })).getByText("花阁"));
    expect(p.go).toHaveBeenCalledWith("loft");
    expect(p.launch).not.toHaveBeenCalled();
  });
  it("点席按接口价格预览，原城镇交互独立执行", () => {
    const p = props();
    render(<RainStage {...p} />);
    fireEvent.click(screen.getByText(/邀柳眠入席 · 60/));
    expect(p.launch).toHaveBeenCalledWith({ action: "book", name: "柳眠" });
    fireEvent.click(screen.getByText(/留请柬/));
    expect(p.inspect.run).toHaveBeenCalledOnce();
  });
  it.each([true, false])("清席或琴席听琴后邀入内房，谈心与问牌分开，回席不再收钱（清席 %s）", async only => {
    const p = props();
    const s: RainState = {
      session: "雨声", me: "阿青", round: 2,
      sheets: { ...brothelSheetsSeed(), 阿青: { name: "阿青", age: 27, gender: "女" } },
      ext: { brothel: { ...emptyBrothelState(), entered: true }, clock: { day: 3, period: 2 },
        townVisit: visitState({ venue: "brothel", room: "hall" }),
        economy: { wallet: { amount: 500, currency: "文" } } },
    };
    s.sheets.柳眠.artOnly = only;
    worldStep(s, { op: "hall_book", name: "柳眠", id: only ? "arts" : "open" });
    s.ext.townVisit.room = "chamber";
    const run = vi.fn(async (op: string, body = {}) =>
      worldStep(s, { op, ...body }, { consent: true, reply: "我也想家了。" }));
    const renderSeat = () => {
      const { seat, actor, live, performers, balance, currency, moves, member, rank } = worldView(s);
      const scene = { seat: seat ?? undefined, actor, live, performers, balance, currency, moves, member, rank };
      return <RainStage {...p} roster={{ warning: "", data: scene, qinglouAct: run }} />;
    };
    const ui = render(renderSeat());
    const click = async (name: string | RegExp) => {
      const button = screen.getByRole("button", { name });
      fireEvent.click(button);
      await waitFor(() => expect(button.closest("fieldset")).toBeEnabled());
      ui.rerender(renderSeat());
    };
    expect(screen.queryByText("邀入内房")).toBeNull();
    await click(/听曲 · 雨过西窗/);
    expect(screen.queryByRole("button", { name: "邀约" })).toBeNull();
    expect(screen.queryByTestId("rain-go-perform")).toBeNull();
    expect(screen.queryByText("表明心意")).toBeNull();
    await click("邀入内房");
    expect(screen.getByText("雅间 · 内房")).toBeVisible();
    expect(screen.queryByText("问花牌")).toBeNull();
    expect(screen.queryByText("表明心意")).toBeNull();
    fireEvent.change(screen.getByLabelText("内房私语"), { target: { value: "我想念故乡的花。" } });
    await click("说给对方");
    expect(run).toHaveBeenCalledWith("talk", { name: "柳眠", text: "我想念故乡的花。" });
    expect(screen.getByText("问花牌")).toBeVisible();
    expect(screen.getByText("表明心意")).toBeVisible();
    expect(screen.queryByTestId("rain-private")).toBeNull();
    if (only) {
      await click("表明心意");
      expect(screen.getByTestId("rain-private")).toBeVisible();
      await click(/轻抚/);
      expect(worldView(s).seat?.gesture).toBe("touch");
      await click(/停下 · 回到交谈/);
    } else {
      await click("回席");
    }
    expect(screen.getByText("临窗雅间")).toBeVisible();
    expect(worldView(s).balance).toBe(440);
  });
  it("花厅原地选人不扣钱，清席付费后再转场，游客看不到迎客", async () => {
    const p = props(),
      action = vi.fn(async () => "ok");
    const signed = {
      ...data,
      member: true,
      balance: 500,
      live: {
        key: "1/1",
        lastTable: null,
        appointment: null,
        heardWorks: [],
        duty: "",
        toasted: false,
        wine: false,
        ticket: "",
        stage: "柳眠",
        guests: [],
        tips: {},
        messages: {},
        buzz: [],
        unsent: [],
        favors: 0,
        ledger: [],
      },
      performers: [
        { name: "柳眠", price: 60, art: "琴", work: "雨过西窗" },
        { name: "白蘅", price: 180, art: "琴", work: "隔帘听雨" },
      ],
    };
    const ui = render(
      <RainStage {...p} room="hall" roster={{ warning: "", data: signed, qinglouAct: action }} />,
    );
    fireEvent.click(screen.getByRole("button", { name: "选中白蘅" }));
    expect(action).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText("清席赏艺 · 180"));
    await waitFor(() => expect(p.go).toHaveBeenCalledWith("chamber"));
    expect(action).toHaveBeenCalledWith("hall_book", { id: "arts", name: "白蘅" });
    expect(p.launch).not.toHaveBeenCalled();
    ui.rerender(<RainStage {...p} room="hall" roster={{ warning: "", data: { ...signed, member: false } }} />);
    fireEvent.click(screen.getByText("投帖问契"));
    expect(screen.getByText("签活契 · 领牌")).toBeVisible();
    expect(screen.queryByText(/今日迎客/)).toBeNull();
    expect(screen.queryByRole("dialog")).toBeNull();
  });
  it("废按钮已清：同一件事不再有第二个入口", () => {
    const p = props();
    for (const room of ["hall", "chamber", "loft", "bath", "ledger", "quiet"]) {
      const ui = render(<RainStage {...p} room={room} />);
      for (const dead of [
        "楼内总览",
        "借景推演",
        "屏风私语",
        "隔帘续曲",
        "对镜推演",
        "静思推演",
        "查看分成明细",
      ]) {
        expect(screen.queryByText(dead)).toBeNull();
      }
      ui.unmount();
    }
  });
  it("歇息显示真实可得体力，不写死的 40", () => {
    const p = props();
    render(
      <RainStage {...p} room="room" roster={{ warning: "", data: { ...data, actor: { stamina: 82 } } }} />,
    );
    expect(screen.getByText(/实得 \+18/)).toBeVisible();
    expect(screen.getByRole("heading", { name: /82/ })).toHaveTextContent("100");
  });
  it("未散席优先显示续席，移动中禁用", () => {
    const p = props();
    render(<RainStage {...p} locked roster={{ warning: "", data: { ...data, seat: { name: "访客" } } }} />);
    const resume = screen.getByText(/续席 · 访客/);
    expect(resume).toBeDisabled();
    fireEvent.click(resume);
    expect(p.launch).not.toHaveBeenCalled();
  });

  it("右栏只呈现在场角色，支持随行者，空房无远处名单也无经营按钮", () => {
    const p = props();
    const here = rainPeople("chamber", [card, { ...card, name: "游人", role: "行商" }], []);
    const talk = vi.fn();
    const ui = render(<RainMenu {...p} people={here} talk={talk} />);
    expect(screen.getAllByRole("article")).toHaveLength(2);
    expect(screen.queryByText("挂牌接客")).toBeNull();
    fireEvent.click(screen.getAllByText("交谈")[1]);
    expect(talk).toHaveBeenCalledWith("游人");
    ui.rerender(<RainMenu {...p} people={[]} />);
    expect(screen.queryAllByRole("article")).toHaveLength(0);
    expect(screen.queryByText("柳眠")).toBeNull();
  });
  it("选座影响推演内容，切换房间不保留前一间的状态", () => {
    const p = { ...props(), submit: vi.fn() },
      ui = render(<RainStage {...p} />);
    fireEvent.click(screen.getByText("藏月"));
    fireEvent.click(screen.getByText("落座推演"));
    expect(p.submit).toHaveBeenCalledWith(expect.stringContaining("藏月"));
    ui.rerender(<RainStage {...p} room="yard" />);
    fireEvent.click(screen.getByText(/换一盏茶/));
    expect(screen.getByText(/应对得体/)).toBeVisible();
    fireEvent.click(screen.getByText(/下一题/));
    expect(screen.getByText(/问能不能学/)).toBeVisible();
    ui.rerender(<RainStage {...p} />);
    expect(screen.getByText(/择座叙话/)).toHaveTextContent("听雨");
  });
  it("账房切换花榜，账额来自当前存档", () => {
    const p = props();
    render(
      <RainStage
        {...p}
        room="ledger"
        roster={{ warning: "", data: { ...data, earnings: 98, board: [{ name: "白蘅", score: 137 }] } }}
      />,
    );
    expect(screen.getByText(/累计实收/)).toHaveTextContent("98");
    fireEvent.click(screen.getByText("花榜"));
    expect(screen.getByText("137 分")).toBeVisible();
  });
});
