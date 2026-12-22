"use client";
/**
 * 详细互动（v3.43.0）——互动抽屉内的「角色卡升级版」浮层。
 *
 * 斯瑞：「互动界面可以点击详细互动——内部对应角色的头像（角色卡界面的升级）
 *   + 可以双修 + 结缘 + 论道提升 + 索要
 *   + 结缘可以选择：道侣、师父、徒弟、兄弟姐妹；道侣再次结缘才可选择夫妻
 *   —— 夫妻才会进行洞房大婚 —— 像是游戏结算一样，正在双修中」
 *
 * 流程：选一手 → 「正在双修中…」全屏仪式（光轮、经文字、粒子）→ 游戏结算卡
 *       （印章、大数字 +修为、条目逐条落下、一段描写）。结算数字与落账都在
 *       /api/game/world/bond（纯函数在 core/game/detailed-bond.ts），这里只负责演出。
 */
import { useCallback, useEffect, useRef, useState } from "react";
import type { DetailActionId, DetailedBondId, DetailSettlement } from "@/core/game/detailed-bond";
import { FaceTalkPanel } from "./FaceTalkPanel";

interface BondOption {
  id: DetailedBondId;
  label: string;
  hint: string;
}

interface ViewState {
  me: string;
  round: number;
  bond: { kind: string; detailed: DetailedBondId | null; label: string };
  score: number;
  stage: string | null;
  player: { name: string; title: string; role: string; points: number; realm: string; nextAt: number | null; nextName: string | null; progressPct: number };
  target: { name: string; title: string; role: string; gender: string; points: number; realm: string; progressPct: number };
  choices: BondOption[];
  canDual: boolean;
  canWedding: boolean;
  /** v3.44.0：声望（知名度）· 堕落（女性淫乱值）· 双修人物统计 */
  repute?: {
    me: { name: string; fame: number; corruption?: number; isFemale?: boolean; line: string };
    target: { name: string; fame: number; corruption?: number; isFemale?: boolean; line: string };
  };
}

const ACTION_META: Record<DetailActionId, { label: string; icon: string; sub: string }> = {
  dual: { label: "双修", icon: "☯", sub: "道侣或夫妻同修，修为大涨" },
  discuss: { label: "论道提升", icon: "✦", sub: "谈玄论道，稳扎稳打涨修为" },
  bond: { label: "结缘", icon: "❤", sub: "道侣 · 师父 · 徒弟 · 兄弟姐妹 · 夫妻" },
  ask: { label: "索要", icon: "❖", sub: "开口讨一件东西——给不给，看情分" },
  wedding: { label: "洞房大婚", icon: "囍", sub: "只有夫妻才能洞房花烛" },
};

const ACTING_TEXT: Record<DetailActionId, string> = {
  dual: "正在双修中",
  discuss: "正在论道中",
  bond: "正在结缘中",
  ask: "正在索要中",
  wedding: "正在洞房大婚中",
};

/** 关系阶的展示名（bond-stage 的种别 → 人话） */
const STAGE_LABEL: Record<string, string> = {
  enemy: "仇敌", cold: "冷淡", acquaintance: "相识", familiar: "相熟", close: "知交", vow: "道侣·生死之交",
};

const ACTION_ORDER: DetailActionId[] = ["dual", "bond", "discuss", "ask", "wedding"];

function DiAvatar({ name, sagaId, size = 86 }: { name: string; sagaId: string; size?: number }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [name]);
  const url = `/api/game/saga/${encodeURIComponent(sagaId)}/characters/avatar?name=${encodeURIComponent(name)}`;
  return (
    <span className="di-ava" style={{ width: size, height: size }} aria-hidden="true">
      {failed || !name ? (
        <span className="di-ava-f">{(name || "？").slice(0, 1)}</span>
      ) : (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={url} alt="" onError={() => setFailed(true)} />
      )}
    </span>
  );
}

export function DetailedInteraction({
  sessionId,
  sagaId,
  targetName,
  onClose,
}: {
  sessionId: string;
  sagaId: string;
  targetName: string;
  onClose: () => void;
}) {
  const [view, setView] = useState<ViewState | null>(null);
  const [loadErr, setLoadErr] = useState("");
  const [mode, setMode] = useState<"actions" | "bondPick">("actions");
  const [busy, setBusy] = useState<DetailActionId | null>(null);
  const [stage, setStage] = useState<"idle" | "acting" | "result">("idle");
  const [settlement, setSettlement] = useState<DetailSettlement | null>(null);
  const [err, setErr] = useState("");
  // v3.45.0：详细互动默认走「当面谈 · 拉锯」（FaceTalkPanel）；旧的快捷结算面板仍可切回（简化面板）
  const [panelMode, setPanelMode] = useState<"face" | "classic">("face");
  const aliveRef = useRef(true);

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/game/world/bond?sessionId=${encodeURIComponent(sessionId)}&with=${encodeURIComponent(targetName)}`);
      const data = await res.json();
      if (!aliveRef.current) return;
      if (!data?.ok) { setLoadErr(data?.error || "翻不开这张人物卡"); return; }
      setView(data as ViewState);
      setLoadErr("");
    } catch {
      if (aliveRef.current) setLoadErr("网络不稳，人物卡没翻出来。");
    }
  }, [sessionId, targetName]);

  useEffect(() => {
    aliveRef.current = true;
    setView(null); setLoadErr(""); setMode("actions"); setBusy(null); setStage("idle"); setSettlement(null); setErr("");
    void load();
    return () => { aliveRef.current = false; };
  }, [load]);

  async function run(action: DetailActionId, bond?: DetailedBondId) {
    if (busy) return;
    setBusy(action);
    setMode("actions");
    setStage("acting");
    setSettlement(null);
    setErr("");
    const started = Date.now();
    try {
      // 网络太快时也让「正在…」走完一遍：仪式感至少 1.9 秒
      const [res] = await Promise.all([
        fetch("/api/game/world/bond", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ sessionId, with: targetName, action, ...(bond ? { bond } : {}) }),
        }).then((r) => r.json()),
        new Promise((resolve) => setTimeout(resolve, 1900)),
      ]);
      if (!aliveRef.current) return;
      if (!res?.ok) {
        setErr(res?.error || "这一手没落下去。");
        setStage("idle");
        return;
      }
      setSettlement(res.settlement as DetailSettlement);
      if (res.state) setView(res.state as ViewState);
      setStage("result");
    } catch {
      if (aliveRef.current) { setErr("网络不稳，这一手没落下去。"); setStage("idle"); }
    } finally {
      if (aliveRef.current) setBusy(null);
      void started;
    }
  }

  if (panelMode === "face") {
    return (
      <FaceTalkPanel
        sessionId={sessionId}
        sagaId={sagaId}
        targetName={targetName}
        onClose={onClose}
        onClassic={() => setPanelMode("classic")}
      />
    );
  }

  return (
    <div className="di-panel" data-target={targetName} role="dialog" aria-label={`详细互动 ${targetName}`}>
      <div className="di-top">
        <button type="button" className="di-back" onClick={onClose}>‹ 返回互动</button>
        <span className="di-title">详细互动 · {targetName}</span>
        <button type="button" className="ft-classic" onClick={() => setPanelMode("face")}>✦ 当面谈</button>
        <button type="button" className="di-x" onClick={onClose} aria-label="收起详细互动">✕</button>
      </div>

      {loadErr && <p className="di-err" role="alert">{loadErr}</p>}
      {!view && !loadErr && <p className="di-loading">正在翻开 {targetName} 的人物卡…</p>}

      {view && (
        <div className="di-scroll custom-scrollbar">
          {/* ── 人物卡（升级版：头像 · 名号 · 境界 · 修为条 · 情分 · 名分） ── */}
          <section className="di-card">
            <div className="di-portrait">
              <DiAvatar name={targetName} sagaId={sagaId} size={86} />
              <span className={`di-bondchip di-bond-${view.bond.detailed || "none"}`}>{view.bond.label}</span>
            </div>
            <div className="di-who">
              <p className="di-name">{targetName}<em>{view.target.title || view.target.role || "人物卡"}</em></p>
              <p className="di-meta">{view.target.realm}{view.target.title && view.target.role ? ` · ${view.target.role}` : ""}</p>
              <div className="di-meter-row">
                <span>修为</span>
                <div className="di-meter"><i style={{ width: `${view.target.progressPct}%` }} /></div>
                <b>{view.target.points}</b>
              </div>
              <p className="di-score">情分 <b>{view.score}</b>{view.stage ? ` · ${STAGE_LABEL[view.stage] || view.stage}` : ""}　关系 <b>{view.bond.label}</b></p>
              {view.repute?.target?.line && <p className="di-repute" data-repute="target">{view.repute.target.line}</p>}
            </div>
          </section>

          {/* ── 你自己 ── */}
          <section className="di-me">
            <div className="di-me-top">
              <span>你 · {view.player.name}</span>
              <b>{view.player.realm} · {view.player.points}{view.player.nextAt ? ` / ${view.player.nextAt}` : ""}</b>
            </div>
            <div className="di-meter di-meter-me"><i style={{ width: `${view.player.progressPct}%` }} /></div>
            <p className="di-me-next">
              {view.player.nextName ? `距 ${view.player.nextName} 还差 ${Math.max(0, (view.player.nextAt || 0) - view.player.points)} 修为` : "已至此界巅峰"}
            </p>
            {view.repute?.me?.line && <p className="di-repute di-repute-me" data-repute="me">{view.repute.me.line}</p>}
          </section>

          {err && <p className="di-err" role="alert">{err}</p>}

          {mode === "bondPick" ? (
            <section className="di-bonds">
              <p className="di-sec-h">结缘 · 选一个名分</p>
              {view.choices.map((c) => (
                <button key={c.id} type="button" className="di-bond-opt" disabled={busy !== null} onClick={() => void run("bond", c.id)}>
                  <b>{c.label}</b>
                  <span>{c.hint}</span>
                </button>
              ))}
              <button type="button" className="di-cancel" onClick={() => setMode("actions")}>再想想</button>
            </section>
          ) : (
            <section className="di-actions">
              {ACTION_ORDER.map((id) => {
                const m = ACTION_META[id];
                const locked = (id === "dual" && !view.canDual) || (id === "wedding" && !view.canWedding);
                return (
                  <button
                    key={id}
                    type="button"
                    className={`di-act di-act-${id}${locked ? " is-locked" : ""}`}
                    disabled={busy !== null}
                    onClick={() => { if (id === "bond") setMode("bondPick"); else void run(id); }}
                  >
                    <span className="di-act-icon">{m.icon}</span>
                    <span className="di-act-main"><b>{m.label}</b><small>{m.sub}</small></span>
                    {locked && <span className="di-lock">{id === "dual" ? "需道侣" : "需夫妻"}</span>}
                  </button>
                );
              })}
            </section>
          )}

          {stage === "result" && settlement && (
            <section className={`di-settle di-v-${settlement.verdict}`} data-verdict={settlement.verdict}>
              <div className="di-settle-head">
                <div className="di-seal" aria-hidden="true"><span>{settlement.verdictLabel}</span></div>
                <div className="di-settle-h">
                  <p className="di-settle-title">{settlement.headline}</p>
                  <p className="di-settle-sub">{settlement.title} · 第 {view.round} 轮结算</p>
                </div>
              </div>
              {typeof settlement.gains.cultivation === "number" && settlement.gains.cultivation > 0 && (
                <div className="di-gain-big"><span>修为</span><b>+{settlement.gains.cultivation}</b></div>
              )}
              {settlement.gains.item && (
                <div className="di-gain-item"><span>{settlement.gains.item.quantity}×</span><b>{settlement.gains.item.name}</b></div>
              )}
              <ul className="di-lines">
                {settlement.lines.map((l, i) => (
                  <li key={i} style={{ animationDelay: `${120 + i * 140}ms` }}>{l}</li>
                ))}
              </ul>
              <p className="di-narr">{settlement.narrative}</p>
              {settlement.bond && <p className="di-bondnote">名分已定 · {settlement.bond.label}</p>}
              <button type="button" className="di-again" onClick={() => { setSettlement(null); setStage("idle"); }}>收起结算</button>
            </section>
          )}
        </div>
      )}

      {stage === "acting" && busy && (
        <div className={`di-acting di-acting-${busy}`} role="status" aria-live="polite">
          <div className="di-halo">
            <i className="di-ring di-ring-a" />
            <i className="di-ring di-ring-b" />
            <span className="di-halo-glyph">{ACTION_META[busy].icon}</span>
            {Array.from({ length: 6 }).map((_, i) => <i key={i} className={`di-spark di-spark-${i + 1}`} />)}
          </div>
          <p className="di-acting-text">
            {ACTING_TEXT[busy]}
            <span className="di-dots"><i /><i /><i /></span>
          </p>
          <p className="di-acting-sub">{ACTION_META[busy].label} · 结算中</p>
        </div>
      )}
    </div>
  );
}
