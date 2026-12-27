"use client";
import {useMemo,useState,useEffect,useRef} from "react";
import {adaptBook,type Purpose,type SourceBook} from "@/core/dissect/adapt";
import "./source.css";
type Book={id:string;bookName:string;taskName:string;status:string;completedChapters:number};
export function Sources({raw,apply,upload,begin,disabled,active,dirty}:{raw:string;apply:(b:string,p:Purpose,data:ReturnType<typeof adaptBook>)=>void;upload:()=>void;begin:(game:boolean)=>void;disabled:boolean;active:boolean;dirty:()=>void}){
 const [books,setBooks]=useState<Book[]>([]),[id,setId]=useState(""),[name,setName]=useState("");
 const [source,setSource]=useState<SourceBook>(),[mode,setMode]=useState<Purpose>("同人");
 const [busy,setBusy]=useState(false),[error,setError]=useState("");
 const [target,setTarget]=useState("");
 const [joins,setJoins]=useState<Record<string,string>>({});
 const seq=useRef(0);
 const local=useRef("");
 const [query,setQuery]=useState(""),[phase,setPhase]=useState("");
 const [page,setPage]=useState(1);
 const matches=(value:string)=>value.includes(query.trim());
 const take=page*24;

 async function load(key:string,end?:number){
  const n=++seq.current;setBusy(true);setError("");setId(key);setQuery("");setPhase("");setPage(1);setSource(undefined);setJoins({});dirty();
  try{
    if(!key)return;
    const r=key==="local"?await fetch("/api/dissect/offline",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({book:name,text:local.current,until:end})}):await fetch("/api/dissect/"+encodeURIComponent(key)+"/bridge"+(end?"?until="+end:""));
    const b=await r.json();if(!r.ok)throw Error(b.error);
    if(n===seq.current)setSource(b);
  }catch(e){if(n===seq.current)setError(String(e))}finally{if(n===seq.current)setBusy(false)}
 }
 async function refresh(){
  const r=await fetch("/api/dissect/list");const data=await r.json();
  if(!r.ok)throw Error("书目暂时不可用");setBooks(data.tasks.filter((b:Book)=>b.status==="completed"||b.status==="failed"&&b.completedChapters>0));
 }
 useEffect(()=>{
   refresh().catch(e=>setError(String(e)));
   const key=new URLSearchParams(location.search).get("source");if(key)void load(key);
   // 只在进入页面时读取地址
   // eslint-disable-next-line react-hooks/exhaustive-deps
 },[]);
 async function analyze(){
   setBusy(true);setError("");
   try{
    const r=await fetch("/api/dissect/start",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({bookName:name.trim(),taskName:name.trim()+" · 逐章",originalText:raw,depth:"quick",extractChapterSummaries:true})});
    const s=await r.text();const key=s.match(/"taskId":"([^"]+)"/)?.[1];
    if(!r.ok||!key)throw Error(r.ok?"拆书未完成，请到拆书页查看":JSON.parse(s).error);
    await refresh();await load(key);
    if(s.includes('"type":"error"'))setError(s.includes("402")?"余额不足，已保留可用章节，请核对缺失记忆。":"综合分析失败，请检查拆书记录。")
   }catch(e){setError(String(e))}finally{setBusy(false)}
 }
 const pack=useMemo(()=>source&&adaptBook(source,mode,joins),[source,mode,joins]);
 const links=pack?.links.filter(l=>matches(l.from+" "+l.label+" "+l.to))??[];
 const threads=pack?.threads.filter(t=>(!phase||phase===t.phase)&&matches(t.key+" "+t.history.map(h=>h.event).join(" ")))??[];
 const people=pack?.chars.filter(c=>matches([c.name,...c.aliases??[]].join(" ")))??[];
 return <section className="book-source" aria-busy={busy}>
 <div className="source-row"><h2>从哪一本开始？</h2><button onClick={upload}>上传或粘贴原作</button><a href="/dissect">拆书记录 ↗</a></div>
 {raw.trim()&&<div className="local-book">
 <div className="source-row"><input placeholder="书名（可选）" aria-label="原作书名" value={name} onChange={e=>setName(e.target.value)}/>
 <button className="source-primary" disabled={busy||disabled} onClick={()=>{local.current=raw;void load("local")}}>离线整理 · 选章节</button>
 <small>优先复用已拆章节，缺失处显示原文。不会调用模型。</small></div>
 <details><summary>AI 逐章拆书 · 会消耗额度</summary><p>请先填书名。已有同名记录时优先复用未改章节，其余逐章分析，再整理全书。</p><button disabled={busy||disabled||!name.trim()} onClick={analyze}>开始 AI 拆书</button></details>
 </div>}
 <div className="source-row"><select aria-label="已拆原作" value={id} disabled={busy} onChange={e=>load(e.target.value)}><option value="">选择已拆原作</option>{local.current&&<option value="local">本次导入 · 离线整理</option>}{books.map(b=><option key={b.id} value={b.id}>{b.bookName} · {b.taskName}{b.status==="failed"?"（部分结果）":""}</option>)}</select>
 {source&&<label>读到 <select aria-label="截止章节" value={source.notes.length} onChange={e=>load(id,Number(e.target.value))}>{source.titles.map((t,i)=><option key={i} value={i+1}>{t}</option>)}</select></label>}</div>
 {busy&&<p role="status">正在整理原作。逐章分析可能需要几分钟，可在拆书记录查看进度。</p>}{error&&<p role="alert">{error}</p>}
 <div className="source-modes">{(["同人","续写","世界观"] as const).map((p,i)=><button key={p} aria-pressed={p===mode} disabled={!source} onClick={()=>{setMode(p);dirty()}}><b>{["从这里改写","接着往下写","只借世界观"][i]}</b><span>{["选一个身份，自定分岔","带入前情、关系与未完线索","留下规则与地点，另写主角"][i]}</span></button>)}</div>
 {source&&pack&&<>
 <div className="book-report">
 <div><small>当前读到</small><strong>{source.notes.at(-1)?.title}</strong></div>
 <div><small>逐章记忆</small><strong>{source.notes.length-(source.gaps?.length??0)} / {source.notes.length}</strong></div>
 <div><small>选入人物</small><strong>{pack.chars.filter(c=>c.selected).length} / {pack.chars.length}</strong></div>
 <div><small>选入设定</small><strong>{pack.lore.filter(c=>c.selected).length} / {pack.lore.length}</strong></div>
 </div>
 {source.fallback&&<p>本次只有本地规则候选，请核对后再使用。</p>}
 {!!source.gaps?.length&&<details className="book-gaps"><summary>{source.gaps.length} 节缺少逐章记忆 · 核对原文</summary>
 <div className="book-scroll">{source.gaps.map(g=><article key={g.index}><b>{g.title}</b><p>{g.excerpt||"未找到章末片段"}</p></article>)}</div></details>}
 {mode!=="世界观"&&<details><summary>核对分岔点 · 章末原文</summary><p>{source.tail}</p></details>}
 {source.notes.length>12&&mode!=="世界观"&&<small>默认选入近三章相关卡片，可在下方增减。历史关系不代表当前仍在场。</small>}
 {mode!=="世界观"&&<>
 <div className="source-row"><input type="search" aria-label="检索原作" placeholder="搜姓名、别名、势力或伏笔" value={query} onChange={e=>{setQuery(e.target.value);setPage(1)}}/>
 <select value={phase} aria-label="伏笔状态" onChange={e=>{setPhase(e.target.value);setPage(1)}}><option value="">全部伏笔状态</option>{["埋下","推进","回收","搁置"].map(v=><option key={v}>{v}</option>)}</select></div>
 <details><summary>人物与别名 · {people.length}</summary><div className="book-scroll">{people.slice(0,take).map(c=><article key={c.name}><b>{c.name}</b>　{c.aliases?.join(" · ")}<p>{c.background}</p></article>)}{people.length>take&&<button onClick={()=>setPage(page+1)}>查看更多人物</button>}</div></details>
 <details><summary>势力与人物关系 · {links.length}</summary><div className="book-scroll">
 {links.slice(0,take).map((l,i)=><div className="book-edge" key={i}><strong>{l.from}</strong><span>── {l.label} →</span><strong>{l.to}</strong><small>{source.titles[l.at-1]}</small></div>)}{links.length>take&&<button onClick={()=>setPage(page+1)}>查看更多关系</button>}</div></details>
 <details><summary>伏笔轨迹 · {threads.length} 条</summary><div className="book-scroll">{threads.slice(0,take).map(t=><div className="book-thread" key={t.key}><b>{t.phase} · {t.key}</b> <select value="" onFocus={()=>setTarget(t.key)} aria-label={"归并"+t.key} onChange={e=>{const v=e.target.value;if(v){setJoins({...Object.fromEntries(Object.entries(joins).map(([k,x])=>[k,x===t.key?v:x])),[t.key]:v});dirty()}}}><option value="">合并到另一条…</option>{target===t.key&&pack.threads.filter(o=>o!==t).map(o=><option key={o.key}>{o.key}</option>)}</select>{t.history.map((h,i)=><p key={i}>{source.titles[h.at-1]} · {h.phase} · {h.event}</p>)}</div>)}{threads.length>take&&<button onClick={()=>setPage(page+1)}>查看更多线索</button>} {Object.keys(joins).length>0&&<button onClick={()=>{setJoins({});dirty()}}>重置合并</button>}</div></details></>}
 <div className="source-row"><button className="source-primary" disabled={disabled||!pack.lore.length&&!pack.chars.length} onClick={()=>apply(source.book,mode,pack)}>{active?"重新载入":"载入设定"} · 替换下方原作卡</button>
 {active&&<><button disabled={disabled} onClick={()=>begin(true)}>进入游戏</button><button disabled={disabled} onClick={()=>begin(false)}>创建小说</button></>}</div>
 {!pack.lore.length&&!pack.chars.length?<p role="status">没有可载入的卡片。可在下方补充设定，或更换截止章节。</p>:!active&&<small>{mode==="世界观"?"载入后在下方填写新主角":"建议扮演 "+(pack.hero||"自创角色")+"，可在下方更换"}</small>}
 </>}
 </section>
}