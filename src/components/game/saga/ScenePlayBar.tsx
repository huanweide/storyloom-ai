"use client";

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
 *   4. GalGame 沉浸视觉：文字直接浮在场地背景图渐变衬底上，不闷死黑盒、不挡上方画卷。
 *   5. 自然承接：绝不把场景名硬拼进玩家 actionText，仅作轻量 scenePlace 传给后端。
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { stripProtocolBlocks } from "@/core/game/narrative-stream-filter";

interface MiniOption {
  index: number;
  text: string;
}

interface MiniTurn {
  round: number;
  playerAction: string;
  narrative: string;
}

export interface ScenePersonChip {
  name: string;
  avatarUrl?: string;
  title?: string;
}

export interface ScenePlayBarProps {
  sessionId: string | null | undefined;
  /** 当前所在场景/地区名（仅作轻量认知传给后端 scenePlace，不硬拼进玩家输入） */
  sceneLabel: string;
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
  /** 外部递增信号：触发一键展开全屏大画布（不滚屏直达） */
  openTheaterNonce?: number;
  /** 一轮推演完成后的回调（通知父面板刷新背包/状态/好感） */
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
  sceneLabel,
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
  openTheaterNonce,
  onTurnDone,
}: ScenePlayBarProps) {
  const [currentSessionId, setCurrentSessionId] = useState<string>(sessionId || "");
  const [localTalkTarget, setLocalTalkTarget] = useState<string | null>(null);
  const [turns, setTurns] = useState<MiniTurn[]>([]);
  const [options, setOptions] = useState<MiniOption[]>([]);
  const [draft, setDraft] = useState(defaultDraft);
  const [busy, setBusy] = useState(false);
  const [streamed, setStreamed] = useState("");
  const [pendingAction, setPendingAction] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [expanded, setExpanded] = useState(variant === "stage");
  const [theaterOpen, setTheaterOpen] = useState(false);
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
    if (defaultDraft) setDraft(defaultDraft);
  }, [defaultDraft]);

  useEffect(() => {
    if (openTheaterNonce && openTheaterNonce > 0) setTheaterOpen(true);
  }, [openTheaterNonce]);

  useEffect(() => {
    if (!theaterOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setTheaterOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [theaterOpen]);

  const loadRecent = useCallback(async () => {
    if (!currentSessionId) return;
    try {
      const r = await fetch(`/api/game/state?sessionId=${encodeURIComponent(currentSessionId)}`, { cache: "no-store" });
      if (!r.ok) return;
      const d = await r.json().catch(() => null);
      const sum = (d && typeof d === "object" && d.summary && typeof d.summary === "object") ? d.summary : d;
      const list = Array.isArray(sum?.turns) ? (sum.turns as MiniTurn[]) : [];
      const valid = list.filter((t) => String(t?.narrative || "").trim().length > 0);
      setTurns(valid.slice(-10));
      const opts = normalizeOptions(sum?.options);
      if (opts.length) setOptions(opts);
    } catch {
      /* 静默容错，不影响当前面板 */
    }
  }, [currentSessionId]);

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

  const runTurn = async (rawText: string, selectedOption?: number) => {
    const clean = rawText.trim();
    const activeId = currentSessionId || sessionId || "";
    if (!activeId || !clean || busy) return;
    setBusy(true);
    setErr(null);
    setStreamed("");
    setPendingAction(clean);
    setExpanded(true);

    const ac = new AbortController();
    abortRef.current = ac;
    const effectiveTarget = activeTalkName || target;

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
      setTurns((prev) => [
        ...prev.slice(-9),
        {
          round: Number(donePayload.currentRound || (prev[prev.length - 1]?.round || 0) + 1),
          playerAction: clean,
          narrative: finalNarrative,
        },
      ]);
      if (nextOpts.length) setOptions(nextOpts);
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

  if (!sessionId && !currentSessionId) return null;

  const isDark = tone === "dark" || variant === "stage";
  const serifFont = 'Georgia, "Noto Serif SC", "Songti SC", "STSong", "Microsoft YaHei", serif';
  const mutedColor = isDark ? "#d6c3a4" : "#78634a";

  const renderPeopleChips = () => {
    if (!quickPeople.length) return null;
    return (
      <div
        data-testid="scene-play-people"
        style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 6 }}
      >
        {quickPeople.slice(0, 7).map((p) => {
          const active = activeTalkName === p.name;
          return (
            <button
              key={p.name}
              type="button"
              onClick={() => toggleTalkTarget(p.name)}
              title={active ? `再点一下切回自由推演` : `点一下偏向与${p.name}对话（周围人仍可介入）`}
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
              backdropFilter: isDark ? "blur(4px)" : undefined,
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
    const dynPlaceholder = activeTalkName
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

  const renderTheaterOverlay = () => {
    if (!theaterOpen) return null;
    return (
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`${sceneLabel} · GalGame 大画幅推演`}
        style={{
          position: "fixed",
          inset: 0,
          zIndex: 2200,
          backgroundColor: "#0a0807",
          display: "flex",
          flexDirection: "column",
          overflow: "hidden",
        }}
      >
        {backdropImage && (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={backdropImage}
            alt=""
            aria-hidden="true"
            style={{
              position: "absolute",
              inset: 0,
              width: "100%",
              height: "100%",
              objectFit: "cover",
              opacity: isDark ? 0.56 : 0.24,
              pointerEvents: "none",
            }}
          />
        )}
        <div
          style={{
            position: "relative",
            zIndex: 2,
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            padding: "12px 24px",
            background: "linear-gradient(180deg, rgba(12,9,7,0.82), rgba(12,9,7,0))",
            color: "#f5e4c8",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
            <span style={{ fontFamily: serifFont, fontSize: 16.5, fontWeight: 700, letterSpacing: "0.05em", textShadow: "0 1px 6px rgba(0,0,0,0.85)" }}>
              {sceneLabel}
            </span>
            {renderModeBadge()}
            <span style={{ fontSize: 12, color: "#cbb79a" }}>共 {turns.length} 轮</span>
          </div>
          <button
            type="button"
            onClick={() => setTheaterOpen(false)}
            style={{
              padding: "5px 15px",
              fontSize: 13,
              border: "1px solid rgba(218,180,122,0.55)",
              backgroundColor: "rgba(32,22,16,0.78)",
              color: "#f6e5c8",
              cursor: "pointer",
              borderRadius: 4,
            }}
          >
            收起 ✕
          </button>
        </div>
        <div
          ref={theaterScrollRef}
          style={{
            position: "relative",
            zIndex: 2,
            flex: 1,
            overflowY: "auto",
            padding: "24px max(28px, 8vw) 16px",
            scrollbarWidth: "thin",
            scrollbarColor: "rgba(206,167,108,0.45) transparent",
            background: isDark
              ? "linear-gradient(180deg, rgba(10,8,7,0.08) 0%, rgba(10,8,7,0.58) 28%, rgba(10,8,7,0.82) 100%)"
              : "linear-gradient(180deg, rgba(250,245,235,0.62) 0%, rgba(246,238,224,0.88) 40%, rgba(244,235,217,0.95) 100%)",
          }}
        >
          {renderFeedBody(turns, true)}
        </div>
        <div
          style={{
            position: "relative",
            zIndex: 2,
            padding: "10px max(24px, 8vw) 18px",
            background: isDark ? "rgba(10,8,7,0.84)" : "rgba(244,235,217,0.95)",
            display: "flex",
            flexDirection: "column",
            gap: 8,
          }}
        >
          {err && <div role="alert" style={{ fontSize: 12.5, color: isDark ? "#ffb0a3" : "#9b2a1e" }}>{err}</div>}
          {renderPeopleChips()}
          {renderOptionsRow(false)}
          {renderInputForm(true)}
        </div>
      </div>
    );
  };

  // ── 形态 A：GalGame 无边框浮字舞台（直接铺在场地背景图上，文字浮于渐暗墨底，上方画卷全透出）──
  if (variant === "stage") {
    return (
      <>
        <section
          aria-label={`${sceneLabel} · 正文推演`}
          data-testid="scene-play-bar"
          data-variant="stage"
          style={{
            position: "relative",
            zIndex: 4,
            flex: 1,
            minHeight: 0,
            display: "flex",
            flexDirection: "column",
            justifyContent: "flex-end",
            color: "#f5ebd8",
            overflow: "hidden",
            background: "linear-gradient(180deg, rgba(10,8,7,0.0) 0%, rgba(10,8,7,0.22) 18%, rgba(10,8,7,0.62) 48%, rgba(10,8,7,0.86) 100%)",
          }}
        >
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              padding: "8px 26px 4px",
              gap: 10,
              flexWrap: "wrap",
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
              <span style={{ fontFamily: serifFont, color: "#f8e2bd", fontWeight: 700, fontSize: 14, textShadow: "0 1px 6px rgba(0,0,0,0.9)" }}>
                {sceneLabel}
              </span>
              {renderModeBadge()}
              {renderPeopleChips()}
            </div>
            <button
              type="button"
              onClick={() => setTheaterOpen(true)}
              style={{
                fontSize: 12,
                padding: "3px 11px",
                border: "1px solid rgba(218,180,122,0.5)",
                backgroundColor: "rgba(24,17,12,0.62)",
                color: "#f6e0ba",
                cursor: "pointer",
                borderRadius: 4,
              }}
            >
              全屏大画布
            </button>
          </div>
          <div
            ref={scrollRef}
            style={{
              flex: 1,
              minHeight: 180,
              maxHeight: "62vh",
              overflowY: "auto",
              padding: "10px max(24px, 5vw) 8px",
              scrollbarWidth: "thin",
              scrollbarColor: "rgba(206,167,108,0.45) transparent",
            }}
          >
            {renderFeedBody(turns.slice(-5), true)}
          </div>
          <div
            style={{
              padding: "8px max(22px, 5vw) 14px",
              display: "flex",
              flexDirection: "column",
              gap: 8,
            }}
          >
            {err && <div role="alert" style={{ fontSize: 12.5, color: "#ffb0a3" }}>{err}</div>}
            {renderOptionsRow(false)}
            {renderInputForm(true)}
          </div>
        </section>
        {renderTheaterOverlay()}
      </>
    );
  }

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
      {renderTheaterOverlay()}
    </>
  );
}
