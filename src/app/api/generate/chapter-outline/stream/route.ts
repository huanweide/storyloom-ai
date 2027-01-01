/**
 * POST /api/generate/chapter-outline/stream
 *
 * 章纲流式起草（2027-01-01）——
 * 与 /api/generate/chapter-outline 同一核心（generateChapterOutline + hooks.onToken）：
 * 选角一次调用后，章纲用 chatStream 逐字吐出，写进前端弹窗的章纲框（流式填写）。
 *
 * SSE 事件（data: {json}）：
 *   { type: "token", content }              每段增量文本
 *   { type: "done", outline, hints, selectedCharacters, selectionReason, ... }
 *   { type: "error", error }
 */

export const maxDuration = 120;
import { NextResponse } from "next/server";
import { rateLimit, clientIp, rateLimitResponse } from "@/lib/rate-limit";
import { generateChapterOutline, OutlineError } from "@/core/pipeline/generate-chapter-outline";

export async function POST(request: Request) {
  if (!rateLimit("generate/chapter-outline", clientIp(request), 10, 60000).ok) {
    return rateLimitResponse();
  }
  let body: any;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "请求体不是合法 JSON" }, { status: 400 });
  }
  const { projectId, nodeId, prompt: customPrompt, authorNote } = body || {};
  if (!projectId || !nodeId) {
    return NextResponse.json({ error: "缺少 projectId 或 nodeId" }, { status: 400 });
  }

  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      let closed = false;
      const send = (obj: Record<string, unknown>) => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(obj)}\n\n`));
        } catch {
          closed = true;
        }
      };
      try {
        const result = await generateChapterOutline(
          { projectId, nodeId, customPrompt, authorNote },
          { onToken: (content) => send({ type: "token", content }), signal: request.signal, persist: false },
        );
        send({ type: "done", ...result });
      } catch (e) {
        if (e instanceof OutlineError) {
          const message =
            e.code === "llm"
              ? "章纲生成失败：模型调用出错（请检查设置页的模型与 Key，或稍后重试）"
              : e.message;
          send({ type: "error", error: message });
        } else {
          console.error("[generate/chapter-outline/stream] 失败:", e);
          send({ type: "error", error: "章纲生成失败，请重试" });
        }
      } finally {
        closed = true;
        try {
          controller.close();
        } catch {
          /* 客户端已断开 */
        }
      }
    },
    cancel() {
      /* 客户端断开 → request.signal 会中止上游 */
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
      Connection: "keep-alive",
    },
  });
}
