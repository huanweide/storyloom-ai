"use client";

import { useEffect, useRef, useState } from "react";
import type { shadowView } from "@/core/game/shadow-actions";
import { onLedgerChanged } from "@/core/game/ledger-bus";
import { shadowPlan, type ShadowPlan } from "@/core/game/shadow-intent";

type Props = {
  mode?: "act" | "return";
  sessionId: string;
  targetName: string;
  onChanged: () => void;
  onIntent?: (text:string) => void;
};
type Offer = ReturnType<typeof shadowView> & {sagaId:string};
const endpoint = "/api/game/world/shadow";

export function ShadowActions(props: Props) {
  return <Actions key={JSON.stringify([props.sessionId, props.targetName, props.mode])} {...props} />;
}

function warning(plan:ShadowPlan, offer:Offer) {
  const masked = plan.maskFirst || offer.masked;
  if (plan.op === "unmask") return "露出真容，旧案仍在。";
  if (plan.op === "mask") return "遮住面容，熟人仍可能听出声音。";
  if (plan.op === "scout") return "花一点工夫，先看清对方的架势。";
  if (plan.op === "cash" || plan.op === "item")
    return "失手也算今日一次，可能被目击" + (masked ? "、扯落面具。" : "。");
  return (plan.op==="challenge" ? "喝声可能被旧识认出。" : "") + "出手即入战，目击者能报官。";
}

function Actions({sessionId,targetName,onChanged,onIntent,mode}:Props) {
  const [offer,setOffer] = useState<Offer>();
  const [open,setOpen] = useState(false);
  const [group,setGroup] = useState<"steal"|"strike">();
  const [draft,setDraft] = useState("");
  const [plan,setPlan] = useState<ShadowPlan>();
  const [notice,setNotice] = useState("");
  const [stock,setStock] = useState(false);
  const [revision,refresh] = useState(0);
  const [busy,setBusy] = useState(false);
  const pending = useRef(false);
  const mounted = useRef(false);
  useEffect(()=>onLedgerChanged(({source})=>{
    if(source==="interact" && !pending.current)refresh(r=>r+1);
  }),[]);

  useEffect(() => {
    mounted.current = true;
    const controller = new AbortController();
    const query = new URLSearchParams({sessionId,targetName});
    fetch(endpoint+"?"+query,{signal:controller.signal,cache:"no-store"})
      .then(res => res.json())
      .then(data => {
        if (controller.signal.aborted) return;
        if (data.ok) setOffer(data);
        else setNotice(data.error || "未能见面。");
      })
      .catch(()=> { if (!controller.signal.aborted) setNotice("暂未接通。"); });
    return () => {mounted.current=false; controller.abort();};
  },[sessionId,targetName,revision]);

  function openBattle(sagaId:string,battleId:string) {
    window.dispatchEvent(new CustomEvent("storyloom:shadow-battle",{detail:{sessionId,sagaId,battleId}}));
  }
  function cancel() {
    setPlan(undefined);
    setGroup(undefined);
    setDraft("");
    setNotice("");
    setStock(false);
  }
  function choose(next:ShadowPlan) {
    cancel();
    setPlan(next);
  }
  async function send(preview:boolean) {
    if (!offer || pending.current || (preview ? !draft.trim() : !plan)) return;
    pending.current=true;
    setBusy(true);
    setNotice("");
    try {
      const action = preview ? {op:"preview",text:draft.trim()} : plan;
      const res = await fetch(endpoint,{
        method:"POST",headers:{"Content-Type":"application/json"},
        body:JSON.stringify({sessionId,targetName,token:offer.token,...action}),
      });
      const data = await res.json();
      if (!mounted.current) return;
      if (!data.ok) {
        setPlan(undefined);
        setGroup(undefined);
        setNotice(data.error || "眼前情形已变。");
        if (data.token) setOffer(data);
        else refresh(r=>r+1);
        return;
      }
      if (preview) {
        setOffer(data);
        if (!data.handled) {
          if (onIntent) onIntent(draft.trim());
          else setNotice("这句话可交给主回合。");
          return;
        }
        setPlan(data.plan);
        setStock(data.stock);
        return;
      }
      cancel();
      setStock(data.stock);
      setNotice([data.line,data.reaction].filter(Boolean).join(" "));
      setOffer(undefined);
      refresh(r=>r+1);
      if (data.battleId) openBattle(data.sagaId,data.battleId);
      onChanged();
    } catch {
      setPlan(undefined);
      setNotice(preview ? "暂未接通。" : "请核对行囊与案卷。");
      refresh(r=>r+1);
    } finally {
      pending.current=false;
      setBusy(false);
    }
  }
  function button(label:string,run:()=>void,disabled=false) {
    return <button type="button" className="mvi-chip" disabled={busy || disabled} onClick={run}>{label}</button>;
  }
  const status = (notice || busy || stock) && <span role="status" style={{fontSize:13,overflowWrap:"anywhere"}}>
    {busy ? "…" : notice} {stock && <small>保底演出中</small>}
  </span>;

  if (mode === "return") {
    if (!offer?.lost && !status) return null;
    return <>
      {offer?.lost && !plan && button("归还",()=>choose(shadowPlan("return")))}
      {offer?.lost && plan && <span className="mvi-chips">
        <span>{offer.lost}</span>{button("交还",()=>send(false))}{button("撤销",cancel)}
      </span>}
      {status}
    </>;
  }

  const theft = plan?.op==="cash" || plan?.op==="item";
  const needsMask = plan?.op==="mask" || plan?.maskFirst && !offer?.masked;
  const blocked = !offer?.free || (needsMask && !offer.hasMask) || (theft && offer.tried)
    || (plan?.op!=="unmask" && plan?.op!=="mask" && (!offer.near || offer.blocked));
  return <div data-shadow-actions="" style={{display:"grid",gap:6,minWidth:0,maxWidth:"100%",overflowWrap:"anywhere",lineHeight:1.55}}>
    <div className="mvi-chips">
      <button type="button" className={"mvi-chip"+(open?" is-picked":"")} aria-expanded={open}
        disabled={busy} onClick={()=>{if(open)cancel(); setOpen(!open);}}>暗中</button>
      {offer?.battleId && button("回战阵",()=>openBattle(offer.sagaId,offer.battleId!))}
    </div>
    {open && <>
      {!offer && notice && button("重试",()=>refresh(r=>r+1))}
      {offer && <>
        <small>{[offer.masked?"已蒙面":offer.hasMask?"有面具":"无面具 · 黑市巷口",
          offer.near ? (offer.alone?"独处":"旁人在场"):"未在身边",offer.cover?"有遮挡":"无遮蔽",
          offer.tried?"今日已试，已有提防":"今日未试"].join(" · ")}</small>
        {offer.warning && <small>{offer.warning}</small>}
        {offer.free && !group && !plan && <>
          <div style={{display:"flex",gap:6,minWidth:0,flexWrap:"wrap"}}>
            <input aria-label="暗中声明" value={draft} maxLength={500} disabled={busy}
              placeholder="你打算怎么做？" style={{flex:"1 1 9em",minWidth:0,maxWidth:"100%",background:"#fff9eb",color:"#422e1c",padding:"6px 8px",border:"1px solid #b99464",borderRadius:6}}
              onChange={e=>setDraft(e.target.value)} onKeyDown={e=>{
                if(e.key==="Enter" && !e.nativeEvent.isComposing){e.preventDefault();e.stopPropagation();void send(true);}
              }}/>
            {button("拟定",()=>send(true),!draft.trim())}
          </div>
          <div className="mvi-chips">
            {button(offer.masked?"摘面":"蒙面",()=>choose(shadowPlan(offer.masked?"unmask":"mask")),!offer.masked&&!offer.hasMask)}
            {offer.near && !offer.blocked && !offer.tried && button("偷窃",()=>{cancel();setGroup("steal");})}
            {offer.near && !offer.blocked && button("行刺",()=>{cancel();setGroup("strike");})}
          </div>
        </>}
        {group && <div className="mvi-chips">
          {group==="steal" ? <>
            {offer.cash && button("钱袋",()=>choose(shadowPlan("cash")))}
            {offer.item && button("随身物",()=>choose(shadowPlan("item")))}
            {!offer.cash && !offer.item && <span>无物可取</span>}
          </> : <>
            {offer.prepared ? <span>已看清架势</span> : button("踩点",()=>choose(shadowPlan("scout")))}
            {button("默袭",()=>choose(shadowPlan("strike")))}
            {button("喝阵",()=>choose(shadowPlan("challenge")))}
          </>}
          {button("撤销",cancel)}
        </div>}
        {plan && <>
          <b>{plan.label}{!["mask","unmask"].includes(plan.op) && " · "+targetName}</b>
          <small>{warning(plan,offer)}</small>
          <div className="mvi-chips">{button("确认",()=>send(false),!!blocked)}{button("撤销",cancel)}</div>
        </>}
      </>}
      {status}
    </>}
  </div>;
}
