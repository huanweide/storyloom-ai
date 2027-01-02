/**
 * 流式正文的结构块增量裁剪（2027-01-02）。
 *
 * 旧做法：每来一个 token 都对「已累积的整段文本」跑一次正则 search——
 * 输出 n 字、token 越碎越亏，整段下来是 O(n²) 的字符扫描（4000 字段落 × 2000 token ≈ 400 万次字符匹配）。
 * 这里改成增量：只扫上次没扫过的新尾巴（留一点重叠，防 `NE` + `|` 这种被 chunk 切开的标记），
 * 一旦命中截断点就固定下来，之后直接切片、不再扫。
 *
 * 语义与 page 里的单次 `hideStructBlocks(raw)` 完全等价（见 stream-mask.test.ts 的分批对照）。
 */

/**
 * 与 gamesaga/[sagaId]/page.tsx 的 hideStructBlocks 同一模式：
 * `===` 段头 /「【情节进度」/ 全部记账标记（RESULT CAUSE_DONE CAUSE NE CI TRICK REVEAL）。
 * 世界沉浸守卫（world-immersion.test.ts B1-1）钉着页面那份的标记齐全；两份改动须同步。
 */
export const STRUCT_CUT_PATTERN = /(===|【情节进度|(?:RESULT|CAUSE_DONE|CAUSE|NE|CI|TRICK|REVEAL)\s*\|)/;

/** 重叠窗口：必须 ≥ 最长标记（CAUSE_DONE\s*\| 约 12 字），保证跨 chunk 拆开的标记能被接住 */
const DEFAULT_OVERLAP = 64;

export interface StructMask {
  /** 喂入「到目前位置的完整文本」，返回应当显示的正文（截断到第一个结构标记之前） */
  feed(fullText: string): string;
  /** 命中结构标记的截断位置；-1 = 尚未命中 */
  cut(): number;
}

export function createStructMask(overlap: number = DEFAULT_OVERLAP): StructMask {
  let scanned = 0;
  let cutAt = -1;
  return {
    feed(fullText: string): string {
      const text = String(fullText ?? "");
      if (cutAt < 0 && text.length > 0) {
        // 只扫新长出来的尾巴（带重叠）。前缀在上一次 feed 已经确认无匹配。
        const from = Math.max(0, scanned - overlap);
        const m = STRUCT_CUT_PATTERN.exec(text.slice(from));
        if (m) cutAt = from + m.index;
        scanned = text.length;
      }
      return cutAt >= 0 ? text.slice(0, cutAt) : text;
    },
    cut: () => cutAt,
  };
}
