/**
 * 游戏本流式正文缓冲（2027-01-02）。
 *
 * 为什么不用 useState：`streamed` 原来挂在 gamesaga/[sagaId]/page.tsx（5000 行）的
 * 页面组件上——每来一个 token 就 setStreamed → 整个页面函数重跑、整棵 JSX 重 diff。
 * 把这份高频文本挪到独立订阅源，只有真正显示正文的 StreamingProse 跟着更新，
 * 页面壳体（回合列表、面板、输入框）在流式期间一次都不重渲染。
 *
 * 纯函数式的小 store，零 React 依赖，可单测。
 */

export interface StreamBuffer {
  get(): string;
  set(next: string): void;
  clear(): void;
  subscribe(listener: () => void): () => void;
  /** 当前订阅者数量（测试用） */
  size(): number;
}

export function createStreamBuffer(initial = ""): StreamBuffer {
  let text = initial;
  const listeners = new Set<() => void>();
  return {
    get: () => text,
    set(next: string) {
      const v = String(next ?? "");
      // 内容没变就不通知：相同文本不触发订阅者重渲染。
      if (v === text) return;
      text = v;
      for (const l of listeners) l();
    },
    clear() {
      if (text === "") return;
      text = "";
      for (const l of listeners) l();
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    size: () => listeners.size,
  };
}

/** 游戏本页面用的单例（同一时刻只挂一页）。 */
export const sagaStreamBuffer = createStreamBuffer();
