"use client";
/**
 * 当面谈 · 拉锯（v3.45.0 P1）—— 详细互动的默认面板。
 *
 * 斯瑞：「互动界面，她的身体也在旁边，我可以点击索要，然后是对话栏，我说，给我屠龙刀，老公，
 *   她说，去干啥，我说，给我吧（这句是我抓住她的肉棒 + 提示词说出的）……多轮，直到她同意，失败，结算。」
 *
 * 每一拍分别显示意图与实际发生的部分。
 * 模型以她的身份回话（/api/game/world/face）→ 她的回话、身体反应、松动度涨落、三条下一拍建议。
 * 她不点头就继续磨；点了头 / 翻了脸 / 你收手 → 一张结算卡（大成功 / 成功 / 失败 / 大失败）。
 */
import {notifyLedgerChanged} from "@/core/game/ledger-bus";
import { useCallback, useEffect, useRef, useState } from "react";

interface FaceSuggestion {
  say: string;
  act?: string;
  why?: string;
}

interface FaceBeat {
  spoken?:string;
  heard?:string;
  visibleAct?:string;
  n: number;
  say: string;
  act?: string;
  item?: string;
  move?: string;
  actOutcome?: string;
  npcSay: string;
  npcBody: string;
  softenDelta: number;
  softenAfter: number;
  mood?: string;
  agree?: boolean;
}

interface FaceSettle {
  verdict: string;
  verdictLabel: string;
  headline: string;
  lines: string[];
  narrative?: string;
  items?: Array<{ name: string; quantity: number }>;
  cultivation?: { gain: number; points: number; realm: string; breakthrough?: boolean };
  bondLabel?: string;
}

interface FaceTalk {
  id: string;
  target: string;
  round: number;
  status: "open" | "agreed" | "refused" | "withdrew";
  soften: number;
  beats: FaceBeat[];
  suggests?: FaceSuggestion[];
  settle?: FaceSettle;
}

interface FaceView {
  ok: boolean;
  error?: string;
  me: string;
  round: number;
  bond: { kind: string; detailed: string | null; label: string };
  score: number;
  stage: string | null;
  player: { name: string; points: number; realm: string; nextAt: number | null; nextName: string | null; progressPct: number };
  target: { name: string; title: string; role: string; gender: string; points: number; realm: string; progressPct: number };
  choices: Array<{ id: string; label: string; hint: string }>;
  soft: { value: number; tier: string; idx: number; pct: number };
  moves: Array<{ id: string; label: string; icon: string; hint: string }>;
  talk: FaceTalk | null;
  open: boolean;
  repute?: {
    me?: { line?: string };
    target?: { line?: string };
  };
}

const OUTCOME_LABEL: Record<string, string> = {
  done: "成了", partial: "半成", missed: "落空", blocked: "被挡开", none: "没动手",
};

const MOVE_LABEL: Record<string, string> = {
  talk: "交谈", flirt: "挑逗", ask: "索要", gift: "赠送", trade: "交易",
  discuss: "论道", dual: "双修", bond: "结缘", wedding: "洞房大婚",
};

const STAGE_LABEL: Record<string, string> = {
  enemy: "仇敌", cold: "冷淡", acquaintance: "相识", familiar: "相熟", close: "知交", vow: "道侣·生死之交",
};

function FtAvatar({ name, sagaId, size = 58 }: { name: string; sagaId: string; size?: number }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [name]);
  const url = `/api/game/saga/${encodeURIComponent(sagaId)}/characters/avatar?name=${encodeURIComponent(name)}`;
  return (
    <span className="di-ava ft-ava" style={{ width: size, height: size }} aria-hidden="true">
      {failed || !name ? (
        <span className="di-ava-f">{(name || "？").slice(0, 1)}</span>
      ) : (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={url} alt="" onError={() => setFailed(true)} />
      )}
    </span>
  );
}

export function FaceTalkPanel({
  sessionId,
  sagaId,
  targetName,
  onClose,
  onClassic,
}: {
  sessionId: string;
  sagaId: string;
  targetName: string;
  onClose: () => void;
  onClassic?: () => void;
}) {
  const [view, setView] = useState<FaceView | null>(null);
  const [err, setErr] = useState("");
  const [move, setMove] = useState("talk");
  const [bondPick, setBondPick] = useState("");
  const [say, setSay] = useState("");
  const [act, setAct] = useState("");
  const [item, setItem] = useState("");
  const [busy, setBusy] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const streamRef = useRef<HTMLDivElement | null>(null);
  const aliveRef = useRef(true);

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/game/world/face?sessionId=${encodeURIComponent(sessionId)}&with=${encodeURIComponent(targetName)}`);
      const data = await res.json();
      if (!aliveRef.current) return;
      if (!data?.ok) { setErr(data?.error || "翻不开这一页。"); return; }
      setView(data as FaceView);
      setErr("");
    } catch {
      if (aliveRef.current) setErr("网络不稳，没翻出来。");
    }
  }, [sessionId, targetName]);

  useEffect(() => {
    aliveRef.current = true;
    setView(null); setErr(""); setMove("talk"); setBondPick(""); setSay(""); setAct(""); setItem(""); setBusy(false); setDismissed(false);
    void load();
    return () => { aliveRef.current = false; };
  }, [load]);

  useEffect(() => {
    const el = streamRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [view?.talk?.beats?.length, busy]);

  async function send() {
    if (busy || (!say.trim() && !act.trim())) return;
    if (move === "bond" && !bondPick) { setErr("要结什么缘？先选一个名分。"); return; }
    setBusy(true); setErr(""); setDismissed(false);
    try {
      const res = await fetch("/api/game/world/face", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sessionId, with: targetName, op: "beat", say: say.trim(),
          act: act.trim(), item: item.trim(), move,
          ...(move === "bond" && bondPick ? { bond: bondPick } : {}),
        }),
      }).then((r) => r.json());
      if (!aliveRef.current) return;
      if (!res?.ok) { setErr(res?.error || "这一句没有说出去。"); return; }
      if (res.state) setView(res.state as FaceView);
      if(res.settle)notifyLedgerChanged("interact");
      setSay(""); setAct(""); setItem("");
    } catch {
      if (aliveRef.current) setErr("网络不稳，这一句没有说出去。");
    } finally {
      if (aliveRef.current) setBusy(false);
    }
  }

  async function withdraw() {
    if (busy) return;
    setBusy(true); setErr("");
    try {
      const res = await fetch("/api/game/world/face", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId, with: targetName, op: "withdraw" }),
      }).then((r) => r.json());
      if (!aliveRef.current) return;
      if (!res?.ok) { setErr(res?.error || "收不回来。"); return; }
      if (res.state) setView(res.state as FaceView);
    } catch {
      if (aliveRef.current) setErr("网络不稳，收不回来。");
    } finally {
      if (aliveRef.current) setBusy(false);
    }
  }

  const talk = view?.talk || null;
  const beats = talk?.beats || [];
  const live = !!view && (view.open || dismissed);
  const settle = talk && talk.status !== "open" && !dismissed ? talk.settle : null;
  const lastMood = [...beats].reverse().find((b) => b.mood)?.mood || "";
  const lastIdx = view?.soft?.idx ?? 0;
  const suggestList = view?.open && talk?.suggests?.length ? talk.suggests : [];

  return (
    <div className="di-panel ft-panel" data-target={targetName} role="dialog" aria-label={`当面谈 ${targetName}`}>
      <div className="di-top">
        <button type="button" className="di-back" onClick={onClose}>‹ 返回互动</button>
        <span className="di-title">当面谈 · {targetName}</span>
        {onClassic ? <button type="button" className="ft-classic" onClick={onClassic}>简化面板</button> : null}
        <button type="button" className="di-x" onClick={onClose} aria-label="收起当面谈">✕</button>
      </div>

      {err && <p className="di-err" role="alert">{err}</p>}
      {!view && !err && <p className="di-loading">正在看看 {targetName} 此刻在做什么…</p>}

      {view && (
        <div className="di-scroll custom-scrollbar">
          <section className="ft-card">
            <FtAvatar name={targetName} sagaId={sagaId} />
            <div className="ft-who">
              <p className="di-name">
                {targetName}
                <em>{view.target.title || view.target.role || "人物卡"}</em>
                <span className={`di-bondchip di-bond-${view.bond.detailed || "none"}`}>{view.bond.label}</span>
              </p>
              <p className="di-meta">
                {view.stage ? STAGE_LABEL[view.stage] || view.stage : view.target.title}
              </p>
              {view.repute?.target?.line && <p className="di-repute" data-repute="target">{view.repute.target.line}</p>}
            </div>
          </section>

          <section className="ft-soft" data-soften={lastIdx} data-value={view.soft.value}>
            <div className="ft-soft-top">
              <span>松动</span>
              <b>{view.soft.tier}</b>
              {lastMood && <em className="ft-mood">{lastMood}</em>}
            </div>
            <div className="ft-softbar" aria-hidden="true">
              <i style={{ width: `${Math.max(2, view.soft.pct)}%` }} />
            </div>
            <div className="ft-softticks" aria-hidden="true">
              {["口硬心软", "言辞松动", "半推半就", "心思活络", "快答应了"].map((t, i) => (
                <span key={t} className={i <= lastIdx ? "is-on" : ""}>{t}</span>
              ))}
            </div>
          </section>

          <div className="ft-stream" ref={streamRef}>
            {!beats.length && (
              <p className="ft-empty">
                眼下想说什么，或做什么？
              </p>
            )}
            {beats.map((b) => (
              <div key={b.n} className="ft-beat">
                <div className="ft-me">
                  <span className="ft-movechip">{MOVE_LABEL[b.move || "talk"] || "交谈"}</span>
                  <details><summary>你的意图</summary><span className="ft-say">{[b.say,b.act,b.item].filter(Boolean).join(" · ")}</span></details>
                  {b.spoken&&<span className="ft-say">你说「{b.spoken}」</span>}
                  {b.spoken && b.heard!==b.spoken && <small>{b.heard?"对方听见「"+b.heard+"」":"对方没听清"}</small>}
                  {b.visibleAct&&<em className="ft-act">{b.visibleAct}{b.actOutcome&&b.actOutcome!=="none"?" · "+OUTCOME_LABEL[b.actOutcome]:""}</em>}
                </div>
                <div className="ft-npc">
                  <b>{targetName}</b>{b.npcSay&&<span className="ft-npcsay">「{b.npcSay}」</span>}
                  {b.npcBody && <small className="ft-npcbody">{b.npcBody}</small>}
                  <span className={`ft-delta${b.softenDelta < 0 ? " is-down" : ""}`}>
                    松动 {b.softenDelta >= 0 ? "+" : ""}{b.softenDelta} → {b.softenAfter}
                  </span>
                </div>
              </div>
            ))}
          </div>

          {suggestList.length > 0 && (
            <section className="ft-suggests">
              <p className="ft-sec-h">她这个反应——下一拍你可以这样接：</p>
              {suggestList.map((s, i) => (
                <button
                  key={i}
                  type="button"
                  className="ft-suggest"
                  disabled={busy}
                  onClick={() => { setSay(s.say); setAct(s.act || ""); }}
                >
                  <b>「{s.say}」</b>
                  {s.act && <span className="ft-sg-act">＋ {s.act}</span>}
                  {s.why && <small>{s.why}</small>}
                </button>
              ))}
            </section>
          )}

          {settle && (
            <section className={`di-settle ft-settle di-v-${settle.verdict}`} data-verdict={settle.verdict}>
              <div className="di-settle-head">
                <div className="di-seal" aria-hidden="true"><span>{settle.verdictLabel}</span></div>
                <div className="di-settle-h">
                  <p className="di-settle-title">{settle.headline}</p>
                  <p className="di-settle-sub">当面谈 · 第 {view.round} 轮</p>
                </div>
              </div>
              {settle.cultivation && settle.cultivation.gain > 0 && (
                <div className="di-gain-big"><span>本事</span><b>已有新经历</b></div>
              )}
              <ul className="di-lines">
                {settle.lines.map((l, i) => <li key={i} style={{ animationDelay: `${120 + i * 140}ms` }}>{l}</li>)}
              </ul>
              {settle.narrative && <p className="di-narr">{settle.narrative}</p>}
              {settle.bondLabel && <p className="di-bondnote">名分已定 · {settle.bondLabel}</p>}
              <button type="button" className="di-again" onClick={() => setDismissed(true)}>再谈一场</button>
            </section>
          )}

          {live && (
            <section className="ft-compose">
              <div className="ft-moves">
                {view.moves.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    className={`ft-move ft-move-${m.id}${move === m.id ? " is-on" : ""}`}
                    disabled={busy}
                    title={m.hint}
                    onClick={() => { setMove(m.id); if (m.id !== "bond") setBondPick(""); }}
                  >
                    <span>{m.icon}</span>{m.label}
                  </button>
                ))}
              </div>
              {move === "bond" && (
                <div className="ft-bonds">
                  {view.choices.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      className={`ft-bond-opt${bondPick === c.id ? " is-on" : ""}`}
                      disabled={busy}
                      onClick={() => setBondPick(c.id)}
                    >
                      <b>{c.label}</b><small>{c.hint}</small>
                    </button>
                  ))}
                </div>
              )}
              <input
                className="ft-input ft-say-input"
                aria-label={`当面对${targetName}说的话`}
                placeholder="想说的话，或想推动的情节…"
                value={say}
                onChange={(e) => setSay(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter" && !e.nativeEvent.isComposing) { e.preventDefault(); void send(); } }}
                disabled={busy}
              />
              <div className="ft-row2">
                <input
                  className="ft-input"
                  aria-label="同时做的动作（可选）"
                  placeholder="同时动手…如：抓住他的手（可能落空）"
                  value={act}
                  onChange={(e) => setAct(e.target.value)}
                  disabled={busy}
                />
                <input
                  className="ft-input"
                  aria-label="递上或用上的东西（可选）"
                  placeholder="递上/用上什么（可选）"
                  maxLength={40}
                  value={item}
                  onChange={(e) => setItem(e.target.value)}
                  disabled={busy}
                />
              </div>
              <div className="ft-actions">
                <button type="button" className="ft-send" disabled={busy || (!say.trim() && !act.trim())} onClick={() => void send()}>
                  {busy ? "她正在想怎么答你…" : "送出这一拍"}
                </button>
                {view.open && <button type="button" className="ft-quit" disabled={busy} onClick={() => void withdraw()}>收手</button>}
              </div>
            </section>
          )}
        </div>
      )}
    </div>
  );
}
