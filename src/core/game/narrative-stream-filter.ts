/**
 * narrative-stream-filter.ts —— 后端流式正文净化器（单一真相源）
 *
 * 作用：
 *   LLM 在回合正文末尾输出结算协议（【情节进度：25%】 / RESULT| / BEAT| / CAUSE| /
 *   ===新实体=== / NE| / ===角色物品变动=== / CI| / ===世界变动=== / WG| /
 *   ===本性回执=== / TEND| / MARKS| / ===关系回执=== / RELATION| / <world_patch> 等）。
 *   这些协议只供后端解析入账，绝不该作为 `token` 裸露给任何前端阅读面。
 *
 * 用法：
 *   - 流式期：createNarrativeStreamFilter().push(chunk) 返回 { text, marks }；
 *     text 只含干净小说正文，marks 含被剥离的 NE|/CI| 行（供即时发现徽章用）。
 *   - 静态/兜底：stripProtocolBlocks(raw) 清理任意完整文本。
 */

const SECTION_HEADER_RE =
  /^===\s*(?:新实体|(?:角色)?物品变动|世界变动|本性回执|关系回执|钱财回执|亲密回执|暗线|因果(?:兑现)?)\s*===\s*$/;

const PROTOCOL_LINE_RE =
  /^(?:【\s*情节进度[:：][^】]*】|(?:CRAFT|RESULT|BEAT|CAUSE|NE|CI|WG|TEND|MARKS|RELATION|MONEY|INTIMACY|PROGRESS|REVEAL|TRICK|FAMILY)\s*\|)/;

const OPTION_LINE_RE =
  /^(?:\*{1,2})?[1-6](?:[.、](?:\*{1,2})?|(?:\*{1,2})[.、])\s+.{4,}/;

const WORLD_PATCH_OPEN_RE = /<world_patch\b/i;
const WORLD_PATCH_CLOSE_RE = /<\/world_patch>/i;
const WORLD_PATCH_INLINE_RE = /<world_patch>[\s\S]*?<\/world_patch>/gi;

/** 判断一行是否为明显的协议段头或协议指令行 */
export function isProtocolLine(line: string): boolean {
  const t = line.trim();
  if (!t) return false;
  if (SECTION_HEADER_RE.test(t)) return true;
  if (PROTOCOL_LINE_RE.test(t)) return true;
  if (WORLD_PATCH_OPEN_RE.test(t)) return true;
  return false;
}

/** 静态清理完整文本中的所有结算协议段与标记行（用于历史数据/前端兜底渲染） */
export function stripProtocolBlocks(raw: string): string {
  const src = String(raw || "").replace(WORLD_PATCH_INLINE_RE, "");
  const lines = src.split("\n");
  const out: string[] = [];
  let inSection = false;
  let inPatch = false;

  for (const line of lines) {
    const trimmed = line.trim();
    if (WORLD_PATCH_OPEN_RE.test(trimmed)) {
      if (!WORLD_PATCH_CLOSE_RE.test(trimmed)) inPatch = true;
      continue;
    }
    if (inPatch) {
      if (WORLD_PATCH_CLOSE_RE.test(trimmed)) inPatch = false;
      continue;
    }
    if (SECTION_HEADER_RE.test(trimmed)) {
      inSection = true;
      continue;
    }
    if (inSection) {
      // 协议段内全部吞掉，除非遇到新的已知段头（已在上面处理）
      continue;
    }
    if (PROTOCOL_LINE_RE.test(trimmed) || OPTION_LINE_RE.test(trimmed)) {
      continue;
    }
    out.push(line);
  }

  return out.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

export interface StreamFilterResult {
  /** 可安全发给 SSE `token` 的干净小说正文增量 */
  text: string;
  /** 被剥离的 NE| / CI| 标记行（仅供前端即时发现提示） */
  marks: string[];
}

/**
 * 流式按行净化器：
 *   - 遇到可能成为协议头/标记的行时先在 lineBuf 暂存至换行；
 *   - 一旦确认进入 `===...===` 结算段，后续全部吞入协议区（只提取 NE|/CI| 放入 marks），
 *     绝不让半个协议字符漏进 SSE `token`；
 *   - 对普通正文行则逐块实时吐出，兼顾流式打字机手感与零泄露。
 */
export function createNarrativeStreamFilter() {
  let buf = "";
  let inSection = false;
  let inPatch = false;
  let holdPotentialPrefix = false;

  const processLine = (line: string, marks: string[]): string => {
    const trimmed = line.trim();
    if (WORLD_PATCH_OPEN_RE.test(trimmed)) {
      if (!WORLD_PATCH_CLOSE_RE.test(trimmed)) inPatch = true;
      return "";
    }
    if (inPatch) {
      if (WORLD_PATCH_CLOSE_RE.test(trimmed)) inPatch = false;
      return "";
    }
    if (SECTION_HEADER_RE.test(trimmed)) {
      inSection = true;
      return "";
    }
    if (inSection) {
      if (trimmed.startsWith("NE|") || trimmed.startsWith("CI|")) {
        marks.push(trimmed);
      }
      return "";
    }
    if (PROTOCOL_LINE_RE.test(trimmed)) {
      if (trimmed.startsWith("NE|") || trimmed.startsWith("CI|")) {
        marks.push(trimmed);
      }
      return "";
    }
    if (OPTION_LINE_RE.test(trimmed)) {
      return "";
    }
    return line;
  };

  return {
    push(chunk: string): StreamFilterResult {
      if (!chunk) return { text: "", marks: [] };
      buf += chunk;
      const marks: string[] = [];
      let out = "";

      while (true) {
        const nl = buf.indexOf("\n");
        if (nl === -1) break;
        const line = buf.slice(0, nl + 1);
        buf = buf.slice(nl + 1);
        out += processLine(line, marks);
      }

      // 行内未换行时：只在确认绝不可能是协议前缀且不在协议段/patch 时才实时放行（避免半截 `===新` / `RESU` 泄露）
      if (buf && !inSection && !inPatch) {
        const trimmedStart = buf.trimStart();
        const maybeProto =
          trimmedStart.startsWith("=") ||
          trimmedStart.startsWith("<") ||
          trimmedStart.startsWith("【") ||
          /^\*{1,2}(?:[1-6](?:[.、*]|\s)?)?$/.test(trimmedStart) ||
          /^\*{1,2}[1-6](?:[.、]\*{0,2}|\*{1,2}[.、])/.test(trimmedStart) ||
          /^[1-6](?:\.\s*)?$/.test(trimmedStart) ||
          /^[1-6]\.\s/.test(trimmedStart) ||
          /^[A-Z]{1,12}\|?$/.test(trimmedStart) ||
          /^(?:CRAFT|RESULT|BEAT|CAUSE|NE|CI|WG|TEND|MARKS|RELATION|MONEY|INTIMACY|PROGRESS|REVEAL|TRICK|FAMILY)\b/.test(trimmedStart);
        if (!maybeProto && buf.length >= 2) {
          out += buf;
          buf = "";
          holdPotentialPrefix = false;
        } else {
          holdPotentialPrefix = true;
        }
      } else {
        holdPotentialPrefix = Boolean(buf);
      }

      return { text: out, marks };
    },

    flush(): StreamFilterResult {
      const marks: string[] = [];
      let out = "";
      if (buf) {
        out = processLine(buf, marks);
        buf = "";
      }
      void holdPotentialPrefix;
      return { text: out, marks };
    },
  };
}
