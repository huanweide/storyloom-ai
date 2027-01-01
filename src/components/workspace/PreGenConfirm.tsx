"use client";
import { describeHttpError } from "@/lib/stream-error";

import { useState, useEffect, useRef } from "react";
import { Icon } from "@/components/ui/icons";
import { Modal } from "@/components/ui/Modal";
import { buildOutlineHintChips, type OutlineHintChip } from "@/core/pipeline/outline-hints";

export interface ScheduledCard {
  id: string; name: string; role: string; score: number;
  reasons: string[]; affiliation: string; motivation: string;
  appeared: boolean; background: string; isNew: boolean;
}

/** 提示卡配色（多彩按钮）：同一条 hint 的 tone → 视觉 class */
const TONE_CLASS: Record<OutlineHintChip["tone"], string> = {
  amber: "border-amber-400/60 bg-amber-400/15 text-amber-700 dark:text-amber-300 hover:bg-amber-400/25",
  sky: "border-sky-400/60 bg-sky-400/15 text-sky-700 dark:text-sky-300 hover:bg-sky-400/25",
  violet: "border-violet-400/60 bg-violet-400/15 text-violet-700 dark:text-violet-300 hover:bg-violet-400/25",
  rose: "border-rose-400/60 bg-rose-400/15 text-rose-700 dark:text-rose-300 hover:bg-rose-400/25",
};

// v1.5.0 极简化「生成确认」：去掉复杂角色调度列表/备注/自建 UI，
// 只留「人物（可选）」+ 作者指令 + 章纲 + 确认。onConfirm 签名不变以兼容父组件。
export function PreGenConfirm({
  projectId, nodeId, authorNote, title, onAuthorNoteChange, onConfirm, onCancel, presetCharacterIds,
  storylineId, autoConfirm, autoOutline, targetWordCount,
}: {
  projectId: string; nodeId?: string; authorNote: string; title?: string;
  presetCharacterIds?: string[];
  storylineId?: string;
  /** 已勾选「本次会话直接生成」时由父组件传入，跳过弹窗直接生成（不再打断写手） */
  autoConfirm?: boolean;
  /** 点击「开始写」进入本弹窗：自动先流式起草章纲（2027-01-01） */
  autoOutline?: boolean;
  /** 确认后写正文的目标字数（展示用） */
  targetWordCount?: number;
  onAuthorNoteChange: (v: string) => void;
  onConfirm: (cards: string[], notes: Record<string, string>, newChars: string[], finalAuthorNote: string, storylineId?: string) => void;
  onCancel: () => void;
}) {
  const [loading, setLoading] = useState(true);
  const [cards, setCards] = useState<ScheduledCard[]>([]);
  const [charInput, setCharInput] = useState("");
  const [error, setError] = useState("");
  const [localAuthorNote, setLocalAuthorNote] = useState(authorNote);
  const [skip, setSkip] = useState(false);
  // 章纲：自动流式起草 → 可改 / 可写修改建议再改 → 确认后写正文
  const [outlineText, setOutlineText] = useState("");
  const [outlineLoaded, setOutlineLoaded] = useState(false);
  const [outlineBusy, setOutlineBusy] = useState(false);
  const [outlineErr, setOutlineErr] = useState("");
  const [outlineAdvice, setOutlineAdvice] = useState("");
  const [hints, setHints] = useState<OutlineHintChip[]>(() => buildOutlineHintChips());
  const outlineAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    const ctrl = new AbortController();
    (async () => {
      try {
        const url = nodeId
          ? `/api/generate/pre-write-cards?projectId=${projectId}&nodeId=${nodeId}`
          : `/api/generate/pre-write-cards?projectId=${projectId}`;
        const res = await fetch(url, { signal: ctrl.signal });
        if (!res.ok) { const _f = describeHttpError(res.status, await res.json().catch(() => ({}))); throw new Error(_f.description); }
        const data = await res.json();
        if (data.error) throw new Error(data.error);
        setCards(data.scheduledCards || []);
      } catch (err) {
        if ((err as Error).name === "AbortError") return;
        setError(err instanceof Error ? err.message : "加载失败");
      } finally {
        setLoading(false);
      }
    })();
    return () => ctrl.abort();
  }, []);

  /**
   * 流式起草章纲（SSE）：
   * POST /api/generate/chapter-outline/stream → data: {type:"token"|"done"|"error"}
   * 字到就填进章纲框；结束后 hints（起承转合/线A/线B/章末钩子）更新按钮。
   */
  const runOutlineStream = async (advice?: string) => {
    if (!nodeId) return;
    outlineAbortRef.current?.abort();
    const ctrl = new AbortController();
    outlineAbortRef.current = ctrl;
    setOutlineBusy(true);
    setOutlineErr("");
    setOutlineText("");
    try {
      const res = await fetch("/api/generate/chapter-outline/stream", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          projectId,
          nodeId,
          prompt: advice && advice.trim() ? advice.trim() : undefined,
          authorNote: localAuthorNote || undefined,
        }),
        signal: ctrl.signal,
      });
      if (!res.ok || !res.body) {
        const d = await res.json().catch(() => ({}));
        setOutlineErr((d as { error?: string }).error || "章纲生成失败，请重试");
        return;
      }
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buf = "";
      let acc = "";
      let gotDone = false;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += decoder.decode(value, { stream: true });
        const lines = buf.split("\n");
        buf = lines.pop() || "";
        for (const line of lines) {
          const t = line.trim();
          if (!t.startsWith("data: ")) continue;
          let ev: any;
          try { ev = JSON.parse(t.slice(6)); } catch { continue; }
          if (ev.type === "token" && typeof ev.content === "string") {
            acc += ev.content;
            setOutlineText(acc);
          } else if (ev.type === "done") {
            gotDone = true;
            if (typeof ev.outline === "string") setOutlineText(ev.outline);
            if (Array.isArray(ev.hints) && ev.hints.length) setHints(ev.hints);
            setOutlineLoaded(true);
          } else if (ev.type === "error") {
            setOutlineErr(ev.error || "章纲生成失败，请重试");
          }
        }
      }
      if (!gotDone && !acc.trim()) setOutlineErr((prev) => prev || "章纲生成失败，请重试");
    } catch (e) {
      if ((e as Error).name === "AbortError") return;
      setOutlineErr("章纲生成失败：" + (e instanceof Error ? e.message : "网络错误"));
    } finally {
      setOutlineBusy(false);
    }
  };

  // 点击「开始写」→ 自动先流式起草章纲（不等用户先点按钮）
  const autoStartedRef = useRef(false);
  useEffect(() => {
    if (!nodeId || autoConfirm || !autoOutline || autoStartedRef.current) return;
    autoStartedRef.current = true;
    void runOutlineStream("");
  }, [nodeId, autoConfirm, autoOutline]);

  // 弹窗卸载时中止流式请求
  useEffect(() => () => outlineAbortRef.current?.abort(), []);

  const handleConfirm = async () => {
    // 保存编辑后的章纲（若有），保证正文生成读到最新章纲
    if (nodeId && outlineLoaded && outlineText.trim()) {
      try {
        await fetch(`/api/story/nodes/${nodeId}`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ outline: outlineText }),
        });
      } catch { /* 章纲保存失败不阻断生成 */ }
    }
    const inputChars = charInput.split(/[,，、\n]/).map((s) => s.trim()).filter(Boolean);
    // 人物输入匹配已有卡 → 优先作为出场角色；输入中不存在的名字 → 作为 AI 自建角色
    const matchedIds = cards
      .filter((c) => inputChars.some((n) => c.name.includes(n) || n.includes(c.name)))
      .map((c) => c.id);
    const knownNames = new Set(cards.map((c) => c.name));
    const newChars = inputChars.filter((n) => !knownNames.has(n));
    // 留空则自动调度：默认带全部候选卡
    const confirmedIds = matchedIds.length > 0 ? matchedIds : cards.map((c) => c.id);
    onConfirm(confirmedIds, {}, newChars, localAuthorNote, storylineId);
  };

  // P0-C：本次会话直接生成——父组件传入 autoConfirm 时，卡片加载完即自动确认，
  // 全程不打断写手（勾选状态由父组件在打开前读 localStorage 决定）。
  const confirmRef = useRef<() => void>(() => {});
  confirmRef.current = handleConfirm;
  const autoFiredRef = useRef(false);
  useEffect(() => {
    if (!autoConfirm || autoFiredRef.current || loading || error) return;
    autoFiredRef.current = true;
    confirmRef.current();
  }, [autoConfirm, loading, error]);

  // 本次会话直接生成：不弹确认窗，仅底部轻提示，卡片加载完即自动确认
  if (autoConfirm) {
    return (
      <div className="fixed bottom-5 left-1/2 z-50 -translate-x-1/2 flex items-center gap-2 rounded-full border border-[var(--nv-border-2)] bg-[var(--nv-surface-1)] px-4 py-2 text-xs text-[var(--nv-text-secondary)] shadow-lg">
        <div className="h-3 w-3 animate-spin rounded-full border-2 border-[var(--nv-primary)]/30 border-t-[var(--nv-primary)]" />
        正在直接生成…
      </div>
    );
  }

  return (
    <Modal open onClose={onCancel} bare panelClassName="w-full max-w-2xl" labelledBy="pregen-confirm-title">
      <div className="p-5">
        <div className="flex items-center justify-between mb-4">
          <h2 id="pregen-confirm-title" className="flex items-center gap-2 text-lg font-semibold text-[var(--nv-text-primary)]">
            <Icon name="clipboard" size={18} className="text-[var(--nv-primary)]" /> {title || "生成确认"}
          </h2>
          <button onClick={onCancel} className="text-[var(--nv-text-tertiary)] hover:text-[var(--nv-text-primary)]">
            <Icon name="x" size={18} />
          </button>
        </div>
        {loading && <div className="py-8 text-center text-xs text-[var(--nv-text-tertiary)]">读取角色中...</div>}
        {error && <div className="p-3 rounded-lg bg-[var(--nv-danger-soft)] text-xs text-[var(--nv-danger)]">{error}</div>}
        {!loading && !error && (
          <div className="space-y-4">
            <div>
              <label htmlFor="pregen-characters" className="flex items-center gap-1 text-xs text-[var(--nv-text-secondary)] mb-1 block">
                <Icon name="user" size={12} /> 人物（可选，期望本章出场，逗号分隔）
              </label>
              <input
                id="pregen-characters"
                value={charInput}
                onChange={(e) => setCharInput(e.target.value)}
                placeholder="例如：huanweide、欧阳佩（留空则自动调度）"
                className="input-glass w-full rounded-lg px-3 py-2 text-xs"
              />
              <p className="text-[10px] text-[var(--nv-text-tertiary)] mt-1">
                输入的名字优先作为出场角色；没输入则交给 AI 自动调度已有角色卡。
              </p>
            </div>
            <div>
              <label htmlFor="pregen-author-note" className="flex items-center gap-1 text-xs text-[var(--nv-text-secondary)] mb-1 block">
                <Icon name="file" size={12} /> 作者指令（本章权重，与大纲等同）
              </label>
              <textarea
                id="pregen-author-note"
                value={localAuthorNote}
                onChange={(e) => { setLocalAuthorNote(e.target.value); onAuthorNoteChange(e.target.value); }}
                placeholder="本章基调、特殊情节约束、写作要求..."
                className="input-glass w-full rounded-lg px-3 py-2 text-xs resize-none"
                rows={2}
              />
            </div>
            {nodeId && (
              <div className="rounded-2xl border border-[var(--nv-primary)]/30 bg-gradient-to-br from-[var(--nv-primary-soft)] via-[var(--nv-surface-2)]/60 to-[var(--nv-surface-1)] p-3 shadow-sm">
                <div className="flex items-center justify-between mb-2 gap-2">
                  <label htmlFor="pregen-chapter-outline" className="flex items-center gap-1.5 text-sm font-medium text-[var(--nv-text-primary)]">
                    <Icon name="book" size={14} className="text-[var(--nv-primary)]" /> 章纲 · 起承转合流式起草
                    {outlineBusy && (
                      <span className="ml-1 text-[10px] font-normal text-[var(--nv-primary)] flex items-center gap-1">
                        <Icon name="loader" size={10} className="animate-spin" /> 流式填写中…
                      </span>
                    )}
                    {outlineLoaded && !outlineBusy && (
                      <span className="ml-1 text-[10px] font-normal text-[var(--nv-success)] flex items-center gap-1">
                        <Icon name="check" size={10} /> 已起草，可改可确认
                      </span>
                    )}
                  </label>
                  <div className="flex items-center gap-1.5">
                    <button
                      onClick={() => runOutlineStream(outlineAdvice)}
                      disabled={outlineBusy}
                      className="text-[11px] px-2.5 py-1 rounded-lg border border-[var(--nv-primary)]/40 bg-[var(--nv-surface-1)] text-[var(--nv-primary)] hover:bg-[var(--nv-primary)]/10 disabled:opacity-50 flex items-center gap-1"
                      title="按当前作者指令与修改建议重新流式起草章纲">
                      <Icon name={outlineBusy ? "loader" : "refresh"} size={10} className={outlineBusy ? "animate-spin" : ""} />
                      {outlineBusy ? "起草中…" : outlineLoaded ? "再改一版" : "起草章纲"}
                    </button>
                  </div>
                </div>
                {/* 多彩提示按钮：起承转合 / 线A / 线B / 章末钩子（与提示词同源） */}
                <div className="flex flex-wrap items-center gap-1.5 mb-2">
                  {hints.map((h) => (
                    <button
                      key={h.key}
                      type="button"
                      title={h.hint}
                      onClick={() => setOutlineAdvice((v) => (v ? `${v}\n${h.hint}` : h.hint))}
                      className={`text-[10px] px-2 py-0.5 rounded-full border transition-colors ${TONE_CLASS[h.tone] || TONE_CLASS.amber}`}
                    >
                      {h.label}
                    </button>
                  ))}
                  <span className="text-[10px] text-[var(--nv-text-tertiary)] ml-1">点提示可写入修改建议</span>
                </div>
                {outlineErr && <p className="text-[10px] text-[var(--nv-danger)] mb-1">{outlineErr}</p>}
                <textarea
                  id="pregen-chapter-outline"
                  value={outlineText}
                  onChange={(e) => { setOutlineText(e.target.value); setOutlineLoaded(true); }}
                  rows={9}
                  placeholder="章纲正在起草——会边生成边填进来…"
                  className="input-glass w-full rounded-xl px-3 py-2.5 text-xs resize-y leading-relaxed font-[inherit]"
                />
                <div className="mt-2 flex items-center gap-2">
                  <input
                    value={outlineAdvice}
                    onChange={(e) => setOutlineAdvice(e.target.value)}
                    placeholder="修改建议（例如：把冲突提前 / 章末钩子再狠一点）…"
                    className="input-glass flex-1 min-w-0 rounded-lg px-3 py-1.5 text-xs"
                    aria-label="章纲修改建议"
                  />
                  <button
                    onClick={() => runOutlineStream(outlineAdvice)}
                    disabled={outlineBusy || !outlineAdvice.trim()}
                    className="text-[11px] px-3 py-1.5 rounded-lg border border-[var(--nv-border-2)] text-[var(--nv-text-secondary)] hover:text-[var(--nv-text-primary)] disabled:opacity-40"
                  >
                    按建议再改
                  </button>
                </div>
                <p className="text-[10px] text-[var(--nv-text-tertiary)] mt-1.5 leading-relaxed">
                  起草完可直接在框里改字；不满意就写一句修改建议再起草。确认后按此章纲与目标字数（{targetWordCount ?? 3000} 字）写正文。
                </p>
              </div>
            )}
            <div className="flex items-center justify-between pt-1">
              <label className="flex items-center gap-1.5 text-[10px] text-[var(--nv-text-tertiary)] cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={skip}
                  onChange={(e) => {
                    const v = e.target.checked;
                    setSkip(v);
                    try {
                      if (v) window.localStorage.setItem(`pregen-skip-${projectId}`, "1");
                      else window.localStorage.removeItem(`pregen-skip-${projectId}`);
                    } catch {
                      /* 隐私模式下静默降级 */
                    }
                  }}
                />
                本次会话直接生成（不再询问）
              </label>
              <div className="flex items-center gap-2">
                <button onClick={onCancel} className="px-4 py-1.5 text-xs rounded-lg border border-[var(--nv-border-2)] text-[var(--nv-text-secondary)] hover:text-[var(--nv-text-primary)]">取消</button>
                <button onClick={handleConfirm} disabled={outlineBusy || (!!autoOutline && !outlineText.trim())} className="btn-primary px-4 py-1.5 text-xs rounded-lg font-medium disabled:opacity-50">
                  <Icon name="check" size={13} /> 确认章纲 · 写正文
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}
