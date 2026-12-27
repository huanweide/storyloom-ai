"use client";
import {useEffect,useMemo,useRef,useState} from "react";
import {createPortal} from "react-dom";
import {formatForPlatform} from "@/core/publish/pipeline";
import {prepareChapters,inspectDrafts,ticket,type Draft,type SourceNode} from "@/core/publish/fanqie/desk";
import styles from "./FanqieDesk.module.css";

type Props={projectId:string; currentId?:string|null; editorText?:string|null; menu?:boolean};
export function FanqieDesk({menu,...props}:Props){
 const [open,setOpen]=useState(false);
 return <>
   <button type="button" className={menu?"flex w-full px-3 py-2 text-xs hover:bg-[var(--nv-surface-2)]":"btn-ghost text-xs px-2 py-1.5 rounded-lg whitespace-nowrap"} title="番茄交稿 · Lv0，仅使用已保存正文" onClick={()=>setOpen(true)}>番茄交稿</button>
   {open&&createPortal(<Desk key={props.projectId} {...props} close={()=>setOpen(false)}/>,document.body)}
 </>;
}
function Desk({projectId,currentId,editorText,close}:Props&{close:()=>void}){
 const dialog=useRef<HTMLDialogElement>(null);
 const key="storyloom:fanqie:v1:"+projectId;
 const [book,setBook]=useState(""),[mode,setMode]=useState(0),[rows,setRows]=useState<Draft[]>([]);
 const [index,setIndex]=useState(0),[q,setQ]=useState(""),[msg,setMsg]=useState(""),[info,setInfo]=useState("正在读取已保存章节…");
 const [compare,setCompare]=useState(""),[preview,setPreview]=useState(false),[storageError,setStorageError]=useState(false);
 const source=useRef({currentId,editorText});
 useEffect(()=>{
   dialog.current?.showModal();
   const ac=new AbortController();
   fetch("/api/projects/"+encodeURIComponent(projectId),{cache:"no-store",signal:ac.signal}).then(async r=>{
     if(!r.ok)throw Error();
     const project=await r.json() as {id:string;name:string;storyNodes:SourceNode[];deletedAt?:unknown};
     if(project.id!==projectId||project.deletedAt||!Array.isArray(project.storyNodes))throw Error();
     let old:Draft[]=[];
     try{
       const data=JSON.parse(localStorage.getItem(key)||"{}");
       if(Array.isArray(data.rows))old=data.rows.filter((d:Draft)=>d&&typeof d.id==="string");
       if(data.mode===1)setMode(1);
     }catch{setStorageError(true)}
     if(ac.signal.aborted)return;
     const list=prepareChapters(project.storyNodes,old);
     const {currentId:id,editorText:text}=source.current;
     const i=list.findIndex(d=>d.id===id);
     const dirty=text!=null&&id&&text!==(project.storyNodes.find(n=>n.id===id)?.content??"");
     const skipped=project.storyNodes.length-list.length;
     setBook(project.name);setRows(list);setIndex(Math.max(0,i));
     setInfo((dirty?"当前章有未保存差异，请先返回写作台保存再打开。 ":"")+(list.length?"只读已保存正文 · 副本修改不会写回原书":"暂无已保存正文，请先在写作台保存章节。")+(skipped?" · 已略过 "+skipped+" 个空白、卷或前置节点":""));
   }).catch(()=>{if(!ac.signal.aborted)setInfo("未能读取作品，请关闭后重试。")});
   return ()=>ac.abort();
 },[projectId,key]);
 useEffect(()=>{
   if(!rows.length||storageError)return;
   const t=setTimeout(()=>{try{localStorage.setItem(key,JSON.stringify({rows,mode}))}catch{setStorageError(true)}},250);
   return ()=>clearTimeout(t);
 },[key,rows,mode,storageError]);
 const stats=useMemo(()=>inspectDrafts(rows),[rows]);
 const total=stats.reduce((a,b)=>a+b.size,0);
 const row=rows[index],stat=stats[index];
 function change(patch:Partial<Draft>){
   setMsg("");setCompare("");setPreview(false);
   setRows(prev=>prev.map((r,i)=>i===index?{...r,...patch,...("body" in patch||"title" in patch?{review:false,sent:false}:{})}:r));
 }
 function finish(){
   if(rows.length){
     try{if(storageError)throw Error();localStorage.setItem(key,JSON.stringify({rows,mode}))}
     catch{if(!confirm("暂存失败，关闭会丢失本次改动。已下载备份并确认关闭？"))return}
   }
   close();
 }
 async function copy(text:string){
   try{await navigator.clipboard.writeText(text);setMsg("已复制，尚未提交至番茄。")}
   catch{setMsg("剪贴板不可用，请选中文字后手动复制。")}
 }
 function download(json:boolean){
   const text=json?JSON.stringify({name:book,mode,rows:rows.map(({n,title,body,review,sent})=>({n,title,body,review,sent}))},null,2):rows.map(r=>"第"+r.n+"章 "+r.title+"\n\n"+r.body).join("\n\n");
   const a=document.createElement("a");a.href=URL.createObjectURL(new Blob([text],{type:"text/plain;charset=utf-8"}));a.download=book+(json?".json":".txt");a.click();setTimeout(()=>URL.revokeObjectURL(a.href),5000);
 }
 return <dialog className={styles.desk} ref={dialog} aria-label="番茄交稿台" onCancel={e=>{e.preventDefault();finish()}} onKeyDown={e=>e.stopPropagation()}>
  <header><strong>番茄交稿 · Lv0</strong><span>{book}</span><button onClick={finish}>返回小说</button></header>
  <p role="status">{info}</p>
  {storageError&&<p role="alert">本地暂存不可用，请在关闭前下载备份。</p>}
  {row&&<>
   <nav><select aria-label="交稿模式" value={mode} onChange={e=>setMode(Number(e.target.value))}><option value={0}>完本准备</option><option value={1}>半连载准备</option></select>
    <b>{rows.length} 章 · 约 {total.toLocaleString()} 字</b>
    <span>{mode?"距 30 万字约 "+Math.max(0,300000-total).toLocaleString()+" 字":"已核稿 "+rows.filter((d,i)=>d.review&&!stats[i].error).length+" / "+rows.length}</span>
    <button onClick={()=>download(false)}>整书 TXT</button><button onClick={()=>download(true)}>独立版备份</button>
   </nav>
   <div className={styles.grid}>
    <aside><input type="search" placeholder="搜章节或问题" value={q} onChange={e=>setQ(e.target.value)}/>
     <div className={styles.list}>{rows.map((d,i)=>{
      const state=stats[i].error||(d.sent?"已手动确认提交":d.review?"已核稿":"待核稿");
      const label="第"+d.n+"章 "+d.title;
      return (label+state).includes(q)?<button key={d.id} aria-current={index===i} onClick={()=>{setIndex(i);setCompare("");setMsg("");setPreview(false)}}>{label}<small>{state} · {stats[i].size} 字</small></button>:null
     })}</div>
    </aside>
    <article><small>第 {row.n} 章　·　原题 {row.sourceTitle}</small>
     <input aria-label="交稿标题" placeholder="章标题（不含章号）" value={row.title} onChange={e=>change({title:e.target.value})}/>
     <textarea aria-label="交稿正文" readOnly={preview} value={preview?formatForPlatform(row.body,"fanqie"):row.body} onChange={e=>change({body:e.target.value})}/>
     <nav><button onClick={()=>setPreview(!preview)}>{preview?"取消预览":"预览分段"}</button>
     {preview&&<button onClick={()=>change({body:formatForPlatform(row.body,"fanqie")})}>应用到交稿副本</button>}
     <button onClick={()=>{if(confirm("放弃当前章副本修改并恢复已保存原文？"))change({body:row.sourceBody,title:prepareChapters([{id:row.id,title:row.sourceTitle,content:row.sourceBody,order:0}])[0].title})}}>恢复本章</button><small>{stat.size} 字</small></nav>
     <p role="alert">{stat.error||stat.warning}</p>
    </article>
    <aside><b>本章交稿</b>
     <label><input type="checkbox" disabled={!!stat.error||preview} checked={row.review&&!stat.error} onChange={e=>change({review:e.target.checked,sent:false})}/> 核对过卷名、章号与正文</label>
     <button disabled={preview||!row.title.trim()} onClick={()=>copy(row.title)}>复制标题</button>
     <button disabled={preview||!row.body.trim()} onClick={()=>copy(row.body)}>复制正文</button>
     <button className={styles.primary} disabled={preview||!!stat.error||!row.review||row.sent} onClick={()=>copy(ticket(book,row))}>复制 Edge 交稿单</button>
     <small>交稿单仅粘贴到填稿扩展。无需扩展时，分开复制标题与正文。</small>
     <a href="https://fanqienovel.com/writer/zone" target="_blank" rel="noreferrer">打开番茄作家专区 ↗</a>
     <details><summary>从后台复制回来核对</summary><textarea aria-label="后台正文" value={compare} onChange={e=>setCompare(e.target.value)}/>{compare&&<p>{compare.replace(/\r\n?/g,"\n")===row.body.replace(/\r\n?/g,"\n")?"正文一致":"正文不一致，请核对"}</p>}</details>
     <label><input type="checkbox" disabled={!row.review||!!stat.error||preview} checked={row.sent&&!stat.error} onChange={e=>change({sent:e.target.checked})}/> 我已在后台确认提交</label>
     <small>仅记进度，不自动发布。字数与资格以后台为准。</small><p role="status">{msg}</p>
    </aside>
   </div>
  </>}
 </dialog>
}
