"use client";
import { ageMark } from "./role-age";

/**
 * ScenePlayBar —— 全端同源 GalGame 大画幅推演与对话融合舞台
 *
 * 设计原则：
 *   1. 唯一通道：直连 POST /api/game/action（SSE）与 GET /api/game/state（读 summary.turns / summary.options）。
 *   2. 记录即正文：原样复制 GameState.turns 全文（绝不截断、绝不二次加工摘要）。
 *   3. 对话与推演同源融合：
 *      - 不锁头像 = 自由推演；
 *      - 点一下某人头像 = 偏向对话（interactionBias="talk" + target），周围人仍可自然介入；
 *      - 再点一次同一头像 = 切回自由推演；全程同一条时间河，实时联动。
 *   4. GalGame 沉浸视觉：文字直接浮在场地原图上，不闷死黑盒、不挡上方画卷。
 *   5. 自然承接：绝不把场景名硬拼进玩家 actionText，仅作轻量 scenePlace 传给后端。
 */

import { createPortal } from "react-dom";
import "@/styles/scene-ink.css";
import { useCallback, useEffect, useRef, useState } from "react";
import { stripProtocolBlocks } from "@/core/game/narrative-stream-filter";
import { requestCharacterCard } from "@/core/game/character-card-bus";
import { RollPendingView } from "./RollPendingView";
import { RollingDiceBox } from "./RollingDiceBox";
import { DiceCubes3D } from "./DiceCubes3D";
import { RollTracePanel } from "./RollTracePanel";
import type { RollPending } from "@/core/game/roll-view";

interface MiniOption {
  index: number;
  text: string;
}

interface MiniTurn {
  round: number;
  playerAction: string;
  narrative: string;
  roll?: { d100: number; successRate: number; label: string; tier?: string };
}

export interface ScenePersonChip {
  name: string;
  avatarUrl?: string;
  age?: number | null;
  title?: string;
}

export interface ScenePlayBarProps {
  sessionId: string | null | undefined;
  /** 游戏本 id（用于两段式 /api/game/roll；未传时由 state 摘要自动兜底） */
  sagaId?: string;
  /** 当前所在场景/地区名（仅作轻量认知传给后端 scenePlace，不硬拼进玩家输入） */
  sceneLabel: string;
  sceneTime?: string;
  roomRounds?:number[];
  sceneHint?: string;
  scopedScene?: boolean;
  scenePeople?: string;
  townScene?:boolean;onBusyChange?:(busy:boolean)=>void;onDraftChange?:(draft:string)=>void;
  /** 快捷动作胶囊（可选） */
  quickPrompts?: string[];
  /** 在场可点击头像（点一下偏向与TA对话，再点一下回到自由推演） */
  quickPeople?: ScenePersonChip[];
  /** 外部受控的偏向对话目标（与侧边栏人物卡联动） */
  talkTarget?: string | null;
  /** 外部受控回调：点击头像或关闭徽标时同步给父面板 */
  onTalkTargetChange?: (name: string | null) => void;
  /** 输入框提示 */
  placeholder?: string;
  /** 视觉色调：dark=深墨氛围底，paper=暖纸底 */
  tone?: "dark" | "paper";
  /** 呈现形态：inline=嵌在面板内可展开大画布；stage=GalGame 全画幅无边框浮字舞台 */
  variant?: "inline" | "stage";
  /** 大画布氛围背景图 URL（如 /game/ward/town-street.jpg） */
  backdropImage?: string;
  /** 默认目标人名（仅未启用 talkTarget 时透传） */
  target?: string;
  /** 外部注入的一次性预设文本（例如衣柜点完穿脱后拼好的提示词） */
  defaultDraft?: string;
  submittedAction?: { text: string; target?: string; skipRoll?: boolean; consume: () => void } | null;
  /** 外部递增信号：触发一键展开全屏大画布（不滚屏直达） */
  openTheaterNonce?: number;
  /** 一轮推演完成后的回调（通知父面板刷新背包/状态/好感） */
  onSceneCommand?: (text:string,target?:string)=>Promise<boolean>|undefined;
  onTurnDone?: (done: Record<string, unknown>) => void;
}

function normalizeOptions(raw: unknown): MiniOption[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((o, i) => {
      if (typeof o === "string") return { index: i + 1, text: o.trim() };
      if (o && typeof o === "object") {
        const rec = o as Record<string, unknown>;
        const txt = String(rec.text || "").trim();
        const idx = Number.isFinite(Number(rec.index)) ? Number(rec.index) : i + 1;
        return txt ? { index: idx, text: txt } : null;
      }
      return null;
    })
    .filter((x): x is MiniOption => Boolean(x && x.text));
}

function renderProseParagraphs(text: string, isDark: boolean) {
  const paras = stripProtocolBlocks(String(text || ""))
    .split(/\n+/)
    .map((p) => p.trim())
    .filter(Boolean);
  if (!paras.length) return null;
  return paras.map((para, idx) => {
    if (/^[-*_]{3,}$/.test(para)) {
      return (
        <hr
          key={idx}
          style={{
            border: "none",
            borderTop: `1px solid ${isDark ? "rgba(218,182,126,0.32)" : "rgba(160,135,100,0.34)"}`,
            margin: "0.7em 0",
          }}
        />
      );
    }
    const hMatch = para.match(/^#{1,3}\s+(.+)$/);
    if (hMatch) {
      return (
        <div
          key={idx}
          style={{
            fontWeight: 600,
            fontSize: "1.03em",
            letterSpacing: "0.06em",
            color: isDark ? "#f6d7a6" : "#5a3922",
            margin: "0.45em 0 0.6em 0",
            textShadow: isDark ? "0 1px 4px rgba(0,0,0,0.85)" : "none",
          }}
        >
          {hMatch[1]}
        </div>
      );
    }
    const isDialogue = /^[“「『"]/.test(para);
    return (
      <p
        key={idx}
        style={{
          margin: "0 0 0.72em 0",
          textIndent: isDialogue ? "0" : "2em",
          lineHeight: 1.9,
          letterSpacing: "0.025em",
          color: isDark ? (isDialogue ? "#fff5e2" : "#f3e8d4") : (isDialogue ? "#241911" : "#2f241b"),
          textShadow: isDark ? "0 1px 6px rgba(0,0,0,0.82)" : "none",
        }}
      >
        {para}
      </p>
    );
  });
}

function MiniPersonAvatar({ name, avatarUrl }: { name: string; avatarUrl?: string }) {
  const [bad, setBad] = useState(false);
  useEffect(() => { setBad(false); }, [avatarUrl]);
  return (
    <span
      style={{
        width: 24,
        height: 24,
        borderRadius: "50%",
        overflow: "hidden",
        flex: "none",
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: "#33251a",
        color: "#f2d6a6",
        fontSize: 11,
        fontWeight: 700,
        position: "relative",
      }}
    >
      <span>{(name || "?").slice(0, 1)}</span>
      {!bad && avatarUrl && (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={avatarUrl}
          alt={name}
          onError={() => setBad(true)}
          style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "cover", objectPosition: "50% 18%" }}
        />
      )}
    </span>
  );
}

export function ScenePlayBar({
  sessionId,
  sagaId: sagaIdProp,
  sceneLabel,roomRounds,sceneTime,sceneHint,scopedScene,scenePeople,townScene,onBusyChange,onDraftChange,
  quickPrompts = [],
  quickPeople = [],
  talkTarget,
  onTalkTargetChange,
  placeholder = "直接输入提示词或点选选项，承接上文推演…",
  tone = "paper",
  variant = "inline",
  backdropImage,
  target,
  defaultDraft = "",
  submittedAction,
  onSceneCommand,
  openTheaterNonce,
  onTurnDone,
}: ScenePlayBarProps) {
  const [currentSessionId, setCurrentSessionId] = useState<string>(sessionId || "");
  const [resolvedSagaId, setResolvedSagaId] = useState<string>(sagaIdProp || "");
  const [localTalkTarget, setLocalTalkTarget] = useState<string | null>(null);
  const [turns, setTurns] = useState<MiniTurn[]>([]);
  const [options, setOptions] = useState<MiniOption[]>([]);
  const [draft, setDraft] = useState(defaultDraft);
  const [busy, setBusy] = useState(false);
  const [streamed, setStreamed] = useState("");
  const [pendingAction, setPendingAction] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [diceState, setDiceState] = useState<
    | null
    | { phase: "pending"; pending: RollPending; actionText: string; selectedOption?: number; target?: string; rawRoll: Record<string, unknown> }
    | { phase: "rolling"; d100: number; successRate: number; actionText: string; selectedOption?: number; target?: string; rawRoll: Record<string, unknown> }
    | { phase: "revealed"; d100: number; successRate: number; label: string; tier: string; reasons: string[]; actionText: string; selectedOption?: number; target?: string; rawRoll: Record<string, unknown> }
  >(null);
  const rollTimerRef = useRef<number | null>(null);
  const [expanded, setExpanded] = useState(variant === "stage");
  const [theaterOpen, setTheaterOpen] = useState(false);
  const [fontSize,setFontSize]=useState(20);
  const [clearView,setClearView]=useState(false);
  const follow=useRef(true);
  const exitRef=useRef<HTMLButtonElement>(null);
  const expandRef=useRef<HTMLButtonElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const theaterScrollRef = useRef<HTMLDivElement | null>(null);

  const isControlledTalk = talkTarget !== undefined;
  const activeTalkName = isControlledTalk ? (talkTarget || null) : localTalkTarget;
  const toggleTalkTarget = (name: string) => {
    const next = activeTalkName === name ? null : name;
    if (!isControlledTalk) setLocalTalkTarget(next);
    onTalkTargetChange?.(next);
  };
  const clearTalkTarget = () => {
    if (!isControlledTalk) setLocalTalkTarget(null);
    onTalkTargetChange?.(null);
  };

  useEffect(() => {
    if (sessionId && sessionId !== currentSessionId) setCurrentSessionId(sessionId);
  }, [sessionId, currentSessionId]);
  useEffect(() => {
    if (sagaIdProp && sagaIdProp !== resolvedSagaId) setResolvedSagaId(sagaIdProp);
  }, [sagaIdProp, resolvedSagaId]);
  useEffect(() => () => {
    if (rollTimerRef.current) window.clearTimeout(rollTimerRef.current);
  }, []);

  useEffect(() => {
    if (defaultDraft) setDraft(defaultDraft);
  }, [defaultDraft]);

  useEffect(() => {
    if (openTheaterNonce && openTheaterNonce > 0) setTheaterOpen(true);
  }, [openTheaterNonce]);

  useEffect(() => {
    if (!theaterOpen) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow="hidden";
    exitRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {e.stopPropagation();setClearView(false);setTheaterOpen(false);}
      if (e.key === "Tab") {
        const buttons = document.querySelectorAll<HTMLElement>(".scene-full :is(button:not(:disabled),input:not(:disabled),[tabindex='0'])");
        const items=Array.from(buttons).filter(x=>x.getClientRects().length);
        const start=items[0], end=items.at(-1);
        if (e.shiftKey && document.activeElement===start) {e.preventDefault();end?.focus();}
        if (!e.shiftKey && document.activeElement===end) {e.preventDefault();start?.focus();}
      }
    };
    window.addEventListener("keydown", onKey,true);
    return () => {document.body.style.overflow=previous;window.removeEventListener("keydown",onKey,true);expandRef.current?.focus({preventScroll:true});};
  }, [theaterOpen]);

  useEffect(()=>{onBusyChange?.(busy)},[busy,onBusyChange]);
  const draftCallback=useRef(onDraftChange);draftCallback.current=onDraftChange;
  useEffect(()=>{draftCallback.current?.(draft)},[draft]);
  // TownSandbox 按存档和门牌重建组件，重进时只恢复本门牌的正文。
  const firstRounds=useRef(roomRounds);
  // 自由推演中换门牌，保留刚落地的正文、选项与全屏状态。
  const localHistory = townScene || scopedScene;
  const previousScene=useRef(sceneLabel);
  useEffect(()=>{
    if(townScene && previousScene.current!==sceneLabel)setTurns(prev=>prev.slice(-1));
    previousScene.current=sceneLabel;
  },[sceneLabel,townScene]);
  const wrote=useRef(false);
  const loadRecent = useCallback(async () => {
    if (!currentSessionId || (localHistory && !firstRounds.current?.length)) return;
    try {
      const r = await fetch(`/api/game/state?sessionId=${encodeURIComponent(currentSessionId)}`, { cache: "no-store" });
      if (!r.ok) return;
      const d = await r.json().catch(() => null);
      const sum = (d && typeof d === "object" && d.summary && typeof d.summary === "object") ? d.summary : d;
      if (sum?.sagaId && typeof sum.sagaId === "string") setResolvedSagaId(sum.sagaId);
      const list = Array.isArray(sum?.turns) ? (sum.turns as MiniTurn[]) : [];
      if (localHistory && wrote.current) return;
      const valid = list.filter(t=>(!localHistory || firstRounds.current?.includes(t.round)) && String(t?.narrative || "").trim().length > 0);
      setTurns(valid.slice(-10));
      if (localHistory) return; // 旧选项不跨时段、场地或回合重复结算
      const opts = normalizeOptions(sum?.options);
      if (opts.length) setOptions(opts);
    } catch {
      /* 静默容错，不影响当前面板 */
    }
  }, [currentSessionId,localHistory]);

  useEffect(() => {
    void loadRecent();
    return () => {
      abortRef.current?.abort();
    };
  }, [loadRecent]);

  // v3.107：聊天 / 推演记录自动贴底——所有内嵌 ScenePlayBar 的面板共用这一处（商店、城镇、地牢、衣柜、互动、竞技场、洞府）。
  // 「看正文」展开、全屏大画布、开始推演时才新挂载记录区：旧 deps 只有 streamed/turns.length/theaterOpen，
  // 新挂载的容器 scrollTop 停在 0，就停在最早一条。把 expanded、busy、turns 一并纳入，并在下一帧再贴一次底。
  useEffect(() => {
    const stickBottom = () => {
      if (!follow.current) return;
      for (const el of [scrollRef.current, theaterScrollRef.current]) {
        if (el) el.scrollTop = el.scrollHeight;
      }
    };
    stickBottom();
    if (typeof requestAnimationFrame !== "function") return;
    const raf = requestAnimationFrame(stickBottom);
    return () => {
      if (typeof cancelAnimationFrame === "function") cancelAnimationFrame(raf);
    };
  }, [streamed, turns, expanded, busy, theaterOpen]);

  const dispatchAction = async (
    clean: string,
    opts?: { selectedOption?: number; target?: string; preRolled?: Record<string, unknown>; skipRoll?: boolean },
  ) => {
    const activeId = currentSessionId || sessionId || "";
    if (!activeId || !clean || busy) return;
    setBusy(true);
    setErr(null);
    setStreamed("");
    wrote.current=true;
    follow.current=true;
    setPendingAction(clean);
    setExpanded(true);

    const ac = new AbortController();
    abortRef.current = ac;
    const effectiveTarget = opts?.target ?? activeTalkName ?? target;
    const selectedOption = opts?.selectedOption;

    try {
      const res = await fetch("/api/game/action", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sessionId: activeId,
          actionType: selectedOption != null ? "option" : "custom",
          actionText: clean,
          ...(selectedOption != null ? { selectedOption } : {}),
          ...(effectiveTarget ? { target: effectiveTarget } : {}),
          ...(activeTalkName ? { interactionBias: "talk" as const } : {}),
          ...(sceneLabel ? { scenePlace: sceneLabel } : {}),
          ...(townScene?{townScene:true}:{}),
          ...(opts?.preRolled ? { preRolled: opts.preRolled } : {}),
          ...(opts?.skipRoll ? { skipRoll: true } : {}),
        }),
        signal: ac.signal,
      });
      if (!res.ok) {
        const j = await res.json().catch(() => null);
        throw new Error(j?.reason || j?.error || "推演请求失败");
      }
      if (!res.body) throw new Error("未收到流式响应");

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buf = "";
      let live = "";
      let donePayload: Record<string, unknown> | null = null;

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += decoder.decode(value, { stream: true });
        const lines = buf.split("\n");
        buf = lines.pop() || "";
        for (const line of lines) {
          if (!line.startsWith("data: ")) continue;
          const raw = line.slice(6).trim();
          if (!raw) continue;
          try {
            const ev = JSON.parse(raw) as Record<string, unknown>;
            if (ev.type === "token" && typeof ev.content === "string") {
              live += ev.content;
              setStreamed(live);
            } else if (ev.type === "game_done") {
              donePayload = ev;
            } else if (ev.type === "error") {
              throw new Error(String(ev.content || ev.error || "推演失败"));
            }
          } catch (e: unknown) {
            if (e instanceof Error && !e.message.includes("JSON")) throw e;
          }
        }
      }

      if (!donePayload) throw new Error("推演未正常结束，请重试");
      const rolled = donePayload.sectionRolled as { newSessionId?: string; newChapterId?: string; index?: number; title?: string } | undefined;
      const nextActiveId = String(rolled?.newSessionId || donePayload.activeSessionId || "");
      if (nextActiveId && nextActiveId !== currentSessionId) {
        setCurrentSessionId(nextActiveId);
        if (typeof window !== "undefined") {
          window.dispatchEvent(new CustomEvent("storyloom:session-rolled", {
            detail: {
              newSessionId: nextActiveId,
              newChapterId: rolled?.newChapterId,
              index: rolled?.index,
              title: rolled?.title,
            },
          }));
        }
      }
      const finalNarrative = String(donePayload.narrative || live || "").trim();
      const nextOpts = normalizeOptions(donePayload.options);
      const rollBadge = opts?.preRolled
        ? {
            d100: Number(opts.preRolled.d100 || 0),
            successRate: Number(opts.preRolled.successRate || 0),
            label: String(opts.preRolled.label || ""),
            tier: String(opts.preRolled.tier || ""),
          }
        : undefined;
      setTurns((prev) => [
        ...prev.slice(-9),
        {
          round: Number(donePayload.currentRound || (prev[prev.length - 1]?.round || 0) + 1),
          playerAction: clean,
          narrative: finalNarrative,
          ...(rollBadge ? { roll: rollBadge } : {}),
        },
      ]);
      setOptions(nextOpts);
      setDraft("");
      setStreamed("");
      setPendingAction("");
      onTurnDone?.(donePayload);
    } catch (e: unknown) {
      if ((e as { name?: string })?.name !== "AbortError") {
        setErr(e instanceof Error ? e.message : "推演失败");
      }
      setPendingAction("");
    } finally {
      setBusy(false);
    }
  };

  const runTurn = async (rawText: string, selectedOption?: number, opts?: { skipRoll?: boolean; target?: string }) => {
    const clean = rawText.trim();
    const activeId = currentSessionId || sessionId || "";
    if (!activeId || !clean || busy || diceState) return;
    const command=selectedOption==null?onSceneCommand?.(clean,opts?.target??activeTalkName??target):undefined;
    if(command){
      setBusy(true);
      try{if(await command)setDraft("")}finally{setBusy(false)}
      return;
    }
    if (opts?.skipRoll || selectedOption != null) {
      await dispatchAction(clean, { selectedOption, target: opts?.target, skipRoll: opts?.skipRoll });
      return;
    }
    let effectiveSaga = resolvedSagaId || sagaIdProp || "";
    setErr(null);
    setBusy(true);
    try {
      if (!effectiveSaga) {
        const sr = await fetch(`/api/game/state?sessionId=${encodeURIComponent(activeId)}`, { cache: "no-store" });
        if (sr.ok) {
          const sd = await sr.json().catch(() => null);
          const ssum = sd && typeof sd === "object" && sd.summary ? sd.summary : sd;
          if (typeof ssum?.sagaId === "string" && ssum.sagaId) {
            effectiveSaga = ssum.sagaId;
            setResolvedSagaId(effectiveSaga);
          }
        }
      }
      if (!effectiveSaga) {
        setBusy(false);
        await dispatchAction(clean, { target: opts?.target });
        return;
      }
      const r = await fetch("/api/game/roll", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sagaId: effectiveSaga,
          sessionId: activeId,
          actionType: "custom",
          actionText: clean,
          target: opts?.target ?? activeTalkName ?? target,
          ...(sceneLabel ? { scenePlace: sceneLabel } : {}),
          ...(townScene ? { townScene: true } : {}),
        }),
      });
      const j = await r.json().catch(() => null);
      if (!r.ok || !j?.ok) {
        setBusy(false);
        await dispatchAction(clean, { target: opts?.target });
        return;
      }
      if (j.skipped) {
        setBusy(false);
        await dispatchAction(clean, { target: opts?.target, skipRoll: true });
        return;
      }
      if (j.infeasible) {
        const alts = Array.isArray(j.alternatives) && j.alternatives.length
          ? `（建议：${j.alternatives.slice(0, 2).join("；")}）`
          : "";
        setErr(`${j.reason || "当前条件不足，无法执行此行动。"}${alts}`);
        setBusy(false);
        return;
      }
      const d100 = Number(j.d100 || 50);
      const successRate = Number(j.successRate ?? 50);
      const reasons = Array.isArray(j.reasons) ? j.reasons.map(String) : [];
      const pending: RollPending = {
        d100,
        tier: String(j.tier || (d100 <= successRate ? "success" : "fail")),
        label: String(j.label || (d100 <= successRate ? "成功" : "失败")),
        successRate,
        reasons,
        eventGist: String(j.eventGist || clean),
        attireTags: Array.isArray(j.attireTags) ? j.attireTags.map(String) : [],
        stakes: String(j.stakes || ""),
        stages: Array.isArray(j.stages) ? j.stages : [],
        rerollsLeft: typeof j.rerollsLeft === "number" ? j.rerollsLeft : undefined,
        rerollMax: typeof j.rerollMax === "number" ? j.rerollMax : undefined,
      };
      setBusy(false);
      setDiceState({ phase: "pending", pending, actionText: clean, target: opts?.target, rawRoll: j });
    } catch {
      setBusy(false);
      await dispatchAction(clean, { target: opts?.target });
    }
  };

  const confirmRoll = () => {
    if (!diceState || diceState.phase !== "pending") return;
    const { rawRoll, actionText, selectedOption, target: tgt } = diceState;
    const d100 = Number(rawRoll.d100 || 50);
    const successRate = Number(rawRoll.successRate ?? 50);
    setDiceState({ phase: "rolling", d100, successRate, actionText, selectedOption, target: tgt, rawRoll });
    rollTimerRef.current = window.setTimeout(() => {
      setDiceState({
        phase: "revealed",
        d100,
        successRate,
        label: String(rawRoll.label || (d100 <= successRate ? "成功" : "失败")),
        tier: String(rawRoll.tier || (d100 <= successRate ? "success" : "fail")),
        reasons: Array.isArray(rawRoll.reasons) ? rawRoll.reasons.map(String) : [],
        actionText,
        selectedOption,
        target: tgt,
        rawRoll,
      });
    }, 520);
  };

  const continueAfterRoll = () => {
    if (!diceState || diceState.phase !== "revealed") return;
    const { rawRoll, actionText, selectedOption, target: tgt } = diceState;
    setDiceState(null);
    void dispatchAction(actionText, { selectedOption, target: tgt, preRolled: rawRoll });
  };

  // 外层场景已确认的输入只送一次，重绘与失败不自动重发。
  const lastSubmission = useRef<typeof submittedAction>(null);
  useEffect(() => {
    if (!submittedAction || busy || lastSubmission.current === submittedAction || !(currentSessionId || sessionId)) return;
    lastSubmission.current = submittedAction;
    submittedAction.consume();
    void runTurn(submittedAction.text, undefined, { skipRoll: submittedAction.skipRoll, target: submittedAction.target });
  }, [submittedAction, busy, currentSessionId, sessionId]);
  if (!sessionId && !currentSessionId) return null;

  const isDark = theaterOpen || tone === "dark" || variant === "stage";
  const serifFont = 'Georgia, "Noto Serif SC", "Songti SC", "STSong", "Microsoft YaHei", serif';
  const mutedColor = isDark ? "#d6c3a4" : "#78634a";

  const renderPeopleChips = () => {
    if (!quickPeople.length) return null;
    const focused=townScene&&activeTalkName?quickPeople.find(p=>p.name===activeTalkName):undefined;
    const visible=focused?[focused,...quickPeople.filter(p=>p!==focused)]:quickPeople;
    return (
      <div
        data-testid="scene-play-people"
        style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 6 }}
      >
        {visible.slice(0, 7).map((p) => {
          const active = activeTalkName === p.name;
          const label = active ? "再点一下切回自由推演" : `点一下偏向与${p.name}对话（周围人仍可介入）`;
          if (townScene) {
            return (
              <span key={p.name} style={{ display: "inline-flex", alignItems: "center", gap: 2 }}>
                <button type="button" title={`查看${p.name}的角色卡`} aria-label={`查看${p.name}的角色卡`}
                  style={{ display: "inline-flex", alignItems: "center", padding: 4, cursor: "pointer" }}
                  onClick={() => requestCharacterCard(p.name, { name: p.name, role: p.title, age:p.age })}>
                  <MiniPersonAvatar name={p.name} avatarUrl={p.avatarUrl} />
                </button>
                <button type="button" title={label} aria-pressed={active} onClick={() => toggleTalkTarget(p.name)}
                  style={{ padding: "5px 8px", cursor: "pointer", fontSize: 14, color: active ? "#fff6e5" : isDark ? "#edd8b6" : "#38281b",
                    backgroundColor: active ? "rgba(140,51,38,0.85)" : isDark ? "rgba(20,15,11,0.62)" : "#efe4d0" }}>
                  {p.name} · {ageMark(p.age)}
                </button>
              </span>
            );
          }
          return (
            <button
              key={p.name}
              type="button"
              onClick={() => toggleTalkTarget(p.name)}
              title={label}
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 5,
                padding: "2px 9px 2px 3px",
                borderRadius: 999,
                fontSize: 12,
                cursor: "pointer",
                border: active
                  ? "1px solid #f0be6e"
                  : `1px solid ${isDark ? "rgba(218,182,126,0.34)" : "#c5ad89"}`,
                backgroundColor: active
                  ? "rgba(140,51,38,0.85)"
                  : isDark ? "rgba(20,15,11,0.62)" : "#efe4d0",
                color: active ? "#fff6e5" : isDark ? "#edd8b6" : "#38281b",
                transition: "all 0.14s",
              }}
            >
              <MiniPersonAvatar name={p.name} avatarUrl={p.avatarUrl} />
              <span>{p.name}</span>
            </button>
          );
        })}
      </div>
    );
  };

  const renderModeBadge = () => (
    <span
      data-testid="scene-play-mode"
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: 6,
        fontSize: 11.5,
        padding: "2px 9px",
        borderRadius: 999,
        border: activeTalkName
          ? "1px solid rgba(240,190,110,0.75)"
          : `1px solid ${isDark ? "rgba(218,182,126,0.3)" : "#c9b594"}`,
        backgroundColor: activeTalkName
          ? "rgba(140,51,38,0.78)"
          : isDark ? "rgba(22,16,12,0.5)" : "#efe4d0",
        color: activeTalkName ? "#fff5e0" : mutedColor,
      }}
    >
      <span>{activeTalkName ? `偏向对话 · ${activeTalkName}` : "自由推演"}</span>
      {activeTalkName && (
        <button
          type="button"
          onClick={clearTalkTarget}
          title="切回自由推演"
          style={{
            background: "transparent",
            border: "none",
            color: "#ffdfc0",
            cursor: "pointer",
            fontSize: 11,
            padding: 0,
            lineHeight: 1,
          }}
        >
          ✕
        </button>
      )}
    </span>
  );

  const renderOptionsRow = (compact = false) => {
    const showQuick = options.length === 0 && quickPrompts.length > 0;
    if (!options.length && !showQuick) return null;
    return (
      <div
        data-testid="scene-play-options"
        style={{
          display: "flex",
          flexDirection: compact ? "column" : "row",
          flexWrap: "wrap",
          gap: compact ? 5 : 7,
        }}
      >
        {options.map((opt) => (
          <button
            key={`${opt.index}-${opt.text.slice(0, 12)}`}
            type="button"
            disabled={busy}
            onClick={() => void runTurn(opt.text, opt.index)}
            style={{
              textAlign: "left",
              flex: compact ? "none" : "1 1 260px",
              padding: compact ? "6px 10px" : "8px 13px",
              fontSize: compact ? 12.5 : 13.5,
              lineHeight: 1.5,
              fontFamily: serifFont,
              border: `1px solid ${isDark ? "rgba(222,182,118,0.42)" : "#c5ad89"}`,
              backgroundColor: isDark ? "rgba(22,16,12,0.68)" : "#efe4d0",
              
              color: isDark ? "#faecd6" : "#2f2217",
              cursor: busy ? "wait" : "pointer",
              borderRadius: 4,
              textShadow: isDark ? "0 1px 3px rgba(0,0,0,0.65)" : "none",
            }}
          >
            <b style={{ color: isDark ? "#efc478" : "#8c3326", marginRight: 6 }}>{opt.index}.</b>
            {opt.text}
          </button>
        ))}
        {showQuick && quickPrompts.map((q) => (
          <button
            key={q}
            type="button"
            disabled={busy}
            onClick={() => void runTurn(q)}
            style={{
              fontSize: 12,
              padding: "4px 10px",
              border: `1px solid ${isDark ? "rgba(206,167,108,0.45)" : "#bda684"}`,
              backgroundColor: isDark ? "rgba(28,20,14,0.7)" : "#efe4d0",
              color: isDark ? "#f5e3c7" : "#433121",
              cursor: busy ? "wait" : "pointer",
              borderRadius: 3,
            }}
          >
            {q}
          </button>
        ))}
      </div>
    );
  };

  const renderFeedBody = (list: MiniTurn[], fullHeight: boolean) => (
    <>
      {list.map((t, i) => (
        <article
          key={`${t.round}-${i}`}
          style={{
            paddingBottom: fullHeight ? 14 : 10,
            marginBottom: fullHeight ? 14 : 10,
            borderBottom: `1px solid ${isDark ? "rgba(206,172,118,0.18)" : "rgba(170,145,110,0.28)"}`,
          }}
        >
          {t.playerAction && t.playerAction !== "（空过）" && (
            <div
              style={{
                fontSize: fullHeight ? 12.5 : 11.5,
                fontStyle: "italic",
                color: isDark ? "#e7cb9d" : "#7b5e3f",
                marginBottom: 6,
                paddingLeft: 9,
                borderLeft: `2px solid ${isDark ? "rgba(232,190,118,0.65)" : "#b38d62"}`,
                textShadow: isDark ? "0 1px 4px rgba(0,0,0,0.8)" : "none",
              }}
            >
              {t.playerAction}
              {t.roll && (
                <em className="scene-dice-badge">
                  骰点 {t.roll.d100} / {t.roll.successRate}% · {t.roll.label}
                </em>
              )}
            </div>
          )}
          <div style={{ fontFamily: serifFont, fontSize: fullHeight ? 17.5 : 14.5 }}>
            {renderProseParagraphs(t.narrative, isDark)}
          </div>
        </article>
      ))}
      {busy && (
        <article style={{ paddingBottom: 8 }}>
          {pendingAction && (
            <div
              style={{
                fontSize: fullHeight ? 12.5 : 11.5,
                fontStyle: "italic",
                color: isDark ? "#f0cfa0" : "#8c3326",
                marginBottom: 6,
                paddingLeft: 9,
                borderLeft: "2px solid #c9835b",
              }}
            >
              {pendingAction}
            </div>
          )}
          <div style={{ fontFamily: serifFont, fontSize: fullHeight ? 17.5 : 14.5 }}>
            {streamed
              ? renderProseParagraphs(streamed, isDark)
              : <p style={{ margin: 0, color: mutedColor }}>正在承接上文推演…</p>}
          </div>
        </article>
      )}
      {!busy && list.length === 0 && (
        <div style={{ fontSize: 14, color: mutedColor, fontFamily: serifFont, textShadow: isDark ? "0 1px 4px rgba(0,0,0,0.8)" : "none" }}>
          暂未读到正文记录；直接输入意图即可承接上文开始推演。
        </div>
      )}
    </>
  );

  const renderInputForm = (large = false) => {
    const dynPlaceholder = scopedScene && activeTalkName ? `对${activeTalkName}说……` : activeTalkName
      ? `与${activeTalkName}说话或互动（同源推演，周围人也会听见并可能介入）…`
      : placeholder;
    return (
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void runTurn(draft);
        }}
        style={{ display: "flex", gap: 8, alignItems: "stretch" }}
      >
        <input
          type="text"
          value={draft}
          disabled={busy}
          onChange={(e) => setDraft(e.target.value)}
          placeholder={dynPlaceholder}
          style={{
            flex: 1,
            minWidth: 0,
            padding: large ? "10px 14px" : "8px 11px",
            fontSize: large ? 15 : 13.5,
            fontFamily: serifFont,
            border: `1px solid ${isDark ? "rgba(218,180,122,0.5)" : "#bda684"}`,
            backgroundColor: isDark ? "rgba(12,9,7,0.78)" : "#fffdf8",
            color: isDark ? "#f9f1e2" : "#2a1e14",
            outline: "none",
            borderRadius: 4,
          }}
        />
        <button
          type="submit"
          disabled={busy || !draft.trim()}
          style={{
            padding: large ? "10px 22px" : "8px 16px",
            fontSize: large ? 14.5 : 13,
            fontWeight: 600,
            border: "1px solid #a04433",
            backgroundColor: busy || !draft.trim() ? "rgba(111,74,67,0.78)" : "rgba(140,51,38,0.92)",
            color: "#fff8ee",
            cursor: busy || !draft.trim() ? "not-allowed" : "pointer",
            whiteSpace: "nowrap",
            borderRadius: 4,
          }}
        >
          {busy ? "推演中…" : activeTalkName ? "对话推演" : "推演"}
        </button>
      </form>
    );
  };

  // 整页阅读挂在 body 上，避免被各场景的遮罩、裁剪和层级影响。
  const reader = (full: boolean) => (
    <section className={"scene-ink" + (full ? " scene-full" : "")}
      role={full ? "dialog" : undefined} aria-modal={full || undefined}
      aria-label={sceneLabel + (full ? " · 全屏推演" : " · 正文推演")}
      data-variant={full ? "theater" : "stage"}
      data-testid={full ? "scene-play-theater" : "scene-play-bar"}
      style={{"--ink-size": fontSize + "px"} as React.CSSProperties}>
      {full && backdropImage && <img alt="" className="scene-original" src={backdropImage}/>}
      <div className="scene-cap">
        <div className="scene-location">
          <strong>{sceneLabel}</strong>
          {full && sceneTime && <span>{sceneTime}</span>}
        </div>
        <div className="scene-tools">
          {full && <>
            <button type="button" aria-label="缩小字号" disabled={fontSize<=16} onClick={()=>setFontSize(n=>n-2)}>字−</button>
            <button type="button" aria-label="放大字号" disabled={fontSize>=30} onClick={()=>setFontSize(n=>n+2)}>字＋</button>
            <button type="button" aria-pressed={clearView} onClick={()=>setClearView(v=>!v)}>{clearView?"看文":"赏景"}</button>
          </>}
          <button type="button" ref={full?exitRef:expandRef} aria-label={full?"退出全屏":"全屏大画布"}
            onClick={()=>{setClearView(false);setTheaterOpen(!full)}}>
            {full ? "退出全屏" : "全屏阅读"}
          </button>
        </div>
      </div>
      <div className="scene-scroll" ref={full?theaterScrollRef:scrollRef} hidden={full&&clearView}
        onScroll={e=>{const n=e.currentTarget; follow.current=n.scrollHeight-n.scrollTop-n.clientHeight<70;}}
        tabIndex={0} aria-label="当前场景正文">
        <div className="scene-page">
          {!turns.length && !busy && localHistory ?
            <div className="scene-intro">
              <p>{sceneHint || "四下静了片刻。"}</p>
              {scenePeople && <span>{scenePeople}</span>}
            </div> : renderFeedBody(full ? turns : turns.slice(-5),true)}
        </div>
      </div>
      <div className="scene-command" hidden={full&&clearView}>
        {err && <div className="scene-alert" role="alert">{err}</div>}
        <div className="scene-cast">{activeTalkName && renderModeBadge()}{renderPeopleChips()}
        {townScene && !busy && options.length>0 &&
          <button className="scene-listen" type="button" onClick={()=>void runTurn("留意此地的动静，看看有什么意外的事。")}>留意动静</button>}
        </div>
        {renderOptionsRow(false)}
        {renderInputForm(true)}
      </div>
    </section>
  );
  const renderDiceOverlay = () => {
    if (!diceState || typeof document === "undefined") return null;
    return createPortal(
      <div
        className="dice-stage"
        data-layer="scene-dice"
        role="dialog"
        aria-modal="true"
        aria-label={diceState.phase === "pending" ? "掷骰前裁定" : "掷骰结果"}
      >
        <div className="dice-card">
          {diceState.phase === "pending" && (
            <RollPendingView
              pending={diceState.pending}
              onConfirm={confirmRoll}
              onEdit={() => {
                setDraft(diceState.actionText);
                setDiceState(null);
              }}
              onCancel={() => setDiceState(null)}
            />
          )}
          {diceState.phase === "rolling" && (
            <>
              <RollingDiceBox />
              <div style={{ fontSize: 13, color: "#78634a" }}>正在掷骰……</div>
            </>
          )}
          {diceState.phase === "revealed" && (
            <>
              <DiceCubes3D rolling={false} d100={diceState.d100} successRate={diceState.successRate} />
              <RollTracePanel
                d100={diceState.d100}
                successRate={diceState.successRate}
                label={diceState.label}
                reasons={diceState.reasons}
                actionText={diceState.actionText}
                compact
              />
              <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
                <button type="button" onClick={() => { setDraft(diceState.actionText); setDiceState(null); }}>改声明</button>
                <button type="button" className="btn-primary" onClick={continueAfterRoll}>继续推演</button>
              </div>
            </>
          )}
        </div>
      </div>,
      document.body,
    );
  };
  if (theaterOpen && typeof document !== "undefined") return <>{createPortal(reader(true), document.body)}{renderDiceOverlay()}</>;
  if (variant === "stage") return <>{reader(false)}{renderDiceOverlay()}</>;

  // ── 形态 B：面板内嵌舒展版（带完整正文 + 真实选项 + 头像偏向 + 一键全屏 GalGame 大画布）──
  const boxStyle: React.CSSProperties = isDark
    ? {
        border: "1px solid #8a6b45",
        backgroundColor: "#1b140f",
        color: "#f3e5cf",
        padding: 12,
        display: "flex",
        flexDirection: "column",
        gap: 8,
      }
    : {
        border: "1px solid #c9b594",
        backgroundColor: "#f8f2e7",
        color: "#2e241b",
        padding: 12,
        display: "flex",
        flexDirection: "column",
        gap: 8,
        marginTop: 8,
      };

  return (
    <>
      <section
        aria-label={`${sceneLabel} · 同源推演`}
        data-testid="scene-play-bar"
        data-variant="inline"
        style={boxStyle}
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            <strong style={{ fontSize: 13, fontFamily: serifFont, letterSpacing: "0.03em" }}>
              {sceneLabel}
            </strong>
            {renderModeBadge()}
          </div>
          <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
            <button
              type="button"
              onClick={() => setExpanded((v) => !v)}
              style={{ fontSize: 11.5, color: mutedColor, background: "transparent", border: "none", cursor: "pointer" }}
            >
              {expanded ? "收起" : `看正文 (${turns.length})`}
            </button>
            <button
              type="button"
              onClick={() => setTheaterOpen(true)}
              style={{
                fontSize: 11.5,
                padding: "2px 9px",
                border: `1px solid ${isDark ? "#b38a57" : "#b3946a"}`,
                backgroundColor: isDark ? "#332419" : "#ebe0cb",
                color: isDark ? "#fae4c0" : "#3a291a",
                cursor: "pointer",
                borderRadius: 3,
              }}
            >
              展开大画布
            </button>
          </div>
        </div>

        {(expanded || busy || streamed) && (
          <div
            ref={scrollRef}
            style={{
              maxHeight: 340,
              overflowY: "auto",
              padding: "8px 6px",
              scrollbarWidth: "thin",
              scrollbarColor: isDark ? "rgba(180,145,100,0.45) rgba(18,13,10,0.4)" : "rgba(150,120,85,0.45) rgba(244,235,217,0.5)",
              borderTop: `1px solid ${isDark ? "#3c2f23" : "#e2d4bc"}`,
              borderBottom: `1px solid ${isDark ? "#3c2f23" : "#e2d4bc"}`,
            }}
          >
            {renderFeedBody(turns.slice(-3), false)}
          </div>
        )}

        {err && (
          <div role="alert" style={{ fontSize: 12, color: isDark ? "#ffb0a3" : "#9b2a1e" }}>
            {err}
          </div>
        )}

        {renderPeopleChips()}
        {renderOptionsRow(true)}
        {renderInputForm(false)}
      </section>
      {renderDiceOverlay()}
    </>
  );
}
