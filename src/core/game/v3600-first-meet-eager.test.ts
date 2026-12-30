import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import {
  buildNpcKnowledge,
  recognitionRule,
  refusalTemperRule,
  resolveTies,
} from "./interaction-context";
import {
  buildWillingnessBoard,
  willingnessActing,
  willingnessFor,
  willingnessSnapshot,
  withWillingnessTarget,
} from "./willingness";
import {
  buildAttireReactionPrompt,
  buildAttireRefusalPrompt,
  buildAttireSettlePrompt,
  stockAttireReaction,
} from "./attire";
import {
  buildFullbodyPrompt,
  fullbodyActionOf,
  stockFullbodyReaction,
} from "./fullbody";

const read = (rel: string) => fs.readFileSync(path.join(process.cwd(), rel), "utf8");

const ruanbaiSheet = { gender: "女", background: "神宫炉鼎，太阴炉鼎之体，气脉尚虚" };
const passerbySheet = { personality: "谨慎寡言，不爱与人攀谈", background: "山下药铺里来讨药的寻常人" };
const qingluanSheet = {
  faction: "玄天神宫", personality: "寡言守礼，认死理", background: "神宫大侍女，神君心腹",
  relations: ["神宫侍女；阮白的护卫"], memory: "该说的我都说了，剩下的，不是我能替他做的。",
};
const qingluanSnap = { name: "青鸾", relations: ["神宫侍女；阮白的护卫"] };
const ruanbaiSnap = { name: "阮白", background: "凡间药铺孤女，天生『太阴炉鼎』体质" };

type Ev = { id: string; line: string; kind: "talk"; who: string[]; knownBy: string[]; round: number; weight: "notable" | "minor" };

function qingluanEvents(): Ev[] {
  const out: Ev[] = [];
  for (let i = 0; i < 6; i++) {
    out.push({
      id: `ev-n${i}`, kind: "talk", who: ["阮白", "青鸾"], knownBy: ["阮白", "青鸾"], round: 2 + i, weight: "notable",
      line: "阮白与青鸾以传音长谈了几句",
    });
  }
  return out;
}

describe("v3.60.0 · 她的主动与初识", () => {
  it("真·生面孔：无名分 / 无来往 / 无好感 → stranger；青鸾有护卫名分与来往 → 不是生面孔", () => {
    const ties = resolveTies({ me: "阮白", target: "路人甲" });
    expect(ties.label).toBe("未识");
    expect(ties.bondKind).toBeNull();
    const k = buildNpcKnowledge({
      me: "阮白", target: "路人甲", meSheet: ruanbaiSheet, targetSheet: passerbySheet,
      ties, events: [],
    });
    expect(k.stranger).toBe(true);
    expect(k.relationNote).toContain("素未谋面");
    expect(k.personaLine).toContain("谨慎寡言");

    const known = resolveTies({
      me: "阮白", target: "青鸾", targetSheet: qingluanSheet, targetSnapshot: qingluanSnap,
      events: qingluanEvents() as never, sagaRelations: { 青鸾: { level: 2, reason: "说话投机" } },
    });
    const kk = buildNpcKnowledge({
      me: "阮白", target: "青鸾", meSheet: ruanbaiSheet, meSnapshot: ruanbaiSnap,
      targetSheet: qingluanSheet, targetSnapshot: qingluanSnap, ties: known, events: qingluanEvents() as never,
    });
    expect(kk.stranger).toBe(false);
    expect(kk.relationNote).toContain("人物卡上写着");
  });

  it("只打过一次照面、或聊出过好感，都不算生面孔", () => {
    const oneEvent: Ev[] = [{ id: "ev-1", kind: "talk", who: ["阮白", "路人乙"], knownBy: ["阮白", "路人乙"], round: 1, weight: "minor", line: "阮白与路人乙说了几句" }];
    const ties1 = resolveTies({ me: "阮白", target: "路人乙", events: oneEvent as never });
    const k1 = buildNpcKnowledge({ me: "阮白", target: "路人乙", ties: ties1, events: oneEvent as never });
    expect(k1.stranger).toBe(false);

    const ties2 = resolveTies({ me: "阮白", target: "路人丙", sagaRelations: { 路人丙: { level: 2, reason: "投缘" } } });
    const k2 = buildNpcKnowledge({ me: "阮白", target: "路人丙", ties: ties2, events: [] });
    expect(k2.stranger).toBe(false);
    expect(k2.relationNote).not.toContain("素未谋面");
  });

  it("意愿带初识标记：三无 = 素未谋面；有相识名分或关系阶段就不是", () => {
    const v = willingnessFor({});
    expect(v.firstMeet).toBe(true);
    expect(v.reason).toContain("素未谋面");
    expect(v.reason).not.toContain("交情尚浅");
    expect(willingnessSnapshot(v).firstMeet).toBe(true);

    const acq = willingnessFor({ bondKind: "acquaintance" });
    expect(acq.firstMeet).toBe(false);
    expect(acq.reason).toContain("交情尚浅");

    const familiar = willingnessFor({ stage: "familiar" });
    expect(familiar.firstMeet).toBe(false);

    const bound = willingnessFor({ restrained: true, occasion: "public" });
    expect(bound.firstMeet).toBe(true);
    expect(bound.line).toContain("不是肯了");
  });

  it("willingnessActing：主动档要她迎上来、搭手配合；半推半就口硬心软；抗拒不许欣然顺从", () => {
    const eager = willingnessActing("eager", "顾砚");
    const hesitant = willingnessActing("hesitant", "顾砚");
    const resist = willingnessActing("resist", "顾砚");
    expect(eager).toContain("顾砚");
    expect(eager).toContain("主动的");
    expect(eager).toContain("自己迎上来");
    expect(eager).toContain("搭手配合");
    expect(hesitant).toContain("半推半就");
    expect(hesitant).toContain("口硬心软");
    expect(resist).toContain("抗拒");
    expect(resist).toContain("不许写成欣然顺从");
    expect(new Set([eager, hesitant, resist]).size).toBe(3);
  });

  it("认人规则二选一：熟人先认人，生面孔初次照面", () => {
    const known = recognitionRule("阮白", false);
    expect(known).toContain("不是素不相识");
    expect(known).toContain("不许装作认不得对方");
    const fresh = recognitionRule("阮白", true);
    expect(fresh).toContain("初次照面");
    expect(fresh).toContain("素未谋面");
    expect(fresh).not.toContain("不是素不相识");
    expect(recognitionRule("阮白")).toBe(known);

    const temperKnown = refusalTemperRule(false);
    expect(temperKnown).toContain("称呼对方的名字或有过的称呼");
    const temperFresh = refusalTemperRule(true);
    expect(temperFresh).toContain("生人");
    expect(temperFresh).toContain("千万别叫对方的名字");
    expect(temperFresh).not.toContain("称呼对方的名字或有过的称呼");
  });

  it("衣装反应提示词：生面孔走初识规则；主动档带上此刻的演法；不传仍保留旧的松动度一句", () => {
    const fresh = buildAttireReactionPrompt({
      me: "阮白", target: "路人甲", bondLabel: "未识", perm: "look",
      changeLine: "阮白对路人甲脱下了外袍", action: "remove", slot: "outer", attireLine: "外袍已脱",
      round: 1, stranger: true, relationNote: "你们素未谋面——你不认得对方是谁",
    });
    expect(fresh.system).toContain("初次照面");
    expect(fresh.system).toContain("素未谋面");
    expect(fresh.system).not.toContain("不是素不相识");
    expect(fresh.user).toContain("【你与阮白】未识");
    expect(fresh.user).toContain("素未谋面");

    const eager = buildAttireReactionPrompt({
      me: "阮白", target: "顾砚", bondLabel: "夫妻", perm: "full",
      changeLine: "阮白对顾砚松了松外袍", action: "state", slot: "outer", attireLine: "外袍松了松",
      round: 3, willingnessLine: "顾砚此刻是主动的。", actingLine: willingnessActing("eager", "顾砚"),
    });
    expect(eager.system).toContain("不是素不相识");
    expect(eager.user).toContain("【此刻的演法】");
    expect(eager.user).toContain("自己迎上来");

    const legacy = buildAttireReactionPrompt({
      me: "阮白", target: "青鸾", bondLabel: "相识", perm: "adjust",
      changeLine: "阮白对青鸾松了松外袍", action: "state", slot: "outer", attireLine: "外袍松了松", round: 2,
    });
    expect(legacy.user).toContain("松动度");
    expect(legacy.user).not.toContain("【此刻的演法】");
  });

  it("衣装回绝提示词：生面孔的性子规则不叫名字、不装熟", () => {
    const fresh = buildAttireRefusalPrompt({
      me: "阮白", target: "路人甲", bondLabel: "未识", stranger: true,
      willingnessLine: "路人甲此刻心里是抗拒的（众目睽睽）。", attemptLine: "阮白伸手想动路人甲身上的外袍", round: 1,
    });
    expect(fresh.system).toContain("初次照面");
    expect(fresh.system).not.toContain("不是素不相识");
    expect(fresh.system).toContain("千万别叫对方的名字");
    expect(fresh.system).not.toContain("不要用对陌生人的口气");

    const known = buildAttireRefusalPrompt({
      me: "阮白", target: "青鸾", bondLabel: "贴身护卫",
      willingnessLine: "青鸾此刻心里是抗拒的（众目睽睽）。", attemptLine: "阮白伸手想动青鸾身上的外袍", round: 1,
    });
    expect(known.system).toContain("不是素不相识");
    expect(known.system).toContain("不许装作认不得对方");
    expect(known.system).toContain("不要用对陌生人的口气");
  });

  it("衣装结算提示词：生面孔不许装熟；主动档整场按演法收束", () => {
    const fresh = buildAttireSettlePrompt({
      me: "阮白", target: "路人甲", isSelf: false, bondLabel: "未识",
      changes: ["将外袍松了松"], attireLine: "外袍松了松", round: 1, stranger: true,
    });
    expect(fresh.system).toContain("初次照面");
    expect(fresh.system).toContain("素未谋面");
    expect(fresh.system).not.toContain("不是素不相识");

    const eager = buildAttireSettlePrompt({
      me: "阮白", target: "顾砚", isSelf: false, bondLabel: "夫妻",
      changes: ["脱下了外袍"], attireLine: "外袍已脱", round: 2,
      willingnessLine: "顾砚此刻是主动的。", actingLine: willingnessActing("eager", "顾砚"), stranger: false,
    });
    expect(eager.system).toContain("不是素不相识");
    expect(eager.user).toContain("【此刻的演法】");
    expect(eager.user).toContain("自己迎上来");
  });

  it("全身玩法提示词：生面孔带【初识】，主动档带【此刻的演法】", () => {
    const def = fullbodyActionOf("spank")!;
    const base = {
      me: "阮白", target: "顾砚", isSelf: false, actionLabel: def.label,
      actionLine: "阮白 对 顾砚：按在膝上打屁股", attireLine: "顾砚：外袍穿着", round: 2,
    };
    const fresh = buildFullbodyPrompt({ ...base, target: "路人甲", bondLabel: "未识", stranger: true });
    expect(fresh.user).toContain("【初识】");
    expect(fresh.user).toContain("素未谋面");
    expect(fresh.user).not.toContain("【此刻的演法】");

    const eager = buildFullbodyPrompt({
      ...base, bondLabel: "夫妻", willingnessLine: "顾砚此刻是主动的。",
      actingLine: willingnessActing("eager", "顾砚"), stranger: false,
    });
    expect(eager.user).toContain("【此刻的演法】");
    expect(eager.user).toContain("自己迎上来");
    expect(eager.user).not.toContain("【初识】");
  });

  it("保底也分人：生面孔抗拒说「你是什么人」；主动的全身保底会迎合、绑缚时自己递手，松绑仍先说松开", () => {
    const s1 = stockAttireReaction("look", "路人甲", "外袍被扯了一下", "resist", true);
    expect(s1.npcSay).toContain("你是什么人");
    const s2 = stockAttireReaction("look", "路人甲", "外袍被扯了一下", "resist", false);
    expect(s2.npcSay).not.toContain("你是什么人");
    expect(s2.npcSay).toContain("请自重");

    const rope = fullbodyActionOf("bind-rope")!;
    const eagerBind = stockFullbodyReaction(rope, "顾砚", false, false, "eager");
    expect(eagerBind.npcSay).toContain("递过来");
    expect(eagerBind.mood).toBe("含情迎合");
    const plainBind = stockFullbodyReaction(rope, "顾砚", false, false);
    expect(plainBind.npcSay).toContain("龟甲缚");
    expect(plainBind.npcSay).not.toBe(eagerBind.npcSay);

    const pose = fullbodyActionOf("pose-kneel")!;
    const eagerPose = stockFullbodyReaction(pose, "顾砚", false, false, "eager");
    expect(eagerPose.npcSay).toContain("没等吩咐");
    expect(eagerPose.mood).toBe("含情迎合");

    const released = stockFullbodyReaction(rope, "顾砚", false, true, "eager");
    expect(released.npcSay).toContain("解开了");
  });

  it("主叙事意愿板：孤身生面孔是抗拒且写明素未谋面；独处半推半就仍写四下无人", () => {
    const unknown = buildWillingnessBoard({ me: "阮白", present: [], people: [{ name: "路人甲" }] });
    expect(unknown).toMatch(/路人甲此刻心里是抗拒的（素未谋面/);
    expect(unknown).not.toContain("交情尚浅");

    const alone = buildWillingnessBoard({ me: "阮白", present: ["阮白", "路人甲"], people: [{ name: "路人甲" }] });
    expect(alone).toMatch(/路人甲此刻半推半就（四下无人）/);

    const tied = withWillingnessTarget(willingnessFor({ bondKind: "spouse" }), "顾砚");
    expect(tied).toMatch(/^顾砚此刻是主动的/);
  });

  it("接线：两条路由都传 stranger 与 actingLine，面板有初识与主动的提示", () => {
    const attire = read("src/app/api/game/world/attire/route.ts");
    for (const k of [
      "willingnessActing(",
      "stranger: knowledge.stranger",
      "actingLine,",
      "!!knowledgeFields.stranger",
      "stranger: knowledgeFields.stranger",
    ]) expect(attire).toContain(k);

    const fullbody = read("src/app/api/game/world/fullbody/route.ts");
    for (const k of [
      "willingnessActing(",
      "stranger: knowledge.stranger",
      "stranger: knowledgeFields.stranger",
      "!!knowledgeFields.stranger",
      "fallbackWill);",
    ]) expect(fullbody).toContain(k);

    const panel = read("src/components/game/saga/AttirePanel.tsx");
    expect(panel).toContain("firstMeet?: boolean");
    expect(panel).toContain("素未谋面");
    expect(panel).toContain("会自己迎上来");
  });
});
