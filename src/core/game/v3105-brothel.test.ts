import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  BROTHEL_CAPS,
  BROTHEL_ENTRIES,
  BROTHEL_NAME,
  BROTHEL_PEOPLE,
  BROTHEL_ROOM_IDS,
  BROTHEL_TIERS,
  BROTHEL_ZONES,
  emptyBrothelState,
  enterBrothel,
  applyBrothelOutburst,
  brothelOutburstFromBias,
  BROTHEL_BAN_ROUNDS,
  isBrothelRoomId,
  leaveBrothel,
  moveRoom,
  normalizeBrothelState,
  peopleInRoom,
  zoneDefOf,
} from "./brothel";
import { findDistrictBuilding, listDistrictBuildings } from "./district";
import { API_VENUE_MAP, VENUE_ACTIONS, auditTownActions, openTownVenueIds, resolveTownAction } from "./town-actions";
import { inheritCrossChapterMemory, mergeExtensions, parseExtensions, serializeExtensions } from "./session-extensions";

const root = (p: string) => resolve(process.cwd(), p);
const read = (p: string) => readFileSync(root(p), "utf8");

describe("v3.105.0 · 听雨楼（城镇青楼）M1 骨架", () => {
  it("九区名牌齐全，分区 id 与语义切景（brothel-scene）同一套词", () => {
    expect([...BROTHEL_ROOM_IDS]).toEqual(["hall", "chamber", "loft", "yard", "bath", "room", "ledger", "alley", "quiet"]);
    expect(BROTHEL_ZONES.map((z) => z.id)).toEqual([...BROTHEL_ROOM_IDS]);
    const names = BROTHEL_ZONES.map((z) => z.name);
    expect(names).toEqual(["花厅", "雅间", "花阁", "后院教习院", "梳妆浴房", "厢房", "账房", "后门暗巷", "静室"]);
    for (const z of BROTHEL_ZONES) {
      expect(Array.from(z.glyph)).toHaveLength(1);
      expect(z.eyebrow.length).toBeGreaterThan(1);
      expect(z.blurb.length).toBeGreaterThan(20);
      expect(z.cue.length).toBeGreaterThan(2);
      expect(isBrothelRoomId(z.id)).toBe(true);
    }
    expect(zoneDefOf("hall").name).toBe("花厅");
    // 切景表是另一条线维护的词表：两处必须是同一组 id，不能各说各话
    const scene = read("src/core/game/brothel-scene.ts");
    for (const id of BROTHEL_ROOM_IDS) expect(scene).toContain(`"${id}"`);
  });

  it("驻场八位真 NPC：名字、身份、分区都为真；花厅有九娘与小满", () => {
    expect(BROTHEL_PEOPLE).toHaveLength(8);
    expect(BROTHEL_PEOPLE.map((p) => p.name)).toEqual(["九娘", "小满", "云姑", "钱算子", "白蘅", "柳眠", "谢折枝", "铁牛"]);
    for (const p of BROTHEL_PEOPLE) {
      expect(isBrothelRoomId(p.room)).toBe(true);
      expect(p.role.length).toBeGreaterThan(0);
      expect(p.motif.length).toBeGreaterThan(8);
      if (p.tier) expect(BROTHEL_TIERS).toContain(p.tier);
    }
    expect(peopleInRoom("hall").map((p) => p.name)).toEqual(["九娘", "小满"]);
    expect(peopleInRoom("loft")[0]).toMatchObject({ name: "白蘅", role: "花魁" });
    expect(peopleInRoom("chamber").map((p) => p.name)).toEqual(["柳眠"]);
    expect(peopleInRoom("alley").map((p) => p.name)).toEqual(["铁牛"]);
    expect(peopleInRoom("room")).toEqual([]);
    // 九区合起来正好把这八位安排完，没有谁被写丢
    const byRoom = BROTHEL_ROOM_IDS.flatMap((id) => peopleInRoom(id).map((p) => p.name));
    expect(byRoom.sort()).toEqual(BROTHEL_PEOPLE.map((p) => p.name).sort());
  });

  it("空状态：没进楼、零分区只落花厅、名册/项目/班表/账本/事件都空", () => {
    const s = emptyBrothelState();
    expect(s.houseName).toBe(BROTHEL_NAME);
    expect(s.entered).toBe(false);
    expect(s.room).toBe("hall");
    expect(s.members).toEqual([]);
    expect(s.projects).toEqual([]);
    expect(s.shifts).toEqual([]);
    expect(s.ledger).toEqual([]);
    expect(s.events).toEqual([]);
    expect(BROTHEL_ENTRIES).toContain("knockout");
  });

  it("归一化守门：坏输入不抛错、未知分区回花厅、坏成员被剔掉，好字段原样保留", () => {
    expect(normalizeBrothelState(undefined)).toBeNull();
    expect(normalizeBrothelState("brothel")).toBeNull();
    expect(normalizeBrothelState({ entered: "yes", room: "mars", members: "oops" })).toMatchObject({
      houseName: BROTHEL_NAME,
      entered: false,
      room: "hall",
      members: [],
    });
    const good = {
      name: "阿萝",
      tier: "红倌",
      entry: "knockout",
      joinedRound: 4,
      room: "chamber",
      contract: { kind: "活契", shareHouse: 0.7, shareSelf: 0.3, redeemPrice: 1200, termDays: 30 },
      custody: { held: true, guarded: true, guardStrength: 70, escapeRisk: 40, method: "knockout", place: "brothel", satiety: 55, health: 90 },
      note: "从黑市后门送进来的",
      privatePurse: 35,
    };
    const bad = { name: "无名氏", tier: "乱写", entry: "乱写", room: "mars", contract: { kind: "乱写", shareHouse: 9, shareSelf: -2, redeemPrice: -9 } };
    const st = normalizeBrothelState({ entered: true, enteredRound: 3, room: "chamber", members: [good, { name: "" }, "junk", bad], updatedAt: 123 });
    expect(st).not.toBeNull();
    expect(st!.entered).toBe(true);
    expect(st!.enteredRound).toBe(3);
    expect(st!.room).toBe("chamber");
    expect(st!.members).toHaveLength(2);
    expect(st!.members[0]).toMatchObject({ name: "阿萝", tier: "红倌", entry: "knockout", joinedRound: 4, room: "chamber", note: "从黑市后门送进来的", privatePurse: 35 });
    expect(st!.members[0].contract).toEqual({ kind: "活契", shareHouse: 0.7, shareSelf: 0.3, redeemPrice: 1200, termDays: 30 });
    expect(st!.members[0].custody).toEqual({ held: true, guarded: true, guardStrength: 70, escapeRisk: 40, method: "knockout", place: "brothel", satiety: 55, health: 90 });
    expect(st!.members[1]).toMatchObject({ name: "无名氏", tier: "粗使", entry: "willing", room: "hall" });
    expect(st!.members[1].contract).toEqual({ kind: "活契", shareHouse: 1, shareSelf: 0, redeemPrice: 0 });
    expect(st!.members[1].custody).toBeUndefined();
  });

  it("事件与名册有上限：写爆了只留最近的那几条", () => {
    const events = Array.from({ length: 80 }, (_, i) => ({ at: i + 1, round: 1, kind: "move", text: `第${i}次走动` }));
    const members = Array.from({ length: 100 }, (_, i) => ({ name: `人${i}` }));
    const st = normalizeBrothelState({ events, members });
    expect(st!.events).toHaveLength(BROTHEL_CAPS.events);
    expect(st!.events[0].text).toBe(`第${80 - BROTHEL_CAPS.events}次走动`);
    expect(st!.members).toHaveLength(BROTHEL_CAPS.members);
    expect(st!.members.at(-1)!.name).toBe("人99");
  });

  it("进楼：只从正门进、落花厅、记一轮事件；已在楼里时原样返回（幂等不刷事件）", () => {
    const start = emptyBrothelState();
    const r = enterBrothel(start, { round: 3, now: 1000 });
    expect(r.changed).toBe(true);
    expect(r.state).not.toBe(start);
    expect(r.state.entered).toBe(true);
    expect(r.state.enteredRound).toBe(3);
    expect(r.state.room).toBe("hall");
    expect(r.state.updatedAt).toBe(1000);
    expect(r.state.events).toHaveLength(1);
    expect(r.state.events[0]).toMatchObject({ kind: "enter", round: 3, text: "推门进了听雨楼，落在花厅。" });
    expect(r.note).toContain("听雨楼");

    const again = enterBrothel(r.state, { round: 4, now: 2000 });
    expect(again.changed).toBe(false);
    expect(again.state).toBe(r.state);
    expect(again.state.events).toHaveLength(1);
  });

  it("九区走动：合法分区换场、原地踏步不写事件、未知分区报错、没进楼不能走", () => {
    const entered = enterBrothel(emptyBrothelState(), { round: 3, now: 1000 }).state;
    const mv = moveRoom(entered, "loft", { round: 3, now: 1500 });
    expect(mv.changed).toBe(true);
    expect(mv.error).toBeUndefined();
    expect(mv.state.room).toBe("loft");
    expect(mv.state.entered).toBe(true);
    expect(mv.state.events.at(-1)).toMatchObject({ kind: "move", text: "从花厅走到了花阁。" });
    expect(mv.note).toBe("你走进了花阁。");

    const same = moveRoom(mv.state, "loft", { round: 3, now: 1600 });
    expect(same.changed).toBe(false);
    expect(same.state).toBe(mv.state);
    expect(same.note).toContain("已在花阁");

    const bad = moveRoom(mv.state, "moon", { round: 3, now: 1700 });
    expect(bad.changed).toBe(false);
    expect(bad.state).toBe(mv.state);
    expect(bad.error).toContain("没有这处地方");

    const outside = moveRoom(emptyBrothelState(), "chamber", { round: 1, now: 1 });
    expect(outside.changed).toBe(false);
    expect(outside.error).toContain("还没进楼");
    expect(outside.state.entered).toBe(false);

    // 九个分区全部走得进去
    for (const id of BROTHEL_ROOM_IDS) {
      const r = moveRoom(entered, id, { round: 3, now: 1800 });
      expect(r.state.room).toBe(id);
    }
  });

  it("离楼：记一条离开事件、保留分区作「上次待过的地方」；再进仍从花厅起", () => {
    const inLoft = moveRoom(enterBrothel(emptyBrothelState(), { round: 3, now: 1000 }).state, "loft", { round: 3, now: 1500 }).state;
    const lv = leaveBrothel(inLoft, { round: 4, now: 2000 });
    expect(lv.changed).toBe(true);
    expect(lv.state.entered).toBe(false);
    expect(lv.state.room).toBe("loft");
    expect(lv.state.events.at(-1)).toMatchObject({ kind: "leave", round: 4 });
    expect(lv.note).toContain("出了听雨楼");

    const again = leaveBrothel(lv.state, { round: 5, now: 2100 });
    expect(again.changed).toBe(false);
    expect(again.state).toBe(lv.state);

    const back = enterBrothel(lv.state, { round: 6, now: 3000 });
    expect(back.changed).toBe(true);
    expect(back.state.entered).toBe(true);
    expect(back.state.room).toBe("hall");
    expect(back.state.enteredRound).toBe(6);
  });

  it("单一状态 extensions.brothel：白名单往返不丢、跨章跟着人走、老档不夹带、被写坏不生成", () => {
    const inHouse = moveRoom(enterBrothel(emptyBrothelState(), { round: 2, now: 50 }).state, "chamber", { round: 2, now: 60 }).state;
    const merged = mergeExtensions({ economy: { wallet: { amount: 1, currency: "灵石" } } }, { brothel: inHouse });
    expect(merged.brothel).toBeTruthy();
    const parsed = parseExtensions(merged);
    expect(parsed.brothel?.room).toBe("chamber");
    expect(parsed.brothel?.entered).toBe(true);
    expect(parsed.brothel?.events).toHaveLength(2);
    // 再写别的键，不会把听雨楼吞掉
    const again = parseExtensions(mergeExtensions(merged, { goals: [] }));
    expect(again.brothel?.room).toBe("chamber");
    // 老存档 / 写坏的值不凭空生成
    expect(parseExtensions({}).brothel).toBeUndefined();
    expect((serializeExtensions(parseExtensions({ brothel: "junk" })) as any).brothel).toBeUndefined();
    // 换章：听雨楼是城镇固定屋宇，名册与账本跟着人走
    const inherited = inheritCrossChapterMemory(merged as any);
    expect(inherited.brothel?.room).toBe("chamber");
    expect(inherited.brothel?.entered).toBe(true);
  });

  it("建筑与动作总表接线：名录亮灯加一处，按钮全有去处，未删任何既有场地", () => {
    const b = findDistrictBuilding("brothel");
    expect(b).toBeTruthy();
    expect(b).toMatchObject({ name: "听雨楼", status: "open", glyph: "楼", bgUrl: "/game/ward/town-street.jpg" });
    expect(b!.actionLabel).toBe("推开楼门");
    const open = listDistrictBuildings().filter((x) => x.status === "open").map((x) => x.id);
    expect(open).toContain("brothel");
    for (const old of ["market", "merchant-street", "blackmarket", "erotic-shop", "arena", "courtyard", "dungeon"]) expect(open).toContain(old);
    expect(openTownVenueIds()).toContain("brothel");
    expect(API_VENUE_MAP.brothel).toBe("brothel");
    expect(auditTownActions()).toMatchObject({ ok: true, problems: [] });

    const acts = VENUE_ACTIONS.brothel;
    expect(acts.length).toBeGreaterThanOrEqual(4);
    expect(acts.some((a) => a.open === "brothel")).toBe(true);
    expect(acts.some((a) => a.go === "market")).toBe(true);
    // 楼里的话是「填进推演话框」由 NPC 推演来应，不是面板按钮直接发钱发经验
    const fills = acts.filter((a) => a.fill);
    expect(fills.length).toBeGreaterThanOrEqual(2);
    for (const a of fills) expect(resolveTownAction(a)).toMatchObject({ kind: "fill" });
    expect(resolveTownAction(acts.find((a) => a.open === "brothel")!)).toEqual({ kind: "open", panel: "brothel" });
  });

  it("源码接线串：外壳面板、路由、白名单、主推演写回全对上", () => {
    const town = read("src/components/game/saga/TownSandbox.tsx").replace(/\s+/g, " ");
    expect(town).toContain("import { BrothelPanel }");
    expect(town).toContain("<BrothelPanel");
    expect(town).toContain('if (p === "brothel") { setBrothelOpen(true);');
    expect(town).toContain('notifyLedgerChanged("brothel")');
    expect(town).toContain("const [brothelOpen, setBrothelOpen] = useState(false)");

    const panel = read("src/components/game/saga/BrothelPanel.tsx");
    expect(panel).toContain("/api/game/world/brothel");
    expect(panel).toContain("createPortal(");
    expect(panel).toContain('data-testid="brothel-panel"');
    expect(panel).toContain('data-action="leave-brothel"');
    expect(panel).toContain('op: "enter"');
    expect(panel).toContain('op: "move"');
    expect(panel).toContain('op: "leave"');
    expect(read("src/components/game/saga/BrothelPanel.module.css").length).toBeGreaterThan(2000);

    const route = read("src/app/api/game/world/brothel/route.ts");
    expect(route).toContain("stateWriter.updateSession<Rec>");
    expect(route).toMatch(/patch:\s*\{\s*brothel:\s*next,/);
    expect(route).toMatch(/townVisit:\s*visitState\(\{[^}]*room:\s*next\.room/);
    expect(route).toContain('op === "enter"');
    expect(route).toContain('op === "leave"');
    expect(route).toContain('op === "move"');
    expect(route).toContain("normalizeBrothelState(ext.brothel) || emptyBrothelState()");
    expect(route).toContain("peopleInRoom(state.room)");

    const engine = read("src/core/game/game-engine.ts");
    expect(engine).toContain("brothel: rawExt.brothel");
    expect(engine).toContain("brothel: extForWrite.brothel");

    const se = read("src/core/game/session-extensions.ts");
    expect(se).toContain("normalizeBrothelState");
    expect(se).toContain("brothel?: BrothelState");
  });

  it("外界推演落逐客令：大闹 → 当场逐出 + 禁入八轮；禁入期内进不了门，期满可再进", () => {
    let st = enterBrothel(emptyBrothelState(), { round: 3, now: 1000 }).state;
    expect(st.entered).toBe(true);
    const out = applyBrothelOutburst(st, { round: 3, now: 2000, reason: "在听雨楼闹事，九娘、铁牛都翻了脸" });
    expect(out.expelled).toBe(true);
    st = out.state;
    expect(st.entered).toBe(false);
    expect(st.bannedUntilRound).toBe(3 + BROTHEL_BAN_ROUNDS);
    expect(st.events[st.events.length - 1].kind).toBe("expel");
    expect(st.events[st.events.length - 1].text).toContain("听雨楼");

    const blocked = enterBrothel(st, { round: 4, now: 3000 });
    expect(blocked.changed).toBe(false);
    expect(blocked.error).toContain("九娘拦在门内");
    expect(blocked.state.entered).toBe(false);

    const back = enterBrothel(st, { round: 3 + BROTHEL_BAN_ROUNDS, now: 4000 });
    expect(back.error).toBeUndefined();
    expect(back.changed).toBe(true);
    expect(back.state.entered).toBe(true);
    expect(back.state.bannedUntilRound).toBe(0);

    // 不在楼里时不触发逐客
    expect(applyBrothelOutburst(emptyBrothelState(), { round: 3 }).expelled).toBe(false);
    // 老存档没有 bannedUntilRound 字段：默认 0，不误禁
    const old = normalizeBrothelState({ entered: false, room: "hall" });
    expect(old?.bannedUntilRound).toBe(0);
    expect(emptyBrothelState().bannedUntilRound).toBe(0);
  });

  it("bias → 逐客判定：只认 听雨楼驻场 + negative + strength≥2 + 未和解；口角（strength 1）与非驻场不逐", () => {
    const st = enterBrothel(emptyBrothelState(), { round: 5, now: 1000 }).state;
    expect(brothelOutburstFromBias(st, [{ who: "周伯", tone: "negative", strength: 3, resolved: false }], 5)).toBeNull();
    expect(brothelOutburstFromBias(st, [{ who: "九娘", tone: "negative", strength: 1, resolved: false }], 5)).toBeNull();
    expect(brothelOutburstFromBias(st, [{ who: "九娘", tone: "wary", strength: 3, resolved: false }], 5)).toBeNull();
    expect(brothelOutburstFromBias(st, [{ who: "九娘", tone: "negative", strength: 3, resolved: true }], 5)).toBeNull();
    expect(brothelOutburstFromBias(emptyBrothelState(), [{ who: "九娘", tone: "negative", strength: 2 }], 5)).toBeNull();
    expect(brothelOutburstFromBias(st, null, 5)).toBeNull();

    const hi = brothelOutburstFromBias(st, [{ who: "九娘", tone: "negative", strength: 2, resolved: false }], 5, 9000);
    expect(hi).not.toBeNull();
    expect(hi!.expelled).toBe(true);
    expect(hi!.state.entered).toBe(false);
    expect(hi!.state.bannedUntilRound).toBe(5 + BROTHEL_BAN_ROUNDS);
    expect(hi!.state.events[hi!.state.events.length - 1].text).toContain("九娘");

    // 接线：主推演回执落地时调纯函数；听雨楼提示词里写了规矩；接口有 outburst 手段
    const engine = read("src/core/game/game-engine.ts");
    expect(engine).toContain("brothelOutburstFromBias(");
    expect(engine).toContain("patchExt.brothel = outburst.state");
    const ws = read("src/core/game/world-status.ts");
    expect(ws).toContain("被逐出听雨楼、禁入八轮");
    const route = read("src/app/api/game/world/brothel/route.ts");
    expect(route).toContain('op === "outburst"');
  });
});
