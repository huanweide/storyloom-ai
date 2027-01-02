import { describe, it, expect } from "vitest";
import { createStructMask } from "./stream-mask";

/** 单次裁剪的基线（与 gamesaga/[sagaId]/page.tsx 的 hideStructBlocks 同模式） */
function hideStructBlocks(raw: string): string {
  const idx = raw.search(/(===|【情节进度|(?:RESULT|CAUSE_DONE|CAUSE|NE|CI|TRICK|REVEAL)\s*\|)/);
  return idx >= 0 ? raw.slice(0, idx) : raw;
}

/** 把字符串按随机（可复现）切块的确定性伪随机 */
function chunksOf(text: string, seed = 7): string[] {
  const out: string[] = [];
  let s = seed;
  let i = 0;
  while (i < text.length) {
    s = (s * 1103515245 + 12345) % 2147483648;
    const n = 1 + (s % 3);
    out.push(text.slice(i, i + n));
    i += n;
  }
  return out;
}

describe("createStructMask · 增量裁剪", () => {
  it("没有结构标记：原样返回，cut = -1", () => {
    const m = createStructMask();
    let acc = "";
    for (const c of ["夜色", "沉下来，", "巷子里有风。"]) {
      acc += c;
      expect(m.feed(acc)).toBe(acc);
    }
    expect(m.cut()).toBe(-1);
  });

  it("=== 段头出现即截断，之后再长字也不再输出", () => {
    const m = createStructMask();
    expect(m.feed("正文第一段。\n\n")).toBe("正文第一段。\n\n");
    expect(m.feed("正文第一段。\n\n===新实体===\nNE|人物|周掌柜")).toBe("正文第一段。\n\n");
    expect(m.feed("正文第一段。\n\n===新实体===\nNE|人物|周掌柜\n===物品变动===")).toBe("正文第一段。\n\n");
    expect(m.cut()).toBe("正文第一段。\n\n".length);
  });

  it("跨 chunk 拆开的标记也能接住（NE + | 分两次到）", () => {
    const m = createStructMask();
    expect(m.feed("他压低声音说：N")).toBe("他压低声音说：N");
    expect(m.feed("他压低声音说：NE")).toBe("他压低声音说：NE");
    expect(m.feed("他压低声音说：NE|")).toBe("他压低声音说：");
    expect(m.cut()).toBe("他压低声音说：".length);
  });

  it("「【情节进度」分段到达：未完整前不算命中", () => {
    const m = createStructMask();
    expect(m.feed("雨落在瓦上。【情节")).toBe("雨落在瓦上。【情节");
    expect(m.feed("雨落在瓦上。【情节进度：5%")).toBe("雨落在瓦上。");
  });

  it("分批喂入与单次 hideStructBlocks 完全等价（随机切块对照）", () => {
    const cases = [
      "他抬头看了眼天。\n\n1. 走\n2. 留\n\n===新实体===\nNE|人物|周掌柜|药铺掌柜",
      "风从门缝钻进来。\n\n【情节进度：42%】\nRESULT|成功|……",
      "她笑了一下，什么也没说。".repeat(30) + "CAUSE|羁绊|老黄|欠他一条命",
      "干干净净一段正文，没有任何标记。".repeat(50),
      "正文结尾是 NE 两个字母，没有竖线。".repeat(10),
    ];
    for (const text of cases) {
      const m = createStructMask();
      let acc = "";
      for (const c of chunksOf(text)) {
        acc += c;
        const step = m.feed(acc);
        // 每一步的输出都必须是单次基线的前缀一致结果（且不越过命中点）
        const baseFull = hideStructBlocks(acc);
        if (m.cut() >= 0) {
          expect(step).toBe(acc.slice(0, m.cut()));
        } else {
          expect(step).toBe(acc);
        }
        expect(baseFull.startsWith(step) || step === baseFull).toBe(true);
      }
      // 终态与单次基线一致
      expect(m.feed(text)).toBe(hideStructBlocks(text));
    }
  });
});
