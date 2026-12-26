"use client";
/**
 * 关系台（v3.74.0）——固定在妆阁右下角。
 *
 * 一眼看见：她此刻的心境、下一步、外界风声、四条体感轴；
 * 一按就有回声：把话说开 / 另走一路（囚禁或放她走）、回她一句、看她答；
 * 每一笔变化都有 Δ 与一句话解释，不只是一排数字在跳。
 */

import { useEffect, useRef, useState } from "react";
import {
  RELATION_AFFECTION_NEEDED,
  RELATION_TRUST_NEEDED,
  deltaWords,
  type RelationDelta,
  type RelationView,
} from "@/core/game/relation-state";

const QUICK_SOFT = ["我陪你坐一会儿。", "你今天很好看。", "别怕，慢慢来。"];
const QUICK_JAIL = ["别怕，我不会伤你。", "我会放你走。", "抬起头，看着我。"];
const QUICK_COLD = ["我只是想和你说说话。", "你不愿意，我不逼你。", "能听我把话说完吗？"];

export interface RelationDeskProps {
  sessionId: string;
  targetName: string;
  /** 最近一次由衣装/结算/调教产生的表情或动作：直接落在右下角的对话流里，不再另开一块。 */
  liveLine?: { id: string; text: string } | null;
  /** AttirePanel 初次 load 时带来的关系视图；之后变化都通过 onView 交回父级。 */
  view: RelationView | null;
  onView: (view: RelationView) => void;
  /** v3.75.0：每一句「聊天 · 提示词」连她的回应与关系变化，一起推进妆阁的推演回放。 */
  onScene?: (scene: {
    kind: "chat"; title: string; prompt: string;
    reaction: { npcSay: string; npcBody: string; mood: string };
    outcome: string;
  }) => void;
}

type Flash = { words: string[]; note: string } | null;

export function RelationDesk({ sessionId, targetName, liveLine, view, onView, onScene }: RelationDeskProps) {
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [pendingYou, setPendingYou] = useState("");
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [err, setErr] = useState("");
  const [flash, setFlash] = useState<Flash>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [sayOpen, setSayOpen] = useState(false);
  const [persuadeNote, setPersuadeNote] = useState("");
  const logRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const el = logRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [view?.chat?.length, liveLine?.id, sending, pendingYou]);

  useEffect(() => {
    if (!flash) return;
    const t = setTimeout(() => setFlash(null), 5200);
    return () => clearTimeout(t);
  }, [flash]);

  if (!view) {
    return (
      <section className="at-rel rd-skeleton" aria-label="关系台" data-rd="loading">
        <p className="rd-loading">正在看她此刻的心思…</p>
      </section>
    );
  }

  const soft = view.mode === "persuasion" || view.persuaded;
  const quick = view.imprisoned ? QUICK_JAIL : soft ? QUICK_SOFT : QUICK_COLD;
  const modeTag = view.imprisoned ? "囚禁中" : view.persuaded ? "已被说服" : view.mode === "persuasion" ? "已经点头" : "";
  const chat = view.chat.slice(-4);
  const lastHer = [...chat].reverse().find((m) => m.role === "her")?.text || "";
  const lastHerAt = Date.parse([...chat].reverse().find((m) => m.role === "her")?.at || "") || 0;
  const liveAt = Number(String(liveLine?.id || "").split("-")[0]) || 0;
  const live = liveLine && liveLine.text && liveLine.text !== lastHer && liveAt > lastHerAt && !sending && !pendingYou ? liveLine : null;
  const deltas: RelationDelta = view.axes;

  async function sendChat(raw?: string) {
    const say = String(raw ?? text).trim().slice(0, 160);
    if (!say || sending) return;
    setSending(true); setErr(""); setPendingYou(say); setText("");
    try {
      const res = await fetch("/api/game/world/relation", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId, with: targetName, action: "chat", text: say }),
      }).then((r) => r.json());
      if (!res?.ok) { setErr(res?.error || "这句话没递过去。"); setText(say); return; }
      onView(res.view as RelationView);
      setFlash({ words: deltaWords((res.changed || {}) as RelationDelta), note: String(res.note || "") });
      if (onScene) {
        const reply = String(res.scene?.reply || res.reply || "").trim() || "……";
        const outcome = String(res.scene?.outcome || "").trim()
          || [deltaWords((res.changed || {}) as RelationDelta).join(" "), String(res.note || "")].filter(Boolean).join(" · ")
          || "这句话她听进去了。";
        onScene({
          kind: "chat", title: "聊天 · 提示词", prompt: `你：${say}`,
          reaction: { npcSay: reply, npcBody: "", mood: String(res.view?.mood?.label || "") },
          outcome,
        });
      }
    } catch {
      setErr("网络不稳，她没听清。");
      setText(say);
    } finally { setSending(false); setPendingYou(""); }
  }

  async function act(action: "persuade" | "imprison" | "release", note?: string) {
    if (busyAction) return;
    setBusyAction(action); setErr(""); setConfirmOpen(false);
    try {
      const res = await fetch("/api/game/world/relation", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId, with: targetName, action, ...(action === "persuade" && note ? { note: note.trim().slice(0, 120) } : {}) }),
      }).then((r) => r.json());
      if (!res?.ok) { setErr(res?.error || "这一步没走成。"); return; }
      if (action === "persuade" && res.accepted === false) {
        setErr(String(res.reason || "她还没点头。"));
        if (res.view) onView(res.view as RelationView);
        return;
      }
      onView(res.view as RelationView);
      if (action === "persuade") { setSayOpen(false); setPersuadeNote(""); }
      setFlash({ words: [], note: String(res.note || res.reply || "") });
    } catch { setErr("网络不稳，这一步没走成。"); }
    finally { setBusyAction(null); }
  }

  const needAff = Math.max(0, RELATION_AFFECTION_NEEDED - view.axes.affection);
  const needTrust = Math.max(0, RELATION_TRUST_NEEDED - view.axes.trust);
  const working = sending || !!busyAction;

  return (
    <section className={`at-rel rd-panel rd-tone-${view.mood.tone}`} aria-label="关系台" data-rd="ready" data-mode={view.mode || "locked"}>
      <div className="rd-head">
        <b className="rd-name">{targetName}</b>
        <span className="rd-mood" data-tone={view.mood.tone}>{view.mood.label}</span>
        {modeTag && <span className={`rd-badge${view.imprisoned ? " is-jail" : ""}`}>{modeTag}</span>}
      </div>
      <p className="rd-next">{view.nextStep}</p>
      <p className="rd-pressure"><span>外界</span>{view.pressureLine}</p>

      <div className="rd-axes" aria-label="关系轴">
        {view.words.map((w) => (
          <div className={`rd-axis rd-${w.id}`} key={w.id}>
            <span className="rd-axis-name">{w.label}</span>
            <span className="rd-track" aria-hidden="true"><i style={{ width: `${Math.max(2, Math.min(100, w.value))}%` }} /></span>
            <span className="rd-axis-val">{deltas[w.id]}</span>
            <em className="rd-axis-word">{w.word}</em>
          </div>
        ))}
      </div>

      <div className="rd-doors">
        {view.imprisoned ? (
          <button type="button" className="rd-release" disabled={working} onClick={() => void act("release")}>
            {busyAction === "release" ? "正在放她走…" : "放她走"}
          </button>
        ) : view.persuaded ? (
          <span className="rd-kept">她记得自己答应过的话。</span>
        ) : (
          <>
            <button
              type="button" className="rd-persuade" disabled={!view.persuadeReady || working}
              title={view.persuadeReady ? "她心里已经愿意，只差你亲口说" : `好感还差 ${needAff}，信任还差 ${needTrust}`}
              onClick={() => setSayOpen(true)}
            >
              {busyAction === "persuade" ? "她在听…" : "把话说开"}
            </button>
            {!view.persuadeReady && (
              <span className="rd-need">还差 好感 {needAff} · 信任 {needTrust}</span>
            )}
            {confirmOpen ? (
              <span className="rd-confirm">
                <button type="button" className="rd-imprison-yes" disabled={working} onClick={() => void act("imprison")}>关起来</button>
                <button type="button" className="rd-cancel" onClick={() => setConfirmOpen(false)}>再想想</button>
              </span>
            ) : (
              <button type="button" className="rd-imprison" title="另一条路：把她留在身边" disabled={working} onClick={() => setConfirmOpen(true)}>
                留在身边…
              </button>
            )}
          </>
        )}
      </div>

      {sayOpen && view.persuadeReady && !view.persuaded && !view.imprisoned && (
        <form className="rd-say" onSubmit={(e) => { e.preventDefault(); void act("persuade", persuadeNote); }}>
          <input
            className="rd-say-input" value={persuadeNote} onChange={(e) => setPersuadeNote(e.target.value)}
            maxLength={120} placeholder="想让她应下的话…" aria-label="想让她应下的话" disabled={!!busyAction}
          />
          <button type="submit" className="rd-say-send" disabled={!persuadeNote.trim() || working}>
            {busyAction === "persuade" ? "她在听…" : "说到她心里"}
          </button>
          <button type="button" className="rd-say-cancel" onClick={() => { setSayOpen(false); setPersuadeNote(""); }}>先不说</button>
        </form>
      )}

      {confirmOpen && (
        <p className="rd-warn">想把别人带进暗牢，须在正文里战胜她掳走，或诱骗入局并关押。关起来后，她会怕你、外面也会有人找；想停手，随时可以放她走。</p>
      )}

      {(flash || err) && (
        <p className={`rd-flash${err ? " is-err" : ""}`} role="status" aria-live="polite">
          {err || (
            <>
              {flash?.words?.map((w) => <span className="rd-delta" key={w}>{w}</span>)}
              {flash?.note && <span className="rd-note">{flash.note}</span>}
            </>
          )}
        </p>
      )}

      <p className="rd-sec">聊天 · 提示词</p>
      <div className="rd-log" ref={logRef} aria-live="polite" aria-label="聊天与推演">
        {chat.length === 0 && !live && !pendingYou && (
          <p className="rd-empty">她还没开口。递句话过去，看她怎么答。</p>
        )}
        {chat.map((m, i) => (
          <div key={`${m.at}-${i}`} className={`rd-bubble ${m.role === "you" ? "is-you" : "is-her"}`}>{m.text}</div>
        ))}
        {live && <div key={live.id} className="rd-bubble is-her is-live">{live.text}</div>}
        {pendingYou && <div className="rd-bubble is-you is-pending">{pendingYou}</div>}
        {sending && (
          <div className="rd-bubble is-her is-typing" role="status">
            <span className="rd-typing-dots" aria-hidden="true"><i /><i /><i /></span>她正在想怎么答…
          </div>
        )}
      </div>

      <div className="rd-quick" aria-label="递一句">
        {quick.map((q) => (
          <button key={q} type="button" className="rd-quick-chip" disabled={working} onClick={() => void sendChat(q)}>{q}</button>
        ))}
      </div>

      <form className="rd-form" onSubmit={(e) => { e.preventDefault(); void sendChat(); }}>
        <input
          className="rd-input" value={text} onChange={(e) => setText(e.target.value)} maxLength={160}
          placeholder="说一句，或写你想怎么推演…" aria-label="聊天与推演提示词" disabled={sending}
        />
        <button type="submit" className="rd-send" disabled={!text.trim() || working}>
          {sending ? "推演中…" : "推演"}
        </button>
      </form>
    </section>
  );
}
