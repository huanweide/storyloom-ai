/**
 * 百炼命令行（`bl image edit`，v3.52.0）——支持多图的官方通路。
 * SiliconFlow 的 Qwen-Image-Edit 只收单张 image 字符串（传数组 400）；
 * 百炼的 wan2.7-image 收多张图：图一=头像人物设定，图二=开源假人（Xbot）姿势参考，各自独立，不拼图。
 * 这里用子进程调全局安装并已登录的 bl 命令（本机 AppData\Roaming\npm\node_modules\bailian-cli\dist\bailian.mjs）。
 * 可用环境变量 BAILIAN_CLI_ENTRY 指定入口、BAILIAN_IMAGE_MODEL 指定模型。
 */
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import os from "node:os";
import path from "node:path";

export function bailianCliEntry(): string | null {
  const env = process.env.BAILIAN_CLI_ENTRY;
  if (env && existsSync(env)) return env;
  const appData = process.env.APPDATA || path.join(os.homedir(), "AppData", "Roaming");
  const cand = path.join(appData, "npm", "node_modules", "bailian-cli", "dist", "bailian.mjs");
  return existsSync(cand) ? cand : null;
}

export interface BailianImageEditInput {
  avatarPath: string;
  posePath: string;
  prompt: string;
  outDir: string;
  outPrefix: string;
  model?: string;
  timeoutMs?: number;
}

export async function bailianImageEdit(input: BailianImageEditInput): Promise<{ ok: boolean; file?: string; error?: string }> {
  const entry = bailianCliEntry();
  if (!entry) return { ok: false, error: "没找到百炼命令行（bl）" };
  const model = input.model || process.env.BAILIAN_IMAGE_MODEL || "wan2.7-image";
  const args = [
    entry, "image", "edit", "--model", model,
    "--image", input.avatarPath, "--image", input.posePath,
    "--prompt", input.prompt, "--size", "3:4", "--watermark", "false", "--prompt-extend", "false",
    "--out-dir", input.outDir, "--out-prefix", input.outPrefix,
  ];
  return await new Promise((resolve) => {
    const child = spawn(process.execPath, args, {
      env: { ...process.env, BAILIAN_CALLER_TYPE: "agent", BAILIAN_CALLER_NAME: "storyloom", BAILIAN_SKILL_NAME: "bailian-gen", BAILIAN_SKILL_VERSION: "2.25.0" },
      windowsHide: true,
    });
    let out = "";
    let err = "";
    const timer = setTimeout(() => { try { child.kill(); } catch { /* 已退出 */ } resolve({ ok: false, error: "百炼生图超时" }); }, input.timeoutMs ?? 240_000);
    child.stdout.on("data", (d) => { out += String(d); });
    child.stderr.on("data", (d) => { err += String(d); });
    child.on("error", (e) => { clearTimeout(timer); resolve({ ok: false, error: e.message }); });
    child.on("close", (code) => {
      clearTimeout(timer);
      const m = (out + err).match(/saved:\s*\r?\n\s*-\s*(.+?)\r?\n/);
      const saved = m ? m[1].trim() : "";
      const cand = [saved, ...["png", "webp", "jpg"].map((ext) => path.join(input.outDir, `${input.outPrefix}.${ext}`))].filter(Boolean);
      const file = cand.find((f) => existsSync(f)) || "";
      if (code === 0 && file) { resolve({ ok: true, file }); return; }
      const msg = `${err}\n${out}`.split(/\r?\n/).filter((l) => /Error|failed|denied|exist|inspection|超时|timeout/i.test(l)).slice(-2).join(" ").trim();
      resolve({ ok: false, error: (msg || `百炼命令行退出 ${code}`).slice(0, 300) });
    });
  });
}
