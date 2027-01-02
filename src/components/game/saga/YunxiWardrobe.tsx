"use client";
import {fittings,type Fitting} from "@/core/game/yunxi-fittings";
import {hairTones,suites} from "@/core/game/yunxi-palette";
import type {Sex3D} from "@/core/game/yunxi";
import {useCast3D} from "./YunxiCast";

export function YunxiWardrobe({name,gender,preview,tryOn,active,activate,hint,disabled}:{
 active:boolean;activate:()=>void;hint:string;disabled:boolean;
 name:string;gender:Sex3D;preview?:Fitting;tryOn:(preset?:Fitting)=>void;
}){
 const cast=useCast3D(name,gender);
 if(!cast)return null;
 function choose(key:string,value:string){
   if(value)localStorage.setItem(key,value);
   else localStorage.removeItem(key);
   window.dispatchEvent(new Event("yunxi-hair"));
 }
 return <div className="at-fitting-tools" style={{display:"flex",position:"relative",zIndex:4,gap:8,
    flexWrap:"wrap",alignItems:"center",justifyContent:"center",paddingBlock:5,pointerEvents:"auto"}}>
  <label>{active?"时装":"试衣"} <select disabled={disabled} aria-label="工坊试衣" className="at-chip" value={preview?.name??""}
    onChange={e=>tryOn(fittings[gender].find(item=>item.name===e.target.value))}>
    <option value="">实穿</option>
    {fittings[gender].map(item=><option key={item.name}>{item.name}</option>)}
  </select></label>
  {preview?<>
    {!active&&<button className="at-chip at-apply-fashion" type="button" disabled={disabled} onClick={activate}>换为时装</button>}
    <button className="at-chip" type="button" disabled={disabled} onClick={()=>tryOn()}>回实穿</button>
    <span className="at-fitting-hint" role="status">{hint||(active?"本次外观 · 实穿不变":"脱穿请先换为时装")}</span>
  </>:<>
  <label>衣色 <select aria-label="整套衣色" value={cast.suite} className="at-chip" onChange={e=>choose(cast.suiteKey,e.target.value)}>
    <option value="">原配</option>
    {suites.map(([label])=><option key={label} value={label}>{label}</option>)}
  </select></label>
  {cast.dyes&&<span style={{display:"inline-flex",gap:3}}>{Object.values(cast.dyes).map((color,i)=>
    <i key={i} style={{backgroundColor:color,width:11,height:16,borderRadius:2,border:"1px solid #97784466"}}/>)}</span>}
  <label>发色 <select aria-label="工坊发色" className="at-chip" value={cast.tint} onChange={e=>choose(cast.tintKey,e.target.value)}>
    <option value="">原色</option>
    {cast.tint&&!hairTones.some(row=>row[1]===cast.tint)&&<option value={cast.tint}>自选</option>}
    {hairTones.map(([label,hex])=><option key={label} value={hex}>{label}</option>)}
  </select></label>
  </>}
 </div>
}
