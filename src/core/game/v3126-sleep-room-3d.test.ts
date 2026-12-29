// @vitest-environment jsdom
import fs from "node:fs";
import path from "node:path";
import { createElement } from "react";
import { describe, expect, it, afterEach } from "vitest";
import { cleanup, fireEvent, render } from "@testing-library/react";
import { resolveSleepModelSpec } from "./sleep-model-registry";
import { buildSleepScene, hasSleepingRoom, resolveRandomHomeOccupants, rollStealGuardKey } from "./sleep-scene";
import {
  BED_STYLES,
  CURTAIN_STYLES,
  FABRIC_PALETTES,
  GUARD_CHAIR_STYLES,
  LIGHTING_PRESETS,
  MOOD_FILTERS,
  PROP_SETS,
  ROOM_BACKDROPS,
  ROOM_SKIN_PRESETS,
  WOOD_PALETTES,
  computeSkinCombinationCount,
  defaultPresetForVenue,
  listPresetsByTier,
  resolveRoomSkin,
} from "./room-skin-kit";
import { visitAction, visitView } from "./town-visit";
import { parseExtensions } from "./session-extensions";
import { SleepRoomStage } from "@/components/game/saga/SleepRoomStage";

afterEach(() => cleanup());

const SHEETS: Record<string, any> = {
  主角: { skills: ["飞檐步法"], luck: 20, age: 22 },
  林婉儿: { title: "绣房主母", gender: "女", age: 27, bio: "温婉少妇", spouse: "赵书生" },
  赵书生: { title: "塾师", gender: "男", age: 29, bio: "林婉儿夫君", spouse: "林婉儿" },
  池鹭: { title: "女镖师", gender: "女", age: 25, bio: "护镖失手" },
  闻澜: { title: "女掌柜", gender: "女", age: 30, bio: "借宿查账" },
  石蛋儿: { title: "巡夜弓手", gender: "男", age: 19, careerPost: "patrol_runner" },
};

describe("3D 睡眠模型即插即用注册表", () => {
  it("未启用新模型时自动回退男/女素体；启用 ready=true 后切到自定义 GLB", () => {
    const fDef = resolveSleepModelSpec("bed_female");
    expect(fDef.isCustom).toBe(false);
    expect(fDef.url).toBe("/dolls/doll-female.glb");

    const mDef = resolveSleepModelSpec("bed_male");
    expect(mDef.isCustom).toBe(false);
    expect(mDef.url).toBe("/dolls/doll-male.glb");

    const gDef = resolveSleepModelSpec("guard_chair");
    expect(gDef.isCustom).toBe(false);
    expect(gDef.url).toBe("/dolls/doll-male.glb");

    const custom = resolveSleepModelSpec("guard_chair", {
      version: 1,
      slots: {
        guard_chair: {
          ready: true,
          customModel: "/dolls/sleep/guard-chair-sleep.glb",
          mount: { position: [0, 0.02, 0.1], rotation: [0, 1.57, 0], scale: 1.05 },
        },
      },
    });
    expect(custom.isCustom).toBe(true);
    expect(custom.url).toBe("/dolls/sleep/guard-chair-sleep.glb");
    expect(custom.mount.scale).toBe(1.05);
  });
});

describe("全房间夜间睡觉、随机角色卡民居与外门守卫椅子打盹", () => {
  it("覆盖客房、民居、宅邸、庭院、听雨楼厢房与打烊店铺房间", () => {
    expect(hasSleepingRoom("inn", "plum")).toBe(true);
    expect(hasSleepingRoom("homes", "mill")).toBe(true);
    expect(hasSleepingRoom("manor", "hall")).toBe(true);
    expect(hasSleepingRoom("courtyard", "east")).toBe(true);
    expect(hasSleepingRoom("brothel", "chamber")).toBe(true);
    expect(hasSleepingRoom("merchant-street", "shop")).toBe(true);
    expect(hasSleepingRoom("market", "")).toBe(false);
  });

  it("民居优先随机抽选城中在世真实角色卡（含配偶同榻），空池回退默认户主", () => {
    const pick = resolveRandomHomeOccupants({
      room: "willow",
      day: 3,
      skin: 0,
      me: "主角",
      sheets: SHEETS,
      excluded: [],
      fallback: { name: "魏婶", role: "寡居房东" },
    });
    expect(pick.fromRandomCard).toBe(true);
    expect(SHEETS[pick.primary.name]).toBeTruthy();
    if (pick.primary.name === "林婉儿") expect(pick.names).toContain("赵书生");
    if (pick.primary.name === "赵书生") expect(pick.names).toContain("林婉儿");

    const fallback = resolveRandomHomeOccupants({
      room: "willow",
      day: 3,
      skin: 0,
      me: "主角",
      sheets: { 主角: {}, 掌柜: {} },
      excluded: [],
      fallback: { name: "魏婶", role: "寡居房东" },
    });
    expect(fallback.fromRandomCard).toBe(false);
    expect(fallback.primary.name).toBe("魏婶");
  });

  it("解除池鹭/闻澜不睡觉限制，客房男女全员入睡；外门严禁泄露屋内住户", () => {
    const innBed = buildSleepScene({
      venue: "inn",
      room: "bamboo",
      night: true,
      outside: false,
      infiltrated: true,
      noise: 0,
      guardAlerted: false,
      people: ["池鹭", "闻澜"],
      sleeping: ["池鹭", "闻澜"],
      sedated: [],
      awake: [],
      patrol: [],
      sheets: SHEETS,
      me: "主角",
      place: "栖云酒楼 · 竹字房 · 潜入",
    });
    expect(innBed.active).toBe(true);
    expect(innBed.mode).toBe("room_bed");
    expect(innBed.capacity).toBe(2);
    expect(innBed.actors.map((a) => a.name)).toEqual(["池鹭", "闻澜"]);
    expect(innBed.actors.every((a) => a.pose === "bed_sleep" && !a.awake)).toBe(true);

    const guardDoor = buildSleepScene({
      venue: "manor",
      room: "",
      night: true,
      outside: true,
      infiltrated: false,
      noise: 0,
      guardAlerted: false,
      people: ["石蛋儿", "林婉儿"],
      sleeping: [],
      sedated: [],
      awake: [],
      patrol: ["石蛋儿"],
      sheets: SHEETS,
      me: "主角",
      place: "裴宅 · 门前",
      privateDoor: true,
    });
    expect(guardDoor.active).toBe(true);
    expect(guardDoor.mode).toBe("door_guard");
    expect(guardDoor.actors).toHaveLength(1);
    expect(guardDoor.actors[0].name).toBe("石蛋儿");
    expect(guardDoor.actors[0].pose).toBe("chair_sleep");
    expect(guardDoor.actors[0].modelSlot).toBe("guard_chair");
    expect(guardDoor.canStealGuardKey).toBe(true);
    // 门外绝不泄露屋内住户林婉儿
    expect(guardDoor.actors.some((a) => a.name === "林婉儿")).toBe(false);
  });

  it("趁外门守卫打盹偷门房钥匙：成功拿钥匙、失败惊醒触发盘问", () => {
    const ok = rollStealGuardKey({ skill: 4, luck: 2, noise: 0, die: 14, guardName: "石蛋儿" });
    expect(ok.ok).toBe(true);
    const fail = rollStealGuardKey({ skill: 0, luck: 0, noise: 2, die: 2, guardName: "石蛋儿" });
    expect(fail.ok).toBe(false);

    let ext: any = parseExtensions({ clock: { day: 3, period: 3 } });
    const run = (op: string, extra: Record<string, any> = {}, roll = 0.99) => {
      const r = visitAction(ext, "主角", SHEETS, { op, ...extra }, 1, roll);
      ext = parseExtensions({ ...ext, ...r.patch });
      return r;
    };
    run("enter", { venue: "manor" });
    const vBefore = visitView(ext, "主角", SHEETS);
    expect(vBefore.sleepScene?.mode).toBe("door_guard");
    expect(vBefore.sleepScene?.canStealGuardKey).toBe(true);

    const stole = run("nightStealGuard", {}, 0.95);
    expect(stole.msg).toContain("门房钥匙");
    expect(ext.townBag["门房钥匙"]).toBe(1);
    const vAfter = visitView(ext, "主角", SHEETS);
    expect(vAfter.sleepScene?.canStealGuardKey).toBe(false);

    // 另一存档模拟失手惊醒守卫
    let extFail: any = parseExtensions({ clock: { day: 3, period: 3 } });
    const rEnter = visitAction(extFail, "主角", SHEETS, { op: "enter", venue: "manor" }, 1, 0.5);
    extFail = parseExtensions({ ...extFail, ...rEnter.patch });
    const rFail = visitAction(extFail, "主角", SHEETS, { op: "nightStealGuard" }, 1, 0.01);
    extFail = parseExtensions({ ...extFail, ...rFail.patch });
    expect(extFail.townVisit.night.patrol).toBeTruthy();
  });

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
});

describe("9 套阶层夜间房间皮肤与换皮组件大全（背景 × N）", () => {
  it("恰好 9 套预设，宫中 3 / 一般 3 / 富有 3，且引用的全部底图真实落盘", () => {
    expect(ROOM_SKIN_PRESETS).toHaveLength(9);
    const byTier = listPresetsByTier();
    expect(byTier.palace).toHaveLength(3);
    expect(byTier.common).toHaveLength(3);
    expect(byTier.wealthy).toHaveLength(3);

    const publicDir = path.resolve(process.cwd(), "public");
    for (const bd of ROOM_BACKDROPS) {
      const fullPath = path.join(publicDir, bd.url.replace(/^\/+/, ""));
      expect(fs.existsSync(fullPath), `缺少底图文件: ${bd.url}`).toBe(true);
    }

    for (const preset of ROOM_SKIN_PRESETS) {
      expect(ROOM_BACKDROPS.some((b) => b.id === preset.backdrop)).toBe(true);
      expect(ROOM_BACKDROPS.some((b) => b.id === preset.doorBackdrop)).toBe(true);
      expect(MOOD_FILTERS.some((m) => m.id === preset.moodFilter)).toBe(true);
      expect(BED_STYLES.some((b) => b.id === preset.bedStyle)).toBe(true);
      expect(CURTAIN_STYLES.some((c) => c.id === preset.curtainStyle)).toBe(true);
      expect(WOOD_PALETTES.some((w) => w.id === preset.wood)).toBe(true);
      expect(FABRIC_PALETTES.some((f) => f.id === preset.fabric)).toBe(true);
      expect(PROP_SETS.some((p) => p.id === preset.propSet)).toBe(true);
      expect(LIGHTING_PRESETS.some((l) => l.id === preset.lighting)).toBe(true);
      expect(GUARD_CHAIR_STYLES.some((g) => g.id === preset.guardChair)).toBe(true);
    }
  });

  it("支持任意组件覆盖合并（背景 × 滤镜 × 床型）且组合数 > 10 万", () => {
    const base = resolveRoomSkin("palace_vermilion");
    expect(base.tier).toBe("palace");
    expect(base.bedStyle.id).toBe("canopy_imperial");

    const mixed = resolveRoomSkin("palace_vermilion", {
      backdrop: "valley_spring",
      moodFilter: "jade_moon",
      bedStyle: "moon_arch",
      propSet: "manor_vanity",
    });
    expect(mixed.backdrop.id).toBe("valley_spring");
    expect(mixed.moodFilter.id).toBe("jade_moon");
    expect(mixed.bedStyle.id).toBe("moon_arch");
    expect(mixed.propSet.id).toBe("manor_vanity");
    // 未覆盖项保留预设值
    expect(mixed.wood.id).toBe("vermilion_gold");
    expect(mixed.fabric.id).toBe("imperial_yellow");

    // 守卫模式默认切到外门底图
    const door = resolveRoomSkin("palace_vermilion", undefined, "door_guard");
    expect(door.backdrop.id).toBe("imperial_street");

    const counts = computeSkinCombinationCount();
    expect(counts.backdropXFilter).toBe(ROOM_BACKDROPS.length * MOOD_FILTERS.length);
    expect(counts.indoorTotal).toBeGreaterThan(100000);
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
});
