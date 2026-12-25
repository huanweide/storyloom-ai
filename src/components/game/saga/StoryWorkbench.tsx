"use client";

/**
 * 游戏本 · 故事线工作台（2026-12-25 深度全自动 + 完全自定义版）
 *
 * 三大核心作用：
 *   1. 「总结这本书到底发生了什么」：顶部/总览页展示 AI 自动维护的 storyOverview（全书梗概、此刻局势、核心议题）。
 *   2. 「AI 自动生成 & 深度丰满」：打开工作台发现空表或缺少全书总览时**自动在后台触发深度梳理**（不用玩家点），
 *      并显示实时耗时进度；每条线支持「AI 自动丰满 / 针对性附加提示词修改」。
 *   3. 「完全自定义」：新建支持手写标题、类型/明暗、简述、核心矛盾与期望方向；已有线支持直改与折叠微调。
 */

import { useEffect, useMemo, useRef, useState } from "react";
import { Modal } from "@/components/ui/Modal";
import { Icon } from "@/components/ui/icons";
import {
  EVENT_KIND_LABEL,
  HORIZON_LABEL,
  LINE_PRIORITY_LABEL,
  LINE_STAGE_LABEL,
  LINE_STATUS_LABEL,
  LINE_TYPE_LABEL,
  type SagaLineArcStage,
  type SagaLineEvent,
  type SagaLinePriority,
  type SagaStoryline,
} from "@/core/game/narrative/types";
import { sortLinesForWorkbench } from "@/core/game/narrative/grow";
import {
  CAUSAL_STATUS_LABEL,
  collectCausalItems,
  isOpenCausal,
  type CausalItem,
} from "@/core/game/narrative/causal-view";
import { Empty, LineRow, Sect, useLedger } from "./NarrativePanels";
import { WorldHistoryPanel } from "./WorldHistoryPanel";

type ExternalTab = "overview" | "line" | "elements" | "timeline" | "history" | "clues" | "causal";
type ViewTab = "overview" | "line" | "causal" | "history";

interface Props {
  sagaId: string;
  /** 当前正在玩的会话（「找相关 NPC 询问」要经原 world/chat 真问那个 NPC） */
  sessionId?: string;
  open: boolean;
  onClose: () => void;
  refreshKey?: number;
  initialTab?: ExternalTab;
  onPursueLine?: (line: SagaStoryline) => void;
  onDraftAction?: (text: string) => void;
  pursueDisabled?: boolean;
}

const VIEW_TABS: Array<[ViewTab, string]> = [
  ["overview", "全书总览"],
  ["line", "故事线"],
  ["causal", "因果与伏笔"],
  ["history", "编年史"],
];

function toViewTab(t?: ExternalTab): ViewTab {
  if (t === "causal") return "causal";
  if (t === "history") return "history";
  if (t === "line" || t === "elements" || t === "timeline" || t === "clues") return "line";
  return "overview";
}

const ELEMENT_LABELS: Record<string, string> = {
  origin: "起因", process: "经过", result: "结果",
  desire: "欲望", obstacle: "阻碍", action: "行动", twist: "意外", turn: "转折", ending: "结局",
};

export function StoryWorkbench({
  sagaId,
  sessionId,
  open,
  onClose,
  refreshKey,
  initialTab,
  onPursueLine,
  onDraftAction,
  pursueDisabled,
}: Props) {
  const { data, loading, error, patch } = useLedger(sagaId, refreshKey);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [tab, setTab] = useState<ViewTab>(toViewTab(initialTab));
  const [busy, setBusy] = useState<string | null>(null);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [err, setErr] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // 防止同一次打开重复自动触发
  const autoTriggeredRef = useRef<string | null>(null);

  // 完全自定义新建
  const [customOpen, setCustomOpen] = useState(false);
  const [newTitle, setNewTitle] = useState("");
  const [newType, setNewType] = useState<"side" | "main" | "hidden">("side");
  const [newDesc, setNewDesc] = useState("");
  const [newHook, setNewHook] = useState("");
  const [newEnding, setNewEnding] = useState("");

  // 重新梳理全书（附加提示词可选）
  const [orchOpen, setOrchOpen] = useState(false);
  const [orchBrief, setOrchBrief] = useState("");

  // 针对单条线的 AI 丰满 / 修改（可留空直接深度丰满，也可附加提示词）
  const [reviseInput, setReviseInput] = useState("");

  // 下方「找相关 NPC 询问」：按线记问答；真走 world/chat，不捏答案
  const [askWho, setAskWho] = useState("");
  const [askQ, setAskQ] = useState("");
  const [askBusy, setAskBusy] = useState(false);
  const [askLogs, setAskLogs] = useState<Record<string, Array<{ who: string; q: string; a: string }>>>({});

  // 线内直改标题与线索
  const [renaming, setRenaming] = useState(false);
  const [titleDraft, setTitleDraft] = useState("");
  const [clueInput, setClueInput] = useState("");

  // 手动编辑字段（折叠区）
  const [descDraft, setDescDraft] = useState("");
  const [hookDraft, setHookDraft] = useState("");
  const [endingDraft, setEndingDraft] = useState("");
  const [mergeTargetId, setMergeTargetId] = useState("");
  const [doneOpen, setDoneOpen] = useState(false);

  // 因果页
  const [seedSubject, setSeedSubject] = useState("");
  const [seedDesc, setSeedDesc] = useState("");
  const [causalDoneOpen, setCausalDoneOpen] = useState(false);

  // 实时秒表：LLM 深度总结可能需 20–45s，让玩家清楚知道正在运转而非卡死
  useEffect(() => {
    if (!busy) {
      setElapsedSec(0);
      return;
    }
    const start = Date.now();
    const timer = window.setInterval(() => {
      setElapsedSec(Math.floor((Date.now() - start) / 1000));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [busy]);

  const act = async (body: Record<string, unknown>, key: string): Promise<Record<string, unknown> | null> => {
    setBusy(key);
    setErr(null);
    try {
      const r = await patch(body);
      return (r || { ok: true }) as Record<string, unknown>;
    } catch (e: unknown) {
      setErr(e instanceof Error ? e.message : "操作失败");
      return null;
    } finally {
      setBusy(null);
    }
  };

  const ledger = data?.ledger;
  const storylines = ledger?.storylines || [];
  const overview = ledger?.storyOverview;
  const contentChapterCount = data?.contentChapterCount ?? 0;

  const openLines = useMemo(() => storylines.filter((s) => s.visibility !== "hidden"), [storylines]);
  const hiddenLines = useMemo(() => storylines.filter((s) => s.visibility === "hidden"), [storylines]);
  const sortedOpen = useMemo(() => sortLinesForWorkbench(openLines), [openLines]);
  const activeOpen = sortedOpen.filter((s) => s.status === "active" && s.priority !== "dormant");
  const dormantOpen = sortedOpen.filter((s) => s.status === "active" && s.priority === "dormant");
  const doneOpenLines = sortedOpen.filter((s) => s.status !== "active");
  const mains = activeOpen.filter((s) => s.type === "main");
  const sides = activeOpen.filter((s) => s.type === "side");
  const hiddenActive = hiddenLines.filter((s) => s.status === "active" && s.priority !== "dormant");
  const hiddenDone = hiddenLines.filter((s) => s.status !== "active" || s.priority === "dormant");

  const openCommitByLine = useMemo(() => {
    const m = new Map<string, number>();
    for (const c of ledger?.commitments || []) {
      if (!c.lineId || c.status === "fulfilled" || c.status === "voided") continue;
      m.set(c.lineId, (m.get(c.lineId) || 0) + 1);
    }
    return m;
  }, [ledger?.commitments]);

  const commitById = useMemo(
    () => new Map((ledger?.commitments || []).map((c) => [c.id, c])),
    [ledger?.commitments],
  );

  const selected = storylines.find((s) => s.id === selectedId) || null;
  const askCandidates = selected?.cast?.filter(Boolean) || [];
  const askWhoNow = askCandidates.includes(askWho) ? askWho : "";
  const askLogForSelected = selected ? askLogs[selected.id] || [] : [];

  const handleAskNpc = async () => {
    if (!sessionId || !selected || !askWhoNow || !askQ.trim() || askBusy) return;
    const lid = selected.id;
    const who = askWhoNow;
    const q = askQ.trim();
    setAskBusy(true);
    let answer = "";
    let sysNote = "";
    try {
      const res = await fetch("/api/game/world/chat", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ sessionId, with: who, text: q }),
      });
      const ct = res.headers.get("content-type") || "";
      if (!res.ok || !ct.includes("text/event-stream") || !res.body) {
        const j = await res.json().catch(() => ({}));
        answer = String((j as any)?.error || (j as any)?.message || `没问成（${res.status}）`);
      } else {
        const reader = res.body.getReader();
        const dec = new TextDecoder();
        let buf = "";
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          buf += dec.decode(value, { stream: true });
          let cut = buf.indexOf("\n\n");
          while (cut >= 0) {
            const chunk = buf.slice(0, cut);
            buf = buf.slice(cut + 2);
            for (const line of chunk.split("\n")) {
              if (!line.startsWith("data:")) continue;
              let ev: any;
              try {
                ev = JSON.parse(line.slice(5).trim());
              } catch {
                continue;
              }
              if (ev?.type === "token" && ev.content) answer += String(ev.content);
              else if (ev?.type === "silent") {
                if (!answer.trim()) answer = `${ev.from || who}没有接话：${ev.reason || "此刻不方便"}。`;
              } else if (ev?.type === "warn" && ev.content) sysNote += String(ev.content);
              else if (ev?.type === "letter") {
                if (!answer.trim()) answer = String(ev.notice || "信已寄出。");
              }
            }
            cut = buf.indexOf("\n\n");
          }
        }
        if (!answer.trim()) answer = sysNote.trim() || `${who}只是看了你一眼，没有接话。`;
      }
    } catch (e: any) {
      answer = `没问成：${String(e?.message || e).slice(0, 80)}`;
    }
    setAskLogs((prev) => ({ ...prev, [lid]: [...(prev[lid] || []), { who, q, a: answer }] }));
    setAskQ("");
    setAskBusy(false);
  };

  const runOrchestrate = async (briefText?: string, isAuto = false) => {
    setNotice(null);
    const r = await act({
      action: "autoOrchestrate",
      ...(briefText?.trim() ? { brief: briefText.trim() } : {}),
    }, "orchestrate");
    if (r) {
      setOrchBrief("");
      setOrchOpen(false);
      const summary = typeof r.summary === "string" ? r.summary : "";
      const stats: string[] = [];
      if (r.overviewUpdated) stats.push("已更新全书总览");
      if (Number(r.createdCount) > 0) stats.push(`新开 ${r.createdCount} 条线`);
      if (Number(r.updatedCount) > 0) stats.push(`更新 ${r.updatedCount} 条线`);
      if (Number(r.linkedCommitments) > 0) stats.push(`归拢伏笔 ${r.linkedCommitments} 条`);
      if (Number(r.linkedHistory) > 0) stats.push(`归拢大事 ${r.linkedHistory} 条`);
      setNotice(
        `${isAuto ? "已自动完成梳理：" : ""}${[summary, stats.length ? `（${stats.join("，")}）` : ""].filter(Boolean).join(" ") || "梳理完成"}`,
      );
    }
  };

  // 全自动入口：打开工作台发现「已有章节内容」且（故事线为空 / 缺全书总览）时，自动在后台运行一次，无需玩家手动点
  useEffect(() => {
    if (!open || loading || error || !data || busy !== null) return;
    const key = `${sagaId}:${contentChapterCount}`;
    if (autoTriggeredRef.current === key) return;
    const hasContent = contentChapterCount > 0 || (ledger?.commitments?.length || 0) > 0;
    const overviewStale = !overview || !overview.currentSituation || (contentChapterCount > 0 && (overview.coveredChapterCount || 0) < contentChapterCount - 1);
    const needsAuto = hasContent && (storylines.length === 0 || overviewStale);
    if (!needsAuto) return;
    autoTriggeredRef.current = key;
    void runOrchestrate("", true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, loading, error, data, sagaId, contentChapterCount, storylines.length, overview]);

  useEffect(() => {
    if (open && initialTab) setTab(toViewTab(initialTab));
    if (!open) {
      setSelectedId(null);
      setErr(null);
      setNotice(null);
      setOrchOpen(false);
      setCustomOpen(false);
      autoTriggeredRef.current = null;
    }
  }, [open, initialTab]);

  useEffect(() => {
    setTitleDraft(selected?.title || "");
    setDescDraft(selected?.description || "");
    setHookDraft(selected?.hook || "");
    setEndingDraft(selected?.targetEnding || "");
    setRenaming(false);
    setMergeTargetId("");
    setReviseInput("");
  }, [selected?.id, selected?.title, selected?.description, selected?.hook, selected?.targetEnding]);

  const causalItems = useMemo(
    () => collectCausalItems(ledger?.commitments, data?.causality as any, storylines),
    [ledger?.commitments, data?.causality, storylines],
  );
  const causalOpen = causalItems.filter(isOpenCausal);
  const causalDone = causalItems.filter((i) => !isOpenCausal(i));
  const causalHere = selected ? causalOpen.filter((i) => i.lineId === selected.id) : [];
  const causalUnlined = causalOpen.filter((i) => !i.lineId);
  const causalElsewhere = causalOpen.filter((i) => i.lineId && i.lineId !== selected?.id);

  const timeline: SagaLineEvent[] = selected
    ? selected.events.filter((e) => e.kind !== "CLUE").sort((a, b) => a.position - b.position)
    : [];
  const clues = selected ? selected.events.filter((e) => e.kind === "CLUE") : [];
  const elementKeys = selected?.type === "main"
    ? ["origin", "process", "result"]
    : ["desire", "obstacle", "action", "result", "twist", "turn", "ending"];

  const handleCreateCustomLine = async () => {
    const t = newTitle.trim();
    if (!t) return;
    setNotice(null);
    const r = await act({
      action: "createLine",
      title: t,
      type: newType === "main" ? "main" : "side",
      visibility: newType === "hidden" ? "hidden" : "open",
      ...(newDesc.trim() ? { description: newDesc.trim() } : {}),
      ...(newHook.trim() ? { hook: newHook.trim() } : {}),
      ...(newEnding.trim() ? { targetEnding: newEnding.trim() } : {}),
    }, "newLine");
    if (r) {
      setNewTitle("");
      setNewDesc("");
      setNewHook("");
      setNewEnding("");
      setCustomOpen(false);
      if (typeof r.createdId === "string") setSelectedId(r.createdId);
      setNotice(`已新建「${t}」；可随时附加提示词让 AI 帮你深度丰满`);
      setTab("line");
    }
  };

  const handleRevise = async (forceEnrich = false) => {
    if (!selected) return;
    const instruction = forceEnrich ? "" : reviseInput.trim();
    setNotice(null);
    const r = await act({
      action: "reviseLine",
      lineId: selected.id,
      instruction,
    }, "revise");
    if (r) {
      setReviseInput("");
      const extras: string[] = [];
      if (Number(r.addedEventCount) > 0) extras.push(`补全 ${r.addedEventCount} 个历史节点`);
      if (Number(r.linkedCommitments) > 0) extras.push(`归拢 ${r.linkedCommitments} 条伏笔`);
      if (Number(r.linkedHistory) > 0) extras.push(`归拢 ${r.linkedHistory} 条大事`);
      setNotice(
        `${typeof r.summary === "string" && r.summary ? r.summary : "已更新"}${extras.length ? `（${extras.join("，")}）` : ""}`,
      );
    }
  };

  const addSeed = async () => {
    const subject = seedSubject.trim();
    const description = seedDesc.trim();
    if (!subject || description.length < 2) {
      setErr("请填写涉及对象和事由");
      return;
    }
    setNotice(null);
    const r = await act({
      action: "addSeed",
      subject,
      description,
      ...(selected ? { lineId: selected.id } : {}),
    }, "seed");
    if (r) {
      setSeedSubject("");
      setSeedDesc("");
      setNotice(selected ? `已记录，归入「${selected.title}」` : "已记录，暂未归线");
    }
  };

  const causalRow = (it: CausalItem, actions: boolean) => {
    const commitObj = it.commitmentId ? commitById.get(it.commitmentId) : undefined;
    const isLong = commitObj?.horizon === "long";
    return (
      <div className="nv-causal-row" key={it.id}>
        <p className="nv-causal-top">
          <em className={`nv-causal-st ${it.status}`}>{CAUSAL_STATUS_LABEL[it.status]}</em>
          {commitObj?.horizon && (
            <span className="nv-causal-by" style={isLong ? { background: "#7b2d26", color: "#fff5ee" } : undefined}>
              {HORIZON_LABEL[commitObj.horizon]}
            </span>
          )}
          <span className="nv-causal-sub">关于「{it.subject}」</span>
          {it.lineTitle && it.lineTitle !== it.subject && it.lineId !== selected?.id && (
            <span className="nv-causal-line">{it.lineTitle}</span>
          )}
        </p>
        <p className="nv-causal-desc">{it.description}</p>
        {actions && (
          <div className="nv-seed-acts">
            {commitObj && (
              <>
                <button
                  disabled={busy !== null}
                  onClick={() => void act({ action: "setCommitmentHorizon", id: commitObj.id, horizon: isLong ? "arc" : "long" }, `hz-${commitObj.id}`)}
                >
                  {isLong ? "改为本卷" : "标为远期"}
                </button>
                <button
                  disabled={busy !== null}
                  onClick={() => {
                    void act({ action: "echoCommitment", id: commitObj.id }, `echo-${commitObj.id}`);
                    if (onDraftAction) {
                      onDraftAction(`（顺势呼应伏笔：${it.description.slice(0, 48)}）`);
                      onClose();
                    }
                  }}
                >
                  呼应
                </button>
              </>
            )}
            {it.hasSeed && !it.lineId && (
              <button
                disabled={busy !== null}
                onClick={async () => {
                  const r = await act({ action: "seedToLine", id: it.id, title: it.subject }, `line-${it.id}`);
                  if (r && typeof r.lineId === "string") { setSelectedId(r.lineId); setTab("line"); }
                }}
              >
                转为故事线
              </button>
            )}
            {it.hasSeed && !it.lineId && selected && (
              <button
                disabled={busy !== null}
                onClick={() => void act({ action: "linkSeedToLine", id: it.id, lineId: selected.id }, `link-${it.id}`)}
              >
                归入本线
              </button>
            )}
            <button
              disabled={busy !== null}
              onClick={() => {
                if (it.hasSeed) void act({ action: "closeSeed", id: it.id }, `close-${it.id}`);
                else void act({ action: "setCommitment", id: it.id, status: "fulfilled", reason: "玩家手动标已了" }, `close-${it.id}`);
              }}
            >
              标为已了
            </button>
          </div>
        )}
      </div>
    );
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      bare
      labelledBy="game-wb-title"
      panelClassName="nv-wb w-full max-w-[min(1140px,96vw)] h-[90vh] flex flex-col overflow-hidden"
    >
      {/* 头部 */}
      <div className="nv-wb-head">
        <h2 id="game-wb-title" className="nv-wb-title">
          <Icon name="bookmarked" size={17} /> 故事线工作台
        </h2>
        <div className="nv-wb-head-acts">
          <button
            className="nv-wb-gen"
            disabled={busy !== null}
            onClick={() => setOrchOpen((v) => !v)}
          >
            {busy === "orchestrate" ? (
              <>
                <Icon name="loader" size={13} className="animate-spin" /> 梳理中 {elapsedSec}s
              </>
            ) : (
              <>
                <Icon name="bot" size={13} /> AI 重新梳理全书
              </>
            )}
          </button>
          <button className="nv-wb-x" onClick={onClose} aria-label="关闭" title="关闭">
            <Icon name="x" size={15} />
          </button>
        </div>
      </div>

      {/* 醒目的后台运行进度条（不再让用户点完以为没反应） */}
      {(busy === "orchestrate" || busy === "revise") && (
        <div
          role="status"
          style={{
            display: "flex",
            gap: 8,
            alignItems: "center",
            padding: "9px 18px",
            borderBottom: "1px solid #d5b48c",
            background: "#f9edd9",
            color: "#6b3b17",
            fontSize: 13,
          }}
        >
          <Icon name="loader" size={14} className="animate-spin" />
          <span>
            {busy === "orchestrate"
              ? `AI 正在通读全部章节、总结全书故事并编排故事线与伏笔归属…（已用 ${elapsedSec} 秒，通常 15–45 秒）`
              : `AI 正在结合全书内容丰满/修改当前故事线…（已用 ${elapsedSec} 秒）`}
          </span>
        </div>
      )}

      {/* 附加提示词重梳理栏 */}
      {orchOpen && (
        <div
          style={{
            display: "flex",
            gap: 8,
            alignItems: "center",
            padding: "10px 18px",
            borderBottom: "1px solid var(--zm-rule)",
            background: "rgba(155, 58, 44, 0.05)",
          }}
        >
          <input
            className="nv-input"
            style={{ flex: 1 }}
            value={orchBrief}
            onChange={(e) => setOrchBrief(e.target.value)}
            placeholder="可选附加提示词：想重点梳理什么方向、补充哪种暗线或人物脉络（留空直接按全书自动整理）"
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.nativeEvent.isComposing && busy === null) {
                e.preventDefault();
                void runOrchestrate(orchBrief, false);
              }
            }}
          />
          <button className="nv-wb-gen" disabled={busy !== null} onClick={() => void runOrchestrate(orchBrief, false)}>
            开始梳理
          </button>
          <button className="nv-wb-mini" onClick={() => setOrchOpen(false)}>收起</button>
        </div>
      )}

      {loading ? (
        <div className="nv-wb-empty">正在读取故事线…</div>
      ) : error ? (
        <div className="nv-wb-empty">{error}</div>
      ) : (
        <div className="nv-wb-body">
          {/* 左栏：总览入口 + 故事线列表 + 完全自定义新建 */}
          <aside className="nv-wb-left">
            <button
              type="button"
              className={`nv-line-row${tab === "overview" ? " on" : ""}`}
              style={{ marginBottom: 8, fontWeight: 600 }}
              onClick={() => { setTab("overview"); }}
            >
              <span className="nv-line-type">总览</span>
              <span className="nv-line-title">这本书发生了什么</span>
              <span className="nv-line-status">{storylines.length} 线</span>
            </button>

            {storylines.length === 0 ? (
              <div className="nv-wb-zero">
                <span className="nv-wb-zero-ico"><Icon name="bookmarked" size={22} /></span>
                <p className="nv-wb-zero-t">还没有故事线</p>
                <p className="nv-wb-zero-d">
                  {busy === "orchestrate"
                    ? "正在为你自动总结全书并生成多条故事线…"
                    : "可由 AI 自动梳理全书，也可以点击下方完全自定义新建一条。"}
                </p>
                {busy !== "orchestrate" && (
                  <button
                    className="nv-wb-zero-btn"
                    disabled={busy !== null}
                    onClick={() => void runOrchestrate("", false)}
                  >
                    AI 立即梳理全书
                  </button>
                )}
              </div>
            ) : (
              <div className="nv-wb-tree">
                {mains.length > 0 && (
                  <>
                    <p className="nv-wb-group">主线</p>
                    {mains.map((m) => (
                      <LineRow
                        key={m.id}
                        line={m}
                        selected={tab === "line" && selectedId === m.id}
                        openCommitCount={openCommitByLine.get(m.id)}
                        onPick={() => { setSelectedId(m.id); setTab("line"); }}
                      />
                    ))}
                  </>
                )}
                {sides.length > 0 && (
                  <>
                    <p className="nv-wb-group">并行线</p>
                    {sides.map((s) => (
                      <LineRow
                        key={s.id}
                        line={s}
                        selected={tab === "line" && selectedId === s.id}
                        openCommitCount={openCommitByLine.get(s.id)}
                        onPick={() => { setSelectedId(s.id); setTab("line"); }}
                      />
                    ))}
                  </>
                )}
                {data?.canSeeHidden && hiddenActive.length > 0 && (
                  <>
                    <p className="nv-wb-group">暗线 · 仅上帝视角可见</p>
                    {hiddenActive.map((s) => (
                      <LineRow
                        key={s.id}
                        line={s}
                        selected={tab === "line" && selectedId === s.id}
                        openCommitCount={openCommitByLine.get(s.id)}
                        onPick={() => { setSelectedId(s.id); setTab("line"); }}
                      />
                    ))}
                  </>
                )}
                {dormantOpen.length + doneOpenLines.length + (data?.canSeeHidden ? hiddenDone.length : 0) > 0 && (
                  <>
                    <button className="nv-wb-done" onClick={() => setDoneOpen((x) => !x)}>
                      {doneOpen
                        ? "收起已完结 / 休眠"
                        : `已完结 / 休眠 ${dormantOpen.length + doneOpenLines.length + (data?.canSeeHidden ? hiddenDone.length : 0)} 条`}
                    </button>
                    {doneOpen &&
                      [...dormantOpen, ...doneOpenLines, ...(data?.canSeeHidden ? hiddenDone : [])].map((s) => (
                        <LineRow
                          key={s.id}
                          line={s}
                          selected={tab === "line" && selectedId === s.id}
                          openCommitCount={openCommitByLine.get(s.id)}
                          onPick={() => { setSelectedId(s.id); setTab("line"); }}
                        />
                      ))}
                  </>
                )}
              </div>
            )}

            {/* 完全自定义新建 */}
            <div className="nv-wb-newline" style={{ display: "flex", flexDirection: "column", gap: 6, marginTop: 10 }}>
              <div style={{ display: "flex", gap: 4, alignItems: "center" }}>
                {([["main", "主线"], ["side", "旁线"], ["hidden", "暗线"]] as const).map(([k, lbl]) => (
                  <button
                    key={k}
                    type="button"
                    className="nv-wb-mini"
                    style={newType === k ? { background: k === "main" ? "#8c3326" : "#5e4a34", color: "#fff5ee" } : undefined}
                    onClick={() => setNewType(k)}
                  >
                    {lbl}
                  </button>
                ))}
                <button
                  type="button"
                  className="nv-wb-mini"
                  style={{ marginLeft: "auto" }}
                  onClick={() => setCustomOpen((v) => !v)}
                >
                  {customOpen ? "收起" : "详细写"}
                </button>
              </div>
              <div style={{ display: "flex", gap: 4 }}>
                <input
                  className="nv-input"
                  style={{ flex: 1 }}
                  value={newTitle}
                  placeholder="新建故事线名称"
                  onChange={(e) => setNewTitle(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.nativeEvent.isComposing && newTitle.trim()) {
                      e.preventDefault();
                      void handleCreateCustomLine();
                    }
                  }}
                />
                <button
                  type="button"
                  className="nv-wb-mini"
                  disabled={busy !== null || !newTitle.trim()}
                  onClick={() => void handleCreateCustomLine()}
                >
                  新建
                </button>
              </div>
              {customOpen && (
                <div style={{ display: "flex", flexDirection: "column", gap: 5 }}>
                  <textarea
                    className="nv-input"
                    rows={2}
                    value={newDesc}
                    placeholder="来龙去脉 / 你想写的故事内容（完全自定义）"
                    onChange={(e) => setNewDesc(e.target.value)}
                  />
                  <input
                    className="nv-input"
                    value={newHook}
                    placeholder="核心矛盾 / 悬念（选填）"
                    onChange={(e) => setNewHook(e.target.value)}
                  />
                  <input
                    className="nv-input"
                    value={newEnding}
                    placeholder="期望结局方向（选填，不填则自由发展）"
                    onChange={(e) => setNewEnding(e.target.value)}
                  />
                </div>
              )}
            </div>
          </aside>

          {/* 右栏：全书总览 / 单条故事线 / 因果与伏笔 / 编年史 */}
          <section className="nv-wb-right">
            <div className="nv-wb-tabs">
              {VIEW_TABS.map(([k, label]) => (
                <button key={k} className={tab === k ? "on" : ""} onClick={() => setTab(k)}>
                  {label}
                  {k === "causal" && causalOpen.length > 0 ? ` (${causalOpen.length})` : ""}
                </button>
              ))}
            </div>

            {err && (
              <div
                role="alert"
                style={{
                  marginTop: 8,
                  padding: "8px 12px",
                  border: "1px solid #c5584a",
                  background: "#fdf0ee",
                  color: "#8c2419",
                  fontSize: 13,
                }}
              >
                {err}
              </div>
            )}
            {notice && <p className="nv-hint" style={{ marginTop: 8, color: "#7b2d26" }}>{notice}</p>}

            {tab === "overview" ? (
              <div style={{ display: "flex", flexDirection: "column", gap: 14, marginTop: 10 }}>
                <Sect
                  title="这本书至今发生了什么"
                  extra={overview ? `覆盖 ${overview.coveredChapterCount || contentChapterCount} 章` : `${contentChapterCount} 章待梳理`}
                >
                  {overview ? (
                    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                      <div style={{ fontSize: 14, lineHeight: 1.75, color: "#2e2a23", whiteSpace: "pre-wrap" }}>
                        {overview.summary}
                      </div>
                      {overview.currentSituation && (
                        <div style={{ padding: "10px 12px", background: "rgba(155, 58, 44, 0.06)", borderLeft: "3px solid #8c3326" }}>
                          <strong style={{ fontSize: 12.5, color: "#8c3326" }}>此刻局势</strong>
                          <p style={{ margin: "4px 0 0", fontSize: 13, lineHeight: 1.6, color: "#3d3328" }}>
                            {overview.currentSituation}
                          </p>
                        </div>
                      )}
                      {overview.themes.length > 0 && (
                        <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                          {overview.themes.map((t, i) => (
                            <span
                              key={i}
                              style={{
                                fontSize: 12,
                                padding: "2px 8px",
                                border: "1px solid var(--zm-rule)",
                                color: "#5e4a34",
                                background: "#faf5eb",
                              }}
                            >
                              {t}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  ) : (
                    <Empty
                      text={
                        busy === "orchestrate"
                          ? "AI 正在通读全部章节并为你总结全书梗概，请稍候…"
                          : "还没有全书总览。点右上角「AI 重新梳理全书」即可生成完整的故事来龙去脉。"
                      }
                    />
                  )}
                </Sect>

                <Sect
                  title="当前在走的故事线"
                  extra={`${storylines.length} 条 · 未归线伏笔 ${causalUnlined.length} 条`}
                >
                  {storylines.length === 0 ? (
                    <Empty text="暂无故事线。" />
                  ) : (
                    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(260px, 1fr))", gap: 10 }}>
                      {storylines.filter((s) => data?.canSeeHidden || s.visibility !== "hidden").map((s) => (
                        <button
                          key={s.id}
                          type="button"
                          onClick={() => { setSelectedId(s.id); setTab("line"); }}
                          style={{
                            textAlign: "left",
                            padding: "10px 12px",
                            border: "1px solid var(--zm-rule)",
                            background: "#fcf8f1",
                            cursor: "pointer",
                            display: "flex",
                            flexDirection: "column",
                            gap: 5,
                          }}
                        >
                          <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
                            <strong style={{ fontSize: 14, color: "#2e2a23" }}>{s.title}</strong>
                            <span className="nv-line-type">{LINE_TYPE_LABEL[s.type]}</span>
                            {s.visibility === "hidden" && <span className="nv-line-vis">暗</span>}
                          </div>
                          <p style={{ margin: 0, fontSize: 12.5, lineHeight: 1.5, color: "#54483a", display: "-webkit-box", WebkitLineClamp: 3, WebkitBoxOrient: "vertical", overflow: "hidden" }}>
                            {s.hook || s.description || "暂无简述"}
                          </p>
                          <span style={{ fontSize: 11.5, color: "#8a7a62", marginTop: "auto" }}>
                            已发生 {s.events.filter((e) => e.kind !== "CLUE").length} 节点 · 预测 {(s.beats || []).length} 步
                            {(openCommitByLine.get(s.id) || 0) > 0 ? ` · ${openCommitByLine.get(s.id)} 伏笔` : ""}
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                </Sect>
              </div>
            ) : tab === "history" ? (
              ledger ? (
                <WorldHistoryPanel
                  ledger={ledger}
                  busy={busy}
                  pursueDisabled={pursueDisabled}
                  onSave={async (body, key) => Boolean(await act(body, key))}
                  onPursue={(text) => {
                    if (onDraftAction) {
                      onDraftAction(text);
                      onClose();
                    }
                  }}
                />
              ) : (
                <Empty text="账本读取中…" />
              )
            ) : tab === "causal" ? (
              <Sect title="因果与伏笔" extra={`${causalOpen.length} 未了 · ${causalDone.length} 已了`}>
                {selected && (
                  <>
                    <p className="nv-wb-group">归在「{selected.title}」</p>
                    {causalHere.length === 0 ? <Empty text="本条线暂未挂接未了伏笔。" /> : causalHere.map((it) => causalRow(it, true))}
                  </>
                )}
                {causalUnlined.length > 0 && (
                  <>
                    <p className="nv-wb-group">未归线 · {causalUnlined.length}</p>
                    {causalUnlined.map((it) => causalRow(it, true))}
                  </>
                )}
                {causalElsewhere.length > 0 && (
                  <>
                    <p className="nv-wb-group">归在其他线 · {causalElsewhere.length}</p>
                    {causalElsewhere.map((it) => causalRow(it, true))}
                  </>
                )}
                {causalOpen.length === 0 && causalDone.length === 0 && <Empty text="暂无因果或伏笔记录。" />}

                <div className="nv-add-row nv-seed-add">
                  <input
                    className="nv-input"
                    value={seedSubject}
                    placeholder="涉及对象"
                    onChange={(e) => setSeedSubject(e.target.value)}
                  />
                  <input
                    className="nv-input"
                    value={seedDesc}
                    placeholder={selected ? `事由（归入「${selected.title}」）` : "事由（可先不归线）"}
                    onChange={(e) => setSeedDesc(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                        e.preventDefault();
                        void addSeed();
                      }
                    }}
                  />
                  <button disabled={busy !== null} onClick={() => void addSeed()}>记录</button>
                </div>

                {causalDone.length > 0 && (
                  <button className="nv-wb-done" onClick={() => setCausalDoneOpen((v) => !v)}>
                    {causalDoneOpen ? "收起已了结" : `已了结 ${causalDone.length} 条`}
                  </button>
                )}
                {causalDoneOpen && causalDone.map((it) => causalRow(it, false))}
              </Sect>
            ) : !selected ? (
              <div className="nv-wb-pick">
                {storylines.length === 0
                  ? "当前没有故事线。可等待自动梳理完成，或在左侧完全自定义新建。"
                  : "从左侧选择一条故事线查看完整脉络。"}
              </div>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: 14, marginTop: 10 }}>
                {/* 线头 */}
                <div className="nv-wb-detail-head" style={{ marginBottom: 0 }}>
                  <div className="min-w-0" style={{ flex: 1 }}>
                    <p className="nv-wb-detail-t" style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                      {renaming ? (
                        <>
                          <input
                            className="nv-input"
                            style={{ width: 220, padding: "2px 8px", fontSize: 15 }}
                            value={titleDraft}
                            autoFocus
                            onChange={(e) => setTitleDraft(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === "Enter" && titleDraft.trim()) {
                                void act({ action: "renameLine", lineId: selected.id, title: titleDraft.trim() }, "ren").then((r) => {
                                  if (r) setRenaming(false);
                                });
                              } else if (e.key === "Escape") {
                                setRenaming(false);
                              }
                            }}
                          />
                          <button
                            type="button"
                            className="nv-wb-mini"
                            disabled={busy !== null || !titleDraft.trim()}
                            onClick={() => void act({ action: "renameLine", lineId: selected.id, title: titleDraft.trim() }, "ren").then((r) => { if (r) setRenaming(false); })}
                          >
                            保存
                          </button>
                          <button type="button" className="nv-wb-mini" onClick={() => setRenaming(false)}>取消</button>
                        </>
                      ) : (
                        <>
                          <button
                            type="button"
                            onClick={() => { setTitleDraft(selected.title); setRenaming(true); }}
                            title="点击直接修改名称"
                            style={{ textAlign: "left", font: "inherit", color: "inherit", cursor: "pointer" }}
                          >
                            {selected.title}
                          </button>
                          <span className="nv-line-type">{LINE_TYPE_LABEL[selected.type]}</span>
                          {selected.visibility === "hidden" && <em>暗线</em>}
                          <span className="nv-line-status">{LINE_STATUS_LABEL[selected.status]}</span>
                          {selected.arcStage && <span className="nv-line-status">{LINE_STAGE_LABEL[selected.arcStage]}</span>}
                          {selected.priority && selected.priority !== "normal" && (
                            <span className="nv-line-status">{LINE_PRIORITY_LABEL[selected.priority]}</span>
                          )}
                        </>
                      )}
                    </p>
                    {selected.hook && (
                      <p className="nv-wb-detail-m" style={{ marginTop: 4, color: "#7b2d26" }}>
                        {selected.hook}
                      </p>
                    )}
                    {selected.description && selected.description !== selected.hook && (
                      <p style={{ margin: "5px 0 0", fontSize: 13.5, lineHeight: 1.65, color: "#3d3328", whiteSpace: "pre-wrap" }}>
                        {selected.description}
                      </p>
                    )}
                    {!!selected.cast?.length && (
                      <p className="nv-wb-cast" style={{ marginTop: 5 }}>涉事：{selected.cast.join("、")}</p>
                    )}
                    {selected.targetEnding && (
                      <p className="nv-hint" style={{ margin: "3px 0 0", color: "#8c3326" }}>
                        结局方向：{selected.targetEnding}
                      </p>
                    )}
                  </div>
                  {selected.status === "active" && onPursueLine && (
                    <button
                      type="button"
                      className="nv-wb-gen"
                      disabled={busy !== null || pursueDisabled}
                      onClick={() => onPursueLine(selected)}
                    >
                      顺着推一步
                    </button>
                  )}
                </div>

                {/* 针对本条线的 AI 自动丰满 / 附加提示词修改 */}
                <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
                  <input
                    className="nv-input"
                    style={{ flex: 1, minWidth: 220 }}
                    value={reviseInput}
                    onChange={(e) => setReviseInput(e.target.value)}
                    placeholder="可选附加提示词：想怎么改或重点丰满什么（留空直接点「AI 丰满本线」）"
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && !e.nativeEvent.isComposing && busy === null) {
                        e.preventDefault();
                        void handleRevise(!reviseInput.trim());
                      }
                    }}
                  />
                  <button
                    type="button"
                    className="nv-wb-gen"
                    disabled={busy !== null}
                    onClick={() => void handleRevise(!reviseInput.trim())}
                  >
                    {reviseInput.trim() ? "按提示词修改" : "AI 丰满本线"}
                  </button>
                </div>

                {/* 找相关 NPC 询问：真走 world/chat（真角色卡 + 记忆）；知道多少、肯说几分，看那个人、那个场合 */}
                {sessionId && askCandidates.length > 0 && (
                  <div style={{ marginTop: 8, padding: "9px 11px", border: "1px dashed #c9b99b", borderRadius: 10, background: "rgba(140,95,45,0.05)" }}>
                    <div style={{ fontSize: 12.5, color: "#7a5e3b", lineHeight: 1.6 }}>
                      找这条线里相关的人问问 —— 他们知道多少、肯说几分，看人、看场合；答案是从他们自己的记忆与处境里现推的，不是这里写好的标准答案。
                    </div>
                    <div style={{ display: "flex", gap: 6, flexWrap: "wrap", margin: "6px 0" }}>
                      {askCandidates.map((n) => (
                        <button
                          key={n}
                          type="button"
                          onClick={() => setAskWho(n)}
                          aria-pressed={askWhoNow === n}
                          style={{
                            padding: "3px 10px",
                            borderRadius: 999,
                            border: "1px solid #c9b99b",
                            cursor: "pointer",
                            fontSize: 12.5,
                            background: askWhoNow === n ? "#8c3326" : "#fbf7ee",
                            color: askWhoNow === n ? "#fff7ea" : "#5a4632",
                          }}
                        >
                          {n}
                        </button>
                      ))}
                    </div>
                    <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
                      <input
                        className="nv-input"
                        style={{ flex: 1, minWidth: 160 }}
                        value={askQ}
                        onChange={(e) => setAskQ(e.target.value)}
                        placeholder={askWhoNow ? `问${askWhoNow}什么……（不在跟前可能问不到）` : "先点一个要问的人"}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                            e.preventDefault();
                            void handleAskNpc();
                          }
                        }}
                      />
                      <button type="button" className="nv-wb-gen" disabled={!askWhoNow || !askQ.trim() || askBusy} onClick={() => void handleAskNpc()}>
                        {askBusy ? "问着…" : "问"}
                      </button>
                    </div>
                    {askLogForSelected.length > 0 && (
                      <div style={{ marginTop: 7, display: "flex", flexDirection: "column", gap: 6 }}>
                        {askLogForSelected.map((row, i) => (
                          <div key={i} style={{ fontSize: 12.5, lineHeight: 1.65 }}>
                            <div style={{ color: "#7a5e3b" }}>问{row.who}：{row.q}</div>
                            <div style={{ color: "#2e2a23", whiteSpace: "pre-wrap" }}>{row.who}：{row.a}</div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {/* 线身：真正的一条「线」—— 实心节点（已发生） → 虚线节点（预测走向） */}
                <Sect title="故事线脉络" extra={`已发生 ${timeline.length} · 预测 ${(selected.beats || []).length}`}>
                  {timeline.length === 0 && !(selected.beats || []).length ? (
                    <Empty text="暂无节点。点上方「AI 丰满本线」从全书章节里提炼来龙去脉与后续走向。" />
                  ) : (
                    <ol style={{ listStyle: "none", margin: "6px 0 0", padding: "0 0 0 18px", borderLeft: "2px solid #c9b99b", display: "flex", flexDirection: "column", gap: 10 }}>
                      {timeline.map((e) => (
                        <li key={e.id} style={{ position: "relative" }}>
                          <span
                            aria-hidden="true"
                            style={{
                              position: "absolute",
                              left: -24,
                              top: 5,
                              width: 10,
                              height: 10,
                              borderRadius: "50%",
                              background: "#8c3326",
                              border: "2px solid #f7f1e6",
                            }}
                          />
                          <div style={{ display: "flex", gap: 8, alignItems: "baseline", flexWrap: "wrap" }}>
                            <strong style={{ fontSize: 13.5, color: "#2e2a23" }}>{e.title || EVENT_KIND_LABEL[e.kind]}</strong>
                            {e.tag && <span style={{ fontSize: 11.5, color: "#7a5e3b" }}>{e.tag}</span>}
                            <span style={{ fontSize: 11, color: "#9b8c76" }}>已发生</span>
                          </div>
                          {e.content && e.content !== e.title && (
                            <p style={{ margin: "2px 0 0", fontSize: 12.5, color: "#54483a", lineHeight: 1.55 }}>{e.content}</p>
                          )}
                        </li>
                      ))}
                      {(selected.beats || []).map((b, i) => (
                        <li key={`beat-${i}`} style={{ position: "relative", opacity: 0.88 }}>
                          <span
                            aria-hidden="true"
                            style={{
                              position: "absolute",
                              left: -24,
                              top: 5,
                              width: 10,
                              height: 10,
                              borderRadius: "50%",
                              background: "#f7f1e6",
                              border: "2px dashed #8c3326",
                            }}
                          />
                          <div style={{ display: "flex", gap: 8, alignItems: "baseline", flexWrap: "wrap" }}>
                            <span style={{ fontSize: 13, color: "#5c4a38", fontWeight: 500 }}>{b.title}</span>
                            <span style={{ fontSize: 11, color: "#9b3a2c" }}>预测走向 · 不锁死</span>
                          </div>
                          {b.content && (
                            <p style={{ margin: "2px 0 0", fontSize: 12, color: "#6e5f4d", lineHeight: 1.5 }}>{b.content}</p>
                          )}
                        </li>
                      ))}
                    </ol>
                  )}
                </Sect>

                {/* 线结：挂在这条线下的伏笔/因果 + 线索 */}
                {(causalHere.length > 0 || clues.length > 0) && (
                  <Sect title="线上的伏笔与线索" extra={`${causalHere.length} 伏笔 · ${clues.length} 线索`}>
                    {causalHere.map((it) => causalRow(it, true))}
                    {clues.map((c) => (
                      <p key={c.id} className="nv-hint" style={{ margin: "4px 0" }}>
                        <em>[{c.tag || "线索"}]</em> {c.content}
                      </p>
                    ))}
                  </Sect>
                )}

                {/* 折叠区：完全手动编辑 */}
                <details style={{ borderTop: "1px solid var(--zm-rule)", paddingTop: 10 }}>
                  <summary style={{ cursor: "pointer", fontSize: 12.5, color: "#7a5e3b" }}>
                    手动微调（类型 / 明暗 / 阶段 / 全文编辑 / 线索 / 合并 / 删除）
                  </summary>
                  <div style={{ display: "flex", flexDirection: "column", gap: 10, marginTop: 10 }}>
                    <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
                      <button
                        type="button"
                        className="nv-wb-mini"
                        disabled={busy !== null}
                        onClick={() => void act({ action: "switchLineType", lineId: selected.id, type: selected.type === "main" ? "side" : "main" }, "type")}
                      >
                        转为{selected.type === "main" ? "旁线" : "主线"}
                      </button>
                      <button
                        type="button"
                        className="nv-wb-mini"
                        disabled={busy !== null}
                        onClick={() => void act({ action: "setLineVisibility", lineId: selected.id, visibility: selected.visibility === "hidden" ? "open" : "hidden" }, "vis")}
                      >
                        转为{selected.visibility === "hidden" ? "明线" : "暗线"}
                      </button>
                      {selected.status === "active" && (
                        <button
                          type="button"
                          className="nv-wb-mini"
                          disabled={busy !== null}
                          onClick={() => void act({ action: "completeLine", lineId: selected.id }, "done")}
                        >
                          标记完结
                        </button>
                      )}
                      {(["seed", "rising", "climax", "resolved"] as SagaLineArcStage[]).map((st) => (
                        <button
                          key={st}
                          type="button"
                          className="nv-wb-mini"
                          style={selected.arcStage === st ? { background: "#8c3326", color: "#fff5ee" } : undefined}
                          disabled={busy !== null}
                          onClick={() => void act({ action: "setLineStage", lineId: selected.id, stage: st }, `st-${st}`)}
                        >
                          {LINE_STAGE_LABEL[st]}
                        </button>
                      ))}
                      {(["pinned", "normal", "dormant"] as SagaLinePriority[]).map((pk) => (
                        <button
                          key={pk}
                          type="button"
                          className="nv-wb-mini"
                          style={(selected.priority || "normal") === pk ? { background: "#5e4a34", color: "#fff5ee" } : undefined}
                          disabled={busy !== null}
                          onClick={() => void act({ action: "setLinePriority", lineId: selected.id, priority: pk }, `pri-${pk}`)}
                        >
                          {LINE_PRIORITY_LABEL[pk]}
                        </button>
                      ))}
                    </div>

                    <div style={{ display: "grid", gap: 6 }}>
                      <input
                        className="nv-input"
                        value={hookDraft}
                        onChange={(e) => setHookDraft(e.target.value)}
                        placeholder="核心矛盾（一句话）"
                      />
                      <textarea
                        className="nv-input"
                        rows={3}
                        value={descDraft}
                        onChange={(e) => setDescDraft(e.target.value)}
                        placeholder="完整来龙去脉"
                      />
                      <input
                        className="nv-input"
                        value={endingDraft}
                        onChange={(e) => setEndingDraft(e.target.value)}
                        placeholder="可选：期望的结局方向（不填则自由发展）"
                      />
                      <div style={{ display: "flex", gap: 6 }}>
                        <button
                          type="button"
                          className="nv-wb-mini"
                          disabled={busy !== null}
                          onClick={() => void act({
                            action: "updateLineMeta",
                            lineId: selected.id,
                            hook: hookDraft,
                            description: descDraft,
                            targetEnding: endingDraft,
                          }, "meta")}
                        >
                          保存文字
                        </button>
                        <input
                          className="nv-input"
                          style={{ flex: 1 }}
                          value={clueInput}
                          placeholder="追加一条线索备注（回车）"
                          onChange={(e) => setClueInput(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key !== "Enter" || e.nativeEvent.isComposing || !clueInput.trim()) return;
                            const val = clueInput.trim();
                            setClueInput("");
                            void act({ action: "addClue", lineId: selected.id, content: val }, "clue");
                          }}
                        />
                      </div>
                    </div>

                    <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
                      {storylines.length > 1 && (
                        <>
                          <select
                            className="nv-input"
                            style={{ maxWidth: 200 }}
                            value={mergeTargetId}
                            onChange={(e) => setMergeTargetId(e.target.value)}
                          >
                            <option value="">合并到…</option>
                            {storylines.filter((s) => s.id !== selected.id).map((s) => (
                              <option key={s.id} value={s.id}>{s.title}</option>
                            ))}
                          </select>
                          <button
                            type="button"
                            className="nv-wb-mini"
                            disabled={busy !== null || !mergeTargetId}
                            onClick={() => void act({ action: "mergeLines", sourceId: selected.id, targetId: mergeTargetId }, "merge").then((r) => { if (r) setSelectedId(mergeTargetId); })}
                          >
                            无损合并
                          </button>
                        </>
                      )}
                      {selected.id !== "sl_auto_main" && (
                        <button
                          type="button"
                          className="nv-wb-mini"
                          style={{ marginLeft: "auto", color: "#8c3326" }}
                          disabled={busy !== null}
                          onClick={() => {
                            if (window.confirm(`确定删除故事线「${selected.title}」吗？`)) {
                              void act({ action: "deleteLine", lineId: selected.id }, "del").then((r) => { if (r) setSelectedId(null); });
                            }
                          }}
                        >
                          删除这条线
                        </button>
                      )}
                    </div>

                    {Object.keys(selected.sevenElements || {}).length > 0 && (
                      <div className="nv-elems">
                        {elementKeys.map((k) => {
                          const v = selected.sevenElements?.[k] || "";
                          if (!v) return null;
                          return (
                            <div className="nv-elem" key={k}>
                              <span className="nv-elem-k">{ELEMENT_LABELS[k]}</span>
                              <span className="nv-elem-v">{v}</span>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </details>
              </div>
            )}
          </section>
        </div>
      )}
    </Modal>
  );
}
