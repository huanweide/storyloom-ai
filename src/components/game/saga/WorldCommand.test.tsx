// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { inferVerb } from "@/core/game/verbs";
import { resolveShadowPlan } from "@/core/game/shadow-intent";
import { detectPlayerIntent } from "@/core/game/world-actions";
import { decideAct } from "@/core/game/jev";
import { useWorldCommand } from "./WorldCommand";

const question = "够了，你突然出来也不敲门，吓我一跳，到底是何意味？是不是你偷的我衣服？你到底是谁呀？我不认识啊。";
const people = ["林仙儿", "周掌柜", "徐凤年"];
afterEach(cleanup);

it.each([question, "我偷他的钱袋", "我挑衅他", "有人蒙面行刺周掌柜", "我暗中观察他", "把玉佩抵押给周掌柜"])(
  "自由输入交回正文，不申请专门弹窗 %s", text => {
    const { result } = renderHook(() => useWorldCommand("s1"));
    act(() => {
      expect(result.current.run(text, "阿飞", people, "林仙儿")).toBeUndefined();
    });
    expect(result.current.panel).toBeFalsy();
  },
);

it("玩家主动发出暗中指令才打开确认，换档后取消", async () => {
  const { result, rerender } = renderHook(id => useWorldCommand(id), { initialProps: "s1" });
  let pending: Promise<boolean> | undefined;
  act(() => { pending = result.current.run("/暗中 偷周掌柜的钱袋", "阿飞", people); });
  expect(result.current.panel).toBeTruthy();
  rerender("s2");
  await expect(pending).resolves.toBe(false);
  expect(result.current.panel).toBeFalsy();
});

it.each([question, "你偷走了我的衣服！", "我的钱袋被偷了。", "我问道：谁偷的？", "他偷了玉佩，我要报官。"])(
  "质问或报失不能记作本人行窃 %s", async text => {
    expect(inferVerb("custom", text)).toBe("talk");
    expect(decideAct({ actionType: "custom", actionText: text }).choice).toBe("act");
    expect(detectPlayerIntent({ text: "周掌柜，" + text, actor: "阿飞", known: people, round: 3, seed: 1 })).toBeNull();
    const writer = vi.fn(async () => ({ op: "item" }));
    expect((await resolveShadowPlan(text, "林仙儿", writer)).plan).toBeNull();
    expect(writer).not.toHaveBeenCalled();
  },
);

it.each(["我偷看周掌柜的账本", "我偷偷听周掌柜说话", "我偷师周掌柜", "周掌柜说：“去偷他的钱袋。”"])(
  "旁观或引语不登记行窃 %s", text => {
    expect(inferVerb("custom", text)).not.toBe("steal");
    expect(detectPlayerIntent({ text, actor: "阿飞", known: people, round: 3, seed: 1 })).toBeNull();
  },
);

it("转述后确实动手仍可判定", () => {
  expect(inferVerb("custom", "我偷偷摸走周掌柜的钱袋")).toBe("steal");
  expect(inferVerb("custom", "他说有人偷了衣服，我趁机偷走他的钱袋")).toBe("steal");
});
