"use client";
import { formatCalendarClock, formatDurationDays } from "@/core/game/world-clock";
import { useCallback, useEffect, useState } from "react";
import { requestCharacterCard } from "@/core/game/character-card-bus";
import { notifyLedgerChanged } from "@/core/game/ledger-bus";
import type { boardView } from "@/core/game/commission-actions";
import { Icon } from "@/components/ui/icons";
import "./commissions.css";

type View = ReturnType<typeof boardView>;
const api = "/api/game/world/commissions";
async function call(sessionId: string, body?: Record<string, string | number>, people = false) {
  const res = await fetch(body ? api : api + "?sessionId=" + encodeURIComponent(sessionId) + (people ? "&observers=1" : ""),
    body ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ sessionId, ...body }) } : { cache: "no-store" });
  const data = await res.json();
  if (!res.ok || !data.ok) throw new Error(data.error || "榜房没有回应。");
  return data;
}
const failure = (e: unknown) => e instanceof Error ? e.message : "连接中断，请稍后再试。";

type Props = {
  sessionId: string; locked: boolean; hidden: boolean;
  onAct?: (intent: string) => void; onClose?: () => void; onChat?: (name: string) => void;
  onChange: () => void; onCount: (n: number) => void; onBusy: (action: string) => void;
};
export function WorldCommissions({ sessionId, locked, hidden, onAct, onClose, onChat, onChange, onCount, onBusy }: Props) {
  const [view, setView] = useState<View>();
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");
  const [leaving, setLeaving] = useState("");
  const [model, setModel] = useState("");
  const [removing, setRemoving] = useState("");
  const [retry, setRetry] = useState(0);
  const update = useCallback((v: View) => {
    setView(v);
    onCount(v.jobs.filter(j => j.stage === "open").length);
  }, [onCount]);
  useEffect(() => {
    let live = true;
    setError("");
    call(sessionId).then(r => { if (live) { update(r.view); setModel(r.model); } }).catch(e => { if (live) setError(failure(e)); });
    return () => { live = false; };
  }, [sessionId, update, retry, hidden]);
  async function submit(action: string, id = "") {
    if (busy || locked) return;
    setError(""); setMsg(""); setBusy(action); setRemoving(""); onBusy("letter:" + action); setLeaving("");
    try {
      const r = await call(sessionId, { action, id, revision: view?.revision ?? 0 });
      update(r.view); setMsg(r.message);
      notifyLedgerChanged("world");
      if (action === "take" || action === "deliver" || action === "leave") onChange();
    } catch (e) { setError(failure(e)); }
    finally { setBusy(""); onBusy(""); }
  }
  function act(text: string) {
    if (onAct) { onClose?.(); onAct(text); }
  }
  if (hidden) return null;
  const jobs = [...view?.jobs || []].sort((a,b) => Number(b.stage === "taken") - Number(a.stage === "taken"));
  const swappable = jobs.filter(j => !j.kept && j.stage === "open").length;
  const full = jobs.length >= 8;
  const nextBatch = !!view?.heard || full;
  const generating = busy === "listen" || busy === "refresh";
  return <section className="wc-post" aria-label="人物委托">
    <header>
      <span className="wc-mark" aria-hidden="true"><Icon name="scroll" size={20} /></span>
      <div><h4>人物来信 {view && <small>{formatCalendarClock(view)}</small>}</h4>
        <p>{nextBatch ? swappable ? "换信只替换未留的 " + swappable + " 张。已接和留帖不换，过期或事由消失仍会撤榜。" :
          full ? "榜位已满，先取消留帖或删除未接的来信。" : "已留和已接的信照旧，可继续听取。" :
          "点听取才请人递帖。只看榜、留帖或删除都不请求模型。"}</p>
      </div>
      <div className="wc-delivery">
        <button type="button" className="tk-go" disabled={locked || !view || (full && !swappable)}
          onClick={() => void submit(nextBatch ? "refresh" : "listen")}>
          <Icon name={nextBatch ? "refresh" : "scroll"} size={15} />
          {generating ? "正在收信…" : nextBatch && swappable ? "换一批来信" : "听取新委托"}
        </button>
        <small>{model}</small>
      </div>
    </header>
    {error && <div className="tk-err" role="alert">{error}
      <button type="button" className="tk-back-link" onClick={() => setRetry(x => x + 1)}>重读榜单</button>
    </div>}
    {msg && <p className="tk-notice" role="status">{msg}</p>}
    {!!jobs.length && <div className="wc-letters">
      {jobs.map(j => {
        const mine = j.stage === "taken";
        return <article data-letter={j.id} className={"wc-paper" + (mine ? " wc-taken" : j.kept ? " wc-kept" : "")} key={j.id}>
          <div className="wc-stamp"><span>{j.origin}</span>
            <span>{mine ? "履约中" : j.until === null ? "长期挂榜" : "余 " + formatDurationDays(j.until - view!.day)}</span>
            <span className="tk-seal">{mine ? j.blocked ? "在办" : "可交" : j.kept ? "已留" : j.stranger ? "初见" : "故交"}</span>
          </div>
          <h4>{j.title}</h4>
          <blockquote>{j.letter}</blockquote>
          <div className="wc-by"><small>{[j.faction, j.role].filter(Boolean).join(" · ")}</small>
            <button className="tk-back-link" type="button" onClick={() => requestCharacterCard(j.issuer)}
              title={"查阅" + j.issuer + "的人物卡"}>{j.issuer} <Icon name="arrowRight" size={13} /></button>
          </div>
          {onChat && (mine || !j.stranger) && <button type="button" className="wc-write" disabled={locked} onClick={() => onChat(j.issuer)}>给{j.issuer}传音</button>}
          <div className="wc-terms">
            <p><b>所求</b>{j.proof === "item" ? "交付 " + j.subject + " × 1" : j.proof === "deed" ? j.verb + j.subject : "带回「" + j.subject + "」的消息"}</p>
            {j.destination && <p><b>地点</b>{[j.parent, j.destination].filter(Boolean).join(" › ")}{mine && (j.here ? " · 已抵达" : " · 地图已标")}</p>}
            <p><b>酬谢</b>{j.pay}</p>
          </div>
          {mine && j.evidence && <p className="wc-proof">{j.proof === "deed" ? "办事回执" : "已得线索"} · {j.evidence}</p>}
          {j.blocked && <p className="wc-block">{j.blocked}</p>}
          <footer>
            {!mine ? removing === j.id ? <>
              <small>删除此帖，保留人物</small>
              <button className="tk-back" type="button" onClick={() => setRemoving("")}>取消</button>
              <button className="tk-ghost" type="button" disabled={locked} onClick={() => void submit("remove", j.id)}>确认删除</button>
            </> : <>
              <button className="tk-ghost" type="button" disabled={locked} onClick={() => setRemoving(j.id)}>删除</button>
              <button className="tk-back wc-pin" type="button" disabled={locked} aria-pressed={j.kept}
                onClick={() => void submit(j.kept ? "unkeep" : "keep", j.id)}>{j.kept ? "取消留帖" : "留帖"}</button>
              <button className="tk-go" type="button" disabled={locked || !!j.blocked}
                onClick={() => void submit("take", j.id)}>揭榜</button>
            </> :
              leaving === j.id ? <>
                <small>辞去会损及交情</small>
                <button className="tk-back" type="button" onClick={() => setLeaving("")}>返回</button>
                <button className="tk-ghost" type="button" disabled={locked} onClick={() => void submit("leave", j.id)}>确认辞去</button>
              </> : <>
                <button className="tk-ghost" type="button" disabled={locked} onClick={() => setLeaving(j.id)}>辞去</button>
                {onAct && <button className="tk-back" type="button" disabled={locked} onClick={() =>
                  act(j.destination && !j.here ? "前往" + j.destination + "。" :
                    "为" + j.issuer + "的委托「" + j.title + "」" + (j.proof === "item" ? "寻找" : j.proof === "deed" ? j.verb : "打听") + j.subject + "。")}>{j.here ? "办事" : "动身"}</button>}
                <button className="tk-go tk-done" type="button" disabled={locked || !!j.blocked}
                  onClick={() => void submit("deliver", j.id)}>{j.proof === "item" ? "交物领酬" : "交差领酬"}</button>
              </>}
          </footer>
        </article>;
      })}
    </div>}
    {!!view?.promises.length && <details><summary>待兑现的承诺 · {view.promises.length}</summary>
      {view.promises.map(p => <div className="wc-by" key={p.id}><span>{p.by} · {p.what}（第 {p.due} 轮前）</span>
        {onChat && <button className="tk-back-link" type="button" disabled={locked} onClick={() => onChat(p.by)}>传音讨诺</button>}</div>)}
    </details>}
    {!!view?.history.length && <details><summary>旧帖 · {view.history.length}</summary>
      {view.history.map(h => <p key={h.id}>{h.issuer} · {h.title}　{h.note}</p>)}
    </details>}
  </section>;
}

export function ShowPossession({ sessionId, item, startOpen = false, captive=false, onShown }: { sessionId: string; item: string; startOpen?: boolean; captive?:boolean; onShown?:()=>void }) {
  const [names, setNames] = useState<string[]>();
  const [to, setTo] = useState("");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const [expanded, setExpanded] = useState(startOpen);
  useEffect(() => {
    if (!expanded) return;
    let active = true;
    setBusy(true); setMsg("");
    call(sessionId, undefined, true).then(r => {
      if (!active) return;
      setNames(r.names); setTo(r.names[0] || "");
      if (!r.names.length) { setMsg("此地暂无可出示的对象。"); setExpanded(false); }
    }).catch(e => { if (active) { setExpanded(false); setMsg(failure(e)); } })
      .finally(() => { if (active) setBusy(false); });
    return () => { active = false; };
  }, [sessionId, expanded]);
  async function show() {
    if (!names?.length) { setExpanded(true); return; }
    if (busy) return;
    setBusy(true); setMsg("");
    try {
      const r = await call(sessionId, { action: "show", item, to });
      setMsg(r.message); notifyLedgerChanged("world"); onShown?.();
    } catch (e) { setMsg(failure(e)); }
    finally { setBusy(false); }
  }
  return <section className="wc-show" aria-label={captive?"出示本人":"出示物品"}>
    {!!names?.length && <select autoFocus={startOpen} aria-label="出示给谁" value={to} disabled={busy} onChange={e => { setTo(e.target.value); setMsg(""); }}>
      {names.map(n => <option key={n}>{n}</option>)}
    </select>}
    <button type="button" disabled={busy} onClick={() => void show()}>{names?.length ? "向此人出示" : captive?"出示本人":"展示物品"}</button>
    {!captive && <small>不消耗物品</small>}{msg && <p role="status">{msg}</p>}
  </section>;
}

