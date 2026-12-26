import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import {
  inferBondKind,
  relationMentions,
  resolveTies,
  buildNpcKnowledge,
  personaBrief,
  playerBrief,
  RELATION_LABEL,
} from "./interaction-context";
import { willingnessFor, withWillingnessTarget, buildWillingnessBoard } from "./willingness";
import { buildAttireRefusalPrompt, buildAttireReactionPrompt, buildAttireSettlePrompt } from "./attire";
import { buildFullbodyPrompt } from "./fullbody";

const read = (rel: string) => fs.readFileSync(path.join(process.cwd(), rel), "utf8");

type Ev = { id: string; line: string; kind: "talk"; who: string[]; knownBy: string[]; round: number; weight: "notable" | "minor" };

/** 仿试玩本里阮白 × 青鸾的真实来往：12 条 notable 长谈 + 1 条 minor */
function qingluanTalkEvents(): Ev[] {
  const out: Ev[] = [];
  for (let i = 0; i < 12; i++) {
    out.push({
      id: `ev-n${i}`, kind: "talk", who: ["阮白", "青鸾", "周伯"], knownBy: ["阮白", "青鸾", "周伯"], round: 2 + i, weight: "notable",
      line: `阮白、青鸾、周伯在「周伯」里传音长谈（${20 + i}句），说到桥亭的灯与外院的铜牌木牌`,
    });
  }
  out.push({ id: "ev-minor", kind: "talk", who: ["阮白", "青鸾"], knownBy: ["阮白", "青鸾"], round: 2, weight: "minor", line: "阮白与青鸾以传音谈了几句" });
  return out;
}

const qingluanSheet = {
  role: "配角",
  faction: "玄天神宫",
  realm: "元婴初期",
  personality: "寡言守礼，认死理，对神君忠心却不肯替他做脏事。",
  background: "神宫大侍女，神君心腹，端着温汤候在阶下",
  appearance: "青衫垂地，眉目冷清，颈侧有一道旧年灼痕，走路无声。",
  relations: ["神宫侍女；阮白的护卫"],
  memory: "我这一生，最重的差事是替神君传话。……该说的我都说了，剩下的，不是我能替他做的。",
};
const qingluanSnap = {
  name: "青鸾",
  background: "二十岁，神宫大侍女，神君心腹，忠心耿耿。起初对阮白这个新来的炉鼎充满敌意与戒备，后被她的善良打动成了她的护卫和闺蜜。成人（20岁）。",
  relations: ["神宫侍女；阮白的护卫"],
};
const ruanbaiSheet = { gender: "女", background: "神宫炉鼎，太阴炉鼎之体，气脉尚虚" };
const ruanbaiSnap = { name: "阮白", background: "二十岁，凡间药铺孤女。白净清丽……天生『太阴炉鼎』体质。心性善良敏感、外柔内刚。" };

describe("v3.59.1 · 她不是陌生人：名分从人物卡里读、交情从来往里算", () => {
  it("关系栏的说法能读出名分（护卫 / 挚友 / 夫妻 / 仇敌 …）", () => {
    expect(inferBondKind("神宫侍女；阮白的护卫")).toBe("guard");
    expect(inferBondKind("她的闺蜜")).toBe("friend");
    expect(inferBondKind("夫妻")).toBe("spouse");
    expect(inferBondKind("道侣")).toBe("lover");
    expect(inferBondKind("血海深仇的仇敌")).toBe("enemy");
    expect(inferBondKind("神宫侍女")).toBe("servant");
    expect(inferBondKind("")).toBeNull();
    expect(RELATION_LABEL.guard).toBe("贴身护卫");
    expect(RELATION_LABEL.friend).toBe("挚友");
  });

  it("只取点名了「你」的关系原话；对象数组也认", () => {
    expect(relationMentions(["神宫侍女；阮白的护卫"], "阮白")).toEqual(["神宫侍女；阮白的护卫"]);
    expect(relationMentions(["神宫侍女；阮白的护卫"], "墨渊")).toEqual([]);
    expect(relationMentions([{ name: "阮白", relation: "护卫" }], "阮白")).toEqual(["阮白的护卫"]);
  });

  it("没有 link 的青鸾不再算「未识」：护卫名分 + 来往折算的誓约 + 聊出来的好感", () => {
    const ties = resolveTies({
      me: "阮白", target: "青鸾",
      link: null, row: undefined,
      events: qingluanTalkEvents() as never,
      targetSheet: qingluanSheet, targetSnapshot: qingluanSnap,
      sagaRelations: { 青鸾: { level: -3, reason: "话说得不投机" } },
    });
    expect(ties.bondKind).toBe("guard");
    expect(ties.bondSource).toBe("sheet");
    expect(ties.eventScore).toBe(25);
    expect(ties.score).toBe(25);
    expect(ties.stage).toBe("vow");
    expect(ties.affinity).toBe(-3);
    expect(ties.label).toBe("贴身护卫");
    expect(ties.notes.join("；")).toContain("阮白的护卫");
  });

  it("情分与来往都算进意愿：以前人前抗拒，现在认得她是护卫、有来往 → 半推半就", () => {
    const before = willingnessFor({ occasion: "public" });
    expect(before.level).toBe("resist");
    expect(before.value).toBe(8);

    const ties = resolveTies({
      me: "阮白", target: "青鸾", link: null, row: undefined,
      events: qingluanTalkEvents() as never,
      targetSheet: qingluanSheet, targetSnapshot: qingluanSnap,
      sagaRelations: { 青鸾: { level: -3, reason: "话说得不投机" } },
    });
    const after = willingnessFor({
      occasion: "public", bondKind: ties.bondKind, stage: ties.stage, score: ties.score, affinity: ties.affinity,
    });
    expect(after.value).toBe(47);
    expect(after.level).toBe("hesitant");
    expect(after.reason).toContain("贴身护卫");
    expect(after.reason).toContain("众目睽睽");
    expect(after.reason).toContain("近来话说得不投机");
    expect(after.allowPrivate).toBe(false);

    // 意愿板同口径：人前在场的青鸾不再写成「众目睽睽」式的陌生人抗拒
    const board = buildWillingnessBoard({
      me: "阮白", present: ["阮白", "青鸾", "周伯"],
      people: [{ name: "青鸾", bondKind: ties.bondKind, stage: ties.stage, score: ties.score, affinity: ties.affinity, tendency: {} }],
    });
    expect(board).toMatch(/青鸾此刻半推半就（贴身护卫/);
  });

  it("聊出来的好感：投缘加分、话不投机减分；不传就不影响旧口径", () => {
    const base = willingnessFor({ occasion: "unknown" });
    const warm = willingnessFor({ occasion: "unknown", affinity: 6 });
    const cool = willingnessFor({ occasion: "unknown", affinity: -6 });
    expect(warm.value).toBeGreaterThan(base.value);
    expect(cool.value).toBeLessThan(base.value);
    expect(warm.reason).toContain("近来投缘");
    expect(cool.reason).toContain("近来话说得不投机");
    expect(willingnessFor({ occasion: "unknown", affinity: undefined }).value).toBe(base.value);
  });
});

describe("v3.59.1 · 她收到的信息：小传 / 对方是谁 / 关系 / 旧事", () => {
  const ties = resolveTies({
    me: "阮白", target: "青鸾", link: null, row: undefined,
    events: qingluanTalkEvents() as never,
    targetSheet: qingluanSheet, targetSnapshot: qingluanSnap,
    sagaRelations: { 青鸾: { level: -3, reason: "话说得不投机" } },
  });

  it("小传与对方身世：她的性子来历、阮白是神宫炉鼎", () => {
    const persona = personaBrief(qingluanSheet, qingluanSnap);
    expect(persona).toContain("寡言守礼");
    expect(persona).toContain("神宫大侍女");
    expect(persona).toContain("护卫和闺蜜");
    expect(persona).toContain("玄天神宫");
    expect(persona).not.toContain("配角");

    const player = playerBrief("阮白", ruanbaiSheet, ruanbaiSnap);
    expect(player).toMatch(/^阮白：/);
    expect(player).toContain("女");
    expect(player).toContain("太阴炉鼎之体");
    expect(player).toContain("凡间药铺孤女");
  });

  it("buildNpcKnowledge 四行齐全：关系原话 + 旧事 + 她记着的", () => {
    const k = buildNpcKnowledge({
      me: "阮白", target: "青鸾",
      meSheet: ruanbaiSheet, targetSheet: qingluanSheet,
      meSnapshot: ruanbaiSnap, targetSnapshot: qingluanSnap,
      ties, events: qingluanTalkEvents() as never,
    });
    expect(k.personaLine).toContain("寡言守礼");
    expect(k.playerLine).toContain("太阴炉鼎之体");
    expect(k.relationNote).toContain("人物卡上写着：神宫侍女；阮白的护卫");
    expect(k.relationNote).toContain("近来对你有些不快（话说得不投机）");
    expect(k.historyLine).toContain("你们之间的旧事");
    expect(k.historyLine).toContain("传音长谈");
    expect(k.historyLine).toContain("她心里记着的");
    expect(k.historyLine).toContain("不是我能替他做的");
  });

  it("衣装回绝提示词：她收到的是「谁」而非「未识」——先认人，不许素不相识", () => {
    const k = buildNpcKnowledge({
      me: "阮白", target: "青鸾", meSheet: ruanbaiSheet, targetSheet: qingluanSheet,
      meSnapshot: ruanbaiSnap, targetSnapshot: qingluanSnap, ties, events: qingluanTalkEvents() as never,
    });
    const will = withWillingnessTarget(
      willingnessFor({ occasion: "public", bondKind: ties.bondKind, stage: ties.stage, score: ties.score, affinity: ties.affinity }),
      "青鸾",
    );
    const pr = buildAttireRefusalPrompt({
      me: "阮白", target: "青鸾", bondLabel: ties.label, willingnessLine: will,
      attemptLine: "阮白伸手想动青鸾身上的外袍", attireLine: "青鸾：外袍「青衫」", round: 1,
      personaLine: k.personaLine, playerLine: k.playerLine, relationNote: k.relationNote, historyLine: k.historyLine,
    });
    expect(pr.user).toContain("【你是谁】青鸾：");
    expect(pr.user).toContain("寡言守礼");
    expect(pr.user).toContain("【阮白是谁】阮白：");
    expect(pr.user).toContain("太阴炉鼎之体");
    expect(pr.user).toContain("【你与阮白】贴身护卫。人物卡上写着：神宫侍女；阮白的护卫");
    expect(pr.user).toContain("【你们之间的旧事");
    expect(pr.user).not.toContain("【你与阮白】未识");
    expect(pr.system).toContain("不是素不相识");
    expect(pr.system).toContain("不许装作认不得对方");
    expect(pr.system).not.toContain("${me}");
  });

  it("衣装反应 / 结算 / 全身提示词也带上同一份小传", () => {
    const k = buildNpcKnowledge({
      me: "阮白", target: "青鸾", meSheet: ruanbaiSheet, targetSheet: qingluanSheet,
      meSnapshot: ruanbaiSnap, targetSnapshot: qingluanSnap, ties, events: qingluanTalkEvents() as never,
    });
    const rp = buildAttireReactionPrompt({
      me: "阮白", target: "青鸾", bondLabel: ties.label, perm: "adjust",
      changeLine: "阮白对青鸾脱下了外袍「青衫」", action: "remove", slot: "outer", attireLine: "中衣", round: 1,
      willingnessLine: "青鸾此刻半推半就。",
      personaLine: k.personaLine, playerLine: k.playerLine, relationNote: k.relationNote, historyLine: k.historyLine,
    });
    expect(rp.user).toContain("寡言守礼");
    expect(rp.user).toContain("【阮白是谁】");
    expect(rp.system).toContain("不是素不相识");

    const sp = buildAttireSettlePrompt({
      me: "阮白", target: "青鸾", isSelf: false, bondLabel: ties.label, changes: ["脱下了外袍"], attireLine: "中衣", round: 1,
      persona: k.personaLine, willingnessLine: "青鸾此刻半推半就。",
      playerLine: k.playerLine, relationNote: k.relationNote, historyLine: k.historyLine,
    });
    expect(sp.user).toContain("【阮白是谁】");
    expect(sp.system).toContain("不是素不相识");
    expect(sp.system).not.toContain("${me}");

    const fp = buildFullbodyPrompt({
      me: "阮白", target: "青鸾", isSelf: false, bondLabel: ties.label, actionLabel: "摆弄姿态", actionLine: "阮白 对 青鸾：跪下",
      attireLine: "中衣", persona: k.personaLine, willingnessLine: "青鸾此刻半推半就。",
      playerLine: k.playerLine, relationNote: k.relationNote, historyLine: k.historyLine, round: 1,
    });
    expect(fp.user).toContain("【阮白是谁】");
    expect(fp.user).toContain("【你们之间的旧事");
    expect(fp.user).toContain("贴身护卫");
  });
});

describe("v3.59.1 · 接线：衣装 / 全身 / 主叙事意愿板都把身份交情背景喂进提示词", () => {
  it("衣装路由：resolveTies + buildNpcKnowledge + 三处提示词都带 knowledgeFields", () => {
    const route = read("src/app/api/game/world/attire/route.ts");
    for (const k of [
      "resolveTies(", "buildNpcKnowledge(", "affinity: input.ties.affinity", "bondLabelPost = ties.label",
      "relations: true, sourceSnapshot: true", "...knowledgeFields", "snapshotPeople(",
    ]) expect(route).toContain(k);
    // 不能再在成功路径里临时把关系默认成「未识」
    expect(route).not.toContain('let bondLabel = "未识";');
    // refusal / reaction 用展开、settle 逐个传——三个提示词都吃 knowledgeFields
    expect(route.split("...knowledgeFields").length - 1).toBeGreaterThanOrEqual(2);
    expect(route).toContain("playerLine: knowledgeFields.playerLine");
    expect(route).toContain("relationNote: knowledgeFields.relationNote");
    expect(route).toContain("historyLine: knowledgeFields.historyLine");
  });

  it("全身路由：意愿按 ties 算，回绝与反应提示词都带小传", () => {
    const route = read("src/app/api/game/world/fullbody/route.ts");
    for (const k of ["resolveTies(", "buildNpcKnowledge(", "affinity: ties.affinity", "bondLabel = ties.label", "personaLine: knowledge.personaLine", "playerLine: knowledgeFields.playerLine"]) {
      expect(route).toContain(k);
    }
    expect(route).not.toContain('bondLabel = String(link?.bond || row?.stage || "相识")');
  });

  it("主叙事意愿板与回执同口径（game-engine 用 resolveTies）", () => {
    const engine = read("src/core/game/game-engine.ts");
    for (const k of ["resolveTies({", "bondKind: ties.bondKind", "affinity: ties.affinity", "relations: true, sourceSnapshot: true"]) {
      expect(engine).toContain(k);
    }
    const fb = read("src/core/game/fullbody.ts");
    expect(fb).toContain("playerLine?: string");
    expect(fb).toContain("relationNote?: string");
    expect(fb).toContain("historyLine?: string");
  });
});
