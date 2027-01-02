"use client";

/**
 * ArenaDrawer —— 地下竞技场 v3.104.0
 *
 * - 自选对战：我方从本人/队友/在押里选，对手从全城活人角色卡里选；规则 切磋 / 生死斗
 * - 押注：自定义金额 + 快捷额，赔率由双方战力（境界/本事/兵刃/装备/竞技等级）算出
 * - 自选战斗：玩家方出手时可挑 稳击 / 重手 / 架势 / 兵刃 / 本事 / 下死手，AI 会按血量应对
 * - 动态排行榜：胜负、KO、击杀、连胜都进榜并即时重排；胜者另有赏金
 * - 战斗渲染：出手前冲、受击震颤、刀光/本事光弧、粒子、伤害数字、回合印章、血条缓动
 */
import "@/styles/arena.css";
import {confirmBattle} from "./confirm-battle";
import {FormationStage} from "./FormationStage";
import type {FieldView} from "@/core/game/battle-formation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { BattleRound } from "@/core/game/battle-types";
import type { ArenaChoice, ArenaFighterProfile, ArenaLeaderEntry, ArenaRules, ArenaSide, ArenaState } from "@/core/game/arena";
import { notifyLedgerChanged } from "@/core/game/ledger-bus";
import { ScenePlayBar } from "./ScenePlayBar";

interface ArenaFighterRow { name: string; isSelf: boolean; tag: "本人" | "队友" | "在押"; title: string; avatarUrl: string }
interface OpponentRow { name: string; title: string; power: number; arenaRank: string; tag: string; avatarUrl: string }
interface BoardRow extends ArenaLeaderEntry { rank: number; rankTitle: string; isSelf: boolean }
interface ArenaView {
  field?:FieldView;
  sagaId:string;
  me: string;
  round: number;
  wallet: { amount: number; currency: string };
  arena: ArenaState;
  leftProfile: ArenaFighterProfile;
  rightProfile: ArenaFighterProfile;
  fighters: ArenaFighterRow[];
  opponents: OpponentRow[];
  leaderboard: BoardRow[];
  partyBuffs: Array<{ id: string; label: string; uses?: number }>;
}
interface Settlement {
  payout: number; purse: number; betWon?: boolean; summary: string; deadNames: string[]; playerDead: boolean;
  leaderboardDelta: Array<{ name: string; delta: number; points: number }>;
}

const TIER_STYLE: Record<string, { label: string; color: string; heavy?: boolean }> = {
  critical_success: { label: "大成功", color: "#E4B863", heavy: true },
  success: { label: "命中", color: "#6FB3D2" },
  partial: { label: "勉强", color: "#A9A18F" },
  fail: { label: "落空", color: "#8A8478" },
  critical_fail: { label: "破绽", color: "#D96C5F", heavy: true },
};

function Portrait({ url, name }: { url?: string; name: string }) {
  const [bad, setBad] = useState(false);
  useEffect(() => { setBad(false); }, [url]);
  return (
    <div className="ar-portrait">
      <span>{(name || "?").slice(0, 1)}</span>
      {!bad && url && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={url} alt={name} onError={() => setBad(true)} />
      )}
    </div>
  );
}

function Sparks({ heavy, tier }: { heavy: boolean; tier: string }) {
  const count = heavy ? 30 : 16;
  const colors = tier === "critical_fail" ? ["#D96C5F", "#8A2E28", "#E4B863"] : tier === "critical_success" ? ["#E4B863", "#F1E2C2", "#D96C5F", "#FFE9A8"] : ["#E4B863", "#D96C5F", "#6FB3D2", "#F1E2C2"];
  return (
    <>
      {Array.from({ length: count }, (_, i) => {
        const angle = (i / count) * Math.PI * 2 + (i % 3) * 0.12;
        const dist = (heavy ? 80 : 46) + ((i * 37) % (heavy ? 100 : 60));
        return (
          <span
            key={i}
            className="ar-spark"
            style={{
              width: 3 + (i % 4), height: 3 + (i % 4),
              backgroundColor: colors[i % colors.length],
              ["--dx" as any]: `${Math.cos(angle) * dist}px`,
              ["--dy" as any]: `${Math.sin(angle) * dist - 16}px`,
              animationDelay: `${(i % 6) * 14}ms`,
            }}
          />
        );
      })}
    </>
  );
}

import { wardImage, type WardLight } from "./ward-art";
export function ArenaDrawer({ backdrop, sessionId, light = "night", townPlace,onClose }: { backdrop?:string;townPlace?:string;light?: WardLight; sessionId: string; onClose: () => void }) {
  const [view, setView] = useState<ArenaView | null>(null);
  const [choices, setChoices] = useState<ArenaChoice[]>([]);
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  const [note, setNote] = useState("");
  const [settlement, setSettlement] = useState<Settlement | null>(null);
  const [betAmt, setBetAmt] = useState("50");
  const [challengers,setChallengers]=useState<string[]>([]);
  const [pairEdited, editPair] = useState(false);
  const [selLeft, setSelLeft] = useState("");
  const [selRight, setSelRight] = useState("");
  const [selRules, setSelRules] = useState<ArenaRules>("spar");
  const [talkWho, setTalkWho] = useState("铁疤");
  const [talkInput, setTalkInput] = useState("");
  const [msgs, setMsgs] = useState<Array<{ who: string; text: string }>>([
    { who: "铁疤", text: "铁栅还没升。要押多少自己定，上了台断手断脚各凭命。" },
  ]);
  const shoutRef = useRef("");
  const logRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    document.body.classList.add("tm-panel-open");
    return () => { document.body.classList.remove("tm-panel-open"); };
  }, []);

  const applyView = useCallback((j: any, light = false) => {
    if (j.arena) {
      setView((prev) => prev ? {
        ...prev,
        ...(j.wallet ? { wallet: j.wallet } : {}),
        ...(j.leaderboard ? { leaderboard: j.leaderboard } : {}),
        ...(j.leftProfile ? { leftProfile: j.leftProfile } : {}),
        ...(j.rightProfile ? { rightProfile: j.rightProfile } : {}),
        field:j.field,
        arena: j.arena as ArenaState,
      } : prev);
    }
    if (Array.isArray(j.choices)) setChoices(j.choices as ArenaChoice[]);
    else if (j.arena) setChoices([]);
    if (j.settlement) setSettlement(j.settlement as Settlement);
  }, []);

  const load = useCallback(async () => {
    try {
      const r = await fetch(`/api/game/world/arena?sessionId=${encodeURIComponent(sessionId)}`, { cache: "no-store" });
      const j = await r.json();
      if (!r.ok || !j?.ok) { setErr(j?.error || "打不开擂台"); return; }
      setView(j as ArenaView);
      setChoices([]);
      setSettlement(null);
      editPair(false);
      setChallengers([]);
      setSelLeft(j.fighters.find((p:ArenaFighterRow)=>p.name===j.arena.leftName)?.name || j.fighters[0]?.name || "");
      setSelRight(j.opponents.find((p:OpponentRow)=>p.name===j.arena.rightName)?.name || j.opponents[0]?.name || "");
      setSelRules(j.arena.rules === "blood" ? "blood" : "spar");
    } catch {
      setErr("网络不稳");
    }
  }, [sessionId]);

  useEffect(() => { void load(); }, [load]);

  const post = useCallback(async (body: Record<string, unknown>, key: string) => {
    if (busy) return null;
    setBusy(key);
    setErr("");
    if (key !== "talk") setNote("");
    try {
      const r = await fetch("/api/game/world/arena", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId, ...body }),
      });
      const j = await r.json();
      if (!r.ok || !j?.ok) { setErr(j?.error || "未成"); return null; }
      applyView(j);
      if (j.needChoice && Array.isArray(j.choices)) {
        setChoices(j.choices as ArenaChoice[]);
        return j;
      }
      if (body.op === "setup" || body.op === "reset") {
        setSettlement(null);
        if (j.arena) {
          editPair(false);
          setChallengers([]);
          setSelLeft(view?.fighters.find(p=>p.name===j.arena.leftName)?.name || view?.fighters[0]?.name || "");
          setSelRight(view?.opponents.find(p=>p.name===j.arena.rightName)?.name || view?.opponents[0]?.name || "");
          setSelRules(j.arena.rules === "blood" ? "blood" : "spar");
        }
      }
      if (body.op === "bet") setNote(`已落注 ${Number(body.amount) || 0}，封盘候战。`);
      if (body.op === "setup") setNote(`已安排：${j.arena?.leftName || ""} 对 ${j.arena?.rightName || ""}`);
      if (j.finished) notifyLedgerChanged("arena");
      return j;
    } catch {
      setErr("网络不稳");
      return null;
    } finally {
      setBusy("");
    }
  }, [sessionId, busy, applyView, view]);

  const arena = view?.arena || null;
  const pendingPair = pairEdited && !!arena && (selLeft !== arena.leftName || selRight !== arena.rightName || selRules !== arena.rules);
  const leftProfile = view?.leftProfile || null;
  const rightProfile = view?.rightProfile || null;

  // 自动推进 AI 回合 / 玩家已选完招之后接续；玩家需要选招时暂停等点选
  useEffect(() => {
    if (view?.field || !arena || arena.status !== "fighting" || choices.length > 0 || busy) return;
    const t = window.setTimeout(() => { void post({ op: "round" }, "auto"); }, 900);
    return () => window.clearTimeout(t);
  }, [arena, arena?.status, arena?.rounds.length, choices.length, busy, post]);

  useEffect(() => {
    if (logRef.current) logRef.current.scrollTop = logRef.current.scrollHeight;
  }, [arena?.rounds.length]);

  // 展示、说话、起手都有战录编号，只有完成拆招才算交手一合。
  const bout = useMemo(()=>{
    let count=0, latest:BattleRound | undefined;
    const order=(arena?.rounds || []).map(rd=>{
      if(!rd.moves.length)return 0;
      latest=rd;
      return ++count;
    });
    return {order,count,latest};
  },[arena?.rounds]);
  const latest=bout.latest;
  const fx = useMemo(() => {
    const mv = latest?.moves?.[0];
    const tier = (mv?.tier || "success") as keyof typeof TIER_STYLE;
    const base = TIER_STYLE[tier] || TIER_STYLE.success;
    const meta = !mv?.tier && mv?.effect ? {...base,label:mv.effect} : base;
    const dmg = Number(mv?.damage) || 0;
    const attackSide: ArenaSide | null = mv?.side || null;
    const isWeapon = mv?.moveType === "weapon";
    const isAbility = mv?.moveType === "skill";
    return {
      tier, meta, dmg, attackSide,
      isWeapon, isAbility,
      hitLeft: attackSide === "right" && dmg > 0,
      hitRight: attackSide === "left" && dmg > 0,
      stumbleLeft: attackSide === "left" && tier === "critical_fail",
      stumbleRight: attackSide === "right" && tier === "critical_fail",
      heavy: Boolean(meta.heavy) || dmg >= 20,
      key: `${arena?.rounds.length || 0}-${attackSide || "none"}`,
    };
  }, [latest, arena?.rounds.length]);

  const placeBet = (side: ArenaSide) => {
    if (!view || !arena || arena.status !== "ready" || arena.bet) return;
    const amount = Math.round(Number(betAmt) || 0);
    if (amount < 10) { setErr("最少押 10"); return; }
    if (amount > view.wallet.amount) { setErr(`${view.wallet.currency}不足`); return; }
    void post({ op: "bet", side, amount }, "bet");
  };

  const choose = (c: ArenaChoice) => {
    if (busy) return;
    void post({ op: "round", choice: c.id, ...(shoutRef.current ? { shout: shoutRef.current } : {}) }, "choice");
    shoutRef.current = "";
  };

  const startFight = async () => {
    if (!arena || busy || pendingPair) return;
    const message = arena.leftName===view?.me ? "你将与"+[arena.rightName,...challengers.filter(n=>n!==arena.rightName)].join("、")+"登台交手。" : arena.leftName+"与"+arena.rightName+"即将登台。";
    if(!await confirmBattle(message,"开擂在即"))return;
    void post({ op: "exchange",kind:"start",confirmed:true,matchId:arena.id,challengers:arena.rules==="spar"&&!arena.bet&&arena.leftName===view?.me?challengers.filter(n=>n!==arena.rightName):[] }, "start");
  };

  const fastForward = () => {
    if (!arena || busy || arena.status === "finished") return;
    void post({ op: "auto", ...(shoutRef.current ? { shout: shoutRef.current } : {}) }, "fast");
    shoutRef.current = "";
  };

  const sendChat = async (e: React.FormEvent) => {
    e.preventDefault();
    const say = talkInput.trim();
    if (!say) return;
    setTalkInput("");
    setMsgs((m) => [...m, { who: "你", text: say }]);
    if (arena?.status === "fighting") shoutRef.current = say;
    try {
      const r = await fetch("/api/game/world/town", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId, venue: "arena", target: talkWho, text: say }),
      });
      const j = await r.json();
      if (r.ok && j?.ok) setMsgs((m) => [...m, { who: talkWho, text: String(j.reply || "") }]);
    } catch { /* 场边闲谈不挡战局 */ }
  };

  const talkPool = ["铁疤", "陆九爷", "柳姨"].filter((v) => v !== view?.me);
  const cur = view?.wallet.currency || "灵石";
  const sortingBoard = view?.leaderboard || [];
  const playerSide = arena?.playerSide || "none";
  const waitChoice = choices.length > 0 && arena?.status !== "finished";
  const canEditPair = arena?.status === "ready" && !arena.bet && !waitChoice;

  if(view?.field)return <FormationStage initial={view.field} sagaId={view.sagaId}
    backdrop={backdrop||wardImage("arena",light)} onChange={()=>{notifyLedgerChanged("arena");void load()}} onClose={onClose}/>;
  return (
    <div className="ar-shell" data-fx="on" role="dialog" aria-modal="true" aria-label="地下竞技场">
      <header className="ar-top">
        <span>
          地下竞技场
          <small>
            　钱囊 {view ? `${view.wallet.amount} ${cur}` : "—"}
            {arena ? `　${arena.rules === "blood" ? "生死斗" : "切磋"}` : ""}
            {view?.partyBuffs?.length ? `　增益 ${view.partyBuffs.map((b) => b.label).join("、")}` : ""}
          </small>
        </span>
        <button type="button" className="ar-leave" onClick={onClose}>离开 ✕</button>
      </header>

      <div className="ar-grid">
        {/* ── 左：擂台 ── */}
        <section className="ar-ring">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img className="ar-backdrop" src={wardImage("arena", light)} alt="" aria-hidden="true" />
          <div className="ar-ring-inner">
            {err && <div className="ar-msg is-err" role="alert">{err}</div>}
            {note && !err && <div className="ar-msg" role="status">{note}</div>}

            {arena && leftProfile && rightProfile && (
              <>
                <div className={`ar-stage${arena.rules === "blood" ? " is-blood" : ""}${fx.heavy && latest ? " is-heavy" : ""}`}>
                  {/* 左方 */}
                  <div className="ar-fighter left">
                    <div
                      key={`L-${fx.key}`}
                      className={`ar-fighter-motion${latest && fx.attackSide === "left" ? " is-attack" : ""}${latest && fx.hitLeft ? " is-hit" : ""}${latest && fx.stumbleLeft ? " is-stumble" : ""}`}
                    >
                      <Portrait url={leftProfile.avatarUrl} name={leftProfile.name} />
                    </div>
                    <div className="ar-name">{leftProfile.name}</div>
                    <div className="ar-sub">
                      {[leftProfile.title || leftProfile.role, leftProfile.realm].filter(Boolean).join(" · ") || "台上无名客"}
                    </div>
                    <div className="ar-hp-row">
                      <div className="ar-hp-track">
                        <div
                          className={`ar-hp-fill${arena.leftHp / Math.max(1, arena.leftMaxHp) <= 0.25 ? " is-low" : ""}`}
                          style={{ width: `${Math.max(0, Math.min(100, (arena.leftHp / Math.max(1, arena.leftMaxHp)) * 100))}%` }}
                        />
                      </div>
                      <span className="ar-hp-num">{arena.leftHp}/{arena.leftMaxHp}</span>
                    </div>
                    <div className="ar-chips">
                      {leftProfile.weapon && <span className="ar-chip">兵刃 · {leftProfile.weapon}</span>}
                      {leftProfile.name === view?.me && leftProfile.abilities.slice(0, 2).map((a) => <span key={a} className="ar-chip is-ability">本事 · {a}</span>)}
                      {leftProfile.equipment.slice(0, 2).map((e) => <span key={e} className="ar-chip is-gear">装备 · {e}</span>)}
                    </div>
                    {latest?.moves?.[0]?.side === "left" && <div className="ar-move-pill">{latest.moves[0].move}</div>}
                  </div>

                  {/* 中央 */}
                  <div className="ar-center">
                    <div className="ar-vs">VS</div>
                    {latest && (
                      <div className="ar-round-tag" style={{ color: fx.meta.color, borderColor: `${fx.meta.color}66` }}>
                        第 {bout.count} 合 · {fx.meta.label}
                      </div>
                    )}
                    {latest && (
                      <div key={`fx-${arena.rounds.length}`} className={`ar-impact${fx.heavy ? " heavy" : ""}`}>
                        <div className="ar-ring-fx" />
                        {latest.moves[0]?.moveType === "weapon" && (fx.hitLeft || fx.hitRight) && (
                          <div className={`ar-slash ${fx.attackSide === "left" ? "from-left" : "from-right"} is-weapon`} />
                        )}
                        {latest.moves[0]?.moveType === "skill" && (fx.hitLeft || fx.hitRight) && (
                          <div className={`ar-slash ${fx.attackSide === "left" ? "from-left" : "from-right"} is-ability`} />
                        )}
                        {(latest.moves[0]?.moveType === "other" || !latest.moves[0]?.moveType) && (fx.hitLeft || fx.hitRight) && (
                          <div className={`ar-slash ${fx.attackSide === "left" ? "from-left" : "from-right"}`} />
                        )}
                        <Sparks heavy={fx.heavy} tier={fx.tier} />
                        <div className="ar-tier" style={{ color: fx.meta.color }}>{fx.meta.label}</div>
                        {fx.hitLeft && <div className="ar-dmg on-left">-{fx.dmg}</div>}
                        {fx.hitRight && <div className="ar-dmg on-right">-{fx.dmg}</div>}
                      </div>
                    )}
                  </div>

                  {/* 右方 */}
                  <div className="ar-fighter right">
                    <div
                      key={`R-${fx.key}`}
                      className={`ar-fighter-motion${latest && fx.attackSide === "right" ? " is-attack" : ""}${latest && fx.hitRight ? " is-hit" : ""}${latest && fx.stumbleRight ? " is-stumble" : ""}`}
                    >
                      <Portrait url={rightProfile.avatarUrl} name={rightProfile.name} />
                    </div>
                    <div className="ar-name">{rightProfile.name}</div>
                    <div className="ar-sub">
                      {[rightProfile.title || rightProfile.role, rightProfile.realm].filter(Boolean).join(" · ") || "台上无名客"}
                    </div>
                    <div className="ar-hp-row">
                      <span className="ar-hp-num" style={{ textAlign: "left" }}>{arena.rightHp}/{arena.rightMaxHp}</span>
                      <div className="ar-hp-track">
                        <div
                          className={`ar-hp-fill${arena.rightHp / Math.max(1, arena.rightMaxHp) <= 0.25 ? " is-low" : ""}`}
                          style={{ width: `${Math.max(0, Math.min(100, (arena.rightHp / Math.max(1, arena.rightMaxHp)) * 100))}%`, marginLeft: "auto" }}
                        />
                      </div>
                    </div>
                    <div className="ar-chips">
                      {rightProfile.weapon && <span className="ar-chip">兵刃 · {rightProfile.weapon}</span>}
                      {rightProfile.name === view?.me && rightProfile.abilities.slice(0, 2).map((a) => <span key={a} className="ar-chip is-ability">本事 · {a}</span>)}
                      {rightProfile.equipment.slice(0, 2).map((e) => <span key={e} className="ar-chip is-gear">装备 · {e}</span>)}
                    </div>
                    {latest?.moves?.[0]?.side === "right" && <div className="ar-move-pill">{latest.moves[0].move}</div>}
                  </div>
                </div>

                {/* 操作区 */}
                <div className="ar-controls">
                  {arena.status === "ready" && (
                    <div className="ar-panel">
                      <div className="ar-row">
                        <span className="ar-label">我方上台</span>
                        <select className="ar-select" aria-label="选择我方选手" value={selLeft} disabled={!canEditPair} onChange={(e) => {editPair(true); setSelLeft(e.target.value)}}>
                          {(view?.fighters || []).map((f) => <option key={f.name} value={f.name}>{f.name} · {f.tag}</option>)}
                        </select>
                        <span className="ar-label">对手</span>
                        <select className="ar-select" aria-label="选择对手" value={selRight} disabled={!canEditPair} onChange={(e) => {editPair(true); setSelRight(e.target.value)}}>
                          {(view?.opponents || []).map((o) => (
                            <option key={o.name} value={o.name}>{o.name}{o.title ? ` · ${o.title}` : ""}</option>
                          ))}
                        </select>
                        <button
                          type="button"
                          className={`ar-btn${selRules === "spar" ? " is-on" : ""}`}
                          disabled={!canEditPair}
                          onClick={() => {editPair(true); setSelRules("spar")}}
                        >切磋</button>
                        <button
                          type="button"
                          className={`ar-btn is-danger${selRules === "blood" ? " is-on" : ""}`}
                          disabled={!canEditPair}
                          title="生死斗，台上生死自负"
                          onClick={() => {editPair(true); setSelRules("blood")}}
                        >生死斗</button>
                        <button
                          type="button"
                          className="ar-btn"
                          disabled={!!busy || !canEditPair || !selLeft || !selRight || selLeft === selRight}
                          onClick={() => void post({ op: "setup", leftName: selLeft, rightName: selRight, rules: selRules }, "setup")}
                        >
                          {busy === "setup" ? "安排中…" : "安排上台"}
                        </button>
                      </div>
                      <div className="ar-row">
                        <span className="ar-label">押注</span>
                        <input
                          className="ar-input"
                          aria-label="押注金额"
                          value={betAmt}
                          disabled={!!arena.bet || !!busy}
                          onChange={(e) => setBetAmt(e.target.value.replace(/[^\d]/g, ""))}
                        />
                        <button type="button" className="ar-btn" disabled={!!arena.bet} onClick={() => setBetAmt("50")}>50</button>
                        <button type="button" className="ar-btn" disabled={!!arena.bet} onClick={() => setBetAmt("200")}>200</button>
                        <button type="button" className="ar-btn" disabled={!!arena.bet} onClick={() => setBetAmt(String(view?.wallet.amount || 0))}>全押</button>
                        <button
                          type="button"
                          className={`ar-btn${arena.bet?.side === "left" ? " is-on" : ""}`}
                          disabled={!!busy || pendingPair || !!arena.bet || (view?.wallet.amount || 0) < 10}
                          onClick={() => placeBet("left")}
                        >押{arena.leftName}（{arena.leftOdds}倍）</button>
                        <button
                          type="button"
                          className={`ar-btn${arena.bet?.side === "right" ? " is-on" : ""}`}
                          disabled={!!busy || pendingPair || !!arena.bet || (view?.wallet.amount || 0) < 10}
                          onClick={() => placeBet("right")}
                        >押{arena.rightName}（{arena.rightOdds}倍）</button>
                        {arena.bet && (
                          <span className="ar-betbox">
                            已押 {arena.bet.side === "left" ? arena.leftName : arena.rightName} · {arena.bet.amount} {cur}
                            （赔率 {arena.bet.side === "left" ? arena.leftOdds : arena.rightOdds} 倍）
                          </span>
                        )}
                        <button type="button" className="ar-btn-primary" disabled={!!busy || pendingPair} title={pendingPair?"请先安排上台":undefined} onClick={startFight}>
                          {busy === "start" ? "开锣…" : !pendingPair && arena.playerSide === "none" ? "观战" : "开战"}
                        </button>
                      </div>
                      {arena.rules==="spar"&&!arena.bet&&arena.leftName===view?.me&&<details>
                        <summary style={{cursor:"pointer"}}>邀战 {challengers.length||""}</summary>
                        <div className="ar-row" style={{maxHeight:108,overflow:"auto"}}>
                        {view.opponents.filter(o=>o.name!==arena.rightName).map(o=><button key={o.name} type="button"
                          className={"ar-btn"+(challengers.includes(o.name)?" is-on":"")}
                          disabled={!challengers.includes(o.name)&&challengers.length>=6}
                          onClick={()=>setChallengers(l=>l.includes(o.name)?l.filter(x=>x!==o.name):[...l,o.name])}>{o.name}</button>)}
                        </div>
                      </details>}
                      {arena.rules === "blood" && (
                        <div className="ar-msg is-dead" style={{ fontWeight: 600 }}>
                          生死有命，登台者自负。
                        </div>
                      )}
                    </div>
                  )}

                  {waitChoice && arena.status !== "finished" && (
                    <div className="ar-choice-bar">
                      <div className="ar-choice-title">
                        {arena.status === "ready" ? "第一合" : `第 ${bout.count + 1} 合`} · {playerSide === "left" ? arena.leftName : arena.rightName} 出手，选一招：
                      </div>
                      <div className="ar-choices">
                        {choices.map((c) => (
                          <button key={c.id} type="button" className="ar-choice" disabled={!!busy} onClick={() => choose(c)}>
                            <b>{c.label}</b>
                            <small>{c.desc}</small>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {arena.status === "fighting" && !waitChoice && (
                    <div className="ar-panel">
                      <div className="ar-row">
                        <span className="ar-label">
                          {playerSide === "none" ? "观战中，双方自行拆招…" : `第 ${bout.count + 1} 合，对方出手…`}
                        </span>
                        <button type="button" className="ar-btn" disabled={!!busy} onClick={fastForward}>
                          {busy === "fast" ? "推演中…" : "速战到底"}
                        </button>
                      </div>
                    </div>
                  )}

                  {arena.status === "finished" && (
                    <div className="ar-panel">
                      <div className="ar-row">
                        <span className="ar-choice-title" style={{ fontSize: 14 }}>
                          {arena.winner === "draw" ? "平手收场" : `${arena.winner === "left" ? arena.leftName : arena.rightName} 胜出`}
                        </span>
                        {settlement && (
                          <>
                            <span className="ar-betbox">押注：{settlement.betWon === true ? `命中，返 ${settlement.payout}` : settlement.betWon === false ? "落空" : "未押"}</span>
                            {settlement.purse > 0 && <span className="ar-betbox">赏金 +{settlement.purse} {cur}</span>}
                            {settlement.payout > 0 && <span className="ar-betbox">彩头 +{settlement.payout} {cur}</span>}
                          </>
                        )}
                        <button type="button" className="ar-btn-primary" disabled={!!busy} onClick={() => void post({ op: "reset" }, "reset")}>
                          {busy === "reset" ? "摆下一场…" : "下一场"}
                        </button>
                      </div>
                      {settlement?.playerDead && (
                        <div className="ar-msg is-dead">你在生死斗中不敌{arena.winner === "left" ? arena.leftName : arena.rightName}，气绝台上——存档已记下你的死讯。</div>
                      )}
                      {!!settlement?.deadNames?.length && !settlement.playerDead && (
                        <div className="ar-msg is-dead">{settlement.deadNames.join("、")} 伏尸台上，死讯会被人记住。</div>
                      )}
                    </div>
                  )}
                </div>

                {/* 战录 */}
                <div ref={logRef} className="ar-log">
                  {arena.rounds.length === 0 ? (
                    <div className="ar-log-empty">
                      {arena.status === "ready"
                        ? "铜锣未响，台下人声渐低。"
                        : "候场中。"}
                    </div>
                  ) : (
                    arena.rounds.map((rd: BattleRound,i:number) => {
                      const mv = rd.moves[0];
                      const ts = TIER_STYLE[mv?.tier || "success"] || TIER_STYLE.success;
                      return (
                        <div key={rd.index} className="ar-log-item" style={{ borderLeftColor: ts.color }}>
                          <div className="ar-log-head">
                            <span className="ar-tag" style={{ backgroundColor: ts.color }}>{mv ? (mv.tier ? ts.label : mv.effect || "交手") : "见闻"}</span>
                            {mv && <span className="ar-log-round">第 {bout.order[i]} 合</span>}
                            {mv && <span className="ar-log-move">{mv.actor} · {mv.move}{mv.damage ? ` · 伤 ${mv.damage}` : ""}</span>}
                            {mv?.tier && mv.effect && <span className="ar-log-effect">{mv.effect}</span>}
                          </div>
                          <div>{rd.narration}</div>
                          {!!rd.events?.length && (
                            <div style={{ fontSize: 11.5, color: "#b7a58a", marginTop: 3 }}>{rd.events.map((e, i) => <span key={i}>· {e}　</span>)}</div>
                          )}
                        </div>
                      );
                    })
                  )}
                </div>
              </>
            )}
          </div>
        </section>

        {/* ── 右：榜单 + 场边 ── */}
        <aside className="ar-side">
          <div className="ar-board">
            <div className="ar-board-h">
              <span>擂台榜</span>
              <small>积分 · 胜/负 · 杀</small>
            </div>
            {sortingBoard.length === 0 ? (
              <div className="ar-log-empty" style={{ padding: 10 }}>榜上还空着，打一场就有人挂名。</div>
            ) : (
              sortingBoard.slice(0, 12).map((e) => (
                <div
                  key={e.name}
                  className={`ar-board-row${e.isSelf ? " is-self" : ""}${arena && (e.name === arena.leftName || e.name === arena.rightName) ? " is-fighting" : ""}`}
                >
                  <span className={`ar-rank${e.rank === 1 ? " top1" : ""}`}>{e.rank}</span>
                  <span className="ar-board-name">
                    {e.name}
                    <small>{e.rankTitle}</small>
                  </span>
                  <span className="ar-board-pts">
                    {e.points}
                    <small className={e.lastDelta != null && e.lastDelta < 0 ? "is-down" : ""}>
                      {e.wins}胜{e.losses}负{e.kills ? ` · 杀${e.kills}` : ""}{e.streak > 1 ? ` · 连${e.streak}` : ""}
                    </small>
                  </span>
                </div>
              ))
            )}
          </div>

          <div style={{ fontSize: 13.5, color: "#E4B863", fontWeight: 700 }}>铁栅边交谈</div>
          <div className="ar-row">
            {talkPool.map((n) => (
              <button key={n} type="button" className={`ar-btn${talkWho === n ? " is-on" : ""}`} onClick={() => setTalkWho(n)}>{n}</button>
            ))}
          </div>
          <div className="ar-chat">
            {msgs.map((m, i) => (
              <div key={i} className={`ar-chat-item${m.who === "你" ? " is-me" : ""}`}>
                <b style={{ color: m.who === "你" ? "#f5cf93" : "#9bd1eb" }}>{m.who}：</b>{m.text}
              </div>
            ))}
          </div>
          <form onSubmit={(e) => void sendChat(e)} className="ar-row" style={{ flexWrap: "nowrap" }}>
            <input
              className="ar-input"
              style={{ flex: 1, width: "auto" }}
              value={talkInput}
              onChange={(e) => setTalkInput(e.target.value)}
              maxLength={160}
              placeholder={`与${talkWho}交谈或朝台上喊话…`}
            />
            <button type="submit" className="ar-btn-primary" disabled={!talkInput.trim()} style={{ padding: "6px 14px" }}>发送</button>
          </form>
          <ScenePlayBar
            sessionId={sessionId}
            townScene={!!townPlace} sceneLabel={townPlace||"地下竞技场"}
            tone="dark"
            backdropImage={wardImage("arena", light)}
            quickPrompts={["扫视场边押客与暗桩", "压低声音打听擂主底细", "制造骚动寻找可乘之机"]}
            placeholder="承接上文推演擂台内外…"
            onTurnDone={() => {
              void load();
              notifyLedgerChanged("arena");
            }}
          />
        </aside>
      </div>
    </div>
  );
}
