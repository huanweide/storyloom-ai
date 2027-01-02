// @vitest-environment jsdom
import { describe, it, expect, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { PartyEncounter } from "./PartyEncounter";
import { rollPartyOpening, rollPartyOpeningBurst } from "@/core/game/party-encounter";

/**
 * 「由头卡」守卫（2027-01-02）：
 *  点击只揭一张 ? / ! 事件开头；「就此搭话」才带起手问句进入往来；
 *  「换个由头」可原地重掷；全程无「确定/组队」式表态按钮。
 */

const opening = rollPartyOpening({ name: "沈砚", camp: "ally", salt: 0 });

describe("PartyEncounter · 组队由头卡", () => {
  it("显示 ? 或 ! 徽记、事由与递球问句，无「确定/组队」字样", () => {
    const { container } = render(
      <PartyEncounter opening={opening} onBeginChat={vi.fn()} onReroll={vi.fn()} onDismiss={vi.fn()} />
    );
    expect(container.querySelector(".zm-market-encounter")).toBeTruthy();
    expect(container.querySelector(".zm-market-sigil")?.textContent).toMatch(/^[?!]$/);
    expect(screen.getByText(opening.title)).toBeTruthy();
    expect(screen.getByText(opening.line)).toBeTruthy();
    expect(screen.getByText(`「${opening.opener}」`)).toBeTruthy();
    expect(container.textContent).not.toMatch(/确定|我要组队|要不要组队/);
  });

  it("「就此搭话」把人名与起手问句带进聊天，不直接表態组队", () => {
    const onBeginChat = vi.fn();
    render(
      <PartyEncounter opening={opening} onBeginChat={onBeginChat} onReroll={vi.fn()} onDismiss={vi.fn()} />
    );
    fireEvent.click(screen.getByRole("button", { name: /就此搭话/ }));
    expect(onBeginChat).toHaveBeenCalledWith("沈砚", opening.opener);
  });

  it("「换个由头」与「先不理」各自回调", () => {
    const onReroll = vi.fn();
    const onDismiss = vi.fn();
    render(
      <PartyEncounter opening={opening} onBeginChat={vi.fn()} onReroll={onReroll} onDismiss={onDismiss} />
    );
    fireEvent.click(screen.getByRole("button", { name: /换个由头/ }));
    fireEvent.click(screen.getByRole("button", { name: /先不理/ }));
    expect(onReroll).toHaveBeenCalledTimes(1);
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it("禁用态全部按钮不可点", () => {
    render(
      <PartyEncounter opening={opening} disabled onBeginChat={vi.fn()} onReroll={vi.fn()} onDismiss={vi.fn()} />
    );
    for (const b of screen.getAllByRole("button")) {
      expect((b as HTMLButtonElement).disabled).toBe(true);
    }
  });
});

describe("PartyEncounter · 井喷式由头簇（2027-01-02 二轮）", () => {
  const burst = rollPartyOpeningBurst({ name: "沈砚", camp: "ally", salt: 1 });

  it("一簇由头按序错峰淡入（每张 110ms），默认选第一张", () => {
    const { container } = render(
      <PartyEncounter openings={burst} onBeginChat={vi.fn()} onReroll={vi.fn()} onDismiss={vi.fn()} />
    );
    const sparks = container.querySelectorAll(".zm-market-spark");
    expect(sparks).toHaveLength(burst.length);
    expect((sparks[0] as HTMLElement).style.animationDelay).toBe("0ms");
    expect((sparks[1] as HTMLElement).style.animationDelay).toBe("110ms");
    expect((sparks[2] as HTMLElement).style.animationDelay).toBe("220ms");
    expect(container.querySelector(".zm-market-line")?.textContent).toBe(burst[0].line);
    expect(sparks[0].getAttribute("aria-pressed")).toBe("true");
  });

  it("点第二张由头签：正文换成它，「就此搭话」带的也是它的 opener", () => {
    const onBeginChat = vi.fn();
    const { container } = render(
      <PartyEncounter openings={burst} onBeginChat={onBeginChat} onReroll={vi.fn()} onDismiss={vi.fn()} />
    );
    const sparks = container.querySelectorAll(".zm-market-spark");
    fireEvent.click(sparks[1]);
    expect(container.querySelector(".zm-market-line")?.textContent).toBe(burst[1].line);
    expect(container.querySelector(".zm-market-sigil")?.textContent).toBe(burst[1].sigil);
    fireEvent.click(screen.getByRole("button", { name: /就此搭话/ }));
    expect(onBeginChat).toHaveBeenCalledWith("沈砚", burst[1].opener);
  });
});
