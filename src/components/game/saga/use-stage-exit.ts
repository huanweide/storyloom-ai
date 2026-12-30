"use client";
import {useEffect,useRef,useState,type RefObject} from "react";

// 有首帧才委托子页收尾。旧版或无响应页面在限定时间内直接回收。
export function useStageExit(
  frame:RefObject<HTMLIFrameElement|null>,protocol:"duet-v47"|"mirror-v47",finish:()=>void,
){
  const timer=useRef<number|null>(null);
  const ready=useRef(false);
  const [leaving,setLeaving]=useState(false);
  function clear(){
    if(timer.current!==null)window.clearTimeout(timer.current);
    timer.current=null;
    ready.current=false;
  }
  function done(){
    clear();
    setLeaving(false);
    finish();
  }
  function close(){
    if(timer.current!==null)return;
    const win=frame.current?.contentWindow;
    if(!win || !ready.current){done();return}
    setLeaving(true);
    timer.current=window.setTimeout(done,1800);
    try{win.postMessage(protocol+":dispose","*")}catch{done()}
  }
  // 调用者已经核对来源、窗口及当前请求。清理阶段忽略一切迟到的播放、错误和关闭事件。
  function finishing(data:unknown){
    if(timer.current===null)return false;
    if(data===protocol+":disposed")done();
    return true;
  }
  useEffect(()=>clear,[]);
  return {ready,close,leaving,finishing};
}
