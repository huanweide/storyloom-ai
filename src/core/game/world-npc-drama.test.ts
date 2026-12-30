import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import {
  NPC_DRAMA_MAX,
  NPC_DRAMA_TEXT_MAX,
  buildNpcDramaPrompt,
  describePersonality,
  mergeNpcDramaIntoThreads,
  parseNpcDramaAnswer,
  personToDramaCast,
  recentDramaLines,
} from "./world-npc-drama";
import { buildSocialIntent, buildTradeLogEntries, parseTradeIntent } from "./social-intent";
import { isLegacyNoise, isLegacyThreadTopic, isLegacyWorldTickEvent } from "./world-feed-filter";
import { runSocialRound } from "./world-social-round";
import { normalizeThreads, pushOutgoing, type RemoteThread } from "./world-inbox";
import type { AcquaintanceEdge } from "./world-acquaintance";

const root = path.join(__dirname, "..", "..", "..");
const read = (rel: string) => fs.readFileSync(path.join(root, rel), "utf8");

/* ── 人物卡 → 给模型看的一段 ───────────────────────────────────────────── */

describe("世界动静 · 人物卡", () => {
  it("性格三种形状（字符串 / 数组 / 结构化对象）都能压成一句话", () => {
    expect(describePersonality("外冷内热，认死理")).toBe("外冷内热，认死理");
    expect(describePersonality(["嘴硬", "心软", ""])).toBe("嘴硬、心软");
    const obj = {
      dominant: "嘴硬心软",
      drive: "查清旧案",
      contradiction: "怕被人看穿",
      habits: ["咬唇", "转茶杯"],
      surface: "见人先笑三分",
      middle: "话到一半就收",
    };
    const s = describePersonality(obj);
    expect(s).toContain("嘴硬心软");
    expect(s).toContain("查清旧案");
    expect(s).toContain("咬唇");
    expect(s).toContain("转茶杯");
    expect(s).toContain("见人先笑三分");
    expect(describePersonality(null)).toBe("");
    expect(describePersonality(undefined)).toBe("");
  });

  it("personToDramaCast 取身份/说话方式/性格/背景；没有卡只留名字", () => {
    const c = personToDramaCast("谢长歌", {
      role: "少宗主",
      title: "九霄少主",
      speech: "话少，句短，爱用反问；从不叫人的全名",
      personality: { dominant: "冷硬", drive: "守住师门" },
      background: "背上有旧伤，雨夜会咳",
    });
    expect(c.name).toBe("谢长歌");
    expect(c.role).toBe("九霄少主");
    expect(c.speech).toContain("话少，句短");
    expect(c.personality).toContain("冷硬");
    expect(c.background).toContain("背上有旧伤");
    expect(personToDramaCast("路人甲", null)).toEqual({
      name: "路人甲",
      role: undefined,
      speech: undefined,
      personality: undefined,
      background: undefined,
    });
  });
});

/* ── prompt ─────────────────────────────────────────────────────────────── */

describe("世界动静 · buildNpcDramaPrompt", () => {
  const input = {
    round: 7,
    place: "藏经阁",
    timeLabel: "第三日 · 黄昏",
    narrative: "雨打在藏经阁的瓦上。青鸾把药炉的火拨小了，说墨渊今日不会来。".repeat(60) + "【尾巴标记】",
    actionText: "阮白去了山门",
    present: ["青鸾"],
    cast: [
      { name: "墨渊", role: "执事", personality: "寡言务实", speech: "句子短，爱用问句收尾", background: "欠青鸾一条命" },
      { name: "青鸾", role: "药庐主人", speech: "声气软，却句句钉人" },
      { name: "谢长歌", role: "少主", personality: "冷硬" },
    ],
    history: Array.from({ length: 10 }, (_, i) => ({ round: i + 1, from: "墨渊", to: "青鸾", text: `旧传音第${i + 1}条` })),
  };

  it("system：立规矩——按人设写、多数传音在 NPC 之间、禁打听模板、可输出空数组、只要 JSON", () => {
    const { system } = buildNpcDramaPrompt(input);
    expect(system).toContain("多数传音是 NPC 彼此之间");
    expect(system).toContain("禁止写「听说了……想弄明白」「我需要了解更多」这类打听模板");
    expect(system).toContain("不要重复");
    expect(system).toContain("没有值得写的就输出 []");
    expect(system).toContain("JSON 数组");
    expect(system).toContain("人物卡里的身份、性情、说话方式、背景决定用词");
    expect(system).toContain("不要加引号");
    // 不再是「谁该找谁」的函数：不出现分数/概率/散列的措辞
    expect(system).not.toContain("好感");
    expect(system).not.toContain("递帖");
  });

  it("user：这一拍/地点/时辰/正文/主角行动/在场/人物卡原样带上；正文截断、历史只留最近 8 条", () => {
    const { user } = buildNpcDramaPrompt(input);
    expect(user).toContain("第 7 拍");
    expect(user).toContain("藏经阁");
    expect(user).toContain("第三日 · 黄昏");
    expect(user).toContain("雨打在藏经阁的瓦上");
    expect(user).not.toContain("【尾巴标记】"); // 1400 字截断
    expect(user).toContain("阮白去了山门");
    expect(user).toContain("青鸾");
    expect(user).toContain("墨渊（身份：执事；性格：寡言务实；说话方式：句子短，爱用问句收尾；背景/近况：欠青鸾一条命）");
    expect(user).toContain("青鸾（身份：药庐主人；说话方式：声气软，却句句钉人）");
    expect(user).toContain("旧传音第10条");
    expect(user).not.toContain("旧传音第1条");
    expect(user).not.toContain("旧传音第2条");
  });

  it("history 缺省时写「（还没有）」，cast 为空不炸，max 受 NPC_DRAMA_MAX 封顶", () => {
    const { system, user } = buildNpcDramaPrompt({ round: 1, cast: [], max: 99 });
    expect(user).toContain("（还没有）");
    expect(user).toContain("（没有可写的人）");
    expect(system).toContain(`0 到 ${NPC_DRAMA_MAX} 个`);
  });
});

/* ── 解析 ───────────────────────────────────────────────────────────────── */

describe("世界动静 · parseNpcDramaAnswer", () => {
  const good = [
    { from: "墨渊", to: "青鸾", text: "药我拿走了。缺的那一味，三日后补给你。", why: "他不想欠人情" },
    { from: "青鸾", to: "谢长歌", text: "你师叔今夜会去药庐。你若真要问，就别带剑。", why: "她夹在中间" },
    { from: "谢长歌", to: "阮白", text: "山门的雪化了再走。别的话，我改日再说。", why: "他难得软了半句" },
  ];

  it("能剥掉代码围栏与前后杂话，读出 JSON 数组，why 可选", () => {
    const raw = "好的，这一拍只有两条：\n```json\n" + JSON.stringify(good.slice(0, 2)) + "\n```\n以上。";
    const out = parseNpcDramaAnswer(raw);
    expect(out).toHaveLength(2);
    expect(out[0]).toEqual({ from: "墨渊", to: "青鸾", text: good[0].text, why: "他不想欠人情" });
    expect(out[1].text).toContain("你师叔今夜会去药庐");
  });

  it("坏条目直接丢：缺字段 / 自己发给自己 / 非对象 / 重复；最多留 3 条；超长截断", () => {
    const raw = JSON.stringify([
      null,
      "墨渊",
      { from: "墨渊", to: "墨渊", text: "自言自语" },
      { from: "墨渊", to: "青鸾", text: "   " },
      { from: "墨渊", to: "青鸾", text: "药我拿走了。" },
      { from: "墨渊", to: "青鸾", text: "药我拿走了。" },
      { from: "青鸾", to: "墨渊", text: "嗯。" },
      { from: "谢长歌", to: "阮白", text: "雪化了再走。" , why: "x".repeat(300) },
      { from: "第四个人", to: "阮白", text: "多出来的第四条" },
      { from: "墨渊", to: "阮白", text: "甲".repeat(400) },
    ]);
    const out = parseNpcDramaAnswer(raw);
    expect(out).toHaveLength(NPC_DRAMA_MAX);
    expect(out.map((x) => x.text)).toEqual(["药我拿走了。", "嗯。", "雪化了再走。"]);
    expect(out[2].why!.length).toBeLessThanOrEqual(120);
    expect(parseNpcDramaAnswer(JSON.stringify([{ from: "甲", to: "乙", text: "丙".repeat(400) }]), ["甲", "乙"]))
      .toEqual([{ from: "甲", to: "乙", text: "丙".repeat(NPC_DRAMA_TEXT_MAX) }]);
  });

  it("给了名单就只认名单上的人（不许模型造人）；不给名单则不设限", () => {
    const raw = JSON.stringify([
      { from: "墨渊", to: "路人甲", text: "名单外的人" },
      { from: "墨渊", to: "阮白", text: "给主角的" },
    ]);
    const out = parseNpcDramaAnswer(raw, ["墨渊", "阮白", "青鸾"]);
    expect(out).toEqual([{ from: "墨渊", to: "阮白", text: "给主角的" }]);
    expect(parseNpcDramaAnswer(raw)).toHaveLength(2);
  });

  it("不是数组 / 坏 JSON / 空串 → []（宁可这一拍没人说话，也不塞模板）", () => {
    for (const raw of ["", "   ", "没有可写的", "{}", '{"from":"墨渊"}', "[{", "null", "[]"]) {
      expect(parseNpcDramaAnswer(raw)).toEqual([]);
    }
    expect(parseNpcDramaAnswer(null as unknown as string)).toEqual([]);
  });
});

/* ── 并入 threads ───────────────────────────────────────────────────────── */

describe("世界动静 · mergeNpcDramaIntoThreads", () => {
  const lines = [
    { from: "墨渊", to: "青鸾", text: "药我拿走了。缺的那一味，三日后补给你。", why: "交差" },
    { from: "青鸾", to: "谢长歌", text: "你师叔今夜会去药庐。你若真要问，就别带剑。" },
  ];

  it("没有传音 → threads 原样（规范化后）返回", () => {
    const base: RemoteThread[] = [
      normalizeThreads([{ id: "th-a", kind: "dm", with: "阮白", members: ["阮白", "青鸾"], messages: [{ id: "m1", from: "阮白", round: 1, text: "在吗", by: "player" }] }])[0],
    ];
    expect(mergeNpcDramaIntoThreads({ threads: base, lines: [], round: 5, seed: 1 })).toHaveLength(1);
  });

  it("新的一对 → 开一条私聊：by=npc、round 落账，status 回 open、无 replyDueRound（不再触发模板回话）", () => {
    const out = mergeNpcDramaIntoThreads({ threads: [], lines: lines.slice(0, 1), round: 8, seed: 42 });
    expect(out).toHaveLength(1);
    const t = out[0];
    expect(t.kind).toBe("dm");
    expect(t.with).toBe("青鸾");
    expect(t.members).toEqual(expect.arrayContaining(["墨渊", "青鸾"]));
    expect(t.status).toBe("open");
    expect(t.replyDueRound).toBeUndefined();
    expect(t.openedRound).toBe(8);
    expect(t.lastRound).toBe(8);
    expect(t.turns).toBe(1);
    expect(t.messages).toHaveLength(1);
    expect(t.messages[0]).toMatchObject({ from: "墨渊", round: 8, text: lines[0].text, by: "npc" });
  });

  it("同一对人：回信接在同一条线程里（不新开），turns 递增", () => {
    let out = mergeNpcDramaIntoThreads({ threads: [], lines: lines.slice(0, 1), round: 8, seed: 42 });
    const id = out[0].id;
    out = mergeNpcDramaIntoThreads({
      threads: out,
      lines: [{ from: "青鸾", to: "墨渊", text: "补不齐就别来见我。" }],
      round: 9,
      seed: 42,
    });
    expect(out).toHaveLength(1);
    expect(out[0].id).toBe(id);
    expect(out[0].messages).toHaveLength(2);
    expect(out[0].messages[1]).toMatchObject({ from: "青鸾", round: 9, text: "补不齐就别来见我。", by: "npc" });
    expect(out[0].turns).toBe(2);
    expect(out[0].status).toBe("open");
  });

  it("已有旧私聊（含玩家参与过的）就顺接；写给主角的传音主角在 members 里", () => {
    const existing = normalizeThreads([
      {
        id: "th-old",
        kind: "dm",
        with: "墨渊",
        members: ["阮白", "墨渊"],
        topic: "药钱",
        intent: "chat",
        status: "open",
        messages: [{ id: "m0", from: "墨渊", round: 6, text: "药钱记我账上。", by: "npc" }],
        openedRound: 6,
        lastRound: 6,
        turns: 1,
      },
    ]);
    const out = mergeNpcDramaIntoThreads({
      threads: existing,
      lines: [{ from: "墨渊", to: "阮白", text: "账上的药钱不必还了。今晚别去药庐。" }],
      round: 9,
      seed: 7,
    });
    expect(out).toHaveLength(1);
    expect(out[0].id).toBe("th-old");
    expect(out[0].messages).toHaveLength(2);
    expect(out[0].messages[1]).toMatchObject({ from: "墨渊", round: 9, text: "账上的药钱不必还了。今晚别去药庐。", by: "npc" });
  });

  it("旧 drive 模板线程不接：新传音另开一条干净的（否则会被 feed 的旧线程过滤藏起来）", () => {
    const legacy = normalizeThreads([
      {
        id: "th-old-noise",
        kind: "dm",
        with: "厉无殇",
        members: ["墨渊", "厉无殇", "花无瑕"],
        topic: "听说了「花无瑕在寝殿托人递了",
        status: "open",
        intent: "warn",
        messages: [{ id: "m1", from: "墨渊", round: 5, text: "你说的我记下了。真假，我自己会查。", by: "npc" }],
        openedRound: 5,
        lastRound: 5,
        turns: 1,
      },
    ]);
    const out = mergeNpcDramaIntoThreads({
      threads: legacy,
      lines: [{ from: "墨渊", to: "厉无殇", text: "药庐那边，你替我去看一趟。" }],
      round: 9,
      seed: 3,
    });
    expect(out).toHaveLength(2);
    const fresh = out.find((t) => t.id !== "th-old-noise")!;
    expect(fresh.messages).toHaveLength(1);
    expect(fresh.messages[0]).toMatchObject({ from: "墨渊", round: 9, text: "药庐那边，你替我去看一趟。", by: "npc" });
    expect(isLegacyThreadTopic(fresh.topic)).toBe(false);
    expect(out.find((t) => t.id === "th-old-noise")!.messages).toHaveLength(1);
  });

  it("多条互不相干的人 → 各自成线程；normalizeThreads/pushOutgoing 的老规矩不破（截 240 字）", () => {
    const out = mergeNpcDramaIntoThreads({
      threads: [],
      lines: [...lines, { from: "谢长歌", to: "墨渊", text: "长".repeat(300) }],
      round: 4,
      seed: 9,
    });
    expect(out).toHaveLength(3);
    const long = out.find((t) => t.members.includes("谢长歌") && t.members.includes("墨渊"));
    expect(long?.messages[0].text.length).toBe(240);
  });

  it("recentDramaLines：从 threads 里回读最近 n 条（给「不要重复」黑名单）", () => {
    const out = mergeNpcDramaIntoThreads({ threads: [], lines, round: 4, seed: 9 });
    const recent = recentDramaLines(out, 8);
    expect(recent).toHaveLength(2);
    expect(recent[0]).toMatchObject({ from: "墨渊", to: "青鸾", text: lines[0].text });
    expect(recent[1]).toMatchObject({ from: "青鸾", to: "谢长歌", text: lines[1].text });
    expect(recentDramaLines(out, 1)).toHaveLength(1);
  });

  it("并入之后再跑一轮：narrativeDriven 下不会冒出模板回话；默认模式才会动", () => {
    const merged = mergeNpcDramaIntoThreads({ threads: [], lines: lines.slice(0, 1), round: 3, seed: 5 });
    const input = {
      round: 4,
      seed: 5,
      playerName: "阮白",
      here: "藏经阁",
      people: ["墨渊", "青鸾"],
      links: [],
      threads: merged,
    };
    const quiet = runSocialRound({ ...input, narrativeDriven: true });
    const t = quiet.threads.find((x) => x.id === merged[0].id)!;
    expect(t.messages).toHaveLength(1);
    expect(quiet.log).toEqual([]);
    expect(quiet.drives).toEqual([]);
  });
});

/* ── narrativeDriven：关掉打听模板与散列驱动 ─────────────────────────────── */

describe("世界动静 · narrativeDriven", () => {
  const base = {
    round: 5,
    seed: 3,
    playerName: "阮白",
    here: "藏经阁",
    people: ["墨渊", "青鸾"],
    placeOf: () => "藏经阁",
    relations: [{ a: "墨渊", b: "青鸾", level: 55 }],
    events: [{ text: "城西渡口今夜戒严", place: "城西", round: 5 }],
  };

  it("默认（旧行为）不变：好感/事件仍派生 drive", () => {
    const dflt = runSocialRound(base);
    expect(dflt.drives.length).toBeGreaterThan(0);
  });

  it("narrativeDriven：一条 drive 都不派生、不递帖、不冒「听说了…说了一句」", () => {
    const out = runSocialRound({ ...base, narrativeDriven: true });
    expect(out.drives).toEqual([]);
    expect(out.threads).toEqual([]);
    expect(out.pendingInbound).toEqual([]);
    expect(out.towardPlayer).toEqual([]);
    expect(JSON.stringify(out.log)).not.toContain("听说了");
    expect(JSON.stringify(out.log)).not.toContain("递了名帖");
  });

  it("narrativeDriven：旧 awaiting 的 NPC 线程不再被 advanceThreads 自动回话（回不回交给下一拍模型）", () => {
    const seeds = normalizeThreads([
      {
        id: "th-old",
        kind: "dm",
        with: "青鸾",
        members: ["墨渊", "青鸾"],
        topic: "旧事",
        intent: "ask",
        status: "awaiting",
        replyDueRound: 5,
        messages: [{ id: "m1", from: "墨渊", round: 4, text: "那件事，你查到了多少？", by: "npc" }],
        openedRound: 4,
        lastRound: 4,
        turns: 1,
      },
    ]);
    const quiet = runSocialRound({ ...base, threads: seeds, narrativeDriven: true });
    const t = quiet.threads.find((x) => x.id === "th-old")!;
    expect(t.messages).toHaveLength(1);
    expect(t.status).toBe("awaiting");
    // 旧路径仍会推进（保持兼容）
    const loud = runSocialRound({ ...base, threads: seeds });
    expect(loud.threads.find((x) => x.id === "th-old")!.messages.length).toBeGreaterThan(1);
  });
});

/* ── 交易进世界动静 ─────────────────────────────────────────────────────── */

describe("世界动静 · 交易落进「交易」栏", () => {
  const trade = () =>
    buildSocialIntent({
      kind: "trade",
      actorName: "阮白",
      targetName: "墨渊",
      items: ["半包药材", "旧帕子"],
      want: ["缺页簿子", "半张残页"],
      terms: ["三日后归还", "不许过问来处"],
      text: "我拿这些换你手里的残页",
      place: "藏经阁",
    });

  it("buildTradeLogEntries：读回 buildSocialIntent 生成的那段交易意图，产出一条 verb=trade 的动静（未成交）", () => {
    const txt = trade();
    expect(txt).toContain("【交易 · 推演意图");
    const logs = buildTradeLogEntries(txt, "阮白", 12);
    expect(logs).toHaveLength(1);
    const e = logs[0];
    expect(e.verb).toBe("trade");
    expect(e.outcome).toBe("waiting");
    expect(e.actor).toBe("阮白");
    expect(e.target).toBe("墨渊");
    expect(e.round).toBe(12);
    expect(e.id).toBe("soc-trade-12-阮白-墨渊");
    expect(e.text).toContain("阮白向墨渊提出交易");
    expect(e.text).toContain("拿出 半包药材、旧帕子");
    expect(e.text).toContain("想换 缺页簿子、半张残页");
    expect(e.text).toContain("条件：三日后归还；不许过问来处");
    expect(e.text).toContain("附言：我拿这些换你手里的残页");
    expect(e.text).toContain("只是报价，还没成交");
    expect(e.knownBy).toEqual(["阮白", "墨渊"]);
  });

  it("parseTradeIntent：只有条件 / 只有附言也算报价；非交易意图 / 自言自语（same name）→ null", () => {
    const onlyTerms = buildSocialIntent({ kind: "trade", actorName: "阮白", targetName: "墨渊", terms: ["事成之后替我办一件事"] });
    expect(parseTradeIntent(onlyTerms)).toMatchObject({ actor: "阮白", target: "墨渊", terms: ["事成之后替我办一件事"] });
    const onlyText = buildSocialIntent({ kind: "trade", actorName: "阮白", targetName: "墨渊", text: "三枚灵石换你的剑，成不成？" });
    expect(parseTradeIntent(onlyText)).toMatchObject({ note: "三枚灵石换你的剑，成不成？", give: [], want: [] });
    const self = buildSocialIntent({ kind: "trade", actorName: "阮白", targetName: "阮白", text: "盘算一下" });
    expect(parseTradeIntent(self)).toBeNull();
    expect(parseTradeIntent(buildSocialIntent({ kind: "speak", actorName: "阮白", targetName: "墨渊", text: "喂" }))).toBeNull();
    expect(parseTradeIntent("随便说点什么")).toBeNull();
    expect(parseTradeIntent("")).toBeNull();
    expect(buildTradeLogEntries("不是交易", "阮白", 1)).toEqual([]);
  });

  it("玩家名以存档扮演名为准（不跟着意图里的旧名字走）", () => {
    const logs = buildTradeLogEntries(trade(), "阿白", 3);
    expect(logs[0].actor).toBe("阿白");
    expect(logs[0].text.startsWith("阿白向墨渊提出交易")).toBe(true);
  });
});

/* ── 旧模板噪声过滤 + 接线 ──────────────────────────────────────────────── */

describe("世界动静 · 旧模板噪声过滤", () => {
  it("拦下旧「函数推演」的打听/递帖模板句", () => {
    expect(isLegacyNoise("厉无殇传音给周伯说了一句听说了「花无瑕在藏经阁托人递了句")).toBe(true);
    expect(isLegacyNoise("墨渊向青鸾递了名帖（听说了「顾砚在九霄修仙界四处打听一桩旧事」，想弄明白；还没通传音，先递帖）")).toBe(true);
    expect(isLegacyNoise("听说了「周捕头在矿道闭门不出」，想弄明白")).toBe(true);
  });

  it("真人写的传音、交易记录、普通事实不误伤", () => {
    for (const s of [
      "药我拿走了。缺的那一味，三日后补给你。",
      "阮白向墨渊提出交易：拿出 半包药材；想换 缺页簿子。（只是报价，还没成交）",
      "顾砚把旧案卷宗翻到了第三页，忽然停了手。",
      "你说的我记下了。真假，我自己会查。",
    ]) {
      expect(isLegacyNoise(s)).toBe(false);
    }
  });

  it("拦下旧 planWorldTick 的散列空话事件；真事件不拦", () => {
    expect(isLegacyWorldTickEvent({ source: "intent:顾砚", text: "随便什么" })).toBe(true);
    expect(isLegacyWorldTickEvent({ text: "顾砚在九霄修仙界四处打听一桩旧事" })).toBe(true);
    expect(isLegacyWorldTickEvent({ text: "青鸾连着几夜没露面" })).toBe(true);
    expect(isLegacyWorldTickEvent({ text: "谢长歌在玄天神宫正殿收拾行李，像是要走" })).toBe(true);
    expect(isLegacyWorldTickEvent({ source: "semantic:rumor", text: "青鸾辞了药庐的差事" })).toBe(false);
    expect(isLegacyWorldTickEvent({ source: "action:谢长歌", text: "谢长歌到了藏经阁" })).toBe(false);
  });

  it("旧模板线程（topic 是被截断的「听说了「…」）整条不显示；传音正文当 topic 的新线程不受影响", () => {
    expect(isLegacyThreadTopic("听说了「花无瑕在寝殿托人递了")).toBe(true);
    expect(isLegacyThreadTopic("听说了「玄天神宫在藏经阁动手")).toBe(true);
    expect(isLegacyThreadTopic("想弄明白那桩旧事")).toBe(true);
    expect(isLegacyThreadTopic("药我拿走了。缺的那一味，三日后补给")).toBe(false);
    expect(isLegacyThreadTopic("药钱")).toBe(false);
    expect(isLegacyThreadTopic("")).toBe(false);
    expect(isLegacyThreadTopic(undefined)).toBe(false);
  });
});

describe("世界动静 · 接线（改引擎/路由/界面的人别把线拆了）", () => {
  const engine = read("src/core/game/game-engine.ts");
  const feedRoute = read("src/app/api/game/world/feed/route.ts");
  const worldFeed = read("src/components/game/saga/WorldFeed.tsx");

  it("引擎：每轮起一次 NPC 传音（并行发出、写库前等它回）并写入 threadsForWrite", () => {
    expect(engine).toContain("const npcDramaPromise: Promise<NpcDramaLine[]>");
    expect(engine).toContain("buildNpcDramaPrompt({");
    expect(engine).toMatch(/const rawAns\s*=\s*await completeText\(pr\.system,\s*pr\.user,\s*\{\s*config:\s*llmConfig,\s*temperature:\s*0\.9,\s*maxTokens:\s*520\s*\}\)/);
    expect(engine).toContain("parseNpcDramaAnswer(rawAns, [...cast.map((c) => c.name), playerName], npcDramaEdges)");
    expect(engine).toContain("const npcDramaLines = await npcDramaPromise;");
    expect(engine).toContain("mergeNpcDramaIntoThreads({");
    expect(engine).toContain("threads: threadsForWrite,");
    {
      const start = engine.indexOf("const extForWrite = serializeExtensions({");
      const end = engine.indexOf("npcEvents: npcEventsFinal,", start);
      expect(start).toBeGreaterThan(0);
      expect(end).toBeGreaterThan(start);
      const writeBlock = engine.slice(start, end);
      expect(writeBlock).toContain("threads: threadsForWrite,");
      expect(writeBlock).toContain("socialLog: socialLogForWrite,");
      expect(writeBlock).not.toContain("threads: social.threads,");
      expect(writeBlock).not.toContain("socialLog: social.log,");
    }
  });

  it("引擎：世界 tick 停用散列模板（every: 0），社交回合走 narrativeDriven", () => {
    expect(engine).toContain("every: 0,");
    expect(engine).toContain("narrativeDriven: true,");
    expect(engine).toContain('buildTradeLogEntries(String(input.actionText || "")');
    expect(engine).toContain("socialLog: socialLogForWrite,");
    // 旧的 16 字截断源头不再被引擎的每轮世界线调用（world-drive / world-social 仅留作默认兼容）
    expect(engine).not.toContain("听说了「${ev.text.slice(0, 16)}");
  });

  it("feed 路由：旧模板噪声被滤掉，预览放开到 300 字", () => {
    expect(feedRoute).toContain('from "@/core/game/world-feed-filter"');
    expect(feedRoute).toContain("isLegacyNoise(preview)");
    expect(feedRoute).toContain("isLegacyNoise(text) || isLegacyNoise(String(s.motive");
    expect(feedRoute).toContain("if (isLegacyThreadTopic(t.topic)) continue;");
    expect(feedRoute).toContain("isLegacyWorldTickEvent(w as AnyRec)");
    expect(feedRoute).toContain("clip(last?.text, 300)");
    expect(feedRoute).toContain("preview: clip(text, 300)");
    expect(feedRoute).not.toContain("clip(last?.text, 90)");
    expect(feedRoute).not.toContain("clip(text, 90)");
    // 交易那一栏仍认 verb=trade
    expect(feedRoute).toContain('if (verb === "trade") kind = "trade";');
  });

  it("WorldFeed：.wf-preview 不再两行截断（全文 pre-wrap 显示）", () => {
    const m = worldFeed.match(/\.wf-preview\{[^}]*\}/);
    expect(m).toBeTruthy();
    expect(m![0]).toContain("white-space:pre-wrap");
    expect(m![0]).not.toContain("line-clamp");
    expect(m![0]).not.toContain("-webkit-box");
  });

  it("引擎（v3.38.0）：相识账喂进提示词、解析与合并三道，传音短期记忆落库", () => {
    expect(engine).toContain("const npcDramaEdges = mergeAcquaintanceEdges(");
    expect(engine).toContain("acquaintancesOf(npcDramaEdges, c.name).filter((n) => allowedNames.has(n))");
    expect(engine).toContain("recentChatMemory(memAll, c.name, { limit: 2 })");
    expect(engine).toContain("const chatMemoryStep = advanceChatMemory({");
    expect(engine).toContain("acquaintances: acquaintancesForWrite,");
    expect(engine).toContain("chatMemory: chatMemoryStep.memory,");
  });
});

/* ── v3.38.0 相识论 & 短期记忆：prompt / 解析 / 合并 ───────────────────── */

describe("v3.38.0 相识论 & 短期记忆 · 传到 prompt / 解析 / 合并", () => {
  const edges: AcquaintanceEdge[] = [
    { a: "墨渊", b: "青鸾", round: 0, from: "setup" },
    { a: "墨渊", b: "阮白", round: 0, from: "setup" },
    { a: "青鸾", b: "谢长歌", round: 2, from: "thread" },
  ].map((e) => (e.a <= e.b ? e : { ...e, a: e.b, b: e.a })) as AcquaintanceEdge[];

  it("cast 带 knows/recent：逐人列『认得的人（只能传给这些）』与最近传音；没给 knows 的不冒新行", () => {
    const { system, user } = buildNpcDramaPrompt({
      round: 8,
      playerName: "阮白",
      cast: [
        { name: "墨渊", role: "神君", knows: ["阮白", "青鸾"], recent: ["收到阮白说：「药我收了」"] },
        { name: "周伯", role: "外院管事", knows: [] },
        { name: "谢长歌", role: "少主" },
      ],
    });
    expect(system).toContain("只能写给「认得的人」里的人");
    expect(system).toContain("不要让全天下的人都认识主角");
    expect(system).toContain("或主角「阮白」");
    expect(system).toContain("『认得的人（只能传给这些）』");
    expect(user).toContain("墨渊（身份：神君）");
    expect(user).toContain("  认得的人（只能传给这些）：阮白、青鸾");
    expect(user).toContain("  最近传音里留下的话：收到阮白说：「药我收了」");
    expect(user).toContain("  认得的人：一个也没有——这一拍不能传出任何传音");
    expect(user).not.toContain("谢长歌（身份：少主）\n  认得的人");
  });

  it("parse：给了相识账，没来往的两人写出来也不收；认得的照收；不给 edges 保持旧行为", () => {
    const raw = JSON.stringify([
      { from: "墨渊", to: "阮白", text: "药可还够？", why: "记挂" },
      { from: "墨渊", to: "谢长歌", text: "别来无恙。", why: "没来往" },
      { from: "周伯", to: "青鸾", text: "外院扫完了。", why: "没来往" },
    ]);
    const names = ["墨渊", "青鸾", "谢长歌", "周伯", "阮白"];
    expect(parseNpcDramaAnswer(raw, names)).toHaveLength(3);
    const out = parseNpcDramaAnswer(raw, names, edges);
    expect(out.map((l) => `${l.from}>${l.to}`)).toEqual(["墨渊>阮白"]);
  });

  it("merge：给了 edges，不在账上的两人一律不收", () => {
    const threads = mergeNpcDramaIntoThreads({
      threads: [],
      round: 3,
      seed: 42,
      playerName: "阮白",
      edges,
      lines: [
        { from: "墨渊", to: "阮白", text: "药可还够？", why: "记挂" },
        { from: "谢长歌", to: "周伯", text: "外院的事，你盯着。", why: "没来往" },
      ],
    });
    expect(threads).toHaveLength(1);
    expect(threads[0].messages[0].text).toBe("药可还够？");
  });
});

/* 让 TS 不抱怨未使用的导入（pushOutgoing 在合并路径里由模块内部调用） */
void pushOutgoing;
