"use client";

/**
 * 酒馆工作室（/tavern）—— W9 二阶段 UI 入口
 *   · 导入酒馆角色卡（PNG / JSON，V1/V2/V3）：先预览再确认落库
 *   · 导出角色卡为酒馆 PNG（带 chara + ccv3 文本块，含启用中的世界书）
 *   · 导入 SillyTavern Chat Completion 预设：先预览映射，再确认落库（api_config + regex）
 */

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";

interface Project {
  id: string;
  name: string;
}
interface CharRow {
  id: string;
  name: string;
  gender?: string;
  age?: string;
}

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const s = String(reader.result || "");
      resolve(s.includes(",") ? s.slice(s.indexOf(",") + 1) : s);
    };
    reader.onerror = () => reject(new Error("读取文件失败"));
    reader.readAsDataURL(file);
  });
}

const card = "rounded-xl border border-white/10 bg-white/[0.03] p-5";
const btn = "rounded-lg px-4 py-2 text-sm font-medium transition disabled:opacity-40";
const btnPrimary = `${btn} bg-violet-500 text-white hover:bg-violet-400 disabled:hover:bg-violet-500`;

export default function TavernStudioPage() {
  const [projects, setProjects] = useState<Project[]>([]);
  const [projectId, setProjectId] = useState("");
  const [chars, setChars] = useState<CharRow[]>([]);
  const [tab, setTab] = useState<"card" | "preset">("card");
  const [notice, setNotice] = useState<string>("");

  // 角色卡导入
  const cardInput = useRef<HTMLInputElement>(null);
  const [cardFile, setCardFile] = useState<{ name: string; base64: string } | null>(null);
  const [cardPreview, setCardPreview] = useState<any>(null);
  const [cardResult, setCardResult] = useState<any>(null);
  const [cardBusy, setCardBusy] = useState(false);
  const [cardError, setCardError] = useState("");

  // 角色卡导出
  const [exportId, setExportId] = useState("");
  const [exportBusy, setExportBusy] = useState(false);
  const [exportInfo, setExportInfo] = useState("");

  // 预设导入
  const presetInput = useRef<HTMLInputElement>(null);
  const [presetJson, setPresetJson] = useState<any>(null);
  const [presetPreview, setPresetPreview] = useState<any>(null);
  const [presetResult, setPresetResult] = useState<any>(null);
  const [presetBusy, setPresetBusy] = useState(false);
  const [presetError, setPresetError] = useState("");

  useEffect(() => {
    fetch("/api/projects")
      .then((r) => r.json())
      .then((list) => {
        const arr: Project[] = Array.isArray(list) ? list : list?.projects || [];
        setProjects(arr);
        if (arr[0]) setProjectId(arr[0].id);
      })
      .catch(() => setNotice("加载项目列表失败"));
  }, []);

  const loadChars = useCallback(async (pid: string) => {
    if (!pid) {
      setChars([]);
      return;
    }
    try {
      const r = await fetch(`/api/characters?projectId=${encodeURIComponent(pid)}`);
      const list = await r.json();
      const arr: CharRow[] = Array.isArray(list) ? list : [];
      setChars(arr);
      setExportId((prev) => (arr.some((c) => c.id === prev) ? prev : arr[0]?.id || ""));
    } catch {
      setChars([]);
    }
  }, []);

  useEffect(() => {
    void loadChars(projectId);
  }, [projectId, loadChars]);

  async function onCardFile(file: File | undefined) {
    if (!file) return;
    setCardError("");
    setCardPreview(null);
    setCardResult(null);
    try {
      if (file.size > 12 * 1024 * 1024) throw new Error("文件太大（>12MB）");
      const base64 = await fileToBase64(file);
      setCardFile({ name: file.name, base64 });
      if (!projectId) throw new Error("还没有项目，请先创建一个项目");
      setCardBusy(true);
      const r = await fetch("/api/characters/import-tavern", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ projectId, base64, preview: true }),
      });
      const data = await r.json();
      if (!r.ok || data?.error) throw new Error(data?.error || `预览失败（HTTP ${r.status}）`);
      setCardPreview(data);
    } catch (e: any) {
      setCardError(e?.message || "预览失败");
    } finally {
      setCardBusy(false);
    }
  }

  async function confirmCardImport() {
    if (!cardFile || !projectId) return;
    setCardBusy(true);
    setCardError("");
    try {
      const r = await fetch("/api/characters/import-tavern", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ projectId, base64: cardFile.base64 }),
      });
      const data = await r.json();
      if (!r.ok || data?.error) throw new Error(data?.error || `导入失败（HTTP ${r.status}）`);
      setCardResult(data);
      await loadChars(projectId);
    } catch (e: any) {
      setCardError(e?.message || "导入失败");
    } finally {
      setCardBusy(false);
    }
  }

  async function onPresetFile(file: File | undefined) {
    if (!file) return;
    setPresetError("");
    setPresetPreview(null);
    setPresetResult(null);
    try {
      if (file.size > 5 * 1024 * 1024) throw new Error("文件太大（>5MB）");
      const text = await file.text();
      let json: any;
      try {
        json = JSON.parse(text);
      } catch {
        throw new Error("不是合法的 JSON 文件");
      }
      setPresetJson(json);
      setPresetBusy(true);
      const r = await fetch("/api/presets/import-tavern", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ json, preview: true }),
      });
      const data = await r.json();
      if (!r.ok || data?.error) throw new Error(data?.error || `预览失败（HTTP ${r.status}）`);
      setPresetPreview(data);
    } catch (e: any) {
      setPresetError(e?.message || "预览失败");
    } finally {
      setPresetBusy(false);
    }
  }

  async function confirmPresetImport() {
    if (!presetJson) return;
    setPresetBusy(true);
    setPresetError("");
    try {
      const r = await fetch("/api/presets/import-tavern", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ json: presetJson }),
      });
      const data = await r.json();
      if (!r.ok || data?.error) throw new Error(data?.error || `导入失败（HTTP ${r.status}）`);
      setPresetResult(data);
    } catch (e: any) {
      setPresetError(e?.message || "导入失败");
    } finally {
      setPresetBusy(false);
    }
  }

  async function exportCharacter() {
    if (!exportId) return;
    setExportBusy(true);
    setExportInfo("");
    try {
      const r = await fetch("/api/characters/export-tavern", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ characterId: exportId }),
      });
      const data = await r.json();
      if (!r.ok || !data?.base64) throw new Error(data?.error || `导出失败（HTTP ${r.status}）`);
      const bin = atob(data.base64);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      const blob = new Blob([bytes], { type: "image/png" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = data.filename || `${data.name || "character"}.png`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
      setExportInfo(`已导出 ${data.filename}（${data.bytes} 字节，含 ${data.lorebookCount} 条世界书）`);
    } catch (e: any) {
      setExportInfo(e?.message || "导出失败");
    } finally {
      setExportBusy(false);
    }
  }

  const prompts: any[] = presetPreview?.content?._tavern?.prompts || [];
  const enabledCount = prompts.filter((p) => p.enabled).length;

  return (
    <div className="min-h-screen bg-[#0d0f14] text-slate-100">
      <div className="mx-auto max-w-4xl px-6 py-10">
        <div className="mb-8 flex items-end justify-between gap-4">
          <div>
            <div className="text-xs uppercase tracking-[0.25em] text-violet-300/70">Tavern Studio</div>
            <h1 className="mt-1 text-2xl font-semibold">酒馆工作室</h1>
            <p className="mt-2 text-sm text-slate-400">
              导入酒馆角色卡与预设，或把我们的角色卡导出成酒馆 PNG（chara + ccv3 文本块，含启用中的世界书）。
            </p>
          </div>
          <Link href="/workshop" className="text-sm text-violet-300 hover:text-violet-200">
            ← 返回创意工坊
          </Link>
        </div>

        <div className="mb-6 flex flex-wrap items-center gap-3 rounded-xl border border-white/10 bg-white/[0.03] p-4">
          <label className="text-sm text-slate-400" htmlFor="tavern-project">
            当前项目
          </label>
          <select
            id="tavern-project"
            className="min-w-64 rounded-lg border border-white/10 bg-[#151821] px-3 py-2 text-sm"
            value={projectId}
            onChange={(e) => setProjectId(e.target.value)}
          >
            {projects.length === 0 && <option value="">（没有项目）</option>}
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
          <span className="text-xs text-slate-500">角色卡导入会写进这个项目；预设导入进本地预设库</span>
        </div>

        {notice && <div className="mb-4 rounded-lg border border-amber-400/30 bg-amber-400/10 px-4 py-2 text-sm text-amber-200">{notice}</div>}

        <div className="mb-6 flex gap-2">
          <button
            type="button"
            className={`${btn} ${tab === "card" ? "bg-violet-500 text-white" : "bg-white/5 text-slate-300 hover:bg-white/10"}`}
            onClick={() => setTab("card")}
          >
            角色卡（导入 / 导出）
          </button>
          <button
            type="button"
            className={`${btn} ${tab === "preset" ? "bg-violet-500 text-white" : "bg-white/5 text-slate-300 hover:bg-white/10"}`}
            onClick={() => setTab("preset")}
          >
            酒馆预设
          </button>
        </div>

        {tab === "card" && (
          <div className="space-y-5">
            <section className={card}>
              <h2 className="text-base font-semibold">导入角色卡（PNG / JSON）</h2>
              <p className="mt-1 text-sm text-slate-400">
                支持酒馆 V1 / V2 / V3 角色卡；PNG 里的 <code className="rounded bg-white/10 px-1">chara</code> /{' '}
                <code className="rounded bg-white/10 px-1">ccv3</code> / 压缩的 <code className="rounded bg-white/10 px-1">zTXt</code>{' '}
                文本块都认，卡内嵌世界书会一并导入。先预览，确认后才写库。
              </p>
              <div className="mt-4 flex flex-wrap items-center gap-3">
                <input
                  ref={cardInput}
                  type="file"
                  accept=".png,.json,image/png,application/json"
                  className="hidden"
                  onChange={(e) => void onCardFile(e.target.files?.[0])}
                />
                <button type="button" className={btnPrimary} disabled={cardBusy} onClick={() => cardInput.current?.click()}>
                  {cardBusy ? "解析中…" : "选择 PNG / JSON 文件"}
                </button>
                {cardFile && <span className="text-xs text-slate-500">{cardFile.name}</span>}
              </div>
              {cardError && <div className="mt-3 rounded-lg border border-rose-400/30 bg-rose-400/10 px-3 py-2 text-sm text-rose-200">{cardError}</div>}
              {cardPreview && (
                <div className="mt-4 rounded-lg border border-white/10 bg-black/20 p-4 text-sm">
                  <div className="font-medium text-slate-200">
                    {cardPreview.card?.name}
                    <span className="ml-2 rounded bg-white/10 px-1.5 py-0.5 text-xs text-slate-400">{cardPreview.card?.spec}</span>
                  </div>
                  <div className="mt-2 grid grid-cols-2 gap-1 text-slate-400">
                    <div>标签：{(cardPreview.card?.tags || []).join("、") || "（无）"}</div>
                    <div>世界书条目：{cardPreview.card?.lorebookEntries ?? 0}</div>
                    <div>开场白：{cardPreview.draft?.dialogueStyle?.firstMessage ? "有" : "（无）"}</div>
                    <div>作者：{cardPreview.card?.creator || "（未知）"}</div>
                  </div>
                  <button type="button" className={`${btnPrimary} mt-4`} disabled={cardBusy} onClick={() => void confirmCardImport()}>
                    {cardBusy ? "导入中…" : "确认导入到这个项目"}
                  </button>
                </div>
              )}
              {cardResult && (
                <div className="mt-4 rounded-lg border border-emerald-400/30 bg-emerald-400/10 px-3 py-2 text-sm text-emerald-200">
                  导入完成：{JSON.stringify(cardResult).slice(0, 240)}
                </div>
              )}
            </section>

            <section className={card}>
              <h2 className="text-base font-semibold">导出角色卡为酒馆 PNG</h2>
              <p className="mt-1 text-sm text-slate-400">写出 chara（V2）与 ccv3（V3）两个文本块，并带上这个项目里启用中的世界书条目。</p>
              <div className="mt-4 flex flex-wrap items-center gap-3">
                <select
                  className="min-w-56 rounded-lg border border-white/10 bg-[#151821] px-3 py-2 text-sm"
                  value={exportId}
                  onChange={(e) => setExportId(e.target.value)}
                >
                  {chars.length === 0 && <option value="">（这个项目还没有角色）</option>}
                  {chars.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
                <button type="button" className={btnPrimary} disabled={!exportId || exportBusy} onClick={() => void exportCharacter()}>
                  {exportBusy ? "导出中…" : "导出 PNG"}
                </button>
              </div>
              {exportInfo && <div className="mt-3 text-sm text-slate-300">{exportInfo}</div>}
            </section>
          </div>
        )}

        {tab === "preset" && (
          <section className={card}>
            <h2 className="text-base font-semibold">导入 SillyTavern Chat Completion 预设</h2>
            <p className="mt-1 text-sm text-slate-400">
              确定性映射，不调用模型：温度 / topP / 最大输出长度变成可套用的 API 参数预设，提示词全文与其余采样参数留档；
              附带的正则脚本会另存为一个可套用的正则预设。先预览，确认后才落库。
            </p>
            <div className="mt-4 flex flex-wrap items-center gap-3">
              <input
                ref={presetInput}
                type="file"
                accept=".json,application/json"
                className="hidden"
                onChange={(e) => void onPresetFile(e.target.files?.[0])}
              />
              <button
                type="button"
                className={btnPrimary}
                disabled={presetBusy}
                onClick={() => {
                  setPresetError("");
                  setPresetPreview(null);
                  setPresetResult(null);
                  setPresetJson(null);
                  presetInput.current?.click();
                }}
              >
                {presetBusy ? "解析中…" : "选择预设 JSON 文件"}
              </button>
            </div>
            {presetError && <div className="mt-3 rounded-lg border border-rose-400/30 bg-rose-400/10 px-3 py-2 text-sm text-rose-200">{presetError}</div>}
            {presetPreview && (
              <div className="mt-4 rounded-lg border border-white/10 bg-black/20 p-4 text-sm">
                <div className="font-medium text-slate-200">{presetPreview.title}</div>
                <div className="mt-2 text-slate-400">{presetPreview.description}</div>
                <div className="mt-2 grid grid-cols-2 gap-1 text-slate-400">
                  <div>参数：温度 {presetPreview.content?.temperature ?? "—"} / topP {presetPreview.content?.topP ?? "—"} / 最大输出 {presetPreview.content?.maxTokens ?? "—"}</div>
                  <div>提示词：{prompts.length} 条（{enabledCount} 条启用）</div>
                  <div>正则规则：{(presetPreview.regexRules || []).length} 条</div>
                  <div>标签：{(presetPreview.tags || []).join("、")}</div>
                </div>
                {(presetPreview.warnings || []).length > 0 && (
                  <ul className="mt-2 list-disc pl-5 text-xs text-amber-200">
                    {(presetPreview.warnings || []).map((w: string, i: number) => (
                      <li key={i}>{w}</li>
                    ))}
                  </ul>
                )}
                <button type="button" className={`${btnPrimary} mt-4`} disabled={presetBusy} onClick={() => void confirmPresetImport()}>
                  {presetBusy ? "导入中…" : "确认导入预设"}
                </button>
              </div>
            )}
            {presetResult && (
              <div className="mt-4 rounded-lg border border-emerald-400/30 bg-emerald-400/10 px-3 py-2 text-sm text-emerald-200">
                已导入：
                {presetResult.preset ? `「${presetResult.preset.title}」（${presetResult.preset.type}）` : "(未知)"}
                {presetResult.regexPreset ? ` + 「${presetResult.regexPreset.title}」` : ""}
              </div>
            )}
          </section>
        )}

        <p className="mt-8 text-xs text-slate-500">
          相关页面：<Link href="/changelog" className="text-violet-300 hover:text-violet-200">更新日志</Link>
        </p>
      </div>
    </div>
  );
}
