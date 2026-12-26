import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { defaultAttire, normalizeAttire, attireContextLine, wearItem } from "./attire";
import {
  ATTACK_METHODS,
  BODY_PARTS,
  applyAttack,
  attackEventLine,
  attackGate,
  bodyPartOf,
  buildAttackPrompt,
  methodOf,
  normalizeCustomMethods,
  parseAttackReaction,
  powerOf,
  stockAttackReaction,
  woundLine,
} from "./body-attack";
import { FULLBODY_ACTIONS, fullbodyReactionHint, stockFullbodyReaction } from "./fullbody";

const ROOT = path.resolve(__dirname, "../../..");
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), "utf8");

describe("v3.54.0 · 攻击模式核心（body-attack）", () => {
  it("八个部位齐全，四个内置手法各有 kind", () => {
    expect(BODY_PARTS.map((p) => p.id)).toEqual(["leftHand", "rightHand", "leftFoot", "rightFoot", "leftArm", "rightArm", "leftLeg", "rightLeg"]);
    expect(BODY_PARTS.map((p) => p.label)).toEqual(["左手", "右手", "左脚", "右脚", "左臂", "右臂", "左腿", "右腿"]);
    expect(ATTACK_METHODS.map((m) => m.label)).toEqual(["废掉", "砍下", "折断", "贯穿"]);
    expect(methodOf("sever")?.kind).toBe("sever");
    expect(bodyPartOf("nope")).toBeNull();
  });

  it("门槛：不能对自己下手；没被制住、实力也差得不够远 → 落不实", () => {
    const a = defaultAttire();
    expect(attackGate({ isSelf: true, targetAttire: a }).allowed).toBe(false);
    const r = attackGate({ isSelf: false, targetAttire: a, attackerSheet: { power: 60 }, targetSheet: { power: 50 } });
    expect(r.allowed).toBe(false);
    expect(r.reason).toContain("落不实");
  });

  it("门槛：被束缚 → 可下手（control）", () => {
    const a = normalizeAttire({ ...defaultAttire(), restraints: ["rope"] });
    const r = attackGate({ isSelf: false, targetAttire: a, attackerSheet: { power: 1 }, targetSheet: { power: 999 } });
    expect(r.allowed).toBe(true);
    expect(r.via).toBe("control");
    expect(r.controlled).toBe(true);
  });

  it("门槛：被摆成压制姿态（双腿大张 / 弯腰翘起 / 跪伏…）→ 可下手", () => {
    for (const pose of ["spread", "bend", "prostrate", "lie"]) {
      const a = normalizeAttire({ ...defaultAttire(), pose });
      expect(attackGate({ isSelf: false, targetAttire: a }).allowed, pose).toBe(true);
    }
    expect(attackGate({ isSelf: false, targetAttire: normalizeAttire({ ...defaultAttire(), pose: "stand" }) }).allowed).toBe(false);
  });

  it("门槛：实力差距极大（战力 ≥ 2.5 倍）→ 硬来（gap）；读不出战力就不行", () => {
    const a = defaultAttire();
    expect(attackGate({ isSelf: false, targetAttire: a, attackerSheet: { 战力: "300" }, targetSheet: { 战力: "100" } }).via).toBe("gap");
    expect(attackGate({ isSelf: false, targetAttire: a, attackerSheet: { power: 250 }, targetSheet: { power: 100 } }).allowed).toBe(true);
    expect(attackGate({ isSelf: false, targetAttire: a, attackerSheet: { power: 240 }, targetSheet: { power: 100 } }).allowed).toBe(false);
    expect(attackGate({ isSelf: false, targetAttire: a }).allowed).toBe(false);
    expect(powerOf({ stats: { strength: 42 } })).toBe(42);
  });

  it("落伤：废掉左手 → 写进 wounds（不可变），同一部位新伤覆盖旧伤，别处保留", () => {
    const a = defaultAttire();
    const r1 = applyAttack(a, { partId: "leftHand", method: ATTACK_METHODS[0], now: 1000 });
    expect(r1.ok).toBe(true);
    if (!r1.ok) return;
    expect(a.wounds).toBeUndefined();
    expect(r1.wound).toMatchObject({ part: "leftHand", partLabel: "左手", method: "废掉", kind: "cripple", at: 1000 });
    expect(r1.line).toBe("废掉左手");
    const r2 = applyAttack(r1.attire, { partId: "rightFoot", method: ATTACK_METHODS[1], now: 2000 });
    if (!r2.ok) return;
    expect(r2.attire.wounds?.map(woundLine)).toEqual(["废掉左手", "砍下右脚"]);
    const r3 = applyAttack(r2.attire, { partId: "leftHand", method: ATTACK_METHODS[2], now: 3000 });
    if (!r3.ok) return;
    expect(r3.attire.wounds?.length).toBe(2);
    expect(r3.attire.wounds?.find((w) => w.part === "leftHand")?.method).toBe("折断");
    expect(applyAttack(a, { partId: "tail", method: ATTACK_METHODS[0] }).ok).toBe(false);
  });

  it("伤活在人物卡上：normalizeAttire 保留，穿脱不冲掉，叙事段看得见", () => {
    const r = applyAttack(defaultAttire(), { partId: "rightArm", method: ATTACK_METHODS[1], now: 5000 });
    if (!r.ok) return;
    const n = normalizeAttire(JSON.parse(JSON.stringify(r.attire)));
    expect(n.wounds?.[0]).toMatchObject({ part: "rightArm", partLabel: "右臂", method: "砍下", kind: "sever" });
    const worn = wearItem(n, "outer", "素色外袍");
    expect(worn.wounds?.length).toBe(1);
    expect(attireContextLine("阮白", r.attire)).toContain("伤：砍下右臂");
    expect(normalizeAttire({ wounds: [{ partLabel: "左手" }] }).wounds).toBeUndefined();
  });

  it("自定义手法：归一、去无效、上限 12", () => {
    const raw = Array.from({ length: 15 }, (_, i) => ({ label: `手${i}`, kind: i === 0 ? "sever" : "weird" }));
    const list = normalizeCustomMethods(raw);
    expect(list.length).toBe(12);
    expect(list[0].kind).toBe("sever");
    expect(list[1].kind).toBe("other");
    expect(list[0].desc).toContain("手0");
    expect(normalizeCustomMethods([{ label: "  " }, null, 1])).toEqual([]);
  });

  it("事件句、提示词、回执解析与保底", () => {
    const r = applyAttack(defaultAttire(), { partId: "rightFoot", method: ATTACK_METHODS[1], now: 1 });
    if (!r.ok) return;
    expect(attackEventLine("阮白", "顾砚", false, r.wound)).toBe("阮白对顾砚——砍下右脚");
    expect(attackEventLine("阮白", "阮白", true, r.wound)).toBe("阮白对自己——砍下右脚");
    const pr = buildAttackPrompt({ me: "阮白", target: "顾砚", isSelf: false, bondLabel: "道侣", actionLine: "阮白对顾砚——砍下右脚", attireLine: "【衣着】素色外袍", persona: "清冷剑修", round: 3, methodDesc: "齐根斩断" });
    expect(pr.system).toContain("第一人称");
    expect(pr.system).toContain("齐根斩断");
    expect(pr.system).toContain("不许套话");
    expect(pr.user).toContain("道侣");
    expect(pr.user).toContain("砍下右脚");
    expect(pr.user).toContain("素色外袍");
    const parsed = parseAttackReaction('```json\n{"npcSay":"我的脚——！","npcBody":"血涌出来，她跪倒。","mood":"剧痛"}\n```');
    expect(parsed?.npcSay).toBe("我的脚——！");
    expect(parseAttackReaction("不是 JSON")).toBeNull();
    const sev = stockAttackReaction(r.wound, "顾砚", false);
    const cri = stockAttackReaction({ partLabel: "右手", method: "废掉", kind: "cripple" }, "顾砚", false);
    expect(sev.npcSay).toContain("右脚");
    expect(cri.npcSay).toContain("右手");
    expect(sev.npcBody).not.toBe(cri.npcBody);
  });
});

describe("v3.54.0 · 全身玩法不再通用反应", () => {
  it("43 个动作都有各自的着力点提示，进提示词", () => {
    expect(FULLBODY_ACTIONS.length).toBe(44);
    const hints = FULLBODY_ACTIONS.map((d) => fullbodyReactionHint(d));
    expect(hints.every((h) => h.length >= 4)).toBe(true);
    expect(new Set(hints).size).toBe(44);
    expect(fullbodyReactionHint(FULLBODY_ACTIONS.find((d) => d.id === "wax")!)).toContain("热蜡");
    expect(fullbodyReactionHint(FULLBODY_ACTIONS.find((d) => d.id === "spank")!)).toContain("臀");
  });
  it("保底：不同姿态说不同的话；同一动作的着力点进正文", () => {
    const pose = (id: string) => stockFullbodyReaction(FULLBODY_ACTIONS.find((d) => d.id === id)!, "顾砚", false);
    expect(pose("pose-spread").npcBody).not.toBe(pose("pose-bend").npcBody);
    expect(pose("pose-spread").npcBody).toContain("腿");
    const wax = stockFullbodyReaction(FULLBODY_ACTIONS.find((d) => d.id === "wax")!, "顾砚", false);
    const oil = stockFullbodyReaction(FULLBODY_ACTIONS.find((d) => d.id === "oil")!, "顾砚", false);
    expect(wax.npcBody).not.toBe(oil.npcBody);
    expect(wax.npcBody).toContain("热蜡");
  });
  it("接线：fullbody 路由传 hint；默认模板禁通用套话", () => {
    const route = read("src/app/api/game/world/fullbody/route.ts");
    expect(route).toContain("fullbodyReactionHint(def)");
    expect(route).toContain("hint: fullbodyReactionHint(def)");
    const ps = read("src/core/game/prompt-studio.ts");
    expect(ps).toContain("每一手都要写出这一手具体落在身体哪里");
    expect(ps).toContain("绝不许用「浑身一颤」");
  });
});

describe("v3.54.0 · 攻击路由与界面接线", () => {
  it("路由：门槛 403、落库人物卡、记 notable fight 事件、真调模型、失败保底", () => {
    const route = read("src/app/api/game/world/attack/route.ts");
    // v3.82：路由升级为 stateWriter 字段级合并 + 共享前提 + turnId=null 世界事件（旧断言同步到新架构）
    for (const k of ["canExecuteWorldAction", "attackGate", "applyAttack", "stateWriter.updateSheets", "attire: applied.attire", "stateWriter.updateSession", "appendEvent", "attackEventKind", 'weight: "notable"', "turnId: null", "buildAttackPrompt", "parseAttackReaction", "stockAttackReaction", 'status: pre.code === "ABSENT" ? 409 : 403', "code: pre.code", "attireContextLine(target, applied.attire)"]) expect(route).toContain(k);
  });
  it("AttirePanel：宽版面板、衣柜房间与分类；攻击已统一合并进 InteractionHub「恶意」联动人偶", () => {
    const src = read("src/components/game/saga/AttirePanel.tsx");
    for (const k of ['di-panel at-panel at-wide', 'data-mode="wardrobe"', 'data-room="wardrobe"', "data-room-tab={t}", "at-room-grid", "wearFromCloset(it)", "at-wound-tag"]) expect(src).toContain(k);
    expect(src).not.toContain('data-mode="attack"');
    expect(src).not.toContain("at-pose-quick");
    expect(src).toContain("衣装示意");
    const hub = read("src/components/game/saga/InteractionHub.tsx");
    for (const k of ['data-testid="hub-attack-btn"', 'data-testid="malice-attack-panel"', "/api/game/world/attack", "storyloom_attack_methods", "BODY_PARTS.map", "normalizeCustomMethods"]) expect(hub).toContain(k);
  });
  it("样式：宽版、衣柜房间、攻击面板、伤标签", () => {
    const css = read("src/app/globals.css");
    for (const k of ["v3.54.0", ".di-panel.at-panel.at-wide", ".at-room-grid", ".at-room-card", ".at-atk", ".at-atk-go", ".at-wound-tag"]) expect(css).toContain(k);
  });
  it("提示词工坊已并入「语气」界面，互动顶栏不再单独占入口", () => {
    const voice = read("src/components/game/saga/VoicePromptPanel.tsx");
    expect(voice).toContain("PromptStudioPanel");
    expect(voice).toContain("if (studio && sessionId) return <PromptStudioPanel");
    expect(voice).toContain("data-open-studio");
    const hub = read("src/components/game/saga/InteractionHub.tsx");
    expect(hub).not.toContain("PromptStudioPanel");
    expect(hub).not.toContain("promptOpen");
    expect(hub).not.toContain("ih-prompt-btn");
  });
});
