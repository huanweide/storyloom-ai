"use client";
import { memo, useId } from "react";
import { artIdentity, type Motif } from "@/core/game/art-identity";
import type { ArtTone } from "@/core/game/study-loadout";
import type { Signature, SignatureForm } from "@/core/game/battle-signature";

// 同一根基共用山形、月位、笔势。定招只换气色、添招纹。所有路径均由数字和固定图元构成。
const inks:Record<ArtTone,[string,string,string,string]>={
  sun:["#291613","#c56a28","#ffcb68","#fff9cb"],
  ember:["#240e1a","#b72b27","#ff8244","#ffe8ab"],
  tide:["#071927","#136d8d","#52d9ee","#defdff"],
  wind:["#091f22","#197466","#7eeabc","#ecffdb"],
  shadow:["#17112c","#603c92","#be97ff","#fff2fc"],
  frost:["#111d39","#4869b5","#8bcaff","#f3ffff"],
  petal:["#32132b","#ac3963","#ffa2b0","#ffefdb"],
  ink:["#131b21","#55626a","#d1b98e","#fff5d3"]
};
function numberOf(key:string) {
  let value=2166136261;
  for(const ch of key)value=Math.imul(value^ch.charCodeAt(0),16777619);
  return value>>>0;
}
function ridge(seed:number,base:number,span:number) {
  let path="M-5 168";
  for(let i=0;i<=18;i++) {
    const n=Math.imul(seed+i*997,2654435761)>>>0;
    path+="L"+(i*14-5)+" "+(base-((n>>>11)%span)+Math.round(11*Math.sin(i*1.4+seed%6)));
  }
  return path+"V168Z";
}
function Emblem({type,light,accent,dark}:{type:Motif;light:string;accent:string;dark:string}) {
  switch(type){
    case "blade":return <g transform="rotate(39)">
      <path fill={light} d="M0 -68 9 -43 6 25H-6L-8 -43Z"/>
      <path fill={accent} d="M0 -59 6 -39 4 24H0Z"/>
      <path stroke={dark} d="M0-41V19"/>
      <path fill={light} d="M-26 17Q-15 26 0 20Q15 26 26 17L20 28L5 31V55H-5V31L-20 28Z"/>
      <path stroke={dark} strokeWidth="3" d="M-5 34L5 38M-5 41L5 45M-5 48L5 52"/>
      <path fill={accent} d="M-6 55H6L0 62Q-14 77-36 66Q-14 70-6 55Z"/>
    </g>;
    case "palm":return <g transform="rotate(19)">
      <path fill={light} d="M-24 41Q-23 28-36 13L-47-13Q-46-23-37-17L-24-1L-29-39Q-27-47-20-42L-14-11L-15-51Q-12-60-5-52L-1-13L1-48Q5-57 11-48L12-9L18-36Q23-43 28-34L26 8Q24 24 14 36L16 51L-25 48Z"/>
      <path d="M-19 6Q6-3 17 3Q-9 3-19 6M-23 10Q2 16-6 40Q-4 23-23 10M-26 36L18 43V49L-25 43Z" fill={dark}/>
      <path d="M-46 34Q-80-27-16-61Q-70-25-46 34M29 36Q72-2 32-42Q84 0 29 36" fill={accent}/>
    </g>;
    case "step":return <g transform="rotate(-8)">
      {[-1,1].map(i=><g key={i} transform={"translate("+i*17+" "+(-i*20)+")"}>
        <ellipse cy="24" rx="35" ry="7" fill="none" stroke={light} strokeWidth="2"/>
        <ellipse cy="24" rx="25" ry="4" fill="none" stroke={accent}/>
        <path fill={light} d="M-15 10C-22-8 0-24 24-29Q2-18 0-1L16-5Q3 5-7 7L-5 13Q-7 19-14 17Z"/>
      </g>)}
      <path d="M-67-14Q-34-66 48-47Q-23-59-67-14M-70-8Q-45-28-18-28Q-54-22-70-8" fill={accent}/>
    </g>;
    case "ray":return <g transform="rotate(-24)">
      <circle r="26" fill="none" stroke={accent} strokeWidth="2" strokeDasharray="60 9 2 7"/>
      <path fill={accent} d="M-86 14L-15-5 34-11 80 0 17 10Z"/>
      <path fill={light} d="M-82 4L-14-4 0-37 6-6 85 0 5 5-2 36-7 6Z"/>
      <path d="M-52-10L38-17M-26 18L55 9" stroke={light} strokeWidth="2"/>
    </g>;
    case "darts":return <g transform="rotate(33)">{[-1,0,1].map(i=><g key={i} transform={"rotate("+i*25+") translate(0 "+Math.abs(i)*15+")"}>
      <path fill={light} d="M0-64L10-23 3-17V10L0 28-3 10V-17L-10-23Z"/>
      <path fill={dark} d="M0-55L7-24 0-20Z"/>
      <path fill={accent} d="M-4 12Q0 40-14 62L0 48 9 62 3 12Z"/>
    </g>)}</g>;
    case "ward":return <g>
      <path fill={dark} stroke={light} strokeWidth="5" d="M0-51Q14-37 44-33Q42 26 0 54Q-42 26-44-33Q-14-37 0-51Z"/>
      <path fill={accent} d="M0-41Q11-29 35-26Q32 20 0 43Z"/>
      <path fill={light} d="M0-35L6-6 27 1 6 6 0 36-6 6-27 1-6-6Z"/>
      <path fill="none" stroke={light} strokeWidth="2" d="M-53-30Q-53 14-26 39M53-30Q53 14 26 39"/>
    </g>;
    case "lotus":return <g transform="translate(0 30)">
      {[-3,3,-2,2,-1,1,0].map(i=><path key={i} transform={"rotate("+i*28+")"} stroke={light} strokeWidth="2" fill={i?dark:light} d="M0 0Q-32-31 0-76Q32-31 0 0Z"/>)}
      <path fill={accent} d="M-50 8Q0 22 50 8Q0 31-50 8M0-60Q-16-21 0-8Q16-21 0-60"/>
    </g>;
    case "moon":return <g>
      <path fill={light} d="M22-49A52 52 0 1 0 48 28A47 47 0 0 1 22-49"/>
      <path fill={accent} d="M18-26L22-7 45-3 22 2 18 24 14 2-7-3 14-7Z"/>
    </g>;
    case "fan":return <g transform="translate(0 36)">
      <path fill={light} d="M0 0L-59-43Q0-111 59-43Z"/>
      {[-3,-2,-1,0,1,2,3].map(i=><path key={i} stroke={dark} strokeWidth="2.5" transform={"rotate("+i*16+")"} d="M0 0V-74"/>)}
      <path d="M-34-26Q0-63 34-26" stroke={accent} strokeWidth="6" fill="none"/>
    </g>;
    case "hammer":return <g transform="rotate(36)">
      <path fill={light} d="M-8 55V-16H-40V-44H24L46-27 23-16H8V55Z"/>
      <path d="M-29-43V-16M-8 17H8M-8 29H8M-8 41H8" stroke={dark} strokeWidth="4"/>
    </g>;
    case "scroll":return <g transform="rotate(16)">
      <path fill={light} d="M-36-47H36V47H-36Z"/>
      <path d="M-44-42H44M-44 42H44" stroke={accent} strokeWidth="9"/>
      <path d="M19-28V21M7-28V8M-6-28V21M-18-28V2" stroke={dark} strokeWidth="5"/>
      <path d="M-24 13H-13V26H-24Z" fill="#b63522"/>
    </g>;
  }
}
const marks:Record<SignatureForm,string>={
  透劲:"M-74 17L-27-2 74-18 23 0Z",
  追影:"M-75-27Q-35-67 57-41Q-28-78-75-27M-67 30Q8 75 77 21Q23 82-67 30",
  回澜:"M-69 0C-37 70 77 68 74-11C92 75-53 86-69 0M-23-51Q49-75 61-10Q43-63-23-51",
  摧锋:"M-66-31L-54 1-79 19-59 14-66 52-40-2-51 0ZM65-47L40-2 54-5 52 36 71-16 57-11Z"
};
type Props={name:string;signature?:Signature;small?:boolean;className?:string};
export const ArtPlate=memo(function ArtPlate({name,signature,small=false,className}:Props){
  const id="art"+useId().replace(/[^a-zA-Z0-9_-]/g,"");
  const {base,tone,motif}=artIdentity(name,signature);
  const [dark,mid,accent,light]=inks[tone];
  const seed=numberOf(base),moon=seed%2?53:189, tilt=seed%29-14;
  const star=numberOf(signature?.title||base);
  return <svg viewBox="0 0 240 160" className={className} width="100%" height="100%" preserveAspectRatio="xMidYMid slice"
    aria-hidden="true" focusable="false" style={{display:"block",overflow:"hidden"}} data-motif={motif} data-tone={tone}>
    <defs>
      <radialGradient id={id} cx="50%" cy="40%" r="66%"><stop stopColor={mid}/><stop offset="1" stopColor={dark}/></radialGradient>
      <linearGradient id={id+"b"} x1="0" y1="0" x2="0" y2="1"><stop stopColor={accent} stopOpacity=".5"/><stop offset="1" stopColor={dark}/></linearGradient>
    </defs>
    <path fill={"url(#"+id+")"} d="M0 0H240V160H0Z"/>
    <circle cx={moon} cy={32+(seed>>>4)%24} r={17+seed%12} fill={light} opacity=".42"/>
    <path fill={"url(#"+id+"b)"} d={ridge(seed,114,49)}/>
    <path fill={dark} opacity=".82" d={ridge(seed>>>5,140,41)}/>
    <path fill={dark} d="M0 90Q40 147 102 148T240 96V160H0Z"/>
    <g transform={"translate(120 80) rotate("+tilt+")"}>
      <circle r="61" fill={dark} fillOpacity=".45" stroke={accent} strokeWidth={signature?2:1} strokeDasharray="142 9 3 8 7 13"/>
      <path d="M-130 47Q-89 55 3 30T130-49Q99 8 1 35T-130 47" fill={accent} opacity=".8"/>
      {!small&&<path d="M-127 14Q-88-43 11-50T131-32Q98-57 7-46T-127 14" fill={light} opacity=".47"/>}
      {signature&&<><circle r="68" stroke={light} fill="none" strokeDasharray="9 2 1 2"/>
        <path fill={light} d={marks[signature.form]}/></>}
      <Emblem type={motif} light={light} accent={accent} dark={dark}/>
    </g>
    {!small&&Array.from({length:16},(_,i)=>{
      const a=Math.imul(star+i,1597334677)>>>0;
      const x=(a%2?167:4)+(a>>>4)%68,y=7+(a>>>12)%134;
      return <path key={i} transform={"translate("+x+" "+y+") rotate("+(a%50)+")"} fill={i%3?accent:light}
        d={tone==="petal"?"M-4 2Q-4-5 5-3Q3 4-4 2":i%3?"M-2 1L3-3 1 1Z":"M0-5L1-1 4 0 1 1 0 5-1 1-4 0-1-1Z"}/>;
    })}
  </svg>;
});
