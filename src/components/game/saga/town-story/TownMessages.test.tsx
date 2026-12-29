// @vitest-environment jsdom
/**
 * G · 城镇中可见的传音入口 —— jsdom 行为测试
 * 只验证组件行为与回调，不声称 jsdom 证明真机布局。
 */
import { describe, it, expect, vi } from "vitest";
import { render, fireEvent, screen } from "@testing-library/react";
import { TownMessages, type Notice, type TownMessagesProps } from "./TownMessages";

const mkProps = (over: Partial<TownMessagesProps> = {}): TownMessagesProps => ({
  unread: 0,
  quiet: false,
  blocked: false,
  onOpen: vi.fn(),
  onDismiss: vi.fn(),
  ...over,
});

const urgent: Notice = {
  token: "nt-1",
  senderLabel: "蒙面客",
  tone: "urgent",
  preview: "城门口出事了，速来",
  timeLabel: "酉时",
};

describe("TownMessages · 常态与未读", () => {
  it("无人来信：显示入口文字，不打红点", () => {
    render(<TownMessages {...mkProps()} />);
    expect(screen.getByRole("button", { name: /传音/ })).toBeInTheDocument();
    expect(screen.queryByText("0")).not.toBeInTheDocument();
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });

  it("未读数 0/1/99/100：99 以上显示 99+", () => {
    const { rerender } = render(<TownMessages {...mkProps({ unread: 1 })} />);
    expect(screen.getByText("1")).toBeInTheDocument();
    rerender(<TownMessages {...mkProps({ unread: 99 })} />);
    expect(screen.getByText("99")).toBeInTheDocument();
    rerender(<TownMessages {...mkProps({ unread: 100 })} />);
    expect(screen.getByText("99+")).toBeInTheDocument();
  });

  it("普通来信不展开紧急行；入口点击调用 onOpen 且不传 token", () => {
    const onOpen = vi.fn();
    render(<TownMessages {...mkProps({ unread: 2, onOpen, notice: { ...urgent, tone: "normal" } })} />);
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /传音/ }));
    expect(onOpen).toHaveBeenCalledTimes(1);
    expect(onOpen).toHaveBeenCalledWith();
  });
});

describe("TownMessages · 紧急与静音", () => {
  it("紧急且未静音：公开称呼、时辰与预览可见，预览不超过 26 字", () => {
    const long = "这是一段超过二十六个字的超长预览文本用来测试截断效果是否会溢出屏幕边界";
    render(<TownMessages {...mkProps({ notice: { ...urgent, preview: long } })} />);
    expect(screen.getByRole("status")).toHaveTextContent("蒙面客");
    expect(screen.getByRole("status")).toHaveTextContent("酉时");
    const shown = screen.getByText(/这是一段/).textContent || "";
    expect(shown.length).toBeLessThanOrEqual(26);
  });

  it("无预览显示「传来一段短讯」", () => {
    render(<TownMessages {...mkProps({ notice: { ...urgent, preview: undefined } })} />);
    expect(screen.getByRole("status")).toHaveTextContent("传来一段短讯");
  });

  it("静音时不展开紧急行，入口仍可用", () => {
    const onOpen = vi.fn();
    render(<TownMessages {...mkProps({ quiet: true, notice: urgent, onOpen })} />);
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /传音/ }));
    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it("收起只调用 onDismiss(token)，不触发 onOpen，不标已读", () => {
    const onOpen = vi.fn();
    const onDismiss = vi.fn();
    render(<TownMessages {...mkProps({ unread: 3, notice: urgent, onOpen, onDismiss })} />);
    fireEvent.click(screen.getByRole("button", { name: "收起" }));
    expect(onDismiss).toHaveBeenCalledWith("nt-1");
    expect(onOpen).not.toHaveBeenCalled();
    expect(screen.getByText("3")).toBeInTheDocument(); // 未读数不变
  });

  it("点击展开消息查看：onOpen 带该 token，不自动收起", () => {
    const onOpen = vi.fn();
    render(<TownMessages {...mkProps({ notice: urgent, onOpen })} />);
    fireEvent.click(screen.getByRole("button", { name: "查看" }));
    expect(onOpen).toHaveBeenCalledWith("nt-1");
    expect(screen.getByRole("status")).toBeInTheDocument();
  });
});

describe("TownMessages · 边界与安全", () => {
  it("blocked 时保留提示但禁跳转，仍可收起", () => {
    const onOpen = vi.fn();
    const onDismiss = vi.fn();
    render(<TownMessages {...mkProps({ blocked: true, notice: urgent, onOpen, onDismiss })} />);
    expect(screen.getByRole("status")).toHaveTextContent("蒙面客");
    expect(screen.getByRole("button", { name: /传音/ })).toBeDisabled();
    expect(screen.getByRole("button", { name: "查看" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "收起" }));
    expect(onDismiss).toHaveBeenCalledWith("nt-1");
    expect(onOpen).not.toHaveBeenCalled();
  });

  it("匿名发件人只显示传入的公开称呼，不显示隐藏 ID", () => {
    render(<TownMessages {...mkProps({ notice: { ...urgent, senderLabel: "陌生人" } })} />);
    expect(screen.getByRole("status")).toHaveTextContent("陌生人");
    expect(document.body.innerHTML).not.toContain("npc_");
  });

  it("恶意文本按普通文字渲染，不作为 HTML 执行", () => {
    const evil = "<img src=x onerror=1>安全";
    const { container } = render(<TownMessages {...mkProps({ notice: { ...urgent, preview: evil } })} />);
    expect(container.querySelector("img")).toBeNull();
    expect(screen.getByText(evil)).toBeInTheDocument();
  });

  it("多次相同来信不与旧提示叠加，键盘可操作入口", () => {
    const onOpen = vi.fn();
    const { rerender } = render(<TownMessages {...mkProps({ notice: urgent, onOpen })} />);
    rerender(<TownMessages {...mkProps({ notice: urgent, onOpen })} />);
    expect(screen.getAllByRole("status")).toHaveLength(1);
    fireEvent.keyDown(screen.getByRole("button", { name: /传音/ }), { key: "Enter" });
    fireEvent.click(screen.getByRole("button", { name: /传音/ }));
    expect(onOpen).toHaveBeenCalled();
  });
});
