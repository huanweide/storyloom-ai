// @vitest-environment jsdom
/**
 * 当面互动扩展（v3.33.0）· jsdom 测试
 * 斯瑞：互动选项要有切磋、杀死、赠送、交易，且都要面对面才能做；可以选地点（不选＝正文决定）；
 * 一切仍只是「推演意图」——onSpeak(intent) → 正文回合机器。不聊天、不发请求。
 */
import { describe, it, expect, afterEach, vi } from "vitest";
import { render, fireEvent, cleanup } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { InteractionTalk } from "./InteractionTalk";

const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8");
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const baseProps = {
  actorName: "阮白",
  targetName: "墨渊",
  near: true,
  placeLabel: "藏经阁",
  timeLabel: "第7日·夜",
  items: ["半包药材", "玉简"],
  places: ["神君门口", "揽月殿"],
};

const kindBtn = (label: string) =>
  Array.from(document.querySelectorAll(".it-kind")).find((b) => b.textContent === label) as HTMLButtonElement;

describe("InteractionTalk · v3.70.0 斯瑞改版：赠送回到交互按钮行，与其他交互并行", () => {
  it("默认是「说话」，交互按钮：说话 / 切磋 / 杀死 / 赠送 / 交易，五枚并排", () => {
    render(<InteractionTalk {...baseProps} onSpeak={vi.fn()} />);
    const labels = Array.from(document.querySelectorAll(".it-kind")).map((b) => b.textContent);
    expect(labels).toEqual(["说话", "切磋", "杀死", "赠送", "交易"]);
    expect(document.querySelector(".it-kind.is-on")?.textContent).toBe("说话");
    expect(kindBtn("赠送").getAttribute("aria-selected")).toBe("false");
    expect(kindBtn("交易").getAttribute("aria-selected")).toBe("false");
  });

  it("切磋：切到「切磋」→ 写提示词 → 预览是【切磋 · 推演意图…】、含「只是比试，不是杀人」，点「递招 · 交给正文」把完整意图交给 onSpeak", () => {
    const onSpeak = vi.fn();
    render(<InteractionTalk {...baseProps} onSpeak={onSpeak} />);
    fireEvent.click(kindBtn("切磋"));
    expect(document.querySelector(".it-panel")?.getAttribute("data-kind")).toBe("spar");
    expect(document.querySelector(".it-kind-hint")?.textContent).toContain("切磋");
    fireEvent.change(document.querySelector(".it-input")!, { target: { value: "只比剑法，点到为止" } });
    const preview = document.querySelector(".it-preview-text")?.textContent || "";
    expect(preview).toContain("【切磋 · 推演意图");
    expect(preview).toContain("只比剑法，点到为止");
    expect(preview).toContain("只是比试，不是杀人");
    expect(preview).toContain("此刻在：藏经阁");
    const send = document.querySelector(".it-send") as HTMLButtonElement;
    expect(send.textContent).toContain("递招");
    expect(send.disabled).toBe(false);
    fireEvent.click(send);
    expect(onSpeak).toHaveBeenCalledTimes(1);
    expect(onSpeak.mock.calls[0][0]).toContain("【切磋 · 推演意图");
    expect(document.querySelector(".it-sent")?.textContent).toContain("会演在正文里");
  });

  it("杀死：带杀意与动手的意图，但不是既定死亡", () => {
    render(<InteractionTalk {...baseProps} onSpeak={vi.fn()} />);
    fireEvent.click(kindBtn("杀死"));
    fireEvent.change(document.querySelector(".it-input")!, { target: { value: "趁他不备刺他一剑" } });
    const preview = document.querySelector(".it-preview-text")?.textContent || "";
    expect(preview).toContain("【杀死 · 推演意图");
    expect(preview).toContain("不是既定死亡");
    expect(document.querySelector(".it-send")?.textContent).toContain("出手");
  });

  it("赠送：交互按钮里点「赠送」→ 勾要送的礼、写一句 → 预览是【赠送 · 推演意图】含礼物与话 → 点「送出」把意图交给正文", () => {
    const onSpeak = vi.fn();
    render(<InteractionTalk {...baseProps} onSpeak={onSpeak} />);
    fireEvent.click(kindBtn("赠送"));
    expect(document.querySelector(".it-panel")?.getAttribute("data-kind")).toBe("gift");
    expect(document.querySelector(".it-kind-hint")?.textContent).toContain("赠送");
    expect(document.querySelector(".it-items-label")?.textContent).toContain("要送的礼");
    // 没勾礼物也没写字时送不出去
    expect((document.querySelector(".it-send") as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(Array.from(document.querySelectorAll(".it-item")).find((b) => b.textContent === "玉简")!);
    expect(document.querySelector(".it-item.is-on")?.textContent).toBe("玉简");
    fireEvent.change(document.querySelector(".it-input")!, { target: { value: "这枚玉简送你，路上看" } });
    const preview = document.querySelector(".it-preview-text")?.textContent || "";
    expect(preview).toContain("【赠送 · 推演意图");
    expect(preview).toContain("玉简");
    expect(preview).toContain("这枚玉简送你，路上看");
    expect(preview).toContain("可以收下、不收");
    const send = document.querySelector(".it-send") as HTMLButtonElement;
    expect(send.textContent).toContain("送出");
    expect(send.disabled).toBe(false);
    fireEvent.click(send);
    expect(onSpeak).toHaveBeenCalledTimes(1);
    expect(onSpeak.mock.calls[0][0]).toContain("【赠送 · 推演意图");
    expect(document.querySelector(".it-sent")?.textContent).toContain("会演在正文里");
  });

  it("钱囊没有独立赠银区，角色卡的来往面板仅有一个赠送入口", () => {
    render(<InteractionTalk {...baseProps} onSpeak={vi.fn()} />);
    expect(kindBtn("赠送")).toBeTruthy();
    const money = read("src/components/game/saga/MoneyPanel.tsx");
    expect(money).not.toContain("赠银 · 钱的回声");
    expect(money).not.toContain("sendGift");
    expect(money).not.toContain("ec-gift-card");
    const verb = read("src/components/game/saga/MarketVerbPanel.tsx");
    expect(verb).not.toContain("添些灵石");
    expect(verb.match(/data-testid="mvi-btn-gift"/g)).toHaveLength(1);
    expect(verb).toContain("mvi-panel-gift");
    expect(verb).not.toContain('"赠送": "赠送"');
    expect(verb).not.toContain("GIFT_OPT");
    expect(verb).toContain('v.id !== "gift"');
  });

  it("交易：点开我的背包勾筹码、点开她的背包勾想要的 + 写附加条件（分号拆成多条）+ 选地点「神君门口」→ 预览含报价、条件、玩家选择的地点；送出的是交易开口，未成交不算成交", () => {
    const onSpeak = vi.fn();
    render(
      <InteractionTalk
        {...baseProps}
        bag={[
          { name: "半包药材", quantity: 1 },
          { name: "玉简", quantity: 1 },
          { name: "缺页簿子", quantity: 1, owner: "墨渊" },
        ]}
        onSpeak={onSpeak}
      />,
    );
    fireEvent.click(kindBtn("交易"));
    fireEvent.change(document.querySelector(".it-input")!, { target: { value: "这把剑换你那卷经" } });
    // 我的背包：点开 → 勾「玉简」
    fireEvent.click(document.querySelector('.tt-bag[data-side="mine"] .tt-bagbtn')!);
    fireEvent.click(Array.from(document.querySelectorAll(".tt-row")).find((r) => r.querySelector(".tt-rowname")?.textContent === "玉简")!);
    // 她的背包：点开 → 勾「缺页簿子」
    fireEvent.click(document.querySelector('.tt-bag[data-side="theirs"] .tt-bagbtn')!);
    fireEvent.click(Array.from(document.querySelectorAll(".tt-row")).find((r) => r.querySelector(".tt-rowname")?.textContent === "缺页簿子")!);
    fireEvent.change(document.querySelector(".it-terms")!, { target: { value: "我欠你人情，替你杀一个人；加上我的座上宾身份" } });
    fireEvent.change(document.querySelector(".it-place")!, { target: { value: "神君门口" } });
    const preview = document.querySelector(".it-preview-text")?.textContent || "";
    expect(preview).toContain("【交易 · 推演意图");
    expect(preview).toContain("玉简");
    expect(preview).toContain("缺页簿子");
    expect(preview).toContain("想从墨渊那里换到");
    expect(preview).toContain("我欠你人情，替你杀一个人");
    expect(preview).toContain("加上我的座上宾身份");
    expect(preview).toContain("神君门口");
    expect(preview).toContain("未明确成交之前不得视为已成交");
    const send = document.querySelector(".it-send") as HTMLButtonElement;
    expect(send.textContent).toContain("报价");
    fireEvent.click(send);
    expect(onSpeak).toHaveBeenCalledTimes(1);
    const intent = onSpeak.mock.calls[0][0];
    expect(intent).toContain("【交易 · 推演意图");
    expect(intent).not.toContain("刚才"); // 没有编造台词
  });

  it("说话也能选地点（不选默认交给正文）：地点下拉默认「交给正文决定」；选了神君门口后预览末尾带玩家选择的地点", () => {
    render(<InteractionTalk {...baseProps} onSpeak={vi.fn()} />);
    fireEvent.change(document.querySelector(".it-input")!, { target: { value: "我在门口等你" } });
    const sel = document.querySelector(".it-place") as HTMLSelectElement;
    expect(sel.value).toBe("");
    expect(sel.options[0].textContent).toContain("交给正文决定");
    expect(Array.from(sel.options).map((o) => o.value)).toEqual(["", "神君门口", "揽月殿", "藏经阁"]);
    expect(document.querySelector(".it-preview-text")?.textContent).not.toContain("地点（玩家选择）");
    fireEvent.change(sel, { target: { value: "神君门口" } });
    const preview = document.querySelector(".it-preview-text")?.textContent || "";
    expect(preview).toContain("地点（玩家选择）：神君门口");
    expect(preview).toContain("可从当前处前往");
  });

  it("不在身边（near=false）：切换方式仍可看，但输入、物品、条件、地点全禁用，发不出去，提示走传音", () => {
    const onSpeak = vi.fn();
    render(<InteractionTalk {...baseProps} near={false} onOpenRemote={vi.fn()} onSpeak={onSpeak} />);
    fireEvent.click(kindBtn("交易"));
    expect(document.querySelector(".it-far")?.textContent).toContain("不在你身边");
    expect((document.querySelector(".it-input") as HTMLTextAreaElement).disabled).toBe(true);
    expect((document.querySelector(".it-place") as HTMLSelectElement).disabled).toBe(true);
    const send = document.querySelector(".it-send") as HTMLButtonElement;
    expect(send.disabled).toBe(true);
    fireEvent.click(send);
    expect(onSpeak).not.toHaveBeenCalled();
    expect(document.querySelector(".it-preview")).toBeNull();
    expect(document.querySelector(".it-remote")?.textContent).toContain("打开传音");
  });

  it("disabled（正文生成中）：切换方式也禁用，发送禁用，提示等这一轮落定", () => {
    render(<InteractionTalk {...baseProps} disabled onSpeak={vi.fn()} />);
    expect((kindBtn("切磋") as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(document.querySelector(".it-input")!, { target: { value: "比划比划" } });
    expect((document.querySelector(".it-send") as HTMLButtonElement).disabled).toBe(true);
    expect(document.querySelector(".it-note")?.textContent).toContain("等这一轮落定");
  });
});

describe("接线（v3.33.0）", () => {
  it("InteractionHub 把背包物品与已知地点传给当面互动面板", () => {
    const hub = read("src/components/game/saga/InteractionHub.tsx");
    expect(hub).toContain("items={splitBags(items, [selfName, meName || \"\"], activeName).mine.map((it) => it.name)}");
    expect(hub).toContain("bag={items}");
    expect(hub).toContain("places={places}");
    expect(hub).toContain("places?: string[];");
  });
  it("页面把已知地点（此刻所在 + 到过的地方）传进互动抽屉", () => {
    const page = read("src/app/gamesaga/[sagaId]/page.tsx");
    expect(page).toContain("places={[places.current || \"\", ...(places.known || [])].filter(Boolean)}");
  });
  it("样式在 globals.css：方式 tab、物品筹码、地点选择", () => {
    const css = read("src/app/globals.css");
    for (const cls of [".it-kinds", ".it-kind.is-on", ".it-kind-hint", ".it-items", ".it-item.is-on", ".it-terms", ".it-places", ".it-place"]) {
      expect(css).toContain(cls);
    }
  });
  it("面对面的硬约束：面板仍不直接发请求（不聊天、不调传音），一切交给 onSpeak → 正文", () => {
    const talk = read("src/components/game/saga/InteractionTalk.tsx");
    expect(talk).not.toContain("fetch(");
    expect(talk).not.toContain("/api/");
    expect(talk).toContain("buildSocialIntent");
    expect(talk).toContain("buildSpeechIntent");
  });
});
