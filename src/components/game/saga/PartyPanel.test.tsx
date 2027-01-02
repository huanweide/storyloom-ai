// @vitest-environment jsdom
import { describe, it, expect, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { PartyPanel } from "./PartyPanel";

/**
 * 「队伍 / 阵营」面板守卫（2027-01-02）。
 *
 * 钉死的不变量：
 *  1. 内联「此地人物」的真源（presentNames + 人名闸门 − 玩家自己），按 relations.level 分三阵营；
 *  2. 空态诚实：「此刻身边没人」，不拿全部角色卡顶替；
 *  3. 同行者带亲疏读数与来历；点名字开角色卡、点「交谈」定向开聊，回调带准确人名；
 *  4. 禁用态按钮全部不可点，且说明原因；全程称「玩家/你」，无「用户」字样。
 */

const base = {
  sagaId: "s1",
  presentNames: ["丁", "甲", "丙", "乙", "老黄"],
  relations: {
    丁: { level: 30, reason: "结义兄弟" },
    甲: { level: 12, reason: "一同闯过镖局" },
    丙: { level: 4, reason: "有过一面" },
    乙: { level: -25, reason: "夺印之仇" },
  },
  playAsName: "陆公子",
};

describe("PartyPanel · 队伍 / 阵营", () => {
  it("空在场 → 诚实空态，不渲染成员按钮", () => {
    const { container } = render(
      <PartyPanel sagaId="s1" presentNames={[]} onOpenSheet={vi.fn()} onChat={vi.fn()} />
    );
    expect(screen.getByText(/此刻身边没人/)).toBeTruthy();
    expect(container.querySelectorAll("button").length).toBe(0);
  });

  it("按亲疏分「同行者 / 立场未明 / 对立」，同行者带亲疏读数与来历", () => {
    render(<PartyPanel {...base} onOpenSheet={vi.fn()} onChat={vi.fn()} />);
    expect(screen.getByText(/队伍/)).toBeTruthy();
    expect(screen.getByText("同行者")).toBeTruthy();
    expect(screen.getByText("立场未明")).toBeTruthy();
    expect(screen.getByText("对立")).toBeTruthy();
    expect(screen.getByText(/结义兄弟/)).toBeTruthy();
    expect(screen.getByText(/亲 30/)).toBeTruthy();
    expect(screen.getByText(/疏 25/)).toBeTruthy();
  });

  it("排除玩家自己；点名字开角色卡，点「搭话」先出 ?/! 由头卡，就此搭话才带起手问句进往来", () => {
    const onOpenSheet = vi.fn();
    const onChat = vi.fn();
    const { container } = render(<PartyPanel {...base} onOpenSheet={onOpenSheet} onChat={onChat} />);
    expect(screen.queryByText("陆公子")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "打开 丁 的角色卡" }));
    expect(onOpenSheet).toHaveBeenCalledWith("丁");

    fireEvent.click(screen.getByRole("button", { name: "找 丁 搭话" }));
    // 不直接表态、不直接进往来：先揭一张由头卡
    expect(onChat).not.toHaveBeenCalled();
    expect(container.querySelector(".zm-market-sigil")?.textContent).toMatch(/^[?!]$/);
    expect(container.textContent).not.toMatch(/确定组队|我要组队/);

    fireEvent.click(screen.getByRole("button", { name: /就此搭话/ }));
    expect(onChat).toHaveBeenCalledWith("丁", expect.stringMatching(/[？?]$/));
  });

  it("「换个由头」原地换开头，不进往来也不烧回合", () => {
    const onChat = vi.fn();
    const { container } = render(<PartyPanel {...base} onOpenSheet={vi.fn()} onChat={onChat} />);
    fireEvent.click(screen.getByRole("button", { name: "找 丁 搭话" }));
    const before = container.querySelector(".zm-market-line")?.textContent;
    let after = before;
    for (let i = 0; i < 5 && after === before; i++) {
      fireEvent.click(screen.getByRole("button", { name: /换个由头/ }));
      after = container.querySelector(".zm-market-line")?.textContent;
    }
    expect(after).not.toBe(before);
    expect(onChat).not.toHaveBeenCalled();
  });

  it("禁用态：所有按钮不可点，并说明原因", () => {
    render(<PartyPanel {...base} disabled onOpenSheet={vi.fn()} onChat={vi.fn()} />);
    expect(screen.getByText(/暂不可交互/)).toBeTruthy();
    for (const b of screen.getAllByRole("button")) {
      expect((b as HTMLButtonElement).disabled).toBe(true);
    }
  });

  it("界面文案无「用户」字样", () => {
    const { container } = render(<PartyPanel {...base} onOpenSheet={vi.fn()} onChat={vi.fn()} />);
    expect(container.textContent).not.toContain("用户");
  });
});

describe("PartyPanel · 井喷式由头与搭话态（2027-01-02 二轮）", () => {
  it("点「搭话」涌出一簇 ?/! 由头签（≥2 张），该行标为搭话中", () => {
    const { container } = render(<PartyPanel {...base} onOpenSheet={vi.fn()} onChat={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "找 丁 搭话" }));
    const sparks = container.querySelectorAll(".zm-market-burst .zm-market-spark");
    expect(sparks.length).toBeGreaterThanOrEqual(2);
    expect(container.querySelector("li.is-talking")?.textContent).toContain("丁");
    expect(container.querySelectorAll(".zm-market-sigil").length).toBe(1);
  });
});
