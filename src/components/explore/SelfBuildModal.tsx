"use client";

import { useCallback, useEffect, useId, useMemo, useState } from "react";
import { Icon } from "@/components/ui/icons";
import { toastError, toastSubtle } from "@/components/ui/toast";
import {
  INJECT_DEPTH_OPTIONS,
  type AdoptedItem,
  type ExploreStep,
  type InjectDepth,
} from "@/core/explore/types";
import { INGEST_ACCEPT_ATTR, type IngestedFileSummary, type SkippedFile } from "@/core/parsing/file-ingest";
import { bundleToAdopted, type ParsedBundle } from "@/core/parsing/unified";
import { ParseEvidence } from "@/components/import/ParseEvidence";
import { uploadFilesToIngest } from "@/lib/parsing/upload-files";

export type SelfBuildMode = "inject" | "parse";

const cardTypes = {
  worldview: ["世界规则", "world", "law"],
  protagonist: ["人物", "character", ""],
  plot_thread: ["前史故事", "story", "history"],
  map: ["地点", "world", "geography"],
  factions: ["势力", "world", "faction"],
  power_system: ["力量体系", "world", "magic_system"],
  item: ["物品", "item", "item"],
  custom: ["其他设定", "world", "custom"],
} as const;
type CardType = keyof typeof cardTypes;

interface Props {
  novelCards?: boolean;
  gameCards?: boolean;
  open: boolean;
  initialMode?: SelfBuildMode;
  currentStep: ExploreStep;
  hasProject: boolean;
  onClose: () => void;
  /** 把新设定（单条直注或多条解析卡）加入探讨设定列表；syncToProject=true 时同步写库 */
  onAddItems: (items: AdoptedItem[], opts?: { syncToProject?: boolean }) => Promise<void> | void;
  /** 如果导入了单一 JSON 快照文件（novel-smith-explore / world-setup），交给外层恢复 */
  onImportJsonSnapshot?: (rawText: string) => boolean | Promise<boolean>;
}

/** 从标题/文件名/首行推导一条简短标题 */
function guessDirectTitle(inputTitle: string, files: IngestedFileSummary[], text: string): string {
  const custom = inputTitle.trim();
  if (custom) return custom.slice(0, 60);
  if (files.length === 1) {
    return files[0]!.name.replace(/\.[a-z0-9]+$/i, "").slice(0, 40) || "自定义设定";
  }
  if (files.length > 1) {
    return `${files[0]!.name.replace(/\.[a-z0-9]+$/i, "").slice(0, 20)} 等 ${files.length} 个文件`;
  }
  const firstLine = text.split("\n").map((l) => l.trim()).find(Boolean) || "自定义设定";
  return firstLine.replace(/^[#>*\-\s]+/, "").slice(0, 24) || "自定义设定";
}

export function SelfBuildModal({
  novelCards = false,
  gameCards = false,
  open,
  initialMode = "inject",
  currentStep,
  hasProject,
  onClose,
  onAddItems,
  onImportJsonSnapshot,
}: Props) {
  const fileInputId = useId();
  const folderInputId = useId();

  const [mode, setMode] = useState<SelfBuildMode>(initialMode);
  const [chosen, setChosen] = useState<CardType | null>(null);
  const type = chosen ?? (Object.hasOwn(cardTypes, currentStep) ? currentStep as CardType : "worldview");
  const person = gameCards && type === "protagonist";
  const [title, setTitle] = useState("");
  const [text, setText] = useState("");
  const [depth, setDepth] = useState<InjectDepth>(2);
  const [parseDefaultDepth, setParseDefaultDepth] = useState<InjectDepth>(3);
  const [syncToProject, setSyncToProject] = useState(true);

  const [uploading, setUploading] = useState(false);
  const [parsing, setParsing] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [dragging, setDragging] = useState(false);

  const [loadedFiles, setLoadedFiles] = useState<IngestedFileSummary[]>([]);
  const [skippedFiles, setSkippedFiles] = useState<SkippedFile[]>([]);
  const [warnings, setWarnings] = useState<string[]>([]);

  const [bundle, setBundle] = useState<ParsedBundle | null>(null);
  const [parsedCards, setParsedCards] = useState<AdoptedItem[]>([]);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  useEffect(() => {
    if (open) setMode(initialMode);
  }, [open, initialMode]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  const applyBundle = useCallback((nextBundle: ParsedBundle) => {
    setBundle(nextBundle);
    const items = bundleToAdopted(nextBundle).map((item, idx) => ({
      ...item,
      id: `self_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 6)}`,
      timestamp: Date.now(),
      injectMode: "parsed" as const,
    }));
    setParsedCards(items);
    setSelectedIds(new Set(items.map((x) => x.id)));
  }, []);

  const clearInputs = useCallback(() => {
    setTitle("");
    setText("");
    setLoadedFiles([]);
    setSkippedFiles([]);
    setWarnings([]);
    setBundle(null);
    setParsedCards([]);
    setSelectedIds(new Set());
  }, []);

  /** 文件 / 文件夹统一上传到 /api/parsing/files（与同人小说同一后端） */
  const handleFilesSelected = useCallback(
    async (fileList: FileList | File[] | null, fromMode?: SelfBuildMode) => {
      if (!fileList || fileList.length === 0) return;
      const targetMode = fromMode ?? mode;
      setUploading(true);
      try {
        const data = await uploadFilesToIngest(fileList, {
          mode: targetMode === "parse" ? "parse" : "read",
        });

        // 单个 JSON 文件如果是探讨快照 / 世界包，直接交给外层恢复
        if (data.singleJsonText && onImportJsonSnapshot) {
          const handled = await onImportJsonSnapshot(data.singleJsonText);
          if (handled) {
            clearInputs();
            onClose();
            return;
          }
        }

        setLoadedFiles(data.files);
        setSkippedFiles(data.skipped);
        setWarnings(data.warnings);
        setText(data.combinedText);

        if (targetMode === "parse" && data.bundle) {
          applyBundle(data.bundle);
          toastSubtle(`已读取 ${data.files.length} 个文件并完成解析`);
        } else {
          setBundle(null);
          setParsedCards([]);
          setSelectedIds(new Set());
          toastSubtle(
            `已导入 ${data.files.length} 个文件（${data.totalChars.toLocaleString()} 字）` +
              (data.skipped.length ? ` · 跳过 ${data.skipped.length} 个` : ""),
          );
        }
      } catch (err) {
        toastError(err instanceof Error ? err.message : "导入文件失败");
      } finally {
        setUploading(false);
      }
    },
    [mode, onImportJsonSnapshot, applyBundle, clearInputs, onClose],
  );

  /** 对当前文本运行统一解析 */
  const handleRunParse = useCallback(async () => {
    const src = text.trim();
    if (src.length < 12) {
      toastError("请先输入设定或导入文件（至少 12 字）");
      return;
    }
    setParsing(true);
    try {
      const res = await fetch("/api/parsing/unified", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: src }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.ok || !data.bundle) {
        throw new Error(data?.error || `解析失败（HTTP ${res.status}）`);
      }
      applyBundle(data.bundle as ParsedBundle);
      toastSubtle("解析完成，核对勾选后一键加入即可");
    } catch (err) {
      toastError(err instanceof Error ? err.message : "解析失败");
    } finally {
      setParsing(false);
    }
  }, [text, applyBundle]);

  /** 执行「直接注入上下文」 */
  const handleInjectDirect = useCallback(async () => {
    const src = text.trim();
    if (!src) {
      toastError("请先粘贴设定或导入文件");
      return;
    }
    setSubmitting(true);
    try {
      if (gameCards && !title.trim()) { toastError("请填写卡片名称"); return; }
      if (novelCards && person && src.length > 2000) { toastError("角色表最多保存 2000 字，较长的经历可单独建背景卡。"); return; }
      if (gameCards && src.length > 20000) { toastError("单张卡最多 20000 字，请拆成多张"); return; }
      const finalTitle = guessDirectTitle(title, loadedFiles, src);
      const item: AdoptedItem = {
        id: `direct_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        step: gameCards ? (type === "item" ? "power_system" : type === "custom" ? currentStep : type) : currentStep,
        title: finalTitle,
        content: src.slice(0, 20000),
        timestamp: Date.now(),
        kind: gameCards ? cardTypes[type][1] : "world",
        category: gameCards ? cardTypes[type][2] || undefined : "custom",
        ...(person ? { name: finalTitle } : {}),
        keys: [finalTitle],
        depth: person ? undefined : depth,
        injectMode: person && novelCards ? undefined : "direct",
      };
      await onAddItems([item], { syncToProject: hasProject && syncToProject });
      setChosen(null);
      clearInputs();
      onClose();
    } finally {
      setSubmitting(false);
    }
  }, [gameCards, novelCards, person, type, text, title, loadedFiles, currentStep, depth, hasProject, syncToProject, onAddItems, clearInputs, onClose]);

  /** 执行「加入已选解析卡」 */
  const handleAddParsed = useCallback(async () => {
    const picked = parsedCards
      .filter((c) => selectedIds.has(c.id))
      .map((c) => ({ ...c, depth: parseDefaultDepth }));
    if (picked.length === 0) {
      toastError("请至少勾选一条要加入的设定");
      return;
    }
    setSubmitting(true);
    try {
      await onAddItems(picked, { syncToProject: hasProject && syncToProject });
      clearInputs();
      onClose();
    } finally {
      setSubmitting(false);
    }
  }, [parsedCards, selectedIds, parseDefaultDepth, hasProject, syncToProject, onAddItems, clearInputs, onClose]);

  const toggleCard = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const allSelected = parsedCards.length > 0 && selectedIds.size === parsedCards.length;
  const currentDepthMeta = useMemo(
    () => INJECT_DEPTH_OPTIONS.find((o) => o.depth === depth) ?? INJECT_DEPTH_OPTIONS[2]!,
    [depth],
  );

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-label="自我构筑设定"
    >
      <div
        className="absolute inset-0 bg-[var(--nv-veil)] backdrop-blur-[2px]"
        onClick={onClose}
      />

      <div
        className={`relative flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border bg-[var(--nv-surface-1)] shadow-2xl transition-colors ${
          dragging ? "border-[var(--nv-creative)] ring-2 ring-[var(--nv-creative)]/30" : "border-[var(--nv-border-2)]"
        }`}
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          if (e.dataTransfer.files?.length) {
            void handleFilesSelected(e.dataTransfer.files);
          }
        }}
      >
        {/* 头部 */}
        <div className="flex items-center justify-between gap-3 border-b border-[var(--nv-border-2)] px-5 py-3.5 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-[var(--nv-creative)]/30 bg-[var(--nv-creative)]/15">
              <Icon name="zap" size={15} className="text-[var(--nv-creative)]" />
            </span>
            <div className="min-w-0">
              <h3 className="text-sm font-semibold text-[var(--nv-text-primary)]">{gameCards ? "新建卡片" : "自我构筑设定"}</h3>
              <p className="text-[10.5px] text-[var(--nv-text-muted)]">
                粘贴文本、选文件或从文件夹批量导入——可直接注入上下文（选层级），或解析成设定卡
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭"
            className="flex h-7 w-7 items-center justify-center rounded-lg text-[var(--nv-text-muted)] hover:bg-[var(--nv-surface-2)] hover:text-[var(--nv-text-primary)]"
          >
            <Icon name="x" size={15} />
          </button>
        </div>

        {/* 主体（可滚） */}
        <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
          {/* 1. 选择处理方式 */}
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setMode("inject")}
              className={`rounded-xl border px-3.5 py-2.5 text-left transition-all ${
                mode === "inject"
                  ? "border-[var(--nv-creative)]/60 bg-[var(--nv-creative)]/12 text-[var(--nv-text-primary)]"
                  : "border-[var(--nv-border-2)] bg-[var(--nv-surface-2)]/50 text-[var(--nv-text-tertiary)] hover:border-[var(--nv-border-3)]"
              }`}
            >
              <div className="flex items-center gap-1.5 text-xs font-semibold">
                <Icon name="zap" size={13} className="text-[var(--nv-creative)]" />
                {gameCards ? "自己建卡" : "① 直接注入上下文"}
              </div>
              <p className="mt-0.5 text-[10px] text-[var(--nv-text-muted)]">{gameCards ? "选择类型，填写名称与设定" : "不拆解原文，自选层级位置立刻生效"}</p>
            </button>
            <button
              type="button"
              onClick={() => setMode("parse")}
              className={`rounded-xl border px-3.5 py-2.5 text-left transition-all ${
                mode === "parse"
                  ? "border-[var(--nv-primary)]/60 bg-[var(--nv-primary)]/12 text-[var(--nv-text-primary)]"
                  : "border-[var(--nv-border-2)] bg-[var(--nv-surface-2)]/50 text-[var(--nv-text-tertiary)] hover:border-[var(--nv-border-3)]"
              }`}
            >
              <div className="flex items-center gap-1.5 text-xs font-semibold">
                <Icon name="sliders" size={13} className="text-[var(--nv-primary)]" />
                ② 解析拆成设定卡
              </div>
              <p className="mt-0.5 text-[10px] text-[var(--nv-text-muted)]">自动抽角色/世界/地图/时间线，勾选收下</p>
            </button>
          </div>

          {/* 2. 导入来源：选文件 / 从文件夹导入 / 拖拽 */}
          <div className="rounded-xl border border-dashed border-[var(--nv-border-3)] bg-[var(--nv-surface-2)]/40 p-3">
            <div className="flex flex-wrap items-center gap-2">
              <label
                htmlFor={fileInputId}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-[var(--nv-border-2)] bg-[var(--nv-surface-1)] px-3 py-1.5 text-xs font-medium text-[var(--nv-text-secondary)] transition-colors hover:border-[var(--nv-creative)]/50 hover:text-[var(--nv-text-primary)]"
              >
                <Icon name="upload" size={13} />
                {uploading ? "读取中…" : "选文件导入"}
              </label>
              <input
                id={fileInputId}
                type="file"
                multiple
                accept={INGEST_ACCEPT_ATTR}
                className="sr-only"
                onChange={(e) => {
                  const files = e.target.files ? Array.from(e.target.files) : [];
                  e.target.value = "";
                  if (files.length) void handleFilesSelected(files);
                }}
              />

              <label
                htmlFor={folderInputId}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-[var(--nv-creative)]/35 bg-[var(--nv-creative)]/10 px-3 py-1.5 text-xs font-medium text-[var(--nv-creative)] transition-colors hover:bg-[var(--nv-creative)]/20"
                title="可进入任意文件夹，批量合并读取里面的 txt / md / docx / epub / json"
              >
                <Icon name="inbox" size={13} />
                从文件夹导入
              </label>
              <input
                id={folderInputId}
                type="file"
                multiple
                {...({ webkitdirectory: "", directory: "" } as Record<string, string>)}
                className="sr-only"
                onChange={(e) => {
                  const files = e.target.files ? Array.from(e.target.files) : [];
                  e.target.value = "";
                  if (files.length) void handleFilesSelected(files);
                }}
              />

              <span className="text-[10px] text-[var(--nv-text-muted)]">
                支持 txt / md / docx / epub / json（自动识别 GBK 与 UTF-8，也可拖进来）
              </span>

              {(text || loadedFiles.length > 0) && (
                <button
                  type="button"
                  onClick={clearInputs}
                  className="ml-auto text-[10px] text-[var(--nv-text-muted)] hover:text-danger"
                >
                  清空
                </button>
              )}
            </div>

            {loadedFiles.length > 0 && (
              <div className="mt-2.5 flex flex-wrap gap-1.5">
                {loadedFiles.slice(0, 12).map((f) => (
                  <span
                    key={f.relativePath}
                    className="inline-flex items-center gap-1 rounded-md border border-[var(--nv-border-2)] bg-[var(--nv-surface-1)] px-2 py-0.5 text-[10px] text-[var(--nv-text-secondary)]"
                    title={`${f.relativePath} · ${f.chars.toLocaleString()} 字${f.encoding ? ` · ${f.encoding}` : ""}`}
                  >
                    <Icon name="file" size={10} className="text-[var(--nv-creative)]" />
                    <span className="max-w-[160px] truncate">{f.relativePath}</span>
                    <span className="text-[var(--nv-text-muted)]">{f.chars.toLocaleString()}字</span>
                  </span>
                ))}
                {loadedFiles.length > 12 && (
                  <span className="rounded-md bg-[var(--nv-surface-3)] px-2 py-0.5 text-[10px] text-[var(--nv-text-muted)]">
                    另有 {loadedFiles.length - 12} 个文件
                  </span>
                )}
              </div>
            )}

            {(skippedFiles.length > 0 || warnings.length > 0) && (
              <p className="mt-2 text-[10px] text-[var(--nv-warning)]">
                {skippedFiles.length > 0 ? `已跳过 ${skippedFiles.length} 个不支持/空文件（如 ${skippedFiles[0]!.name}：${skippedFiles[0]!.reason}）。` : ""}
                {warnings[0] ? ` 提示：${warnings[0]}` : ""}
              </p>
            )}
          </div>

          {gameCards && mode === "inject" && (
            <label className="flex items-center gap-3 text-sm font-medium">卡片类型
              <select className="flex-1 rounded-lg border border-[var(--nv-border-2)] bg-[var(--nv-abyss)] p-2" value={type}
                onChange={e => setChosen(e.target.value as CardType)}>
                {Object.entries(cardTypes).map(([key, value]) => <option key={key} value={key}>{value[0]}</option>)}
              </select>
            </label>
          )}
          {/* 3. 文本输入区 */}
          <div className="space-y-2">
            {mode === "inject" && (
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder={gameCards ? person ? "人物姓名，例如：林舟" : "卡片名称，例如：潮汐钟" : "标题（选填，留空自动用文件名或首行）"}
                maxLength={60}
                className="w-full rounded-xl border border-[var(--nv-border-2)] bg-[var(--nv-surface-2)] px-3 py-2 text-xs text-[var(--nv-text-secondary)] placeholder:text-[var(--nv-text-muted)] focus:border-[var(--nv-creative)]/50 focus:outline-none"
              />
            )}
            <textarea
              value={text}
              onChange={(e) => {
                setText(e.target.value);
                if (bundle) {
                  setBundle(null);
                  setParsedCards([]);
                  setSelectedIds(new Set());
                }
              }}
              rows={mode === "parse" && parsedCards.length > 0 ? 4 : 6}
              placeholder={person && mode === "inject" ? "人物设定：身份、经历、目标、能力、与其他人的关系…" : "把你的世界观、人物小传、硬规则、背景设定或整章内容贴在这里，也可以直接点上方「选文件导入」或「从文件夹导入」…"}
              aria-label="自我构筑设定内容"
              className="w-full resize-y rounded-xl border border-[var(--nv-border-2)] bg-[var(--nv-surface-2)] px-3 py-2.5 text-xs leading-relaxed text-[var(--nv-text-secondary)] placeholder:text-[var(--nv-text-muted)] focus:border-[var(--nv-creative)]/50 focus:outline-none"
            />
            <div className="flex items-center justify-between text-[10px] text-[var(--nv-text-muted)]">
              <span>{text.trim() ? `共 ${text.trim().length.toLocaleString()} 字` : "未输入内容"}</span>
              {mode === "inject" && <span>单条上限 20,000 字，不拆解、原样注入</span>}
            </div>
          </div>

          {/* 4A. 直接注入 → 选择层级位置 */}
          {person && mode === "inject" && <p className="text-xs">人物姓名和人设将写入角色表。建卡后可在清单中{novelCards ? "指定主角" : "指定为我"}。</p>}
          {mode === "inject" && !person && (
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-[var(--nv-text-primary)]">选择注入层级位置</span>
                <span className="text-[10px] text-[var(--nv-creative)]">{currentDepthMeta.shortLabel}</span>
              </div>
              <div className="grid gap-1.5 sm:grid-cols-5">
                {INJECT_DEPTH_OPTIONS.map((opt) => {
                  const active = depth === opt.depth;
                  return (
                    <button
                      key={opt.depth}
                      type="button"
                      onClick={() => setDepth(opt.depth)}
                      title={opt.desc}
                      className={`rounded-xl border px-2.5 py-2 text-left transition-all ${
                        active
                          ? "border-[var(--nv-creative)] bg-[var(--nv-creative)]/15 text-[var(--nv-text-primary)]"
                          : "border-[var(--nv-border-2)] bg-[var(--nv-surface-2)]/50 text-[var(--nv-text-tertiary)] hover:border-[var(--nv-border-3)]"
                      }`}
                    >
                      <div className="text-[11px] font-semibold">层 {opt.depth}</div>
                      <div className="mt-0.5 text-[9.5px] leading-tight opacity-85">
                        {opt.depth === 0 ? "正文前强效" : opt.depth === 1 ? "指令上方" : opt.depth === 2 ? "系统常驻" : opt.depth === 3 ? "背景触发" : "深层背景"}
                      </div>
                    </button>
                  );
                })}
              </div>
              <p className="text-[10.5px] text-[var(--nv-text-muted)]">
                {currentDepthMeta.label}：{currentDepthMeta.desc}
              </p>
            </div>
          )}

          {/* 4B. 解析模式 → 预览与勾选 */}
          {mode === "parse" && (
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => void handleRunParse()}
                  disabled={parsing || uploading || text.trim().length < 12}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--nv-primary)]/40 bg-[var(--nv-primary)]/12 px-3 py-1.5 text-xs font-medium text-[var(--nv-primary)] transition-colors hover:bg-[var(--nv-primary)]/20 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {parsing ? <Icon name="loader" size={12} className="animate-spin" /> : <Icon name="sparkles" size={12} />}
                  {parsing ? "解析中…" : bundle ? "重新解析" : "开始解析"}
                </button>

                <div className="flex items-center gap-2 text-[10.5px] text-[var(--nv-text-muted)]">
                  <span>加入后层级：</span>
                  <select
                    value={parseDefaultDepth}
                    onChange={(e) => setParseDefaultDepth(Number(e.target.value) as InjectDepth)}
                    className="rounded-lg border border-[var(--nv-border-2)] bg-[var(--nv-surface-2)] px-2 py-1 text-[10.5px] text-[var(--nv-text-secondary)]"
                  >
                    {INJECT_DEPTH_OPTIONS.map((o) => (
                      <option key={o.depth} value={o.depth}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {bundle && (
                <div className="space-y-2 rounded-xl border border-[var(--nv-border-2)] bg-[var(--nv-surface-2)]/40 p-3">
                  <ParseEvidence bundle={bundle} />
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="text-[var(--nv-text-secondary)]">
                      解析结果：角色 {bundle.characters.length} · 世界 {bundle.loreEntries.length} · 时间线 {bundle.timeline.length} · 故事线 {bundle.storylines.length}（{(bundle.meta.elapsedMs / 1000).toFixed(1)}s）
                    </span>
                    {parsedCards.length > 0 && (
                      <button
                        type="button"
                        onClick={() =>
                          setSelectedIds(allSelected ? new Set() : new Set(parsedCards.map((c) => c.id)))
                        }
                        className="text-[10.5px] text-[var(--nv-primary)] hover:underline"
                      >
                        {allSelected ? "取消全选" : `全选（${parsedCards.length}）`}
                      </button>
                    )}
                  </div>

                  {parsedCards.length === 0 ? (
                    <p className="py-3 text-center text-[11px] text-[var(--nv-text-muted)]">
                      未识别出明确设定项，可以切换成「直接注入上下文」整段生效。
                    </p>
                  ) : (
                    <div className="max-h-52 space-y-1.5 overflow-y-auto pr-1">
                      {parsedCards.map((card) => {
                        const checked = selectedIds.has(card.id);
                        return (
                          <label
                            key={card.id}
                            className={`flex cursor-pointer items-start gap-2 rounded-lg border px-2.5 py-2 text-left transition-colors ${
                              checked
                                ? "border-[var(--nv-primary)]/40 bg-[var(--nv-surface-1)]"
                                : "border-[var(--nv-border-2)] bg-transparent opacity-60"
                            }`}
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => toggleCard(card.id)}
                              className="mt-0.5 accent-[var(--nv-primary)]"
                            />
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-1.5">
                                <span className="truncate text-[11.5px] font-medium text-[var(--nv-text-primary)]">
                                  {card.title}
                                </span>
                                <span className="shrink-0 rounded bg-[var(--nv-surface-3)] px-1.5 py-0.5 text-[9px] text-[var(--nv-text-muted)]">
                                  {card.kind === "character" ? "角色" : card.kind === "item" ? "物品" : "世界"}
                                </span>
                              </div>
                              <p className="mt-0.5 line-clamp-2 text-[10px] text-[var(--nv-text-tertiary)]">
                                {card.content}
                              </p>
                            </div>
                          </label>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* 已有项目时可选同步落库 */}
          {hasProject && (
            <label className="flex cursor-pointer items-center gap-2 text-[11px] text-[var(--nv-text-secondary)]">
              <input
                type="checkbox"
                checked={syncToProject}
                onChange={(e) => setSyncToProject(e.target.checked)}
                className="accent-[var(--nv-creative)]"
              />
              同时立即同步写入当前已创建的项目（保留所选层级）
            </label>
          )}
        </div>

        {/* 底部动作栏 */}
        <div className="flex items-center gap-2 border-t border-[var(--nv-border-2)] bg-[var(--nv-abyss)]/50 px-5 py-3 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl px-4 py-2 text-xs font-medium btn-ghost"
          >
            取消
          </button>
          <div className="ml-auto flex items-center gap-2">
            {mode === "inject" ? (
              <button
                type="button"
                onClick={() => void handleInjectDirect()}
                disabled={submitting || uploading || !text.trim()}
                className="btn-creative inline-flex items-center gap-1.5 rounded-xl px-5 py-2 text-xs font-semibold disabled:cursor-not-allowed disabled:opacity-50"
              >
                {submitting ? <Icon name="loader" size={12} className="animate-spin" /> : <Icon name="zap" size={12} />}
                {person ? "创建人物卡" : <>直接注入到第 {depth} 层</>}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void handleAddParsed()}
                disabled={submitting || parsing || uploading || selectedIds.size === 0}
                className="btn-primary inline-flex items-center gap-1.5 rounded-xl px-5 py-2 text-xs font-semibold disabled:cursor-not-allowed disabled:opacity-50"
              >
                {submitting ? <Icon name="loader" size={12} className="animate-spin" /> : <Icon name="check" size={12} />}
                加入已选设定（{selectedIds.size}）
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
