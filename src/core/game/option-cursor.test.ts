import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { optionCursorHint, resolveOptionKey, type OptionKeyState } from "./option-cursor";

const st = (cursor: number | null, count = 4): OptionKeyState => ({ count, cursor });
const key = (k: string, extra: Record<string, unknown> = {}) => ({ key: k, ...extra });

describe("键盘游标：WASD / 方向键移动高亮", () => {
  it("还没有高亮时：S 从第一条开始，W 从最后一条开始", () => {
    expect(resolveOptionKey(key("s"), st(null))).toEqual({ kind: "move", cursor: 0 });
    expect(resolveOptionKey(key("S"), st(null))).toEqual({ kind: "move", cursor: 0 });
    expect(resolveOptionKey(key("ArrowDown"), st(null))).toEqual({ kind: "move", cursor: 0 });
    expect(resolveOptionKey(key("w"), st(null))).toEqual({ kind: "move", cursor: 3 });
    expect(resolveOptionKey(key("W"), st(null))).toEqual({ kind: "move", cursor: 3 });
    expect(resolveOptionKey(key("ArrowUp"), st(null))).toEqual({ kind: "move", cursor: 3 });
  });

  it("有高亮时上下移动；到头环绕", () => {
    expect(resolveOptionKey(key("s"), st(1))).toEqual({ kind: "move", cursor: 2 });
    expect(resolveOptionKey(key("w"), st(1))).toEqual({ kind: "move", cursor: 0 });
    expect(resolveOptionKey(key("s"), st(3))).toEqual({ kind: "move", cursor: 0 });
    expect(resolveOptionKey(key("w"), st(0))).toEqual({ kind: "move", cursor: 3 });
    expect(resolveOptionKey(key("ArrowDown"), st(2))).toEqual({ kind: "move", cursor: 3 });
    expect(resolveOptionKey(key("ArrowUp"), st(2))).toEqual({ kind: "move", cursor: 1 });
  });

  it("单条选项：上下都停在 0", () => {
    expect(resolveOptionKey(key("s"), st(null, 1))).toEqual({ kind: "move", cursor: 0 });
    expect(resolveOptionKey(key("w"), st(0, 1))).toEqual({ kind: "move", cursor: 0 });
  });
});

describe("键盘游标：确认与取消", () => {
  it("D / → / Enter / 空格：有高亮才确认，确认的是高亮那条", () => {
    for (const k of ["d", "D", "ArrowRight", "Enter", " ", "Spacebar"]) {
      expect(resolveOptionKey(key(k), st(2))).toEqual({ kind: "confirm", index: 2 });
    }
  });

  it("没有高亮时按确认键不动作（不会误选第一条，也不干扰输入框回车）", () => {
    for (const k of ["d", "D", "ArrowRight", "Enter", " ", "Spacebar"]) {
      expect(resolveOptionKey(key(k), st(null))).toEqual({ kind: "none" });
    }
  });

  it("A / ← / Esc：有高亮时取消，没有高亮时不动作", () => {
    for (const k of ["a", "A", "ArrowLeft", "Escape"]) {
      expect(resolveOptionKey(key(k), st(1))).toEqual({ kind: "cancel" });
      expect(resolveOptionKey(key(k), st(null))).toEqual({ kind: "none" });
    }
  });
});

describe("键盘游标：数字直达与安全护栏", () => {
  it("1–9 仍是直达（优先于游标确认）", () => {
    expect(resolveOptionKey(key("1"), st(null))).toEqual({ kind: "jump", index: 0 });
    expect(resolveOptionKey(key("4"), st(1))).toEqual({ kind: "jump", index: 3 });
    expect(resolveOptionKey(key("5"), st(1))).toEqual({ kind: "none" });
    expect(resolveOptionKey(key("0"), st(1))).toEqual({ kind: "none" });
  });

  it("修饰键 / 长按重复 / 输入法组合态 / 没有选项：一律不动作", () => {
    expect(resolveOptionKey(key("s", { ctrlKey: true }), st(null))).toEqual({ kind: "none" });
    expect(resolveOptionKey(key("d", { metaKey: true }), st(1))).toEqual({ kind: "none" });
    expect(resolveOptionKey(key("w", { altKey: true }), st(1))).toEqual({ kind: "none" });
    expect(resolveOptionKey(key("s", { shiftKey: true }), st(1))).toEqual({ kind: "none" });
    expect(resolveOptionKey(key("s", { repeat: true }), st(null))).toEqual({ kind: "none" });
    expect(resolveOptionKey(key("Enter", { repeat: true }), st(1))).toEqual({ kind: "none" });
    expect(resolveOptionKey(key("s", { isComposing: true }), st(null))).toEqual({ kind: "none" });
    expect(resolveOptionKey(key("s"), st(null, 0))).toEqual({ kind: "none" });
    expect(resolveOptionKey(key("1"), st(null, 0))).toEqual({ kind: "none" });
  });

  it("游标越界（旧状态残留）按「没有高亮」处理", () => {
    expect(resolveOptionKey(key("s"), st(9))).toEqual({ kind: "move", cursor: 0 });
    expect(resolveOptionKey(key("d"), st(9))).toEqual({ kind: "none" });
    expect(resolveOptionKey(key("a"), st(-1))).toEqual({ kind: "none" });
  });

  it("提示文案带可用键与当前高亮位置", () => {
    expect(optionCursorHint(0, null)).toBe("");
    expect(optionCursorHint(1, null)).toBe("数字键 1 · W/S 选择 · D 确认 · A 取消");
    expect(optionCursorHint(4, null)).toBe("数字键 1–4 · W/S 选择 · D 确认 · A 取消");
    expect(optionCursorHint(4, 1)).toBe("数字键 1–4 · W/S 选择 · D 确认 · A 取消 · 当前 2/4");
    expect(optionCursorHint(12, 0)).toBe("数字键 1–9 · W/S 选择 · D 确认 · A 取消 · 当前 1/12");
  });
});

describe("键盘游标：页面接线（顺滑高亮 + 滚到视野 + 轻响）", () => {
  const src = readFileSync(join(process.cwd(), "src/app/gamesaga/[sagaId]/page.tsx"), "utf8");
  const css = readFileSync(join(process.cwd(), "src/app/globals.css"), "utf8");

  it("页面用纯函数解析按键，走同一个 act(\"option\", …)，并维护高亮游标", () => {
    expect(src).toContain('import { optionCursorHint, resolveOptionKey } from "@/core/game/option-cursor"');
    expect(src).toContain("const [optionCursor, setOptionCursor] = useState<number | null>(null)");
    expect(src).toContain("resolveOptionKey(e, { count: options.length, cursor: optionCursor })");
    // v3.80.0：键盘跳选只先填进行动框；原文不改地发出去仍走 act("option", …)
    expect(src).toContain("fillRef.current(opt.text, { index: opt.index, text: opt.text });");
    expect(src).toContain("const asOption = !!po && po.text === sent;");
    // 原样选项保留选项序号，只有改写的输入可附带同一会话的悬赏对象。
    expect(src).toMatch(/const bound\s*=\s*!asOption\s*&&\s*hunt\s*&&\s*hunt\.session\s*===\s*sessionId/);
    expect(src.replace(/,\s*bound\)/g, ", bound)")).toContain('void act(asOption ? "option" : "custom", asOption ? `选择：${sent}` : sent, asOption ? po!.index : undefined, bound)');
    expect(src).toContain("{optionCursorHint(options.length, optionCursor)}");
    expect(src).toContain("is-cursor");
    expect(src).toContain("data-zm-opt={oi}");
    expect(src).toContain("scrollIntoView({ block: \"nearest\"");
    expect(src).toContain('gameAudio.playSfx("click")');
  });

  it("高亮有过渡动效（背景/左侧竖条/缩进/位移），并尊重减少动态偏好", () => {
    expect(css).toContain(".zm-opt.is-cursor {");
    expect(css).toContain(".zm-opt.is-cursor::before");
    expect(css).toContain(".zm-opt.is-cursor .zm-opt-m");
    expect(css).toContain("prefers-reduced-motion: reduce");
  });
});
