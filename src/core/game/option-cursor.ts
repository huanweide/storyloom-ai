/**
 * 键盘游标（v3.23.0）—— 像游戏菜单那样用 WASD / 方向键在「可往之处」里移动高亮。
 *
 *   W / ↑     上一条（还没有高亮时，从最后一条开始）
 *   S / ↓     下一条（还没有高亮时，从第一条开始）；到头环绕
 *   D / → / Enter / 空格   确认当前高亮的那条（还没有高亮时不动作，避免误触发）
 *   A / ← / Esc            收起高亮
 *   1–9       直接跳到第几条（digit 快捷键，仍走 option-hotkeys 那套判定）
 *
 * 纯函数：给一次按键与当前状态，返回要做什么，不碰 DOM。
 */
import { shouldUseOptionHotkey, type OptionHotkeyEventLike } from "./option-hotkeys";

export type OptionKeyAction =
  | { kind: "jump"; index: number }
  | { kind: "move"; cursor: number }
  | { kind: "confirm"; index: number }
  | { kind: "cancel" }
  | { kind: "none" };

export interface OptionKeyState {
  count: number;
  /** 当前高亮下标（0 起）；null 表示还没有游标。 */
  cursor: number | null;
}

const UP_KEYS = new Set(["w", "W", "ArrowUp"]);
const DOWN_KEYS = new Set(["s", "S", "ArrowDown"]);
const CONFIRM_KEYS = new Set(["Enter", " ", "Spacebar", "d", "D", "ArrowRight"]);
const CANCEL_KEYS = new Set(["a", "A", "Escape", "ArrowLeft"]);

function normalizeCursor(cursor: number | null, count: number): number | null {
  if (cursor == null || !Number.isFinite(cursor)) return null;
  const c = Math.trunc(cursor);
  if (c < 0 || c >= count) return null;
  return c;
}

export function resolveOptionKey(ev: OptionHotkeyEventLike, state: OptionKeyState): OptionKeyAction {
  const count = Number.isFinite(state.count) ? Math.trunc(state.count) : 0;
  if (count <= 0) return { kind: "none" };
  if (ev.ctrlKey || ev.altKey || ev.metaKey || ev.shiftKey) return { kind: "none" };
  if (ev.isComposing || ev.repeat) return { kind: "none" };

  // 数字键先判（走 option-hotkeys 同一套规则，含 1–9 与越界）。
  const jump = shouldUseOptionHotkey(ev, null, count, false);
  if (jump != null) return { kind: "jump", index: jump };

  const cursor = normalizeCursor(state.cursor, count);
  const k = ev.key;

  if (UP_KEYS.has(k)) {
    const next = cursor == null ? count - 1 : (cursor - 1 + count) % count;
    return { kind: "move", cursor: next };
  }
  if (DOWN_KEYS.has(k)) {
    const next = cursor == null ? 0 : (cursor + 1) % count;
    return { kind: "move", cursor: next };
  }
  if (CONFIRM_KEYS.has(k)) {
    if (cursor == null) return { kind: "none" };
    return { kind: "confirm", index: cursor };
  }
  if (CANCEL_KEYS.has(k)) {
    if (cursor == null) return { kind: "none" };
    return { kind: "cancel" };
  }
  return { kind: "none" };
}

/** 界面提示：可用的键 + 当前高亮位置（高亮时）。 */
export function optionCursorHint(count: number, cursor: number | null): string {
  const n = Math.max(0, Math.min(9, Math.floor(count)));
  if (n <= 0) return "";
  const digits = n === 1 ? "数字键 1" : `数字键 1–${n}`;
  const base = `${digits} · W/S 选择 · D 确认 · A 取消`;
  const c = normalizeCursor(cursor, count);
  return c == null ? base : `${base} · 当前 ${c + 1}/${count}`;
}
