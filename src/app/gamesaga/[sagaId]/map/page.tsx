"use client";

/**
 * 地图 · 独立页（方案 A 重构 · 2026-12-24）——外接 URL 入口。
 *
 *   /gamesaga/[sagaId]/map            → 自动落到最近玩的那一局（与游戏页同一套挑法）
 *   /gamesaga/[sagaId]/map?session=x  → 直接看指定局
 *
 * 相比旧版的三项关键修复：
 *   1. 与游戏页弹层共用同一个 SagaMapFull（单数据源嵌套树，首屏 0 LLM，秒开）；
 *   2. 「前往」显式携带 travelTo: name（不再只发 actionText 靠正则猜）；
 *   3. 真正按行解析 SSE 流：遇到 {type:"error"} 或未收到 game_done 时，
 *      留在遮罩上显示真实错误并允许重试，绝不再假装「走完了」整页跳回。
 */

import { useEffect, useMemo, useRef, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import { SagaMapFull } from "@/components/game/saga/SagaMapFull";

interface ChapterLite {
  index: number;
  status: string;
  sessions?: Array<{ id: string; status: string; updatedAt: string }>;
  sessionId?: string | null;
  sessionStatus?: string | null;
  sessionUpdatedAt?: string | null;
}

export default function SagaMapPage() {
  const { sagaId } = useParams<{ sagaId: string }>();
  const router = useRouter();
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "empty">("loading");
  const [sagaTitle, setSagaTitle] = useState("");
  const [going, setGoing] = useState<{
    name: string;
    hint?: string;
    text: string;
    stage: string;
    error?: string;
  } | null>(null);
  const goingRef = useRef(false);

  useEffect(() => {
    const sp = new URLSearchParams(window.location.search);
    const direct = (sp.get("session") || "").trim();
    if (direct) {
      setSessionId(direct);
      setState("ready");
      return;
    }
    let dead = false;
    (async () => {
      try {
        const r = await fetch(`/api/game/saga/${encodeURIComponent(sagaId)}`);
        const d = await r.json();
        if (dead) return;
        const saga = d?.saga || d;
        setSagaTitle(String(saga?.title || ""));
        const chapters: ChapterLite[] = Array.isArray(saga?.chapters) ? saga.chapters : [];
        const rows = chapters.flatMap((c) => {
          const list = Array.isArray(c.sessions) ? c.sessions : [];
          if (list.length) return list.map((s) => ({ ...s, chapterStatus: c.status }));
          return c.sessionId
            ? [
                {
                  id: c.sessionId,
                  status: c.sessionStatus || "active",
                  updatedAt: c.sessionUpdatedAt || "",
                  chapterStatus: c.status,
                },
              ]
            : [];
        });
        const live = rows.filter((s) => s.chapterStatus !== "archived" && s.status !== "archived");
        const pick =
          live.sort((a, b) => (b.updatedAt || "").localeCompare(a.updatedAt || ""))[0] ||
          rows.sort((a, b) => (b.updatedAt || "").localeCompare(a.updatedAt || ""))[0];
        if (pick?.id) {
          setSessionId(pick.id);
          setState("ready");
        } else {
          setState("empty");
        }
      } catch {
        if (!dead) setState("empty");
      }
    })();
    return () => {
      dead = true;
    };
  }, [sagaId]);

  const backHref = useMemo(() => `/gamesaga/${sagaId}`, [sagaId]);

  if (state === "loading") {
    return (
      <div className="flex min-h-screen items-center justify-center" style={{ background: "#F2EAD9" }}>
        <p className="font-serif text-[13px]" style={{ color: "#7C7161" }}>
          正在铺开地图…
        </p>
      </div>
    );
  }

  if (state === "empty" || !sessionId) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-3" style={{ background: "#F2EAD9" }}>
        <p className="font-serif text-[14px]" style={{ color: "#1F1B15" }}>
          {sagaTitle ? `《${sagaTitle}》` : "这本世界书"}还没有开过局——地图跟着正文长，先玩起来。
        </p>
        <Link
          href={backHref}
          className="border px-4 py-1.5 text-[13px]"
          style={{ borderColor: "rgba(126,104,72,.4)", color: "#9B3A2C" }}
        >
          回到游戏本
        </Link>
      </div>
    );
  }

  const goDirectly = async (name: string, hint?: string) => {
    if (!sessionId || goingRef.current) return;
    const text = `前往${name}${hint ? `（${hint}）` : ""}`;
    goingRef.current = true;
    setGoing({ name, hint, text, stage: "正在推演这一程——正文生成中…" });
    try {
      const res = await fetch("/api/game/action", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sessionId,
          actionType: "custom",
          actionText: text,
          travelTo: name,
        }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        goingRef.current = false;
        setGoing({
          name,
          hint,
          text,
          stage: "这一步没能走成",
          error: String((err as any)?.reason || (err as any)?.error || `请求失败（${res.status}）`).slice(0, 300),
        });
        return;
      }

      // 完整解析 SSE 流：绝不吞 error 事件
      let sseError = "";
      let gotDone = false;
      let streamedChars = 0;
      const handleLine = (line: string) => {
        if (!line.startsWith("data: ")) return;
        let ev: any = null;
        try {
          ev = JSON.parse(line.slice(6));
        } catch {
          return;
        }
        if (ev?.type === "token") {
          streamedChars += String(ev.content || "").length;
          setGoing((g) =>
            g && !g.error ? { ...g, stage: `正在书写这一程…（已生成 ${streamedChars} 字）` } : g
          );
        } else if (ev?.type === "game_done" || ev?.type === "start_done") {
          gotDone = true;
        } else if (ev?.type === "error") {
          sseError = String(ev.content || ev.error || "推演过程发生错误").slice(0, 300);
        }
      };

      if (res.body) {
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split("\n");
          buffer = lines.pop() || "";
          for (const line of lines) handleLine(line);
        }
        if (buffer.trim()) handleLine(buffer.trim());
      } else {
        const raw = await res.text();
        for (const line of raw.split("\n")) handleLine(line);
      }

      if (sseError || !gotDone) {
        goingRef.current = false;
        setGoing({
          name,
          hint,
          text,
          stage: "这一步没能走成",
          error: sseError || "服务端提前结束了响应，未收到完成回执",
        });
        return;
      }

      setGoing((g) => (g ? { ...g, stage: "这一程走完了——正在回到故事看正文…" } : g));
      router.push(backHref);
      router.refresh();
    } catch (e: any) {
      goingRef.current = false;
      setGoing({
        name,
        hint,
        text,
        stage: "网络断了，这一步没走成",
        error: String(e?.message || e).slice(0, 200),
      });
    }
  };

  return (
    <>
      <SagaMapFull
        open
        onClose={() => router.push(backHref)}
        sessionId={sessionId}
        sagaId={sagaId}
        currentPlace=""
        round={0}
        closeOnGoto={false}
        gotoBusy={!!going && !going.error}
        onGoto={(name, hint) => {
          void goDirectly(name, hint);
        }}
      />
      {going && (
        <div className="em-going" role="dialog" aria-label="地图前往 · 正在推演" data-going="1">
          <div className="em-going-card">
            <p className="em-going-t">前 往 · 推 演</p>
            <p className="em-going-act">{going.text}</p>
            <p className="em-going-stage" role="status" aria-live="polite">
              {going.stage}
            </p>
            {going.error ? (
              <>
                <p className="em-going-err" role="alert">
                  {going.error}
                </p>
                <div className="em-going-row">
                  <button
                    type="button"
                    className="em-going-btn"
                    onClick={() => {
                      const { name, hint } = going;
                      setGoing(null);
                      goingRef.current = false;
                      void goDirectly(name, hint);
                    }}
                  >
                    再试一次
                  </button>
                  <button
                    type="button"
                    className="em-going-link"
                    onClick={() => {
                      setGoing(null);
                      goingRef.current = false;
                    }}
                  >
                    留在地图
                  </button>
                  <Link className="em-going-link" href={backHref}>
                    回故事
                  </Link>
                </div>
              </>
            ) : (
              <p className="em-going-sub">写完后会自动带你回到故事页，直接看这一程的正文与回执。</p>
            )}
          </div>
        </div>
      )}
    </>
  );
}
