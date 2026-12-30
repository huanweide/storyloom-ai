// @vitest-environment jsdom
import type { ComponentProps } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render } from "@testing-library/react";
import { ClosingBar } from "./ClosingBar";
import { requestCharacterCard } from "@/core/game/character-card-bus";

vi.mock("@/core/game/character-card-bus", () => ({ requestCharacterCard: vi.fn() }));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

function makeVisit(overrides: Partial<ComponentProps<typeof ClosingBar>["x"]> = {}) {
  return {
    venue: "brothel",
    place: "听雨楼 · 花厅",
    time: "第 5 日 · 晨",
    closed: true,
    people: ["九娘"],
    sleeping: [],
    clock: { day: 5, period: 0 },
    v: {
      venue: "brothel",
      room: "hall",
      zone: "",
      revision: 3,
      closingLog: [
        {
          venue: "brothel",
          host: "九娘",
          player: "阮白",
          playerWords: "我只要一成工资，求你收了我",
          reply: "先说清楚墨渊那边怎么交代。",
          outcome: "counter",
          mode: "negotiate",
          day: 5,
          period: 0,
        },
      ],
      jobs: [],
    },
    entry: { outside: true, gate: false, paid: false, occupants: [], guest: { name: "" } },
    watch: { ages: { 九娘: 36 } },
    residents: [],
    city: {
      rows: [{ name: "九娘", role: "楼主", portrait: "/portraits/jiuniang.webp", activity: "打烊" }],
    },
    ...overrides,
  } as unknown as ComponentProps<typeof ClosingBar>["x"];
}

describe("ClosingBar 赶人界面必须有真角色卡 + 记住对话 + 可赖着不走", () => {
  it("赶人者在场有卡时，显示真实角色卡、历史对话、赖着不走与交互按钮", () => {
    const act = vi.fn();
    const onInteract = vi.fn();
    const onFreePlay = vi.fn();
    const ui = render(
      <ClosingBar
        x={makeVisit()}
        act={act}
        busy={false}
        onInteract={onInteract}
        onFreePlay={onFreePlay}
      />,
    );
    const card = ui.getByRole("button", { name: /九娘/ });
    expect(card.textContent).toContain("36岁");
    expect(card.textContent).toContain("楼主");
    expect(ui.container.textContent).toContain("我只要一成工资，求你收了我");
    expect(ui.container.textContent).toContain("先说清楚墨渊那边怎么交代");

    fireEvent.click(card);
    expect(requestCharacterCard).toHaveBeenCalledWith("九娘", expect.objectContaining({ age: 36 }));

    fireEvent.click(ui.getByRole("button", { name: "交互" }));
    expect(onInteract).toHaveBeenCalledWith("九娘");

    fireEvent.click(ui.getByRole("button", { name: "自由推演" }));
    expect(onFreePlay).toHaveBeenCalled();

    fireEvent.click(ui.getByRole("button", { name: "赖着不走" }));
    expect(act).toHaveBeenCalledWith(
      "closing_negotiate",
      expect.objectContaining({ mode: "linger" }),
    );
  });

  it("没有真实在场角色卡时，绝不虚空编造掌柜/九娘说话，只提示无人应门", () => {
    const act = vi.fn();
    const ui = render(
      <ClosingBar
        x={makeVisit({
          people: [],
          city: { rows: [] } as any,
          residents: [],
          v: { venue: "brothel", room: "hall", zone: "", revision: 3, closingLog: [], jobs: [] } as any,
        })}
        act={act}
        busy={false}
      />,
    );
    expect(ui.container.textContent).toContain("无人应门");
    expect(ui.container.textContent).not.toContain("九娘");
    expect(ui.container.textContent).not.toContain("掌柜");
    expect(ui.queryByRole("button", { name: "赖着不走" })).toBeNull();
    fireEvent.click(ui.getByRole("button", { name: "起身离开" }));
    expect(act).toHaveBeenCalledWith("enter", { venue: "market", room: "" });
  });
});
