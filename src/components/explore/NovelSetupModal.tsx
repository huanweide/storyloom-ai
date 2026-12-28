"use client";

import { useEffect, useMemo, useState } from "react";
import { Icon } from "@/components/ui/icons";
import type { AdoptedItem, BuildConfig } from "@/core/explore/types";
import {
  AUDIENCE_OPTIONS,
  GENRE_OPTIONS,
  GOLDEN_FINGERS,
  POWER_SYSTEMS,
  STYLE_PREFERENCES,
  STYLE_TAGS,
  WORD_COUNT_PRESETS,
} from "@/core/explore/types";

export type NovelSetupReason = "enter" | "create" | "edit";

export interface NovelSetupConfirmPayload {
  config: BuildConfig;
  worldNote: string;
  /** 若用户新建了主角且还没有对应角色卡，带上简短人设自动建一张主角卡 */
  protagonistBio: string;
  /** 若用户直接选中了已有设定/人物卡作为主角，传回该条目 id */
  selectedProtagonistItemId?: string;
}

interface Props {
  open: boolean;
  reason: NovelSetupReason;
  config: BuildConfig;
  /** 已有/已注入/待确认的设定列表：允许用户直接点选其中某张卡（如林仙儿）为主角 */
  existingItems?: AdoptedItem[];
  generatingAll?: boolean;
  aiConfigured?: boolean | null;
  initialWorldNote?: string;
  onSkip?: () => void;
  onClose: () => void;
  onConfirm: (payload: NovelSetupConfirmPayload) => void;
  /** 第二个默认路径：一键构筑全部设定（脑补完成进待确认区，不直接进入！） */
  onOneClickBuild?: (nextConfig: BuildConfig, worldNote: string, buildHint: string) => void;
}

export function NovelSetupModal({
  open,
  reason,
  config,
  existingItems = [],
  generatingAll = false,
  aiConfigured = true,
  initialWorldNote = "",
  onSkip,
  onClose,
  onConfirm,
  onOneClickBuild,
}: Props) {
  const [draft, setDraft] = useState<BuildConfig>(config);
  const [worldNote, setWorldNote] = useState(initialWorldNote);
  const [protagonistBio, setProtagonistBio] = useState("");
  const [selectedProtagId, setSelectedProtagId] = useState<string | undefined>(undefined);
  const [buildHint, setBuildHint] = useState("");
  const [validationMsg, setValidationMsg] = useState("");
  const [tagSearch, setTagSearch] = useState("");
  const [showTags, setShowTags] = useState(false);

  useEffect(() => {
    if (open) {
      setDraft(config);
      setWorldNote(initialWorldNote);
      setProtagonistBio("");
      setSelectedProtagId(undefined);
      setBuildHint("");
      setValidationMsg("");
      setTagSearch("");
    }
  }, [open, config, initialWorldNote]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  const set = <K extends keyof BuildConfig>(k: K, v: BuildConfig[K]) => {
    setDraft((prev) => ({ ...prev, [k]: v }));
    if (k === "novelName" || k === "protagonistName") setValidationMsg("");
  };

  const toggleTag = (tag: string) => {
    setDraft((prev) => ({
      ...prev,
      styleTags: prev.styleTags.includes(tag)
        ? prev.styleTags.filter((t) => t !== tag)
        : [...prev.styleTags, tag],
    }));
  };

  const filteredTags = useMemo(
    () => STYLE_TAGS.filter((t) => t.includes(tagSearch.trim())),
    [tagSearch],
  );

  // 可直接选为主角的已有卡片（优先角色卡，其次全部已注入/已收下卡）
  const protagonistCandidates = useMemo(() => {
    const chars = existingItems.filter((i) => i.kind === "character");
    const others = existingItems.filter((i) => i.kind !== "character");
    return [...chars, ...others].slice(0, 12);
  }, [existingItems]);

  // 当前填的主角名是否已经有对应角色卡
  const hasMatchingCharCard = useMemo(() => {
    const name = draft.protagonistName.trim();
    if (!name) return false;
    return existingItems.some(
      (i) =>
        i.kind === "character" &&
        (String(i.name || "").trim() === name || String(i.title || "").trim() === name),
    );
  }, [draft.protagonistName, existingItems]);

  if (!open) return null;

  const title =
    reason === "create"
      ? "完成探讨前 · 必须明确书名与主角卡"
      : reason === "edit"
        ? "小说基本设置与主角卡"
        : "开始之前 · 快速设定这本书";
  const subtitle =
    reason === "create"
      ? "要么自己明确主角（可直接点选已注入设定如某角色卡），要么点「一键构筑全部设定」让 AI 补齐到右侧待确认"
      : "选择类型和背景都会直接放进 AI 上下文；游戏模式开局也必须先明确主角卡";

  const handleManualConfirm = () => {
    const pName = draft.protagonistName.trim();
    if (reason === "create" && !pName) {
      setValidationMsg("请先明确主角名字（或点选下方已有卡片为主角）；不想自己写就点旁边「一键构筑全部设定」。");
      return;
    }
    onConfirm({
      config: draft,
      worldNote: worldNote.trim(),
      protagonistBio: protagonistBio.trim(),
      selectedProtagonistItemId: selectedProtagId,
    });
  };

  const handleTriggerBuild = () => {
    if (!onOneClickBuild) return;
    onOneClickBuild(draft, worldNote.trim(), buildHint.trim());
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div
        className="absolute inset-0 bg-[var(--nv-veil)] backdrop-blur-[2px]"
        onClick={onClose}
      />

      <div className="relative flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-[var(--nv-border-2)] bg-[var(--nv-surface-1)] shadow-2xl">
        {/* 头部 */}
        <div className="flex items-center justify-between gap-3 border-b border-[var(--nv-border-2)] px-5 py-3.5 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-[var(--nv-primary)]/30 bg-[var(--nv-primary)]/12">
              <Icon name="book" size={15} className="text-[var(--nv-primary)]" />
            </span>
            <div className="min-w-0">
              <h3 className="text-sm font-semibold text-[var(--nv-text-primary)]">{title}</h3>
              <p className="text-[10.5px] text-[var(--nv-text-muted)]">{subtitle}</p>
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

        {/* 内容区 */}
        <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4 text-xs">
          {/* 校验提示 */}
          {validationMsg && (
            <div className="rounded-xl border border-[var(--nv-warning)]/45 bg-[var(--nv-warning)]/10 px-3 py-2 text-[11px] text-[var(--nv-warning)]">
              {validationMsg}
            </div>
          )}

          {/* 书名 + 主角名 */}
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="novel-setup-name" className="mb-1 block text-[11px] font-medium text-[var(--nv-text-secondary)]">
                小说名字 {reason === "create" && <span className="text-[var(--nv-creative)]">（建议填写）</span>}
              </label>
              <input
                id="novel-setup-name"
                autoFocus
                type="text"
                value={draft.novelName}
                onChange={(e) => set("novelName", e.target.value)}
                placeholder="例：雨夜渡魂人"
                className="w-full rounded-xl border border-[var(--nv-border-2)] bg-[var(--nv-surface-2)] px-3 py-2 text-xs text-[var(--nv-text-primary)] placeholder:text-[var(--nv-text-muted)] focus:border-[var(--nv-primary)]/50 focus:outline-none"
              />
            </div>
            <div>
              <label htmlFor="novel-setup-protagonist" className="mb-1 block text-[11px] font-medium text-[var(--nv-text-secondary)]">
                主角名字 {reason === "create" ? <span className="text-danger">（必选/必填）</span> : "（推荐填写）"}
              </label>
              <input
                id="novel-setup-protagonist"
                type="text"
                value={draft.protagonistName}
                onChange={(e) => {
                  setSelectedProtagId(undefined);
                  set("protagonistName", e.target.value);
                }}
                placeholder="例：阿飞 / 林仙儿，或点选下方已有卡"
                className={`w-full rounded-xl border bg-[var(--nv-surface-2)] px-3 py-2 text-xs text-[var(--nv-text-primary)] placeholder:text-[var(--nv-text-muted)] focus:outline-none ${
                  reason === "create" && !draft.protagonistName.trim()
                    ? "border-[var(--nv-warning)]/60 focus:border-[var(--nv-creative)]"
                    : "border-[var(--nv-border-2)] focus:border-[var(--nv-primary)]/50"
                }`}
              />
            </div>
          </div>

          {/* 从已注入/已收下设定直接选为主角 */}
          {protagonistCandidates.length > 0 && (
            <div className="rounded-xl border border-[var(--nv-border-2)] bg-[var(--nv-surface-2)]/35 p-2.5">
              <div className="mb-1.5 text-[10.5px] text-[var(--nv-text-muted)]">
                也可以直接把已注入 / 已收下的设定设为主角（点一下即可关联主角卡）：
              </div>
              <div className="flex flex-wrap gap-1.5">
                {protagonistCandidates.map((item) => {
                  const pickName = (item.name || item.title).trim();
                  const active = selectedProtagId === item.id || (!!pickName && draft.protagonistName.trim() === pickName);
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        setSelectedProtagId(item.id);
                        set("protagonistName", pickName);
                        if (!protagonistBio.trim()) {
                          setProtagonistBio(item.content.slice(0, 300));
                        }
                      }}
                      className={`rounded-lg border px-2 py-1 text-[10.5px] transition-colors ${
                        active
                          ? "border-[var(--nv-creative)] bg-[var(--nv-creative)]/18 text-[var(--nv-creative)]"
                          : "border-[var(--nv-border-2)] bg-[var(--nv-surface-1)] text-[var(--nv-text-secondary)] hover:border-[var(--nv-creative)]/40"
                      }`}
                    >
                      {item.kind === "character" ? "角色·" : ""}{pickName}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* 主角尚无角色卡时，提供一句话人设直接自动建主角卡 */}
          {draft.protagonistName.trim() && !hasMatchingCharCard && (
            <div>
              <label htmlFor="novel-setup-protag-bio" className="mb-1 block text-[11px] font-medium text-[var(--nv-creative)]">
                「{draft.protagonistName.trim()}」还没有角色卡——简单写一句人设（确认时自动建主角卡）
              </label>
              <textarea
                id="novel-setup-protag-bio"
                value={protagonistBio}
                onChange={(e) => setProtagonistBio(e.target.value)}
                rows={2}
                placeholder="例如：二十出头的落魄剑客，性格执拗极重情义，左手快剑无双却轻信林仙儿，开局身在临江渡寻找她的下落。"
                className="w-full resize-y rounded-xl border border-[var(--nv-creative)]/40 bg-[var(--nv-surface-2)] px-3 py-2 text-xs leading-relaxed text-[var(--nv-text-primary)] placeholder:text-[var(--nv-text-muted)] focus:border-[var(--nv-creative)] focus:outline-none"
              />
            </div>
          )}

          {/* 简单写小说背景 / 世界观 */}
          <div>
            <label htmlFor="novel-setup-world" className="mb-1 block text-[11px] font-medium text-[var(--nv-text-secondary)]">
              小说背景与世界观（选填 · 保存后作为常驻第 2 层注入，LLM 直接知道）
            </label>
            <textarea
              id="novel-setup-world"
              value={worldNote}
              onChange={(e) => setWorldNote(e.target.value)}
              rows={3}
              placeholder="简单几句就行——例如：现代架空，雨水带记忆污染，每晚十二点城市封街，主角靠修旧伞替人摘掉不想记住的事。"
              className="w-full resize-y rounded-xl border border-[var(--nv-border-2)] bg-[var(--nv-surface-2)] px-3 py-2 text-xs leading-relaxed text-[var(--nv-text-primary)] placeholder:text-[var(--nv-text-muted)] focus:border-[var(--nv-creative)]/50 focus:outline-none"
            />
          </div>

          {/* 小说类型 */}
          <div>
            <div className="mb-1.5 text-[11px] font-medium text-[var(--nv-text-secondary)]">小说类型</div>
            <div className="flex flex-wrap gap-1.5">
              {GENRE_OPTIONS.map((g) => {
                const active = draft.genre === g;
                return (
                  <button
                    key={g}
                    type="button"
                    onClick={() => set("genre", g)}
                    className={`rounded-lg border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                      active
                        ? "border-[var(--nv-primary)]/50 bg-[var(--nv-primary)]/18 text-[var(--nv-primary)]"
                        : "border-[var(--nv-border-2)] bg-[var(--nv-surface-2)]/60 text-[var(--nv-text-tertiary)] hover:text-[var(--nv-text-primary)]"
                    }`}
                  >
                    {g}
                  </button>
                );
              })}
            </div>
          </div>

          {/* 受众 + 篇幅 */}
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <div className="mb-1.5 text-[11px] font-medium text-[var(--nv-text-secondary)]">受众定位</div>
              <div className="flex flex-wrap gap-1">
                {AUDIENCE_OPTIONS.map((a) => {
                  const active = draft.audience === a;
                  return (
                    <button
                      key={a}
                      type="button"
                      onClick={() => set("audience", a)}
                      className={`rounded-lg border px-2 py-1 text-[10.5px] transition-colors ${
                        active
                          ? "border-[var(--nv-success)]/50 bg-[var(--nv-success)]/15 text-[var(--nv-success)]"
                          : "border-[var(--nv-border-2)] bg-[var(--nv-surface-2)]/60 text-[var(--nv-text-tertiary)] hover:text-[var(--nv-text-primary)]"
                      }`}
                    >
                      {a}
                    </button>
                  );
                })}
              </div>
            </div>
            <div>
              <div className="mb-1.5 text-[11px] font-medium text-[var(--nv-text-secondary)]">篇幅字数</div>
              <div className="flex flex-wrap gap-1">
                {Object.entries(WORD_COUNT_PRESETS).map(([label, val]) => {
                  const active = draft.wordCount === val;
                  return (
                    <button
                      key={label}
                      type="button"
                      onClick={() => set("wordCount", val)}
                      title={val}
                      className={`rounded-lg border px-2.5 py-1 text-[10.5px] transition-colors ${
                        active
                          ? "border-[var(--nv-warning)]/50 bg-[var(--nv-warning)]/15 text-[var(--nv-warning)]"
                          : "border-[var(--nv-border-2)] bg-[var(--nv-surface-2)]/60 text-[var(--nv-text-tertiary)] hover:text-[var(--nv-text-primary)]"
                      }`}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* 文风偏好 */}
          <div>
            <div className="mb-1.5 text-[11px] font-medium text-[var(--nv-text-secondary)]">文风偏好（可选）</div>
            <div className="flex flex-wrap gap-1">
              {STYLE_PREFERENCES.map((s) => {
                const active = draft.stylePreference === s;
                return (
                  <button
                    key={s}
                    type="button"
                    onClick={() => set("stylePreference", active ? "" : s)}
                    className={`rounded-lg border px-2.5 py-1 text-[10.5px] transition-colors ${
                      active
                        ? "border-[var(--nv-creative)]/50 bg-[var(--nv-creative)]/15 text-[var(--nv-creative)]"
                        : "border-[var(--nv-border-2)] bg-[var(--nv-surface-2)]/60 text-[var(--nv-text-tertiary)] hover:text-[var(--nv-text-primary)]"
                    }`}
                  >
                    {s}
                  </button>
                );
              })}
            </div>
          </div>

          {/* 力量体系 + 金手指 */}
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="novel-setup-power" className="mb-1 block text-[11px] font-medium text-[var(--nv-text-secondary)]">
                力量体系（可选）
              </label>
              <select
                id="novel-setup-power"
                value={draft.powerSystem}
                onChange={(e) => set("powerSystem", e.target.value)}
                className="w-full rounded-xl border border-[var(--nv-border-2)] bg-[var(--nv-surface-2)] px-3 py-2 text-xs text-[var(--nv-text-secondary)] focus:border-[var(--nv-primary)]/40 focus:outline-none"
              >
                <option value="">不指定</option>
                {POWER_SYSTEMS.map((p) => (
                  <option key={p} value={p}>{p}</option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="novel-setup-gf" className="mb-1 block text-[11px] font-medium text-[var(--nv-text-secondary)]">
                金手指类型（可选）
              </label>
              <select
                id="novel-setup-gf"
                value={draft.goldenFinger}
                onChange={(e) => set("goldenFinger", e.target.value)}
                className="w-full rounded-xl border border-[var(--nv-border-2)] bg-[var(--nv-surface-2)] px-3 py-2 text-xs text-[var(--nv-text-secondary)] focus:border-[var(--nv-primary)]/40 focus:outline-none"
              >
                <option value="">不指定</option>
                {GOLDEN_FINGERS.map((g) => (
                  <option key={g} value={g}>{g}</option>
                ))}
              </select>
            </div>
          </div>

          {/* 可折叠流派标签 */}
          <div className="rounded-xl border border-[var(--nv-border-2)] bg-[var(--nv-surface-2)]/35 p-3">
            <button
              type="button"
              onClick={() => setShowTags((v) => !v)}
              className="flex w-full items-center justify-between text-left text-[11px] font-medium text-[var(--nv-text-secondary)]"
            >
              <span>流派标签（可选 · 已选 {draft.styleTags.length}）</span>
              <Icon name="chevronDown" size={13} className={`transition-transform ${showTags ? "rotate-180" : ""}`} />
            </button>
            {draft.styleTags.length > 0 && !showTags && (
              <div className="mt-2 flex flex-wrap gap-1">
                {draft.styleTags.map((t) => (
                  <span key={t} className="rounded-md bg-[var(--nv-creative)]/15 px-2 py-0.5 text-[10px] text-[var(--nv-creative)]">
                    {t}
                  </span>
                ))}
              </div>
            )}
            {showTags && (
              <div className="mt-2 space-y-2">
                <input
                  type="text"
                  value={tagSearch}
                  onChange={(e) => setTagSearch(e.target.value)}
                  placeholder="搜索流派标签…"
                  className="w-full rounded-lg border border-[var(--nv-border-2)] bg-[var(--nv-surface-1)] px-2.5 py-1.5 text-[11px] text-[var(--nv-text-secondary)] placeholder:text-[var(--nv-text-muted)] focus:outline-none"
                />
                <div className="flex max-h-28 flex-wrap gap-1 overflow-y-auto">
                  {filteredTags.map((tag) => {
                    const active = draft.styleTags.includes(tag);
                    return (
                      <button
                        key={tag}
                        type="button"
                        onClick={() => toggleTag(tag)}
                        className={`rounded-md border px-2 py-0.5 text-[10px] transition-colors ${
                          active
                            ? "border-[var(--nv-creative)]/45 bg-[var(--nv-creative)]/18 text-[var(--nv-creative)]"
                            : "border-[var(--nv-border-2)] bg-[var(--nv-surface-1)] text-[var(--nv-text-tertiary)] hover:text-[var(--nv-text-primary)]"
                        }`}
                      >
                        {active ? "✓ " : ""}{tag}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {/* 第二个路径：不想手写就输入提示词，让 AI 一键构筑全部设定进右侧待确认 */}
          {onOneClickBuild && (
            <div className="rounded-xl border border-[var(--nv-creative)]/35 bg-[var(--nv-creative)]/[0.06] p-3 space-y-2">
              <div className="flex items-center gap-1.5 text-[11.5px] font-medium text-[var(--nv-creative)]">
                <Icon name="bot" size={13} />
                懒得自己补？让 AI 一键构筑全部游戏/小说设定（先放右侧等你确认）
              </div>
              <textarea
                value={buildHint}
                onChange={(e) => setBuildHint(e.target.value)}
                rows={2}
                placeholder="可选提示词：例如「基于已注入的限知叙事规则，补齐阿飞、林仙儿完整角色卡和三个核心武林地点，别抢先剧透」"
                aria-label="一键构筑提示词"
                className="w-full resize-y rounded-lg border border-[var(--nv-creative)]/30 bg-[var(--nv-surface-1)] px-2.5 py-1.5 text-[11px] leading-relaxed text-[var(--nv-text-primary)] placeholder:text-[var(--nv-text-muted)] focus:border-[var(--nv-creative)] focus:outline-none"
              />
            </div>
          )}
        </div>

        {/* 底部：清晰二选一（自我设定确认 / 一键构筑进待确认） */}
        <div className="flex flex-wrap items-center gap-2 border-t border-[var(--nv-border-2)] bg-[var(--nv-abyss)]/50 px-5 py-3 shrink-0">
          {reason === "enter" && onSkip ? (
            <button
              type="button"
              onClick={onSkip}
              className="rounded-xl px-3.5 py-2 text-xs font-medium btn-ghost"
            >
              先直接聊
            </button>
          ) : (
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl px-3.5 py-2 text-xs font-medium btn-ghost"
            >
              取消
            </button>
          )}
          <div className="ml-auto flex flex-wrap items-center gap-2">
            {onOneClickBuild && (
              <button
                type="button"
                onClick={handleTriggerBuild}
                disabled={generatingAll || aiConfigured === false}
                className="inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold btn-creative disabled:cursor-not-allowed disabled:opacity-50"
                title="根据当前背景、已注入设定与提示词，一次补齐主角/配角/地点/势力/体系/货币，放入右侧待确认，不直接进入"
              >
                {generatingAll ? <Icon name="loader" size={12} className="animate-spin" /> : <Icon name="sparkles" size={12} />}
                {generatingAll ? "构筑中…" : "一键构筑全部设定"}
              </button>
            )}
            <button
              type="button"
              onClick={handleManualConfirm}
              className="inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold btn-primary"
            >
              <Icon name="check" size={13} />
              {reason === "create"
                ? draft.novelName.trim() ? "确认并创建项目" : "按此设定创建"
                : reason === "edit"
                  ? "保存设置"
                  : "保存并开始探讨"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
