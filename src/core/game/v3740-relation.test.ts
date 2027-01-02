import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import {
  RELATION_AFFECTION_NEEDED,
  RELATION_TRUST_NEEDED,
  applyRelationDelta,
  attireRelationDelta,
  axisWords,
  buildRelationChatPrompt,
  chatRelationDelta,
  cleanRelationReply,
  deedRelationDelta,
  deedWeightOf,
  giftRelationDelta,
  deltaWords,
  imprisonRelation,
  moodOf,
  nextStepOf,
  normalizeRelationState,
  persuadeRelation,
  pressureOf,
  relationActingLine,
  relationGate,
  relationView,
  releaseRelation,
  seedRelationState,
  stockRelationReply,
  tickPressure,
  type RelationState,
} from "./relation-state";

const AT_LEAST_READY: RelationState = {
  axes: { affection: 61, trust: 56, desire: 20, fear: 8 },
  persuaded: false,
  imprisoned: false,
  pressure: 0,
  history: [],
  chat: [],
};

describe("v3.74.0 关系状态：说服线 / 囚禁线共用一份后端状态", () => {
  it("初始关系低于门槛；没好感与信任时调教被拦，并明说缺什么", () => {
    const s = seedRelationState({ affinity: 0, score: 0, stage: "acquaintance", bondKind: null });
    const gate = relationGate(s);
    expect(gate.allowed).toBe(false);
    expect(gate.reason).toContain("好感");
    expect(gate.reason).toContain("信任");
    expect(gate.reason).toContain("说服");
    expect(nextStepOf(s)).toContain("松口");
  });

  it("好感与信任都到了，但没亲口说服她 → 仍不能调教；说开并记住后才放行", () => {
    expect(relationGate(AT_LEAST_READY)).toMatchObject({ allowed: false, path: null });
    expect(relationGate(AT_LEAST_READY).reason).toContain("没被你说服");
    const res = persuadeRelation(AT_LEAST_READY, "我答应会护着你，不叫你受委屈。");
    expect(res.accepted).toBe(true);
    expect(res.next.persuaded).toBe(true);
    expect(res.next.persuasionNote).toContain("护着你");
    expect(res.next.persuadedAt).toBeTruthy();
    const gate = relationGate(res.next);
    expect(gate).toMatchObject({ allowed: true, path: "persuasion" });
    expect(nextStepOf(res.next)).toContain("调教");
    expect(relationActingLine(res.next, "青鸾")).toContain("答应过");
    expect(relationActingLine(res.next, "青鸾")).toContain("心甘情愿");
  });

  it("光说漂亮话没用：好感或信任不足时说服不收口，也不会记住", () => {
    const low = { ...AT_LEAST_READY, axes: { ...AT_LEAST_READY.axes, trust: 54 } };
    const res = persuadeRelation(low, "你信我。");
    expect(res.accepted).toBe(false);
    expect(res.next.persuaded).toBe(false);
    expect(res.next.persuasionNote).toBeUndefined();
  });

  it("囚禁线：不经说服也可以调教，但畏惧压过来、情分与信任掉、外界风声起", () => {
    const low = seedRelationState({ existing: null, affinity: 0, score: 0 });
    const jailed = imprisonRelation(low, "崖底石室", "2026-12-23T00:00:00.000Z");
    expect(jailed.imprisoned).toBe(true);
    expect(jailed.persuaded).toBe(false);
    expect(jailed.pressure).toBeGreaterThanOrEqual(15);
    expect(jailed.axes.fear).toBeGreaterThan(low.axes.fear);
    expect(jailed.axes.trust).toBeLessThan(low.axes.trust);
    expect(relationGate(jailed)).toMatchObject({ allowed: true, path: "captivity" });
    expect(moodOf(jailed).tone).toBe("tense");
    const line = relationActingLine(jailed, "青鸾");
    expect(line).toMatch(/不许写成主动迎合|不许写成欣然顺从|绝不写成心甘情愿/);
    expect(relateIsNotConsent(jailed)).toBe(true);
  });

  it("囚禁中不再接受说服；放她走后囚禁事实解除，重新要过好感/信任/说服三道门", () => {
    const jailed = imprisonRelation(AT_LEAST_READY, "崖底");
    expect(persuadeRelation(jailed, "听话。").accepted).toBe(false);
    const free = releaseRelation(jailed, "2026-12-23T01:00:00.000Z");
    expect(free.imprisoned).toBe(false);
    expect(free.persuaded).toBe(false);
    expect(free.axes.fear).toBeLessThan(jailed.axes.fear);
    expect(relationGate(free).allowed).toBe(false);
    expect(free.history.at(-1)?.kind).toBe("release");
  });

  it("外界压力分档：人前有人看着 / 暂时安全 / 有人起疑 / 快找来；囚禁越久越紧", () => {
    expect(pressureOf(AT_LEAST_READY, { occasion: "public" })).toContain("人前");
    expect(pressureOf(AT_LEAST_READY, { occasion: "private" })).toContain("暂时安全");
    const jailed = imprisonRelation(AT_LEAST_READY, "石室");
    expect(pressureOf({ ...jailed, pressure: 45 })).toContain("起疑");
    expect(pressureOf({ ...jailed, pressure: 75 })).toContain("找来");
  });
});

describe("v3.74.0 关系变化：衣装/调教/聊天都会推动关系轴并留下 Δ", () => {
  it("已说服后松褪衣裳 → 情动与好感涨；未过门槛时脱衣 → 畏惧涨、信任掉", () => {
    const persuaded = persuadeRelation(AT_LEAST_READY, "她答应了。").next;
    const warm = attireRelationDelta(persuaded, { action: "state", nextState: "half", slot: "outer" });
    expect(warm.undressing).toBe(true);
    expect(warm.delta.desire).toBeGreaterThan(0);
    expect(warm.delta.affection).toBeGreaterThan(0);
    const uneasy = attireRelationDelta(ATTireLow(), { action: "remove", slot: "top" });
    expect(uneasy.undressing).toBe(true);
    expect(uneasy.delta.fear).toBeGreaterThan(0);
    expect(uneasy.delta.trust).toBeLessThan(0);
    const clothOn = attireRelationDelta(ATTireLow(), { action: "wear", slot: "top" });
    expect(clothOn.undressing).toBe(false);
    expect(clothOn.delta.trust).toBe(1);
    expect(attireRelationDelta(ATTireLow(), { action: "state", nextState: "worn", slot: "top" }).delta).toEqual({ trust: 1, affection: 1 });
  });

  it("囚禁里松褪衣裳 → 畏惧与情动涨；调教 deed 偏畏惧，说服线偏情动", () => {
    const jailed = imprisonRelation(ATTireLow(), "石室");
    const shift = attireRelationDelta(jailed, { action: "remove", slot: "outer" });
    expect(shift.undressing).toBe(true);
    expect(shift.delta.fear).toBeGreaterThan(0);
    expect(shift.delta.desire).toBeGreaterThan(0);
    const deedJail = deedRelationDelta(jailed, "deed");
    expect(deedJail.delta.fear).toBeGreaterThan(0);
    const lightJail = deedRelationDelta(jailed, "deed", "stroke");
    const heavyJail = deedRelationDelta(jailed, "deed", "whip");
    expect(deedWeightOf("stroke")).toBe("light");
    expect(deedWeightOf("whip")).toBe("heavy");
    expect(Number(heavyJail.delta.fear || 0)).toBeGreaterThan(Number(lightJail.delta.fear || 0));
    expect(Number(heavyJail.delta.trust || 0)).toBeLessThan(0);
    expect(lightJail.note).not.toBe(heavyJail.note);
    const persuaded = persuadeRelation(AT_LEAST_READY, "好。").next;
    const deedWarm = deedRelationDelta(persuaded, "deed");
    expect(deedWarm.delta.desire).toBeGreaterThan(0);
    expect(deedWarm.delta.affection).toBeGreaterThan(0);
    expect(Number(deedRelationDelta(persuaded, "deed", "whip").delta.desire || 0)).toBeGreaterThan(Number(deedRelationDelta(persuaded, "deed", "stroke").delta.desire || 0));
    expect(deedRelationDelta(persuaded, "pose").delta).toEqual({});
    expect(deedRelationDelta(persuaded, "bind").delta).toEqual({});
  });

  it("聊天分软话、硬话与平常话：囚禁里软话卸惧、硬话加惧；说服线软话涨好感与信任", () => {
    const jailed = imprisonRelation(ATTireLow(), "石室");
    const gentle = chatRelationDelta(jailed, "别怕，我不会伤你。");
    expect(gentle.delta.fear).toBeLessThan(0);
    expect(gentle.delta.trust).toBeGreaterThan(0);
    const harsh = chatRelationDelta(jailed, "别想逃，闭嘴。");
    expect(harsh.delta.fear).toBeGreaterThan(0);
    expect(harsh.delta.trust).toBeLessThan(0);
    const persuaded = persuadeRelation(AT_LEAST_READY, "好。").next;
    const soft = chatRelationDelta(persuaded, "我陪着你。");
    expect(soft.delta.affection).toBeGreaterThan(0);
    expect(soft.delta.trust).toBeGreaterThan(0);
    const plain = chatRelationDelta(ATTireLow(), "今日风大。");
    expect(plain.delta.trust).toBe(1);
    expect(chatRelationDelta(persuaded, "我陪着你。", { repeat: 2 }).delta.trust).toBe(1);
    expect(chatRelationDelta(persuaded, "我陪着你。", { repeat: 3 }).delta).toEqual({});
    expect(deltaWords({ affection: 2, trust: -1, fear: 0 })).toEqual(["好感 ↑", "信任 ↓"]);
    expect(giftRelationDelta(persuaded, true, 7).delta).toEqual({ affection: 2, trust: 2 });
    expect(giftRelationDelta(persuaded, true, 2).delta).toEqual({ affection: 1, trust: 1 });
    expect(giftRelationDelta(persuaded, false, 7).delta).toEqual({});
    expect(giftRelationDelta(jailed, true, 7).delta).toEqual({});
  });

  it("applyRelationDelta 夹回 0–100、只记真正变动、日志只留最近 8 条；Δ 带回执", () => {
    const nearTop: RelationState = { ...ATTireLow(), axes: { affection: 99, trust: 1, desire: 0, fear: 100 } };
    const once = applyRelationDelta(nearTop, { affection: 5, trust: -5, desire: 2, fear: 5 }, "试一下", { at: "t", kind: "chat" });
    expect(once.changed).toEqual({ affection: 1, trust: -1, desire: 2 });
    expect(once.next.axes).toEqual({ affection: 100, trust: 0, desire: 2, fear: 100 });
    let s = once.next;
    for (let i = 0; i < 12; i++) s = applyRelationDelta(s, { trust: 1 }, `第${i}次`).next;
    expect(s.history.length).toBeLessThanOrEqual(8);
    expect(s.history.at(-1)?.text).toBe("第11次");
    expect(s.history.at(-1)?.deltas.trust).toBe(1);
  });

  it("旧存档夹值；关系台视图带四项体感、门槛、下一步、外界压力与可做动作", () => {
    const dirty = normalizeRelationState({ axes: { affection: 999, trust: -3, desire: "x", fear: 40 }, imprisoned: true, pressure: 500 });
    expect(dirty.axes).toEqual({ affection: 100, trust: 0, desire: 8, fear: 40 });
    expect(dirty.pressure).toBe(100);
    expect(dirty.imprisoned).toBe(true);
    const view = relationView(ATTireLow(), { occasion: "private" });
    expect(view.words).toHaveLength(4);
    expect(view.words.find((w) => w.id === "fear")?.word.length).toBeGreaterThan(2);
    expect(view.gate.allowed).toBe(false);
    expect(view.persuadeReady).toBe(false);
    expect(view.canImprison).toBe(true);
    expect(view.nextStep.length).toBeGreaterThan(4);
    expect(view.pressureLine).toContain("暂时安全");
    const readyView = relationView(AT_LEAST_READY);
    expect(readyView.persuadeReady).toBe(true);
    expect(readyView.canImprison).toBe(true);
    const selfView = relationView(AT_LEAST_READY, { isSelf: true });
    expect(selfView.mode).toBe("self");
    expect(selfView.canImprison).toBe(false);
  });

  it("囚禁里的风会走：聊一句、松一次衣、一次调教都把压力往前推，过 40 起疑、过 70 快找来", () => {
    const jailed = imprisonRelation(ATTireLow(), "石室");
    const start = jailed.pressure;
    const afterChat = tickPressure(jailed, "chat");
    expect(afterChat.pressure).toBe(start + 2);
    const afterDeed = tickPressure(jailed, "deed");
    expect(afterDeed.pressure).toBe(start + 4);
    const free = AT_LEAST_READY;
    expect(tickPressure(free, "chat")).toBe(free);
    let s = { ...jailed, pressure: 39 };
    s = tickPressure(s, "chat");
    expect(s.pressure).toBe(41);
    expect(s.history.at(-1)?.text).toContain("起疑");
    s = { ...s, pressure: 69 };
    s = tickPressure(s, "chat");
    expect(s.pressure).toBe(71);
    expect(s.history.at(-1)?.text).toContain("找来");
    expect(pressureOf(s)).toContain("找来");
    expect(nextStepOf(s)).toContain("放她走");
  });

  it("实时对话提示词：说明走哪条关系线、教她记住的答应、不许报数值；保底回话分三种走法", () => {
    const persuaded = persuadeRelation(AT_LEAST_READY, "我会护着你。").next;
    const prompt = buildRelationChatPrompt({ name: "青鸾", state: persuaded, attireLine: "外袍半褪", persona: "青丘的女剑修，嘴硬心软。", text: "冷不冷？" });
    expect(prompt.system).toContain("青鸾");
    expect(prompt.system).toContain("已经愿意亲近");
    expect(prompt.system).toContain("我会护着你");
    expect(prompt.system).toContain("外袍半褪");
    expect(prompt.system).toContain("她的底色：青丘的女剑修");
    expect(prompt.system).toContain("不要出现数值");
    expect(prompt.user).toContain("冷不冷");
    const jailed = imprisonRelation(ATTireLow(), "石室");
    const jailPrompt = buildRelationChatPrompt({ name: "青鸾", state: jailed, text: "听话。" });
    expect(jailPrompt.system).toContain("被对方关");
    expect(jailPrompt.system).toContain("不要写成心甘情愿");
    const doubleLocked = imprisonRelation(persuaded, "石室");
    expect(buildRelationChatPrompt({ name: "青鸾", state: doubleLocked, text: "听话。" }).system).not.toContain("我会护着你");
    const withRecent: RelationState = {
      ...jailed,
      chat: [
        { at: "t1", role: "you", text: "别怕。" },
        { at: "t2", role: "her", text: "……嗯。" },
      ],
      history: [{ at: "t1", kind: "chat", text: "她应了一声。", deltas: {} }],
    };
    const recentPrompt = buildRelationChatPrompt({ name: "青鸾", state: withRecent, text: "听话。" });
    expect(recentPrompt.system).toContain("最近说过的话");
    expect(recentPrompt.system).toContain("别怕。");
    expect(recentPrompt.system).toContain("最近发生的事");
    expect(recentPrompt.system).toContain("她应了一声。");
    expect(axisWords({ ...jailed, axes: { ...jailed.axes, desire: 80 } }).find((x) => x.id === "desire")?.word).not.toContain("迎上来");
    expect(axisWords({ ...jailed, axes: { ...jailed.axes, desire: 10 } }).find((x) => x.id === "desire")?.word).not.toContain("绷着");
    expect(stockRelationReply(jailed, "青鸾", "听话。")).toContain("青鸾");
    expect(stockRelationReply(persuaded, "青鸾", "嗯。")).toContain("挨近");
    expect(stockRelationReply(ATTireLow(), "青鸾", "嗯。")).toContain("退了半步");
    expect(cleanRelationReply("“回复：……我知道了。”", 40)).toContain("我知道了");
  });
});

describe("v3.74.0 接线：后端一道门，前端两种走法，右下角实时对话", () => {
  const root = process.cwd();
  const read = (rel: string) => fs.readFileSync(path.join(root, rel), "utf8").replace(/\r\n/g, "\n");
  const route = read("src/app/api/game/world/relation/route.ts");
  const verbsRoute = read("src/app/api/game/world/verbs/route.ts");
  const fullbody = read("src/app/api/game/world/fullbody/route.ts");
  const panel = read("src/components/game/saga/AttirePanel.tsx");
  const desk = read("src/components/game/saga/RelationDesk.tsx");
  const css = read("src/app/globals.css");

  it("关系路由：同一人物卡 relationState 走 stateWriter.updateSheets；四种动作与聊天都有落点", () => {
    expect(route).toContain("stateWriter.updateSheets");
    expect(route).toContain("relationState: st");
    expect(route).toContain('action === "chat"');
    expect(route).toContain('action === "persuade"');
    expect(route).toContain('action === "imprison"');
    expect(route).toContain('action === "release"');
    expect(route).toContain('action === "attire"');
    expect(route).toContain("buildRelationChatPrompt");
    expect(route).toContain("stockRelationReply");
    expect(route).toContain('kind: "promise"');
    expect(route).toContain('kind: "betray"');
    expect(route).toContain("appendEvent(ext.npcEvents");
    expect(route).toContain('tickPressure(st, "chat")');
    expect(route).toContain('tickPressure(nextState, "attire")');
    expect(route).toContain("persona: [sheet?.role, sheet?.background]");
    expect(route).toContain("把你想让她应下的话写出来");
    expect(verbsRoute).toContain("giftRelationDelta(cur, true, r.reactionOut.warmth)");
    expect(verbsRoute).toContain("relationState: applied.next");
    expect(route).not.toContain('action === "attireFeedback"');
  });

  it("全身路由：调教组先过 relationGate，没过按关系回绝；成功后落 relationState 并给反应加关系一句", () => {
    expect(fullbody).toContain("seedRelationState(");
    expect(fullbody).toContain("relationBlocked = def.group === \"deed\" && !gate.allowed");
    expect(fullbody).toContain("refusedBy: relationBlocked ? \"relation\" : will.level");
    expect(fullbody).toContain("deedRelationDelta(relationState, def.group, def.id)");
    expect(route).toContain("chatRelationDelta(cur, text, { repeat })");
    expect(route).toContain("const repeat = cur.chat.slice(-12)");
    expect(fullbody).toContain("relationState: nextRelation");
    expect(fullbody).toContain("relationActingLine(nextRelation, target)");
    expect(fullbody).toContain('willingnessLine: relationOverridesWill ? "" : withWillingnessTarget(will, target)');
    expect(fullbody).toContain('relPath === "captivity"');
    expect(fullbody).toContain("没有往你手边靠");
    expect(fullbody).toContain("relation: relationView(nextRelation");
    expect(fullbody).toContain("deedByRelation");
    expect(fullbody).toContain("tickPressure(appliedDelta.next, \"deed\")");
    expect(fullbody).toContain("relationOverridesWill");
    expect(fullbody).toContain("fallbackWill");
  });

  it("妆阁：右下角挂关系台；换装成功同步关系回声；调教门没开时显示原因而不摆一屏死按钮", () => {
    expect(panel).toContain('import { RelationDesk } from "./RelationDesk"');
    expect(panel).toContain("<RelationDesk");
    expect(panel).toContain("liveLine={liveLine}");
    expect(panel).toContain("onView={(v) => setRelView(v)}");
    expect(panel).toContain("if (res.relation) setRelView(res.relation)");
    expect(panel).not.toContain('action: "attire", cmd:');
    expect(panel).toContain("deedLocked");
    // 2026-12-26：v3.104 互动页重构后妆阁不再挂暗牢入口（职责纯净），改作封条
    expect(panel).not.toContain("at-dungeon-link");
    expect(panel).not.toContain("硬核调教已迁入暗牢");
    expect(panel).toContain("if (res.relation) setRelView(res.relation as RelationView)");
    expect(panel).toContain("rememberLine(res.reaction)");
    // 2026-12-26：暗牢跨场景入口已从妆阁移除（攻击/暗牢统一并入互动页），衣柜内不得再出现 onOpenDungeon 透传
    expect(panel).not.toContain("onOpenDungeon");
    // 2026-12-26：只钉界面不渲染 undefined 文本，不禁止类型标注里的 undefined
    expect(panel).not.toMatch(/>\s*undefined\s*</);
    expect(panel).not.toContain('"undefined"');
  });

  it("关系台：四条体感轴 + Δ 回执 + 两扇门 + 实时对话（输入、快捷话、等回、错误态）", () => {
    expect(desk).toContain("view.words.map");
    expect(desk).toContain("deltaWords");
    expect(desk).toContain("className=\"rd-persuade\"");
    expect(desk).toContain("className=\"rd-imprison\"");
    expect(desk).toContain("className=\"rd-imprison-yes\"");
    expect(desk).toContain("className=\"rd-release\"");
    expect(desk).toContain("能听我把话说完吗？");
    expect(desk).toContain("className=\"rd-input\"");
    expect(desk).toContain("她正在想怎么答");
    expect(desk).toContain("rd-flash");
    expect(desk).toContain("liveLine");
    expect(desk).toContain("aria-live=\"polite\"");
    expect(desk).toContain("className=\"rd-say-input\"");
    expect(desk).toContain("说到她心里");
    expect(desk).toContain("setPersuadeNote");
    expect(desk).toContain("liveAt > lastHerAt");
    expect(desk).not.toContain("http://");
  });

  it("样式：关系台固定在右栏底部、实底暖纸、轴条/气泡/拒绝态/减少动效齐全", () => {
    expect(css).toContain("v3.74.0 · 关系台");
    expect(css).toContain(".at-rel{flex:none;");
    expect(css).toContain(".rd-axes{display:grid;grid-template-columns:1fr 1fr");
    expect(css).toContain(".rd-bubble.is-her");
    expect(css).toContain(".rd-bubble.is-you");
    expect(css).toContain(".rd-typing-dots");
    expect(css).toContain(".at-care-lock{");
    expect(css).toContain("prefers-reduced-motion:reduce");
    expect(css).toContain(".rd-persuade:disabled");
    expect(css).toContain(".rd-send:disabled");
    expect(css).toContain(".rd-say-send");
  });
});

function ATTireLow(): RelationState {
  return seedRelationState({ existing: null, affinity: 2, score: 0, stage: "acquaintance", bondKind: null });
}

function relateIsNotConsent(state: RelationState): boolean {
  return state.persuaded === false && state.imprisoned === true;
}

// 保留常量引用，避免未使用导入被误删；门槛与纯函数同源。
void RELATION_AFFECTION_NEEDED;
void RELATION_TRUST_NEEDED;
