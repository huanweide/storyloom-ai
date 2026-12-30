"use client";
import { useEffect, useRef, useState } from "react";
import { DUET_SHOTS, describeDuet, type DuetInput } from "@/core/game/duet-stage";
import css from "./DuetStage.module.css";
import {useCast3D} from "./YunxiCast";
import {useStageExit} from "./use-stage-exit";

type Status="closed"|"checking"|"loading"|"assembling"|"playing"|"unavailable";
export type DuetStageProps=DuetInput;

// 人员、同意状态、实穿、房间变化时销毁旧页面。只有当前沙盒能请求一次当前穿搭。
export function DuetStage(props:DuetStageProps) {
  const request=describeDuet(props);
  if(!request)return null;
  const key=JSON.stringify([props.first.name,props.second.name,request.shot,request.init,props.action]);
  return <Stage key={key} input={props} start={request.shot}/>;
}
function Stage({input,start}:{input:DuetInput;start:number}) {
  const [no,setNo]=useState(start);
  const request=describeDuet({...input,initial:no})!;
  return (
    <div className={css.choice} data-testid="duet-controls">
      <select className={css.cue} aria-label="选择双人演出" value={no} onChange={e=>setNo(Number(e.target.value))}>
        {!start&&<option value={0}>另选双人场次</option>}
        {DUET_SHOTS.map(x=><option key={x.no} value={x.no}>{String(x.no).padStart(2,"0")}　{x.title}</option>)}
      </select>
      {no>0?<Player key={request.src} input={input} request={request}/>:<button type="button" className={css.start} disabled data-testid="duet-open">双人演出</button>}
    </div>
  );
}
function Player({input,request}:{input:DuetInput;request:NonNullable<ReturnType<typeof describeDuet>>}){
  const no=request.shot;
  const [status,setStatus]=useState<Status>("closed");
  const [attempt,tryAgain]=useState(0);
  const open=useRef<HTMLButtonElement>(null);
  const dialog=useRef<HTMLDialogElement>(null);
  const frame=useRef<HTMLIFrameElement>(null);
  const visible=status!=="closed";
  const mounting=status==="loading"||status==="assembling";
  const first=useCast3D(input.first.name,input.first.gender);
  const second=useCast3D(input.second.name,input.second.gender);
  const source=request.src+"&"+new URLSearchParams({
    a:String(first?.index??0),b:String(second?.index??0),
    aH:first?.hair.slice(1)??"",bH:second?.hair.slice(1)??"",
  });
  // 依赖使用不可变的文本值，避免宿主数值刷新重启加载。
  const outfit=JSON.stringify(request.init);
  const {ready,close,leaving,finishing}=useStageExit(frame,"duet-v47",()=>{
    dialog.current?.close();
    setStatus("closed");
    open.current?.focus();
  });
  const startLoad=()=>{
    ready.current=false;
    if(!dialog.current?.open)dialog.current?.showModal();
    setStatus("checking");
    tryAgain(v=>v+1);
  };
  useEffect(()=>{
    if(!visible)return;
    let alive=true,delivered=false;
    const controller=new AbortController();
    const fail=()=>{
      if(!alive||!dialog.current?.open)return;
      alive=false;
      clearTimeout(timer);
      controller.abort();
      setStatus("unavailable");
    };
    let timer=window.setTimeout(fail,8500);
    const receive=(event:MessageEvent)=>{
      const win=frame.current?.contentWindow;
      // close() 同步关闭 dialog，React 移除 iframe 要等下一次提交。期间拒绝迟到的初始化和首帧。
      if(!dialog.current?.open || !alive || !win || event.source!==win || event.origin!=="null")return;
      if(finishing(event.data))return;
      if(event.data==="duet-v47:request"&&!delivered){
        delivered=true;
        // 文件已开始执行。保留较慢显卡的首次着色器编译时间，重复消息不能延长等待。
        clearTimeout(timer);
        timer=window.setTimeout(fail,90000);
        // sandbox 的 origin 为不透明源，只发送枚举、衣物名及层状态。
        win.postMessage(JSON.parse(outfit),"*");
      }
      if(event.data==="duet-v47:ready"){
        if(!delivered){fail();return}
        clearTimeout(timer);
        ready.current=true;
        setStatus("playing");
      }
      if(event.data==="duet-v47:error")fail();
      if(event.data==="duet-v47:close")close();
    };
    // 子页加载错误不冒泡，在捕获阶段只接受当前 iframe 自身的错误。
    const frameError=(event:Event)=>{
      if(frame.current && event.target===frame.current && !ready.current)fail();
    };
    window.addEventListener("error",frameError,true);
    window.addEventListener("message",receive);
    fetch(source,{method:"HEAD",signal:controller.signal,cache:"no-store",redirect:"error"})
      .then(response=>{
        if(!alive||!dialog.current?.open)return;
        if(!response.ok || response.headers.get("content-type")?.split(";",1)[0].trim().toLowerCase()!=="text/html"){fail();return}
        clearTimeout(timer);
        timer=window.setTimeout(fail,65000);
        setStatus("loading");
      }).catch(fail);
    return ()=>{
      alive=false;clearTimeout(timer);controller.abort();
      window.removeEventListener("message",receive);
      window.removeEventListener("error",frameError,true);
    };
  },[visible,attempt,source,outfit]);

  return <>
    <button ref={open} type="button" data-testid="duet-open" className={css.start}
      aria-haspopup="dialog" onClick={startLoad}>双人演出</button>
    <dialog className={css.dialog} ref={dialog} aria-label="双人演出"
      onCancel={e=>{e.preventDefault();close()}} onKeyDown={e=>e.stopPropagation()}>
      <div className={css.bar}>
        <b>双人演出</b><span>{input.first.name}　与　{input.second.name}</span>
        <small>试衣仅此场有效</small>
        <button data-testid="duet-close" type="button" onClick={close}>{leaving?"正在返回…":"停止并返回　×"}</button>
      </div>
      {(mounting||status==="playing")&&
        <iframe key={attempt} title="双人演出舞台" ref={frame} src={source}
          sandbox="allow-scripts allow-downloads" referrerPolicy="no-referrer"
          onLoad={()=>setStatus(prev=>prev==="loading"?"assembling":prev)} />}
      {(status==="checking"||mounting)&&
        <div role="status" aria-live="polite" className={css.loading} data-step={status}>
          <b>{DUET_SHOTS[no-1].title}</b>
          <span className={css.steps} aria-hidden="true"><i/><i/><i/></span>
          <span>{status==="checking"?"检查本机演出包…":status==="loading"?"读取角色与衣物…":"装配场景，等待第一帧…"}</span>
          <small>进场后可直接切换动作，无需重新载入。</small>
        </div>}
      {status==="unavailable"&&
        <div className={css.loading} role="alert"><b>演出画面暂未就绪</b><span>请稍后重试，或返回原视窗继续。</span>
          <button type="button" onClick={startLoad}>重新载入</button></div>}
    </dialog>
  </>;
}
