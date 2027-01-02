"use client";
import { numberedName } from "@/core/game/item-reference";

import { useEffect, useRef, useState } from "react";
import type { AuctionAction, AuctionView } from "@/core/game/rain-auction-game";
import styles from "./RainAuction.module.css";

type Props = { sessionId: string; onClose: () => void; onChanged: () => void; street?: boolean; initialText?: string; initialTarget?:string };
type View = AuctionView & { rev: string; notice?: string; leave?: boolean };
const endpoint = "/api/game/world/auction";

// 无图片的旧物也有对应的陈列纹样，物名和品相仍取自行囊。
function Exhibit({ name }: { name: string }) {
  return (
    <svg className={styles.exhibit} viewBox="0 0 160 160" aria-hidden="true">
      <g stroke="#efcd88" strokeWidth="2.4" strokeLinejoin="round" strokeLinecap="round" fill="#1c5c59">
        {/玉|珠|环|扣|佩|璧/.test(name) ? <>
          <path d="M80 7Q52 33 80 37Q108 33 80 7M80 39v10M80 119v13" fill="none" />
          <circle cx="80" cy="82" r="41" fill="#528e77" />
          <circle cx="80" cy="82" r="32" strokeDasharray="3 6" />
          <circle cx="80" cy="82" r="15" fill="#10262a" />
          <path d="M76 128l-6 23h20l-6-23Z" fill="#a54330" />
        </> : /草|参|芝|叶|花|药/.test(name) ? <>
          <path d="M78 98Q81 42 43 30Q46 63 78 66M78 86Q85 45 126 46Q116 83 78 86M78 63Q71 23 94 13Q104 41 78 63" />
          <path d="M78 88q-22 9-16 31l-12 23 25-26 4 32 9-30 21 20-16-32q1-16-15-18Z" fill="#bc8347"/>
          <path d="M73 99l16 4m-21 4 15 4M78 78l-35-7" fill="none"/>
          {[35,45,54].map((x,i)=><circle key={x} cx={x} cy={71+i%2*9} r="6" fill="#b94434"/>)}
        </> : /剑|刃|刀|枪/.test(name) ? <g transform="rotate(36 80 80)">
          <path d="M80 4L69 30v79h22V30Z" fill="#b4d6cf"/><path d="M80 14v94" stroke="#306267"/>
          <path d="M73 112h14v37H73Z" fill="#813e28"/><path d="M45 104l35 5 35-5-9 13H54Z"/>
        </g> : /书|卷|经|谱|册|法/.test(name) ? <g transform="rotate(12 80 80)">
          <path d="M38 24h84v113H38Z" fill="#c39861"/><path d="M33 19h84v111H33Z"/>
          <path d="M46 19v111M33 34h17m-17 23h17M33 85h17m-17 29h17"/><path d="M90 29h14v48H90Z" fill="#efcd88"/>
        </g> : <>
          <path d="M23 69Q23 36 49 36h62q26 0 26 33v53H23Z" fill="#80452f"/>
          <path d="M23 69h114v12H23ZM42 38v84h10V37ZM108 37v85h10V38Z"/>
          <path d="M70 68h20v23L80 99 70 91Z" fill="#c09250"/><circle cx="80" cy="80" r="4"/>
        </>}
      </g>
    </svg>
  );
}
type Seat = View["seats"][number];
function Rail({seats,focus,disabled}:{seats:Seat[];focus:(seat:Seat)=>void;disabled:boolean}) {
  return <aside className={styles.rail}>
    {seats.map((p,i)=><button type="button" key={i} className={styles.card} data-lead={p.leading}
      disabled={disabled || p.key==="s-1"} onClick={()=>focus(p)} aria-label={"看向"+p.name}>
      {p.portrait?<img src={p.portrait} alt=""/>:<span className={styles.veil}>隐</span>}
      <span className={styles.identity}><b>{p.name}</b>
        <small>{p.leading?"领价":p.seller?"寄主":p.mine?"自己":p.mood||p.role||"席客"}</small>
      </span>
    </button>)}
  </aside>;
}

async function request(sessionId: string, signal: AbortSignal, street = false, action?: AuctionAction, rev?: string): Promise<View> {
  const response = await fetch(endpoint + (action ? "" : "?sessionId=" + encodeURIComponent(sessionId)+(street?"&street=1":"")), {
    signal, cache: "no-store", method: action ? "POST" : "GET",
    headers: { "Content-Type": "application/json" },
    body: action ? JSON.stringify({ ...action, sessionId, rev, street }) : undefined,
  });
  const result = await response.json();
  if (!response.ok) throw Error(result.error || "账房未能核准。");
  return result;
}

export function RainAuction(props: Props) {
  return <AuctionRoom key={props.sessionId} {...props} />;
}
export function RainDeclaration(props: Props) {
  return <RainAuction {...props} street />;
}

function AuctionRoom({sessionId,onClose,onChanged,street=false,initialText="",initialTarget}:Props) {
  const [view, setView] = useState<View>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [ledger, showLedger] = useState(false);
  const [selling, sell] = useState(false);
  const [index, pick] = useState(0);
  const [reserve, setReserve] = useState("");
  const [words, write] = useState(initialText);
  const [target, aim] = useState<Seat>();
  const [hints, suggest] = useState<string[]>([]);
  const [latest, showLatest] = useState(false);
  const input=useRef<HTMLInputElement>(null);
  function fill(line:string) {
    write(line);
    suggest([]);
    input.current?.focus();
  }
  function focus(p:Seat) {
    aim(p.mine?undefined:p);
    suggest(p.mine?["寄拍承诺：","查看当票"]:[`向${p.name}施压`,`挑衅${p.name}`,`向${p.name}耳语：`]);
  }
  const [finalSeats, finish] = useState<View["seats"]>();
  const dialog = useRef<HTMLDialogElement>(null);
  const pending = useRef<AbortController | null>(null);

  useEffect(() => {
    const node = dialog.current!;
    node.showModal();
    const ctrl = new AbortController();
    pending.current = ctrl;
    request(sessionId, ctrl.signal,street).then(v => {
      if (!ctrl.signal.aborted) {
        setView(v);
        const candidates=initialTarget?v.seats.filter(p=>!p.mine&&p.name===initialTarget):[];
        if(candidates.length===1)aim(candidates[0]);
      }
    }).catch(() => {
      if (!ctrl.signal.aborted) setError("未能入席，请重新登楼。");
    }).finally(() => { if (pending.current === ctrl) pending.current = null; });
    return () => { pending.current?.abort(); node.close(); };
  }, [sessionId,street,initialTarget]);

  function reset(nextSelling = false, nextIndex = 0) {
    sell(nextSelling);
    pick(nextIndex);
    setReserve("");
    suggest([]);
    aim(undefined);
    showLatest(false);
    finish(undefined);
    setError("");
  }
  async function act(action: AuctionAction) {
    if (!view || pending.current) return;
    const ctrl = new AbortController();
    pending.current = ctrl;
    setBusy(true);
    setError("");
    try {
      const next = await request(sessionId, ctrl.signal,street,{ ...action, text:action.text ?? words.trim() }, view.rev);
      if (ctrl.signal.aborted) return;
      setView(next);
      if(next.leave) {onClose();return;}
      if(next.notice) {reset();setError(next.notice);onChanged();return;}
      if (action.op !== "mask") {
        reset();
        write("");
        showLatest(true);
        if (view.active && !next.active) finish(view.seats);
      }
      onChanged();
    } catch (e) {
      if (ctrl.signal.aborted) return;
      reset();
      setError(e instanceof Error ? e.message : "请重查。");
      try { setView(await request(sessionId, ctrl.signal,street)); }
      catch { if (!ctrl.signal.aborted) setView(undefined); }
    } finally {
      pending.current = null;
      setBusy(false);
    }
  }
  const active = view?.active;
  const receipt = finalSeats ? view?.ledger[0] : undefined;
  const goods = (selling ? view?.goods : view?.lots) ?? [];
  const selected = goods[index];
  const exhibit = active || receipt || selected;
  const unit = receipt?.currency || view?.currency;
  const host = !active && !receipt && !selling ? view?.lots[index]?.host : undefined;
  const seats = (finalSeats || view?.seats || []).map(p => ({
    ...p, seller: selling ? p.mine : host ? false : p.seller,
    leading: receipt ? p.name === receipt.buyer : p.leading,
  }));
  if (host) {
    const match = seats.findIndex(p => p.name === host.name && !p.mine);
    seats.splice(match < 0 ? 1 : match, 1, host);
  }
  const amount = Number(reserve || selected?.reserve);
  const sealed=!!(active?.sealed || !active && !selling && view?.lots[index]?.sealed);
  const nameAt=(i:number)=>view?numberedName(view.assets,view.assets[i],"件"):"";
  const pawnAt=(i:number)=>view?numberedName(view.pawns,view.pawns[i],"张"):"";
  const send=()=>{if(words.trim()) void act({op:"declare",target:target?.key,key:selected?.key})};
  const title = receipt ? receipt.voided ? "撤拍" : receipt.price ? "成交" : "流拍" :
    active ? active.voided ? "待撤拍" : sealed ? "暗标" : "竞价" : selling ? "下场寄拍" : sealed ? "暗拍预展" : "预展";
  return <dialog ref={dialog} className={styles.room} aria-label={street?"临场行动":"情报阁拍卖会"}
    onCancel={event => { event.preventDefault(); if (!pending.current) onClose(); }}
    onKeyDown={event => event.stopPropagation()}>
    <header className={styles.head}>
      <div>{view && <>钱囊　<strong>{view.balance}</strong> {view.currency}</>}</div>
      <h1>{street ? view?.place : "情报阁"} <span>{view?.trade?"拍卖会":"席间"}</span></h1>
      <div>
        <button disabled={!view || busy} onClick={() => showLedger(!ledger)}>{ledger ? "回席" : "账簿"}</button>
        <button disabled={busy} onClick={onClose}>退场</button>
      </div>
    </header>
    {ledger && view ? <section className={styles.book}>
      <h2>落槌簿</h2>
      {view.quote && <p>{view.quote.replacing ? view.quote.name+" 换回 "+view.quote.replacing : "柜上估价　"+view.quote.name+"　"+view.quote.amount+unit}</p>}
      {view.pawns.map((x,i)=><article key={"pawn"+i}><b>{pawnAt(i)}</b><span>第{x.due}日到期</span><strong>赎价 {x.redeem}{unit}</strong></article>)}
      {view.upcoming.map((x,i)=><article key={"ticket"+i}><b>{x.name}</b><span>第{x.day}日</span><strong>{x.sealed?"暗拍":"明拍"}</strong></article>)}
      {view.contracts.map(x=><article key={x.id}><b>{x.text}</b><span>{x.by}　→　{x.to}</span><strong>{x.permanent?"长契":x.kept?"已履":"待履"}</strong></article>)}
      {!view.ledger.length && <p>尚无落槌</p>}
      {view.ledger.map((row,i) => <article key={i}>
        <b>{row.name}</b><span>{row.seller}　{row.buyer && "→　" + row.buyer}</span>
        <strong>{row.voided ? "撤拍" : row.price ? row.price + row.currency : "流拍"}</strong>
      </article>)}
    </section> : <>
      <main className={styles.floor}>
        <Rail disabled={!!receipt||busy} focus={focus} seats={seats.filter((_,i) => i % 2 === 0)} />
        <section className={styles.stage}>
          <div className={styles.caption}>{title} {!active && !receipt && goods.length > 1 && <span>　{index+1} / {goods.length}</span>}</div>
          {exhibit ? <>
            <button className={styles.medal} disabled={!!receipt} aria-label="看向拍品"
              onClick={()=>suggest(selling?["寄拍"+exhibit.name+"，底价"+amount]:["验货「"+exhibit.name+"」","唱衰这件拍品","捧价"])}>
              <Exhibit name={exhibit.name}/></button>
            <h2>{exhibit.name}</h2>
            {"detail" in exhibit && exhibit.detail && <p>{exhibit.detail}</p>}
            <div className={styles.price}>
              {receipt ? receipt.buyer ? <>{receipt.buyer}　<strong>{receipt.price}</strong> {unit}</> : "未交割" :
                active?.price ? <>{active.leader}　<strong>{active.price}</strong> {unit}</> :
                selling ? <label>底价　<input aria-label="底价" inputMode="numeric" value={reserve}
                  placeholder={String(selected?.reserve)} onChange={e=>setReserve(e.target.value.replace(/\D/g,"").slice(0,7))} /> {unit}</label>
                : <>起价　<strong>{active?.reserve ?? selected?.reserve}</strong> {unit}</>}
            </div>
          </> : <h2>{!view ? (error ? "席门已闭" : "入席中") : selling ? "行囊无可寄之物" : !view.trade ? view.place : "暂未上拍"}</h2>}
        </section>
        <Rail disabled={!!receipt||busy} focus={focus} seats={seats.filter((_,i) => i % 2 === 1)} />
      </main>
      <section className={styles.bids} aria-live="polite">
        {error ? <p role="alert">{error}</p> : (active || receipt || latest) ?
          view?.lines.slice(-2).map((line,i)=><p key={i}>{line}</p>) :
          selected && <p>{selling ? view?.self : selected.seller}　·　{selected.name} 一件</p>}
      </section>
      {view && <fieldset className={styles.controls} disabled={busy}>
        {!receipt && !active?.voided && <>
          <div className={styles.hints}>
            {target && <button onClick={()=>{aim(undefined);suggest([])}}>{target.name} ×</button>}
            {hints.map(h=><button key={h} onClick={()=>fill(h)}>{h}</button>)}
            {!hints.length && view.quote && <>{(view.quote.replacing?["成交"]:["成交","再加一点"]).map(h=><button key={h} onClick={()=>fill(h)}>{h}</button>)}</>}
          </div>
          <div className={styles.writer}>
            <select aria-label="行囊与本事" value="" onChange={e=>{
              const [kind,id]=e.target.value.split(":");
              const i=Number(id);
              if(kind==="art")fill("暗中施展"+view.skills[i]);
              if(kind==="pawn")fill("赎回"+pawnAt(i));
              if(kind==="asset"){
                const x=view.assets[i];
                const prefix=(x.worn?"脱下":"")+nameAt(i);
                suggest([...(x.canUse?["暗中用"+x.name]:[]),...(view.trade?[prefix+"押在柜上，活当三天",prefix+"死当","下次寄拍"+prefix+"，底价10"]:[])]);
              }
              if(kind==="object"){
                if(id==="cup")suggest(view.assets.filter(x=>x.canUse).map(x=>"暗中用"+x.name+"，趁倒酒放入杯里"));
                if(id==="sign")fill(sealed?"递暗标 ":"出价 ");
                if(id==="hammer")fill("请槌");
                if(id==="terms")fill("下次"+(view.dark?"暗拍":"寄拍")+"承诺：");
              }
            }}>
              <option value="" disabled>随身</option>
              <optgroup label="眼前">
                {active && !active.mine && !active.barred && <option value="object:sign">{sealed?"暗标纸":"号牌"}</option>}
                {active?.mine && <option value="object:hammer">拍卖锤</option>}
                {view.trade && <option value="object:terms">契纸</option>}
                {view.assets.some(x=>x.canUse) && <option value="object:cup">杯盏</option>}
              </optgroup>
              <optgroup label="行囊">
                {view.assets.map((x,i)=><option key={i} value={"asset:"+i}>{nameAt(i)}{x.worn?" · 穿戴中":""}</option>)}
              </optgroup>
              <optgroup label="本事">
                {view.skills.map((x,i)=><option key={i} value={"art:"+i}>{x}</option>)}
              </optgroup>
              {view.pawns.length>0 && <optgroup label="当票">
                {view.pawns.map((x,i)=><option key={i} value={"pawn:"+i}>{pawnAt(i)} · {x.redeem}{unit}</option>)}
              </optgroup>}
            </select>
            <input ref={input} aria-label="随行动说一句" placeholder={sealed?"写暗标或说一句…":"说一句，做点什么…"} maxLength={120}
              value={words} onChange={e=>write(e.target.value)}
              onKeyDown={e=>{if(e.key==="Enter"&&!e.nativeEvent.isComposing){e.preventDefault();send()}}}/>
            <button className={styles.primary} disabled={!words.trim()} onClick={send}>行动</button>
          </div>
        </>}
        <div>
          {receipt ? <button className={styles.primary} onClick={()=>reset()}>再看</button> :
            active ? active.voided ? <button onClick={()=>act({op:"pass"})}>撤拍</button> :
            active.mine ? <button className={styles.primary} onClick={()=>act({op:"call"})}>{sealed?"揭标":"请槌"}</button> :
            <>
              {!sealed && <button className={styles.primary} disabled={active.next>view.balance}
                onClick={()=>act({op:"bid",steps:1})}>跟价 {active.next}</button>}
              <button onClick={()=>act({op:"pass"})}>{active.barred?"等揭标":"放弃"}</button>
            </> : view.trade && <>
              {!view.fixedMask && <button disabled={!view.hasMask} title={view.hasMask?"":"黑市 · 巷口"} onClick={()=>act({op:"mask"})}>{view.masked?"摘面":view.hasMask?"蒙面":"缺面具"}</button>}
              {goods.length>1 && <button onClick={()=>reset(selling,(index+goods.length-1)%goods.length)}>上件</button>}
              {selected && <button className={styles.primary} disabled={selling && (amount<1 || amount>1000000)}
                onClick={()=>selling ? fill("下次寄拍"+selected.name+"，底价"+amount) : act({op:"open",key:selected.key})}>
                {selling?"拟单":"开拍"}</button>}
              {goods.length>1 && <button onClick={()=>reset(selling,(index+1)%goods.length)}>下件</button>}
              <button onClick={()=>reset(!selling)}>{selling?"预展":"寄拍"}</button>
            </>}
        </div>
      </fieldset>}
    </>}
  </dialog>;
}
