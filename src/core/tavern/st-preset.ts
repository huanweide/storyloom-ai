/**
 * st-preset.ts —— SillyTavern Chat Completion 预设 → 我们 Preset(api_config / regex) 的确定性映射（W9）
 *
 * 输入：SillyTavern「预设管理器」导出的 Chat Completion JSON（含 prompts[] / prompt_order[] /
 *       temperature / top_p / max_tokens / regex_scripts ...）。
 * 输出：可直接落库的 { title, description, tags, content (api_config), regexRules (regex 预设 rules)，warnings }。
 *
 * 纯函数、零 LLM、零网络、无时间戳（同输入必定同输出）。
 * 原则：只把运行期真正消费的参数放到 content 顶层（temperature / topP / maxTokens —— 均在
 * LLM_CONFIG_KEYS 白名单内）；其余原始参数、提示词全文与正则原文统一留在 `_tavern` 留档，
 * 应用 api_config 预设时白名单会忽略未知键，不会污染项目 llmConfig。
 */

function asRecord(v: unknown): Record<string, unknown> {
  return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
}

function asString(v: unknown): string {
  if (typeof v === "string") return v;
  if (v == null) return "";
  return String(v);
}

function finiteNumber(v: unknown): number | undefined {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v))) return Number(v);
  return undefined;
}

function strArray(v: unknown): string[] {
  if (!Array.isArray(v)) return [];
  return v.map((x) => (typeof x === "string" ? x : "")).filter(Boolean);
}

export interface TavernPresetPrompt {
  identifier: string;
  name: string;
  role: string;
  content: string;
  enabled: boolean;
  system: boolean;
  injectionPosition?: number;
  injectionDepth?: number;
}

export interface TavernRegexRule {
  name: string;
  pattern: string;
  flags: string;
  replace: string;
}

export interface TavernPresetMapping {
  title: string;
  description: string;
  tags: string[];
  /** api_config 预设 content：顶层仅白名单键，_tavern 为完整留档 */
  content: Record<string, unknown>;
  /** regex 预设 content.rules 的现成形状 { name, pattern, flags, replace } */
  regexRules: TavernRegexRule[];
  warnings: string[];
}

/** 解析 ST 的 findRegex（可能是 "/pattern/flags" 或裸正则源，裸源默认 g 旗） */
export function parseStRegexSource(findRegex: unknown): { pattern: string; flags: string } | null {
  if (typeof findRegex !== "string" || findRegex.length === 0) return null;
  const s = findRegex;
  if (s.startsWith("/")) {
    const last = s.lastIndexOf("/");
    if (last > 0) {
      const flags = s.slice(last + 1);
      if (/^[a-z]*$/i.test(flags)) {
        return { pattern: s.slice(1, last), flags: flags.includes("g") ? flags : flags + "g" };
      }
    }
  }
  return { pattern: s, flags: "g" };
}

export function mapSillyTavernPreset(input: unknown, opts?: { title?: string }): TavernPresetMapping {
  const r = asRecord(input);
  const warnings: string[] = [];

  // ── 提示词列表 + 启用状态（prompt_order 优先）──
  const enabledByIdentifier = new Map<string, boolean>();
  const promptOrderRaw = Array.isArray(r.prompt_order) ? r.prompt_order : [];
  for (const groupRaw of promptOrderRaw) {
    const group = asRecord(groupRaw);
    const order = Array.isArray(group.order) ? group.order : [];
    for (const itemRaw of order) {
      const item = asRecord(itemRaw);
      const id = asString(item.identifier);
      if (id) enabledByIdentifier.set(id, item.enabled !== false);
    }
    if (enabledByIdentifier.size > 0) break; // 取第一个（通常 character_id=100001 通用组）
  }

  const promptsRaw = Array.isArray(r.prompts) ? r.prompts : [];
  if (promptsRaw.length === 0) warnings.push("预设里没有 prompts[]（可能不是 Chat Completion 预设）");
  const prompts: TavernPresetPrompt[] = promptsRaw.map((pRaw, i) => {
    const p = asRecord(pRaw);
    const identifier = asString(p.identifier ?? p.id) || `prompt-${i + 1}`;
    const enabled = enabledByIdentifier.has(identifier) ? enabledByIdentifier.get(identifier)! : p.enabled !== false;
    const pos = finiteNumber(p.injection_position);
    const depth = finiteNumber(p.injection_depth);
    return {
      identifier,
      name: asString(p.name) || identifier,
      role: asString(p.role) || "system",
      content: asString(p.content ?? p.system_prompt ?? p.message),
      enabled,
      system: p.system_prompt === true,
      ...(pos !== undefined ? { injectionPosition: pos } : {}),
      ...(depth !== undefined ? { injectionDepth: depth } : {}),
    };
  });

  // ── 采样参数 → 我们白名单键 ──
  const content: Record<string, unknown> = {};
  const temperature = finiteNumber(r.temperature);
  const topP = finiteNumber(r.top_p);
  const maxTokens = finiteNumber(r.max_tokens) ?? finiteNumber(r.openai_max_tokens);
  if (temperature !== undefined) content.temperature = temperature;
  if (topP !== undefined) content.topP = topP;
  if (maxTokens !== undefined) content.maxTokens = Math.max(1, Math.trunc(maxTokens));

  // ── 正则脚本 → regex 预设 rules ──
  const regexSourceRaw = Array.isArray(r.regex_scripts)
    ? r.regex_scripts
    : Array.isArray(asRecord(r.extensions).regex_scripts)
      ? (asRecord(r.extensions).regex_scripts as unknown[])
      : [];
  const regexRules: TavernRegexRule[] = [];
  let disabledRegex = 0;
  let unparsableRegex = 0;
  for (let i = 0; i < regexSourceRaw.length; i++) {
    const s = asRecord(regexSourceRaw[i]);
    if (s.disabled === true) {
      disabledRegex += 1;
      continue;
    }
    const parsed = parseStRegexSource(s.findRegex);
    if (!parsed) {
      unparsableRegex += 1;
      continue;
    }
    regexRules.push({
      name: asString(s.scriptName ?? s.name) || `酒馆正则 ${i + 1}`,
      pattern: parsed.pattern,
      flags: parsed.flags,
      replace: asString(s.replaceString ?? s.replace),
    });
  }
  if (disabledRegex > 0) warnings.push(`${disabledRegex} 条酒馆正则处于禁用状态，未导入`);
  if (unparsableRegex > 0) warnings.push(`${unparsableRegex} 条正则缺少 findRegex，未导入`);

  // ── 其余参数留档（仅记录，不应用于项目配置）──
  const params: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(r)) {
    if (["prompts", "prompt_order", "regex_scripts", "name", "title", "preset_name", "description", "tags", "extensions"].includes(key)) continue;
    if (value === undefined) continue;
    params[key] = value;
  }

  const title = (opts?.title && opts.title.trim()) || asString(r.name ?? r.preset_name ?? r.title).trim() || "未命名酒馆预设";
  const enabledCount = prompts.filter((p) => p.enabled).length;
  const tags = [...new Set(["酒馆预设", "SillyTavern", ...strArray(r.tags)])];

  content._tavern = {
    source: "sillytavern-chat-completion",
    params,
    prompts,
    promptOrder: promptOrderRaw.length > 0 ? promptOrderRaw : undefined,
    regexScripts: regexSourceRaw,
  };

  return {
    title,
    description:
      asString(r.description).trim() ||
      `从 SillyTavern Chat Completion 预设导入：${prompts.length} 条提示词（${enabledCount} 条启用），${regexRules.length} 条正则规则。原始参数与提示词全文留档在 _tavern 字段。`,
    tags,
    content,
    regexRules,
    warnings,
  };
}
