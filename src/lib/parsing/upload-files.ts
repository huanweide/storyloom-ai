/**
 * 前端共用的文件/文件夹导入调用（探讨模式 & 同人小说共用同一个后端 /api/parsing/files）
 */

import type { ParsedBundle } from "@/core/parsing/unified";
import type { IngestedFileSummary, SkippedFile } from "@/core/parsing/file-ingest";

export interface UploadFilesOptions {
  mode?: "read" | "parse";
  openingText?: string;
}

export interface UploadFilesResponse {
  ok: boolean;
  mode?: "read" | "parse";
  files: IngestedFileSummary[];
  combinedText: string;
  totalChars: number;
  skipped: SkippedFile[];
  warnings: string[];
  singleJsonText: string | null;
  bundle: ParsedBundle | null;
  error?: string;
}

export async function uploadFilesToIngest(
  fileList: File[] | FileList,
  opts: UploadFilesOptions = {},
): Promise<UploadFilesResponse> {
  const files = Array.from(fileList);
  if (files.length === 0) {
    throw new Error("未选中任何文件");
  }

  const form = new FormData();
  form.append("mode", opts.mode ?? "read");
  if (opts.openingText) form.append("openingText", opts.openingText);

  for (const file of files) {
    const rel = (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name;
    form.append("files", file);
    form.append("paths", rel);
  }

  const res = await fetch("/api/parsing/files", {
    method: "POST",
    body: form,
  });

  const data = (await res.json().catch(() => ({}))) as Partial<UploadFilesResponse>;
  if (!res.ok || !data.ok) {
    throw new Error(data.error || `导入失败（HTTP ${res.status}）`);
  }

  return {
    ok: true,
    mode: data.mode,
    files: Array.isArray(data.files) ? data.files : [],
    combinedText: typeof data.combinedText === "string" ? data.combinedText : "",
    totalChars: typeof data.totalChars === "number" ? data.totalChars : 0,
    skipped: Array.isArray(data.skipped) ? data.skipped : [],
    warnings: Array.isArray(data.warnings) ? data.warnings : [],
    singleJsonText: typeof data.singleJsonText === "string" ? data.singleJsonText : null,
    bundle: data.bundle ?? null,
  };
}
