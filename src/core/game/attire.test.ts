import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import {
  ATTIRE_SLOT_IDS,
  ATTIRE_STATE_LABEL,
  DEFAULT_WORN,
  attireOfSheet,
  attirePermissionFor,
  attireSpoil,
  attireOfSheetGendered,
  buildAttireContext,
  buildAttireReactionPrompt,
  canTouchInsertables,
  canTouchSlot,
  defaultAttire,
  defaultAttireFor,
  gagBlocksChat,
  gagOf,
  genderOfSheet,
  insertItem,
  normalizeAttire,
  parseAttireReaction,
  pulloutItem,
  removeSlot,
  setSlotState,
  slotLabel,
  stateVisual,
  stockAttireReaction,
  wearItem,
} from "./attire";

const root = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(root, rel), "utf8");

describe("v3.45.0 P3 · 衣装与可见性", () => {
  it("默认衣装：五层常服都在身上，配饰/腿袜/手持为空", () => {
    const a = defaultAttire();
    expect(Object.keys(a.worn).sort()).toEqual(["bottom", "intimate", "outer", "shoes", "top", "underwear"].sort());
    expect(a.worn.outer?.name).toBe("素色外袍");
    expect(a.worn.hosiery).toBeUndefined();
    expect(a.worn.accessory).toBeUndefined();
    expect(a.worn.held).toBeUndefined();
    expect(Object.keys(a.off)).toHaveLength(0);
    expect(a.insertables).toHaveLength(0);
  });

  it("normalize 容错：坏数据回退默认衣装，非法槽位/状态被丢弃", () => {
    expect(normalizeAttire(null).worn.underwear?.name).toBe(DEFAULT_WORN.underwear);
    expect(normalizeAttire("nope").worn.top?.name).toBe(DEFAULT_WORN.top);
    const bad = normalizeAttire({ worn: { elbow: { name: "不存在" }, top: { name: "衫", state: "explode" } }, insertables: [{ name: "玉塞" }, { name: "玉塞", where: "rear", at: 5 }] });
    expect(bad.worn.top?.state).toBe("worn");
    expect((bad.worn as Record<string, unknown>).elbow).toBeUndefined();
    expect(bad.insertables).toHaveLength(1);
  });

  it("状态调整：穿着→半褪→脱下；脱下进 off，可再穿上", () => {
    let a = defaultAttire();
    a = setSlotState(a, "outer", "loose");
    expect(a.worn.outer?.state).toBe("loose");
    a = setSlotState(a, "outer", "half");
    expect(stateVisual(a.worn.outer!.state)).toBe(1);
    a = setSlotState(a, "outer", "off");
    expect(a.worn.outer).toBeUndefined();
    expect(a.off.outer).toBe("素色外袍");
    a = wearItem(a, "outer", "玄色大氅");
    expect(a.worn.outer?.name).toBe("玄色大氅");
    expect(a.off.outer).toBeUndefined();
  });

  it("对没有衣装的人 removeSlot 不崩；insertable 按部位去重且有上限", () => {
    const empty = { worn: {}, off: {}, insertables: [] };
    expect(removeSlot(normalizeAttire(empty), "top")).toEqual(normalizeAttire(empty));
    let a = normalizeAttire(empty);
    a = insertItem(a, "玉塞", "rear");
    a = insertItem(a, "玉塞", "rear");
    expect(a.insertables).toHaveLength(1);
    a = insertItem(a, "软珠", "front");
    expect(a.insertables).toHaveLength(2);
    a = pulloutItem(a, "rear");
    expect(a.insertables.map((i) => i.where)).toEqual(["front"]);
  });

  it("可见性文本：状态如实、体内物只写一行、附遮挡规则", () => {
    let a = defaultAttire();
    a = setSlotState(a, "outer", "off");
    a = setSlotState(a, "intimate", "half");
    a = insertItem(a, "玉塞", "rear");
    const line = buildAttireContext({ present: [{ name: "阮白", attire: a }] });
    expect(line).toContain("阮白");
    expect(line).toContain("外袍：已脱（素色外袍）");
    expect(line).toContain("里衣「素布里衣」：半褪");
    expect(line).toContain("后穴塞着「玉塞」");
    expect(line).toContain("被衣物挡着的部位与体内物，只有当事人知道");
    const solo = attireOfSheet(null);
    const plain = buildAttireContext({ present: [] });
    expect(plain).toBe("");
    expect(solo.worn.outer?.state).toBe("worn");
    expect(ATTIRE_STATE_LABEL.worn).toBe("穿着");
    expect(slotLabel("held")).toBe("手持");
    expect(ATTIRE_SLOT_IDS).toContain("underwear");
  });

  it("接线：引擎按在场人物算 attireBoard，prompts/types 挂上，路由落人物卡并记事件", () => {
    const engine = read("src/core/game/game-engine.ts");
    expect(engine).toContain("buildAttireContext(");
    expect(engine).toContain("attireOfSheetGendered(");
    const prompts = read("src/core/game/game-prompts.ts");
    expect(prompts).toContain("ctx.attireBoard");
    expect(read("src/core/game/types.ts")).toContain("attireBoard?: string;");
    const route = read("src/app/api/game/world/attire/route.ts");
    for (const s of ["attireOfSheet", "wearItem", "setSlotState", "insertItem", "appendEvent", "mergeExtensions", "stateWriter.updateSheets"]) {
      expect(route).toContain(s);
    }
  });
});

// ─── v3.45.0 P3 v2 · 玩法规则升级 ──────────────────────────────────────────
describe("v3.45.0 P3 v2 · 权限门控", () => {
  it("路人只能看，被制服与道侣夫妻可处置，近亲师徒可整理", () => {
    expect(attirePermissionFor({})).toBe("look");
    expect(attirePermissionFor({ bondKind: "acquaintance", stage: "familiar" })).toBe("adjust");
    expect(attirePermissionFor({ restrained: true })).toBe("full");
    expect(attirePermissionFor({ bondKind: "spouse" })).toBe("full");
    expect(attirePermissionFor({ bondKind: "lover" })).toBe("full");
    expect(attirePermissionFor({ bondKind: "kin" })).toBe("adjust");
    expect(attirePermissionFor({ stage: "close" })).toBe("full");
    expect(attirePermissionFor({ score: 45 })).toBe("full");
    expect(attirePermissionFor({ score: 25 })).toBe("adjust");
  });
  it("贴身槽位与体内物需要 full；adjust 可碰日常槽位；look 不可碰任何槽", () => {
    expect(canTouchSlot("full", "intimate")).toBe(true);
    expect(canTouchSlot("adjust", "outer")).toBe(true);
    expect(canTouchSlot("adjust", "intimate")).toBe(false);
    expect(canTouchSlot("adjust", "underwear")).toBe(false);
    expect(canTouchSlot("look", "outer")).toBe(false);
    expect(canTouchInsertables("full")).toBe(true);
    expect(canTouchInsertables("adjust")).toBe(false);
    expect(canTouchInsertables("look")).toBe(false);
  });
});

describe("v3.45.0 P3 v2 · 口塞分级", () => {
  it("口中无物不封口；布团为 soft；口球/铃铛为 hard；封喉符为 sealed", () => {
    expect(gagOf(defaultAttire())).toBe("none");
    const a1 = insertItem(defaultAttire(), "布团", "mouth");
    expect(gagOf(a1)).toBe("soft");
    const a2 = insertItem(defaultAttire(), "口球", "mouth");
    expect(gagOf(a2)).toBe("hard");
    const a3 = insertItem(defaultAttire(), "封喉符", "mouth");
    expect(gagOf(a3)).toBe("sealed");
  });
  it("soft 不拦截传音；hard/sealed 拦截并给出原因", () => {
    expect(gagBlocksChat("none")).toBeNull();
    expect(gagBlocksChat("soft")).toBeNull();
    expect(gagBlocksChat("hard")).toContain("传音");
    expect(gagBlocksChat("sealed")).toContain("传音");
  });
});

describe("v3.45.0 P3 v2 · 男女衣装与掠夺", () => {
  it("男女默认衣装不同；unknown 沿用通用默认", () => {
    const m = defaultAttireFor("male");
    const f = defaultAttireFor("female");
    expect(m.worn.outer?.name).toBe("玄青长袍");
    expect(m.worn.intimate).toBeUndefined();
    // v3.48.0：默认穿着与衣柜库对齐（月白罗裙 → 月白罗衫），初始穿着的那几件都能在衣橱里找回来
    expect(f.worn.outer?.name).toBe("月白罗衫");
    expect(f.worn.intimate?.name).toBe("素绢抹胸");
  });
  it("attireOfSheetGendered：没存过按性别给默认；genderOfSheet 判定", () => {
    expect(genderOfSheet({ gender: "男" })).toBe("male");
    expect(genderOfSheet({ gender: "女" })).toBe("female");
    expect(genderOfSheet({})).toBe("unknown");
    expect(attireOfSheetGendered({ gender: "男" }).worn.outer?.name).toBe("玄青长袍");
    const withAttire = { gender: "男", attire: { worn: { held: { slot: "held", name: "铁剑", state: "worn" } }, off: {}, insertables: [] } };
    expect(attireOfSheetGendered(withAttire).worn.held?.name).toBe("铁剑");
    expect(attireOfSheetGendered(withAttire).worn.outer).toBeUndefined();
  });
  it("attireSpoil：衣物入背包带来源与原主", () => {
    const sp = attireSpoil("月白罗裙", "阮白", "青鸾", 5);
    expect(sp.name).toBe("月白罗裙");
    expect(sp.category).toBe("clothing");
    expect(sp.source).toBe("从青鸾身上扒下");
    expect(sp.owner).toBe("阮白");
    expect(sp.acquiredRound).toBe(5);
  });
  it("接线：路由有权限判定与掠夺逻辑，聊天路由口塞拦截", () => {
    const route = read("src/app/api/game/world/attire/route.ts");
    expect(route).toContain("attirePermissionFor(");
    expect(route).toContain("canTouchSlot(effPerm");
    expect(route).toContain("ATTIRE_LOOK_ONLY_MSG");
    expect(route).toContain("attireSpoil(");
    expect(route).toContain("attireOfSheetGendered(");
    expect(route).toContain("gagOf(");
    const chatRoute = read("src/app/api/game/world/chat/route.ts");
    expect(chatRoute).toContain("gagBlocksChat(");
    expect(chatRoute).toContain("attireOfSheetGendered(");
  });
});


// ─── v3.45.1 · 衣装改动必有反馈（LLM 推演回应） ──────────────────────────
describe("v3.45.1 · 衣装改动必有反馈", () => {
  it("提示词：要求以对方身份回应每次衣装改动，明确禁止无反应", () => {
    const pr = buildAttireReactionPrompt({
      me: "阮白", target: "青鸾", bondLabel: "未识", perm: "look",
      changeLine: "脱下了外袍「月白罗裙」", action: "remove", slot: "outer",
      attireLine: "- 青鸾：里衣：素绢抹胸穿着；…", round: 3,
    });
    expect(pr.system).toContain("青鸾");
    expect(pr.system).toContain("绝不");
    expect(pr.system).toContain("不许无反应");
    expect(pr.user).toContain("脱下了外袍");
    expect(pr.user).toContain("松动度");
  });
  it("回执解析：npcSay 必填，mood/身体反应可空", () => {
    const ok = parseAttireReaction('{"npcSay":"你、你怎么可以…","npcBody":"她后退半步護住衣领","mood":"又羞又怒"}');
    expect(ok?.npcSay).toBe("你、你怎么可以…");
    expect(ok?.npcBody).toBe("她后退半步護住衣领");
    const none = parseAttireReaction("not json");
    expect(none).toBeNull();
  });
  it("模型失效也有保底反馈（look / full 两档文案不同且都不为空）", () => {
    const s1 = stockAttireReaction("look", "阮白", "脱下了外袍「月白罗裙」");
    expect(s1.npcSay.length).toBeGreaterThan(0);
    const s2 = stockAttireReaction("full", "阮白", "脱下了外袍「月白罗裙」");
    expect(s2.npcSay.length).toBeGreaterThan(0);
    expect(s1.npcSay).not.toBe(s2.npcSay);
  });
  it("接线：attire 路由对他人改动必须调模型推演反馈并返回 reaction", () => {
    const route = read("src/app/api/game/world/attire/route.ts");
    expect(route).toContain("buildAttireReactionPrompt(");
    expect(route).toContain("parseAttireReaction(");
    expect(route).toContain("stockAttireReaction(");
    expect(route).toContain("reaction: reaction");
  });
  it("接线：面板展示反馈卡片", () => {
    const panel = read("src/components/game/saga/AttirePanel.tsx");
    expect(panel).toContain("at-reaction");
  });
});
