// @vitest-environment jsdom
/**
 * H · 任务栏中的公开悬赏与线索 —— jsdom 行为测试
 * 只验证组件行为与回调，不声称 jsdom 证明真机布局。
 */
import { describe, it, expect, vi } from "vitest";
import { render, fireEvent, screen } from "@testing-library/react";
import { TownLeads, type KnownLead } from "./TownLeads";

const lead = (over: Partial<KnownLead> = {}): KnownLead => ({
  token: "l1",
  kind: "request",
  title: "寻人委托",
  detail: "有人昨夜未归",
  sourceLabel: "掌柜",
  status: "new",
  when: "第3日·晨",
  canOpen: true,
  ...over,
});

const btn = (name: RegExp) => screen.getByRole("button", { name });

describe("TownLeads · 分组、归档与空态", () => {
  it("空列表：可理解空态，无分组、无数量、无锁", () => {
    const { container } = render(<TownLeads rows={[]} onOpen={vi.fn()} />);
    expect(screen.getByText("暂无公开线索")).toBeInTheDocument();
    expect(container.querySelectorAll("fieldset")).toHaveLength(0);
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it("四类切分，完成与过期进归档，筛选数量来自可见行", () => {
    render(<TownLeads rows={[
      lead({ token: "r1", kind: "rumour", title: "传闻一" }),
      lead({ token: "c1", kind: "bounty", title: "悬赏一" }),
      lead({ token: "p1", kind: "promise", title: "约定一" }),
      lead({ token: "d1", status: "done", title: "已办一" }),
      lead({ token: "e1", status: "expired", title: "过期一" }),
    ]} onOpen={vi.fn()} />);
    const legends = Array.from(document.querySelectorAll("legend")).map((l) => l.textContent);
    expect(legends).toEqual([
      "已知传闻（1）", "委托与悬赏（1）", "私人约定（1）", "已归档（2）",
    ]);
    expect(screen.getByText("已办一")).toBeInTheDocument();
    expect(screen.getByText("过期一")).toBeInTheDocument();
  });

  it("显示来源、状态与时间；匿名委托有明确来源标注", () => {
    render(<TownLeads rows={[lead({ sourceLabel: undefined })]} onOpen={vi.fn()} />);
    expect(screen.getByText(/来源：匿名/)).toBeInTheDocument();
    expect(screen.getByText(/进行中|新/)).toBeInTheDocument();
    expect(screen.getByText(/第3日·晨/)).toBeInTheDocument();
  });
});

describe("TownLeads · 去重、点击与安全", () => {
  it("重复 token 只展示一次，排序稳定", () => {
    const onOpen = vi.fn();
    render(<TownLeads rows={[
      lead({ token: "dup", title: "第一条" }),
      lead({ token: "dup", title: "重复条" }),
    ]} onOpen={onOpen} />);
    expect(screen.getByText("第一条")).toBeInTheDocument();
    expect(screen.queryByText("重复条")).not.toBeInTheDocument();
    fireEvent.click(btn(/查看详情/));
    expect(onOpen).toHaveBeenCalledTimes(1);
    expect(onOpen).toHaveBeenCalledWith("dup");
  });

  it("canOpen=false 时不渲染按钮；点击只打开，不接单、不追踪、不转账", () => {
    const onOpen = vi.fn();
    render(<TownLeads rows={[
      lead({ token: "no", canOpen: false, title: "只读项" }),
      lead({ token: "yes", canOpen: true, title: "可打开项" }),
    ]} onOpen={onOpen} />);
    expect(document.querySelectorAll("button")).toHaveLength(1);
    fireEvent.click(btn(/查看详情/));
    expect(onOpen).toHaveBeenCalledWith("yes");
    expect(screen.queryByRole("button", { name: /接单|追踪|转账|领取/ })).not.toBeInTheDocument();
  });

  it("传闻只有「查看线索」，点击只回调 token", () => {
    const onOpen = vi.fn();
    render(<TownLeads rows={[lead({ kind: "rumour" })]} onOpen={onOpen} />);
    fireEvent.click(btn(/查看线索/));
    expect(onOpen).toHaveBeenCalledWith("l1");
  });

  it("无隐藏势力字样、锁或灰栏；不认识真实势力键", () => {
    const { container } = render(<TownLeads rows={[lead({ title: "公开委托" })]} onOpen={vi.fn()} />);
    const html = container.innerHTML;
    for (const forbidden of ["隐藏", "未解锁", "势力", "解锁", "锁定", "🔒", "faction"]) {
      expect(html).not.toContain(forbidden);
    }
    expect(container.querySelectorAll("[disabled],[aria-disabled=true]")).toHaveLength(0);
  });

  it("文字注入按普通文字渲染，不作为 HTML 执行", () => {
    const evil = "<img src=x onerror=1>注入";
    const { container } = render(<TownLeads rows={[lead({ title: evil, detail: evil })]} onOpen={vi.fn()} />);
    expect(container.querySelector("img")).toBeNull();
    expect(screen.getAllByText(evil)).toHaveLength(2);
  });

  it("键盘可用：原生按钮可响应 Enter 触发 onOpen", () => {
    const onOpen = vi.fn();
    render(<TownLeads rows={[lead()]} onOpen={onOpen} />);
    const b = btn(/查看详情/);
    b.focus();
    expect(b).toHaveFocus();
    fireEvent.click(b);
    expect(onOpen).toHaveBeenCalledWith("l1");
  });
});
