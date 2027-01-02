// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { TownResidents } from "./TownResidents";
import type { Street } from "@/core/game/town-residents";

afterEach(cleanup);

function street(over: Record<string, unknown> = {}): Street {
  return {
    spot: 0,
    now: 1,
    charm: 40,
    xp: 0,
    rank: "生手",
    goal: null,
    guest: null,
    state: {
      partners: [],
      done: [],
      news: "",
      xp: {},
      job: null,
      stop: 0,
    } as unknown as Street["state"],
    locals: [
      {
        name: "贺如霜",
        role: "游医",
        realm: "筑基",
        kind: "invite",
        offer: "邀你去周伯杀抛茶害回路，按期交货你分十二",
        cue: "似有话要说，来意未明",
        index: 1,
        joined: false,
        weak: false,
        detail: "",
        xp: 0,
        activity: "街边摆摊",
        ...over,
      } as unknown as Street["locals"][number],
    ],
  };
}

const baseProps = () => ({
  busy: false,
  act: vi.fn(),
  open: vi.fn(),
  talk: vi.fn(),
  enter: vi.fn(),
});

describe("TownResidents · 陌生人不下达邀请，先交谈再谈事", () => {
  it("未结识时只给「交谈」，不暴露邀约文案与一起去/尝试抢夺", () => {
    const props = baseProps();
    render(
      <TownResidents
        {...props}
        street={street()}
        people={[{ name: "贺如霜", portrait: "" }]}
      />,
    );
    expect(screen.getByRole("button", { name: "交谈" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "一起去" })).toBeNull();
    expect(screen.queryByRole("button", { name: "尝试抢夺" })).toBeNull();
    expect(screen.queryByText(/邀你去/)).toBeNull();
    expect(screen.queryByText(/按期交货/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "交谈" }));
    expect(props.talk).toHaveBeenCalledWith("贺如霜");
  });

  it("已结识（今交谈过或交情达标）后，才按来意解锁同行/应对动作", () => {
    const props = baseProps();
    render(
      <TownResidents
        {...props}
        street={street()}
        people={[{ name: "贺如霜", portrait: "", trust: 2, met: true } as any]}
      />,
    );
    expect(screen.getByRole("button", { name: "一起去" })).toBeTruthy();
  });

  it("陌生抢劫者也不直接给「交钱脱身」，需先交谈问明来意", () => {
    const props = baseProps();
    render(
      <TownResidents
        {...props}
        street={street({ kind: "rob", offer: "盯住你的行囊，拦路索财" })}
        people={[{ name: "贺如霜", portrait: "" }]}
      />,
    );
    expect(screen.getByRole("button", { name: "交谈" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "交钱脱身 · −2" })).toBeNull();
    expect(screen.queryByText(/拦路索财/)).toBeNull();
  });
});
