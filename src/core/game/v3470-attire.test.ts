import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import {
  ATTIRE_CONTEXT_RULES,
  ATTIRE_SLOTS,
  ATTIRE_SLOT_IDS,
  WARDROBE_LIBRARY,
  attireContextLine,
  attireExposureOf,
  attireOfSheetGendered,
  buildAttireContext,
  buildAttireSettlePrompt,
  defaultAttireFor,
  normalizeAttire,
  parseAttireReaction,
  removeSlot,
  setSlotState,
  stockAttireSettlement,
  wardrobeOfSlot,
  wearItem,
} from "./attire";
import { buildFaceBeatPrompt } from "./face-talk";
import { buildNpcDramaPrompt } from "./world-npc-drama";

const root = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(root, rel), "utf8");

describe("v3.47.0 · 衣柜换装（多款常服/礼服/劲装/寝衣/甲胄/兵刃）", () => {
  it("甲胄是一个真实槽位，可穿可脱；默认不穿甲", () => {
    expect(ATTIRE_SLOT_IDS).toContain("armor");
    expect(ATTIRE_SLOTS[0].id).toBe("armor");
    expect(defaultAttireFor("female").worn.armor).toBeUndefined();
    expect(defaultAttireFor("male").worn.armor).toBeUndefined();
    const a = wearItem(defaultAttireFor("female"), "armor", "龙鳞宝甲");
    expect(a.worn.armor?.name).toBe("龙鳞宝甲");
    expect(removeSlot(a, "armor").off.armor).toBe("龙鳞宝甲");
    const round = normalizeAttire({ worn: { armor: { name: "玄铁软甲", state: "worn" } }, off: {}, insertables: [] });
    expect(round.worn.armor?.name).toBe("玄铁软甲");
  });

  it("衣柜库：每个槽位都有多款可换，含甲胄与兵刃", () => {
    for (const s of ATTIRE_SLOTS) {
      expect(wardrobeOfSlot(s.id).length).toBeGreaterThanOrEqual(3);
    }
    const armor = wardrobeOfSlot("armor");
    expect(armor.length).toBeGreaterThanOrEqual(6);
    expect(armor.map((x) => x.name)).toEqual(expect.arrayContaining(["玄铁软甲", "银丝锁子甲", "龙鳞宝甲"]));
    expect(armor.every((x) => x.slot === "armor" && x.kind === "armor")).toBe(true);
    expect(WARDROBE_LIBRARY.some((x) => x.slot === "held" && x.kind === "weapon")).toBe(true);
    expect(WARDROBE_LIBRARY.some((x) => x.slot === "outer" && x.kind === "martial")).toBe(true);
    expect(WARDROBE_LIBRARY.some((x) => x.slot === "outer" && x.kind === "formal")).toBe(true);
    expect(WARDROBE_LIBRARY.some((x) => x.slot === "outer" && x.kind === "nightwear")).toBe(true);
    // 名字不重复
    expect(new Set(WARDROBE_LIBRARY.map((x) => x.name)).size).toBe(WARDROBE_LIBRARY.length);
    // 每件都有说明
    expect(WARDROBE_LIBRARY.every((x) => x.note.trim().length >= 4)).toBe(true);
  });
});

describe("v3.47.0 · 衣不蔽体要看得见", () => {
  it("attireExposureOf：默认穿着不是 naked；脱光才是；上身/下身分别判", () => {
    let a = defaultAttireFor("female");
    expect(attireExposureOf(a)).toMatchObject({ naked: false, topFree: false, bottomFree: false });
    a = removeSlot(a, "armor"); // no-op
    for (const s of ["outer", "top", "bottom", "intimate", "underwear"] as const) a = removeSlot(a, s);
    const e = attireExposureOf(a);
    expect(e.naked).toBe(true);
    expect(e.topFree).toBe(true);
    expect(e.bottomFree).toBe(true);
    expect(e.offCount).toBeGreaterThanOrEqual(5);
    const line = attireContextLine("阮白", a);
    expect(line).toContain("已脱");
    expect(line).toContain("里衣：已脱");
    expect(line).toContain("内裤：已脱");
    expect(line).not.toContain("外袍「");
  });

  it("只穿甲胄也算有遮挡；只脱上衫不算 naked 但 topFree 若里衣也没了", () => {
    let a = defaultAttireFor("female");
    a = wearItem(a, "armor", "玄铁软甲");
    for (const s of ["outer", "top", "bottom", "intimate", "underwear"] as const) a = removeSlot(a, s);
    expect(attireExposureOf(a).naked).toBe(false);
    let b = defaultAttireFor("female");
    b = removeSlot(b, "outer");
    b = removeSlot(b, "top");
    b = removeSlot(b, "intimate");
    const eb = attireExposureOf(b);
    expect(eb.naked).toBe(false);
    expect(eb.topFree).toBe(true);
    expect(eb.bottomFree).toBe(false);
    const c = setSlotState(defaultAttireFor("female"), "outer", "loose");
    expect(attireExposureOf(c).looseCount).toBe(1);
  });

  it("衣着段对完全脱光的人依然生成（不会被当成没衣服而不写）", () => {
    let a = defaultAttireFor("male");
    for (const s of ["armor", "outer", "top", "bottom", "intimate", "underwear"] as const) a = removeSlot(a, s);
    const ctx = buildAttireContext({ present: [{ name: "顾砚", attire: a }] });
    expect(ctx).toContain("顾砚");
    expect(ctx).toContain("外袍：已脱");
    expect(ctx).toContain("上衫：已脱");
    expect(ctx).toContain("下裳：已脱");
    expect(ctx).toContain("内裤：已脱");
  });

  it("衣着规则（v3.94.0）：严实穿着不透、外层脱/半褪才见里层、强弱尊严与大人物自理", () => {
    expect(ATTIRE_CONTEXT_RULES).toContain("严实穿着时");
    expect(ATTIRE_CONTEXT_RULES).toContain("绝对看不见");
    expect(ATTIRE_CONTEXT_RULES).toContain("半褪");
    expect(ATTIRE_CONTEXT_RULES).toContain("大人物离场自理");
    expect(ATTIRE_CONTEXT_RULES).toContain("被囚禁");
    expect(ATTIRE_CONTEXT_RULES).toContain("强弱与尊严边界");
  });

  it("引擎主叙事：主角必在衣着段；脱光（worn 为空但 off 有记录）不会被筛掉；按性别取默认", () => {
    const engine = read("src/core/game/game-engine.ts");
    expect(engine).toContain("attireOfSheetGendered");
    expect(engine).toContain("resolvePresentNames({");
    expect(engine).toContain("scenePlace:");
    expect(engine).toContain("Object.keys(a.worn).length > 0 || Object.keys(a.off || {}).length > 0");
    expect(engine).not.toContain("attire: attireOfSheet((attireSheets as Record<string, unknown>)[n])");
  });
});

describe("v3.47.0 · 每次推演都要知道穿没穿衣服（当面 / 传音 / 传音房）", () => {
  const attireLine = "- 阮白：外袍：已脱（月白罗裙）；上衫「月白束袖上衣」：半褪";
  it("当面推演（face-talk）：提示词带上双方衣着，并明确「衣不蔽体不能当她穿着整齐」", () => {
    const pr = buildFaceBeatPrompt({
      me: "阮白", target: "顾砚", bondLabel: "道侣", score: 30, soften: 20, say: "你看我一眼。", move: "talk", moveLabel: "交谈", gate: 0, round: 3, history: [],
      attireMe: attireLine, attireTarget: "- 顾砚：外袍：已脱（玄青长袍）",
    });
    expect(pr.user).toContain("此刻双方身上的衣着 · 必须当真");
    expect(pr.user).toContain(attireLine);
    expect(pr.user).toContain("- 顾砚：外袍：已脱（玄青长袍）");
    expect(pr.user).toContain("衣不蔽体");
    expect(pr.user).toContain("不能当她穿着整齐");
    const face = read("src/app/api/game/world/face/route.ts");
    expect(face).toContain("attireMe: attireContextLine(");
    expect(face).toContain("attireTarget: attireContextLine(");
  });

  it("传音只给发言者本人完整衣装；旁人只获同场可见提示", () => {
    const chat = read("src/app/api/game/world/chat/route.ts");
    expect(chat).toContain("attireOfSheetGendered(speakerSheet)");
    expect(chat).toContain("!isGroup && coLocated && !own.blind && !own.unconscious");
    expect(chat).toContain("visibleBodyPrompt(meSheet0,me)");
    expect(chat).not.toContain("attireOfSheetGendered(sheets[me] || meSheet0)");
  });

  it("传音房（NPC 自主动向）：提示词带上衣着段", () => {
    const pr = buildNpcDramaPrompt({
      round: 4, cast: [{ name: "顾砚", knows: ["阮白"] }], playerName: "阮白",
      attire: "- 阮白：外袍：已脱（月白罗裙）",
    });
    expect(pr.user).toContain("此刻各人身上的衣着 · 传音里提到某人时要当真");
    expect(pr.user).toContain("- 阮白：外袍：已脱（月白罗裙）");
    const engine = read("src/core/game/game-engine.ts");
    expect(engine).toContain("dispatchPrompt(jobs,rawSheets,memory)");
    expect(engine).not.toContain("...castWithMemory.map");
  });
});

describe("v3.47.0 · 操作完一次 LLM 结算（主角也有心声）", () => {
  it("自结算提示词：主角有自己的性子与羞耻心（会害羞、会觉得不知廉耻），要 scene 旁白", () => {
    const pr = buildAttireSettlePrompt({
      me: "阮白", target: "阮白", isSelf: true, bondLabel: "",
      changes: ["脱下了外袍「月白罗裙」", "脱下了内裤「素白亵裤」"],
      attireLine: "- 阮白：外袍：已脱（月白罗裙）；内裤：已脱（素白亵裤）",
      round: 7, persona: "太阴炉鼎之体，表面温顺内心倔强", tendencyLine: "声望 3（无名之辈）｜本性：淫荡",
    });
    expect(pr.system).toContain("主角「阮白」");
    expect(pr.system).toContain("不知廉耻");
    expect(pr.system).toContain("人设");
    expect(pr.system).toContain("scene");
    expect(pr.user).toContain("1. 脱下了外袍「月白罗裙」");
    expect(pr.user).toContain("2. 脱下了内裤「素白亵裤」");
    expect(pr.user).toContain("太阴炉鼎之体");
    expect(pr.user).toContain("本性：淫荡");
  });

  it("他人结算提示词：把一整批改动当成连续一场，按亲密程度定态度，衣不蔽体不许假装还穿着", () => {
    const pr = buildAttireSettlePrompt({
      me: "阮白", target: "青鸾", isSelf: false, bondLabel: "相识",
      changes: ["将外袍松了松", "脱下了外袍「月白罗裙」", "脱下了内衫「月白束袖上衣」"],
      attireLine: "- 青鸾：外袍：已脱（月白罗裙）", round: 5, persona: "神宫大侍女，神君心腹",
    });
    expect(pr.system).toContain("青鸾");
    expect(pr.system).toContain("绝不许无反应");
    expect(pr.system).toContain("衣不蔽体");
    expect(pr.system).toContain("scene");
    expect(pr.user).toContain("3. 脱下了内衫「月白束袖上衣」");
    expect(pr.user).toContain("神宫大侍女");
    expect(pr.user).not.toContain("不知廉耻");
  });

  it("回执解析认 scene；保底结算分「自己/他人」口吻，脱光时明说衣不蔽体", () => {
    const ok = parseAttireReaction('{"npcSay":"……别看了。","npcBody":"耳根烧得厉害。","mood":"羞窘","scene":"她站在那儿，身上已无一件蔽体之物。"}');
    expect(ok?.scene).toBe("她站在那儿，身上已无一件蔽体之物。");
    const noScene = parseAttireReaction('{"npcSay":"好。","npcBody":"","mood":"平静"}');
    expect(noScene && "scene" in noScene).toBe(false);
    const self = stockAttireSettlement({ me: "阮白", target: "阮白", isSelf: true, changes: ["脱下了内裤「素白亵裤」"], naked: true });
    expect(self.scene).toContain("已无一件蔽体之物");
    expect(self.npcSay.length).toBeGreaterThan(0);
    const other = stockAttireSettlement({ me: "阮白", target: "青鸾", isSelf: false, changes: ["脱下了外袍「月白罗裙」"], naked: true, perm: "look" });
    expect(other.scene).toContain("青鸾");
    expect(other.scene).toContain("衣不蔽体");
    expect(other.npcSay).not.toBe(self.npcSay);
  });

  it("接线：路由有 settle 动作（读 changes、调 buildAttireSettlePrompt、保底、记事件、返回 settlement）；GET 带衣柜", () => {
    const route = read("src/app/api/game/world/attire/route.ts");
    expect(route).toContain('case "settle":');
    expect(route).toContain("buildAttireSettlePrompt({");
    expect(route).toContain("stockAttireSettlement({");
    expect(route).toContain("const rawChanges = Array.isArray(body?.changes)");
    expect(route).toContain("settlement: { reaction: settlement, changes, exposed: expo, at: Date.now() }");
    expect(route).toContain("wardrobe: mergedWardrobe,");
    expect(route).toContain("exposure: attireExposureOf(attire),");
    expect(route).toContain("isSelf ? `${me}${changes.join(\"；\")}。` : `${me}对${target}${changes.join(\"；\")}。`");
  });

  it("接线：面板加载完整数据（权限/衣柜/暴露），展示衣柜、攒改动、点结算、展示结算卡", () => {
    const panel = read("src/components/game/saga/AttirePanel.tsx");
    expect(panel).toContain("wardrobe: res.wardrobe || []");
    expect(panel).toContain("permission: res.permission");
    expect(panel).toContain("at-wardrobe");
    expect(panel).toContain("at-settle-btn");
    expect(panel).toContain('action: "settle", changes: pending');
    expect(panel).toContain("setIsSettled(true)");
    expect(panel).toContain("at-settle-card");
    expect(panel).toContain("at-reaction-scene");
    expect(panel).toContain('{ id: "armor", label: "甲胄" }');
    expect(panel).toContain("at-will-");
  });
});
