"use client";
import { useState } from "react";
import { ATTIRE_SLOTS, ATTIRE_STATE_LABEL, type AttireState } from "@/core/game/attire";
import type { GameItem } from "@/core/game/types";
import { isWorkshopId } from "@/core/game/wardrobe-physical";
import styles from "./WardrobeLooks.module.css";

type Props={
  attire:AttireState;
  gear:GameItem[];
  disabled:boolean;
  active:string;
  focus:(slot:string)=>void;
  onAction:(action:string,name:string)=>Promise<boolean>;
};

export function WardrobeLooks({attire,gear,disabled,active,focus,onAction}:Props) {
  const [name,setName]=useState("");
  const [removing,setRemoving]=useState("");
  const presets=attire.presets||[];
  const ready=gear.filter(i=>i.craft && !i.damaged && i.craft.durability>0);
  const equipped=ready.filter(i=>{
    const w=attire.worn[i.craft!.slot];
    return w?.itemId===i.craft?.id && w?.state==="worn";
  });
  const sum=(key:"atk"|"def")=>equipped.reduce((acc,x)=>acc+(x.effect?.[key]||0),0);
  return <section className={styles.rail} aria-label="穿搭簿">
    <div className={styles.row}>
      <strong>穿搭簿</strong>
      <span>{equipped.length?"工坊装备生效 "+equipped.length+" 件 · 攻 +"+sum("atk")+" / 防 +"+sum("def"):"工坊装备穿好才计入攻防"}</span>
      <span>点部位挑一件替换</span>
    </div>
    <div className={styles.slots}>
      {ATTIRE_SLOTS.map(s=>{
        const w=attire.worn[s.id];
        return <button key={s.id} type="button" onClick={()=>focus(s.label)}
          aria-pressed={s.label===active} title={w?.name||s.label+"空置"}>
          <span>{s.label} · {w ? ATTIRE_STATE_LABEL[w.state] : "空"}</span>
          <strong>{w?.name||"挑选"}</strong>
        </button>;
      })}
    </div>
    <div className={styles.row}>
      <form onSubmit={async event=>{
        event.preventDefault();
        if (name.trim() && !disabled && await onAction("save_look",name.trim())) setName("");
      }}>
        <input value={name} maxLength={24} placeholder="如，远行防寒" aria-label="穿搭名称" onChange={e=>setName(e.target.value)}/>
        <button disabled={disabled||!name.trim()} type="submit" className="at-room-tab">存下这身</button>
      </form>
      {presets.map(p=>{
        const missing=p.ids.filter(id=>isWorkshopId(id)&&!ready.some(it=>it.craft?.id===id)).length;
        const activeDelete=removing===p.name;
        return <span key={p.name} className={styles.saved}>
          <button className="at-room-tab" type="button" disabled={disabled||!!missing}
            title={missing?"实物缺失或已损坏":"整套换上，未选的部位会收起"}
            onClick={()=>void onAction("use_look",p.name)}>{p.name} · {missing?"缺 "+missing+" 件":"换上 "+p.ids.length+" 件"}</button>
          <button type="button" aria-label={activeDelete?"确认移除"+p.name:"移除"+p.name} disabled={disabled}
            onClick={async()=>{
              if (!activeDelete) return setRemoving(p.name);
              if (await onAction("forget_look",p.name)) setRemoving("");
            }}>{activeDelete?"确认移除":"×"}</button>
          {activeDelete&&<button type="button" onClick={()=>setRemoving("")}>取消</button>}
        </span>;
      })}
    </div>
  </section>;
}
