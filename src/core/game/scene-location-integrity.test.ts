import { describe, expect, it } from "vitest";
import { buildNightDirectorPrompt } from "./night-story-server";
import { resolveSceneMarkers } from "./scene-markers";
import {
  applyTownDeal,
  collectClosingMemory,
  parseClosingDecision,
  resolveClosingHost,
} from "./closing-negotiation";
import { visitState } from "./town-visit";

describe("地点与角色卡一致性（TDD 防串位/防虚空编造）", () => {
  it("酒楼梅字房（池鹭）绝不窜入裴宅沈照棠/陆青偷情提示词", () => {
    const prompt = buildNightDirectorPrompt({
      venue: "inn",
      place: "栖云酒楼 · 梅字房 · 门前",
      outside: true,
      infiltrated: false,
      cast: ["池鹭"],
      roomHint: "镖师池鹭投宿的客房",
    });
    expect(prompt).toContain("栖云酒楼 · 梅字房 · 门前");
    expect(prompt).toContain("池鹭");
    expect(prompt).not.toContain("沈照棠");
    expect(prompt).not.toContain("陆青");
    expect(prompt).not.toContain("裴夫人");
    expect(prompt).not.toContain("裴宅");
    expect(prompt).not.toContain("偷欢");
    expect(prompt).toMatch(/严禁编造|只能写.*池鹭|绝不.*不在场/);
  });

  it("仅在裴宅且沈照棠/陆青真的在场时，才注入裴宅私情导演指令", () => {
    const withCouple = buildNightDirectorPrompt({
      venue: "manor",
      place: "裴宅 · 门前",
      outside: true,
      infiltrated: false,
      cast: ["沈照棠", "陆青", "裴砚庭"],
      roomHint: "裴府朱门",
    });
    expect(withCouple).toContain("沈照棠");
    expect(withCouple).toContain("陆青");

    const emptyManor = buildNightDirectorPrompt({
      venue: "manor",
      place: "裴宅 · 门前",
      outside: true,
      infiltrated: false,
      cast: [],
      roomHint: "空宅无人",
    });
    expect(emptyManor).not.toContain("沈照棠");
    expect(emptyManor).not.toContain("陆青");
  });

  it("`!` / `?` 随机事件浮标必须绑定真实在场/登记角色卡，无卡不出虚空事件", () => {
    const empty = resolveSceneMarkers({
      venue: "market",
      room: "tea",
      day: 3,
      period: 3,
      outside: false,
      closed: false,
      infiltrated: false,
      people: [],
      residentNames: [],
      clueCount: 0,
      hasActiveScene: false,
      restricted: false,
    });
    expect(empty).toEqual([]);

    const innRoom = resolveSceneMarkers({
      venue: "inn",
      room: "plum",
      day: 3,
      period: 3,
      outside: true,
      closed: false,
      infiltrated: false,
      people: ["池鹭"],
      residentNames: [],
      clueCount: 0,
      hasActiveScene: false,
      restricted: false,
    });
    for (const m of innRoom) {
      expect(m.actors.length).toBeGreaterThan(0);
      expect(m.actors).toEqual(["池鹭"]);
      expect(m.title + m.hint + m.draft).not.toMatch(/沈照棠|陆青|裴夫人|裴宅/);
    }
  });

  it("赶人角色必须真正在场且存在角色卡，不在场绝不虚空编造掌柜/九娘", () => {
    expect(
      resolveClosingHost({
        venue: "brothel",
        presentPeople: ["九娘", "小满"],
        cardNames: ["九娘", "小满"],
      }),
    ).toEqual({ host: "九娘", present: true, roleHint: "九娘" });

    // 九娘不在场：哪怕有角色卡也不许虚空赶人
    expect(
      resolveClosingHost({
        venue: "brothel",
        presentPeople: [],
        cardNames: ["九娘"],
      }),
    ).toEqual({ host: "", present: false, roleHint: "" });

    // 有卡但无掌柜职能词：只能由真正在场且有卡的池鹭出面
    expect(
      resolveClosingHost({
        venue: "inn",
        room: "plum",
        presentPeople: ["池鹭"],
        cardNames: ["池鹭"],
      }),
    ).toEqual({ host: "池鹭", present: true, roleHint: "池鹭" });

    // 在场姓名没有角色卡：也不虚空造卡
    expect(
      resolveClosingHost({
        venue: "workshop",
        presentPeople: ["路人甲"],
        cardNames: [],
      }),
    ).toEqual({ host: "", present: false, roleHint: "" });
  });

  it("随机事件记忆即时贯通到赶人阶段，且谈妥求职/卖身/分成可真实落盘兼容全楼盘", () => {
    const ext = {
      npcEvents: [
        {
          line: "听雨楼 · 阮白求当差只要一成工钱并愿卖身",
          who: ["阮白", "九娘"],
          knownBy: ["阮白", "九娘"],
          round: 12,
        },
      ],
      brothel: undefined,
    };
    const v = {
      venue: "brothel",
      night: {
        scene: {
          guest: "九娘",
          title: "九娘的盘算",
          history: ["我只要一成工资，愿签卖身契"],
          text: "九娘盯着你，还没把话说死。",
          proposal: "一成工钱留店当差",
        },
      },
      closingLog: [
        {
          venue: "brothel",
          host: "九娘",
          player: "阮白",
          playerWords: "求你收了我吧",
          reply: "先把来路说清楚。",
          outcome: "counter",
          mode: "negotiate",
          day: 5,
          period: 0,
        },
      ],
      city: { people: { 九娘: { memory: ["阮白自荐一成工钱"] } } },
    };
    const mem = collectClosingMemory({
      venue: "brothel",
      place: "听雨楼 · 花厅",
      host: "九娘",
      me: "阮白",
      ext,
      v,
      sheets: { 九娘: { cityMemory: ["阮白愿卖身入楼"] }, 阮白: { cityMemory: [] } },
    });
    const joined = mem.join("\n");
    expect(joined).toContain("我只要一成工资");
    expect(joined).toContain("求你收了我吧");
    expect(joined).toContain("一成工钱留店当差");
    expect(joined).toContain("阮白愿卖身入楼");

    const decision = parseClosingDecision(
      JSON.stringify({
        outcome: "allow",
        reply: "行，既然你只要一成工钱还肯签死契，今晚就留楼里当差。",
        cost: 0,
        memory: "阮白以一成工钱签死契入听雨楼当差，九娘答应收留。",
        deal: {
          kind: "hire",
          role: "花厅杂役",
          sharePct: 10,
          indenture: true,
          terms: "自留一成工钱，死契留楼当差",
          accepted: true,
        },
      }),
    );
    expect(decision.deal?.accepted).toBe(true);

    const appliedBrothel = applyTownDeal({
      venue: "brothel",
      place: "听雨楼 · 花厅",
      host: "九娘",
      me: "阮白",
      day: 5,
      round: 12,
      deal: decision.deal!,
      ext,
      v,
    });
    expect(appliedBrothel.brothel?.members[0]).toMatchObject({
      name: "阮白",
      entry: "sold",
      contract: { kind: "死契", shareSelf: 0.1, shareHouse: 0.9 },
    });
    expect(appliedBrothel.jobs[0]).toMatchObject({
      venue: "brothel",
      holder: "阮白",
      role: "花厅杂役",
      sharePct: 10,
      indenture: true,
    });

    // 非听雨楼楼盘同样兼容写入 townVisit.jobs
    const appliedWorkshop = applyTownDeal({
      venue: "workshop",
      place: "工坊 · 锻造坊",
      host: "陆青砚",
      me: "阮白",
      day: 6,
      round: 14,
      deal: { kind: "hire", role: "学徒", sharePct: 20, indenture: false, terms: "活契学艺", accepted: true },
      ext: {},
      v: { venue: "workshop", jobs: appliedBrothel.jobs },
    });
    expect(appliedWorkshop.jobs).toHaveLength(2);
    expect(appliedWorkshop.brothel).toBeUndefined();

    // 老存档兼容：无 closingStay / closingLog / jobs 不报错
    const legacy = visitState({ venue: "inn", room: "lobby" }) as Record<string, any>;
    expect(legacy.venue).toBe("inn");
    expect(legacy.closingLog).toBeUndefined();
    expect(legacy.jobs).toBeUndefined();
  });
});
