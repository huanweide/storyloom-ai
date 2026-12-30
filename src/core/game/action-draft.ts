/**
 * 行动草稿自动保存（v3.22.0）—— 写到一半的行动话，刷新/切页/断线回来还在。
 *
 * 纯函数 + 可注入 storage（测试用内存实现）；所有 localStorage 访问都吞异常
 * （隐私模式/配额满/禁用存储时静默降级为「不保存」，不影响游玩）。
 * 键按会话分开：一个存档玩到半路的草稿不会串到另一个存档。
 */

export const ACTION_DRAFT_PREFIX = "novel-smith:action-draft:";

export interface DraftStorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export function actionDraftKey(sessionId: string | null | undefined): string | null {
  if (typeof sessionId !== "string") return null;
  const s = sessionId.trim();
  if (!s) return null;
  return ACTION_DRAFT_PREFIX + s;
}

/** 读草稿；没有/读失败返回 ""。 */
export function loadActionDraft(storage: DraftStorageLike | null | undefined, sessionId: string | null | undefined): string {
  const key = actionDraftKey(sessionId);
  if (!key || !storage) return "";
  try {
    const raw = storage.getItem(key);
    return typeof raw === "string" ? raw.slice(0, 4000) : "";
  } catch {
    return "";
  }
}

/** 存草稿；空白内容等于清掉草稿（不留空壳键）。 */
export function saveActionDraft(
  storage: DraftStorageLike | null | undefined,
  sessionId: string | null | undefined,
  text: string | null | undefined,
): void {
  const key = actionDraftKey(sessionId);
  if (!key || !storage) return;
  try {
    if (typeof text === "string" && text.trim()) storage.setItem(key, text.slice(0, 4000));
    else storage.removeItem(key);
  } catch {
    /* ignore */
  }
}

export function clearActionDraft(storage: DraftStorageLike | null | undefined, sessionId: string | null | undefined): void {
  const key = actionDraftKey(sessionId);
  if (!key || !storage) return;
  try {
    storage.removeItem(key);
  } catch {
    /* ignore */
  }
}

/**
 * 把一句「身体部位给出的动作」追加到行动框里（v3.30.0 边聊边摸）：
 * 已经写了一半的话保留，前面没有标点就自动加一个中文逗号；输入框为空时就是这句本身。
 */
export function appendActionDraft(current: string | null | undefined, addition: string | null | undefined): string {
  const cur = String(current ?? "").trimEnd();
  const add = String(addition ?? "").trim();
  if (!add) return cur;
  if (!cur) return add;
  return /[，,。.！!？?；;、：:\s]$/.test(cur) ? cur + add : `${cur}，${add}`;
}

/** 浏览器里的 localStorage；SSR / 不可用时返回 null。 */
export function browserDraftStorage(): DraftStorageLike | null {
  try {
    if (typeof window === "undefined") return null;
    return window.localStorage as unknown as DraftStorageLike;
  } catch {
    return null;
  }
}
