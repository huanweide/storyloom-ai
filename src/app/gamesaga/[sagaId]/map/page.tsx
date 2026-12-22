"use client";

/**
 * 地图 · 独立页（2026-12-02）——地图的外接前端入口。
 *
 * 用户令：「把地图也放出来，外接也有一个前端入口」。过去全屏地图只能从
 * 游戏页 → 行囊抽屉 → 地图页签 → 展开地图，四跳才到；现在一个 URL 直接到：
 *
 *   /gamesaga/[sagaId]/map            → 自动落到最近玩的那一局（与游戏页同一套挑法）
 *   /gamesaga/[sagaId]/map?session=x  → 直接看指定局
 *
 * v3.40.0：地图上的「前往」不再把目的地填回游戏页输入框（以前还常被草稿恢复冲掉），
 * 而是**就在这里直接推演**：POST /api/game/action（actionType:"custom"，
 * actionText:"前往某处（提示词）"），等正文这一回合写完再整页回到故事页看结果。
 * 推演仍走同一套回合机器（服务端 /api/game/action），地图页只是多了一个出发口。
 * 等推演时盖一层「正在推演」的回执（.em-going），失败 / 被拦下会显示原因并可再试一次。
 */

import { useEffect, useMemo, useRef, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import { ExploreMap } from "@/components/game/saga/ExploreMap";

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
  const [going, setGoing] = useState<{ name: string; hint?: string; text: string; stage: string; error?: string } | null>(null);
  const goingRef = useRef(false);

  useEffect(() => {
    // URL 里带了局就直接用（从游戏页顶栏「地图」进来都带着）
    const sp = new URLSearchParams(window.location.search);
    const direct = (sp.get("session") || "").trim();
    if (direct) {
      setSessionId(direct);
      setState("ready");
      return;
    }
    // 没带就自己挑：最近更新、还活着（未归档）的那一局——与游戏页「接着玩」同一套偏好
    let dead = false;
    (async () => {
      try {
        const r = await fetch(`/api/game/saga/${encodeURIComponent(sagaId)}`);
        const d = await r.json();
        if (dead) return;
        const saga = d?.saga || d;
        setSagaTitle(String(saga?.title || ""));
        const chapters: ChapterLite[] = Array.isArray(saga?.chapters) ? saga.chapters : [];
        // 详情接口把最近一局拍平成 sessionId/sessionStatus/...，不再返回 sessions 数组；
        // 这里兼容新旧两种结构，否则无 ?session= 的地图入口永远误判“没开过局”。
        const rows = chapters.flatMap((c) => {
          const list = Array.isArray(c.sessions) ? c.sessions : [];
          if (list.length) return list.map((s) => ({ ...s, chapterStatus: c.status }));
          return c.sessionId ? [{
            id: c.sessionId,
            status: c.sessionStatus || "active",
            updatedAt: c.sessionUpdatedAt || "",
            chapterStatus: c.status,
          }] : [];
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
    setGoing({ name, hint, text, stage: "正在推演这一程——正文生成中…（不必回输入框，等一会儿就好）" });
    try {
      const res = await fetch("/api/game/action", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId, actionType: "custom", actionText: text }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        goingRef.current = false;
        setGoing({
          name, hint, text,
          stage: "这一步没能走成",
          error: String((err as any)?.reason || (err as any)?.error || `请求失败（${res.status}）`).slice(0, 300),
        });
        return;
      }
      if (res.body) {
        const reader = res.body.getReader();
        for (;;) {
          const { done } = await reader.read();
          if (done) break;
        }
      } else {
        await res.text();
      }
      setGoing((g) => (g ? { ...g, stage: "这一程走完了——正在回到故事看正文…" } : g));
      window.location.href = backHref;
    } catch (e: any) {
      goingRef.current = false;
      setGoing({ name, hint, text, stage: "网络断了，这一步没走成", error: String(e?.message || e).slice(0, 200) });
    }
  };

  return (
    <>
      <ExploreMap
        open
        autoHierarchy
        onClose={() => router.push(backHref)}
        sessionId={sessionId}
        sagaId={sagaId}
        onGoto={(name, hint) => { void goDirectly(name, hint); }}
      />
      {going && (
        <div className="em-going" role="dialog" aria-label="地图前往 · 正在推演" data-going="1">
          <div className="em-going-card">
            <p className="em-going-t">前 往 · 推 演</p>
            <p className="em-going-act">{going.text}</p>
            <p className="em-going-stage" role="status" aria-live="polite">{going.stage}</p>
            {going.error ? (
              <>
                <p className="em-going-err" role="alert">{going.error}</p>
                <div className="em-going-row">
                  <button type="button" className="em-going-btn" onClick={() => { const { name, hint } = going; setGoing(null); goingRef.current = false; void goDirectly(name, hint); }}>再试一次</button>
                  <Link className="em-going-link" href={backHref}>先回故事</Link>
                </div>
              </>
            ) : (
              <p className="em-going-sub">不用再回输入框补字——写完了会带你回到故事，直接看这一程的正文与回执。</p>
            )}
          </div>
        </div>
      )}
    </>
  );
}
