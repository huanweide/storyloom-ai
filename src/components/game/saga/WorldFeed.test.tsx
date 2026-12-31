// @vitest-environment jsdom
/**
 * WorldFeed 测试（v-next · 传音 · 世界动静）
 *
 * 覆盖：
 *   ① 默认展开、渲染 API 返回的两条变化（A→B 传音 / 群聊）＋联系人卡（含「新」角标）
 *   ② 点条目展开 .wf-transcript 看完整记录，再点收起
 *   ③ 点联系人卡看此人的传音记录（只含 from/to 是此人的条目）＋ TA 的联系人；点「查看完整传音」回调 onOpenChat(name)
 *   ④ fetch URL 带 sagaId 与 sessionId；refreshKey 变化会重新取
 *   ⑤ 空数组 → 空态；接口失败/抛错 → 空态不报错；sessionId 为 null → 不 fetch
 *   ⑥ 关闭 → 面板隐藏、写 localStorage；刷新后仍记得关闭；点胶囊重新展开
 *   ⑦ 约束：内层没有 <header> 标签；样式里 .wf- 实色底
 */
import { describe, it, expect, afterEach, vi } from "vitest";
import { render, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { ComponentProps } from "react";
import { WorldFeed, type ContactCard, type FeedItem } from "./WorldFeed";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  try {
    window.localStorage.clear();
  } catch {
    /* ignore */
  }
});

const SAGA = "saga-feed-1";
const SESS = "sess-feed-1";

const ITEMS: FeedItem[] = [
  {
    id: "thread:th-1",
    at: 1000,
    round: 3,
    kind: "transmission",
    from: "小满",
    to: "阿青",
    preview: "今晚酉时在渡口碰面，别走正门。",
    transcript: [
      { from: "小满", text: "今晚酉时在渡口碰面，别走正门。" },
      { from: "阿青", text: "好，我带灯。" },
    ],
  },
  {
    id: "thread:th-2",
    at: 900,
    round: 3,
    kind: "npc-transmission",
    from: "老周",
    to: "听雨阁",
    group: true,
    preview: "群里的第三个人也该知道。",
    transcript: [
      { from: "老周", text: "群里的第三个人也该知道。" },
      { from: "阿青", text: "我只听了一半。" },
    ],
  },
];

const CONTACTS: ContactCard[] = [
  { name: "小满", gender: "女", relation: "阿青的师妹", note: "药铺伙计", contacts: ["阿青", "柳先生"] },
  { name: "阿青", note: "船夫" },
  { name: "柳先生", relation: "小满的舅舅", note: "传音里新出现的人物", isNew: true },
];

function stubFetch(json: unknown, status = 200) {
  const fn = vi.fn(async (_input: string, _init?: unknown) => ({
    ok: status >= 200 && status < 300,
    status,
    json: async () => json,
  }));
  vi.stubGlobal("fetch", fn);
  return fn;
}

function renderFeed(props: Partial<ComponentProps<typeof WorldFeed>> = {}) {
  return render(<WorldFeed sagaId={SAGA} sessionId={SESS} {...props} />);
}

function items(container: HTMLElement) {
  return container.querySelectorAll<HTMLLIElement>(".wf-list > .wf-item");
}

function contactBtn(container: HTMLElement, name: string) {
  const b = container.querySelector<HTMLButtonElement>(`.wf-contact[data-name="${name}"]`);
  if (!b) throw new Error(`找不到联系人卡：${name}`);
  return b;
}

describe("WorldFeed · 传音 · 世界动静", () => {
  it("① 默认展开：渲染两条变化 + 预览 + 联系人卡 + 「新」角标", async () => {
    const fn = stubFetch({ ok: true, items: ITEMS, contacts: CONTACTS });
    const { container } = renderFeed();

    await waitFor(() => expect(items(container).length).toBe(2));

    // 标题在、面板在、默认展开
    expect(container.querySelector(".wf-panel")).toBeTruthy();
    expect(container.querySelector(".wf-title")?.textContent).toContain("传音 · 世界动静");
    expect(container.querySelector(".wf-rail")?.getAttribute("data-open")).toBe("1");

    // 私聊：一行「A → B 传音了」＋预览
    const first = items(container)[0];
    expect(first.textContent).toContain("小满 → 阿青 传音了");
    expect(first.textContent).toContain("今晚酉时在渡口碰面，别走正门。");
    expect(first.getAttribute("data-kind")).toBe("transmission");

    // 群聊条目：带「群」字样＋「他传」标签
    const second = items(container)[1];
    expect(second.textContent).toContain("老周 → 群「听雨阁」传音了");
    expect(second.textContent).toContain("他传");

    // 联系人卡
    expect(container.querySelectorAll(".wf-contact").length).toBe(3);
    expect(container.querySelector(".wf-contact[data-name=\"小满\"]")?.textContent).toContain("女");
    expect(container.querySelector(".wf-contact[data-name=\"小满\"]")?.textContent).toContain("阿青的师妹");

    // isNew → 「新」角标只在柳先生那张卡上
    const liu = contactBtn(container, "柳先生");
    expect(liu.querySelector(".wf-new")?.textContent).toBe("新");
    expect(contactBtn(container, "小满").querySelector(".wf-new")).toBeNull();

    // 拉取地址正确
    const url = String(fn.mock.calls[0]?.[0] ?? "");
    expect(url).toBe(`/api/game/world/feed?sagaId=${SAGA}&sessionId=${SESS}`);
    expect(url).toContain("sagaId=");
    expect(url).toContain("sessionId=");
  });

  it("② 点条目展开 .wf-transcript 看完整对话，再点收起", async () => {
    stubFetch({ ok: true, items: ITEMS, contacts: CONTACTS });
    const { container } = renderFeed();
    await waitFor(() => expect(items(container).length).toBe(2));

    // 一开始都没有展开
    expect(container.querySelector(".wf-transcript")).toBeNull();

    const btn = items(container)[0].querySelector<HTMLButtonElement>(".wf-item-btn")!;
    fireEvent.click(btn);

    const tr = container.querySelector(".wf-transcript");
    expect(tr).toBeTruthy();
    expect(tr?.textContent).toContain("今晚酉时在渡口碰面，别走正门。");
    expect(tr?.textContent).toContain("好，我带灯。");
    expect(container.querySelectorAll(".wf-bubble").length).toBe(2);
    expect(tr?.textContent).not.toContain("群里的第三个人");
    expect(btn.getAttribute("aria-expanded")).toBe("true");

    // 再点收起
    fireEvent.click(btn);
    expect(container.querySelector(".wf-transcript")).toBeNull();
    expect(btn.getAttribute("aria-expanded")).toBe("false");
  });

  it("③ 点联系人卡：只看此人的传音记录；TA 的联系人可列出；「查看完整传音」回调 onOpenChat", async () => {
    stubFetch({ ok: true, items: ITEMS, contacts: CONTACTS });
    const onOpenChat = vi.fn();
    const { container } = renderFeed({ onOpenChat });
    await waitFor(() => expect(items(container).length).toBe(2));

    // 点小满：小满只在一号条目出现（from），二号群聊与它无关
    fireEvent.click(contactBtn(container, "小满"));
    const detail = container.querySelector<HTMLElement>(".wf-cdetail");
    expect(detail).toBeTruthy();
    expect(detail?.getAttribute("data-contact")).toBe("小满");
    expect(detail?.textContent).toContain("阿青的师妹");
    const logs = detail?.querySelectorAll(".wf-clog > .wf-item") ?? [];
    expect(logs.length).toBe(1);
    expect(logs[0].textContent).toContain("小满 → 阿青 传音了");
    expect(logs[0].textContent).not.toContain("群里的第三个人");

    // TA 的联系人（来自 contacts[i].contacts）
    expect(detail?.querySelector(".wf-cd-cc")?.textContent).toContain("阿青");
    expect(detail?.querySelector(".wf-cd-cc")?.textContent).toContain("柳先生");

    // 点开此人的一条记录，也能看气泡
    fireEvent.click(logs[0].querySelector<HTMLButtonElement>(".wf-cl-item")!);
    expect(container.querySelector(".wf-transcript")?.textContent).toContain("好，我带灯。");

    // v3.37.0：查看完整传音 → 就在这一层里打开完整传音（不再把人踢去聊天中心）
    fireEvent.click(detail!.querySelector<HTMLButtonElement>(".wf-cd-open")!);
    const full = container.querySelector<HTMLElement>(".wf-full");
    expect(full).toBeTruthy();
    expect(full!.textContent).toContain("小满 · 完整传音");
    expect(full!.textContent).toContain("好，我带灯。");
    expect(onOpenChat).not.toHaveBeenCalled();
    fireEvent.click(full!.querySelector<HTMLButtonElement>(".wf-close")!);
    expect(container.querySelector(".wf-full")).toBeNull();

    // 换点阿青：小满→阿青 与 老周→听雨阁(群) 里 to 都不是阿青？——二号条目成员阿青只在 transcript 里，不在 from/to
    fireEvent.click(contactBtn(container, "阿青"));
    expect(container.querySelector(".wf-cdetail")?.getAttribute("data-contact")).toBe("阿青");
    const aqingLogs = container.querySelectorAll(".wf-cdetail .wf-clog > .wf-item");
    expect(aqingLogs.length).toBe(1);
    expect(aqingLogs[0].textContent).toContain("小满 → 阿青 传音了");

    // 老周不在这份 contacts 里（只有小满/阿青/柳先生）——联系人区不出现他，但群聊条目仍然在列表里
    expect(container.querySelector(".wf-contacts")?.textContent).not.toContain("老周");
    expect(items(container)[1].textContent).toContain("老周 → 群「听雨阁」传音了");
  });

  it("④ refreshKey 变化会重新拉取；新一轮数据替换旧列表", async () => {
    stubFetch({ ok: true, items: ITEMS, contacts: CONTACTS });
    const { container, rerender } = renderFeed({ refreshKey: 0 });
    await waitFor(() => expect(items(container).length).toBe(2));

    const fn2 = stubFetch({
      ok: true,
      items: [
        {
          id: "inbound:p-9",
          at: 2000,
          round: 4,
          kind: "transmission",
          from: "厉无殇",
          to: "阮白",
          preview: "明日午时，山门外一叙。",
          transcript: [{ from: "厉无殇", text: "明日午时，山门外一叙。" }],
          unread: true,
        },
      ],
      contacts: [{ name: "厉无殇", gender: "男", relation: "传音好友" }],
    });

    rerender(<WorldFeed sagaId={SAGA} sessionId={SESS} refreshKey={1} />);
    await waitFor(() => expect(items(container).length).toBe(1));
    expect(items(container)[0].textContent).toContain("厉无殇 → 阮白 传音了");
    expect(items(container)[0].querySelector(".wf-dot")).toBeTruthy(); // unread 小红点
    expect(fn2).toHaveBeenCalledTimes(1);
  });

  it("⑤ 空数组 → 空态；接口失败 / 抛错 → 空态不报错；sessionId 为 null 不 fetch", async () => {
    // 空数组
    stubFetch({ ok: true, items: [], contacts: [] });
    const r1 = renderFeed();
    await waitFor(() => expect(r1.container.querySelector(".wf-empty")?.getAttribute("data-state")).toBe("empty"));
    expect(r1.container.querySelector(".wf-empty")?.textContent).toContain("还没有什么动静");
    expect(r1.container.querySelector(".wf-empty-sm")?.textContent).toContain("还没有联系人");
    cleanup();

    // ok:false（500）
    stubFetch({ ok: false, error: "boom" }, 500);
    const r2 = renderFeed();
    await waitFor(() => expect(r2.container.querySelector(".wf-empty")?.getAttribute("data-state")).toBe("failed"));
    expect(r2.container.querySelector(".wf-empty")?.textContent).toContain("传音路还没接通");
    cleanup();

    // fetch 直接 reject
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("network down"); }));
    const r3 = renderFeed();
    await waitFor(() => expect(r3.container.querySelector(".wf-empty")?.getAttribute("data-state")).toBe("failed"));
    expect(r3.container.querySelector(".wf-list")).toBeNull();
    cleanup();

    // sessionId 为 null：不请求，空态
    const fn = stubFetch({ ok: true, items: ITEMS, contacts: CONTACTS });
    const r4 = renderFeed({ sessionId: null });
    await waitFor(() => expect(r4.container.querySelector(".wf-empty")?.getAttribute("data-state")).toBe("empty"));
    expect(fn).not.toHaveBeenCalled();
  });

  it("⑥ 关闭：面板隐藏、写 localStorage；再打开恢复；记住关闭状态", async () => {
    stubFetch({ ok: true, items: ITEMS, contacts: CONTACTS });
    const { container, unmount } = renderFeed();
    await waitFor(() => expect(items(container).length).toBe(2));

    fireEvent.click(container.querySelector<HTMLButtonElement>(".wf-close")!);

    expect(container.querySelector(".wf-panel")).toBeNull();
    expect(container.querySelector(".wf-reopen")).toBeTruthy();
    expect(container.querySelector(".wf-rail")?.getAttribute("data-open")).toBe("0");
    expect(window.localStorage.getItem("novel-smith:world-feed-open")).toBe("0");
    // 胶囊上带条数
    expect(container.querySelector(".wf-reopen")?.textContent).toContain("传音 · 世界动静");
    expect(container.querySelector(".wf-reopen")?.textContent).toContain("2");

    // 重新打开
    fireEvent.click(container.querySelector<HTMLButtonElement>(".wf-reopen")!);
    expect(container.querySelector(".wf-panel")).toBeTruthy();
    expect(window.localStorage.getItem("novel-smith:world-feed-open")).toBe("1");

    // 记住关闭状态：写 "0" 后重新挂载，一开始就收起
    fireEvent.click(container.querySelector<HTMLButtonElement>(".wf-close")!);
    expect(window.localStorage.getItem("novel-smith:world-feed-open")).toBe("0");
    unmount();

    const again = renderFeed();
    await waitFor(() => expect(again.container.querySelector(".wf-panel")).toBeNull());
    expect(again.container.querySelector(".wf-reopen")).toBeTruthy();
  });

  it("⑦ 约束：内层没有 <header> 标签（会被全局深色规则染黑）；样式实色纸底、不以 --nv-surface 当底色", () => {
    const { container } = renderFeed({ sessionId: null });
    expect(container.querySelector("header")).toBeNull();
    expect(container.querySelector(".wf-head")?.tagName).toBe("DIV");

    const src = readFileSync(join(process.cwd(), "src/components/game/saga/WorldFeed.tsx"), "utf8");
    // 内联样式里有 .wf-panel 实色底，且 .wf- 样式不引用 --nv-surface-* 水洗色
    const cssPart = src.slice(src.indexOf("const WF_CSS"));
    expect(cssPart).toContain("background-color:#FBF6EA");
    expect(cssPart).not.toContain("--nv-surface-");
    expect(cssPart).not.toContain("backdrop-filter");
    // 组件导出名与 props 名保持给页面接线的约定
    expect(src).toContain("export function WorldFeed({ sagaId, sessionId, refreshKey, onOpenChat, className, hidden, embedded");
    expect(src).toContain("embedded?: boolean");
    expect(src).toContain("setFullContact(active.name)");
    expect(src).toContain('className="wf-full"');
    expect(src).toContain("novel-smith:world-feed-open");
  });
});
