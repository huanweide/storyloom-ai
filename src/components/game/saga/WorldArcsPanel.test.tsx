// @vitest-environment jsdom
/**
 * 天下事面板（WorldArcsPanel）—— 体验与可读性守卫
 *
 * 口径（2026-12-31 第二轮）：
 *  - 阶段轨：已起念 → 初闻风声 → 正当时 → 已入局，当前步高亮；
 *  - 隐藏随机事件「无人知晓」：不给入局、不露人/物/撞点细节（天机不可泄）；
 *  - 入局按钮只给「可入局」的弧（canEnter）；已起念写「风声未出」禁用，已入局写「已入局」；
 *  - 详情默认折叠（已入局的弧默认展开），撞点直接露在卡面；
 *  - 提前听一回 / 入局都真发 POST，入局后给出「已动身前往」回执；
 *  - 面板不得出现「推演一步」这类机械推进表达（世界顺着剧情自己走，按钮只是提前听风声）。
 */
import { describe, it, expect, afterEach, vi } from "vitest";
import { render, cleanup, fireEvent, waitFor } from "@testing-library/react";
import WorldArcsPanel from "./WorldArcsPanel";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const steps = (current: string) =>
  [
    { key: "seed", label: "已起念" },
    { key: "rumor", label: "初闻风声" },
    { key: "open", label: "正当时" },
    { key: "active", label: "已入局" },
  ].map((s, i) => ({
    ...s,
    reached: current === "ended" ? true : i <= ["seed", "rumor", "open", "active"].indexOf(current),
    current: current !== "ended" && s.key === current,
  }));

function baseArcs(): any[] {
  return [
    {
      id: "arc_long",
      kind: "long",
      kindLabel: "长期事件",
      title: "嵩山·论剑",
      premise: "每隔百年，绝顶高手登嵩山争天下第一。",
      place: "嵩山",
      stage: "rumor",
      stageLabel: "初闻风声",
      stakes: "若无人应战，旧约作废。",
      sites: [{ name: "山门", tier: "outer", tierLabel: "外围", purpose: "验明资格" }],
      actors: [
        {
          name: "桑观澜",
          role: "主事人",
          want: "立威并攥紧「旧约」",
          stance: "wildcard",
          stanceLabel: "变数",
          knows: ["桑观澜：主事人，立威并攥紧「旧约」"],
        },
      ],
      things: [{ name: "旧约", want: "等一个新魁首" }],
      clashes: [{ id: "wc1", kind: "contest", text: "三人都盯上了「旧约」——在「嵩山」迟早撞上" }],
      agenda: [{ stage: "rumor", text: "风声已出" }],
      rewards: ["天下第一的名头"],
      hidden: false,
      canEnter: true,
      progress: steps("rumor"),
    },
    {
      id: "arc_ch",
      kind: "channel",
      kindLabel: "长期资源渠道",
      title: "北原·三重城",
      premise: "北原地底有座三重旧城。",
      place: "北原",
      stage: "active",
      stageLabel: "已入局",
      stakes: "好东西会被更早下去的人搬空。",
      sites: [{ name: "城墙下", tier: "outer", tierLabel: "外城", purpose: "打听规矩" }],
      actors: [{ name: "守将甲", role: "外城守将", want: "收路费", stance: "guardian", stanceLabel: "守关", knows: [] }],
      things: [{ name: "内城凭证", want: "只认过了试炼的人" }],
      clashes: [{ id: "wc2", kind: "contest", text: "守将甲、执事乙都盯上了「内城凭证」" }],
      agenda: [],
      rewards: ["内城凭证"],
      hidden: false,
      canEnter: false,
      progress: steps("active"),
    },
    {
      id: "arc_sp",
      kind: "spark",
      kindLabel: "随机事件",
      title: "神兵天降",
      premise: "昨夜天边坠下一线亮光。",
      place: "城郊野地",
      stage: "rumor",
      stageLabel: "初闻风声",
      stakes: "不理它，三天内兵刃就被人带走。",
      sites: [{ name: "坠处", tier: "outer", tierLabel: "外围", purpose: "看看它" }],
      actors: [{ name: "方宿老", role: "一方宿老", want: "护住兵刃", stance: "guardian", stanceLabel: "守关", knows: [] }],
      things: [{ name: "断纹兵刃", want: "认第一个拔它的人" }],
      clashes: [{ id: "wc9", kind: "contest", text: "方宿老、拾荒客都盯上了「断纹兵刃」" }],
      agenda: [],
      rewards: ["那柄兵刃"],
      hidden: true,
      canEnter: false,
      progress: steps("rumor"),
    },
    {
      id: "arc_seed",
      kind: "long",
      kindLabel: "长期事件",
      title: "泰山·论剑",
      premise: "泰山之巅还没有动静。",
      place: "泰山",
      stage: "seed",
      stageLabel: "已起念",
      stakes: "若无人应战，旧约作废。",
      sites: [],
      actors: [],
      things: [],
      clashes: [],
      agenda: [],
      rewards: ["名头"],
      hidden: false,
      canEnter: false,
      progress: steps("seed"),
    },
  ];
}

const facts = [
  {
    id: "f1",
    round: 2,
    kind: "world",
    weight: "notable",
    place: "嵩山",
    text: "嵩山·论剑：每隔百年，绝顶高手登嵩山争天下第一。",
    truth: "true",
    confidence: "rumor",
    via: "heard",
  },
];

function mockFetch(arcs = baseArcs()) {
  const calls: Array<{ url: string; method: string; body?: any }> = [];
  const fn = vi.fn(async (url: any, init?: any) => {
    const method = init?.method || "GET";
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({ url: String(url), method, body });
    const payload = { ok: true, round: 3, sagaId: "saga-test", arcs, facts, ...(body?.action === "enter" ? { enteredAt: "嵩山" } : {}) };
    return new Response(JSON.stringify(payload), { status: 200, headers: { "content-type": "application/json" } });
  });
  vi.stubGlobal("fetch", fn as any);
  return calls;
}

describe("天下事面板 · 体验与可读性", () => {
  it("每张卡有阶段轨 4 步（已起念/初闻风声/正当时/已入局）且当前步唯一高亮；顶部有计数", async () => {
    mockFetch();
    const { container } = render(<WorldArcsPanel sessionId="sess-1" />);
    await waitFor(() => expect(container.querySelectorAll(".wa-card").length).toBe(4));
    const first = container.querySelector('[data-arc-id="arc_long"]')!;
    const items = [...first.querySelectorAll(".wa-track li")];
    expect(items.map((li) => li.textContent)).toEqual(["已起念", "初闻风声", "正当时", "已入局"]);
    expect(items[1].getAttribute("data-current")).toBe("1");
    expect(items[1].getAttribute("data-reached")).toBe("1");
    expect(items[0].getAttribute("data-reached")).toBe("1");
    expect(items[2].getAttribute("data-reached")).toBeNull();
    expect(first.querySelectorAll('[data-current="1"]').length).toBe(1);
    expect(container.querySelector('[data-world-arcs-count]')!.textContent).toContain("在走 3");
    expect(container.querySelector('[data-world-arcs-count]')!.textContent).toContain("已入局 1");
  });

  it("隐藏随机事件「无人知晓」：不露人物/物品/撞点，不给入局按钮，只留一句天机提示", async () => {
    mockFetch();
    const { container } = render(<WorldArcsPanel sessionId="sess-1" />);
    await waitFor(() => expect(container.querySelectorAll(".wa-card").length).toBe(4));
    const spark = container.querySelector('[data-arc-id="arc_sp"]')!;
    expect(spark.textContent).toContain("神兵天降");
    expect(spark.textContent).toContain("无人知晓");
    expect(spark.querySelector('[data-world-arcs-enter]')).toBeNull();
    // 细节一律不露
    expect(spark.textContent).not.toContain("方宿老");
    expect(spark.textContent).not.toContain("断纹兵刃");
    expect(spark.textContent).not.toContain("坠处");
    expect(spark.textContent).not.toContain("都盯上了");
  });

  it("入局按钮只给可入局的弧：可入局＝可点、已起念＝禁用「风声未出」、已入局＝无按钮显示「已入局」", async () => {
    mockFetch();
    const { container } = render(<WorldArcsPanel sessionId="sess-1" />);
    await waitFor(() => expect(container.querySelectorAll(".wa-card").length).toBe(4));
    const long = container.querySelector('[data-arc-id="arc_long"]')!;
    const enter = long.querySelector('[data-world-arcs-enter="arc_long"]') as HTMLButtonElement;
    expect(enter).toBeTruthy();
    expect(enter.disabled).toBe(false);

    const seed = container.querySelector('[data-arc-id="arc_seed"]')!;
    const seedBtn = seed.querySelector("button.wa-enter") as HTMLButtonElement;
    expect(seedBtn).toBeTruthy();
    expect(seedBtn.disabled).toBe(true);
    expect(seedBtn.textContent).toContain("风声未出");
    expect(seed.contains(seedBtn)).toBe(true);

    const ch = container.querySelector('[data-arc-id="arc_ch"]')!;
    expect(ch.querySelector("[data-world-arcs-enter]")).toBeNull();
    expect(ch.textContent).toContain("已入局");
  });

  it("撞点直接露在卡面；地方/人/物/知晓收进折叠详情（已入局的弧默认展开）", async () => {
    mockFetch();
    const { container } = render(<WorldArcsPanel sessionId="sess-1" />);
    await waitFor(() => expect(container.querySelectorAll(".wa-card").length).toBe(4));
    const long = container.querySelector('[data-arc-id="arc_long"]')!;
    // 撞点在卡面、不在 details 里
    expect(long.querySelector(".wa-clashes")!.textContent).toContain("旧约");
    const details = long.querySelector("details.wa-details") as HTMLDetailsElement;
    expect(details).toBeTruthy();
    expect(details.open).toBe(false);
    expect(details.textContent).toContain("旧约"); // 物
    expect(details.textContent).toContain("山门"); // 地方
    expect(details.textContent).toContain("知晓："); // 角色知闻
    fireEvent.click(details.querySelector("summary")!);
    expect(long.querySelector("details.wa-details")!.hasAttribute("open")).toBe(true);

    const ch = container.querySelector('[data-arc-id="arc_ch"]')!;
    const chDetails = ch.querySelector("details.wa-details") as HTMLDetailsElement;
    expect(chDetails.open).toBe(true);
  });

  it("面板不出现「推演一步」机械文案；推进按钮是「提前听一回」并说明世界自己会走", async () => {
    mockFetch();
    const { container } = render(<WorldArcsPanel sessionId="sess-1" />);
    await waitFor(() => expect(container.querySelectorAll(".wa-card").length).toBe(4));
    const btn = container.querySelector("[data-world-arcs-advance]")!;
    expect(btn.textContent).toContain("提前听一回");
    expect(container.querySelector(".wa-panel")!.textContent).not.toContain("推演一步");
    expect(btn.getAttribute("title")).toContain("局势自会");
  });

  it("点入局发 POST enter 并显示「已动身前往」回执；点提前听一回发 POST advance", async () => {
    const calls = mockFetch();
    const { container, getByText } = render(<WorldArcsPanel sessionId="sess-1" />);
    await waitFor(() => expect(container.querySelectorAll(".wa-card").length).toBe(4));
    fireEvent.click(container.querySelector('[data-world-arcs-enter="arc_long"]')!);
    await waitFor(() =>
      expect(calls.some((c) => c.method === "POST" && c.body?.action === "enter" && c.body?.arcId === "arc_long")).toBe(true),
    );
    expect(await waitFor(() => getByText(/已动身前往/))).toBeTruthy();
    fireEvent.click(container.querySelector("[data-world-arcs-advance]")!);
    await waitFor(() => expect(calls.some((c) => c.method === "POST" && c.body?.action === "advance")).toBe(true));
  });

  it("「我已知道的事」按口径标注：听说是听说，亲历是亲历；无事实时整块不出现", async () => {
    mockFetch();
    const { container } = render(<WorldArcsPanel sessionId="sess-1" />);
    await waitFor(() => expect(container.querySelectorAll(".wa-card").length).toBe(4));
    const factsBlock = container.querySelector("[data-world-facts]")!;
    expect(factsBlock.textContent).toContain("听说");
    expect(factsBlock.textContent).toContain("嵩山·论剑");
    cleanup();
    vi.unstubAllGlobals();
    const fn = vi.fn(async () => new Response(JSON.stringify({ ok: true, round: 3, arcs: baseArcs(), facts: [] }), { status: 200 }));
    vi.stubGlobal("fetch", fn as any);
    const second = render(<WorldArcsPanel sessionId="sess-2" />);
    await waitFor(() => expect(second.container.querySelectorAll(".wa-card").length).toBe(4));
    expect(second.container.querySelector("[data-world-facts]")).toBeNull();
  });

  it("剧情考据载体：点开读碑/规矩榜看剧情，点开 NPC 拒答看「不配」硬反馈而不是没回音", async () => {
    const arcs = baseArcs();
    arcs[0].lore = [
      { carrier: "规矩榜", title: "论剑旧例", text: "签生死状并押一件镇派之物为注", source: "贺守拙" },
      { carrier: "口述", title: "守关人", text: "", source: "贺守拙", refusal: "你还不配问二十年前那一战" },
    ];
    mockFetch(arcs);
    const { container } = render(<WorldArcsPanel sessionId="sess-1" />);
    await waitFor(() => expect(container.querySelectorAll(".wa-card").length).toBe(4));
    const lore = container.querySelector('[data-world-arcs-lore]')!;
    expect(lore.textContent).toContain("自己去打听");
    const btns = lore.querySelectorAll(".wa-lore-btn");
    expect(btns).toHaveLength(2);
    fireEvent.click(btns[0]);
    expect(lore.textContent).toContain("押一件镇派之物为注");
    fireEvent.click(btns[1]);
    expect(lore.querySelector(".wa-lore-refusal")!.textContent).toContain("不配问");
  });

  it("物品渲染成视觉卡：有 imageUrl 出真图，无图给「显形」按钮并 POST 生图", async () => {
    const arcs = baseArcs();
    arcs[0].things = [
      { name: "玄铁重剑", want: "认持剑人", effect: "破护体真气", imageUrl: "/api/game/saga/saga-test/items/image?name=%E7%8E%84%E9%93%81%E9%87%8D%E5%89%91" },
      { name: "九阴真经", want: "补全下卷", effect: "疗伤续命" },
    ];
    const calls = mockFetch(arcs);
    calls.push({ url: "", method: "" }); // 占位，真生在下方单独拦截
    vi.unstubAllGlobals();
    const fn = vi.fn(async (url: any, init?: any) => {
      const method = init?.method || "GET";
      const body = init?.body ? JSON.parse(String(init.body)) : undefined;
      calls.push({ url: String(url), method, body });
      if (String(url).includes("/items/image") && method === "POST") {
        return new Response(JSON.stringify({ ok: true, url: "/api/game/saga/saga-test/items/image?name=jiuyin&t=1" }), { status: 200 });
      }
      return new Response(JSON.stringify({ ok: true, round: 3, sagaId: "saga-test", arcs, facts }), { status: 200 });
    });
    vi.stubGlobal("fetch", fn as any);
    const { container } = render(<WorldArcsPanel sessionId="sess-1" />);
    await waitFor(() => expect(container.querySelectorAll(".wa-card").length).toBe(4));
    const things = container.querySelector('[data-world-arcs-things]')!;
    expect(things.querySelector('[data-unified-item="玄铁重剑"] img')).toBeTruthy();
    const reveal = things.querySelector('[data-unified-item="九阴真经"] .wa-item-reveal')!;
    expect(reveal).toBeTruthy();
    fireEvent.click(reveal);
    await waitFor(() =>
      expect(calls.some((c) => c.method === "POST" && c.url.includes("/items/image") && c.body?.name === "九阴真经")).toBe(true),
    );
    // 显形成功后必须真的渲染出 <img>（err 复位，不再停在字形）
    await waitFor(() => expect(things.querySelector('[data-unified-item="九阴真经"] img')).toBeTruthy());
  });

  it("物品卡自动生图：达品质阈值且作用+外表齐全的物品，图 404 后自动 POST 生图（无需点显形）；低品/缺外表不自动", async () => {
    const arcs = baseArcs();
    arcs[0].things = [
      {
        name: "玄铁重剑", want: "认持剑人", effect: "破护体真气",
        appearance: "玄铁锻成、重逾数百斤的墨色巨剑", tier: "legend",
        imageUrl: "/api/game/saga/saga-test/items/image?name=xuantie",
        imageNote: "外表：玄铁锻成、重逾数百斤的墨色巨剑；作用：破护体真气",
      },
      {
        name: "普通铁刀", want: "切物", effect: "切物",
        appearance: "一柄普通铁刀", tier: "common",
        imageUrl: "/api/game/saga/saga-test/items/image?name=iron",
        imageNote: "外表：一柄普通铁刀；作用：切物",
      },
    ];
    const calls: Array<{ url: string; method: string; body?: any }> = [];
    const fn = vi.fn(async (url: any, init?: any) => {
      const method = init?.method || "GET";
      const body = init?.body ? JSON.parse(String(init.body)) : undefined;
      calls.push({ url: String(url), method, body });
      if (String(url).includes("/items/image") && method === "POST") {
        return new Response(JSON.stringify({ ok: true, url: "/api/game/saga/saga-test/items/image?name=generated&t=1" }), { status: 200 });
      }
      return new Response(JSON.stringify({
        ok: true, round: 3, sagaId: "saga-test",
        autoItemImage: { enabled: true, minTier: "legend" },
        arcs, facts,
      }), { status: 200 });
    });
    vi.stubGlobal("fetch", fn as any);
    const { container } = render(<WorldArcsPanel sessionId="sess-1" />);
    await waitFor(() => expect(container.querySelectorAll(".wa-card").length).toBe(4));
    const things = container.querySelector('[data-world-arcs-things]')!;
    const hi = things.querySelector('[data-unified-item="玄铁重剑"] img')!;
    const lo = things.querySelector('[data-unified-item="普通铁刀"] img')!;
    // 两张图都 404（还没缓存）→ 高品应自动生图，低品不自动
    fireEvent.error(hi);
    fireEvent.error(lo);
    await waitFor(() =>
      expect(calls.some((c) => c.method === "POST" && c.body?.name === "玄铁重剑")).toBe(true),
    );
    expect(calls.some((c) => c.method === "POST" && c.body?.name === "普通铁刀")).toBe(false);
    // 生图说明带外表 + 作用
    const post = calls.find((c) => c.method === "POST" && c.body?.name === "玄铁重剑")!;
    expect(post.body?.note).toContain("外表：玄铁锻成");
    expect(post.body?.note).toContain("作用：破护体真气");
  });
});
