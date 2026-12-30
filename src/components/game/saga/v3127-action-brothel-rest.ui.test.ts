// @vitest-environment jsdom
import { createElement } from "react";
import { expect, it } from "vitest";
import { cleanup, fireEvent, render } from "@testing-library/react";
import { ActionStage3D } from "@/components/game/saga/ActionStage3D";
import { RainTableActions } from "@/components/game/saga/RainTableActions";

it("ActionStage3D 在无 WebGL 环境安全降级并支持三段节拍切换", () => {
  let changed = "";
  const ui = render(
    createElement(ActionStage3D, {
      actionSlot: "titjob",
      phase: "slow",
      onPhaseChange: (p) => { changed = p; },
    }),
  );
  expect(ui.container.textContent).toContain("雪拥双峰");
  fireEvent.click(ui.container.querySelector('[data-phase-btn="fast"]')!);
  expect(changed).toBe("fast");
});

it("青楼严格区分只卖艺不卖身：无合欢/高潮/射精条；可私邀入帘按性别显高潮值与射精值", () => {
  const noopBtn = (op: string, title: string) =>
    createElement("button", { type: "button", key: `${op}-${title}` }, title);

  // 1. 只卖艺角色：绝无合欢、绝无高潮/射精条
  const artOnlyUi = render(
    createElement(RainTableActions, {
      busy: false,
      button: noopBtn,
      v: {
        currency: "文",
        balance: 500,
        actor: { name: "主角", stamina: 80 },
        moves: [{ id: "titjob", label: "雪拥双峰", cost: 4 }],
        seat: {
          name: "沈听澜",
          gender: "female",
          mine: "male",
          only: true,
          art: true,
          canClose: false,
          agreed: true, // 即使脏状态传入 agreed=true 也必须拦截
          work: "旧渡春潮",
          program: "琵琶",
          lines: [],
          seen: [],
          tableDone: [],
          beat: { level: 55 },
        },
      },
    }),
  );
  expect(artOnlyUi.container.textContent).toContain("只卖艺不卖身");
  expect(artOnlyUi.container.querySelector('[data-testid="rain-climax-meters"]')).toBeNull();
  expect(artOnlyUi.container.textContent).not.toContain("雪拥双峰");
  expect(artOnlyUi.container.textContent).not.toContain("射精值");
  expect(artOnlyUi.container.textContent).not.toContain("高潮值");

  cleanup();

  // 2. 可私邀且入帘内的男侍：清晰展示对方「射精值」与主角「高潮值」
  const malePrivUi = render(
    createElement(RainTableActions, {
      busy: false,
      button: noopBtn,
      v: {
        currency: "文",
        balance: 500,
        actor: { name: "主角", stamina: 80 },
        moves: [{ id: "cowgirl", label: "飞燕乘风", cost: 5 }],
        seat: {
          name: "谢折枝",
          gender: "male",
          mine: "female",
          only: false,
          art: false,
          canClose: true,
          agreed: true,
          closeness: 60,
          lines: [],
          seen: [],
          ends: [],
          beat: { level: 74, edge: true },
        },
      },
    }),
  );
  const meters = malePrivUi.container.querySelector('[data-testid="rain-climax-meters"]');
  expect(meters).not.toBeNull();
  expect(meters!.textContent).toContain("谢折枝 · 射精值");
  expect(meters!.textContent).toContain("主角 · 高潮值");
  expect(meters!.textContent).toContain("寸止红线 70+");
});

it("模块C：ActionStage3D 去掉开发黑话并显示 3D 接续状态；私席空动作不再误回退到乳交", () => {
  const stageUi = render(
    createElement(ActionStage3D, {
      actionSlot: "hand_foot_edge",
      phase: "slow",
      duetPair: {
        agreed: true,
        first: { name: "主角", gender: "male", age: 22 },
        second: { name: "林月", gender: "female", age: 21 },
        action: "handjob",
      },
    }),
  );
  expect(stageUi.container.querySelector(".as3-track-pill")).toBeNull();
  expect(stageUi.container.textContent).not.toContain("07 枕畔耳语");
  expect(stageUi.container.querySelector("[data-action-slot]")?.getAttribute("data-action-slot")).toBe("hand_foot_edge");
  expect(stageUi.container.querySelector('[data-testid="duet-open"]')?.hasAttribute("disabled")).toBe(true);
  expect(stageUi.container.textContent).not.toContain(".glb");
  expect(stageUi.container.textContent).not.toContain("原点");
  expect(stageUi.container.textContent).not.toContain("剪辑");

  cleanup();

  const noopBtn = (op: string, title: string) =>
    createElement("button", { type: "button", key: `${op}-${title}` }, title);
  const privUi = render(
    createElement(RainTableActions, {
      busy: false,
      button: noopBtn,
      v: {
        currency: "文",
        balance: 500,
        actor: { name: "主角", gender: "male", age: 22, stamina: 80 },
        moves: [{ id: "embrace_kiss", label: "拥吻", cost: 2 }],
        seat: {
          name: "柳眠",
          gender: "female",
          mine: "male",
          age: 21,
          only: false,
          art: false,
          canClose: true,
          agreed: true,
          closeness: 50,
          lines: [],
          seen: [],
          ends: [],
          beat: { level: 30 },
        },
      },
    }),
  );
  const toggleBtn = Array.from(privUi.container.querySelectorAll("button")).find(
    (b) => b.textContent === "收起视窗" || b.textContent === "演出视窗",
  )!;
  expect(toggleBtn.getAttribute("aria-pressed")).toBe("true");
  expect(privUi.container.querySelector(".as3-calligraphy")?.textContent).toBe("枕畔温存");
  expect(privUi.container.querySelector(".as3-track-pill")).toBeNull();
  expect(privUi.container.querySelector(".as3-foot-meta")?.textContent).toContain("11 相拥余温");

  // 切换到看 3D 后演出视窗自动收起（互斥）
  const modelBtn = Array.from(privUi.container.querySelectorAll("button")).find(
    (b) => b.textContent === "看 3D",
  )!;
  fireEvent.click(modelBtn);
  expect(toggleBtn.getAttribute("aria-pressed")).toBe("false");
  expect(modelBtn.getAttribute("aria-pressed")).toBe("true");

  cleanup();

  // 3. 可私邀角色在普通席面（先聊不设主题）：不出现高潮/射精条，但有「聊好了 · 去房间开始表演」直达入口
  const parlorOpenUi = render(
    createElement(RainTableActions, {
      busy: false,
      button: noopBtn,
      v: {
        currency: "灵石",
        balance: 500,
        actor: { name: "主角", gender: "male", age: 22, stamina: 80 },
        moves: [],
        seat: {
          name: "柳眠",
          gender: "female",
          mine: "male",
          only: false,
          art: false,
          canClose: true,
          agreed: false,
          work: "雨过西窗",
          program: "琴",
          price: 60,
          lines: [],
          seen: [],
          tableDone: [],
          beat: { level: 0 },
        },
      },
    }),
  );
  expect(parlorOpenUi.container.querySelector('[data-testid="rain-climax-meters"]')).toBeNull();
  const goPerform = parlorOpenUi.container.querySelector('[data-testid="rain-go-perform"] button')!;
  expect(goPerform.textContent).toContain("聊好了 · 去房间开始表演");
  fireEvent.click(goPerform);
  expect(parlorOpenUi.container.textContent).toContain("询问是否愿意同赴厢房");
});
