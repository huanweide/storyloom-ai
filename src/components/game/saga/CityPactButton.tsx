"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { PactWorkspace, usePacts } from "./PactDesk";

type Props = { sessionId: string; revision: number; name: string; text: string };

function CityPactDialog({ sessionId, revision, name, text, close }: Props & { close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const desk = usePacts(sessionId, -1, true, { name, revision });
  const initial = useRef({ start: desk.start, text });
  useEffect(() => {
    const el = dialog.current!;
    initial.current.start("draft", initial.current.text.slice(0, 800));
    el.showModal();
    return () => el.close();
  }, []);
  return createPortal(
    <dialog ref={dialog} aria-label={"与" + name + "当面商议"}
      onCancel={event => { event.preventDefault(); if (!desk.busy) close(); }}
      onClick={event => event.stopPropagation()}
      onKeyDown={event => event.stopPropagation()}
      onSubmit={event => event.stopPropagation()}
      style={{ width:"min(920px, 96vw)", maxHeight:"90dvh", margin:"auto", padding:0,
        border:"1px solid #a68a58", borderRadius:14, background:"#f5eddb", color:"#30281d",
        boxShadow:"0 14px 75px #16110966", overflow:"auto", overscrollBehavior:"contain" }}>
      <header style={{ display:"flex", alignItems:"center", justifyContent:"space-between",
        position:"sticky", top:0, zIndex:2, padding:"12px 18px", color:"#fff5dd", background:"#254f47" }}>
        <strong>与{name}商议{desk.view?.place ? " · " + desk.view.place : ""}</strong>
        <button type="button" disabled={!!desk.busy} onClick={close}
          style={{ color:"inherit", padding:"5px 10px", border:"1px solid currentColor", borderRadius:6 }}>关闭</button>
      </header>
      <PactWorkspace desk={desk} onMap={close}>{null}</PactWorkspace>
    </dialog>, document.body
  );
}

export function CityPactButton(props: Props) {
  const [open, setOpen] = useState(false);
  return <>
    <button type="button" aria-haspopup="dialog" disabled={!props.name.trim() || !props.sessionId}
      onClick={event => { event.stopPropagation(); setOpen(true); }}>当面约定</button>
    {open && <CityPactDialog key={JSON.stringify([props.sessionId, props.revision, props.name])}
      {...props} close={() => setOpen(false)} />}
  </>;
}
