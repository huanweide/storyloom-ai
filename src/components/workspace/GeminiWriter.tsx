"use client";
import {useEffect,useRef,useState} from "react";
import {createPortal} from "react-dom";
import {auditMemory,chapters,compose,fields,initial,models,modes,recall,rules,stamp,validNote,type Chapter,type Entry,type Mode,type Profile,type Rule} from "@/core/novel-gemini/compose";
import css from "./GeminiWriter.module.css";

type Props={projectId:string;node:Chapter;append:(text:string)=>void};
type Book={profile:Profile;entries:Entry[]};
type Draft={goal:string;keys:string;outputs:Record<Mode,string>;base:Partial<Record<Mode,string>>};
type Source={nodes:Chapter[];stamps:Map<string,string>};
const blank=():Draft=>({goal:"",keys:"",outputs:{续写:"",审稿:"",提取暗账:"",提炼文风:""},base:{}});
const template=fields.map(f=>f+"：").join("\n");

async function loadSource(projectId:string):Promise<Source>{
 const read=()=>fetch("/api/projects/"+encodeURIComponent(projectId),{cache:"no-store"});
 let res=await read();
 // 只重试暂时失败的只读请求，记忆写入仍按原版本校验。
 if(res.status>=500){
   await new Promise(resolve=>setTimeout(resolve,400));
   res=await read();
 }
 if(!res.ok)throw Error();
 const book=await res.json();
 if(book.id!==projectId||book.deletedAt)throw Error();
 const nodes=chapters(book.storyNodes);
 const stamps=new Map(await Promise.all(nodes.map(async n=>[n.id,await stamp(n)] as const)));
 return {nodes,stamps};
}
export function GeminiWriter(props:Props){
 const [open,setOpen]=useState<"write"|"memory"|null>(null);
 return <>
 <button type="button" className="h-8 rounded-lg border border-[var(--nv-primary)]/40 bg-[var(--nv-primary-soft)] text-[var(--nv-primary)] px-3 text-xs" onClick={()=>setOpen("write")}>Gemini 写作</button>
 <button type="button" className="desk-memory" onClick={()=>setOpen("memory")}>记忆自检</button>
 {open&&createPortal(<Writer {...props} inspect={open==="memory"} close={()=>setOpen(null)}/>,document.body)}
 </>;
}
function Writer({projectId,node,append,close,inspect}:Props&{inspect:boolean;close:()=>void}){
 const root=useRef<HTMLDialogElement>(null);
 const request=useRef<AbortController|null>(null);
 const bookKey="storyloom:gemini:1:"+encodeURIComponent(projectId);
 const draftKey=bookKey+":"+encodeURIComponent(node.id);
 const [retry,setRetry]=useState(0);
 const [source,setSource]=useState<Source>();
 const [book,setBook]=useState<Book>({profile:initial,entries:[]});
 const [draft,setDraft]=useState<Draft>(blank);
 const [mode,setMode]=useState<Mode>(inspect?"提取暗账":"续写");
 const [model,setModel]=useState<string>(models[0]);
 const [preview,setPreview]=useState(false);
 const [api,setApi]=useState(false);
 const [busy,setBusy]=useState(false);
 const [msg,setMsg]=useState("");
 const [error,setError]=useState("");
 const [guest,setGuest]=useState(false);
 const [sync,setSync]=useState("读取项目记忆…");
 const versions=useRef({book:0,draft:0});
 const pending=useRef(new Map<"book"|"draft",Book|Draft>());
 const timer=useRef<ReturnType<typeof setTimeout>|undefined>(undefined);
 const queue=useRef(Promise.resolve(true));
 const mounted=useRef(true);
 async function memory(kind:string,value?:Book|Draft,revision?:number){
   const res=await fetch("/api/novel/gemini/memory",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({kind,value,revision,projectId,nodeId:node.id})});
   const answer=await res.json();
   if(!res.ok)throw Error(answer.error||"数据库未同步");
   return answer;
 }
 function flush(){
   clearTimeout(timer.current);
   queue.current=queue.current.then(async()=>{
     try{
       while(pending.current.size){
         const [kind,value]=pending.current.entries().next().value!;
         const data=await memory(kind,value,versions.current[kind]);
         versions.current[kind]=data.revision;
         if(pending.current.get(kind)===value)pending.current.delete(kind);
       }
       if(mounted.current)setSync("已存入项目数据库");
       return true;
     }catch(e){
       if(mounted.current)setSync("未同步 · "+(e instanceof Error?e.message:"连接异常"));
       return false;
     }
   });
   return queue.current;
 }
 function persist(key:string,value:Book|Draft){
   pending.current.set(key===bookKey?"book":"draft",value);
   setSync("正在保存…");clearTimeout(timer.current);
   timer.current=setTimeout(flush,400);
 }
 useEffect(()=>{
  if(!root.current?.open)root.current?.showModal();
  setError("");
  let active=true;
  mounted.current=true;
  const guard=(event:BeforeUnloadEvent)=>{if(pending.current.size){event.preventDefault();event.returnValue=true}};
  window.addEventListener("beforeunload",guard);
  Promise.all([loadSource(projectId),memory("read")]).then(([src,stored])=>{
    if(!active)return;
    const current=src.nodes.find(n=>n.id===node.id);
    if(!current||(current.content??"")!==(node.content??"")){setError("当前章与已保存版本不同，请先保存或刷新作品。");return}
    versions.current={book:stored.book?.revision??0,draft:stored.draft?.revision??0};
    const b=(stored.book?.value??JSON.parse(localStorage.getItem(bookKey)??"null")) as Book|null;
    const d=(stored.draft?.value??JSON.parse(localStorage.getItem(draftKey)??"null")) as Draft|null;
    if(b){
     if(!Array.isArray(b.entries)||!Array.isArray(b.profile?.enabled)||b.entries.some(e=>typeof e?.note!=="string"))throw Error();
     setBook(b);
    }
    if(d){
     d.outputs.提炼文风??="";
     if(typeof d.keys!=="string"||modes.some(m=>typeof d.outputs?.[m]!=="string"))throw Error();
     setDraft(d);
    }
    setSync("项目数据库已连接");
    if(!stored.book&&b)persist(bookKey,b);
    if(!stored.draft&&d)persist(draftKey,d);
    setSource(src);
  }).catch(()=>{if(active)setError("无法加载作品或本地记录。请检查服务和浏览器存储后重试。")});
  return ()=>{active=false;mounted.current=false;window.removeEventListener("beforeunload",guard);if(pending.current.size)void flush();request.current?.abort()};
 },[projectId,node.id,node.content,bookKey,draftKey,retry]);

 function update(patch:Partial<Draft>){
   const next={...draft,...patch};setDraft(next);persist(draftKey,next);setMsg("");
 }
 function profile(patch:Partial<Profile>){
   const next={...book,profile:{...book.profile,...patch}};setBook(next);persist(bookKey,next);setMsg("");
 }
 async function finish(){
   if(busy)return;
   if(!await flush()&&!confirm("数据库尚未保存。放弃未同步的修改并关闭？"))return;
   close();
 }
 const head=<header><div><small>STORYLOOM　/　小说模式</small><h2>{inspect?"记忆自检":"Gemini 写作"} · {node.title}</h2></div><button type="button" disabled={busy} onClick={finish}>返回正文</button></header>;
 const attrs={ref:root,className:css.writer,"aria-label":"Gemini 写作",onKeyDown:(e:React.KeyboardEvent)=>e.stopPropagation(),onCancel:(e:React.SyntheticEvent)=>{e.preventDefault();finish()}};
 if(!source)return <dialog {...attrs}>{head}<p role="status">{error||"正在核对已保存章节…"} {error&&<button onClick={()=>setRetry(n=>n+1)}>重新读取</button>}</p></dialog>;
 const current=source.stamps.get(node.id)!;
 const ctx=recall(source.nodes,node.id,book.entries,source.stamps,draft.keys);
 const prompt=compose(book.profile,node,ctx,mode,draft.goal);
 const result=draft.outputs[mode];
 const note=book.entries.find(e=>e.id===node.id);
 const {written,missing,changed}=auditMemory(source.nodes,book.entries,source.stamps);
 const basis=mode==="提炼文风"?book.profile.sample:current;
 const stale=!!result&&draft.base[mode]!==basis;
 const needsText=mode==="提炼文风"?!book.profile.sample.trim():mode!=="续写"&&!node.content?.trim();
 function output(text:string){
   const outputs={...draft.outputs,[mode]:text};
   update({outputs,base:{...draft.base,[mode]:basis}});
 }
 async function copy(text:string){
  try{await navigator.clipboard.writeText(text);setMsg("已复制。请到网页新对话粘贴，回复再贴回右侧。")}
  catch{setPreview(true);setMsg("剪贴板不可用，请手动选择文字复制。")}
 }
 async function generate(){
  if(busy||!confirm((api?"将向 Google 发送预览中的资料，API 可能单独计费。":guest?"允许使用未登录的 Gemini 网页发送预览资料。仅限可公开的试稿。":"通过本机 GemBridge 已登录的 Gemini 网页发送预览资料。")+(result?"当前结果会被替换。":"")+"确认生成？"))return;
  const ac=new AbortController();request.current=ac;setBusy(true);setMsg(api?"正在等待 "+model+"…":"GemBridge 正在等待网页回复，约需 1 至 4 分钟…");
  try{
   if(!await flush()){setMsg("请先处理数据库同步问题。");return}
   const res=await fetch(api?"/api/novel/gemini":"/api/novel/gemini/web",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({model,guest,instruction:prompt.instruction,body:prompt.body}),signal:ac.signal});
   const data=await res.json();
   if(!res.ok||typeof data.text!=="string"){setMsg(data.error||"未收到有效回复");return}
   output(data.text);await flush();setMsg("已收到 "+(api?model:data.signedIn?"Gemini 已登录网页":"Gemini 访客网页")+" 的回复，尚未采纳。");
  }catch{setMsg(ac.signal.aborted?"已停止等待，原结果保留。":"连接失败，原结果保留。")}
  finally{setBusy(false);request.current=null}
 }
 async function accept(){
  if(!result.trim()||busy||stale)return;
  setBusy(true);
  try{
   const fresh=await loadSource(projectId);
   if(fresh.stamps.get(node.id)!==current){setMsg("原稿已变化，请关闭并刷新后重新确认。");return}
   if(mode==="续写"){
    if(!await flush())return;append(result.trim());close();
   }else if(mode==="提取暗账"&&validNote(result)){
    const existing=book;
    const next={profile:book.profile,entries:[...(existing?.entries??book.entries).filter(e=>e.id!==node.id),{id:node.id,stamp:current,note:result}]};
    persist(bookKey,next);if(await flush()){setBook(next);setMsg("暗账已确认，后续章节可召回。")}
   }
  }catch{setMsg("无法复核当前版本，未采纳。")}finally{setBusy(false)}
 }
 const p=book.profile;
 return <dialog {...attrs}>
 {head}
 <div className={css.grid}>
 <fieldset disabled={busy}>
 <nav>{modes.map(m=><button key={m} aria-pressed={mode===m} onClick={()=>{setMode(m);setMsg("")}}>{m}</button>)}</nav>
 {mode==="提炼文风"?<p>仅发送下方原创样文，正文和暗账不参与。</p>:<>
 <label>这场戏要改变什么？<textarea rows={3} maxLength={2400} value={draft.goal} onChange={e=>update({goal:e.target.value})} placeholder="例：室友要借钥匙，林澈想听他亲口承认昨晚进过机房。只写到两人谈崩。"/></label>
 <label>找回旧线索<input value={draft.keys} maxLength={200} onChange={e=>update({keys:e.target.value})} placeholder="人物、地点或伏笔编号，用空格分隔"/></label>
 </>}
 <details open={!inspect}><summary>写作经验 · 全书共用</summary>
 <div className={css.chips}>{(Object.keys(rules) as Rule[]).map(k=><button key={k} title={rules[k]} aria-pressed={p.enabled.includes(k)} onClick={()=>profile({enabled:p.enabled.includes(k)?p.enabled.filter(x=>x!==k):[...p.enabled,k]})}>{k}</button>)}</div>
 <label>文风与叙事距离<textarea rows={2} value={p.voice} maxLength={800} onChange={e=>profile({voice:e.target.value})} placeholder="第三人称限知，冷幽默，少解释"/></label>
 <label>我的原创样文<textarea rows={3} maxLength={3000} value={p.sample} onChange={e=>profile({sample:e.target.value})} placeholder="只借节奏与口吻，避免混入样文剧情"/></label>
 </details>
 <details open={inspect}><summary>长篇记忆 · 已记 {book.entries.length} 条 · 本次召回 {ctx.notes.length} 条</summary>
 <div className={css.audit}>
 <strong>记忆自检 · {written.length} 章有正文</strong>
 <p>已核对 {written.length-missing.length-changed.length} 章　待复核 {changed.length} 章　未记录 {missing.length} 章</p>
 {changed.length>0&&<p>正文有改动，旧记录已跳过。请回到对应章节复核。{changed.slice(0,5).map(n=>n.title).join("、")}</p>}
 {missing.length>0&&<p>未记录 · {missing.slice(0,5).map(n=>n.title).join("、")}{missing.length>5?"…":""}</p>}
 <p>当前章{!node.content?.trim()?"还没有正文":!note?"尚未记录，可在「提取暗账」中填写并确认":note.stamp===current?"已确认，从后续章节开始召回":"有修改，请重新确认暗账"}。</p>
 </div>
 <label>全书不变量<textarea rows={3} value={p.canon} maxLength={3500} placeholder="世界规则、人物底线。勿写未来剧情。" onChange={e=>profile({canon:e.target.value})}/></label>
 <p>项目数据库按作品隔离。近两章各取末尾 1200 字。旧账优先取上一章、到期项和命中关键词的记录，最多八条。</p>
 {note&&<pre>当前章 · {note.stamp===current?"已确认":"原文变动，待复核"}{"\n"}{note.note}</pre>}
 {ctx.notes.map((s,i)=><pre key={i}>{s}</pre>)}
 </details>
 {ctx.stale.length>0&&<p role="alert">旧稿已改，跳过待复核记录 · {ctx.stale.join("、")}</p>}
 </fieldset>
 <section>
 <fieldset disabled={busy}>
 <nav><button aria-pressed={!api} onClick={()=>setApi(false)}>网页端</button><button aria-pressed={api} onClick={()=>setApi(true)}>Gemini API</button>
 <button onClick={()=>setPreview(!preview)}>{preview?"收起":"预览"}提示词 · {prompt.web.length} 字符</button></nav>
 {preview&&<textarea readOnly rows={8} aria-label="完整提示词" value={prompt.web}/>}
 {needsText?<p>{mode==="提炼文风"?"请先填写原创样文。":"先在编辑器保存正文，再审稿或提取暗账。"}</p>:api?
 <nav><select aria-label="Gemini 模型" value={model} onChange={e=>setModel(e.target.value)}>{models.map(m=><option key={m}>{m}</option>)}</select>
 <button className={css.primary} onClick={generate}>发送到 Gemini</button></nav>:
 <><nav><button className={css.primary} onClick={generate}>GemBridge 生成</button>
 <label className={css.guest}><input type="checkbox" checked={guest} onChange={e=>setGuest(e.target.checked)}/>允许访客试写</label></nav>
 <details><summary>手动交接备用</summary><nav><button onClick={()=>copy(prompt.web)}>复制完整提示词</button>
 <a target="_blank" rel="noreferrer" href="https://gemini.google.com/app">打开 Gemini ↗</a>
 <a target="_blank" rel="noreferrer" href="https://aistudio.google.com/prompts/new_chat">AI Studio ↗</a></nav></details></>}
 <label>{mode==="提炼文风"?"文风指令":mode==="续写"?"候选正文":mode==="审稿"?"审稿意见":"暗账草稿 · 核对原句后确认"}
 <textarea aria-label="模型结果" className={css.paper} value={result} onChange={e=>output(e.target.value)} placeholder={mode==="提取暗账"?template:"点击生成，回复将自动填入。也可手动粘贴。"}/></label>
 {stale&&<p role="alert">这是旧版本的结果。请对照新资料重新生成或修订。</p>}
 {mode==="提炼文风"&&<button className={css.primary} disabled={!p.sample.trim()||stale||!result.trim()||result.length>800} onClick={()=>{if(!p.voice||confirm("替换全书文风要求？"))profile({voice:result.trim()})}}>设为全书文风（限 800 字）</button>}
 {mode==="续写"&&<button className={css.primary} disabled={stale||!result.trim()} onClick={accept}>追加到编辑区</button>}
 {mode==="提取暗账"&&<nav>{!result&&<button onClick={()=>output(template)}>填入六项模板</button>}
 <button className={css.primary} disabled={!!needsText||stale||!validNote(result)} onClick={accept}>确认暗账</button><small>按模板逐行填写，未知写未定，最多 1200 字。</small></nav>}
 </fieldset>
 {busy&&request.current&&<button onClick={()=>request.current?.abort()}>停止等待</button>}
 <p role="status">{sync} · {msg||"追加后沿用编辑器保存设置。"}</p>
 </section>
 </div></dialog>;
}

