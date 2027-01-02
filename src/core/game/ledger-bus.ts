/**
 * 账本广播（v3.81.0）：右侧那些抽屉（传音 / 互动·妆阁 / 角色卡 / 坊市 / 纪事 / 墨灵 / 世情 / 行装）
 * 改完账之后，同屏的跑团桌面（人物页的钟与条件、衣装页的标签）要立刻重读，而不是等下一回合。
 *
 * 只做一件事：把一个「账变了」的信号从写的地方递到读的地方。不碰可见性，不传数据本体——
 * 桌面只认接口读出来的账为唯一事实来源，所以这里连 detail 里的名字都只当提示，不当数据用。
 */

export const LEDGER_EVENT = "zm:ledger-changed";

export interface LedgerChangeDetail {
  /** 谁改的账（便于调试与将来按来源节流）：chat / interact / attire / card / market / family / assistant / world / pack / assist */
  source?: string;
  /** 改了谁的账（可选提示，不保证存在） */
  name?: string;
}

// 跨页只传一个失效信号，各页按自己的会话重读。接收端不转发。
let channel: BroadcastChannel | undefined;
let subscribers = 0;
function sharedChannel() {
  if (!channel && typeof window.BroadcastChannel === "function") {
    try {
      channel = new window.BroadcastChannel(LEDGER_EVENT);
      channel.onmessage = e => {
        if (e.data === "refresh") window.dispatchEvent(new CustomEvent(LEDGER_EVENT,{detail:{source:"external"}}));
      };
    } catch { /* 浏览器禁止跨页通信时仍有页面内广播 */ }
  }
  return channel;
}

/** 广播一次「账变了」。SSR / 测试无 window 时安静跳过。 */
export function notifyLedgerChanged(source: string, name?: string): void {
  if (typeof window === "undefined" || typeof window.dispatchEvent !== "function") return;
  try {
    const detail: LedgerChangeDetail = name ? { source, name } : { source };
    window.dispatchEvent(new CustomEvent<LedgerChangeDetail>(LEDGER_EVENT, { detail }));
    sharedChannel()?.postMessage("refresh");
    if (!subscribers) { channel?.close(); channel=undefined; }
  } catch {
    /* 广播失败不该影响已经完成的写操作 */
  }
}

/**
 * 订阅「账变了」：自定义事件 + 窗口重新获得焦点 + 回到可见的标签页。
 * 返回取消订阅函数（在 useEffect 清理里调用）。
 */
export function onLedgerChanged(fn: (detail: LedgerChangeDetail) => void): () => void {
  if (typeof window === "undefined") return () => {};
  subscribers++;
  sharedChannel();
  let subscribed=true;
  const onEvent = (e: Event) => {
    const d = (e as CustomEvent<LedgerChangeDetail>).detail;
    fn(d && typeof d === "object" ? d : {});
  };
  const onFocus = () => fn({ source: "focus" });
  const onVisible = () => {
    if (typeof document !== "undefined" && document.visibilityState === "visible") fn({ source: "visible" });
  };
  window.addEventListener(LEDGER_EVENT, onEvent);
  window.addEventListener("focus", onFocus);
  document.addEventListener("visibilitychange", onVisible);
  return () => {
    if (!subscribed) return;
    subscribed=false;
    if (--subscribers===0) {channel?.close();channel=undefined;}
    window.removeEventListener(LEDGER_EVENT, onEvent);
    window.removeEventListener("focus", onFocus);
    document.removeEventListener("visibilitychange", onVisible);
  };
}
