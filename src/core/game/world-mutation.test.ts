import { describe, it, expect } from "vitest";
import { buildWorldGraphFromFacts, type WorldFacts, type WorldGraph } from "./world-graph";
import { commitModelWorldMutation, parseWorldMutationJson } from "./world-mutation";
import { buildActionPrompt, buildGameSystemPrompt, parseGameOutput } from "./game-prompts";

function baseFacts(): WorldFacts {
  return {
    round: 2,
    playerName: "你",
    clock: { day: 1, period: 1 },
    places: { current: "临江渡", known: ["临江渡"] },
    characters: [{ name: "老掌柜" }],
    items: [{ name: "碎银", quantity: 3, owner: "你", equipped: false }],
    relations: { 老掌柜: { level: 12 } },
    timeline: [
      { round: 1, action: "走进酒馆", summary: "你推门进了酒馆。" },
      { round: 2, action: "向掌柜打听", summary: "掌柜压低声音说了几句。" },
    ],
  };
}

function baseGraph(): WorldGraph {
  return buildWorldGraphFromFacts(baseFacts());
}

const CTX = { turn: 2, rawInput: "向掌柜打听城南旧案" };

describe("W12 世界变动 · 解析校验", () => {
  it("合法 JSON 校成 WorldMutation（summary / 实体 / 边 / 证据）", () => {
    const parsed = parseWorldMutationJson(
      JSON.stringify({
        summary: "掌柜透露了一点旧案",
        entities: { upsert: [{ id: "actor:脚夫", kind: "actor", label: "脚夫" }] },
        edges: { upsert: [{ fromId: "actor:脚夫", type: "at", toId: "loc:临江渡", value: { role: "placement" } }] },
        evidence: { transitions: [{ entityId: "evidence:城南旧案", to: "seen" }] },
      })
    );
    expect(parsed.ok).toBe(true);
    expect(parsed.mutation?.summary).toBe("掌柜透露了一点旧案");
    expect(parsed.mutation?.entities?.upsert?.length).toBe(1);
    expect(parsed.mutation?.edges?.upsert?.length).toBe(1);
    expect(parsed.mutation?.evidence?.transitions?.[0]).toEqual({ entityId: "evidence:城南旧案", to: "seen" });
    expect(parsed.error).toBeUndefined();
  });

  it("容错 ```json 代码围栏", () => {
    const parsed = parseWorldMutationJson('```json\n{"summary":"围观"}\n```');
    expect(parsed.ok).toBe(true);
    expect(parsed.mutation?.summary).toBe("围观");
    expect(parsed.mutation?.entities).toBeUndefined();
  });

  it("实体缺 id/label 或 kind 不认识 → 整条拒，原因指定到条目", () => {
    const noId = parseWorldMutationJson(JSON.stringify({ entities: { upsert: [{ kind: "actor", label: "无名人" }] } }));
    expect(noId.ok).toBe(false);
    expect(noId.error).toContain("entities.upsert[0] 缺 id 或 label");

    const badKind = parseWorldMutationJson(JSON.stringify({ entities: { upsert: [{ id: "x:1", kind: "dragon", label: "龙" }] } }));
    expect(badKind.ok).toBe(false);
    expect(badKind.error).toContain("kind 不认识");
  });

  it("证据 to 不在阶梯里 / 状态槽 kind 不认识 → 拒", () => {
    const badEv = parseWorldMutationJson(JSON.stringify({ evidence: { transitions: [{ entityId: "evidence:x", to: "已确认" }] } }));
    expect(badEv.ok).toBe(false);
    expect(badEv.error).toContain("to 不认识");

    const badSlot = parseWorldMutationJson(JSON.stringify({ stateSlots: { upsert: [{ id: "s1", kind: "mana", label: "蓝" }] } }));
    expect(badSlot.ok).toBe(false);
    expect(badSlot.error).toContain("kind 不认识");
  });

  it("不是 JSON / 不是对象 / 空", () => {
    expect(parseWorldMutationJson("{not json").error?.startsWith("WORLD_MUTATION_JSON_INVALID")).toBe(true);
    expect(parseWorldMutationJson("[1,2]").error).toBe("WORLD_MUTATION_NOT_OBJECT");
    expect(parseWorldMutationJson("   ").error).toBe("WORLD_MUTATION_EMPTY");
    expect(parseWorldMutationJson(null).error).toBe("WORLD_MUTATION_ABSENT");
  });
});

describe("W12 世界变动 · 应用（校验不过退回基础图）", () => {
  it("合法变动：采用、加实体与位置边、事件换成 evt-2（去掉时间线 round-2）、base 不被改", () => {
    const base = baseGraph();
    const beforeJson = JSON.stringify(base);
    const raw = JSON.stringify({
      summary: "脚夫进了酒馆",
      entities: { upsert: [{ id: "actor:脚夫", kind: "actor", label: "脚夫" }] },
      edges: { upsert: [{ fromId: "actor:脚夫", type: "at", toId: "loc:临江渡", value: { role: "placement" } }] },
    });
    const out = commitModelWorldMutation(base, raw, CTX);
    expect(out.applied).toBe(true);
    expect(out.reason).toBeNull();
    expect(out.summary).toBe("脚夫进了酒馆");
    expect(out.graph.entities.some((e) => e.id === "actor:脚夫")).toBe(true);
    expect(out.graph.edges.some((e) => e.id === "edge:at:actor:脚夫->loc:临江渡")).toBe(true);
    const ids = out.graph.events.map((e) => e.id);
    expect(ids).toContain("evt-2");
    expect(ids).not.toContain("round-2");
    expect(ids).toContain("round-1");
    expect(out.graph.mutationNote).toMatchObject({ applied: true, summary: "脚夫进了酒馆" });
    expect(JSON.stringify(base)).toBe(beforeJson);
  });

  it("连续性失败（结束位置边却不给新去向/状态变化）→ 整条不采用，原因含 WORLD_PLACEMENT_UNRESOLVED", () => {
    const base = baseGraph();
    const raw = JSON.stringify({
      summary: "把玩家挪走但不登记去向",
      edges: { expire: ["edge:at:actor_player->loc:临江渡"] },
    });
    const out = commitModelWorldMutation(base, raw, CTX);
    expect(out.applied).toBe(false);
    expect(out.reason).toContain("WORLD_PLACEMENT_UNRESOLVED");
    expect(out.graph.entities).toEqual(base.entities);
    expect(out.graph.edges).toEqual(base.edges);
    expect(out.graph.mutationNote?.applied).toBe(false);
    expect(out.graph.mutationNote?.reason).toContain("WORLD_PLACEMENT_UNRESOLVED");
    // 没给新去向 → evt-2 不存在
    expect(out.graph.events.map((e) => e.id)).not.toContain("evt-2");
  });

  it("结束位置边 + 同一次变动给出新去向 → 采用", () => {
    const base = baseGraph();
    const raw = JSON.stringify({
      summary: "去了城南旧巷",
      entities: { upsert: [{ id: "loc:城南旧巷", kind: "location", label: "城南旧巷" }] },
      edges: { upsert: [{ fromId: "actor_player", type: "at", toId: "loc:城南旧巷", value: { role: "placement" } }] },
    });
    const out = commitModelWorldMutation(base, raw, CTX);
    expect(out.applied).toBe(true);
    const active = out.graph.edges.filter((e) => e.fromId === "actor_player" && e.validUntilEventId === null);
    expect(active.some((e) => e.toId === "loc:城南旧巷")).toBe(true);
  });

  it("证据阶梯只能前进：seen 采用；再从 seen 退到 hinted → 拒（WORLD_EVIDENCE_BACKWARDS）", () => {
    const base = baseGraph();
    base.entities.push({ id: "evidence:城南旧案", kind: "evidence", label: "城南旧案" });
    const first = commitModelWorldMutation(
      base,
      JSON.stringify({ summary: "见过旧案卷宗", evidence: { transitions: [{ entityId: "evidence:城南旧案", to: "seen" }] } }),
      CTX
    );
    expect(first.applied).toBe(true);
    expect(first.graph.entities.find((e) => e.id === "evidence:城南旧案")?.status).toBe("seen");

    const second = commitModelWorldMutation(
      first.graph,
      JSON.stringify({ summary: "想退回去", evidence: { transitions: [{ entityId: "evidence:城南旧案", to: "hinted" }] } }),
      { turn: 3, rawInput: "继续" }
    );
    expect(second.applied).toBe(false);
    expect(second.reason).toContain("WORLD_EVIDENCE_BACKWARDS");
    expect(second.graph.entities.find((e) => e.id === "evidence:城南旧案")?.status).toBe("seen");
  });

  it("空 / 非法 JSON / 端点完全无法解析 → 不采用，基础图原样", () => {
    const base = baseGraph();
    const empty = commitModelWorldMutation(base, null, CTX);
    expect(empty.applied).toBe(false);
    expect(empty.reason).toBe("WORLD_MUTATION_ABSENT");

    const bad = commitModelWorldMutation(base, "{oops", CTX);
    expect(bad.applied).toBe(false);
    expect(bad.reason?.startsWith("WORLD_MUTATION_JSON_INVALID")).toBe(true);
    expect(bad.graph.entities).toEqual(base.entities);

    // v3.27.0 起，「带可识别前缀（loc:/actor:/item:）却没先登记」的端点会被补成占位实体（见宽容对账）；
    // 这里用一个连前缀都认不出的端点，仍然严格拒。
    const missing = commitModelWorldMutation(
      base,
      JSON.stringify({ summary: "放了个不存在的东西", edges: { upsert: [{ fromId: "actor_player", type: "at", toId: "神秘东西" }] } }),
      CTX
    );
    expect(missing.applied).toBe(false);
    expect(missing.reason).toContain("WORLD_REFERENCE_MISSING");
    expect(missing.graph.edges).toEqual(base.edges);
  });
});

describe("W12 宽容对账（v3.27.0）：写法小瑕疵不再让整轮世界图停滞", () => {
  it("过期边 id 写错（图里没有这条边）→ 跳过不存在的边并留 notes，整条仍采用、事件照记", () => {
    const base = baseGraph();
    const out = commitModelWorldMutation(
      base,
      JSON.stringify({
        summary: "阮白被带去了揽月殿",
        edges: { expire: ["edge:at:actor_player->loc:玄天神宫正殿", "edge:holding:actor_player->item:太阴真经"] },
      }),
      CTX
    );
    expect(out.applied).toBe(true);
    expect(out.reason).toBeNull();
    expect(out.graph.events.map((e) => e.id)).toContain("evt-2");
    expect(out.graph.mutationNote).toMatchObject({ applied: true, summary: "阮白被带去了揽月殿" });
    expect(out.notes?.some((n) => n.includes("跳过不存在的过期边"))).toBe(true);
    expect(out.graph.mutationNote?.notes).toEqual(out.notes);
    expect(out.graph.edges).toEqual(base.edges);
  });

  it("过期边名对不上 + 同轮给出新位置 → 旧边跳过后新位置照常生效", () => {
    const base = baseGraph();
    const out = commitModelWorldMutation(
      base,
      JSON.stringify({
        summary: "从临江渡去了揽月殿",
        edges: {
          expire: ["edge:at:actor_player->loc:不存在的旧地点"],
          upsert: [{ fromId: "actor_player", type: "at", toId: "loc:揽月殿", value: { role: "placement" } }],
        },
      }),
      CTX
    );
    expect(out.applied).toBe(true);
    expect(out.graph.edges.some((e) => e.id === "edge:at:actor_player->loc:揽月殿" && e.validUntilEventId === null)).toBe(true);
  });

  it("边端点没先登记实体 → 按 id 前缀补占位实体，边照常写入", () => {
    const base = baseGraph();
    const out = commitModelWorldMutation(
      base,
      JSON.stringify({
        summary: "墨渊把阮白带进揽月殿",
        edges: { upsert: [{ fromId: "actor:阮白", type: "at", toId: "loc:揽月殿", value: { role: "placement" } }] },
      }),
      CTX
    );
    expect(out.applied).toBe(true);
    const ren = out.graph.entities.find((e) => e.id === "actor:阮白");
    expect(ren).toMatchObject({ kind: "actor", label: "阮白" });
    const loc = out.graph.entities.find((e) => e.id === "loc:揽月殿");
    expect(loc).toMatchObject({ kind: "location", label: "揽月殿" });
    expect(out.graph.edges.some((e) => e.fromId === "actor:阮白" && e.toId === "loc:揽月殿")).toBe(true);
    expect(out.notes?.some((n) => n.includes("补登实体：actor:阮白"))).toBe(true);
  });

  it("状态槽缺 id 或 label → 自动补全（缺 id 用 slot:label，缺 label 取 id 冒号后）", () => {
    const base = baseGraph();
    const out = commitModelWorldMutation(
      base,
      JSON.stringify({
        summary: "神君允她每日进藏经阁一个时辰",
        stateSlots: {
          upsert: [
            { label: "每日可进藏经阁", kind: "timer", value: "一个时辰" },
            { id: "slot:修炼进度", kind: "flag", value: "入门" },
          ],
        },
      }),
      CTX
    );
    expect(out.applied).toBe(true);
    const s1 = out.graph.slots.find((s) => s.id === "slot:每日可进藏经阁");
    expect(s1).toMatchObject({ label: "每日可进藏经阁", kind: "timer", value: "一个时辰" });
    const s2 = out.graph.slots.find((s) => s.id === "slot:修炼进度");
    expect(s2).toMatchObject({ label: "修炼进度", kind: "flag", value: "入门" });
  });

  it("证据推进引用还没登记的证据实体 → 补一条 evidence 实体并把它推进到目标档位", () => {
    const base = baseGraph();
    const out = commitModelWorldMutation(
      base,
      JSON.stringify({ summary: "听闻太阴真经的传说", evidence: { transitions: [{ entityId: "evidence:太阴真经", to: "hinted" }] } }),
      CTX
    );
    expect(out.applied).toBe(true);
    const ev = out.graph.entities.find((e) => e.id === "evidence:太阴真经");
    expect(ev).toMatchObject({ kind: "evidence", label: "太阴真经", status: "hinted" });
  });

  it("kind 写别名（npc / place / clock）→ 归到认识的类别；kind 完全不认识仍拒", () => {
    const base = baseGraph();
    const ok = commitModelWorldMutation(
      base,
      JSON.stringify({
        summary: "来了个客人",
        entities: { upsert: [{ id: "actor:客人", kind: "npc", label: "客人" }] },
        stateSlots: { upsert: [{ id: "slot:天色", kind: "clock", label: "天色", value: "雪夜" }] },
      }),
      CTX
    );
    expect(ok.applied).toBe(true);
    expect(ok.graph.entities.find((e) => e.id === "actor:客人")?.kind).toBe("actor");
    expect(ok.graph.slots.find((s) => s.id === "slot:天色")?.kind).toBe("timer");

    const bad = commitModelWorldMutation(
      base,
      JSON.stringify({ summary: "x", entities: { upsert: [{ id: "x:1", kind: "dragon", label: "龙" }] } }),
      CTX
    );
    expect(bad.applied).toBe(false);
    expect(bad.reason).toContain("kind 不认识");
  });
});

describe("W12 回合协议 · 提示词与输出解析", () => {
  it("系统提示含第 19 条世界变动协议与输出顺序第 5 步；行动提示尾部也有一句提醒", () => {
    const sys = buildGameSystemPrompt({
      bookName: "测试书",
      chapterTitle: "第一章",
      outline: null,
      existingContent: null,
      characters: [],
      worldLore: [],
      previousTurns: [],
      entities: [],
      items: [],
      currentRound: 2,
      totalWords: 0,
      maxWords: 3000,
      plotProgress: 0,
    } as any);
    expect(sys).toContain("===世界变动===");
    expect(sys).toContain("WG|{");
    expect(sys).toContain("19. **世界变动");
    expect(sys).toContain("5) 世界变动（可选）");

    const action = buildActionPrompt({ actionType: "custom", actionText: "推门进去" } as any);
    expect(action).toContain("===世界变动===");
    expect(action).toContain("WG|{JSON}");
  });

  it("parseGameOutput 把 ===世界变动=== 段整段剥离正文，并把 WG| 后的 JSON 原文交回", () => {
    const raw = [
      "夜色压下来，掌柜把油灯挑亮了一点。",
      "",
      "1. 追问旧案的细节",
      "2. 起身离开",
      "",
      "===世界变动===",
      'WG|{"summary":"掌柜透露旧案","evidence":{"transitions":[{"entityId":"evidence:城南旧案","to":"seen"}]}}',
    ].join("\n");
    const out = parseGameOutput(raw);
    expect(out.narrative).toContain("夜色压下来");
    expect(out.narrative).not.toContain("世界变动");
    expect(out.narrative).not.toContain("WG|");
    expect(out.narrative).not.toContain("城南旧案");
    expect(out.options.map((o) => o.text)).toEqual(["追问旧案的细节", "起身离开"]);
    const parsed = JSON.parse(out.worldMutationRaw || "{}");
    expect(parsed.summary).toBe("掌柜透露旧案");
    expect(parsed.evidence.transitions[0].to).toBe("seen");
  });

  it("没有世界变动段 → worldMutationRaw 为 null，正文不受影响", () => {
    const out = parseGameOutput("风停了。\n\n1. 走\n2. 留");
    expect(out.worldMutationRaw).toBeNull();
    expect(out.narrative).toContain("风停了");
  });

  it("模型没放进段头、只内联写了 WG| 行 → 该行也不进正文", () => {
    const out = parseGameOutput('正文一句。\nWG|{"summary":"x"}\n1. 走\n2. 留');
    expect(out.narrative).not.toContain("WG|");
    expect(out.narrative).toContain("正文一句");
  });
});

describe("W12 步骤1 · 世界状态 brief 注入系统提示", () => {
  const base = {
    bookName: "测试书",
    chapterTitle: "第一章",
    outline: null,
    existingContent: null,
    characters: [],
    worldLore: [],
    previousTurns: [],
    entities: [],
    items: [],
    currentRound: 2,
    totalWords: 0,
    maxWords: 3000,
    plotProgress: 0,
  } as any;

  it("带 worldStateBrief：系统提示末尾原样带上，并声明与正文冲突时以本轮为准", () => {
    const brief = "【世界状态】\n时间：第1日·午\n你 所在：临江渡\n在场：老掌柜";
    const prompt = buildGameSystemPrompt({ ...base, worldStateBrief: brief });
    expect(prompt).toContain("【世界状态】");
    expect(prompt).toContain("你 所在：临江渡");
    expect(prompt).toContain("以上是上一轮结算后的世界现状");
    expect(prompt).toContain("以本轮正文的新变化为准");
    expect(prompt).not.toContain("{secretSection}");
  });

  it("不带 worldStateBrief：不出现世界状态块", () => {
    const prompt = buildGameSystemPrompt({ ...base });
    expect(prompt).not.toContain("【世界状态】");
    expect(prompt).not.toContain("以上是上一轮结算后的世界现状");
  });
});
