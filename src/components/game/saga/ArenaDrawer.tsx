"use client";

/**
 * ArenaDrawer —— 地下竞技场（v3.92.0）
 *
 * - 支持自定义押注金额（10 ～ 全部钱囊，快捷 50 / 200 / 全押）
 * - 派人上台严格限定为本人、同行队友或名下在押者
 * - 战前饮茶/药铺调理增益自动生效
 */
import { useCallback, useEffect, useRef, useState } from "react";
import type { BattleRound } from "@/core/game/battle-types";
import { notifyLedgerChanged } from "@/core/game/ledger-bus";

interface ArenaFighter { name: string; isSelf: boolean; tag: "本人" | "队友" | "在押"; title: string; avatarUrl: string }
interface ArenaView {
  id: string; leftName: string; rightName: string; leftHp: number; rightHp: number;
  leftOdds: number; rightOdds: number; rounds: BattleRound[];
  status: "ready" | "fighting" | "finished"; winner?: "left" | "right" | "draw";
  bet?: { side: "left" | "right"; amount: number; settled?: boolean };
}

const TIER_STYLE: Record<string, { label: string; color: string; bg: string }> = {
  critical_success: { label: "大成功", color: "#E4B863", bg: "#2b2114" },
  success: { label: "命中", color: "#6FB3D2", bg: "#1a2226" },
  partial: { label: "勉强", color: "#A9A18F", bg: "#211d18" },
  fail: { label: "未命中", color: "#8A8478", bg: "#1d1916" },
  critical_fail: { label: "破绽", color: "#D96C5F", bg: "#2b1918" },
};

function Portrait({ url, name }: { url: string; name: string }) {
  const [bad, setBad] = useState(false);
  useEffect(() => { setBad(false); }, [url]);
  return (
    <div style={{ width: 68, height: 68, flex: "none", position: "relative", border: "1px solid #8a6c48", backgroundColor: "#2a1e16", color: "#f3d5a8", display: "flex", alignItems: "center", justifyContent: "center", fontWeight: 700, fontSize: 22, overflow: "hidden" }}>
      <span>{(name || "?").slice(0, 1)}</span>
      {!bad && url && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={url} alt={name} onError={() => setBad(true)} style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "cover", objectPosition: "50% 18%" }} />
      )}
    </div>
  );
}

export function ArenaDrawer({ sessionId, onClose }: { sessionId: string; onClose: () => void }) {
  const [arena, setArena] = useState<ArenaView | null>(null);
  const [fighters, setFighters] = useState<ArenaFighter[]>([]);
  const [buffs, setBuffs] = useState<Array<{ id: string; label: string }>>([]);
  const [wallet, setWallet] = useState<{ amount: number; currency: string }>({ amount: 0, currency: "灵石" });
  const [betAmt, setBetAmt] = useState("50");
  const [me, setMe] = useState("");
  const [sagaId, setSagaId] = useState("");
  const [busy, setBusy] = useState(false);
  const [talkWho, setTalkWho] = useState("铁疤");
  const [talkInput, setTalkInput] = useState("");
  const [msgs, setMsgs] = useState<Array<{ who: string; text: string }>>([
    { who: "铁疤", text: "铁栅还没升。要押多少自己定，上了台断手断脚各凭命。" },
  ]);
  const [err, setErr] = useState("");
  const shoutRef = useRef("");
  const logRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    document.body.classList.add("tm-panel-open");
    return () => { document.body.classList.remove("tm-panel-open"); };
  }, []);

  const load = useCallback(async () => {
    try {
      const r = await fetch(`/api/game/world/arena?sessionId=${encodeURIComponent(sessionId)}`, { cache: "no-store" });
      const j = await r.json();
      if (!r.ok || !j?.ok) { setErr(j?.error || "打不开擂台"); return; }
      setArena(j.arena);
      setFighters(j.fighters || []);
      setBuffs(j.partyBuffs || []);
      setWallet(j.wallet);
      setMe(j.me || "");
      if (j.sagaId) setSagaId(String(j.sagaId));
    } catch {
      setErr("网络不稳");
    }
  }, [sessionId]);

  useEffect(() => { void load(); }, [load]);

  const postArena = useCallback(async (body: Record<string, unknown>) => {
    const r = await fetch("/api/game/world/arena", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sessionId, ...body }),
    });
    const j = await r.json();
    if (!r.ok || !j?.ok) { setErr(j?.error || "未成"); return null; }
    setErr("");
    setArena(j.arena);
    if (j.wallet) setWallet(j.wallet);
    if (Array.isArray(j.partyBuffs)) setBuffs(j.partyBuffs);
    notifyLedgerChanged("arena");
    return j.arena as ArenaView;
  }, [sessionId]);

  useEffect(() => {
    if (!arena || arena.status !== "fighting") return;
    const t = window.setTimeout(async () => {
      const shout = shoutRef.current;
      shoutRef.current = "";
      await postArena({ op: "round", ...(shout ? { shout } : {}) });
    }, 2800);
    return () => window.clearTimeout(t);
  }, [arena, postArena]);

  useEffect(() => {
    if (logRef.current) logRef.current.scrollTop = logRef.current.scrollHeight;
  }, [arena?.rounds.length]);

  const placeBet = (side: "left" | "right") => {
    const n = Math.max(10, Math.min(wallet.amount, Math.round(Number(betAmt) || 0)));
    if (n <= 0) { setErr("请输入有效的押注数额"); return; }
    void postArena({ op: "bet", side, amount: n });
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
    } catch { /* 保持场边流畅 */ }
  };

  const avatarOf = (name: string) =>
    sagaId ? `/api/game/saga/${encodeURIComponent(sagaId)}/characters/avatar?name=${encodeURIComponent(name)}` : "";
  const hit = (name: string) => fighters.find((f) => f.name === name)?.avatarUrl || avatarOf(name);
  const team = fighters.filter((f) => !f.isSelf);
  const talkPool = ["铁疤", "陆九爷", "柳姨"].filter((v) => v !== me);

  return (
    <div className="tm-drawer" style={{ position: "fixed", inset: 0, zIndex: 1860, backgroundColor: "#100c0b", display: "grid", gridTemplateRows: "46px 1fr", gridTemplateColumns: "1.35fr 1fr", gridTemplateAreas: '"top top" "ring chat"', color: "#EFE7D6", fontFamily: 'Georgia, "Songti SC", "Microsoft YaHei", serif' }}>
      <header className="tm-top" style={{ gridArea: "top", display: "flex", alignItems: "center", justifyContent: "space-between", padding: "0 18px", backgroundColor: "#e2cda8", backgroundImage: "linear-gradient(180deg,#efe0c2,#d4bd97)", color: "#2b1e14", borderBottom: "2px solid #2b211a", fontWeight: 700, fontSize: 14.5 }}>
        <span>地下竞技场　钱囊 {wallet.amount} {wallet.currency}{buffs.length > 0 ? `　增益 ${buffs.map((b) => b.label).join("、")}` : ""}</span>
        <button type="button" onClick={onClose} style={{ padding: "5px 14px", backgroundColor: "#3a271b", color: "#f6e4c4", border: "1px solid #7a5c3c", cursor: "pointer", fontSize: 13.5 }}>离开 ✕</button>
      </header>

      <section style={{ gridArea: "ring", position: "relative", display: "flex", flexDirection: "column", gap: 10, padding: 14, borderRight: "1px solid #4d392c", overflow: "hidden", backgroundColor: "#110d0b" }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/game/ward/arena-night.jpg" alt="竞技场" style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "cover", opacity: 0.24, pointerEvents: "none" }} />
        <div style={{ position: "relative", zIndex: 2, display: "flex", flexDirection: "column", gap: 10, flex: 1, minHeight: 0 }}>
          {err && <div style={{ padding: "6px 10px", backgroundColor: "#4b1f1a", borderLeft: "3px solid #D96C5F", fontSize: 12 }}>{err}</div>}
          {arena && (
            <>
              <div style={{ display: "grid", gridTemplateColumns: "1fr auto 1fr", gap: 10, alignItems: "center" }}>
                <div style={{ display: "flex", gap: 9, alignItems: "center", padding: 9, backgroundColor: "#1b1412", border: "1.5px solid #D96C5F" }}>
                  <Portrait url={hit(arena.leftName)} name={arena.leftName} />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13 }}><b>{arena.leftName}</b><span style={{ color: "#E4B863" }}>{arena.leftOdds}倍</span></div>
                    <div style={{ height: 7, backgroundColor: "#2e2420", marginTop: 5 }}><div style={{ height: "100%", width: `${Math.min(100, arena.leftHp)}%`, backgroundColor: "#D96C5F", transition: "width 0.35s" }} /></div>
                    <small style={{ color: "#c9b59d" }}>{arena.leftHp}</small>
                  </div>
                </div>
                <b style={{ color: "#E4B863", fontSize: 15 }}>对</b>
                <div style={{ display: "flex", gap: 9, alignItems: "center", padding: 9, backgroundColor: "#14191c", border: "1.5px solid #6FB3D2" }}>
                  <div style={{ flex: 1, minWidth: 0, textAlign: "right" }}>
                    <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13 }}><span style={{ color: "#E4B863" }}>{arena.rightOdds}倍</span><b>{arena.rightName}</b></div>
                    <div style={{ height: 7, backgroundColor: "#232a2e", marginTop: 5 }}><div style={{ height: "100%", width: `${Math.min(100, arena.rightHp)}%`, marginLeft: "auto", backgroundColor: "#6FB3D2", transition: "width 0.35s" }} /></div>
                    <small style={{ color: "#b6c7d0" }}>{arena.rightHp}</small>
                  </div>
                  <Portrait url={hit(arena.rightName)} name={arena.rightName} />
                </div>
              </div>

              <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                {arena.status === "ready" && (
                  <>
                    <input value={betAmt} onChange={(e) => setBetAmt(e.target.value.replace(/[^\d]/g, ""))} aria-label="押注金额" style={{ width: 92, padding: "6px 10px", backgroundColor: "#0d0a08", border: "1px solid #8a6c48", color: "#f8efdf", fontSize: 14 }} />
                    <button type="button" onClick={() => setBetAmt("50")} style={{ padding: "6px 10px", backgroundColor: "#241b15", border: "1px solid #7d6140", color: "#e8d5b8", fontSize: 13, cursor: "pointer" }}>50</button>
                    <button type="button" onClick={() => setBetAmt("200")} style={{ padding: "6px 10px", backgroundColor: "#241b15", border: "1px solid #7d6140", color: "#e8d5b8", fontSize: 13, cursor: "pointer" }}>200</button>
                    <button type="button" onClick={() => setBetAmt(String(wallet.amount))} style={{ padding: "6px 10px", backgroundColor: "#3b2c1a", border: "1px solid #c9a45f", color: "#ffe9b8", fontSize: 13, cursor: "pointer" }}>全押</button>
                    <button type="button" disabled={!!arena.bet || wallet.amount < 10} onClick={() => placeBet("left")} style={{ padding: "7px 12px", backgroundColor: arena.bet?.side === "left" ? "#7a5b24" : "#3a2520", border: "1px solid #D96C5F", color: "#fff", cursor: "pointer", fontSize: 13.5 }}>押{arena.leftName}</button>
                    <button type="button" disabled={!!arena.bet || wallet.amount < 10} onClick={() => placeBet("right")} style={{ padding: "7px 12px", backgroundColor: arena.bet?.side === "right" ? "#264e63" : "#1d272c", border: "1px solid #6FB3D2", color: "#fff", cursor: "pointer", fontSize: 13.5 }}>押{arena.rightName}</button>
                    <button type="button" disabled={busy} onClick={() => { setBusy(true); void postArena({ op: "round" }).finally(() => setBusy(false)); }} style={{ padding: "7px 16px", backgroundColor: "#8f3527", border: "1px solid #E4B863", color: "#fff", cursor: "pointer", fontSize: 13.5, fontWeight: 700 }}>开战</button>
                    {me && <button type="button" onClick={() => void postArena({ op: "setup", leftName: me, rightName: arena.rightName === me ? arena.leftName : arena.rightName })} style={{ padding: "7px 12px", backgroundColor: "#26382f", border: "1px solid #69b092", color: "#e5fff2", cursor: "pointer", fontSize: 13.5 }}>亲自上台</button>}
                    <select aria-label="派人上台" value="" disabled={team.length === 0} onChange={(e) => { if (e.target.value) void postArena({ op: "setup", leftName: e.target.value, rightName: arena.rightName === e.target.value ? arena.leftName : arena.rightName }); }} style={{ backgroundColor: "#1d1714", color: "#e8d6bc", border: "1px solid #7d6140", padding: "6px 10px", fontSize: 13.5 }}>
                      <option value="">{team.length ? "派队友或在押者…" : "暂无可派队友"}</option>
                      {team.map((f) => <option key={f.name} value={f.name}>{f.name} · {f.tag}</option>)}
                    </select>
                  </>
                )}
                {arena.status === "fighting" && <span style={{ fontSize: 12, color: "#E4B863" }}>交锋正酣，场边可随时开口</span>}
                {arena.status === "finished" && (
                  <>
                    <span style={{ fontSize: 12.5, color: "#E4B863", fontWeight: 700 }}>{arena.winner === "draw" ? "平手" : `${arena.winner === "left" ? arena.leftName : arena.rightName}胜`}</span>
                    <button type="button" onClick={() => void postArena({ op: "reset" })} style={{ padding: "5px 12px", backgroundColor: "#8f3527", border: "1px solid #E4B863", color: "#fff", cursor: "pointer", fontSize: 12 }}>下一场</button>
                  </>
                )}
              </div>

              <div ref={logRef} style={{ flex: 1, overflowY: "auto", backgroundColor: "#14100e", border: "1px solid #594334", padding: 12, display: "flex", flexDirection: "column", gap: 8, fontSize: 14, lineHeight: 1.6 }}>
                {arena.rounds.length === 0 ? (
                  <div style={{ color: "#b6a187" }}>候场中。落注或换人后开战，战况自会一合合推进并记入战录。</div>
                ) : (
                  arena.rounds.map((rd) => {
                    const mv = rd.moves[0];
                    const ts = TIER_STYLE[mv?.tier || "success"] || TIER_STYLE.success;
                    return (
                      <div key={rd.index} style={{ padding: "7px 9px", backgroundColor: ts.bg, borderLeft: `3px solid ${ts.color}` }}>
                        <span style={{ display: "inline-block", padding: "0 6px", marginRight: 6, fontSize: 10.5, fontWeight: 700, backgroundColor: ts.color, color: "#14100e", borderRadius: 2 }}>{ts.label}</span>
                        <span style={{ color: "#d5c1a4", marginRight: 6 }}>第{rd.index}合</span>
                        {rd.narration}
                        {mv?.damage ? <span style={{ color: "#E4B863", marginLeft: 6 }}>-{mv.damage}</span> : null}
                      </div>
                    );
                  })
                )}
              </div>
            </>
          )}
        </div>
      </section>

      <aside style={{ gridArea: "chat", display: "flex", flexDirection: "column", gap: 10, padding: 16, backgroundColor: "#17120f", minHeight: 0 }}>
        <div style={{ fontSize: 14, color: "#E4B863", fontWeight: 700 }}>铁栅边交谈</div>
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
          {talkPool.map((n) => (
            <button key={n} type="button" onClick={() => setTalkWho(n)} style={{ padding: "6px 12px", fontSize: 13.5, cursor: "pointer", backgroundColor: talkWho === n ? "#6e2b20" : "#261d17", border: talkWho === n ? "1px solid #f3c486" : "1px solid #7d6140", color: "#f5e2c4" }}>{n}</button>
          ))}
        </div>
        <div style={{ flex: 1, overflowY: "auto", backgroundColor: "#110d0b", border: "1px solid #523e30", padding: 12, display: "flex", flexDirection: "column", gap: 8, fontSize: 14, lineHeight: 1.6 }}>
          {msgs.map((m, i) => (
            <div key={i} style={{ padding: "6px 10px", backgroundColor: m.who === "你" ? "#261c17" : "#1a1512", borderLeft: `2px solid ${m.who === "你" ? "#E4B863" : "#6FB3D2"}` }}>
              <b style={{ color: m.who === "你" ? "#f5cf93" : "#9bd1eb" }}>{m.who}：</b>{m.text}
            </div>
          ))}
        </div>
        <form onSubmit={(e) => void sendChat(e)} style={{ display: "flex", gap: 8 }}>
          <input value={talkInput} onChange={(e) => setTalkInput(e.target.value)} maxLength={160} placeholder={`与${talkWho}交谈或朝台上喊话…`} style={{ flex: 1, padding: "9px 12px", backgroundColor: "#0d0a08", border: "1px solid #6e5539", color: "#f8efdf", fontSize: 14 }} />
          <button type="submit" disabled={!talkInput.trim()} style={{ padding: "9px 16px", backgroundColor: "#8f3527", border: "1px solid #d67663", color: "#fff", cursor: "pointer", fontSize: 13.5 }}>发送</button>
        </form>
      </aside>
    </div>
  );
}
