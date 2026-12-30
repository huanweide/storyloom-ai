/**
 * 键盘选路（v3.22.0）—— 玩的时候不用每次去够鼠标：按数字键 1–9 就走第几条路。
 *
 * 纯函数：把一次 keydown 翻译成「第几条选项」，或在不该触发的情况下返回 null。
 * 调用方负责把返回值交给 `act("option", "选择：" + options[i].text, options[i].index)`。
 */

/** 数字键 → 选项下标（0 起）。只认 1–9（0 不算第 10 条），越界返回 null。 */
export function optionHotkeyIndex(key: string, optionCount: number): number | null {
  if (!/^[1-9]$/.test(key)) return null;
  if (!Number.isFinite(optionCount) || optionCount <= 0) return null;
  const idx = Number(key) - 1;
  if (idx >= optionCount) return null;
  return idx;
}

/** 焦点是否在可输入元素里（输入框/文本域/下拉/可编辑区/富文本框）——在里面数字键是打字，不是选路。 */
export function isEditableTarget(target: EventTarget | null): boolean {
  const el = target as (HTMLElement & { closest?: (s: string) => Element | null }) | null;
  if (!el || typeof el.tagName !== "string") return false;
  const tag = el.tagName.toLowerCase();
  if (tag === "input" || tag === "textarea" || tag === "select") return true;
  if (el.isContentEditable) return true;
  if (typeof el.closest === "function") {
    try {
      if (el.closest('[contenteditable="true"], [role="textbox"], [role="combobox"]')) return true;
    } catch {
      /* ignore */
    }
  }
  return false;
}

export interface OptionHotkeyEventLike {
  key: string;
  ctrlKey?: boolean;
  altKey?: boolean;
  metaKey?: boolean;
  shiftKey?: boolean;
  repeat?: boolean;
  isComposing?: boolean;
}

/**
 * 一次按键该不该被当作选路：
 * - 有任何修饰键（Ctrl/Alt/Meta/Shift）都不算（留给系统/浏览器/输入法组合）；
 * - 输入法组合态、长按重复、焦点在可输入元素、有弹层挡着（blocked）都不算。
 */
export function shouldUseOptionHotkey(
  ev: OptionHotkeyEventLike,
  target: EventTarget | null,
  optionCount: number,
  blocked = false,
): number | null {
  if (blocked) return null;
  if (ev.ctrlKey || ev.altKey || ev.metaKey || ev.shiftKey) return null;
  if (ev.isComposing || ev.repeat) return null;
  if (isEditableTarget(target)) return null;
  return optionHotkeyIndex(ev.key, optionCount);
}

/** 选项旁的小提示文案（界面用）：1–9 范围才接得住。 */
export function optionHotkeyHint(optionCount: number): string {
  const n = Math.max(0, Math.min(9, Math.floor(optionCount)));
  if (n <= 0) return "";
  return n === 1 ? "数字键 1 可选" : `数字键 1–${n} 可选`;
}
