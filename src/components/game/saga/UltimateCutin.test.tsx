// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render } from "@testing-library/react";
import { UltimateCutin } from "./UltimateCutin";
import { ULTIMATE_TIMING, planUltimate } from "@/core/game/battle-ultimate";

vi.mock("./game-audio", () => ({ gameAudio: { battleSfx: vi.fn(), setMode: vi.fn() } }));

const plan = planUltimate({
  move: { actor: "沈青", target: "陆云", move: "穿云掌", ultimate: true, declaration: "我有一剑可斩天下人" },
  tone: "sun",
})!;

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("大招 Cut-in（正文内嵌）", () => {
  it("出 16:9 块：大字是招式名，下面带喊出来的那句；静态帧不跑动画也照出", () => {
    const { container } = render(<UltimateCutin plan={plan} portrait="/portrait.webp" fx={false} />);
    const fig = container.querySelector(".bf-ult")!;
    expect(fig).toBeTruthy();
    expect(fig.getAttribute("data-tone")).toBe("sun");
    expect(fig.getAttribute("data-still")).toBe("true");
    expect(container.querySelector(".bf-ult-glyphs")?.textContent).toBe("穿云掌");
    expect(container.querySelector(".bf-ult-cap")?.textContent).toContain("我有一剑可斩天下人");
    expect(container.querySelector(".bf-ult-figure img")?.getAttribute("src")).toBe("/portrait.webp");
  });

  it("先停顿两秒（起势），再持续击打五拍，最后收尾回调一次", () => {
    vi.useFakeTimers();
    const onDone = vi.fn();
    const { container } = render(<UltimateCutin plan={plan} onDone={onDone} fx />);
    const fig = () => container.querySelector(".bf-ult")!;
    expect(fig().getAttribute("data-phase")).toBe("pause");
    expect(fig().getAttribute("data-beat")).toBe("0");
    act(() => {
      vi.advanceTimersByTime(ULTIMATE_TIMING.pauseMs - 50);
    });
    expect(fig().getAttribute("data-phase")).toBe("pause");
    act(() => {
      vi.advanceTimersByTime(60);
    });
    expect(fig().getAttribute("data-phase")).toBe("sustain");
    expect(fig().getAttribute("data-beat")).toBe("0");
    act(() => {
      vi.advanceTimersByTime(ULTIMATE_TIMING.stepMs * ULTIMATE_TIMING.hits);
    });
    expect(fig().getAttribute("data-beat")).toBe(String(ULTIMATE_TIMING.hits));
    expect(onDone).not.toHaveBeenCalled();
    act(() => {
      vi.advanceTimersByTime(ULTIMATE_TIMING.hitstopMs + 1);
    });
    expect(fig().getAttribute("data-phase")).toBe("done");
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it("有 signature.title 时大字展示独创招名，并按根基功法挂 data-family 与默认仙气风格", () => {
    const sigPlan = planUltimate({
      move: {
        actor: "沈青",
        target: "陆云",
        move: "穿云掌",
        ultimate: true,
        declaration: "破开守势。",
        signature: {
          title: "透岳穿云",
          line: "破开守势。",
          scene: "凝劲成一线。",
          form: "透劲",
          tone: "sun",
          art: "穿云掌",
        },
      },
      tone: "sun",
    })!;
    const { container } = render(<UltimateCutin plan={sigPlan} portrait="/hero.webp" fx={false} />);
    const fig = container.querySelector(".bf-ult")!;
    expect(fig.getAttribute("data-family")).toBe("palm");
    expect(fig.getAttribute("data-style")).toBe("qi");
    expect(fig.getAttribute("data-layout")).toBeTruthy();
    expect(fig.getAttribute("data-emblem")).toBeTruthy();
    expect(fig.getAttribute("data-choreo")).toBe("palm-press");
    expect(container.querySelector(".bf-ult-eyestrip img")?.getAttribute("src")).toBe("/hero.webp");
    expect(container.querySelector("canvas.bf-ult-fx")).toBeTruthy();
    expect(container.querySelector(".bf-ult-glyphs")?.textContent).toBe("透岳穿云");
    expect(container.querySelector(".bf-ult-seal")?.textContent).toContain("穿云掌");
  });
});
