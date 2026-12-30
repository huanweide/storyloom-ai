// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { SceneCastRail } from "./SceneCastRail";
import { queryNpcDetachState } from "@/core/game/npc-schedule";
import * as cardBus from "@/core/game/character-card-bus";

afterEach(cleanup);

describe("SceneCastRail 统一右侧可收起在场人物侧栏", () => {
  it("默认收起，展开后显示角色卡、不放看卡按钮、点头像触发角色卡总线", () => {
    const spy = vi.spyOn(cardBus, "requestCharacterCard").mockImplementation(() => {});
    const onTalk = vi.fn();
    const onInteract = vi.fn();

    render(
      <SceneCastRail
        cast={[{ name: "白蘅", role: "花魁", age: 20, gender: "女", src: "/portraits/ancient/baiheng.webp" }]}
        onTalk={onTalk}
        onInteract={onInteract}
      />,
    );

    // 默认收起
    expect(screen.queryByTestId("scene-cast-rail")).toBeNull();
    const tab = screen.getByTestId("scene-cast-rail-tab");
    expect(tab.textContent).toContain("1");

    // 展开
    fireEvent.click(tab);
    const rail = screen.getByTestId("scene-cast-rail");
    expect(rail).toBeTruthy();
    expect(rail.textContent).toContain("白蘅");
    expect(rail.textContent).not.toContain("看卡");
    expect(screen.getByRole("button", { name: "交谈" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "交互" })).toBeTruthy();

    // 点头像触发角色卡总线
    fireEvent.click(screen.getByRole("button", { name: "白蘅" }));
    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy.mock.calls[0][0]).toBe("白蘅");

    // 常规态交互
    fireEvent.click(screen.getByRole("button", { name: "交谈" }));
    expect(onTalk).toHaveBeenCalledWith("白蘅");
    fireEvent.click(screen.getByRole("button", { name: "交互" }));
    expect(onInteract).toHaveBeenCalledWith("白蘅");
    spy.mockRestore();
  });

  it("解离态锁死常规私交，仅开放场景合规操作与打断入口", () => {
    const onCompliant = vi.fn();
    const onInterrupt = vi.fn();
    const detach = queryNpcDetachState({
      name: "裴肃",
      scene: "court",
      clock: { day: 1, period: 1, clockVersion: 2 },
      trial: { status: "hearing", judge: "裴肃", plaintiff: "陆青", defendant: "桑行", witnesses: [] },
    });

    render(
      <SceneCastRail
        defaultOpen
        label="在堂"
        cast={[{ name: "裴肃", role: "主审", age: 52, gender: "男", schedule: detach }]}
        onCompliantAction={onCompliant}
        onInterrupt={onInterrupt}
      />,
    );

    expect(screen.getByTestId("npc-detach-裴肃").textContent).toBe("开庭");
    expect(screen.queryByRole("button", { name: "交谈" })).toBeNull();
    expect(screen.queryByRole("button", { name: "交互" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "旁听" }));
    expect(onCompliant).toHaveBeenCalledWith("裴肃", { id: "listen", label: "旁听" });
    fireEvent.click(screen.getByRole("button", { name: "打断" }));
    expect(onInterrupt).toHaveBeenCalledWith("裴肃");

    // 缺失头像自动兜底到成人男性古风剪影
    const img = screen.getByRole("img", { name: "裴肃" }) as HTMLImageElement;
    expect(img.getAttribute("src")).toBe("/portraits/silhouettes/adult-male.svg");
  });
});
