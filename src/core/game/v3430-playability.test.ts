import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { DEFAULT_CHAPTER_WORDS, CHAPTER_WORDS_MIN, CHAPTER_WORDS_MAX, clampChapterWords } from "./chapter-words";
import {
  bondChoicesFor,
  settleDetailedAction,
  detailedBondOfKind,
  DETAILED_BOND_LABEL,
  detailSettlementLines,
} from "./detailed-bond";
import { normalizeLinks } from "./world-contacts";

const read = (p: string) => fs.readFileSync(path.resolve(process.cwd(), p), "utf8");

describe("v3.43.0 / P0 每节字数：默认 5000、支持 0 无上限、自动无感续节", () => {
  it("默认 5000；空/非法/负数回到默认；0 表示无上限", () => {
    expect(DEFAULT_CHAPTER_WORDS).toBe(5000);
    expect(clampChapterWords(undefined)).toBe(5000);
    expect(clampChapterWords(null)).toBe(5000);
    expect(clampChapterWords("")).toBe(5000);
    expect(clampChapterWords("abc")).toBe(5000);
    expect(clampChapterWords(-10)).toBe(5000);
    expect(clampChapterWords(0)).toBe(0);
  });
  it("夹在上下限内；合法数字四舍五入；字符串数字也认", () => {
    expect(clampChapterWords(100)).toBe(CHAPTER_WORDS_MIN);
    expect(clampChapterWords(999999)).toBe(CHAPTER_WORDS_MAX);
    expect(clampChapterWords(4500)).toBe(4500);
    expect(clampChapterWords("7000")).toBe(7000);
    expect(clampChapterWords(6000.6)).toBe(6001);
  });
  it("引擎三处建会话都用 6000 / 可传值，不再写死 3000", () => {
    const eng = read("src/core/game/game-engine.ts");
    expect(eng).not.toMatch(/maxWords:\s*3000\b/);
    expect(eng).toContain("clampChapterWords");
    expect(eng).toContain("DEFAULT_CHAPTER_WORDS");
    expect(eng).toMatch(/ensureSagaSession\(sagaId: string, sagaChapterId: string, maxWords\?: number\)/);
    expect(eng).toMatch(/resetSagaChapterSession\(sagaId: string, sagaChapterId: string, maxWords\?: number\)/);
    expect(eng).toContain("maxWords: session.maxWords");
  });
  it("开局接口与 route 透传 maxWords；页面有目标字数设置与 Enter 直接开写", () => {
    const route = read("src/app/api/game/start/route.ts");
    expect(route).toContain("maxWords");
    expect(route).toContain("clampChapterWords");
    const page = read("src/app/gamesaga/[sagaId]/page.tsx");
    expect(page).toContain("chapter-words");
    expect(page).toContain("clampChapterWords");
    expect(page).toMatch(/onKeyDown=\{\(e\)\s*=>\s*\{[\s\S]{0,220}e\.key === "Enter"[\s\S]{0,220}startChapter\(activeChapter, openingIdea\)/);
    expect(page).toContain("每节目标字数");
    expect(page).toContain("Enter 直接开写");
    expect(page).not.toContain("nextWords >= 3000");
    expect(page).toContain("done.sectionRolled");
  });
});

describe("v3.43.0 详细互动·结缘：道侣→夫妻→洞房大婚", () => {
  it("结缘选项：道侣/师父/徒弟/兄弟姐妹常驻；只有当前是道侣时才多出「夫妻」", () => {
    expect(bondChoicesFor("acquaintance").map((c) => c.id)).toEqual(["lover", "master", "disciple", "sibling"]);
    expect(bondChoicesFor("lover").map((c) => c.id)).toEqual(["lover", "master", "disciple", "sibling", "spouse"]);
    expect(bondChoicesFor("spouse").map((c) => c.id)).not.toContain("spouse");
    expect(bondChoicesFor("master").map((c) => c.label)).toEqual(["道侣", "师父", "徒弟", "兄弟姐妹"]);
    expect(bondChoicesFor("lover").find((c) => c.id === "spouse")!.label).toBe("夫妻");
  });
  it("旧关系→新名分映射；夫妻只有 spouse 一种来源", () => {
    expect(detailedBondOfKind("lover")).toBe("lover");
    expect(detailedBondOfKind("spouse")).toBe("spouse");
    expect(detailedBondOfKind("master")).toBe("master");
    expect(detailedBondOfKind("sworn")).toBe("sibling");
    expect(detailedBondOfKind("acquaintance")).toBeNull();
    expect(DETAILED_BOND_LABEL.spouse).toBe("夫妻");
  });
  it("双修：不是道侣/夫妻 → 未成，不给修为；是道侣 → 修为与情分到账、破境如实", () => {
    const bad = settleDetailedAction({ action: "dual", me: "阮白", target: "墨渊", currentKind: "acquaintance", playerPoints: 119, score: 3, seed: "s1" });
    expect(bad.verdict).toBe("refused");
    expect(bad.gains.cultivation).toBeUndefined();
    expect(bad.narrative).toContain("道侣");
    const ok = settleDetailedAction({ action: "dual", me: "阮白", target: "墨渊", currentKind: "lover", playerPoints: 119, score: 12, seed: "s1" });
    expect(["good", "great"]).toContain(ok.verdict);
    expect(ok.gains.cultivation!).toBeGreaterThanOrEqual(18);
    expect(ok.gains.relation!).toBeGreaterThan(0);
    expect(ok.before).toMatchObject({ points: 119, realm: "炼气" });
    expect(ok.after!.points).toBe(119 + ok.gains.cultivation!);
    expect(ok.after!.realm).toBe("筑基");
    expect(ok.after!.breakthrough).toBe(true);
    expect(ok.opening).toContain("正在双修中");
    expect(ok.headline).toContain("双修");
    expect(ok.lines.join("|")).toContain("破境");
  });
  it("双修：同一颗种子下夫妻比道侣所得更多", () => {
    const lover = settleDetailedAction({ action: "dual", me: "阮白", target: "墨渊", currentKind: "lover", playerPoints: 500, score: 20, seed: "same-seed" });
    const spouse = settleDetailedAction({ action: "dual", me: "阮白", target: "墨渊", currentKind: "spouse", playerPoints: 500, score: 20, seed: "same-seed" });
    expect(spouse.gains.cultivation!).toBeGreaterThan(lover.gains.cultivation!);
    expect(spouse.verdict).toBe("great");
  });
  it("论道提升：任何人可论，修为必涨；师徒/道侣有加成；与仇敌论道不涨情分", () => {
    const plain = settleDetailedAction({ action: "discuss", me: "阮白", target: "顾砚", currentKind: "acquaintance", playerPoints: 10, score: 1, seed: "d1" });
    expect(plain.gains.cultivation!).toBeGreaterThanOrEqual(6);
    expect(plain.after!.points).toBe(10 + plain.gains.cultivation!);
    expect(plain.gains.relation!).toBeGreaterThanOrEqual(1);
    const master = settleDetailedAction({ action: "discuss", me: "阮白", target: "谢长歌", currentKind: "master", playerPoints: 10, score: 1, seed: "d1" });
    expect(master.gains.cultivation!).toBeGreaterThan(plain.gains.cultivation!);
    const enemy = settleDetailedAction({ action: "discuss", me: "阮白", target: "厉无殇", currentKind: "enemy", playerPoints: 10, score: -9, seed: "d1" });
    expect(enemy.gains.relation ?? 0).toBe(0);
    expect(enemy.narrative).toContain("道");
  });
  it("索要：亲近的人会给一件东西；仇敌不给", () => {
    const ok = settleDetailedAction({ action: "ask", me: "阮白", target: "墨渊", currentKind: "lover", playerPoints: 0, score: 5, seed: "a1" });
    expect(ok.verdict).not.toBe("refused");
    expect(ok.gains.item?.name).toBeTruthy();
    expect(ok.gains.item?.quantity).toBe(1);
    expect(ok.lines.join("|")).toContain("获得");
    const no = settleDetailedAction({ action: "ask", me: "阮白", target: "厉无殇", currentKind: "enemy", playerPoints: 0, score: -9, seed: "a1" });
    expect(no.verdict).toBe("refused");
    expect(no.gains.item).toBeUndefined();
  });
  it("结缘：师父/徒弟/兄弟姐妹/夫妻各自落到正确的关系种别", () => {
    const m = settleDetailedAction({ action: "bond", bond: "master", me: "阮白", target: "谢长歌", currentKind: "acquaintance", playerPoints: 0, score: 0, seed: "b1" });
    expect(m.bond).toMatchObject({ id: "master", label: "师父", kind: "master" });
    expect(m.verdict).toBe("great");
    expect(m.narrative).toContain("师父");
    const d = settleDetailedAction({ action: "bond", bond: "disciple", me: "阮白", target: "阿吉", currentKind: "acquaintance", playerPoints: 0, score: 0, seed: "b1" });
    expect(d.bond).toMatchObject({ id: "disciple", kind: "disciple" });
    const sib = settleDetailedAction({ action: "bond", bond: "sibling", me: "阮白", target: "青鸾", currentKind: "acquaintance", playerPoints: 0, score: 0, seed: "b1" });
    expect(sib.bond).toMatchObject({ id: "sibling", label: "兄弟姐妹", kind: "sworn" });
    expect(sib.narrative).toContain("兄弟姐妹");
    const sp = settleDetailedAction({ action: "bond", bond: "spouse", me: "阮白", target: "墨渊", currentKind: "lover", playerPoints: 0, score: 0, seed: "b1" });
    expect(sp.bond).toMatchObject({ id: "spouse", label: "夫妻", kind: "spouse" });
    expect(sp.narrative).toContain("夫妻");
  });
  it("结缘：不是道侣不能直接选夫妻；想选 spouse 的其它情形一律未允", () => {
    const bad = settleDetailedAction({ action: "bond", bond: "spouse", me: "阮白", target: "墨渊", currentKind: "acquaintance", playerPoints: 0, score: 0, seed: "b1" });
    expect(bad.verdict).toBe("refused");
    expect(bad.bond).toBeUndefined();
    expect(bad.narrative).toContain("道侣");
    const bad2 = settleDetailedAction({ action: "bond", bond: "spouse", me: "阮白", target: "墨渊", currentKind: "spouse", playerPoints: 0, score: 0, seed: "b1" });
    expect(bad2.verdict).toBe("refused");
  });
  it("洞房大婚：只有夫妻能成；道侣未成夫妻不许", () => {
    const no = settleDetailedAction({ action: "wedding", me: "阮白", target: "墨渊", currentKind: "lover", playerPoints: 0, score: 30, seed: "w1" });
    expect(no.verdict).toBe("refused");
    expect(no.gains.relation).toBeUndefined();
    expect(no.narrative).toContain("只有夫妻");
    const yes = settleDetailedAction({ action: "wedding", me: "阮白", target: "墨渊", currentKind: "spouse", playerPoints: 0, score: 30, seed: "w1" });
    expect(yes.verdict).toBe("great");
    expect(yes.gains.relation).toBe(8);
    expect(yes.gains.cultivation!).toBeGreaterThan(0);
    expect(yes.opening).toContain("洞房大婚");
    expect(yes.headline).toContain("礼成");
    expect(yes.narrative).toContain("红烛");
    expect(detailSettlementLines(yes).length).toBeGreaterThanOrEqual(3);
  });
  it("同一输入同一种子结算完全确定（可回放、可单测）", () => {
    const a = settleDetailedAction({ action: "discuss", me: "阮白", target: "顾砚", currentKind: "peer", playerPoints: 30, score: 4, seed: "x9" });
    const b = settleDetailedAction({ action: "discuss", me: "阮白", target: "顾砚", currentKind: "peer", playerPoints: 30, score: 4, seed: "x9" });
    expect(a).toEqual(b);
  });
});

describe("v3.43.0 接线：传音↔互动互通 / 详细互动面板 / 关系种别 spouse", () => {
  it("关系种别新增夫妻（spouse），各处穷举已补齐", () => {
    const contacts = read("src/core/game/world-contacts.ts");
    expect(contacts).toContain('"spouse"');
    expect(read("src/core/game/world-social.ts")).toContain('spouse: "夫妻"');
    expect(read("src/core/game/world-drive.ts")).toMatch(/spouse:\s*"kin"/);
    expect(read("src/core/game/world-interact.ts")).toContain('"spouse"');
    const stage = read("src/core/game/bond-stage.ts");
    expect(stage).toMatch(/spouse:\s*1[6-9]/);
  });
  it("互动坞有「详细互动」入口，点开挂载 DetailedInteraction 面板（头像、双修、结缘、论道提升、索要、洞房大婚）", () => {
    const hub = read("src/components/game/saga/InteractionHub.tsx");
    expect(hub).toContain("DetailedInteraction");
    expect(hub).toContain("详细互动");
    const di = read("src/components/game/saga/DetailedInteraction.tsx");
    for (const word of ["双修", "结缘", "论道提升", "索要", "洞房大婚", "正在", "di-settle", "/api/game/world/bond"]) {
      expect(di).toContain(word);
    }
    expect(di).toContain("characters/avatar");
  });
  it("传音与互动双向联通：传音页有互动入口，互动页的传音会收起互动抽屉", () => {
    const chat = read("src/components/game/saga/ChatCenter.tsx");
    expect(chat).toContain("onOpenInteract");
    expect(chat).toContain("zc-chat-act");
    expect(chat).toContain("互动");
    const page = read("src/app/gamesaga/[sagaId]/page.tsx");
    expect(page).toMatch(/<ChatCenter[\s\S]{0,400}onOpenInteract=/);
    expect(page).toMatch(/onOpenInteract=\{\(who\) => \{[\s\S]{0,160}setShowSocial\(true\)/);
    // 2026-12-26：InteractionHub 的 props 随版本增多（onAct 内联大段），窗口从 1400 放宽到 4200，仍要求同一组件上挂 onOpenChat 且会收起互动抽屉
    expect(page).toMatch(/<InteractionHub[\s\S]{0,4200}onOpenChat=\{\(who\) => \{[\s\S]{0,160}setShowSocial\(false\)/);
  });
  it("详细互动接口存在且会真正落账：结缘改 links、修为改人物卡、索要进背包", () => {
    const route = read("src/app/api/game/world/bond/route.ts");
    expect(route).toContain("settleDetailedAction");
    expect(route).toContain("setBond");
    expect(route).toContain("characterSheets");
    expect(route).toContain("await saveWorldChange(session, patch, {items})");
    expect(route).toContain("appendEvent");
    expect(route).toContain("patch.npcEvents");
    expect(route).toContain("export async function GET");
    expect(route).toContain("export async function POST");
  });
});
describe("v3.43.0 · 互动回执不虚报情分", () => {
  it("bond 路由按真实前后差值改写「情分 +N」行，差值为 0 时不出这一行", () => {
    const route = read("src/app/api/game/world/bond/route.ts");
    expect(route).toContain("const actualDelta = state.score - before.score;");
    expect(route).toContain("/^情分 [+-]?\\d+$/.test(l)");
    expect(route).toContain("actualDelta === 0 ? [] : [`情分 ${actualDelta > 0 ? \"+\" : \"\"}${actualDelta}`]");
    expect(route).toContain("return NextResponse.json({ ok: true, settlement, state,");
  });

});
describe("v3.43.0 · 夫妻名分不在存档往返里丢", () => {
  it("normalizeLinks 保留 spouse（否则结为夫妻后一落库就被剥成相识）", () => {
    const links = normalizeLinks([
      { id: "阮白|顾砚", a: "阮白", b: "顾砚", status: "accepted", requestedBy: "阮白", round: 2, ticket: "信物", origin: "story", bond: "spouse" },
    ]);
    expect(links).toHaveLength(1);
    expect(links[0].bond).toBe("spouse");
  });

  it("normalizeLinks 保留其余名分（lover/master/disciple/sworn）", () => {
    for (const b of ["lover", "master", "disciple", "sworn"]) {
      const links = normalizeLinks([{ a: "甲", b: "乙", status: "accepted", requestedBy: "甲", round: 1, bond: b }]);
      expect(links[0].bond, b).toBe(b);
    }
  });
});
