import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { BROTHEL_LIFE_PURSUITS, BROTHEL_PEOPLE, brothelSheetsSeed, ensureBrothelCast } from "./brothel";
import { appendBrothelWorldEvents, brothelLineId, brothelLineTitle, ensureBrothelNpcLines } from "./brothel-lines";
import { noteNpcChapter } from "./narrative/storyline";
import { emptyLedger } from "./narrative/ledger";
import { DEFAULT_WORLD_SETTINGS, shouldLive } from "./npc-line";

const root = (p: string) => resolve(process.cwd(), p);

describe("听雨楼驻场：真正接进原系统的过日子 / 自主章 / 暗线", () => {
  it("每张种子卡都有 live 与 pursuit —— 原系统挑人写章的两道硬门槛", () => {
    const seed = brothelSheetsSeed();
    for (const p of BROTHEL_PEOPLE) {
      const card = seed[p.name];
      expect(card?.live).toBe(true);
      const pu = card?.pursuit as { what: string; step: number; of: number; since: number; place?: string };
      expect(pu.what.length).toBeGreaterThan(3);
      expect(pu.step).toBe(0);
      expect(pu.of).toBeGreaterThanOrEqual(3);
      expect(pu.since).toBe(1);
      expect(String(pu.place)).toContain("听雨楼");
      expect(pu.what).toBe(BROTHEL_LIFE_PURSUITS[p.name].what);
    }
  });

  it("引擎确实拿这两道门槛挑人：shouldLive(sheet) 与 focusList 的 !!s?.pursuit；本卡两者都过", () => {
    const engine = readFileSync(root("src/core/game/game-engine.ts"), "utf8");
    expect(engine).toContain("shouldLive({ name: who, sheet: s, settings: worldSettings, playerName }) && !!s?.pursuit");
    const seed = brothelSheetsSeed();
    for (const p of BROTHEL_PEOPLE) {
      expect(
        shouldLive({ name: p.name, sheet: seed[p.name], settings: DEFAULT_WORLD_SETTINGS, playerName: "主角" }),
      ).toBe(true);
    }
  });

  it("老存档里上一版种下的卡会被补齐 live/pursuit，但不覆盖已有 pursuit、显式 live:false、或别人的人物卡", () => {
    const legacy = {
      九娘: { name: "九娘", role: "楼主", origin: "brothel-seed", personality: "旧版已改" },
      小满: {
        name: "小满",
        origin: "brothel-seed",
        pursuit: { what: "她自己想做的事", step: 2, of: 7, since: 3 },
        live: false,
      },
      路人甲: { name: "路人甲", origin: "player-made" },
    };
    const r = ensureBrothelCast(legacy as any);
    expect(r.added).not.toContain("九娘");
    expect(r.upgraded).toContain("九娘");
    expect(r.sheets["九娘"].live).toBe(true);
    expect(r.sheets["九娘"].pursuit.what).toBe(BROTHEL_LIFE_PURSUITS["九娘"].what);
    expect(r.sheets["九娘"].personality).toBe("旧版已改");

    expect(r.upgraded).not.toContain("小满");
    expect(r.sheets["小满"].pursuit.what).toBe("她自己想做的事");
    expect(r.sheets["小满"].live).toBe(false);

    expect(r.sheets["路人甲"]).toEqual({ name: "路人甲", origin: "player-made" });
    expect(r.upgraded).not.toContain("路人甲");
  });

  it("八位驻场各开一条自己的线：暗线、id 沿用 sl_npc_ 口径、只在工作台暗线分组可见；幂等", () => {
    const led = emptyLedger();
    const r = ensureBrothelNpcLines(led, { round: 3 });
    expect(r.added).toHaveLength(8);
    expect(r.updated).toHaveLength(0);
    expect(r.ledger.storylines).toHaveLength(8);
    for (const p of BROTHEL_PEOPLE) {
      const line = r.ledger.storylines.find((s) => s.id === brothelLineId(p.name));
      expect(line).toBeTruthy();
      expect(line!.id).toBe(`sl_npc_${p.name}`);
      expect(line!.visibility).toBe("hidden");
      expect(line!.origin).toBe("npc");
      expect(line!.type).toBe("side");
      expect(line!.title).toBe(brothelLineTitle(p.name));
      expect(line!.cast).toEqual([p.name]);
      expect(line!.events).toHaveLength(1);
      expect(line!.events[0].id).toContain("ev_brothel_");
      // 起点只记当差日常，不把心事写成已发生的事
      expect(line!.events[0].content).not.toContain("怕的是");
    }
    const again = ensureBrothelNpcLines(r.ledger, { round: 4 });
    expect(again.added).toHaveLength(0);
    expect(again.updated).toHaveLength(0);
    expect(again.ledger).toBe(r.ledger);
  });

  it("老存档里上一版的明线（带听雨楼种子节点）会被纠偏为暗线并统一标题", () => {
    const first = ensureBrothelNpcLines(emptyLedger(), { round: 2 }).ledger;
    const legacy = {
      ...first,
      storylines: first.storylines.map((s) => ({
        ...s,
        visibility: "open" as const,
        title: `${s.cast?.[0]} · 自己的线`,
      })),
    };
    const r = ensureBrothelNpcLines(legacy, { round: 3 });
    expect(r.added).toHaveLength(0);
    expect(r.updated).toHaveLength(8);
    expect(r.ledger.storylines.every((s) => String(s.visibility) === "hidden")).toBe(true);
    expect(r.ledger.storylines.every((s) => s.title.endsWith("的变局"))).toBe(true);
  });

  it("引擎的 noteNpcChapter 会把驻场自己过出来的章节接进同一条线（线真的会自己长）", () => {
    const led = ensureBrothelNpcLines(emptyLedger(), { round: 3 }).ledger;
    const r = noteNpcChapter(
      led.storylines,
      { name: "九娘", title: "私账里的名字", text: "九娘翻到账本最后一页，指尖停住了。", round: 4, allowCreate: false },
      4,
    );
    expect(r.added).toBe(true);
    const line = r.storylines.find((s) => s.id === "sl_npc_九娘")!;
    expect(line.events).toHaveLength(2);
    expect(line.events[1].title).toBe("私账里的名字");
    // 原规则不变：没开线的人不会被这条硬造线
    const other = noteNpcChapter(
      led.storylines,
      { name: "路人乙", title: "路过", text: "……", round: 4, allowCreate: false },
      4,
    );
    expect(other.added).toBe(false);
  });

  it("世界推演新成真、点到驻场名字的事才记进她/他的线；没点名不硬塞；同轮同标题不重复", () => {
    const led = ensureBrothelNpcLines(emptyLedger(), { round: 3 }).ledger;
    const r1 = appendBrothelWorldEvents(
      led,
      [
        { id: "w1", text: "九娘在听雨楼后门暗巷里与人低声说了几句", place: "听雨楼" },
        { id: "w2", text: "城南米价又涨了一成", place: "城南米铺" },
      ],
      { round: 5 },
    );
    expect(r1.appended).toBe(1);
    const nine = r1.ledger.storylines.find((s) => s.id === "sl_npc_九娘")!;
    expect(nine.events).toHaveLength(2);
    expect(nine.events[1].content).toContain("后门暗巷");
    expect(r1.ledger.storylines.find((s) => s.id === "sl_npc_小满")!.events).toHaveLength(1);

    const r2 = appendBrothelWorldEvents(
      r1.ledger,
      [{ id: "w3", text: "铁牛把闹事的人架出了听雨楼", place: "听雨楼" }],
      { round: 6 },
    );
    expect(r2.appended).toBe(1);
    expect(r2.ledger.storylines.find((s) => s.id === "sl_npc_铁牛")!.events).toHaveLength(2);
    expect(r2.ledger.storylines.find((s) => s.id === "sl_npc_九娘")!.events).toHaveLength(2);

    const r3 = appendBrothelWorldEvents(
      r2.ledger,
      [{ id: "w4", text: "铁牛把闹事的人架出了听雨楼", place: "听雨楼" }],
      { round: 6 },
    );
    expect(r3.appended).toBe(0);
  });

  it("工作台暗线分组、询问入口与听雨楼路由的接线没被改丢", () => {
    const wb = readFileSync(root("src/components/game/saga/StoryWorkbench.tsx"), "utf8");
    expect(wb).toContain("暗线 · 仅上帝视角可见");
    expect(wb).toContain("找这条线里相关的人问问");
    expect(wb).toContain('"/api/game/world/chat"');
    const route = readFileSync(root("src/app/api/game/world/brothel/route.ts"), "utf8");
    expect(route).toContain("ensureBrothelStorylines");
    expect(route).toContain("ensureBrothelCast");
    const seeded = readFileSync(root("src/core/game/brothel.ts"), "utf8");
    expect(seeded).toContain("live: true");
    expect(seeded).toContain("pursuit: { what: life.what");
  });
});
