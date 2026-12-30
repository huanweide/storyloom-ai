import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

export async function GET() {
  const midnight = new Date();
  midnight.setHours(0, 0, 0, 0);
  // 一个查询取同一时刻的本机总账。旧记录缺总数时从分项补算。
  const [row] = await prisma.$queryRaw<Record<string, bigint | null>[]>`
    WITH calls AS (
      SELECT createdAt, promptTokens, completionTokens,
        CASE WHEN totalTokens > 0 THEN totalTokens ELSE promptTokens + completionTokens END AS tokens
      FROM LlmCallLog
      WHERE role NOT LIKE 'fail:%' OR totalTokens > 0 OR promptTokens > 0 OR completionTokens > 0
    )
    SELECT COUNT(*) AS calls, SUM(tokens) AS total, SUM(promptTokens) AS prompt,
      SUM(completionTokens) AS completion, COUNT(*) FILTER (WHERE tokens = 0) AS unreported,
      SUM(tokens) FILTER (WHERE julianday(createdAt) >= julianday(${midnight.toISOString()})) AS today
    FROM calls
  `;
  const result = Object.fromEntries(Object.entries(row).map(([key, value]) => [key, Number(value ?? 0)]));
  return Response.json(result, { headers: { "Cache-Control": "no-store" } });
}
