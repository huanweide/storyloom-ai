"use client";

/**
 * 「自」里的作者权面板：一句话立设定（2027-01-01）。
 *
 * 后端早已齐了——declare-fact.ts 的校验、/api/game/extensions 的 addFact / removeFact、
 * 存档封顶 30 条、下一轮组装提示词时注入（game-prompts.ts 的 buildDeclaredFactsContext）——
 * 只差游戏界面里一扇门，玩家一条都用不上。这里直接读写同一个 /extensions 接口：
 * 不消耗回合、不替玩家推进剧情，写下的句子从下一轮起被当作既有事实；
 * 写歪了、想收回，随时点「撤销」。
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { validateDeclaredFact } from "@/core/game/declare-fact";
import type { DeclaredFact } from "@/core/game/types";

interface ExtensionsResponse {
  ok?: boolean;
  error?: string;
  extensions?: {
    declaredFacts?: DeclaredFact[];
  };
}

interface Props {
  sessionId: string | null;
  /** 回合变化后重读：声明可能被别处改过。 */
  round: number;
  disabled?: boolean;
}

export function DeclaredFactsPanel({ sessionId, round, disabled }: Props) {
  const [facts, setFacts] = useState<DeclaredFact[]>([]);
  const [text, setText] = useState("");
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** 切章 / 连续回合会并发多个读取；只允许最后一次请求、当前会话回写界面。 */
  const requestSeq = useRef(0);
  const sessionRef = useRef(sessionId);
  sessionRef.current = sessionId;

  const load = useCallback(async () => {
    const seq = ++requestSeq.current;
    if (!sessionId) {
      setFacts([]);
      return;
    }
    setLoading(true);
    try {
      const res = await fetch(`/api/game/extensions?sessionId=${encodeURIComponent(sessionId)}`);
      const data: ExtensionsResponse = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) throw new Error(data.error || "读取设定失败");
      if (seq !== requestSeq.current || sessionRef.current !== sessionId) return;
      setFacts(Array.isArray(data.extensions?.declaredFacts) ? data.extensions!.declaredFacts! : []);
      setError(null);
    } catch (e) {
      if (seq !== requestSeq.current || sessionRef.current !== sessionId) return;
      setError(e instanceof Error ? e.message : "读取设定失败");
    } finally {
      if (seq === requestSeq.current && sessionRef.current === sessionId) setLoading(false);
    }
  }, [sessionId]);

  useEffect(() => {
    void load();
    return () => { requestSeq.current += 1; };
  }, [load, round]);

  const post = async (op: "addFact" | "removeFact", body: Record<string, unknown>) => {
    if (!sessionId || busy || disabled) return null;
    const seq = ++requestSeq.current;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/game/extensions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId, op, ...body }),
      });
      const data: ExtensionsResponse = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) throw new Error(data.error || "设定没有保存");
      const next = Array.isArray(data.extensions?.declaredFacts) ? data.extensions!.declaredFacts! : [];
      if (seq === requestSeq.current && sessionRef.current === sessionId) {
        setFacts(next);
      }
      return next;
    } catch (e) {
      if (seq === requestSeq.current && sessionRef.current === sessionId) {
        setError(e instanceof Error ? e.message : "设定没有保存");
      }
      return null;
    } finally {
      if (seq === requestSeq.current && sessionRef.current === sessionId) setBusy(false);
    }
  };

  const add = async () => {
    // 先本地校验，拦下的句子不出门、不烧请求。
    const v = validateDeclaredFact(text);
    if (!v.ok || !v.clean) {
      setError(v.reason || "这句立不住，换个说法");
      return;
    }
    const next = await post("addFact", { text: v.clean });
    if (next) setText("");
  };

  if (!sessionId) return null;

  return (
    <section className="nv-declared">
      <div className="nv-declared-h">
        <span>我定的设定</span>
        <em>{facts.length} 条已立</em>
      </div>
      <p className="nv-hint">一句话钉死一件事，下一轮起就是世界已经认下的事实；写歪了随时能撤。</p>
      {disabled && <p className="nv-hint">本章已收束或尚在准备，声明暂不可改；下一章会带着它们继续。</p>}

      {loading && facts.length === 0 && <p className="nv-empty">正在翻你立下的设定…</p>}
      {error && <p className="nv-declared-error">{error}</p>}

      {facts.length === 0 ? (
        <p className="nv-empty">还没立过设定。写一句，世界就认——也可以不写，随你。</p>
      ) : (
        <div className="nv-declared-list">
          {facts.map((f) => (
            <div className="nv-declared-item" key={f.id}>
              <span className="nv-declared-text">{f.text}</span>
              <button
                type="button"
                className="nv-declared-del"
                disabled={busy || disabled}
                onClick={() => void post("removeFact", { id: f.id })}
                title="撤销这条设定"
                aria-label={`撤销设定：${f.text}`}
              >
                ×
              </button>
            </div>
          ))}
        </div>
      )}

      <div className="nv-declared-add">
        <input
          className="nv-input"
          value={text}
          maxLength={200}
          disabled={disabled}
          placeholder="例：城西有一座废弃的钟楼"
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== "Enter" || e.nativeEvent.isComposing) return;
            e.preventDefault();
            void add();
          }}
        />
        <button type="button" disabled={busy || disabled} onClick={() => void add()}>
          立下
        </button>
      </div>
    </section>
  );
}
