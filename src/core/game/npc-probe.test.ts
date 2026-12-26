import { describe, it, expect } from "vitest";
import {
  DEFAULT_PROBE_CAP,
  DEFAULT_PROBE_MIN_GAP,
  DEFAULT_PROBE_MIN_ROUND,
  PROBE_KINDS,
  PROBE_KIND_LABEL,
  describeProbe,
  pickNewAcquaintance,
  pickProbeCast,
  rankCandidates,
  shouldRunProbe,
  toFeedItem,
  type ProbeKind,
  type ProbeState,
} from "./npc-probe";

describe("npc-probe 常量", () => {
  it("默认值：每章 3 次、至少隔 2 轮、第 2 轮起才可能有幕后", () => {
    expect(DEFAULT_PROBE_CAP).toBe(3);
    expect(DEFAULT_PROBE_MIN_GAP).toBe(2);
    expect(DEFAULT_PROBE_MIN_ROUND).toBe(2);
    expect(PROBE_KINDS).toEqual(["transmission", "trade", "spar"]);
    expect(PROBE_KIND_LABEL.transmission).toBe("递话");
    expect(PROBE_KIND_LABEL.trade).toBe("谈买卖");
    expect(PROBE_KIND_LABEL.spar).toBe("切磋");
  });
});

describe("shouldRunProbe —— 该不该在这轮探一次", () => {
  it("第 1 轮是开场：不触发", () => {
    const d = shouldRunProbe({ round: 1, state: {}, hasReason: true });
    expect(d.run).toBe(false);
    expect(d.reason).toContain("太早");
    expect(d.reason).toContain("第 1 轮");
  });

  it("轮次无效（0 / 负数 / NaN）：不触发", () => {
    expect(shouldRunProbe({ round: 0, state: {}, hasReason: true }).run).toBe(false);
    expect(shouldRunProbe({ round: -3, state: {}, hasReason: true }).run).toBe(false);
    expect(shouldRunProbe({ round: Number.NaN, state: {}, hasReason: true }).run).toBe(false);
  });

  it("第 2 轮、有由头、没探过：触发，并说清由头与次数", () => {
    const d = shouldRunProbe({ round: 2, state: {}, hasReason: true });
    expect(d.run).toBe(true);
    expect(d.reason).toContain("有由头");
    expect(d.reason).toContain("本章首次");
    expect(d.reason).toMatch(/1\/3/);
  });

  it("传了 why 就把它写进 reason（只进说明，不参与判定）", () => {
    const d = shouldRunProbe({ round: 3, state: {}, hasReason: true, why: "藏经阁的旧账还悬着" });
    expect(d.run).toBe(true);
    expect(d.reason).toContain("藏经阁的旧账还悬着");
  });

  it("没有由头：哪怕间隔与次数都够也不触发（hasReason 缺省 / false 同样不触发）", () => {
    const base: ProbeState = { lastProbeRound: 2, probeCountThisChapter: 1 };
    for (const hasReason of [undefined, false]) {
      const d = shouldRunProbe({ round: 9, state: base, hasReason });
      expect(d.run).toBe(false);
      expect(d.reason).toContain("没有由头");
    }
  });

  it("每章上限：默认 3 次用满就停，reason 写明 上限", () => {
    const d = shouldRunProbe({
      round: 12,
      state: { lastProbeRound: 6, probeCountThisChapter: 3 },
      hasReason: true,
    });
    expect(d.run).toBe(false);
    expect(d.reason).toContain("上限");
    expect(d.reason).toContain("3/3");
  });

  it("每章上限可参数：capPerChapter=2 时第 2 次后停；最后一次可用时报 2/2", () => {
    const blocked = shouldRunProbe({
      round: 12,
      state: { probeCountThisChapter: 2 },
      hasReason: true,
      capPerChapter: 2,
    });
    expect(blocked.run).toBe(false);
    expect(blocked.reason).toContain("2/2");

    const last = shouldRunProbe({
      round: 12,
      state: { probeCountThisChapter: 1 },
      hasReason: true,
      capPerChapter: 2,
    });
    expect(last.run).toBe(true);
    expect(last.reason).toMatch(/2\/2/);
  });

  it("capPerChapter=0 等于关闭探针", () => {
    const d = shouldRunProbe({ round: 9, state: {}, hasReason: true, capPerChapter: 0 });
    expect(d.run).toBe(false);
    expect(d.reason).toContain("0 次");
  });

  it("最小间隔：默认 2 轮——第 4 轮探过，第 5 轮不探（才 1 轮），第 6 轮才可再探", () => {
    const tooSoon = shouldRunProbe({
      round: 5,
      state: { lastProbeRound: 4, probeCountThisChapter: 1 },
      hasReason: true,
    });
    expect(tooSoon.run).toBe(false);
    expect(tooSoon.reason).toContain("才 1 轮");
    expect(tooSoon.reason).toContain("至少隔 2 轮");

    const ok = shouldRunProbe({
      round: 6,
      state: { lastProbeRound: 4, probeCountThisChapter: 1 },
      hasReason: true,
    });
    expect(ok.run).toBe(true);
    expect(ok.reason).toContain("距上次（第 4 轮）2 轮");
    expect(ok.reason).toMatch(/2\/3/);
  });

  it("最小间隔可参数：minGapRounds=4 时 gap 3 还不够、gap 4 才够", () => {
    const st: ProbeState = { lastProbeRound: 4, probeCountThisChapter: 1 };
    expect(shouldRunProbe({ round: 7, state: st, hasReason: true, minGapRounds: 4 }).run).toBe(false);
    expect(shouldRunProbe({ round: 8, state: st, hasReason: true, minGapRounds: 4 }).run).toBe(true);
  });

  it("minGapRounds=0 时不要求间隔（同一轮重入也只看次数与由头）", () => {
    const d = shouldRunProbe({
      round: 4,
      state: { lastProbeRound: 4, probeCountThisChapter: 0 },
      hasReason: true,
      minGapRounds: 0,
    });
    expect(d.run).toBe(true);
  });

  it("minRound 可参数：minRound=5 时第 4 轮不触发、第 5 轮才触发", () => {
    expect(shouldRunProbe({ round: 4, state: {}, hasReason: true, minRound: 5 }).run).toBe(false);
    expect(shouldRunProbe({ round: 5, state: {}, hasReason: true, minRound: 5 }).run).toBe(true);
  });

  it("确定性：同 seed 同 round 的抽签结果每次一样（chance=0.5）", () => {
    const pattern = (seed: number) =>
      Array.from({ length: 40 }, (_, i) =>
        shouldRunProbe({ round: i + 2, state: {}, hasReason: true, chance: 0.5, seed }).run
      );
    const a = pattern(42);
    const b = pattern(42);
    expect(a).toEqual(b);
    // 40 轮里应当既有中也有不中——不是永远触发，也不是永远沉默
    expect(a.filter(Boolean).length).toBeGreaterThan(0);
    expect(a.filter(Boolean).length).toBeLessThan(40);
    // 不同 seed 给出不同的节奏
    const patterns = [1, 2, 3, 4, 5, 6, 7, 8].map((s) => pattern(s).join(""));
    expect(new Set(patterns).size).toBeGreaterThan(1);
  });

  it("chance 默认 1：结构闸门都过就触发；chance=0：永不触发", () => {
    for (let round = 2; round <= 10; round++) {
      expect(shouldRunProbe({ round, state: {}, hasReason: true }).run).toBe(true);
      expect(shouldRunProbe({ round, state: {}, hasReason: true, chance: 1, seed: 99 }).run).toBe(true);
      expect(shouldRunProbe({ round, state: {}, hasReason: true, chance: 0, seed: 99 }).run).toBe(false);
    }
  });

  it("不修改传入的 state", () => {
    const st: ProbeState = { lastProbeRound: 2, probeCountThisChapter: 1 };
    const snapshot = JSON.stringify(st);
    shouldRunProbe({ round: 6, state: st, hasReason: true });
    expect(JSON.stringify(st)).toBe(snapshot);
  });

  it("默认参数连跑 30 轮：只在第 2、4、6 轮各探一次（每章 3 次上限 + 隔轮），之后整章沉默", () => {
    let state: ProbeState = {};
    const runs: number[] = [];
    for (let round = 1; round <= 30; round++) {
      const d = shouldRunProbe({ round, state, hasReason: true });
      if (d.run) {
        runs.push(round);
        state = {
          lastProbeRound: round,
          probeCountThisChapter: (state.probeCountThisChapter || 0) + 1,
        };
      }
    }
    expect(runs).toEqual([2, 4, 6]);
  });

  it("换章只把次数归零、保留 lastProbeRound：间隔仍然生效，但可以再探", () => {
    // 上一章第 6 轮刚探过第 3 次；新章从第 7 轮开始，次数清零
    expect(
      shouldRunProbe({ round: 7, state: { lastProbeRound: 6, probeCountThisChapter: 0 }, hasReason: true }).run
    ).toBe(false);
    const fresh = shouldRunProbe({
      round: 8,
      state: { lastProbeRound: 6, probeCountThisChapter: 0 },
      hasReason: true,
    });
    expect(fresh.run).toBe(true);
    expect(fresh.reason).toMatch(/1\/3/);
  });
});

describe("pickProbeCast —— 谁跟谁、干什么（确定性）", () => {
  const candidates = ["青鸾", "墨渊", "厉无殇", "谢长歌", "顾砚"];

  it("同 seed 同结果；发起者与对象不同，都在候选里，类型合法，reason 能念出来", () => {
    const a = pickProbeCast({ candidates, seed: 7 });
    const b = pickProbeCast({ candidates, seed: 7 });
    expect(a).not.toBeNull();
    expect(a).toEqual(b);
    const c = a!;
    expect(c.actor).not.toBe(c.target);
    expect(candidates).toContain(c.actor);
    expect(candidates).toContain(c.target);
    expect(PROBE_KINDS).toContain(c.kind);
    expect(c.reason.length).toBeGreaterThan(0);
    expect(c.reason).toContain(c.actor);
    expect(c.reason).toContain(c.target);
  });

  it("不同 seed 能挑出不同的组合，三种往来都能出现", () => {
    const combos = new Set<string>();
    const kinds = new Set<string>();
    for (let seed = 1; seed <= 60; seed++) {
      const c = pickProbeCast({ candidates: ["青鸾", "墨渊", "厉无殇", "谢长歌"], seed })!;
      expect(c).not.toBeNull();
      combos.add(`${c.actor}>${c.target}`);
      kinds.add(c.kind);
    }
    expect(combos.size).toBeGreaterThanOrEqual(6);
    expect(kinds.size).toBe(3);
  });

  it("避开 present（玩家正面对的人）：剩下的人都可选；避开后不足 2 人返回 null", () => {
    for (let seed = 1; seed <= 20; seed++) {
      const c = pickProbeCast({
        candidates: ["青鸾", "墨渊", "厉无殇", "谢长歌"],
        present: ["青鸾", "墨渊"],
        seed,
      })!;
      expect(c).not.toBeNull();
      expect(["厉无殇", "谢长歌"]).toContain(c.actor);
      expect(["厉无殇", "谢长歌"]).toContain(c.target);
    }
    expect(
      pickProbeCast({ candidates: ["青鸾", "墨渊", "厉无殇"], present: ["青鸾", "墨渊"], seed: 1 })
    ).toBeNull();
  });

  it("exclude 里的名字（如主角）同样不参与", () => {
    expect(pickProbeCast({ candidates: ["青鸾", "墨渊"], exclude: ["青鸾"], seed: 1 })).toBeNull();
    const c = pickProbeCast({
      candidates: ["白露", "青鸾", "墨渊", "厉无殇"],
      present: ["白露"],
      exclude: ["青鸾"],
      seed: 2,
    })!;
    expect(["墨渊", "厉无殇"]).toContain(c.actor);
    expect(["墨渊", "厉无殇"]).toContain(c.target);
  });

  it("候选为空 / 只有一个 / 全是脏名字：返回 null", () => {
    expect(pickProbeCast({ candidates: [], seed: 1 })).toBeNull();
    expect(pickProbeCast({ candidates: ["青鸾"], seed: 1 })).toBeNull();
    expect(
      pickProbeCast({ candidates: ["", "  ", "你", "主角", "玩家", "众人", "店小二", "老者"], seed: 1 })
    ).toBeNull();
  });

  it("清洗：去空白、去重、剔除主角别名与泛称/纯称号，重复名不会让 actor === target", () => {
    const dirty = [" 青鸾 ", "青鸾", "你", "墨渊", "店小二", "众人", "", "青鸾"];
    for (let seed = 1; seed <= 15; seed++) {
      const c = pickProbeCast({ candidates: dirty, seed });
      // 清洗后只剩 青鸾、墨渊 两人
      expect(c).not.toBeNull();
      expect([c!.actor, c!.target].sort()).toEqual(["墨渊", "青鸾"].sort());
      expect(c!.actor).not.toBe(c!.target);
    }
    const onlyOneReal = ["青鸾", "青鸾", "你", "众人"];
    expect(pickProbeCast({ candidates: onlyOneReal, seed: 3 })).toBeNull();
  });

  it("不修改传入的候选数组", () => {
    const arr = ["青鸾", "墨渊", "厉无殇"];
    const before = [...arr];
    pickProbeCast({ candidates: arr, present: ["青鸾"], seed: 5 });
    expect(arr).toEqual(before);
  });
});

describe("toFeedItem —— 世界动态条目的形状与清洗", () => {
  const transcript = [
    { from: " 青鸾 ", text: "  墨渊，你听说了吗  " },
    { from: "", text: "空 from 要丢" },
    { from: "墨渊", text: "   " },
    { from: "墨渊", text: "嗯。" },
  ];
  const input = {
    actor: " 青鸾 ",
    target: "墨渊",
    kind: "transmission" as ProbeKind,
    preview: "  青鸾给墨渊带了一句话  ",
    transcript,
    round: 4,
    at: 1720000000000,
  };

  it("固定 8 个键、值对得上（id, at, round, kind, from, to, preview, transcript）", () => {
    const item = toFeedItem(input);
    expect(Object.keys(item).sort()).toEqual(["at", "from", "id", "kind", "preview", "round", "to", "transcript"]);
    expect(item.at).toBe(1720000000000);
    expect(item.round).toBe(4);
    expect(item.kind).toBe("transmission");
    expect(item.from).toBe("青鸾");
    expect(item.to).toBe("墨渊");
    expect(item.preview).toBe("青鸾给墨渊带了一句话");
    expect(item.transcript).toEqual([
      { from: "青鸾", text: "墨渊，你听说了吗" },
      { from: "墨渊", text: "嗯。" },
    ]);
    expect(typeof item.id).toBe("string");
    expect(item.id.startsWith("probe-")).toBe(true);
    expect(item.id).toContain("r4");
  });

  it("id 由内容散列：同输入同 id；换 preview / round / kind 就会变", () => {
    const a = toFeedItem(input);
    const b = toFeedItem({ ...input, at: 999 });
    expect(a.id).toBe(b.id); // at 不参与 id
    expect(toFeedItem({ ...input, preview: "另一种说法" }).id).not.toBe(a.id);
    expect(toFeedItem({ ...input, round: 5 }).id).not.toBe(a.id);
    expect(toFeedItem({ ...input, kind: "trade" }).id).not.toBe(a.id);
  });

  it("不传 at 时兜一个数字时间戳（用 Date.now()），不影响 id", () => {
    const a = toFeedItem({ ...input, at: undefined });
    expect(typeof a.at).toBe("number");
    expect(Number.isFinite(a.at)).toBe(true);
    expect(a.id).toBe(toFeedItem(input).id);
  });

  it("preview 为空：先用对话首行兜底，没对话再用与 kind 相符的一句", () => {
    const withTranscript = toFeedItem({ ...input, preview: "   " });
    expect(withTranscript.preview).toBe("青鸾：墨渊，你听说了吗");
    for (const kind of PROBE_KINDS) {
      const bare = toFeedItem({ ...input, kind, preview: "", transcript: [] });
      expect(bare.preview.length).toBeGreaterThan(0);
      expect(bare.preview).toContain("青鸾");
      expect(bare.preview).toContain("墨渊");
    }
    expect(toFeedItem({ ...input, kind: "trade", preview: "", transcript: [] }).preview).toContain("买卖");
    expect(toFeedItem({ ...input, kind: "spar", preview: "", transcript: [] }).preview).toContain("切磋");
  });

  it("限长：preview ≤120 字、transcript 每行 ≤300 字、最多 16 行；空行被丢弃", () => {
    const long = toFeedItem({
      ...input,
      preview: "字".repeat(300),
      transcript: Array.from({ length: 30 }, (_, i) => ({ from: "青鸾", text: `${i}:${"话".repeat(500)}` })),
    });
    expect(long.preview.length).toBeLessThanOrEqual(120);
    expect(long.transcript.length).toBe(16);
    for (const line of long.transcript) expect(line.text.length).toBeLessThanOrEqual(300);

    const dirty = toFeedItem({
      ...input,
      transcript: [
        { from: "青鸾", text: "留着" },
        { from: "", text: "没说话的人" },
        { from: "墨渊", text: "   " },
      ],
    });
    expect(dirty.transcript).toEqual([{ from: "青鸾", text: "留着" }]);
  });

  it("不改传入的 transcript；kind 传了非法值按 transmission 兜底；round 负数归 0", () => {
    const ts = [{ from: "青鸾", text: "  有空格  " }];
    const snapshot = JSON.stringify(ts);
    const item = toFeedItem({
      ...input,
      transcript: ts,
      kind: "unknown" as unknown as ProbeKind,
      round: -2,
    });
    expect(JSON.stringify(ts)).toBe(snapshot);
    expect(item.kind).toBe("transmission");
    expect(item.round).toBe(0);
    expect(item.transcript).toEqual([{ from: "青鸾", text: "有空格" }]);
    expect(toFeedItem({ ...input, transcript: undefined as unknown as typeof ts }).transcript).toEqual([]);
  });
});

describe("rankCandidates —— 有动机的人优先", () => {
  it("有 drives 的人排在没 drives 的人前面（哪怕他刚动过）", () => {
    const ranked = rankCandidates(
      [
        { name: "甲", lastActiveRound: 1 },
        { name: "乙", drives: ["寻仇"], lastActiveRound: 4 },
      ],
      5
    );
    expect(ranked).toEqual(["乙", "甲"]);
  });

  it("同为有动机：动机条数多的优先；条数相同越久没动的优先", () => {
    const ranked = rankCandidates(
      [
        { name: "甲", drives: ["a"], lastActiveRound: 1 },
        { name: "乙", drives: ["a", "b", "a"], lastActiveRound: 4 }, // "a" 重复只算 1 条 → 2 条
        { name: "丙", drives: ["x", "y"], lastActiveRound: 2 },
      ],
      5
    );
    expect(ranked).toEqual(["丙", "乙", "甲"]);
  });

  it("同为无动机：越久没动越先，没动过（undefined）排最前；lastActiveRound 超过当前轮按当前轮算", () => {
    const ranked = rankCandidates(
      [
        { name: "甲", lastActiveRound: 99 },
        { name: "乙", lastActiveRound: 3 },
        { name: "丙", lastActiveRound: 1 },
        { name: "丁" },
      ],
      5
    );
    expect(ranked).toEqual(["丁", "丙", "乙", "甲"]);
  });

  it("全同分时按名字码位升序（确定性，不靠 locale）", () => {
    expect(rankCandidates([{ name: "墨渊" }, { name: "顾砚" }, { name: "青鸾" }, { name: "Alpha" }, { name: "beta" }], 3)).toEqual(
      ["Alpha", "beta", "墨渊", "顾砚", "青鸾"].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
    );
  });

  it("清洗：丢空名、丢主角别名与泛称；同名合并（取动机更多、更久没动的信息）", () => {
    const ranked = rankCandidates(
      [
        { name: "" },
        { name: "  " },
        { name: "你", drives: ["a"] },
        { name: "众人", drives: ["a"] },
        { name: "青鸾", drives: ["a"], lastActiveRound: 4 },
        { name: " 青鸾 ", drives: ["a", "b"], lastActiveRound: 2 },
        { name: "墨渊", drives: [], lastActiveRound: 0 },
      ],
      5
    );
    expect(ranked).toEqual(["青鸾", "墨渊"]);
  });

  it("空列表返回空数组；不改入参", () => {
    expect(rankCandidates([], 3)).toEqual([]);
    const list = [{ name: "甲", drives: ["a"], lastActiveRound: 2 }];
    const snapshot = JSON.stringify(list);
    rankCandidates(list, 3);
    expect(JSON.stringify(list)).toBe(snapshot);
  });

  it("rankCandidates 的结果可以直接喂给 pickProbeCast", () => {
    const ranked = rankCandidates(
      [
        { name: "甲" },
        { name: "青鸾", drives: ["要把经书抄完"], lastActiveRound: 1 },
        { name: "墨渊", drives: ["要试探来客"], lastActiveRound: 2 },
      ],
      6
    );
    expect(ranked[0]).toBe("青鸾");
    expect(ranked[1]).toBe("墨渊");
    const cast = pickProbeCast({ candidates: ranked, present: [], seed: 3 });
    expect(cast).not.toBeNull();
    expect(ranked).toContain(cast!.actor);
    expect(ranked).toContain(cast!.target);
  });
});

describe("pickNewAcquaintance —— 每次最多收 1 个新人物", () => {
  it("跳过已有的（去空白/引号）、收下第一个合格的新名字，并保留关系与线索", () => {
    const r = pickNewAcquaintance({
      existing: ["  「柳如烟」 ", "墨渊"],
      suggestions: [
        { name: " 柳如烟 " },
        { name: "墨渊" },
        { name: "苏青禾", relationTo: " 师妹 ", hint: "  新入门的小师妹，擅长炼丹  " },
        { name: "沈清霜", relationTo: "师姐" },
      ],
    });
    expect(r).toEqual({ name: "苏青禾", relationTo: "师妹", hint: "新入门的小师妹，擅长炼丹" });
  });

  it("每次只收 1 个：第二次调用要把已收的加进 existing 才会轮到下一个", () => {
    const suggestions = [
      { name: "苏青禾" },
      { name: "沈清霜" },
      { name: "顾长风" },
    ];
    const first = pickNewAcquaintance({ existing: ["柳如烟"], suggestions });
    expect(first).toEqual({ name: "苏青禾" });
    const second = pickNewAcquaintance({ existing: ["柳如烟", first!.name], suggestions });
    expect(second).toEqual({ name: "沈清霜" });
  });

  it("过滤泛称/指代/占位符/称号/主角别名：一个都不收 → null", () => {
    const bads = [
      "一个老者",
      "众人",
      "一位公子",
      "白衣女子",
      "那名护卫",
      "几个修士",
      "某甲",
      "???",
      "你",
      "主角",
      "将军",
      "店小二",
      "路人甲",
      "无名氏",
      "黑衣人",
      "一个",
      "",
      "  ",
    ];
    for (const bad of bads) {
      expect(pickNewAcquaintance({ existing: [], suggestions: [{ name: bad, hint: "想混进来" }] })).toBeNull();
    }
    const mixed = pickNewAcquaintance({
      existing: [],
      suggestions: [{ name: "一个老者" }, { name: "众人" }, { name: "苏青禾", relationTo: "师妹" }],
    });
    expect(mixed).toEqual({ name: "苏青禾", relationTo: "师妹" });
  });

  it("名字规范化：去结尾夹注（新来的师妹）、去包裹符号、压空白；可选字段为空时不带键", () => {
    const r = pickNewAcquaintance({
      existing: [],
      suggestions: [{ name: "「苏青禾」（新来的师妹）", relationTo: "   ", hint: "" }],
    });
    expect(r).toEqual({ name: "苏青禾" });
    expect(r && "relationTo" in r).toBe(false);
    expect(r && "hint" in r).toBe(false);
  });

  it("太短 / 太长 / 带奇怪符号的名字不要；带姓的称号（柳将军）按项目约定仍算人名", () => {
    const tooShort = pickNewAcquaintance({ existing: [], suggestions: [{ name: "乙" }] });
    expect(tooShort).toBeNull();
    const tooLong = pickNewAcquaintance({ existing: [], suggestions: [{ name: "这是一段非常非常长而且不是名字的话" }] });
    expect(tooLong).toBeNull();
    const weird = pickNewAcquaintance({ existing: [], suggestions: [{ name: "苏青禾12345!!!" }] });
    expect(weird).toBeNull();
    const withSurnameTitle = pickNewAcquaintance({ existing: [], suggestions: [{ name: "柳将军", relationTo: "旧部" }] });
    expect(withSurnameTitle).toEqual({ name: "柳将军", relationTo: "旧部" });
  });

  it("relationTo / hint 限长；空 suggestions / undefined 都安全返回 null；不改入参", () => {
    const suggestions = [{ name: "苏青禾", relationTo: "师".repeat(40), hint: "线".repeat(200) }];
    const snapshot = JSON.stringify(suggestions);
    const r = pickNewAcquaintance({ existing: [], suggestions });
    expect(r!.relationTo!.length).toBeLessThanOrEqual(20);
    expect(r!.hint!.length).toBeLessThanOrEqual(60);
    expect(JSON.stringify(suggestions)).toBe(snapshot);
    expect(pickNewAcquaintance({ existing: [], suggestions: [] })).toBeNull();
    expect(pickNewAcquaintance({ existing: undefined as unknown as string[], suggestions: undefined as unknown as [] })).toBeNull();
  });
});

describe("describeProbe —— 给正文的一句中文提示", () => {
  it("含双方名字、往来类别与理由，并声明只是幕后背景", () => {
    const s = describeProbe({ actor: "青鸾", target: "墨渊", kind: "trade", reason: "她想换一柄剑" });
    expect(s).toContain("青鸾");
    expect(s).toContain("墨渊");
    expect(s).toContain("买卖");
    expect(s).toContain("她想换一柄剑");
    expect(s).toContain("幕后");
    expect(s).toContain("不必");
  });

  it("三种 kind 都能念出来；缺 reason 也成立", () => {
    for (const kind of PROBE_KINDS) {
      const s = describeProbe({ actor: "青鸾", target: "墨渊", kind });
      expect(s.length).toBeGreaterThan(10);
      expect(s).toContain("青鸾");
      expect(s).toContain("墨渊");
    }
    expect(describeProbe({ actor: "青鸾", target: "墨渊", kind: "transmission" })).toContain("递了一句话");
    expect(describeProbe({ actor: "青鸾", target: "墨渊", kind: "spar" })).toContain("切磋了一手");
  });
});
