/**
 * POST /api/parsing/files —— 探讨模式 & 同人小说共用的文件/文件夹导入后端
 *
 * 支持：
 * - 单文件 / 多文件 / 整个文件夹（前端传 FormData: files[] + paths[]）；
 * - txt / md / json / csv / yaml / docx / epub（自动识别 UTF-8 / GB18030 / GBK / Big5）；
 * - mode="read"（默认）：仅解码并合并文本；
 * - mode="parse"：解码合并后直接跑统一规则层解析（零 LLM，秒级返回 ParsedBundle）。
 */

import { NextResponse } from "next/server";
import { ingestFiles, type IncomingFile } from "@/core/parsing/file-ingest";
import { buildParsedBundle } from "@/core/parsing/unified";

export const maxDuration = 60;

export async function POST(request: Request) {
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return NextResponse.json(
      { ok: false, error: "请求体必须是 multipart/form-data" },
      { status: 400 },
    );
  }

  const mode = String(form.get("mode") ?? "read").toLowerCase();
  const openingText = String(form.get("openingText") ?? "");
  const pathHints = form.getAll("paths").map((v) => String(v ?? ""));

  const rawEntries = [...form.getAll("files"), ...form.getAll("file")];
  const fileEntries = rawEntries.filter(
    (item): item is File => typeof item === "object" && item !== null && "arrayBuffer" in item,
  );

  if (fileEntries.length === 0) {
    return NextResponse.json(
      { ok: false, error: "没有收到任何文件，请先选择文件或文件夹" },
      { status: 400 },
    );
  }

  const incoming: IncomingFile[] = [];
  for (let i = 0; i < fileEntries.length; i += 1) {
    const file = fileEntries[i]!;
    const bytes = new Uint8Array(await file.arrayBuffer());
    const rel = pathHints[i] || (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name;
    incoming.push({
      name: file.name,
      relativePath: rel,
      bytes,
      size: file.size || bytes.byteLength,
    });
  }

  const result = await ingestFiles(incoming);
  if (result.files.length === 0) {
    const reason = result.skipped[0]?.reason || "没有可读取的文本文件";
    return NextResponse.json(
      {
        ok: false,
        error: `导入失败：${reason}`,
        skipped: result.skipped,
        warnings: result.warnings,
      },
      { status: 400 },
    );
  }

  if (mode === "parse" && result.combinedText.trim().length >= 12) {
    const bundle = buildParsedBundle(result.combinedText.slice(0, 200_000), { openingText });
    return NextResponse.json({
      ok: true,
      mode: "parse",
      ...result,
      bundle,
    });
  }

  return NextResponse.json({
    ok: true,
    mode: "read",
    ...result,
    bundle: null,
  });
}
