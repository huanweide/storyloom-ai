// @vitest-environment jsdom
import { createElement } from "react";
import { expect, it } from "vitest";
import { fireEvent, render } from "@testing-library/react";
import { buildSleepScene } from "@/core/game/sleep-scene";
import { defaultPresetForVenue } from "@/core/game/room-skin-kit";
import { SleepRoomStage } from "@/components/game/saga/SleepRoomStage";

const SHEETS = {
  主角: { skills: ["飞檐步法"], luck: 20, age: 22 },
  林婉儿: { title: "绣房主母", gender: "女", age: 27, bio: "温婉少妇", spouse: "赵书生" },
  石蛋儿: { title: "巡夜弓手", gender: "男", age: 19, careerPost: "patrol_runner" },
};

it("SleepRoomStage 在无 WebGL 环境下安全降级并展示容纳席位与交互按钮", () => {
  const scene = buildSleepScene({
    venue: "manor",
    room: "",
    night: true,
    outside: true,
    infiltrated: false,
    noise: 0,
    guardAlerted: false,
    people: ["石蛋儿"],
    sleeping: [],
    sedated: [],
    awake: [],
    patrol: ["石蛋儿"],
    sheets: SHEETS,
    me: "主角",
    place: "裴宅 · 门前",
    privateDoor: true,
  });
  let stolen = false;
  const ui = render(
    createElement(SleepRoomStage, { scene, compact: true, onStealGuardKey: () => { stolen = true; } }),
  );
  expect(ui.container.textContent).toContain("石蛋儿");
  expect(ui.container.textContent).toContain("椅子打盹槽");
  fireEvent.click(ui.container.querySelector('[data-sleep-action="steal-guard-key"]')!);
  expect(stolen).toBe(true);
});

it("按场所自动匹配宫中/一般/富有皮肤，并在组件中显示换皮开关与标签", () => {
  expect(defaultPresetForVenue("palace", "main", "御殿寝殿")).toBe("palace_vermilion");
  expect(defaultPresetForVenue("palace", "jade", "玉华宫阁")).toBe("palace_jade");
  expect(defaultPresetForVenue("palace", "red", "椒房暖阁")).toBe("palace_crimson");
  expect(defaultPresetForVenue("manor", "hall", "裴宅")).toBe("wealthy_manor");
  expect(defaultPresetForVenue("brothel", "chamber", "听雨楼")).toBe("wealthy_silk");
  expect(defaultPresetForVenue("courtyard", "main", "庭院")).toBe("wealthy_garden");
  expect(defaultPresetForVenue("inn", "plum", "栖云酒楼")).toBe("common_inn");
  expect(defaultPresetForVenue("homes", "bridge", "桥头民居")).toBe("common_cottage");
  expect(defaultPresetForVenue("merchant-street", "shop", "铺面")).toBe("common_shop");

  const scene = buildSleepScene({
    venue: "palace",
    room: "main",
    night: true,
    outside: false,
    infiltrated: true,
    noise: 0,
    guardAlerted: false,
    people: ["林婉儿"],
    sleeping: ["林婉儿"],
    sedated: [],
    awake: [],
    patrol: [],
    sheets: SHEETS,
    me: "主角",
    place: "朱漆寝殿",
  });
  expect(scene.skinId).toBe("palace_vermilion");

  const ui = render(
    createElement(SleepRoomStage, {
      scene,
      skinId: "wealthy_silk",
      skinOverrides: { moodFilter: "jade_moon" },
      compact: true,
    }),
  );
  expect(ui.container.querySelector("[data-skin-preset]")?.getAttribute("data-skin-preset")).toBe("wealthy_silk");
  expect(ui.container.textContent).toContain("豪商香闺绣楼");
  fireEvent.click(ui.container.querySelector('[data-sleep-action="toggle-skin-drawer"]')!);
  expect(ui.container.textContent).toContain("朱漆鎏金寝殿");
  expect(ui.container.textContent).toContain("民居柴扉暖炕");
});
