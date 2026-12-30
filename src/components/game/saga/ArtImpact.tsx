"use client";
import { useLayoutEffect, useRef, type CSSProperties, type PointerEvent } from "react";
import type { BattleMove } from "@/core/game/battle-types";
import { canRelease, effectOf, impactOf, type ArtVisual } from "@/core/game/study-loadout";
import type { FieldView } from "@/core/game/battle-formation";
import { gameAudio } from "./game-audio";
import "./art-impact.css";

export type Contact = {move:BattleMove; revision:number; sound:boolean; art:string; visual:ArtVisual};

export function ArtImpact({contact,field}:{contact:Contact;field:FieldView}) {
  const root=useRef<HTMLDivElement>(null);
  const {move,sound,art,visual}=contact;
  const kind=impactOf(move);
  const effect=effectOf(art);
  useLayoutEffect(()=>{
    const layer=root.current;
    const stage=layer?.parentElement;
    if (!layer || !stage) return;
    const locate=(name?:string)=>{
      const seat=field.fighters.find(p=>p.name===name);
      const pieces=stage.querySelectorAll<HTMLElement>(".bf-piece");
      return Array.from(pieces).find(el=>el.dataset.seat===seat?.id);
    };
    const from=locate(move.actor),to=locate(move.target);
    if (!from || !to) return;
    const sx=from.offsetLeft,sy=from.offsetTop-from.offsetHeight*.09;
    const tx=to.offsetLeft,ty=to.offsetTop-to.offsetHeight*.09;
    const dx=tx-sx,dy=ty-sy;
    const length=Math.max(1,Math.hypot(dx,dy));
    const solo=from===to;
    const ux=solo?1:dx/length,uy=dy/length;
    const heavy=kind==="hit" && ((move.damage||0)>=28 || effect.force>=10);
    const strong=kind==="hit";
    layer.style.setProperty("--path",length+"px");
    layer.style.setProperty("--angle",Math.atan2(dy,dx)+"rad");
    layer.style.setProperty("--tx",tx+"px");
    layer.style.setProperty("--ty",ty+"px");
    layer.style.setProperty("--sx",sx+"px");
    layer.style.setProperty("--sy",sy+"px");
    layer.style.setProperty("--caption-x",Math.min(stage.clientWidth*.78,Math.max(stage.clientWidth*.22,(sx+tx)/2+(Math.abs(uy)>.7?135:0)))+"px");
    layer.style.setProperty("--caption-y",Math.max(40,Math.min(stage.clientHeight-40,solo?stage.clientHeight/2:(sy+ty)/2))+"px");
    const reduced=window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (reduced || !layer.animate) return;
    const animations:Animation[]=[];
    function animate(el:Element|null,frames:Keyframe[]) {
      if (el) animations.push(el.animate(frames,{duration:1040,easing:"linear",fill:"both"}));
    }
    const shake=heavy?13:strong?7:kind==="guard"?3:0;
    const camera=(z:number,d:number)=>"translate("+((stage!.clientWidth/2-tx)*(z-1)+d)+"px,"+
      ((stage!.clientHeight/2-ty)*(z-1)-d*.5)+"px) scale("+z+")";
    const zoom=heavy?1.14:strong?1.095:1.035;
    animate(stage,[
      {transform:camera(1,0)}, {offset:.16,transform:camera(1.018,0)},
      {offset:.31,transform:camera(zoom,0)}, {offset:heavy?.435:.385,transform:camera(zoom,0)},
      {offset:.46,transform:camera(zoom,shake)}, {offset:.5,transform:camera(zoom,-shake*.6)},
      {offset:.57,transform:camera(zoom-.015,shake*.22)}, {offset:.83,transform:camera(1.015,0)},
      {transform:camera(1,0)},
    ]);
    const scene=stage.closest(".bf-stage")?.querySelector(".bf-scene");
    animate(scene||null,[{transform:"scale(1)"},{offset:.32,transform:"scale(1.07)"},{offset:.46,transform:"scale(1.07)"},{transform:"scale(1)"}]);
    const slide=(x:number,y:number)=>"translate(calc(-50% + "+x+"px),calc(-50% + "+y+"px))";
    const travel=visual==="hidden" || visual==="ranged" ? 9 : Math.min(68,length*.19);
    if (!solo) animate(from,[{transform:slide(0,0)},{offset:.14,transform:slide(-ux*10,-uy*10)},
      {offset:.31,transform:slide(ux*travel,uy*travel)},{offset:.42,transform:slide(ux*travel,uy*travel)},{offset:.78,transform:slide(0,0)},{transform:slide(0,0)}]);
    const dodge=kind==="evade";
    const shift=dodge?slide(solo?62:uy*60,solo?-12:-ux*60):slide(ux*shake*1.8,uy*shake*1.8);
    animate(to,[{transform:slide(0,0)},{offset:dodge?.12:.29,transform:slide(0,0),filter:"brightness(1)"},
      {offset:.32,transform:shift,filter:strong?"brightness(1.7)":"brightness(1.05)"},
      {offset:.43,transform:shift,filter:strong?"brightness(1.7)":"brightness(1.05)"},
      {offset:.56,transform:dodge?shift:slide(-ux*5,-uy*5),filter:"brightness(1)"},
      {offset:.78,transform:slide(0,0)},{transform:slide(0,0)}]);
    const timer=window.setTimeout(()=>{if(sound&&!dodge)gameAudio.clash(heavy?1:strong?.65:.28)},322);
    return ()=>{window.clearTimeout(timer);animations.forEach(a=>a.cancel())};
  },[contact,effect.force,field.fighters,kind,move,sound,visual]);
  return <div className="art-impact" ref={root} data-visual={visual} data-tone={effect.tone} data-contact={kind} aria-hidden="true">
    <div className="art-focus"/>
    <div className="art-path">
      <svg viewBox="0 0 500 180" preserveAspectRatio="none">
        {visual==="hidden" ? [-1,0,1].map(i=>
          <g key={i} transform={"translate("+(-18*Math.abs(i))+" "+i*40+")"}>
            <path d="M0 90 L437 87 L486 90 L436 93Z" fill="currentColor" opacity=".65"/>
            <path d="M415 80 L459 82 L500 90 L459 98 L415 100 L437 90Z" fill="#fffbe2" stroke="currentColor" strokeWidth="2"/>
            <path d="M439 90 L459 84 L498 90Z" fill="#403558"/>
          </g>) : visual==="ranged" ? <>
          <path d="M0 90 L430 80 L500 90 L430 100Z" fill="currentColor"/>
          <path d="M0 90 H500" stroke="#fffdf5" strokeWidth="5"/>
          {[70,228,380].map(x=><ellipse key={x} cx={x} cy="90" rx="9" ry="42" stroke="currentColor" strokeWidth="2" fill="none"/>)}
        </> : <>
        <path d="M0 88 Q180 29 335 78 T500 90 Q367 120 250 82 T0 88" fill="currentColor" opacity=".54"/>
        <path d="M0 90 C180 10 344 152 500 90 Q398 105 248 68 T0 90" fill="#fff9db"/>
        <path d="M20 101 Q263 17 454 110 M55 73 C260 138 357 47 500 90" stroke="currentColor" strokeWidth="2" fill="none"/>
        </>}
      </svg>
    </div>
    <div className="art-burst">
      {visual==="guard" && <svg className="art-shield" viewBox="0 0 200 220">
        <path d="M100 8 L184 40 Q190 160 100 211 Q10 160 16 40Z" fill="#38302499" stroke="currentColor" strokeWidth="5"/>
        <path d="M100 24 L170 50 Q170 144 100 192 Q30 144 30 50Z M100 39 V176 M44 88 L100 64 L156 88 M46 106 L100 82 L154 106" stroke="currentColor" strokeWidth="2" fill="none"/>
      </svg>}
      {visual==="light" && <div className="art-gust">{[0,1,2].map(i=><b key={i}/>)}</div>}
      <div className="art-ring"/><div className="art-ring inner"/>
      {Array.from({length:32},(_,i)=><i key={i} style={{"--a":i*137.51+"deg","--r":56+i*41%115+"px",
        "--size":4+i*3%9+"px","--trail":12+i*11%45+"px"} as CSSProperties}/>)}
    </div>
    <span className="art-title">{move.move}<small>{kind==="guard"?(move.actor===move.target?"护体":"招架"):kind==="evade"?"闪身":"命中"}</small></span>
  </div>;
}

// 指针滑出接招按钮后仍可在原拍松手。跨拍、取消、多指和长距离拖动均不补发。
export function useReleaseGrace(revision:number) {
  const press=useRef<{id:number;button:HTMLButtonElement;revision:number;left?:number}|null>(null);
  const suppress=useRef<HTMLButtonElement|null>(null);
  return (fire:()=>void)=>({
    onPointerDown(event:PointerEvent<HTMLButtonElement>){
      if (!event.isPrimary || event.button!==0) return;
      suppress.current=null;
      press.current={id:event.pointerId,button:event.currentTarget,revision};
      event.currentTarget.setPointerCapture?.(event.pointerId);
    },
    onPointerMove(event:PointerEvent<HTMLButtonElement>){
      const p=press.current;
      if (!p || p.id!==event.pointerId || p.button!==event.currentTarget) return;
      const r=p.button.getBoundingClientRect();
      const distance=Math.max(r.left-event.clientX,event.clientX-r.right,r.top-event.clientY,event.clientY-r.bottom);
      if (distance<=0) p.left=undefined;
      else if (distance>30) {press.current=null;suppress.current=p.button}
      else if (p.left===undefined) p.left=performance.now();
    },
    onPointerCancel(){press.current=null;suppress.current=null},
    onPointerUp(event:PointerEvent<HTMLButtonElement>){
      const p=press.current;
      if (!p||p.id!==event.pointerId) return;
      press.current=null;
      if (p.left===undefined && p.revision===revision) return;
      suppress.current=p.button;
      if (p.left!==undefined && canRelease(performance.now()-p.left,p.revision,revision)) fire();
    },
    onClick(event:{currentTarget:HTMLButtonElement;detail:number}){
      const ignore=suppress.current===event.currentTarget && event.detail!==0;
      suppress.current=null;
      if(!ignore)fire();
    },
  });
}
