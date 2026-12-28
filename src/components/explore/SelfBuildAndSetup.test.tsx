// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { SelfBuildModal } from "./SelfBuildModal";
import { NovelSetupModal } from "./NovelSetupModal";
import { DEFAULT_BUILD_CONFIG, type AdoptedItem } from "@/core/explore/types";

describe("SelfBuildModal - 连续多次注入不锁死", () => {
  it("连续两次直接注入均能正常提交且每次保留所选层级", async () => {
    const onAddItems = vi.fn().mockResolvedValue(undefined);
    const onClose = vi.fn();

    const { rerender } = render(
      <SelfBuildModal
        open
        initialMode="inject"
        currentStep="worldview"
        hasProject={false}
        onClose={onClose}
        onAddItems={onAddItems}
      />,
    );

    fireEvent.change(screen.getByLabelText("自我构筑设定内容"), {
      target: { value: "第一条铁律：夜里不可点灯。" },
    });
    fireEvent.click(screen.getByRole("button", { name: /层 0/ }));
    fireEvent.click(screen.getByRole("button", { name: /直接注入到第 0 层/ }));

    await waitFor(() => expect(onAddItems).toHaveBeenCalledTimes(1));
    expect(onAddItems.mock.calls[0]![0]![0].depth).toBe(0);
    expect(onAddItems.mock.calls[0]![0]![0].injectMode).toBe("direct");

    rerender(
      <SelfBuildModal
        open={false}
        initialMode="inject"
        currentStep="worldview"
        hasProject={false}
        onClose={onClose}
        onAddItems={onAddItems}
      />,
    );
    rerender(
      <SelfBuildModal
        open
        initialMode="inject"
        currentStep="worldview"
        hasProject={false}
        onClose={onClose}
        onAddItems={onAddItems}
      />,
    );

    fireEvent.change(screen.getByLabelText("自我构筑设定内容"), {
      target: { value: "第二条铁律：过河必留渡钱。" },
    });
    fireEvent.click(screen.getByRole("button", { name: /层 2/ }));
    fireEvent.click(screen.getByRole("button", { name: /直接注入到第 2 层/ }));

    await waitFor(() => expect(onAddItems).toHaveBeenCalledTimes(2));
    expect(onAddItems.mock.calls[1]![0]![0].depth).toBe(2);
    expect(onAddItems.mock.calls[1]![0]![0].content).toContain("过河必留渡钱");
  });
});

describe("NovelSetupModal - 主角卡严格门槛与一键构筑双路径", () => {
  const existing: AdoptedItem[] = [
    {
      id: "c_lin",
      step: "free_talk",
      title: "林仙儿",
      name: "林仙儿",
      kind: "character",
      content: "江湖第一美人，心思极深。",
      timestamp: 1,
    },
  ];

  it("创建前未明确主角名时拦住直接创建，提示可一键构筑", () => {
    const onConfirm = vi.fn();
    render(
      <NovelSetupModal
        open
        reason="create"
        config={DEFAULT_BUILD_CONFIG}
        existingItems={existing}
        onClose={vi.fn()}
        onConfirm={onConfirm}
        onOneClickBuild={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "按此设定创建" }));
    expect(onConfirm).not.toHaveBeenCalled();
    expect(screen.getByText(/请先明确主角名字/)).toBeTruthy();
  });

  it("支持直接点选已注入设定（如林仙儿）作为主角并提交", () => {
    const onConfirm = vi.fn();
    render(
      <NovelSetupModal
        open
        reason="create"
        config={DEFAULT_BUILD_CONFIG}
        existingItems={existing}
        onClose={vi.fn()}
        onConfirm={onConfirm}
        onOneClickBuild={vi.fn()}
      />,
    );

    fireEvent.change(screen.getByLabelText(/小说名字/), { target: { value: "多情剑客" } });
    fireEvent.click(screen.getByRole("button", { name: "角色·林仙儿" }));
    fireEvent.click(screen.getByRole("button", { name: "确认并创建项目" }));

    expect(onConfirm).toHaveBeenCalledTimes(1);
    const payload = onConfirm.mock.calls[0]![0];
    expect(payload.config.novelName).toBe("多情剑客");
    expect(payload.config.protagonistName).toBe("林仙儿");
    expect(payload.selectedProtagonistItemId).toBe("c_lin");
  });

  it("第二个按钮「一键构筑全部设定」携带提示词回调给待确认流", () => {
    const onOneClickBuild = vi.fn();
    render(
      <NovelSetupModal
        open
        reason="create"
        config={DEFAULT_BUILD_CONFIG}
        existingItems={existing}
        onClose={vi.fn()}
        onConfirm={vi.fn()}
        onOneClickBuild={onOneClickBuild}
      />,
    );

    fireEvent.change(screen.getByLabelText(/小说背景与世界观/), { target: { value: "限知拼图江湖。" } });
    fireEvent.change(screen.getByLabelText("一键构筑提示词"), { target: { value: "主角设为阿飞，补齐三个地点" } });
    fireEvent.click(screen.getByRole("button", { name: "一键构筑全部设定" }));

    expect(onOneClickBuild).toHaveBeenCalledTimes(1);
    expect(onOneClickBuild.mock.calls[0]![1]).toBe("限知拼图江湖。");
    expect(onOneClickBuild.mock.calls[0]![2]).toBe("主角设为阿飞，补齐三个地点");
  });
});
