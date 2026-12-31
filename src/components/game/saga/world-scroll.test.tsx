// @vitest-environment jsdom
import { describe, it, expect } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { WorldScroll, type ScrollWorld } from "./WorldScroll";
import type { RawTurn } from "@/core/game/world-simulation";

/**
 * 世界沙盘 · 江山卷 的守卫（2026-12-31）。
 *
 * 钉死的不变量：
 *  1. 纯投影：组件不 fetch（本测试无网络桩也必须全绿）；
 *  2. 雾 = awareness 字段：unknown 只显「雾」轮廓不显内容，显影事件可点开详情；
 *  3. 朱线数量 = pending.consequences，真实不编造；
 *  4. 时间说法只罗列引擎原话（timeLine），不做推算；
 *  5. 空态不装作有水声。
 */

const world: ScrollWorld = {
  tick: 4,
  every: 3,
  events: [
    {
      id: "e1", tick: 2, round: 2, scope: "local", place: "白水渡",
      text: "漕帮换了当家人，码头规矩要改。", importance: "major",
      awareness: "present", source: "tick",
    },
    {
      id: "e2", tick: 3, round: 5, scope: "faction", place: "北岭",
      text: "北教坛口立起，香客翻倍。", importance: "major",
      awareness: "unknown", source: "tick",
    },
  ],
  totals: { all: 2, major: 2 },
  here: [{ path: "place.mood", value: "渡口人少，风里带腥" }],
  facts: "",
  pending: { intents: 1, consequences: 3 },
};

const turns: RawTurn[] = [
  { round: 2, playerAction: "查看码头", narrative: "……", timeLine: "第三日 · 黄昏" },
  { round: 5, playerAction: "赶路", narrative: "……", timeLine: "第七日 · 晨" },
];

describe("世界沙盘 · 江山卷", () => {
  it("事件落河：显影事件带地名标签，unknown 只显雾不显内容", () => {
    render(<WorldScroll world={world} turns={turns} currentRound={5} place="白水渡" />);
    // 显影：place 标签可读
    expect(screen.getByText("白水渡")).toBeTruthy();
    // 雾罩：画卷上只有「雾」，北岭与正文一个字都不出现
    expect(screen.getByText("雾")).toBeTruthy();
    expect(screen.queryByText("北岭")).toBeNull();
    expect(screen.queryByText(/香客翻倍/)).toBeNull();
  });

  it("点显影事件展开详情（四维齐全），点雾罩不出详情", () => {
    render(<WorldScroll world={world} turns={turns} currentRound={5} place="白水渡" />);
    // 显影事件：点击 e1 的漩涡组（地名标签所在 g）
    fireEvent.click(screen.getByText("白水渡").closest("g")!);
    expect(screen.getByText(/漕帮换了当家人/)).toBeTruthy();
    expect(screen.getByText("在场亲历")).toBeTruthy();
    expect(screen.getByText("第 2 轮起")).toBeTruthy();
    // 雾罩事件：点击不出详情（主角不知情，作者窗也只给轮廓）
    fireEvent.click(screen.getByText("雾").closest("g")!);
    expect(screen.queryByText(/香客翻倍/)).toBeNull();
  });

  it("朱线数量与种因文案真实反映 pending，不编造", () => {
    render(<WorldScroll world={world} turns={turns} currentRound={5} place="白水渡" />);
    expect(screen.getByText(/已种 3 条因/)).toBeTruthy();
  });

  it("时间说法罗列引擎原话，当前轮高亮且带船位说明", () => {
    render(<WorldScroll world={world} turns={turns} currentRound={5} place="白水渡" />);
    expect(screen.getByText("第三日 · 黄昏")).toBeTruthy();
    expect(screen.getByText("第七日 · 晨")).toBeTruthy();
    expect(screen.getByText(/你 · 白水渡/)).toBeTruthy();
  });

  it("此处现状原样投影", () => {
    render(<WorldScroll world={world} turns={turns} currentRound={5} place="白水渡" />);
    expect(screen.getByText(/渡口人少，风里带腥/)).toBeTruthy();
  });

  it("没有数据时是空态，不装作有水声", () => {
    render(<WorldScroll world={null} turns={[]} currentRound={0} place="" />);
    expect(screen.getByText(/河还没有水声/)).toBeTruthy();
    expect(screen.queryByText(/已种/)).toBeNull();
  });

  it("提供台账出口（可切回一列文字）", () => {
    let opened = false;
    render(
      <WorldScroll
        world={world}
        turns={turns}
        currentRound={5}
        place="白水渡"
        onOpenLedger={() => { opened = true; }}
      />,
    );
    fireEvent.click(screen.getByText("台账"));
    expect(opened).toBe(true);
  });
});
