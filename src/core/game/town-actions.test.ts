import { describe, expect, it } from "vitest";
import { listDistrictBuildings } from "./district";
import { API_VENUE_MAP, TOWN_STRIP_ACTIONS, VENUE_ACTIONS, auditTownActions, openTownVenueIds, resolveTownAction } from "./town-actions";
import { buildFighterProfile, createArenaMatch } from "./arena";
import { acceptHandover, emptyCourtyardState } from "./courtyard";
import { mergeExtensions, parseExtensions } from "./session-extensions";

describe("城镇按钮总表 · 可点性与延展性", () => {
  it("每个亮灯建筑都配了动作表、都有 API 场地映射，且动作自检全过", () => {
    const open = listDistrictBuildings().filter((b) => b.status === "open").map((b) => b.id);
    expect(open).toContain("courtyard");
    expect(openTownVenueIds().sort()).toEqual([...open].sort());
    for (const id of open) expect(API_VENUE_MAP[id as keyof typeof API_VENUE_MAP]).toBeTruthy();
    const audit = auditTownActions();
    expect(audit.problems).toEqual([]);
    expect(audit.ok).toBe(true);
  });

  it("resolveTownAction 纯函数分流：换场地 / 开面板 / 填空话框，三种去处一一对应", () => {
    expect(resolveTownAction({ ico: "暗", label: "拐入巷尾暗处", sub: "", go: "blackmarket" })).toEqual({ kind: "go", venue: "blackmarket" });
    expect(resolveTownAction({ ico: "斗", label: "进铁栅擂台", sub: "", open: "arena" })).toEqual({ kind: "open", panel: "arena" });
    expect(resolveTownAction({ ico: "院", label: "庭院", sub: "", open: "courtyard" })).toEqual({ kind: "open", panel: "courtyard" });
    expect(resolveTownAction({ ico: "问", label: "打听", sub: "", fill: "我向人打听消息。" })).toEqual({ kind: "fill", text: "我向人打听消息。" });
    // 每个按钮必须有去处
    for (const list of Object.values(VENUE_ACTIONS)) {
      for (const a of list) {
        const r = resolveTownAction(a);
        if (r.kind === "fill") expect(r.text.length).toBeGreaterThan(1);
      }
    }
  });

  it("顶栏 9 个快捷槽都是真动作（含新增的庭院槽），没有空按钮", () => {
    expect(TOWN_STRIP_ACTIONS.length).toBe(9);
    const keys = TOWN_STRIP_ACTIONS.map((s) => s.key);
    expect(keys).toEqual(expect.arrayContaining(["tasks", "shop", "merchant", "caps", "courtyard", "black", "erotic", "arena", "dungeon"]));
    for (const s of TOWN_STRIP_ACTIONS) {
      const r = resolveTownAction(s.action);
      expect(r.kind === "open" || r.kind === "go").toBe(true);
    }
  });

  it("庭院场地在集市/黑市/擂台/暗牢都有入口，且从庭院能返回主街、下暗牢", () => {
    expect(VENUE_ACTIONS.market.some((a) => a.open === "courtyard")).toBe(true);
    expect(VENUE_ACTIONS.blackmarket.some((a) => a.go === "courtyard")).toBe(true);
    expect(VENUE_ACTIONS.arena.some((a) => a.go === "courtyard")).toBe(true);
    expect(VENUE_ACTIONS.dungeon.some((a) => a.go === "courtyard")).toBe(true);
    expect(VENUE_ACTIONS.courtyard.some((a) => a.go === "dungeon")).toBe(true);
    expect(VENUE_ACTIONS.courtyard.some((a) => a.go === "market")).toBe(true);
  });
});

describe("session-extensions 白名单 · 城镇写了读回不再丢", () => {
  it("partyMembers / partyBuffs 往返保留（邀请同行与茶饮增益真生效）", () => {
    const next = mergeExtensions({}, {
      partyMembers: ["陆青砚", "铁疤"],
      partyBuffs: [{ id: "pb1", label: "明目清茶·气血+25", hpBonus: 25, uses: 2 }],
    });
    const parsed = parseExtensions(next);
    expect(parsed.partyMembers).toEqual(["陆青砚", "铁疤"]);
    expect(parsed.partyBuffs).toHaveLength(1);
    expect(parsed.partyBuffs![0].hpBonus).toBe(25);
    // 再合并其它字段，不会把队伍吞掉
    const again = parseExtensions(mergeExtensions(next, { goals: [] }));
    expect(again.partyMembers).toEqual(["陆青砚", "铁疤"]);
  });

  it("arena 往返保留（押注、回合进度、排行榜不再读回即丢）", () => {
    const left = buildFighterProfile("铁疤", { weapons: ["青锋灵剑"], abilities: ["御剑术"], arenaRank: "C" });
    const right = buildFighterProfile("阮白", {});
    const match = createArenaMatch({ left, right, rules: "blood", playerSide: "left", seed: 9 });
    const withBet = { ...match, bet: { side: "left" as const, amount: 50 }, leaderboard: [{ name: "铁疤", points: 33, wins: 1, losses: 0, kills: 0, deaths: 0, streak: 1 }] };
    const parsed = parseExtensions(mergeExtensions({}, { arena: withBet }));
    expect(parsed.arena).toBeTruthy();
    expect(parsed.arena!.rules).toBe("blood");
    expect(parsed.arena!.bet).toEqual({ side: "left", amount: 50 });
    expect(parsed.arena!.leaderboard[0].points).toBe(33);
    expect(parsed.arena!.leftName).toBe("铁疤");
  });

  it("courtyard 往返保留（交接、住客、支线进度跨回合仍在）", () => {
    const settled = acceptHandover(emptyCourtyardState({ name: "周伯", role: "受托人" }), 2, "阮白", "s");
    const parsed = parseExtensions(mergeExtensions({}, { courtyard: settled }));
    expect(parsed.courtyard).toBeTruthy();
    expect(parsed.courtyard!.stage).toBe("settled");
    expect(parsed.courtyard!.quests.length).toBeGreaterThan(0);
    expect(parsed.courtyard!.agentName).toBe("周伯");
    // 未写过的旧档不夹带
    expect(parseExtensions({}).courtyard).toBeUndefined();
  });
});
