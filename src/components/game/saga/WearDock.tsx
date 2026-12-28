"use client";
import {useState} from "react";
import {ATTIRE_SLOTS,type AttireState} from "@/core/game/attire";
import {actualItems,cleanTrace,landingOptions,type PendingFinish,type WearPiece} from "@/core/game/wear-memory";
import {WARDROBE_SETS} from "@/core/game/wardrobe";
import {CLOUD_SET} from "@/core/game/pink-layers";
import {outfit} from "@/core/game/wear-closet";
export type ClosetDraft={catalog:WearPiece[];attire:AttireState;receiver:string;forSelf?:boolean;ids:string[]};
type Post=(p:Record<string,unknown>,label:string)=>Promise<boolean>;
export function FinishChoice({pending,attire,post,busy,open}:{pending:PendingFinish;attire:AttireState;post:Post;busy:boolean;open:()=>void}){
 const [layers,set]=useState<"shoes"|"hosiery"|null>(null);
 const choose=(place:string,itemId?:string)=>post({act:"finish",ticket:pending.id,place,itemId},"结算");
 const options=landingOptions(attire);
 return <div role="dialog" aria-label="选择结算" data-finish className="dg-statuscard" style={{position:"sticky",top:0,zIndex:10,background:"#241c24",color:"#fff1dc",padding:15}}>
  <strong>{pending.actor} · 100 / 100</strong>　{pending.receiver}　<button className="dg-chip" disabled={busy} onClick={open}>换装</button>
  <div style={{display:"flex",flexWrap:"wrap",gap:8,marginTop:10}}>{options.map(o=><div key={o.id}>
    <button type="button" className="dg-chip" data-place={o.id} disabled={busy||!!o.reason} onClick={()=>o.id==="shoes"||o.id==="hosiery"?set(o.id):void choose(o.id)}>{o.label}</button>
    <small style={{display:"block"}}>{o.reason||o.items.map(x=>x.name).join(" / ")}</small></div>)}</div>
  {layers&&<div style={{borderTop:"1px solid #ffffff32",marginTop:14,paddingTop:10}}>
    <p>确认当前穿戴的{layers==="shoes"?"鞋":"袜子"}　<small>清洗前一直保留在这件物品上</small></p>
    {actualItems(attire,layers).filter(x=>x.name!==CLOUD_SET.hosiery).map((x,i)=><button className="dg-chip" key={x.itemId} data-final-item={x.itemId} disabled={busy} onClick={()=>void choose(layers,x.itemId)}>{layers==="hosiery"?("第 "+(i+1)+" 层 · "):""}{x.name}</button>)}
    <button className="dg-chip" disabled={busy} onClick={open}>先试穿其他款</button>
  </div>}
 </div>
}
export function WearDock({draft,set,post,busy}:{draft:ClosetDraft;set:(v:ClosetDraft|null)=>void;post:Post;busy:boolean}){
 const [slot,chooseSlot]=useState("");
 const [query,search]=useState("");
 const [name,rename]=useState("");
 const {attire:a,catalog,ids}=draft;
 const matches=catalog.filter(x=>(!slot||x.slot===slot)&&x.name.includes(query.trim()));
 const selected=ids.map(id=>catalog.find(x=>x.itemId===id)).filter((x):x is WearPiece=>!!x);
 function pick(id:string,layer=false){
   if(busy)return;
   const item=catalog.find(x=>x.itemId===id)!;
   const rest=ids.filter(k=>k!==id&&(layer||catalog.find(x=>x.itemId===k)?.slot!==item.slot));
   const next=ids.includes(id)?ids.filter(k=>k!==id):[...rest,id];
   if(next.length<=16)set({...draft,ids:next});
 }
 const sets=[{name:"云汐",items:Object.values(CLOUD_SET)},...WARDROBE_SETS].map(s=>{
   const chosen=new Map<string,string>();
   for(const n of s.items){const w=catalog.find(x=>x.name===n);if(w)chosen.set(w.slot,w.itemId)}
   return {name:s.name,ids:[...chosen.values()],complete:s.items.every(n=>catalog.some(x=>x.name===n))};
 });
 const dirty=(id?:string)=>a.memory?.events.some(t=>t.itemId===id&&!t.cleaned);
 const wash=async(itemId?:string)=>{
  if(await post({act:"wash",forSelf:draft.forSelf,itemId},"清洗"))set({...draft,attire:cleanTrace(a,itemId)});
 };
 return <div className="dg-fittings" role="dialog" aria-label="地牢衣柜" style={{background:"#211d24",color:"#f7ecd9",borderRadius:12,padding:16,lineHeight:2}}>
  <div className="dg-fitting-head"><strong>{draft.receiver} · 试穿 {ids.length}/16</strong>
    <button type="button" className="dg-chip" disabled={busy} onClick={()=>set(null)}>取消</button>
    <button type="button" className="dg-chip is-on" disabled={busy||ids.length>16} data-apply-look onClick={async()=>{if(await post({act:"outfit",forSelf:draft.forSelf,ids,preset:name},"换装"))set(null)}}>确认穿戴</button>
  </div>
  <div data-preview-pieces className="dg-fitting-pieces">{selected.map(x=><button type="button" className="dg-chip" key={x.itemId} disabled={busy} onClick={()=>pick(x.itemId,x.slot==="hosiery")} aria-label={"脱下"+x.name}>{x.name} ×</button>)}{!ids.length&&"未选衣物"}</div>
  <div>预览不存档，清洗立即生效。{dirty()&&<button className="dg-chip" disabled={busy} onClick={()=>wash()}>清洗身体</button>}</div>
  <div className="dg-fitting-filter">
    {(["shoes","hosiery","bottom"] as const).map(k=><button type="button" key={k} className="dg-chip"
      data-quick-slot={k} aria-pressed={slot===k} onClick={()=>{search("");chooseSlot(slot===k?"":k)}}>
       {{shoes:"鞋履",hosiery:"腿袜",bottom:"下装"}[k]}</button>)}
    <button type="button" className="dg-chip" disabled={busy||ids.join("|")===actualItems(a).map(w=>w.itemId).join("|")}
      onClick={()=>set({...draft,ids:actualItems(a).map(w=>w.itemId)})}>还原穿戴</button>
  </div>
  <input aria-label="保存为预设" placeholder="预设名（选填）" value={name} maxLength={24} onChange={e=>rename(e.target.value)}/>
  <div>{[...a.presets??[],...sets.filter(s=>s.complete)].map((s,i)=><button key={i} className="dg-chip" disabled={busy||s.ids.some(k=>!catalog.some(x=>x.itemId===k))} onClick={()=>set({...draft,ids:s.ids})}>{s.name}</button>)}</div>
  <div className="dg-fitting-filter">
    <select aria-label="试穿部位" value={slot} onChange={e=>chooseSlot(e.target.value)}><option value="">所有部位</option>{ATTIRE_SLOTS.filter(s=>catalog.some(w=>w.slot===s.id)).map(s=><option key={s.id} value={s.id}>{s.label}</option>)}</select>
    <input aria-label="查找试穿衣物" type="search" placeholder="搜索衣物" value={query} onChange={e=>search(e.target.value)}/>
  </div>
  <small>{!matches.length?"未找到匹配的衣物":ids.length>=16?"已达到 16 件上限，请先脱下一件":"点选穿脱 · 袜子按选择顺序由内向外叠穿"}</small>
  {ATTIRE_SLOTS.filter(s=>matches.some(w=>w.slot===s.id)).map(s=><div key={s.id}><b>{s.label}</b>　{matches.filter(x=>x.slot===s.id).map(w=><span key={w.itemId} style={{display:"inline-flex",margin:3}}>
   <button type="button" className={"dg-chip"+(ids.includes(w.itemId)?" is-on":"")} disabled={busy} data-piece-id={w.itemId} aria-pressed={ids.includes(w.itemId)} onClick={()=>pick(w.itemId,s.id==="hosiery")}>{w.name}{catalog.filter(x=>x.name===w.name).length>1?" · "+(catalog.filter(x=>x.name===w.name).indexOf(w)+1):""}{dirty(w.itemId)?" · 有残留":""}</button>
   {dirty(w.itemId)&&<button className="dg-chip" disabled={busy} onClick={()=>wash(w.itemId)}>清洗</button>}</span>)}</div>)}
 </div>
}

export function previewLook(d:ClosetDraft){return outfit(d.attire,d.catalog,d.ids)}
export const draftOf=(x:Omit<ClosetDraft,"ids">):ClosetDraft=>({...x,ids:actualItems(x.attire).map(w=>w.itemId)});
