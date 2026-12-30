import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  ARENA_DEF,
  ARENA_JOBS,
  ARENA_PLOTS,
  ARENA_SEED_FIGHTERS,
  ARENA_ZONES,
  COMMON_SHOP_PLOTS,
  LIFE_BACKDROPS,
  LIFE_NPC_SEEDS,
  SHOPS,
  SHOP_IDS,
  TOWN_LIFE_CAPS,
  TROUBLE_ARENA_HEAT_DROP,
  TROUBLE_BAN_PERIODS,
  TROUBLE_REP_DROP,
  addCustomPlot,
  backdropOf,
  buildTownLifeBoard,
  causeTrouble,
  closePlot,
  emptyTownLifeState,
  ensureLifeNpcSheets,
  enterArena,
  enterShop,
  generatePlot,
  jobPayOf,
  leaveArena,
  leaveShop,
  moveArenaZone,
  moveShopZone,
  normalizeTownLifeState,
  settleTownLife,
  shopDef,
  staffNamesOf,
  summarizeTownLife,
  workShift,
  type TownLifeState,
} from "./town-life";
import { existsSync } from "node:fs";
import { TOWN_PANELS, VENUE_ACTIONS, auditTownActions, resolveTownAction } from "./town-actions";
import { inheritCrossChapterMemory, mergeExtensions, parseExtensions } from "./session-extensions";

const root = (p: string) => resolve(process.cwd(), p);
const read = (p: string) => readFileSync(root(p), "utf8");

function enteredShop(shopId = "shop"): TownLifeState {
  return enterShop(emptyTownLifeState(), shopId, { round: 1, now: 1000 }).state;
}

describe("v3.106.0 · 百业志（商店系统 + 斗兽场 M1）", () => {
  it("开源背景沿用：每处铺面/斗兽场都有既有 ward 实拍图、文件真实存在且记在 CREDITS 里", () => {
    for (const id of ["shop", "tea", "sword", "merchant", "cloth", "erotic", "black", "slave", "arena"] as const) {
      const bg = backdropOf(id);
      expect(bg.startsWith("/game/ward/")).toBe(true);
      expect(existsSync(root(`public${bg}`))).toBe(true);
      expect(LIFE_BACKDROPS[id]).toBe(bg);
    }
    expect(backdropOf("arena")).toBe("/game/ward/arena-night.jpg");
    expect(backdropOf("shop")).toBe("/game/ward/shop-apothecary.jpg");
    expect(backdropOf("black")).toBe("/game/ward/blackmarket-alley.jpg");
    const credits = read("public/game/ward/CREDITS.md");
    expect(credits).toContain("百业志");
    expect(credits).toContain("Pexels");
  });

  it("名录：八间铺子（掌柜/分区/岗位/开场线索模板）与斗兽场六区；线索模板只写开场", () => {
    expect(SHOP_IDS).toEqual(["shop", "tea", "sword", "merchant", "cloth", "erotic", "black", "slave"]);
    expect(SHOPS.map((s) => s.id)).toEqual([...SHOP_IDS]);
    expect(SHOPS.map((s) => s.name)).toEqual(["回春堂", "周伯茶摊", "青砚剑斋", "行商百货", "霓裳阁", "幽阁", "黑门暗铺", "奴隶市场"]);
    const names = new Set<string>();
    for (const s of SHOPS) {
      expect(s.glyph.length).toBeGreaterThan(0);
      expect(s.keeper.length).toBeGreaterThan(0);
      expect(s.keeperTitle.length).toBeGreaterThan(0);
      expect(s.keepMotif.length).toBeGreaterThan(10);
      expect(new Set(s.zones.map((z) => z.id)).size).toBe(s.zones.length);
      expect(s.zones.length).toBeGreaterThanOrEqual(3);
      for (const z of s.zones) {
        expect(z.blurb.length).toBeGreaterThan(10);
        expect(z.cue.length).toBeGreaterThan(2);
      }
      expect(s.jobs.length).toBeGreaterThanOrEqual(2);
      for (const j of s.jobs) {
        expect(j.pay).toBeGreaterThan(0);
        expect(j.line.length).toBeGreaterThan(8);
        if (j.zone) expect(s.zones.some((z) => z.id === j.zone)).toBe(true);
      }
      expect(s.plots.length).toBeGreaterThanOrEqual(1);
      names.add(s.name);
    }
    expect(names.size).toBe(8);
    expect(COMMON_SHOP_PLOTS.length).toBeGreaterThanOrEqual(4);
    for (const s of SHOPS) expect(s.plots.length + COMMON_SHOP_PLOTS.length).toBeGreaterThanOrEqual(6);

    // 每一条模板：开场 + 相关人各一条模糊记忆（碎片数 ≥ 相关人数）+ 上帝视角深层缘由
    const allTemplates = [...SHOPS.flatMap((s) => s.plots), ...COMMON_SHOP_PLOTS, ...ARENA_PLOTS];
    for (const t of allTemplates) {
      expect(t.title.length).toBeGreaterThan(1);
      expect(t.giver.length).toBeGreaterThan(0);
      expect(t.related.length).toBeGreaterThanOrEqual(1);
      expect(t.fragments.length).toBeGreaterThanOrEqual(t.related.length);
      expect(t.opening.length).toBeGreaterThan(10);
      expect(t.hook.length).toBeGreaterThan(4);
      expect(t.deep.length).toBeGreaterThan(8);
      expect(t.rewardMoney).toBeGreaterThan(0);
      // 不设固定阶段：模板里不该有 stages 字段
      expect((t as any).stages).toBeUndefined();
    }

    expect(ARENA_ZONES.map((z) => z.id)).toEqual(["stand", "ring", "backstage", "clinic", "box", "wall"]);
    expect(ARENA_DEF.zones).toBe(ARENA_ZONES);
    expect(ARENA_DEF.staff.length).toBe(4);
    for (const st of ARENA_DEF.staff) expect(ARENA_ZONES.some((z) => z.id === st.zone)).toBe(true);
    expect(ARENA_JOBS.length).toBe(6);
    expect(ARENA_PLOTS.length).toBeGreaterThanOrEqual(5);
    expect(ARENA_SEED_FIGHTERS.length).toBeGreaterThanOrEqual(4);
    expect(shopDef("shop").name).toBe("回春堂");
    expect(shopDef("no-such-shop").name).toBe("回春堂");
    expect(staffNamesOf("arena")).toContain("铁疤");
    expect(staffNamesOf("arena")).toContain("老瘸");
    expect(staffNamesOf("shop")).toContain("沈老三");
  });

  it("真 NPC 角色卡：老赵 / 锦娘 / 老瘸补种 + 城镇既有真卡齐备；幂等、不覆盖玩家已有卡", () => {
    expect(LIFE_NPC_SEEDS.map((s) => s.name)).toEqual(["老赵", "锦娘", "老瘸"]);
    const first = ensureLifeNpcSheets({});
    expect(first.createdNames).toEqual(expect.arrayContaining(["老赵", "锦娘", "老瘸", "沈老三", "周伯", "陆青砚", "柳姨", "陆九爷", "铁疤"]));
    for (const name of ["老赵", "锦娘", "老瘸", "沈老三", "周伯", "陆青砚", "柳姨", "陆九爷", "铁疤"]) {
      expect(first.sheets[name]?.name).toBe(name);
      expect(first.sheets[name]?.isTownNpc).toBe(true);
      expect(typeof first.sheets[name]?.bio).toBe("string");
      expect(first.sheets[name]?.relationState).toBeTruthy();
    }
    expect(first.sheets["老瘸"].townVenue).toBe("arena");
    expect(first.sheets["老赵"].townVenue).toBe("shop");
    expect(first.sheets["锦娘"].gender).toBe("female");
    // 再跑一次：不重复建卡，changed=false
    const second = ensureLifeNpcSheets(first.sheets);
    expect(second.createdNames).toEqual([]);
    expect(second.changed).toBe(false);
    // 已有卡缺 townVenue：补标也要让路由感知（changed=true 才落盘，createdNames 为空也不行）
    const missingVenue = { ...first.sheets, 沈老三: { ...first.sheets["沈老三"], townVenue: "" } };
    const patched = ensureLifeNpcSheets(missingVenue);
    expect(patched.changed).toBe(true);
    expect(patched.createdNames).toEqual([]);
    expect(patched.sheets["沈老三"].townVenue).toBe("shop");
    // 已有真卡（玩家改过 bio / 记忆）绝不被覆盖
    const existing = { ...first.sheets, 沈老三: { ...first.sheets["沈老三"], bio: "被玩家改过的卡", recall: "不可覆盖" } };
    const third = ensureLifeNpcSheets(existing);
    expect(third.sheets["沈老三"].bio).toBe("被玩家改过的卡");
    expect(third.sheets["沈老三"].recall).toBe("不可覆盖");
  });

  it("空状态：八间铺子各自落默认分区/口碑/人气；斗兽场落榜上种子；冷脸期为空", () => {
    const s = emptyTownLifeState();
    expect(s.version).toBe(1);
    expect(Object.keys(s.shops)).toEqual([...SHOP_IDS]);
    for (const def of SHOPS) {
      const life = s.shops[def.id];
      expect(life.entered).toBe(false);
      expect(life.zone).toBe(def.zones[0].id);
      expect(life.reputation).toBe(def.baseRep);
      expect(life.bustle).toBe(def.baseBustle);
      expect(life.jobsDone).toBe(0);
      expect(life.plots).toEqual([]);
      expect(life.ledger).toEqual([]);
      expect(life.events).toEqual([]);
      expect(life.lastSettled).toBeNull();
      expect(life.bannedUntil).toBeNull();
    }
    expect(s.arena.entered).toBe(false);
    expect(s.arena.zone).toBe("stand");
    expect(s.arena.heat).toBe(24);
    expect(s.arena.circuit).toHaveLength(ARENA_SEED_FIGHTERS.length);
    expect(s.arena.cards).toEqual([]);
    expect(s.arena.plots).toEqual([]);
    expect(s.arena.bannedUntil).toBeNull();
  });

  it("归一化守门：老档不生成、坏字段回默认、好字段原样留、超量被夹", () => {
    expect(normalizeTownLifeState(undefined)).toBeNull();
    expect(normalizeTownLifeState("junk")).toBeNull();
    expect(normalizeTownLifeState([])).toBeNull();

    const raw = {
      shops: {
        shop: {
          entered: true,
          zone: "mars",
          reputation: 999,
          bustle: -5,
          worked: { pick_herbs: "2:1", "": "x", bad: 3 },
          jobsDone: 4,
          plots: Array.from({ length: 12 }, (_, i) => ({
            id: `p${i}`, building: "shop", template: "t", title: `线索${i}`, giver: "沈老三",
            related: ["沈老三", "周伯"],
            opening: `开场第${i}句`, hook: "顺着问一句",
            fuzzy: [{ name: "沈老三", knows: "只记得一点" }, { name: "周伯", knows: "听人提过一嘴" }],
            deep: "深层缘由", status: i % 2 ? "done" : "open", reward: { money: 10, rep: 2 },
            tags: ["x"], source: "npc", createdAtRound: 1,
          })),
          ledger: Array.from({ length: 90 }, (_, i) => ({ at: i, round: 1, kind: i % 2 ? "bogus" : "wage", amount: i, note: "n" })),
          events: Array.from({ length: 70 }, (_, i) => ({ at: i, round: 1, kind: "work", text: `事${i}` })),
          lastSettled: { day: 2, period: 1 },
          bannedUntil: { day: 2, period: 3 },
        },
        tea: "junk",
      },
      arena: {
        entered: "yes",
        zone: "mars",
        heat: 200,
        circuit: "junk",
        cards: [{ id: "c1", day: 2, period: 2, left: "铁疤", right: "徐猛", stake: 30 }],
        plots: "junk",
        bannedUntil: "junk",
      },
    };
    const s = normalizeTownLifeState(raw)!;
    expect(s).not.toBeNull();
    const shop = s.shops.shop;
    expect(shop.entered).toBe(true);
    expect(shop.zone).toBe("counter");
    expect(shop.reputation).toBe(100);
    expect(shop.bustle).toBe(0);
    expect(shop.worked).toEqual({ pick_herbs: "2:1" });
    expect(shop.plots).toHaveLength(TOWN_LIFE_CAPS.plotsPerBuilding);
    const p11 = shop.plots.at(-1)!;
    expect(p11).toMatchObject({ id: "p11", title: "线索11", giver: "沈老三", opening: "开场第11句", hook: "顺着问一句", deep: "深层缘由", status: "done", source: "npc" });
    expect(p11.related).toEqual(["沈老三", "周伯"]);
    expect(p11.fuzzy).toHaveLength(2);
    expect(p11.fuzzy[0]).toEqual({ name: "沈老三", knows: "只记得一点" });
    expect(shop.ledger).toHaveLength(TOWN_LIFE_CAPS.ledger);
    expect(shop.ledger.at(-1)!.kind).toBe("other");
    expect(shop.events).toHaveLength(TOWN_LIFE_CAPS.events);
    expect(shop.lastSettled).toEqual({ day: 2, period: 1 });
    expect(shop.bannedUntil).toEqual({ day: 2, period: 3 });
    expect(s.shops.tea.entered).toBe(false);
    expect(s.shops.tea.zone).toBe("stall");
    expect(s.arena.entered).toBe(false);
    expect(s.arena.zone).toBe("stand");
    expect(s.arena.heat).toBe(100);
    expect(s.arena.circuit.length).toBe(ARENA_SEED_FIGHTERS.length);
    expect(s.arena.cards).toHaveLength(1);
    expect(s.arena.cards[0]).toMatchObject({ id: "c1", left: "铁疤", right: "徐猛", stake: 30 });
    expect(s.arena.plots).toEqual([]);
    expect(s.arena.bannedUntil).toBeNull();
  });

  it("进铺 / 出铺 / 换区：幂等、原地不刷事件、未进铺不能换区、未知去处报错", () => {
    const s0 = emptyTownLifeState();
    const en = enterShop(s0, "shop", { round: 2, now: 100 });
    expect(en.ok).toBe(true);
    expect(en.changed).toBe(true);
    expect(en.state.shops.shop.entered).toBe(true);
    expect(en.state.shops.shop.events).toHaveLength(1);
    expect(en.state.shops.shop.events[0]).toMatchObject({ kind: "enter", round: 2 });
    expect(en.state.shops.shop.events[0].text).toContain("回春堂");
    expect(en.note).toContain("回春堂");

    const again = enterShop(en.state, "shop", { round: 3, now: 200 });
    expect(again.changed).toBe(false);
    expect(again.state).toBe(en.state);

    const badShop = enterShop(s0, "nowhere");
    expect(badShop.ok).toBe(false);
    expect(badShop.error).toContain("没有这间铺子");

    const outsideMove = moveShopZone(s0, "shop", "cabinet", { round: 2, now: 100 });
    expect(outsideMove.ok).toBe(false);
    expect(outsideMove.error).toContain("先推门进去");

    const mv = moveShopZone(en.state, "shop", "cabinet", { round: 2, now: 150 });
    expect(mv.ok).toBe(true);
    expect(mv.state.shops.shop.zone).toBe("cabinet");
    expect(mv.state.shops.shop.events.at(-1)).toMatchObject({ kind: "move", text: "从柜台 · 抓药走到了百子柜。" });

    const same = moveShopZone(mv.state, "shop", "cabinet", { round: 2, now: 160 });
    expect(same.changed).toBe(false);

    const wrong = moveShopZone(mv.state, "shop", "moon", { round: 2, now: 170 });
    expect(wrong.ok).toBe(false);
    expect(wrong.error).toContain("没有这一处");

    const lv = leaveShop(mv.state, "shop", { round: 3, now: 200 });
    expect(lv.ok).toBe(true);
    expect(lv.state.shops.shop.entered).toBe(false);
    expect(lv.state.shops.shop.zone).toBe("cabinet");
    expect(lv.state.shops.shop.events.at(-1)).toMatchObject({ kind: "leave" });
    expect(leaveShop(lv.state, "shop", { round: 4, now: 300 }).changed).toBe(false);

    for (const z of shopDef("shop").zones) {
      const r = moveShopZone(en.state, "shop", z.id, { round: 2, now: 180 });
      expect(r.state.shops.shop.zone).toBe(z.id);
    }
  });

  it("斗兽场进 / 出 / 六区可走：未进场不能换区，幂等不刷事件", () => {
    const s0 = emptyTownLifeState();
    const no = moveArenaZone(s0, "ring", { round: 1, now: 10 });
    expect(no.ok).toBe(false);
    expect(no.error).toContain("先掀帘进去");

    const en = enterArena(s0, { round: 2, now: 100 });
    expect(en.ok).toBe(true);
    expect(en.state.arena.entered).toBe(true);
    expect(en.state.arena.events).toHaveLength(1);
    expect(enterArena(en.state, { round: 2, now: 120 }).changed).toBe(false);

    const mv = moveArenaZone(en.state, "box", { round: 2, now: 150 });
    expect(mv.ok).toBe(true);
    expect(mv.state.arena.zone).toBe("box");
    expect(mv.state.arena.events.at(-1)!.text).toContain("账房 · 盘口");
    expect(moveArenaZone(mv.state, "box", { round: 2, now: 160 }).changed).toBe(false);
    expect(moveArenaZone(mv.state, "moon", { round: 2, now: 170 }).ok).toBe(false);

    for (const z of ARENA_ZONES) {
      expect(moveArenaZone(en.state, z.id, { round: 2, now: 180 }).state.arena.zone).toBe(z.id);
    }

    const lv = leaveArena(mv.state, { round: 3, now: 200 });
    expect(lv.ok).toBe(true);
    expect(lv.state.arena.entered).toBe(false);
    expect(lv.state.arena.zone).toBe("box");
    expect(leaveArena(lv.state, { round: 3, now: 220 }).changed).toBe(false);
  });

  it("同一时间只在一处：进第二间铺子自动离开上一间、进斗兽场也离开铺子，别处留下离开记录", () => {
    const s0 = emptyTownLifeState();
    const a = enterShop(s0, "shop", { round: 1, now: 100 }).state;
    const b = enterShop(a, "tea", { round: 1, now: 200 }).state;
    expect(b.shops.tea.entered).toBe(true);
    expect(b.shops.shop.entered).toBe(false);
    expect(b.shops.shop.events.at(-1)).toMatchObject({ kind: "leave" });
    expect(b.shops.shop.events.at(-1)!.text).toContain("回春堂");

    const c = enterArena(b, { round: 1, now: 300 }).state;
    expect(c.arena.entered).toBe(true);
    expect(c.shops.tea.entered).toBe(false);
    expect(SHOP_IDS.filter((id) => c.shops[id].entered)).toEqual([]);

    const back = enterShop(c, "sword", { round: 1, now: 400 }).state;
    expect(back.shops.sword.entered).toBe(true);
    expect(back.arena.entered).toBe(false);
    expect(SHOP_IDS.filter((id) => back.shops[id].entered)).toEqual(["sword"]);

    // 已经在里头时再进同一处是幂等的，不会把别人也动掉
    const again = enterShop(back, "sword", { round: 1, now: 500 });
    expect(again.changed).toBe(false);
    expect(again.state).toBe(back);
    // 被冷脸期拦下时也不能把别处的 entered 清掉
    const bannedState: TownLifeState = {
      ...back,
      shops: { ...back.shops, shop: { ...back.shops.shop, bannedUntil: { day: 2, period: 1 } } },
    };
    const blocked = enterShop(bannedState, "shop", { round: 1, now: 600, clock: { day: 1, period: 3 } });
    expect(blocked.ok).toBe(false);
    expect(blocked.state.shops.sword.entered).toBe(true);
  });

  it("打工：先进门才有的做；工钱按指数与口碑算；同班次只结一次；账与事都落册", () => {
    const s0 = enteredShop("shop");
    const noon = { day: 2, period: 1 };
    const r = workShift(s0, "shop", "pick_herbs", { round: 2, clock: noon, wageIndex: 1, now: 500 });
    expect(r.ok).toBe(true);
    expect(r.pay).toBe(jobPayOf(7, 1, 42));
    expect(r.pay).toBe(7);
    const shop = r.state.shops.shop;
    expect(shop.jobsDone).toBe(1);
    expect(shop.worked.pick_herbs).toBe("2:1");
    expect(shop.bustle).toBe(s0.shops.shop.bustle + 1);
    expect(shop.ledger.at(-1)).toMatchObject({ kind: "wage", amount: r.pay, round: 2 });
    expect(shop.ledger.at(-1)!.note).toContain("回春堂");
    expect(shop.events.at(-1)).toMatchObject({ kind: "work" });
    expect(shop.events.at(-1)!.text).toContain("拣药上手");
    expect(r.note).toContain(`工钱 +${r.pay}`);

    const dup = workShift(r.state, "shop", "pick_herbs", { round: 2, clock: noon, wageIndex: 1, now: 520 });
    expect(dup.ok).toBe(false);
    expect(dup.error).toContain("刚做过");
    expect(dup.state).toBe(r.state);

    const next = workShift(r.state, "shop", "pick_herbs", { round: 3, clock: { day: 2, period: 2 }, wageIndex: 1, now: 600 });
    expect(next.ok).toBe(true);
    expect(next.state.shops.shop.jobsDone).toBe(2);

    const rich = { ...r.state, shops: { ...r.state.shops, shop: { ...r.state.shops.shop, reputation: 80 } } };
    const r2 = workShift(rich, "shop", "watch_fire", { round: 4, clock: { day: 3, period: 1 }, wageIndex: 1.3, now: 700 });
    expect(r2.ok).toBe(true);
    expect(r2.pay).toBe(jobPayOf(8, 1.3, 80));
    expect(r2.pay).toBeGreaterThan(jobPayOf(8, 1, 42));

    const noDoor = workShift(emptyTownLifeState(), "shop", "pick_herbs", { clock: noon });
    expect(noDoor.ok).toBe(false);
    expect(noDoor.error).toContain("先推门进去");
    expect(workShift(enteredShop(), "shop", "fly_to_moon", { clock: noon }).error).toContain("没有这号活计");
    expect(workShift(enteredShop(), "moon", "pick_herbs", { clock: noon }).error).toContain("没有这处地方");
  });

  it("斗兽场打工：工钱按热度算、热度加一，同班次不重结", () => {
    const inArena = enterArena(emptyTownLifeState(), { round: 2, now: 100 }).state;
    const r = workShift(inArena, "arena", "spar", { round: 2, clock: { day: 2, period: 2 }, wageIndex: 1, now: 300 });
    expect(r.ok).toBe(true);
    expect(r.pay).toBe(jobPayOf(12, 1, 24));
    expect(r.state.arena.jobsDone).toBe(1);
    expect(r.state.arena.heat).toBe(25);
    expect(r.state.arena.ledger.at(-1)).toMatchObject({ kind: "wage", amount: r.pay });
    expect(r.state.arena.events.at(-1)!.text).toContain("当陪练");
    const dup = workShift(r.state, "arena", "spar", { round: 2, clock: { day: 2, period: 2 }, wageIndex: 1, now: 320 });
    expect(dup.ok).toBe(false);
    expect(dup.error).toContain("刚做过");
  });

  it("打工顺手听事：做满偶数班且手上开场线不满三条时，会自己长出一条开场", () => {
    let st = enteredShop("shop");
    const first = workShift(st, "shop", "pick_herbs", { round: 2, clock: { day: 2, period: 1 }, wageIndex: 1, now: 500 });
    expect(first.ok).toBe(true);
    expect(first.plot).toBeUndefined();
    expect(first.state.shops.shop.plots).toHaveLength(0);

    const second = workShift(first.state, "shop", "watch_fire", { round: 2, clock: { day: 2, period: 2 }, wageIndex: 1, now: 600 });
    expect(second.ok).toBe(true);
    expect(second.plot).toBeTruthy();
    expect(second.state.shops.shop.plots).toHaveLength(1);
    const p = second.state.shops.shop.plots[0];
    expect(p.status).toBe("open");
    expect(p.opening.length).toBeGreaterThan(8);
    expect(p.fuzzy.length).toBe(p.related.length);
    expect(p.deep.length).toBeGreaterThan(0);
    expect(second.state.shops.shop.events.at(-1)!.text).toContain("顺耳听到一桩事");

    st = second.state;
    let day = 3;
    for (const jobId of ["pick_herbs", "watch_fire", "pick_herbs", "watch_fire"]) {
      const r = workShift(st, "shop", jobId, { round: day, clock: { day, period: 1 }, wageIndex: 1, now: 1000 + day });
      expect(r.ok).toBe(true);
      st = r.state;
      day += 1;
    }
    const open = st.shops.shop.plots.filter((x) => x.status === "open");
    expect(open.length).toBeLessThanOrEqual(3);
    expect(open.length).toBeGreaterThanOrEqual(2);
  });

  it("可无限延展的剧情：开场只给开场；种子确定性；模板不重复；模糊记忆分给相关人", () => {
    const base = enteredShop("shop");
    const a = generatePlot(base, "shop", { round: 3, seed: 777, now: 100 });
    const b = generatePlot(base, "shop", { round: 3, seed: 777, now: 100 });
    expect(a.plot).toBeTruthy();
    expect(b.plot!.id).toBe(a.plot!.id);
    expect(b.plot!.template).toBe(a.plot!.template);
    expect(b.plot!.fuzzy).toEqual(a.plot!.fuzzy);
    const p = a.plot!;
    expect(p.building).toBe("shop");
    expect(p.status).toBe("open");
    expect(p.source).toBe("template");
    expect(p.opening.length).toBeGreaterThan(8);
    expect(p.related.length).toBeGreaterThanOrEqual(1);
    expect(p.fuzzy).toHaveLength(p.related.length);
    expect(p.fuzzy.map((f) => f.name)).toEqual(p.related);
    // 模糊记忆确实来自模板的碎片，深层缘由不写进任何人的嘴里
    const tpl = [...shopDef("shop").plots, ...COMMON_SHOP_PLOTS].find((t) => t.id === p.template)!;
    for (const f of p.fuzzy) {
      expect(tpl.fragments).toContain(f.knows);
      expect(f.knows).not.toBe(p.deep);
    }
    expect(p.deep).toBe(tpl.deep);
    expect((p as any).stages).toBeUndefined();

    // NPC 自己的线（source:"npc"）
    const npc = generatePlot(base, "shop", { round: 3, seed: 55, now: 110, source: "npc" });
    expect(npc.plot?.source).toBe("npc");

    // 同一处最多开 4 条：进行中的模板互不重复，开满了不再堆
    let st = a.state;
    const templates = new Set([a.plot!.template]);
    for (let i = 0; i < 8; i += 1) {
      const r = generatePlot(st, "shop", { round: 4 + i, seed: 1000 + i, now: 200 + i });
      if (!r.plot) break;
      expect(templates.has(r.plot.template)).toBe(false);
      templates.add(r.plot.template);
      st = r.state;
    }
    const open = st.shops.shop.plots.filter((x) => x.status === "open");
    expect(open).toHaveLength(TOWN_LIFE_CAPS.openPlotsPerBuilding);
    expect(templates.size).toBe(TOWN_LIFE_CAPS.openPlotsPerBuilding);
    expect(generatePlot(st, "shop", { round: 20, seed: 9, now: 300 }).plot).toBeNull();
  });

  it("收线与无限续：收一条给薄赏、加口碑、街面再长一条新开场；自开一线也能收", () => {
    const base = enteredShop("shop");
    const g = generatePlot(base, "shop", { round: 3, seed: 42, now: 100 });
    const plot = g.plot!;
    const closed = closePlot(g.state, plot.id, { round: 4, now: 200, note: "问明白了" });
    expect(closed.ok).toBe(true);
    expect(closed.rewardMoney).toBe(plot.reward.money);
    const done = closed.state.shops.shop.plots.find((x) => x.id === plot.id)!;
    expect(done.status).toBe("done");
    expect(closed.state.shops.shop.ledger.at(-1)).toMatchObject({ kind: "reward", amount: closed.rewardMoney });
    expect(closed.state.shops.shop.reputation).toBe(base.shops.shop.reputation + (plot.reward.rep || 0));
    expect(closed.state.shops.shop.events.some((e) => e.text.includes("线索了结"))).toBe(true);
    // 紧接着又长出一条新开场，模板不是刚收掉那条
    expect(closed.followUp).toBeTruthy();
    expect(closed.followUp!.status).toBe("open");
    expect(closed.followUp!.template).not.toBe(plot.template);
    expect(closed.state.shops.shop.plots.filter((x) => x.status === "open")).toHaveLength(1);

    const again = closePlot(closed.state, plot.id, { round: 5, now: 300 });
    expect(again.ok).toBe(false);
    expect(again.error).toContain("已经了结");
    expect(closePlot(closed.state, "lp_missing", { round: 5, now: 300 }).error).toContain("找不到");

    // 自开一线
    const bad = addCustomPlot(base, "shop", " ", { round: 2, now: 10 });
    expect(bad.error).toBeTruthy();
    expect(bad.plot).toBeNull();
    expect(bad.state).toBe(base);

    const r = addCustomPlot(base, "shop", "查一查昨夜谁在回春堂后墙泼了灯油", { round: 3, now: 100 });
    expect(r.error).toBeUndefined();
    const cp = r.plot!;
    expect(cp.source).toBe("custom");
    expect(cp.status).toBe("open");
    expect(cp.opening).toBe("查一查昨夜谁在回春堂后墙泼了灯油");
    expect(cp.related).toEqual(["沈老三"]);
    expect(cp.fuzzy).toHaveLength(1);
    expect(cp.fuzzy[0].name).toBe("沈老三");
    expect(cp.deep.length).toBeGreaterThan(5);
    expect((cp as any).stages).toBeUndefined();

    const closedCustom = closePlot(r.state, cp.id, { round: 4, now: 200 });
    expect(closedCustom.ok).toBe(true);
    expect(closedCustom.rewardMoney).toBe(20);
    expect(closedCustom.followUp).toBeTruthy();

    // 斗兽场也能自开与收线
    const inArena = enterArena(emptyTownLifeState(), { round: 1, now: 10 }).state;
    const ar = addCustomPlot(inArena, "arena", "夜场散后门是谁没关", { round: 2, now: 20 });
    expect(ar.plot?.related).toEqual(["铁疤"]);
    const ac = closePlot(ar.state, ar.plot!.id, { round: 3, now: 30 });
    expect(ac.ok).toBe(true);
    expect(ac.state.arena.heat).toBeGreaterThanOrEqual(24);
    expect(ac.state.arena.ledger.at(-1)).toMatchObject({ kind: "reward", amount: 20 });

    // 开满 4 条后自开被挡
    let full = base;
    for (let i = 0; i < TOWN_LIFE_CAPS.openPlotsPerBuilding; i += 1) {
      const g2 = generatePlot(full, "shop", { round: 3 + i, seed: 200 + i, now: 100 + i });
      if (g2.plot) full = g2.state;
    }
    const tooMany = addCustomPlot(full, "shop", "再开一条", { round: 9, now: 900 });
    expect(tooMany.plot).toBeNull();
    expect(tooMany.error).toContain("4 条");
  });

  it("时段结算：首次只对齐；之后进账、开赛记分；晨间街面自己长开场线索；同钟幂等", () => {
    const s0 = emptyTownLifeState();
    const first = settleTownLife(s0, { day: 2, period: 1 }, { round: 2, wageIndex: 1, now: 100 });
    expect(first.changed).toBe(true);
    expect(first.periods).toBe(0);
    expect(first.state.shops.shop.lastSettled).toEqual({ day: 2, period: 1 });
    expect(first.state.shops.shop.ledger).toHaveLength(0);

    const second = settleTownLife(first.state, { day: 2, period: 3 }, { round: 2, wageIndex: 1, now: 200 });
    expect(second.changed).toBe(true);
    expect(second.periods).toBe(2);
    const shop = second.state.shops.shop;
    expect(shop.lastSettled).toEqual({ day: 2, period: 3 });
    expect(shop.ledger.length).toBeGreaterThanOrEqual(2);
    expect(shop.ledger.every((l) => l.kind === "income" && l.amount > 0)).toBe(true);
    expect(shop.events.length).toBeGreaterThanOrEqual(2);
    expect(shop.events.at(-1)!.text).toContain("回春堂");

    const same = settleTownLife(second.state, { day: 2, period: 3 }, { round: 2, wageIndex: 1, now: 300 });
    expect(same.changed).toBe(false);
    expect(same.periods).toBe(0);
    expect(same.state).toBe(second.state);

    const third = settleTownLife(second.state, { day: 3, period: 1 }, { round: 3, wageIndex: 1, now: 400 });
    expect(third.changed).toBe(true);
    // 6 段时钟下从第 2 日 period=3 到第 3 日 period=1 共经过 4 个时段（4傍晚、5夜、0凌晨、1上午）
    expect(third.periods).toBe(4);
    const arena = third.state.arena;
    expect(arena.lastSettled).toEqual({ day: 3, period: 1 });
    const todayCards = arena.cards.filter((c) => c.day === 3);
    expect(todayCards).toHaveLength(3);
    expect(todayCards.map((c) => c.period)).toEqual([1, 2, 3]);
    expect(arena.events.some((e) => e.text.includes("赛程贴上榜墙"))).toBe(true);

    // 晨间街面上自己长出来的开场线索（别的 NPC 的线，source:"npc"）
    const allPlots = [...SHOP_IDS.flatMap((id) => third.state.shops[id].plots), ...third.state.arena.plots];
    const npcPlots = allPlots.filter((p) => p.source === "npc");
    expect(npcPlots.length).toBeGreaterThanOrEqual(1);
    expect(npcPlots.every((p) => p.status === "open" && p.opening.length > 8 && p.fuzzy.length === p.related.length)).toBe(true);

    const beforePts = arena.circuit.reduce((sum, f) => sum + f.points, 0);
    const fourth = settleTownLife(third.state, { day: 3, period: 2 }, { round: 3, wageIndex: 1, now: 500 });
    expect(fourth.periods).toBe(1);
    const after = fourth.state.arena;
    const dusk = after.cards.find((c) => c.day === 3 && c.period === 2)!;
    expect(dusk.winner).toBeTruthy();
    expect([dusk.left, dusk.right]).toContain(dusk.winner);
    expect(after.circuit.reduce((sum, f) => sum + f.points, 0)).toBe(beforePts + 3);
    expect(after.events.some((e) => e.text.includes("收下这一场"))).toBe(true);
    expect(after.ledger.some((l) => l.kind === "income" && l.note.includes("斗兽场抽水"))).toBe(true);

    const far = settleTownLife(first.state, { day: 6, period: 1 }, { round: 6, wageIndex: 1, now: 600 });
    expect(far.periods).toBe(TOWN_LIFE_CAPS.settlePeriodsMax);
  });

  it("闹事：进铺后大闹 → 被轰出去、冷脸期进不了门、口碑/热度掉", () => {
    const noon = { day: 2, period: 1 };
    const s0 = enterShop(emptyTownLifeState(), "shop", { round: 2, now: 100, clock: noon }).state;
    const baseRep = s0.shops.shop.reputation;
    const baseBustle = s0.shops.shop.bustle;

    const r = causeTrouble(s0, "shop", { round: 2, clock: noon, now: 200, note: "砸了柜上的药秤" });
    expect(r.ok).toBe(true);
    const life = r.state.shops.shop;
    expect(life.entered).toBe(false);
    expect(life.reputation).toBe(baseRep - TROUBLE_REP_DROP);
    expect(life.bustle).toBe(baseBustle - 5);
    expect(life.bannedUntil).toEqual({ day: noon.day, period: noon.period + TROUBLE_BAN_PERIODS });
    expect(life.events.at(-1)).toMatchObject({ kind: "trouble" });
    expect(life.events.at(-1)!.text).toContain("轰");
    expect(life.events.at(-1)!.text).toContain("砸了柜上的药秤");
    expect(r.note).toContain("口碑");
    expect(r.repDrop).toBe(TROUBLE_REP_DROP);

    // 冷脸期里进不去
    const blocked = enterShop(r.state, "shop", { round: 3, now: 300, clock: { day: 2, period: 2 } });
    expect(blocked.ok).toBe(false);
    expect(blocked.error).toContain("还没消气");
    expect(blocked.state).toBe(r.state);

    // 冷脸期过了就能再进
    const allowed = enterShop(r.state, "shop", { round: 4, now: 400, clock: { day: 2, period: 3 } });
    expect(allowed.ok).toBe(true);
    expect(allowed.state.shops.shop.entered).toBe(true);

    // 不在这儿不能闹（r.state 里已被轰出去）
    const notThere = causeTrouble(r.state, "shop", { round: 4, clock: { day: 2, period: 3 }, now: 500 });
    expect(notThere.ok).toBe(false);
    expect(notThere.error).toContain("闹给谁看");
    expect(causeTrouble(s0, "moon", {}).ok).toBe(false);

    // 斗兽场：热度掉，冷脸期同样拦门
    const inArena = enterArena(emptyTownLifeState(), { round: 2, now: 100, clock: noon }).state;
    const heat0 = inArena.arena.heat;
    const at = causeTrouble(inArena, "arena", { round: 2, clock: noon, now: 200 });
    expect(at.ok).toBe(true);
    expect(at.state.arena.entered).toBe(false);
    expect(at.state.arena.heat).toBe(heat0 - TROUBLE_ARENA_HEAT_DROP);
    expect(at.state.arena.bannedUntil).toEqual({ day: 2, period: 3 });
    const ab = enterArena(at.state, { round: 3, now: 300, clock: { day: 2, period: 2 } });
    expect(ab.ok).toBe(false);
    expect(ab.error).toContain("还没消气");
  });

  it("提示词板：没去过一字不写；线索只给开场 + 相关人模糊记忆 + 上帝视角深层 + 闹事规矩", () => {
    expect(buildTownLifeBoard(undefined)).toBe("");
    expect(buildTownLifeBoard(emptyTownLifeState())).toBe("");
    expect(buildTownLifeBoard("junk")).toBe("");
    expect(buildTownLifeBoard(enteredShop("shop"))).toBe("");

    const worked = workShift(enteredShop("shop"), "shop", "pick_herbs", { round: 2, clock: { day: 2, period: 1 }, wageIndex: 1, now: 300 }).state;
    const withPlot = generatePlot(worked, "shop", { round: 3, seed: 42, now: 400 });
    const board = buildTownLifeBoard(withPlot.state);
    const p0 = withPlot.plot!;
    expect(board).toContain("市井生涯");
    expect(board).toContain("回春堂");
    expect(board).toContain("做过 1 班活");
    expect(board).toContain(`「${p0.title}」`);
    expect(board).toContain("开场");
    expect(board).toContain("可去问：");
    for (const f of p0.fuzzy) expect(board).toContain(`${f.name}只记得`);
    expect(board).toContain("上帝视角·深层缘由");
    expect(board).toContain(p0.deep);
    expect(board).toContain("大闹");
    expect(board).toContain("轰出去");
    expect(board).not.toContain("霓裳阁");
    expect(board).not.toContain("- 斗兽场：");
    // 没有写死的阶段与“下一步”清单
    expect(board).not.toContain("下一步");

    let a = enterArena(emptyTownLifeState(), { round: 1, now: 10 }).state;
    a = workShift(a, "arena", "spar", { round: 2, clock: { day: 2, period: 2 }, wageIndex: 1, now: 20 }).state;
    const ar = generatePlot(a, "arena", { round: 3, seed: 9, now: 30 });
    const ab = buildTownLifeBoard(ar.state);
    expect(ab).toContain("斗兽场");
    expect(ab).toContain("热度");
    expect(ab).toContain(`「${ar.plot!.title}」`);
    expect(ab).toContain("开场");
  });

  it("提示词板：只闹过事（没打工没线索）也认账——被轰出门与冷脸期写进板里，正文不会当成没这回事", () => {
    const noon = { day: 2, period: 1 };
    const inShop = enterShop(emptyTownLifeState(), "shop", { round: 2, now: 100, clock: noon }).state;
    const tb = causeTrouble(inShop, "shop", { round: 2, clock: noon, now: 200, note: "掀了药秤" }).state;
    expect(buildTownLifeBoard(tb)).toContain("回春堂");
    const board = buildTownLifeBoard(tb);
    expect(board).toContain("闹过事");
    expect(board).toContain("轰出门");
    expect(board).toContain("冷脸期到第 1 年 · 1 月 2 日");
    expect(board).not.toContain("霓裳阁");
    expect(board).not.toContain("- 斗兽场：");

    const inArena = enterArena(emptyTownLifeState(), { round: 2, now: 100, clock: noon }).state;
    const at = causeTrouble(inArena, "arena", { round: 2, clock: noon, now: 200 }).state;
    const ab = buildTownLifeBoard(at);
    expect(ab).toContain("斗兽场");
    expect(ab).toContain("闹过事");
    expect(ab).toContain("铁疤");
    expect(ab).toContain("冷脸期");
  });

  it("extensions.townLife 单一状态：白名单往返不丢、跨章跟着人走、老档不夹带、写坏不生成", () => {
    let st = enteredShop("shop");
    st = workShift(st, "shop", "pick_herbs", { round: 2, clock: { day: 2, period: 1 }, wageIndex: 1, now: 300 }).state;
    st = generatePlot(st, "shop", { round: 3, seed: 7, now: 400 }).state;
    st = settleTownLife(st, { day: 2, period: 1 }, { round: 2, wageIndex: 1, now: 450 }).state;
    const merged = mergeExtensions({}, { townLife: st });
    const parsed = parseExtensions(merged);
    expect(parsed.townLife).toBeTruthy();
    expect(parsed.townLife!.shops.shop.entered).toBe(true);
    expect(parsed.townLife!.shops.shop.jobsDone).toBe(1);
    expect(parsed.townLife!.shops.shop.plots).toHaveLength(1);
    expect(parsed.townLife!.shops.shop.plots[0].opening.length).toBeGreaterThan(0);
    expect(parsed.townLife!.shops.shop.plots[0].fuzzy.length).toBeGreaterThan(0);
    expect(parsed.townLife!.shops.shop.lastSettled).toEqual({ day: 2, period: 1 });

    const again = parseExtensions(mergeExtensions(merged, { goals: [] }));
    expect(again.townLife!.shops.shop.jobsDone).toBe(1);

    expect(parseExtensions({}).townLife).toBeUndefined();
    expect(parseExtensions({ townLife: "junk" }).townLife).toBeUndefined();

    const inherited = inheritCrossChapterMemory(merged as any);
    expect(inherited.townLife?.shops.shop.entered).toBe(true);
    expect(inherited.townLife?.shops.shop.plots).toHaveLength(1);

    const summary = summarizeTownLife(parsed.townLife!);
    expect(summary.shops.find((s) => s.id === "shop")).toMatchObject({ name: "回春堂", entered: true, jobsDone: 1, openPlots: 1 });
    expect(summary.arena.zone).toBe("stand");
    expect(summary.arena.heat).toBe(24);
  });

  it("城镇动作总表与源码接线：入口可点、面板挂上、路由联通 repute/越界/事件、主推演写回全对上", () => {
    expect(TOWN_PANELS).toContain("shops");
    expect(TOWN_PANELS).toContain("arena-life");
    expect(VENUE_ACTIONS.market.some((a) => a.open === "shops")).toBe(true);
    expect(VENUE_ACTIONS["merchant-street"].some((a) => a.open === "shops")).toBe(true);
    expect(VENUE_ACTIONS.blackmarket.some((a) => a.open === "shops")).toBe(true);
    expect(VENUE_ACTIONS.arena.some((a) => a.open === "arena-life")).toBe(true);
    expect(resolveTownAction(VENUE_ACTIONS.market.find((a) => a.open === "shops")!)).toEqual({ kind: "open", panel: "shops" });
    expect(resolveTownAction(VENUE_ACTIONS.arena.find((a) => a.open === "arena-life")!)).toEqual({ kind: "open", panel: "arena-life" });
    expect(auditTownActions()).toMatchObject({ ok: true, problems: [] });

    const town = read("src/components/game/saga/TownSandbox.tsx").replace(/\s+/g, " ");
    expect(town).toContain('import { TownLifePanel } from "./TownLifePanel"');
    expect(town).toContain("<TownLifePanel");
    expect(town).toContain('initialTab="shops"');
    expect(town).toContain('initialTab="arena"');
    expect(town).toContain('if (p === "shops") { setShopsOpen(true);');
    expect(town).toContain('if (p === "arena-life") { setArenaLifeOpen(true);');
    expect(town).toContain('notifyLedgerChanged("shops")');
    expect(town).toContain("onDraft={(text) => {");
    expect(town).toContain("setDraftSeed(text);");

    const panel = read("src/components/game/saga/TownLifePanel.tsx");
    expect(panel).toContain("/api/game/world/town-life");
    expect(panel).toContain("createPortal(");
    expect(panel).toContain('data-testid="town-life-panel"');
    expect(panel).toContain('data-tab="shops"');
    expect(panel).toContain('data-tab="arena"');
    expect(panel).toContain("data-shop=");
    expect(panel).toContain("data-work-job=");
    expect(panel).toContain("data-plot-close=");
    expect(panel).toContain("data-new-plot");
    expect(panel).toContain("data-trouble");
    expect(panel).toContain("data-enter-again");
    expect(panel).toContain("data-ask-npc=");
    expect(panel).toContain("data-send-draft");
    expect(panel).toContain("wardImage(");
    expect(panel).toContain("onDraft?: (text: string) => void;");
    expect(panel).toContain('op: "work"');
    expect(panel).toContain('op: "close_plot"');
    expect(panel).toContain('op: "new_plot"');
    expect(panel).toContain('op: "trouble"');
    expect(panel).not.toContain("data-plot-advance");
    expect(read("src/components/game/saga/TownLifePanel.module.css").length).toBeGreaterThan(2000);
    expect(read("src/components/game/saga/TownLifePanel.module.css")).toContain(".backdrop");

    const route = read("src/app/api/game/world/town-life/route.ts");
    expect(route).toContain("stateWriter.updateSession<Rec>");
    expect(route).toContain("settleTownLife(cur, clock");
    expect(route).toContain("workShift(state0, building, jobId");
    expect(route).toContain("closePlot(state0, plotId");
    expect(route).toContain("addCustomPlot(state0");
    expect(route).toContain("causeTrouble(state0, building");
    expect(route).toContain("adjustRepute(");
    expect(route).toContain("recordTransgression(");
    expect(route).toContain("appendEvent(");
    expect(route).toContain("ensureLifeNpcSheets(");
    expect(route).toContain("applyMoneyChanges(");
    expect(route).toContain("normalizeTownLifeState");

    const engine = read("src/core/game/game-engine.ts");
    expect(engine).toContain("townLife: rawExt.townLife");
    // 主推演写回不拿回合初快照覆盖并发期间面板写入的 townLife（同 consequences 的 P0-2 处理）
    expect(engine).not.toContain("townLife: extForWrite.townLife");
    expect(engine).toContain("settleTownLife(tlRaw, normalizeClock(");
    expect(engine).toContain("buildTownLifeBoard(tlSettled, { who })");
    const prompts = read("src/core/game/game-prompts.ts");
    expect(prompts).toContain("(ctx.townLifeBoard ? `\\n\\n${ctx.townLifeBoard}` : \"\")");
    const types = read("src/core/game/types.ts");
    expect(types).toContain("townLifeBoard?: string;");
    const se = read("src/core/game/session-extensions.ts");
    expect(se).toContain("normalizeTownLifeState");
    expect(se).toContain("townLife?: TownLifeState");
  });
});
