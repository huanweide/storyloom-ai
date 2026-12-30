function tokenCount(value: unknown): number {
  const count = Number(value);
  return Number.isSafeInteger(count) && count > 0 ? count : 0;
}

// 供应商可能只返回总数，或只给分项。推理与缓存明细已包含在分项中。
export function tokenUsage(raw?: Record<string, unknown> | null) {
  const promptTokens = tokenCount(raw?.prompt_tokens ?? raw?.input_tokens ?? raw?.promptTokens);
  const completionTokens = tokenCount(raw?.completion_tokens ?? raw?.output_tokens ?? raw?.completionTokens);
  const totalTokens = tokenCount(raw?.total_tokens ?? raw?.totalTokens) || promptTokens + completionTokens;
  return { promptTokens, completionTokens, totalTokens };
}
