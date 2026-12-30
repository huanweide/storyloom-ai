"use client";
import {useRef,useState} from "react";
import {personalMoves,type PersonalMove} from "@/core/game/personal-action";
import {notifyLedgerChanged} from "@/core/game/ledger-bus";
import {ActionStage3D,type StageRole} from "./ActionStage3D";
import css from "./PersonalActions.module.css";

export type PersonalView={place:string;title?:string;last?:string;blocks:Record<PersonalMove,string>};
type Props={
  sessionId:string;sagaId:string;actor:StageRole;view:PersonalView;disabled:boolean;
  refresh:()=>Promise<void>;close:()=>void;onAct?:(text:string)=>void|boolean|Promise<boolean>;
};
type Result={line:string;change:number;title:string};

export function PersonalActions({sessionId,sagaId,actor,view,disabled,refresh,close,onAct}:Props){
  const dialog=useRef<HTMLDialogElement>(null);
  const request=useRef("");
  const [open,show]=useState(false);
  const [move,select]=useState<PersonalMove>("shy_undress");
  const [ready,setReady]=useState(false);
  const [working,busy]=useState(false);
  const [error,report]=useState("");
  const [result,settle]=useState<Result>();
  const blocked=view.blocks[move];
  function choose(id:PersonalMove){
    if(move!==id)setReady(false);
    select(id);
    request.current="";
    settle(undefined);
    report("");
  }
  async function commit(){
    if(working||blocked||!ready||result)return;
    busy(true);
    report("");
    try{
      request.current ||= crypto.randomUUID();
      const response=await fetch("/api/game/world/attire",{method:"POST",headers:{"Content-Type":"application/json"},
        body:JSON.stringify({sessionId,sagaId,with:actor.name,action:"personal",move,requestId:request.current})});
      const data=await response.json();
      if(!data.ok){report(data.error||"此刻不便。");await refresh();return}
      settle(data);
      notifyLedgerChanged("attire",actor.name);
      await refresh();
    }catch{report("写档未确认，请重试。")}
    finally{busy(false)}
  }
  async function continueStory(){
    if(!onAct||!result||working)return;
    busy(true);
    try{
      const prompt=[result.line,result.title?"现有称号："+result.title+"。":"",
        "请从这件事刚结束的地方续写，结合当前穿搭和关系描写在场者的反应。只沿用已结算的结果，勿重复结算。"].join("");
      if(await onAct(prompt)===false){report("上一轮还在进行。");return}
      dialog.current?.close();
      close();
    }catch{report("正文暂未接上，请重试。")}
    finally{busy(false)}
  }
  return <>
    <button type="button" className="at-mode-btn" disabled={disabled} onClick={async()=>{
      await refresh();
      choose("shy_undress");
      show(true);
      dialog.current?.showModal();
    }}>个人动作</button>
    <dialog ref={dialog} className={css.panel} aria-label="个人动作" onCancel={e=>{if(working)e.preventDefault()}}
      onClose={()=>{show(false);setReady(false)}}>
      {open&&<>
        <header><strong>{actor.name}</strong><span>{view.place}</span><em>{result?.title||view.title}</em>
          <button type="button" disabled={working} onClick={()=>dialog.current?.close()}>返回</button></header>
        <nav>{(Object.keys(personalMoves) as PersonalMove[]).map(id=>
          <button key={id} type="button" aria-pressed={move===id} disabled={working||move===id}
            onClick={()=>choose(id)}>{personalMoves[id]}</button>)}</nav>
        {blocked?<p className={css.block}>{blocked}</p>:
          <ActionStage3D key={move} actionSlot={move} actorNames={actor.name} roles={[actor]} onReady={setReady}
            soloGender={actor.gender==="male"?"male":"female"} stageHeight={Math.min(490,window.innerHeight*.50)} compact/>}
        <footer>
          <span role="status">{error||result?.line||view.last&&"上次 · "+view.last}</span>
          {result?.change?<em>声望 {result.change}</em>:null}
          {result?<><button type="button" disabled={working} onClick={()=>choose(move)}>再来</button>
            {onAct&&<button type="button" disabled={working} onClick={continueStory}>续写</button>}</>:
            <button type="button" disabled={working||!ready||!!blocked} onClick={commit}>{working?"推演中":"推演"}</button>}
        </footer>
      </>}
    </dialog>
  </>;
}
