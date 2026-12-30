import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import {
  resolveSeclusion, interruptionOf, totalMonthsOf, formatDuration, cultivationRealmOf,
  SECLUSION_MAX_MONTHS, CULTIVATION_REALMS,
} from "./seclusion";
import {
  buildChroniclePrompt, parseChronicleAnswer, chronicleToWorldEvent, mergeChronicleEvents, normalizeChronicleKind,
} from "./world-chronicle";
import { normalizeWorldEvents } from "./world-events";
import {
  normalizeFactionLore, addFactionFacts, patchFactionLore, buildFactionCardView, deriveFactionContribution,
  buildFactionScoutPrompt, parseFactionFactsAnswer, buildFactionApplyPrompt, parseFactionApplyAnswer,
  renderFactionKnowledgeForPrompt, standingOf, pushFactionApplication, FACTION_FACT_MAX,
} from "./faction-lore";
import { normalizeThreads } from "./world-inbox";
import { parseExtensions, serializeExtensions, inheritCrossChapterMemory, mergeExtensions } from "./session-extensions";
import { normalizeDistortion, isWorthGossip, recentPlayerChats, GOSSIP_RULES } from "./world-gossip";
import { buildNpcDramaPrompt, parseNpcDramaAnswer } from "./world-npc-drama";
import { deriveKarmaLedger, buildKarmaContext } from "./karma-ledger";

const root = path.resolve(__dirname, "../../..");
const read = (rel: string) => fs.readFileSync(path.join(root, rel), "utf8");
const FULL = { guards: true, wards: true, pills: true };
const NONE = { guards: false, wards: false, pills: false };

describe("闭关 v3.41.0：按月、真成长、真岁月", () => {
  it("月数换算与时长文案", () => {
    expect(totalMonthsOf(11)).toBe(132);
    expect(totalMonthsOf(0, 3)).toBe(3);
    expect(totalMonthsOf(1, 2)).toBe(14);
    expect(totalMonthsOf(999)).toBe(SECLUSION_MAX_MONTHS);
    expect(totalMonthsOf(0, 0)).toBe(1);
    expect(formatDuration(3)).toBe("3 个月");
    expect(formatDuration(27)).toBe("2 年 3 个月");
    expect(formatDuration(132)).toBe("11 年");
  });

  it("闭关 11 年：真的过了 11 年，修为点与年龄都实打实往上涨", () => {
    const out = resolveSeclusion({ totalMonths: 132, ageYears: 20, lifespanYears: 200, prep: FULL, threats: [], seed: 1, day: 100 });
    expect(out.kind).toBe("completed");
    expect(out.yearsElapsed).toBe(11);
    expect(out.monthsElapsed).toBe(132);
    expect(out.newDay).toBe(100 + 132 * 30);
    expect(out.ageAfter).toBe(31);
    // 万全 15 点/年 × 1.2（辟谷丹药）= 18 点/年 → 11 年 198 点
    expect(out.cultivationGain).toBe(198);
    expect(cultivationRealmOf(198).realm).toBe("筑基");
    expect(out.diary.join("")).toContain("收功出关");
  });

  it("只闭 3 个月也行：按月计息，不是按年取整", () => {
    const out = resolveSeclusion({ months: 3, ageYears: 30, lifespanYears: 500, prep: NONE, threats: [], seed: 2, day: 50 });
    expect(out.kind).toBe("completed");
    expect(out.monthsElapsed).toBe(3);
    expect(out.yearsElapsed).toBe(0);
    expect(out.extraMonths).toBe(3);
    expect(out.newDay).toBe(50 + 90);
    expect(out.ageAfter).toBe(30.3);
    // 无丹药 12 点/年 → 3 个月 3 点
    expect(out.cultivationGain).toBe(3);
  });

  it("寿元按月算：剩 2 年 6 个月，求闭 5 年 → 第 30 个月坐化", () => {
    const out = resolveSeclusion({ years: 5, ageYears: 97, lifespanYears: 100, prep: FULL, threats: [], seed: 1, day: 1 });
    expect(out.kind).toBe("died");
    expect(out.monthsElapsed).toBe(36);
    expect(out.yearsElapsed).toBe(3);
    expect(out.ageAfter).toBe(100);
    expect(out.deathMonth).toBe(36);
  });

  it("有人盯、没备齐：以月为单位被打断（第几月、谁）", () => {
    const intr = interruptionOf({ totalMonths: 132, prep: { guards: true, wards: false, pills: false }, threats: [{ label: "神君", weight: 2 }], seed: 9 });
    expect(intr).not.toBeNull();
    expect(intr!.month).toBeGreaterThanOrEqual(1);
    expect(intr!.month).toBeLessThanOrEqual(132);
    expect(intr!.year).toBe(Math.ceil(intr!.month / 12));
    const out = resolveSeclusion({ totalMonths: 132, ageYears: 20, lifespanYears: 500, prep: { guards: true, wards: false, pills: false }, threats: [{ label: "神君", weight: 2 }], seed: 9, day: 1 });
    expect(out.kind).toBe("interrupted");
    expect(out.monthsElapsed).toBeLessThan(132);
    expect(out.cultivationGain).toBeGreaterThan(0);
  });

  it("修为境界门槛", () => {
    expect(cultivationRealmOf(0).realm).toBe("炼气");
    expect(cultivationRealmOf(119).realm).toBe("炼气");
    expect(cultivationRealmOf(120).realm).toBe("筑基");
    expect(cultivationRealmOf(5400).realm).toBe("炼虚");
    expect(cultivationRealmOf(5600).realm).toBe("合体");
    expect(cultivationRealmOf(999999).realm).toBe(CULTIVATION_REALMS[CULTIVATION_REALMS.length - 1].name);
    expect(cultivationRealmOf(150).progressPct).toBeGreaterThan(0);
  });
});

describe("世情大事记 v3.41.0", () => {
  it("kind 归一；提示词只认天下大事、平常可以空手", () => {
    expect(normalizeChronicleKind("leader")).toBe("leader");
    expect(normalizeChronicleKind("宗主更替")).toBe("leader");
    expect(normalizeChronicleKind("宗门开战")).toBe("war");
    expect(normalizeChronicleKind("气运出世")).toBe("omen");
    expect(normalizeChronicleKind("发现秘境")).toBe("realm");
    expect(normalizeChronicleKind("???")).toBe("other");
    const pr = buildChroniclePrompt({ bookName: "白兔炉鼎", factions: [{ name: "玄天神宫", leader: "墨渊", members: ["青鸾", "周伯"] }], elapsedLabel: "闭关 11 年", max: 3, expectChange: true });
    expect(pr.system).toContain("leader");
    expect(pr.system).toContain("realm");
    expect(pr.system).toContain("绝不硬凑");
    expect(pr.user).toContain("玄天神宫（首领：墨渊）");
    expect(pr.user).toContain("至少写 1 条");
    expect(pr.user).toContain("闭关 11 年");
    const quiet = buildChroniclePrompt({ bookName: "x", factions: [], elapsedLabel: "这一拍" });
    expect(quiet.user).toContain("绝大多数时候没有真正的大事");
  });

  it("解析：丢坏条目、截断过长、势力名不在名单则清空、最多 3 条；坏 JSON 返回空", () => {
    const raw = "```json\n" + JSON.stringify({
      events: [
        { kind: "leader", title: "玄天神宫换了主人", detail: "墨渊闭关不出，青鸾暂摄宫务。", faction: "玄天神宫", newLeader: "青鸾", place: "玄天神宫", scale: 3 },
        { kind: "realm", title: "东海现古冢", detail: "渔民见海眼裂开，古冢浮出。", newPlace: "东海古冢", scale: 2 },
        { kind: "war", title: "", detail: "空标题要丢" },
        { kind: "war", title: "魔域来犯", detail: "厉无殇点兵。", faction: "不存在的势力" },
        { kind: "omen", title: "气运易主", detail: "天象赤红。", scale: 9 },
        { kind: "other", title: "第五条", detail: "超过三条要丢" },
      ],
    }) + "\n```";
    const out = parseChronicleAnswer(raw, ["玄天神宫"]);
    expect(out).toHaveLength(3);
    expect(out[0]).toMatchObject({ kind: "leader", faction: "玄天神宫", newLeader: "青鸾", scale: 3 });
    expect(out[1]).toMatchObject({ kind: "realm", newPlace: "东海古冢" });
    expect(out[2].faction).toBeUndefined();
    expect(out[2].kind).toBe("war");
    expect(out[2].scale).toBe(2);
    expect(parseChronicleAnswer("不是 JSON")).toEqual([]);
    expect(parseChronicleAnswer('{"events":[]}')).toEqual([]);
  });

  it("草稿 → WorldEvent：importance major、scope 随规模、带 chronicle 与 effects；normalize 保留它", () => {
    const d = parseChronicleAnswer(JSON.stringify({ events: [{ kind: "leader", title: "玄天神宫换主", detail: "青鸾摄政。", faction: "玄天神宫", newLeader: "青鸾", scale: 3, place: "玄天神宫" }] }), ["玄天神宫"])[0];
    const ev = chronicleToWorldEvent(d, { round: 7, tick: 3, day: 4342, source: "seclusion" });
    expect(ev.importance).toBe("major");
    expect(ev.scope).toBe("global");
    expect(ev.source).toBe("chronicle:seclusion");
    expect(ev.text).toContain("宗主更替｜玄天神宫换主");
    expect(ev.chronicle?.newLeader).toBe("青鸾");
    expect(ev.effects?.[0]).toEqual({ path: "faction.玄天神宫.leader", value: "青鸾" });
    const norm = normalizeWorldEvents([ev]);
    expect(norm).toHaveLength(1);
    expect(norm[0].chronicle?.title).toBe("玄天神宫换主");
    expect(norm[0].importance).toBe("major");
  });

  it("合并去重；旧事保留", () => {
    const d = { kind: "war" as const, title: "两宗开战", detail: "打起来了。", scale: 2 as const };
    const a = chronicleToWorldEvent(d, { round: 1, tick: 1, day: 1 });
    const b = chronicleToWorldEvent({ ...d, title: "另一场仗" }, { round: 1, tick: 1, day: 1 });
    const merged = mergeChronicleEvents([a], [a, b]);
    expect(merged).toHaveLength(2);
  });
});

describe("势力认知卡与语义加入 v3.41.0", () => {
  it("认知卡：开局只有名字与门中人；首领/自称/外人眼里/门规逐条补全", () => {
    let lore = normalizeFactionLore([{ name: "玄天神宫", facts: [{ text: "门规森严，擅闯者废去修为", kind: "self" }] }, { name: "", bad: true }]);
    expect(lore).toHaveLength(1);
    expect(standingOf("玄天神宫", [], lore)).toBe("none");
    lore = patchFactionLore(lore, "玄天神宫", { leader: "墨渊", outsiderView: "外人说玄天神宫是神仙府邸，实则规矩压死人。" }, 3);
    lore = addFactionFacts(lore, "玄天神宫", [{ text: "门规森严，擅闯者废去修为", kind: "self" }, { text: "宫里有药庐与藏经阁两处紧要地界", kind: "outsider" }], 3);
    expect(lore[0].facts.filter((f) => f.text === "门规森严，擅闯者废去修为")).toHaveLength(1);
    expect(lore[0].facts.length).toBe(2);
    lore = pushFactionApplication(lore, "玄天神宫", { round: 4, decision: "trial", reason: "先办成一件事", task: "把藏经阁失窃的残页寻回" });
    expect(standingOf("玄天神宫", [], lore)).toBe("trial");
    const view = buildFactionCardView({
      info: { name: "玄天神宫", members: ["墨渊", "青鸾", "周伯"], leaders: ["墨渊"] },
      lore, mine: [], playerName: "阮白", knownNames: ["阮白", "青鸾"], events: [], socialLog: [], promises: [],
    });
    expect(view.leader).toBe("墨渊");
    expect(view.knownMembers).toEqual(["青鸾"]);
    expect(view.standing).toBe("trial");
    expect(view.lorePct).toBe(60);
    expect(view.contribution).toBe(0);
    expect(renderFactionKnowledgeForPrompt("阮白", [], lore)).toBe("");
    // 长列表封顶
    let many = lore;
    for (let i = 0; i < FACTION_FACT_MAX + 5; i++) many = addFactionFacts(many, "玄天神宫", [{ text: `第 ${i} 条门内见闻` }], 5);
    expect(normalizeFactionLore(many)[0].facts.length).toBeLessThanOrEqual(FACTION_FACT_MAX);
  });

  it("功绩只从真事里算：帮、守诺、交易、社交流水；无关的人不算", () => {
    const res = deriveFactionContribution({
      factionName: "玄天神宫", members: ["墨渊", "青鸾"], playerName: "阮白",
      events: [
        { kind: "help", who: ["阮白", "青鸾"], round: 3, weight: "notable", line: "阮白替青鸾挡了一剑" },
        { kind: "gift", who: ["阮白", "墨渊"], round: 4, weight: "minor", line: "阮白赠墨渊半包药材" },
        { kind: "fight", who: ["阮白", "青鸾"], round: 5, weight: "notable", line: "吵了一架" },
        { kind: "help", who: ["阮白", "谢长歌"], round: 6, weight: "notable", line: "帮的是外人" },
      ],
      socialLog: [
        { round: 7, actor: "阮白", target: "青鸾", verb: "teach", outcome: "ok", text: "教青鸾识字" },
        { round: 8, actor: "阮白", target: "周伯", verb: "help", outcome: "ok", text: "帮周伯搬东西" },
      ],
      promises: [
        { by: "阮白", to: "墨渊", what: "替他守着药庐", status: "kept", madeRound: 9 },
        { by: "阮白", to: "墨渊", what: "没做到的事", status: "open", madeRound: 10 },
      ],
    });
    expect(res.deeds.map((d) => d.line).join("|")).toContain("阮白替青鸾挡了一剑");
    expect(res.deeds.find((d) => d.line.includes("挡了一剑"))!.points).toBe(8);
    expect(res.deeds.find((d) => d.line.includes("半包药材"))!.points).toBe(2);
    expect(res.deeds.some((d) => d.line.includes("帮的是外人"))).toBe(false);
    expect(res.deeds.some((d) => d.line.includes("周伯"))).toBe(false);
    expect(res.deeds.find((d) => d.line.includes("守诺"))!.points).toBe(10);
    expect(res.points).toBe(8 + 2 + 4 + 10);
    expect(deriveFactionContribution({ factionName: "x", members: ["墨渊"], playerName: "阮白", events: [] }).points).toBe(0);
  });

  it("打听：不是门里人只打听外人眼里；门里人才问得到门内自述", () => {
    const out = buildFactionScoutPrompt({ playerName: "阮白", round: 3, standing: "none", faction: { name: "玄天神宫", leader: "墨渊", members: ["墨渊", "青鸾"], facts: ["宫规极严"] } });
    expect(out.system).toContain("还不是门里的人");
    expect(out.system).toContain("外人眼里");
    expect(out.user).toContain("宫规极严");
    const inside = buildFactionScoutPrompt({ playerName: "阮白", round: 3, standing: "member", faction: { name: "玄天神宫", leader: "墨渊", members: ["墨渊"], facts: [] } });
    expect(inside.system).toContain("已经是门里的人");
    expect(inside.system).toContain("门内自述");
    const got = parseFactionFactsAnswer("```json\n{\"facts\":[{\"text\":\"玄天神宫收人先看根骨，不收来历不明的\",\"kind\":\"outsider\"},{\"text\":\"玄天神宫收人先看根骨，不收来历不明的\",\"kind\":\"outsider\"},\"掌门常年闭关，宫中事多由大侍女打理。\",{\"text\":\"第三条不要\"}]}\n```");
    expect(got.length).toBe(2);
    expect(got[0].kind).toBe("outsider");
    expect(parseFactionFactsAnswer("乱写的")).toEqual([]);
  });

  it("投帖裁断：收（位阶只能给到亲传）/ 给差事考核 / 不收；解析坏回复给 null", () => {
    const pr = buildFactionApplyPrompt({
      playerName: "阮白", round: 5, note: "我想加入你们。", recentNarrative: "她醒在丹房。",
      faction: { name: "玄天神宫", leader: "墨渊", members: ["墨渊", "青鸾"], selfImage: "神宫规矩压人", facts: [] },
      playerSheet: { title: "太阴炉鼎之体", background: "昏睡在丹房榻上" }, relations: [], 
    });
    expect(pr.system).toContain("玩家不是上帝");
    expect(pr.system).toContain("trial");
    expect(pr.user).toContain("没有任何渊源");
    expect(pr.user).toContain("我想加入你们。");
    const acc = parseFactionApplyAnswer('{"decision":"accepted","rank":"掌门","reason":"留下吧。","task":""}');
    expect(acc).toMatchObject({ decision: "accepted", rank: "外门弟子" });
    expect(parseFactionApplyAnswer('{"decision":"accepted","rank":"内门弟子","reason":"破例收你。"}')).toMatchObject({ rank: "内门弟子" });
    const trial = parseFactionApplyAnswer('{"decision":"trial","reason":"先看看你的成色。","task":"把失窃的残页寻回"}');
    expect(trial).toMatchObject({ decision: "trial", task: "把失窃的残页寻回" });
    expect(parseFactionApplyAnswer('{"decision":"rejected","reason":"来历不明，不收。"}')).toMatchObject({ decision: "rejected" });
    expect(parseFactionApplyAnswer("我拒绝回答")).toBeNull();
    expect(parseFactionApplyAnswer('{"decision":"maybe"}')).toBeNull();
  });

  it("势力认知跨章携带、读写往返", () => {
    const raw: any = { factionLore: [{ name: "青阳宗", selfImage: "正道魁首", facts: [{ text: "门人皆着青衫", kind: "outsider" }], applications: [] }] };
    const ext = parseExtensions(raw);
    expect(ext.factionLore?.[0].name).toBe("青阳宗");
    expect(serializeExtensions(ext).factionLore?.[0].selfImage).toBe("正道魁首");
    expect(inheritCrossChapterMemory(raw).factionLore?.[0].name).toBe("青阳宗");
    const merged = mergeExtensions({ clock: { day: 3, period: 0 } }, { factionLore: ext.factionLore });
    expect(parseExtensions(merged).factionLore?.[0].name).toBe("青阳宗");
  });
});

describe("传音失真与降噪（v3.39.0 既有，复核）", () => {
  it("失真归一与转述材料只取主角说出去的重话", () => {
    expect(normalizeDistortion("夸大")).toBe("exaggerate");
    expect(normalizeDistortion("急报")).toBe("urgent");
    expect(normalizeDistortion("mock")).toBe("mock");
    expect(isWorthGossip("今天天气不错")).toBe(false);
    expect(isWorthGossip("我跑了，神君有没有追我")).toBe(true);
    const threads = normalizeThreads([
      { id: "t1", kind: "dm", with: "青鸾", members: ["阮白", "青鸾"], topic: "旧事", intent: "chat", status: "open", openedRound: 1, lastRound: 3, turns: 2, resolved: false, messages: [
        { id: "m1", from: "阮白", round: 3, text: "我跑了，你替我瞒着神君。", by: "player" },
        { id: "m2", from: "青鸾", round: 3, text: "你跑不掉的。", by: "npc" },
      ] } as any,
    ]);
    const lines = recentPlayerChats(threads, "阮白");
    expect(lines).toHaveLength(1);
    expect(lines[0].to).toBe("青鸾");
    expect(lines[0].text).toContain("我跑了");
    expect(GOSSIP_RULES.join("")).toContain("传音要少而准");
  });

  it("传音房产出失真、暗中图谋、新地点/物品/气运", () => {
    const raw = JSON.stringify([
      { from: "青鸾", to: "墨渊", text: "她已经起疑，正收拾细软要跑。", why: "急报", distortion: "urgent", plot: { target: "阮白", goal: "盯着她，她一跑就拿下", allies: ["青鸾"] }, place: "后山药庐", item: "半张残页", aura: { name: "劫数临头", desc: "近来诸事不顺" } },
    ]);
    const out = parseNpcDramaAnswer(raw, ["青鸾", "墨渊", "阮白", "神君"]);
    expect(out).toHaveLength(1);
    expect(out[0].distortion).toBe("urgent");
    expect(out[0].plot).toMatchObject({ target: "阮白", goal: "盯着她，她一跑就拿下" });
    expect(out[0].place).toBe("后山药庐");
    expect(out[0].item).toBe("半张残页");
    expect(out[0].aura?.name).toBe("劫数临头");
  });
});

describe("v3.41.0 接线：可玩性不再能靠按钮刷", () => {
  it("因果账只读：路由不写手改状态；引擎不再套手标覆盖；提示词写明不由按钮说了算", () => {
    const route = read("src/app/api/game/world/karma/route.ts");
    expect(route).not.toContain("karmaSettled: settled");
    expect(route).not.toContain("const nextExt = mergeExtensions(session.extensions, { karmaSettled");
    expect(route).toContain("不能手改");
    expect(route).toContain("status: 403");
    const engine = read("src/core/game/game-engine.ts");
    expect(engine).not.toContain("applyKarmaOverrides(");
    const promise = { id: "p1", by: "阮白", to: "墨渊", what: "替他守着药庐", madeRound: 1, dueRound: 4, status: "open", condition: "", knownBy: [] };
    const ledger = deriveKarmaLedger({ promises: [promise as never], events: [], socialLog: [], links: [] });
    const ctx = buildKarmaContext(ledger, "阮白", 2);
    expect(ctx).toContain("不由玩家点一下按钮");
    expect(ctx).toContain("守着药庐");
  });

  it("幕后台与势力路由：点一下加入 / 记功 +20 都停用；投帖必须经过裁断", () => {
    const board = read("src/app/api/game/world/board/route.ts");
    expect(board).not.toContain('action === "faction-join"');
    expect(board).not.toContain('action === "faction-contribute"');
    expect(board).not.toContain("contributeTo(");
    expect(board).toContain("export async function POST()");
    const fac = read("src/app/api/game/world/faction/route.ts");
    expect(fac).toContain("parseFactionApplyAnswer(raw)");
    expect(fac).toContain('if (decision.decision === "accepted")');
    expect(fac).toContain("deriveFactionContribution");
    expect(fac).toContain("buildFactionScoutPrompt");
    expect(fac).not.toContain('"faction-join"');
  });

  it("闭关路由：按月、查真实三样、写修为与年岁、出关带世界大事", () => {
    const secl = read("src/app/api/game/world/seclusion/route.ts");
    expect(secl).toContain("totalMonthsOf(body?.years, body?.months, body?.totalMonths)");
    expect(secl).toContain("body?.guards === true && !avail.guards.ok");
    expect(secl).toContain("ps.cultivation = { points: newPoints, realm: realmInfo.realm }");
    expect(secl).toContain("ps.ageYears = outcome.ageAfter");
    expect(secl).toContain("ps.background = `${prefix}${oldBg}`");
    expect(secl).toContain("buildChroniclePrompt(");
    expect(secl).toContain("mergeChronicleEvents(existingEvents, incoming)");
    expect(secl).toContain("expectChange: outcome.monthsElapsed >= 12");
    expect(secl).toContain("prisma.gameState.update({ where: { id: ins.stateId }, data: { items: nextItems as any } })");
    expect(secl).toContain("prisma.gameSaga.update({ where: { id: session.sagaId }, data: { characterSheets: nextSheets as any } })");
    const engine = read("src/core/game/game-engine.ts");
    expect(engine).toContain("advancePlots(rawExt.plots, 1)");
  });

  it("界面：势力独立页签、因果账无「已清」按钮、闭关有月数输入与真实准备说明", () => {
    const ui = read("src/components/game/saga/PlaybookPanel.tsx");
    expect(ui).toContain('["faction", "势力"]');
    expect(ui).toContain("scope=archive");
    expect(ui).not.toContain('post("/api/game/world/faction"');
    expect(ui).not.toMatch(/商议入门|申请拜入|打听门派|招人|闯山|立新门|造领|挂失/);
    const business = read("src/components/game/saga/SectBusiness.tsx");
    expect(business).toContain("申请拜入");
    expect(business).toContain('send("apply")');
    const land = read("src/components/game/saga/SectLand.tsx");
    expect(land).toContain("打听门派");
    expect(land).toContain('action: "scout"');
    expect(ui).not.toContain("投帖自荐");
    expect(ui).not.toContain("已取消远程帖子");
    expect(ui).not.toContain("加入不由你说了算");
    expect(ui).not.toContain("认知丰满度");
    expect(ui).not.toContain("记功 +20");
    expect(ui).not.toContain('action: "faction-join"');
    expect(ui).not.toContain('action: "faction-contribute"');
    expect(ui).not.toContain('status: "settled"');
    expect(ui).not.toContain("改回未了");
    // 包 3：洞府已迁移至独立 CaveDwellingPanel（由庭院与宗门共用挂载），恩怨簿统一入口
    expect(ui).toContain("洞府");
    expect(ui).toContain("CaveDwellingPanel");
    expect(ui).toContain("恩怨簿");
    const cave = read("src/components/game/saga/CaveDwellingPanel.tsx");
    expect(cave).toContain("cave-dwelling-panel");
    expect(cave).toContain("参悟");
    expect(cave).toContain("虚空悟道");
  });

  it("世情只留真正的大事：路由过滤 major，界面标签改「世情」", () => {
    const feed = read("src/app/api/game/world/feed/route.ts");
    expect(feed).toContain('if (w.importance !== "major") continue;');
    expect(feed).toContain("([] as NonNullable<typeof ext.chatMemos>)");
    const wf = read("src/components/game/saga/WorldFeed.tsx");
    expect(wf).toContain('{ key: "event", label: "世情" }');
  });
});
