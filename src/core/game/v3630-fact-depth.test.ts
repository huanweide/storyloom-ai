import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import {
  depthFromFacts, trustBaseFromFacts, verbEventFor, buildVerbMenu, resolveVerb, applyVerbOutcome, normalizeVerbState,
  type VerbContext, type VerbOutcome, type VerbState,
} from "./verb-core";

const ROOT = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), "utf8");

const ev = (kind: string, who: string[], extra: Record<string, unknown> = {}) => ({ kind, who, weight: "minor", line: `${who[0]}与${who[1]}的${kind}`, ...extra });
const ME = "阮白", SHE = "柳三";

describe("v3.63.0 · 阶段从事实长出来，不是点出来的", () => {
  it("生人：没有任何来往、名分、好感 → 初见；why 说清为什么还生分", () => {
    const d = depthFromFacts({ me: ME, target: SHE, events: [] });
    expect(d.stage).toBe(1);
    expect(d.why.join("；")).toMatch(/生人|没真正打过交道/);
  });

  it("头一回交谈（npcEvents 里真有一条 talk）→ 搭上话；反复点交谈不会再往上刷", () => {
    const events = [ev("talk", [ME, SHE], { line: "阮白与柳三头一回搭上了话。" })];
    const d = depthFromFacts({ me: ME, target: SHE, events });
    expect(d.stage).toBe(2);
    const out: VerbOutcome = { verb: "talk", status: "continued", line: "应了一声", trustDelta: 1, fearDelta: 0, moneyDelta: 0, countsAttempt: true, facts: [] };
    // 已有过 talk 事件：verbEventFor 返回 null，不会再往 npcEvents 里加一条
    expect(verbEventFor({ outcome: out, actor: ME, target: SHE, events })).toBeNull();
  });

  it("交谈 + 收下礼物 → 有来往；事件分够到 3 分，不是靠尝试次数", () => {
    const events = [
      ev("talk", [ME, SHE], { line: "头一回搭上了话。" }),
      ev("gift", [ME, SHE], { weight: "notable", line: "阮白赠予柳三「半包药材」，柳三收下了。" }),
    ];
    const d = depthFromFacts({ me: ME, target: SHE, events });
    expect(d.stage).toBe(3);
    expect(d.why.join("；")).toMatch(/收下过你送的东西|实在的来往/);
  });

  it("收过礼 + 也应过邀请去清静处 → 熟络（哪怕没有名分）", () => {
    const events = [
      ev("gift", [ME, SHE], { weight: "notable", line: "阮白赠予柳三「半包药材」，柳三收下了。" }),
      ev("talk", [ME, SHE], { weight: "notable", line: "阮白约柳三到清静处独处，柳三答应了。" }),
    ];
    const d = depthFromFacts({ me: ME, target: SHE, events });
    expect(d.stage).toBe(4);
    expect(d.why.join("；")).toMatch(/清静|独处|收过礼/);
  });

  it("名分直接算数：夫妻/道侣/结义 → 熟络；护卫/挚友 → 有来往；仇敌 → 合回初见并写明冷脸", () => {
    expect(depthFromFacts({ bondKind: "spouse" }).stage).toBe(4);
    expect(depthFromFacts({ bondKind: "lover" }).stage).toBe(4);
    expect(depthFromFacts({ bondKind: "guard" }).stage).toBe(3);
    expect(depthFromFacts({ bondKind: "friend" }).stage).toBe(3);
    const enemy = depthFromFacts({ bondKind: "enemy", events: [ev("gift", [ME, SHE], { weight: "notable" })] });
    expect(enemy.stage).toBe(1);
    expect(enemy.why.join("；")).toMatch(/仇敌|冷脸/);
  });

  it("聊出来的好感（saga.relations）也算事实：≥1 搭上话，≥4 有来往", () => {
    expect(depthFromFacts({ affinity: 1 }).stage).toBe(2);
    expect(depthFromFacts({ affinity: 4 }).stage).toBe(3);
    expect(depthFromFacts({ affinity: 6 }).stage).toBe(3);
  });

  it("旧档只有 verbState.trust、没有事件 → 仍能靠攒下的信任退一档（兼容 v3.62 存档）", () => {
    expect(depthFromFacts({ trustStored: 6 }).stage).toBe(2);
    expect(depthFromFacts({ trustStored: 24 }).stage).toBe(3);
  });

  it("信任基线读同一批事实：夫妻 40、贴身护卫+誓约-3好感 28、生人 0、仇敌为负", () => {
    expect(trustBaseFromFacts({ bondKind: "spouse", affinity: 6 })).toBe(40);
    expect(trustBaseFromFacts({ bondKind: "guard", bondStage: "vow", affinity: -3 })).toBe(28);
    expect(trustBaseFromFacts({})).toBe(0);
    expect(trustBaseFromFacts({ bondKind: "enemy" })).toBeLessThan(0);
  });
});

describe("v3.63.0 · 把结果写回已有的 npcEvents，不另起账本", () => {
  const baseOutcome = (verb: VerbOutcome["verb"], status: VerbOutcome["status"], extra: Partial<VerbOutcome> = {}): VerbOutcome => ({
    verb, status, line: "结果", trustDelta: 0, fearDelta: 0, moneyDelta: 0, countsAttempt: true, facts: [], ...extra,
  });

  it("赠予成了 → gift/notable；被拒 → 不记；偷窃被识破 → betray；威胁 → fight", () => {
    const g = verbEventFor({ outcome: baseOutcome("gift", "done", { itemMoved: "半包药材" }), actor: ME, target: SHE });
    expect(g).toMatchObject({ kind: "gift", weight: "notable", who: [ME, SHE] });
    expect(g?.line).toMatch(/半包药材/);
    expect(verbEventFor({ outcome: baseOutcome("gift", "refused"), actor: ME, target: SHE })).toBeNull();
    expect(verbEventFor({ outcome: baseOutcome("steal", "caught"), actor: ME, target: SHE })).toMatchObject({ kind: "betray", weight: "notable" });
    expect(verbEventFor({ outcome: baseOutcome("steal", "done", { moneyDelta: 10 }), actor: ME, target: SHE })).toBeNull();
    expect(verbEventFor({ outcome: baseOutcome("threaten", "refused"), actor: ME, target: SHE })).toMatchObject({ kind: "fight", weight: "notable" });
  });

  it("邀请成了 → talk/notable 且写明去清静处；头回交谈 → talk/minor", () => {
    const inv = verbEventFor({ outcome: baseOutcome("invite", "done"), actor: ME, target: SHE });
    expect(inv).toMatchObject({ kind: "talk", weight: "notable" });
    expect(inv?.line).toMatch(/清静|独处/);
    const talk = verbEventFor({ outcome: baseOutcome("talk", "continued"), actor: ME, target: SHE, events: [] });
    expect(talk).toMatchObject({ kind: "talk", weight: "minor" });
  });
});

describe("v3.63.0 · 常驻菜单不再摆出极端项", () => {
  const ctx = (extra: Partial<VerbContext> = {}): VerbContext => ({
    actor: { name: ME, power: 60 },
    target: { id: SHE, name: SHE, kind: "npc", alive: true, present: true, alone: true, privatePlace: true, trust: 50, power: 20, hasItems: true, money: 5, adult: true },
    stage: 4, dark: false, hasGift: true, ...extra,
  });

  it("哪怕已到熟络、独处且信任够，常驻菜单也只有 交流/行动/离开，没有 偷窃/威胁/羁留/越界", () => {
    const m = buildVerbMenu(ctx());
    const ids = m.groups.flatMap((g) => g.verbs.map((v) => v.id));
    expect(ids).toEqual(expect.arrayContaining(["look", "talk", "ask", "gift", "touch", "invite", "leave"]));
    for (const darkId of ["steal", "threaten", "detain", "crossline"]) expect(ids).not.toContain(darkId);
    expect(m.groups.map((g) => g.name)).not.toContain("极端");
    expect(m.greyCount).toBe(0);
  });

  it("初见（事实档位 1）日常往来已开放，极端四件仍不出现；dark 缺省仍兼容旧 v3.62 测试形状", () => {
    // 2026-12-26：v3.106 起 ask/gift/touch/invite 的 minStage 降回 1（初见即可打交道）；steal/threaten/detain/crossline 仍要阶段 3
    const fresh = buildVerbMenu(ctx({ stage: 1, dark: false, hasGift: false }));
    expect(fresh.groups.flatMap((g) => g.verbs.map((v) => v.id))).toEqual(["look", "talk", "ask", "gift", "touch", "invite", "leave"]);
    const freshDark = buildVerbMenu(ctx({ stage: 1, dark: true, hasGift: false }));
    for (const darkId of ["steal", "threaten", "detain", "crossline"]) {
      expect(freshDark.groups.flatMap((g) => g.verbs.map((v) => v.id))).not.toContain(darkId);
    }
    const legacy = buildVerbMenu({ actor: { name: ME }, target: { id: SHE, name: SHE, kind: "npc", alive: true, present: true, trust: 50 }, stage: 3 });
    expect(legacy.groups.map((g) => g.name)).toContain("极端");
  });

  it("极端动词在自由输入/旧接口里仍可被结算：熟络独处时 resolveVerb 能打开这一拍；不因菜单藏起就变成拒绝", () => {
    const out = resolveVerb({ verb: "crossline", ctx: ctx({ dark: true }) });
    expect(out.status).toBe("opened");
    expect(out.intent).toContain("靠近");
    expect(out.intent).not.toMatch(/不许写成|按她的性子/);
  });

  it("她不在场：只留观察与离开，“交谈”灰掉且结算也真的拦下（与互动抽屉同一口径）", () => {
    const absent = ctx({ stage: 2, dark: false, target: { ...ctx().target, present: false } });
    const m = buildVerbMenu(absent);
    const all = m.groups.flatMap((g) => g.verbs);
    expect(all.find((v) => v.id === "talk")?.enabled).toBe(false);
    expect(all.find((v) => v.id === "talk")?.reason).toBe("她不在这处，够不着。");
    expect(m.groups.flatMap((g) => g.verbs.filter((v) => v.enabled).map((v) => v.id))).toEqual(["look", "leave"]);
    const out = resolveVerb({ verb: "talk", ctx: absent });
    expect(out.status).toBe("refused");
    expect(out.line).toBe("她不在这处，够不着。");
  });
});

describe("v3.63.0 · 路由接线（读事实、写旧账）", () => {
  it("verbs 路由：resolveTies + depthFromFacts + trustBaseFromFacts + dark:true（恶意分类由界面收着）；事件写进 npcEvents", () => {
    const s = read("src/app/api/game/world/verbs/route.ts");
    expect(s).toContain("resolveTies(");
    expect(s).toContain("depthFromFacts(");
    expect(s).toContain("trustBaseFromFacts(");
    expect(s).toContain("dark: true");
    expect(s).toContain("verbEventFor(");
    expect(s).toContain("appendEvent(");
    // v3.70.0 候选1：改在队列里重读后的最新扩展上（patch），由 stateWriter 与状态字一次合并写回
    expect(s).toContain("if (nextEvents !== baseEvents) patch.npcEvents = nextEvents;");
    expect(s).toContain("buildVerbMenu(nextCtx)");
  });
  it("面板把事实理由收进内里：界面上不写「为什么是这一档」，关系只作短标签", () => {
    const s = read("src/components/game/saga/MarketVerbPanel.tsx");
    expect(s).toContain("packet?.target?.relation || packet?.relationLabel");
    expect(s).not.toContain("为什么是这一档");
    expect(s).not.toContain("stageWhy.join");
    expect(s).not.toContain("packet.recentFacts.join");
  });
});
