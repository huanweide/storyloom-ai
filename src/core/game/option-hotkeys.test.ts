import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  isEditableTarget,
  optionHotkeyHint,
  optionHotkeyIndex,
  shouldUseOptionHotkey,
} from "./option-hotkeys";

const fakeEl = (tag: string, extra?: Record<string, unknown>) => ({ tagName: tag, isContentEditable: false, ...(extra || {}) }) as unknown as EventTarget;

describe("键盘选路：数字 → 选项", () => {
  it("1–9 映射到 0 起下标；0/字母/功能键/空键不算", () => {
    expect(optionHotkeyIndex("1", 4)).toBe(0);
    expect(optionHotkeyIndex("4", 4)).toBe(3);
    expect(optionHotkeyIndex("9", 9)).toBe(8);
    expect(optionHotkeyIndex("0", 9)).toBeNull();
    expect(optionHotkeyIndex("a", 4)).toBeNull();
    expect(optionHotkeyIndex("Enter", 4)).toBeNull();
    expect(optionHotkeyIndex("10", 12)).toBeNull();
  });

  it("越界 / 没有选项都不触发", () => {
    expect(optionHotkeyIndex("5", 4)).toBeNull();
    expect(optionHotkeyIndex("1", 0)).toBeNull();
    expect(optionHotkeyIndex("1", -1)).toBeNull();
    expect(optionHotkeyIndex("1", Number.NaN)).toBeNull();
  });

  it("可输入元素里不抢键（数字是打字）", () => {
    expect(isEditableTarget(fakeEl("INPUT"))).toBe(true);
    expect(isEditableTarget(fakeEl("TEXTAREA"))).toBe(true);
    expect(isEditableTarget(fakeEl("SELECT"))).toBe(true);
    expect(isEditableTarget(fakeEl("DIV", { isContentEditable: true }))).toBe(true);
    expect(isEditableTarget(fakeEl("DIV", { closest: (s: string) => (s.includes("textbox") ? {} : null) }))).toBe(true);
    expect(isEditableTarget(fakeEl("BUTTON"))).toBe(false);
    expect(isEditableTarget(fakeEl("DIV"))).toBe(false);
    expect(isEditableTarget(null)).toBe(false);
  });

  it("shouldUseOptionHotkey：正常按键给下标；修饰键/长按/组合态/输入元素/弹层一律不算", () => {
    const button = fakeEl("BUTTON");
    expect(shouldUseOptionHotkey({ key: "2" }, button, 4)).toBe(1);
    expect(shouldUseOptionHotkey({ key: "2", ctrlKey: true }, button, 4)).toBeNull();
    expect(shouldUseOptionHotkey({ key: "2", altKey: true }, button, 4)).toBeNull();
    expect(shouldUseOptionHotkey({ key: "2", metaKey: true }, button, 4)).toBeNull();
    expect(shouldUseOptionHotkey({ key: "2", shiftKey: true }, button, 4)).toBeNull();
    expect(shouldUseOptionHotkey({ key: "2", repeat: true }, button, 4)).toBeNull();
    expect(shouldUseOptionHotkey({ key: "2", isComposing: true }, button, 4)).toBeNull();
    expect(shouldUseOptionHotkey({ key: "2" }, fakeEl("TEXTAREA"), 4)).toBeNull();
    expect(shouldUseOptionHotkey({ key: "2" }, button, 4, true)).toBeNull();
    expect(shouldUseOptionHotkey({ key: "9" }, button, 4)).toBeNull();
  });

  it("提示文案按可接住的 1–9 条封顶", () => {
    expect(optionHotkeyHint(0)).toBe("");
    expect(optionHotkeyHint(1)).toBe("数字键 1 可选");
    expect(optionHotkeyHint(4)).toBe("数字键 1–4 可选");
    expect(optionHotkeyHint(12)).toBe("数字键 1–9 可选");
  });
});

describe("键盘选路：页面接线", () => {
  const src = readFileSync(join(process.cwd(), "src/app/gamesaga/[sagaId]/page.tsx"), "utf8");

  it("页面用纯函数判定快捷键并走同一个 act(\"option\", …)", () => {
    // v3.23.0：按键判定统一走 option-cursor 的 resolveOptionKey（内部仍调用 shouldUseOptionHotkey），页面只做接线。
    expect(src).toContain('import { isEditableTarget } from "@/core/game/option-hotkeys"');
    expect(src).toContain('import { optionCursorHint, resolveOptionKey } from "@/core/game/option-cursor"');
    expect(src).toContain('window.addEventListener("keydown", onOptionKey)');
    expect(src).toContain("resolveOptionKey(e, { count: options.length, cursor: optionCursor })");
    // v3.80.0：键盘直达与鼠标点选一样，只把选项填进行动框（可改再发）；原文发出去才按原选项走
    expect(src).toContain("fillRef.current(opt.text, { index: opt.index, text: opt.text });");
    expect(src).toContain("const asOption = !!po && po.text === sent;");
    // 原样选项保留选项序号，只有改写的输入可附带同一会话的悬赏对象。
    expect(src).toMatch(/const bound\s*=\s*!asOption\s*&&\s*hunt\s*&&\s*hunt\.session\s*===\s*sessionId/);
    expect(src.replace(/,\s*bound\)/g, ", bound)")).toContain('void act(asOption ? "option" : "custom", asOption ? `选择：${sent}` : sent, asOption ? po!.index : undefined, bound)');
    expect(src).toContain("aria-keyshortcuts=");
    expect(src).toContain("{optionCursorHint(options.length, optionCursor)}");
  });
});
