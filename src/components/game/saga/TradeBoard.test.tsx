// @vitest-environment jsdom
/**
 * TradeBoard（v3.35.0）· jsdom 测试
 * 斯瑞：交易界面做得更好一点——知道对方有什么物品时点她的背包查看；我的也是；
 * 背包以后东西会很多，排版要注意。
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { useState } from "react";
import { TradeBoard } from "./TradeBoard";
import type { BagItemLike } from "@/core/game/trade-bag";

const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8");
afterEach(() => cleanup());

const mine: BagItemLike[] = [
  { name: "半包药材", quantity: 1 },
  { name: "玉简", quantity: 2, aura: "清贵之气" },
  { name: "早膳", quantity: 1, isNew: true },
  { name: "银两", quantity: 30 },
  { name: "旧帕子", quantity: 1 },
  { name: "木簪", quantity: 1 },
  { name: "火折子", quantity: 1 },
  { name: "红线", quantity: 1 },
];
const theirs: BagItemLike[] = [
  { name: "缺页簿子", quantity: 1, aura: "禁忌之物", bound: "不可外传" },
  { name: "半张残页", quantity: 2 },
];

function Harness({
  disabled,
  onGive,
  onWant,
  myItems = mine,
  theirItems = theirs,
}: {
  disabled?: boolean;
  onGive?: (n: string[]) => void;
  onWant?: (n: string[]) => void;
  myItems?: BagItemLike[];
  theirItems?: BagItemLike[];
}) {
  const [give, setGive] = useState<string[]>([]);
  const [want, setWant] = useState<string[]>([]);
  return (
    <TradeBoard
      actorName="阮白"
      targetName="谢长歌"
      mine={myItems}
      theirs={theirItems}
      give={give}
      want={want}
      disabled={disabled}
      onGiveChange={(n) => {
        setGive(n);
        onGive?.(n);
      }}
      onWantChange={(n) => {
        setWant(n);
        onWant?.(n);
      }}
    />
  );
}

const bags = () => Array.from(document.querySelectorAll(".tt-bag")) as HTMLElement[];
const bagBtn = (side: "mine" | "theirs") => document.querySelector(`.tt-bag[data-side="${side}"] .tt-bagbtn`) as HTMLButtonElement;
const rows = (side: "mine" | "theirs") => Array.from(document.querySelectorAll(`.tt-bag[data-side="${side}"] .tt-row`)) as HTMLButtonElement[];

describe("TradeBoard · 两只可点开的背包", () => {
  it("折叠态：两只背包并排——「我的背包」「谢长歌的背包」；副标题「共 8 件 / 共 2 件」；只预览前 3 件 + 「+5 件」", () => {
    render(<Harness />);
    expect(bags()).toHaveLength(2);
    const names = Array.from(document.querySelectorAll(".tt-bagname")).map((e) => e.textContent);
    expect(names).toEqual(["我的背包", "谢长歌的背包"]);
    const subs = Array.from(document.querySelectorAll(".tt-bagsub")).map((e) => e.textContent || "");
    expect(subs[0]).toContain("阮白");
    expect(subs[0]).toContain("共 8 件");
    expect(subs[1]).toContain("已知");
    expect(subs[1]).toContain("共 2 件");
    expect(document.querySelectorAll(".tt-bag.is-open")).toHaveLength(0);
    const myPeek = Array.from(document.querySelectorAll('.tt-bag[data-side="mine"] .tt-peek-chip')).map((e) => e.textContent);
    expect(myPeek).toEqual(["半包药材", "玉简", "早膳"]);
    expect(document.querySelector('.tt-bag[data-side="mine"] .tt-peek-more')?.textContent).toBe("+5");
    expect(document.querySelector(".tt-row")).toBeNull(); // 折叠时清单不占位
    expect(document.querySelector(".tt-howto")?.textContent).toContain("点背包名打开翻看");
  });

  it("点「我的背包」→ 展开可滚动清单（8 行）；再点收起", () => {
    render(<Harness />);
    fireEvent.click(bagBtn("mine"));
    expect(bagBtn("mine").getAttribute("aria-expanded")).toBe("true");
    expect(document.querySelector('.tt-bag[data-side="mine"] .tt-list')?.getAttribute("aria-multiselectable")).toBe("true");
    expect(rows("mine").map((r) => r.querySelector(".tt-rowname")?.textContent)).toEqual([
      "半包药材",
      "玉简",
      "早膳",
      "银两",
      "旧帕子",
      "木簪",
      "火折子",
      "红线",
    ]);
    expect(document.querySelector(".tt-bag.is-open")?.getAttribute("data-side")).toBe("mine");
    // 行里看到数量、气运、新标记
    const yujian = rows("mine")[1];
    expect(yujian.querySelector(".tt-qty")?.textContent).toBe("×2");
    expect(yujian.querySelector(".tt-aura")?.textContent).toContain("清贵之气");
    expect(rows("mine")[2].querySelector(".tt-new")?.textContent).toBe("新");
    expect(rows("mine")[3].querySelector(".tt-qty")?.textContent).toBe("×30");
    fireEvent.click(bagBtn("mine"));
    expect(bagBtn("mine").getAttribute("aria-expanded")).toBe("false");
    expect(rows("mine")).toHaveLength(0);
  });

  it("东西多也能排版：超过 6 件出「找一件东西…」筛选框；输入后只剩匹配行，找不到给一句话", () => {
    render(<Harness />);
    fireEvent.click(bagBtn("mine"));
    const search = document.querySelector(".tt-search") as HTMLInputElement;
    expect(search).toBeTruthy();
    expect(search.placeholder).toContain("找一件东西");
    fireEvent.change(search, { target: { value: "火" } });
    expect(rows("mine").map((r) => r.querySelector(".tt-rowname")?.textContent)).toEqual(["火折子"]);
    fireEvent.change(search, { target: { value: "不存在的" } });
    expect(rows("mine")).toHaveLength(0);
    expect(document.querySelector(".tt-empty")?.textContent).toContain("没有找到「不存在的」");
  });

  it("6 件以内不出筛选框（不占地方）", () => {
    render(<Harness myItems={mine.slice(0, 6)} />);
    fireEvent.click(bagBtn("mine"));
    expect(document.querySelector(".tt-search")).toBeNull();
    expect(rows("mine")).toHaveLength(6);
  });

  it("点我的物品 = 拿出来当筹码（give）；再点一下取消；状态行「我拿出：…」", () => {
    const onGive = vi.fn();
    render(<Harness onGive={onGive} />);
    fireEvent.click(bagBtn("mine"));
    const yujian = rows("mine")[1];
    fireEvent.click(yujian);
    expect(onGive).toHaveBeenLastCalledWith(["玉简"]);
    expect(rows("mine")[1].getAttribute("aria-pressed")).toBe("true");
    expect(rows("mine")[1].querySelector(".tt-rowmark")?.textContent).toContain("已拿出");
    expect(document.querySelector(".tt-picked")?.textContent).toContain("我拿出：玉简");
    expect(document.querySelector(".tt-bag[data-side='mine'] .tt-bagsub")?.textContent).toContain("已选 1");
    fireEvent.click(rows("mine")[1]);
    expect(onGive).toHaveBeenLastCalledWith([]);
    expect(document.querySelector(".tt-picked")).toBeNull();
  });

  it("点对方的背包 = 翻看 TA 有什么（缺页簿子、半张残页），带气运与禁忌；点行 = 想要（want）", () => {
    const onWant = vi.fn();
    render(<Harness onWant={onWant} />);
    fireEvent.click(bagBtn("theirs"));
    expect(bagBtn("theirs").getAttribute("aria-expanded")).toBe("true");
    expect(rows("theirs").map((r) => r.querySelector(".tt-rowname")?.textContent)).toEqual(["缺页簿子", "半张残页"]);
    expect(rows("theirs")[0].querySelector(".tt-aura")?.textContent).toContain("禁忌之物");
    expect(rows("theirs")[0].querySelector(".tt-bound")?.textContent).toContain("不可外传");
    expect(rows("theirs")[0].querySelector(".tt-rowmark")?.textContent).toContain("想要");
    expect(document.querySelector(".tt-from")?.textContent).toContain("只知道这些");
    fireEvent.click(rows("theirs")[0]);
    expect(onWant).toHaveBeenLastCalledWith(["缺页簿子"]);
    expect(rows("theirs")[0].querySelector(".tt-rowmark")?.textContent).toContain("想要");
    expect(rows("theirs")[0].getAttribute("aria-pressed")).toBe("true");
    expect(document.querySelector(".tt-picked")?.textContent).toContain("我想要：缺页簿子");
    expect(document.querySelector(".tt-bag[data-side='theirs'] .tt-bagsub")?.textContent).toContain("已选 1");
  });

  it("两边都勾上 → 状态行同时写明「我拿出…→ 我想要…」", () => {
    render(<Harness />);
    fireEvent.click(bagBtn("mine"));
    fireEvent.click(rows("mine")[1]);
    fireEvent.click(bagBtn("theirs"));
    fireEvent.click(rows("theirs")[1]);
    const line = document.querySelector(".tt-picked")?.textContent || "";
    expect(line).toContain("我拿出：玉简");
    expect(line).toContain("我想要：半张残页");
  });

  it("一次只开一只背包：开着我的再点对方的 → 我的收起、对方的展开（各占整行，好读长名字）", () => {
    render(<Harness />);
    fireEvent.click(bagBtn("mine"));
    fireEvent.click(bagBtn("theirs"));
    expect(bagBtn("mine").getAttribute("aria-expanded")).toBe("false");
    expect(bagBtn("theirs").getAttribute("aria-expanded")).toBe("true");
    expect(document.querySelectorAll(".tt-bag.is-open")).toHaveLength(1);
    expect(rows("mine")).toHaveLength(0);
    expect(rows("theirs")).toHaveLength(2);
  });

  it("对方背包空着（还不知道 TA 有什么）：点开明说不知道——不凭空列东西", () => {
    render(<Harness theirItems={[]} />);
    expect(document.querySelector('.tt-bag[data-side="theirs"] .tt-bagsub')?.textContent).toContain("空着");
    expect(document.querySelector('.tt-bag[data-side="theirs"] .tt-peek-empty')?.textContent).toContain("还没听说");
    fireEvent.click(bagBtn("theirs"));
    expect(rows("theirs")).toHaveLength(0);
    expect(document.querySelector('.tt-bag[data-side="theirs"] .tt-empty')?.textContent).toContain("还不知道谢长歌身上有什么");
  });

  it("我的背包空着：展开说「你的背包里现在什么都没有。」", () => {
    render(<Harness myItems={[]} />);
    fireEvent.click(bagBtn("mine"));
    expect(document.querySelector('.tt-bag[data-side="mine"] .tt-empty')?.textContent).toContain("什么都没有");
  });

  it("disabled（不在身边 / 正文生成中）：行按钮全禁用，点了也不会改勾选", () => {
    const onGive = vi.fn();
    const onWant = vi.fn();
    render(<Harness disabled onGive={onGive} onWant={onWant} />);
    fireEvent.click(bagBtn("mine"));
    expect(rows("mine").every((r) => r.disabled)).toBe(true);
    fireEvent.click(rows("mine")[0]);
    expect(onGive).not.toHaveBeenCalled();
    fireEvent.click(bagBtn("theirs"));
    expect(rows("theirs").every((r) => r.disabled)).toBe(true);
    fireEvent.click(rows("theirs")[0]);
    expect(onWant).not.toHaveBeenCalled();
  });

  it("各最多 6 件：勾满 6 个后再点第 7 个不加；但已勾的仍可点掉", () => {
    const onGive = vi.fn();
    render(<Harness onGive={onGive} />);
    fireEvent.click(bagBtn("mine"));
    for (let i = 0; i < 6; i++) fireEvent.click(rows("mine")[i]);
    expect(onGive).toHaveBeenLastCalledWith(["半包药材", "玉简", "早膳", "银两", "旧帕子", "木簪"]);
    fireEvent.click(rows("mine")[6]);
    expect(onGive).toHaveBeenCalledTimes(6); // 第 7 个没触发变化
    expect(rows("mine")[6].getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(rows("mine")[0]);
    expect(onGive).toHaveBeenLastCalledWith(["玉简", "早膳", "银两", "旧帕子", "木簪"]);
  });

  it("样式在 globals.css：两只背包网格、整行展开、清单滚动、筛选框、选中态", () => {
    const css = read("src/app/globals.css");
    for (const cls of [".tt-board", ".tt-bags", ".tt-bag.is-open", ".tt-bagbtn", ".tt-bagname", ".tt-peek-chip", ".tt-panel", ".tt-search", ".tt-list", ".tt-row.is-on", ".tt-aura", ".tt-bound", ".tt-picked"]) {
      expect(css).toContain(cls);
    }
    expect(css).toMatch(/\.tt-list\s*\{[^}]*max-height:\s*208px/);
    expect(css).toMatch(/\.tt-list\s*\{[^}]*overflow-y:\s*auto/);
    expect(css).toMatch(/\.tt-bags\s*\{[^}]*flex-direction:\s*column/);
  });

  it("接线：InteractionTalk 交易时渲染 TradeBoard（不再用 .it-item 筹码），勾选经 buildSocialIntent 的 items=give / want 送出", () => {
    const talk = read("src/components/game/saga/InteractionTalk.tsx");
    expect(talk).toContain('from "./TradeBoard"');
    expect(talk).toContain("<TradeBoard");
    expect(talk).toContain("items: kind === \"trade\" ? give : picked,");
    expect(talk).toContain("want: kind === \"trade\" ? want : undefined,");
    expect(talk).toContain("kind !== \"speak\" && kind !== \"trade\" && items.length > 0");
    expect(talk).toContain("const theirs = full.filter((it) => it && it.name && String(it.owner ?? \"\").trim() === targetName.trim());");
  });
  it("接线：InteractionHub 把完整带 owner 的背包传给 InteractionTalk（bag={items}），items 只留我的东西给赠送/切磋用", () => {
    const hub = read("src/components/game/saga/InteractionHub.tsx");
    expect(hub).toContain("import { splitBags } from \"@/core/game/trade-bag\";");
    expect(hub).toContain("owner?: string | null;");
    expect(hub).toContain("items={splitBags(items, [selfName, meName || \"\"], activeName).mine.map((it) => it.name)}");
    expect(hub).toContain("bag={items}");
    const page = read("src/app/gamesaga/[sagaId]/page.tsx");
    expect(page).toContain("items={items}");
  });
  it("social-intent：交易支持 want——写进推演意图、标明由正文决定，未成交不算自己的", () => {
    const si = read("src/core/game/social-intent.ts");
    expect(si).toContain("want?: string[];");
    expect(si).toContain("const want = kind === \"trade\" ? normalizeList(input.want) : [];");
    expect(si).toContain("想从${target}那里换到");
  });
});
