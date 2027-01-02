// @vitest-environment jsdom
/**
 * 账本广播（v3.81.0）：右侧抽屉改完账 → 跑团桌面立刻重读。
 */
import { describe, it, expect, vi } from "vitest";
import { LEDGER_EVENT, notifyLedgerChanged, onLedgerChanged, type LedgerChangeDetail } from "./ledger-bus";

describe("ledger-bus · 右侧面板与跑团桌面之间的账本广播", () => {
  it("另一个页签只通知重读，取消订阅就停，不广播人物名或内容",()=>{
    const subscribers = new Set<Channel>();
    class Channel {
      onmessage: ((e:{data:unknown})=>void)|null=null;
      constructor(){subscribers.add(this);}
      postMessage(data:unknown){for(const c of subscribers) if(c!==this)c.onmessage?.({data});}
      close(){subscribers.delete(this);}
    }
    vi.stubGlobal("BroadcastChannel",Channel);
    try {
      const fn=vi.fn();
      const off=onLedgerChanged(fn);
      const other=new Channel();
      const messages:unknown[]=[];
      other.onmessage=e=>messages.push(e.data);
      notifyLedgerChanged("attire","小雨");
      expect(fn).toHaveBeenCalledTimes(1);
      expect(messages).toEqual(["refresh"]);
      other.postMessage("refresh");
      expect(fn).toHaveBeenCalledTimes(2);
      off();other.postMessage("refresh");
      expect(fn).toHaveBeenCalledTimes(2);
      other.close();
    } finally {vi.unstubAllGlobals();}
  });

  it("广播一次带来源的信号，订阅者收得到", () => {
    const got: LedgerChangeDetail[] = [];
    const off = onLedgerChanged((d) => got.push(d));
    try {
      notifyLedgerChanged("chat", "墨渊");
      notifyLedgerChanged("interact");
      expect(got.length).toBe(2);
      expect(got[0]).toEqual({ source: "chat", name: "墨渊" });
      expect(got[1]).toEqual({ source: "interact" });
    } finally {
      off();
    }
  });

  it("取消订阅后不再收到；不同订阅者互不干扰", () => {
    const a = vi.fn();
    const b = vi.fn();
    const offA = onLedgerChanged(a);
    const offB = onLedgerChanged(b);
    notifyLedgerChanged("attire");
    offA();
    notifyLedgerChanged("pack");
    offB();
    notifyLedgerChanged("world");
    expect(a).toHaveBeenCalledTimes(1);
    expect(b).toHaveBeenCalledTimes(2);
  });

  it("窗口重新聚焦、标签页回到可见，也算一次账变了（别人在别处改过账也追上）", () => {
    const got: LedgerChangeDetail[] = [];
    const off = onLedgerChanged((d) => got.push(d));
    try {
      window.dispatchEvent(new Event("focus"));
      document.dispatchEvent(new Event("visibilitychange"));
      expect(got.map((g) => g.source)).toContain("focus");
      // jsdom 的 visibilityState 是 visible → 应触发；若环境改为 hidden 则不该触发
      if (document.visibilityState === "visible") expect(got.map((g) => g.source)).toContain("visible");
    } finally {
      off();
    }
  });

  it("订阅与取消走的是同一个事件名，不留下监听", () => {
    expect(LEDGER_EVENT).toBe("zm:ledger-changed");
    const fn = vi.fn();
    const off = onLedgerChanged(fn);
    off();
    window.dispatchEvent(new CustomEvent(LEDGER_EVENT, { detail: { source: "market" } }));
    expect(fn).not.toHaveBeenCalled();
  });

  it("人物与衣装由同一个快照刷新，不另起两份轮询", async () => {
    const fs = await import("node:fs");
    const page = fs.readFileSync("src/app/gamesaga/[sagaId]/page.tsx","utf8");
    const panels = fs.readFileSync("src/components/game/saga/DeskPanels.tsx","utf8");
    expect(page.match(/people=\{deskPeople\}/g)).toHaveLength(2);
    expect(page).toContain('onLedgerChanged(() => setSelfAttireRev');
    expect(page).toContain('setDeskSnapshot({key:deskKey,people:cr.sheets})');
    expect(panels).not.toContain("/api/game/world/relation?");
    expect(panels).not.toContain("/api/game/world/attire?");
  });

  it("页面写入口都广播：传音关窗、互动关窗/转传音、角色卡关窗与花用物品走检定", async () => {
    const fs = await import("node:fs");
    const path = await import("node:path");
    const read = (p: string) => fs.readFileSync(path.join(process.cwd(), p), "utf8");
    const page = read("src/app/gamesaga/[sagaId]/page.tsx");
    expect(page).toContain('import { notifyLedgerChanged, onLedgerChanged } from "@/core/game/ledger-bus"');
    expect(page).toContain('notifyLedgerChanged("chat")');
    expect(page).toContain('notifyLedgerChanged("interact")');
    expect(page).toContain('notifyLedgerChanged("card")');
    expect(page).toContain('notifyLedgerChanged("market")');
    expect(page).toContain('notifyLedgerChanged("family")');
    expect(page).toContain('notifyLedgerChanged("assistant")');
    expect(page).toContain('notifyLedgerChanged("world")');
    expect(page).toContain('notifyLedgerChanged("pack")');
    // v3.81.0：角色卡里「使用物品」也走 act（跑团模式先过裁定卡），不再直通 runAction 绕开检定
    expect(page).toMatch(/onUseItem=\{status === "playing"[\s\S]{0,220}if \(it\) usePackItem\(it\)/);
    expect(page).toMatch(/function usePackItem\(i: GItem\)[\s\S]{0,100}void act\("use_item"/);
    expect(page).toContain('worldOp: { kind: "use", item: i.name, owner: i.owner }');
    expect(page).not.toContain('void runAction("custom", `使用「${itemName}」`');
  });
});
