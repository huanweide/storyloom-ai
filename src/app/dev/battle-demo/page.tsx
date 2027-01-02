"use client";
/**
 * 阵前舞台效果演示（开发用）：/dev/battle-demo
 *
 * 用**真组件**「FormationStage」跑一段写死的交手：势满 → 重击（大招）→ 切屏 Cut-in → 命中击退 → 对手闪身。
 * 默认用独立试招场，?mode=showcase 保留固定演示。只在独立试招时调用已配置的游戏模型。
 */
import { useEffect, useMemo, useState } from "react";
import { FormationStage } from "@/components/game/saga/FormationStage";
import type { FieldView } from "@/core/game/battle-formation";

const HERO = "/portraits/ancient/spare-cold-swordsman.webp";
const RIVAL = "/portraits/ancient/spare-red-heroine.webp";

function makeField(revision: number, opts?: { strike?: boolean }): FieldView {
  const base: FieldView = {
    id: "demo-battle",
    sessionId: "demo-session",
    revision,
    venue: "street",
    place: "渡口",
    clock: "申时",
    night: false,
    fighters: [
      { id: "p0", name: "沈青", side: "left", hp: 100, max: 100, qi: 40, maxQi: 40, momentum: 3, masked: false, portrait: HERO },
      { id: "p1", name: "陆云", side: "right", hp: opts?.strike ? 62 : 100, max: 100, qi: 40, maxQi: 40, momentum: 0, masked: false, portrait: RIVAL },
    ],
    queue: ["p0", "p1"],
    me: "p0",
    spent: {},
    skills: ["穿云掌", "凌波微步"],
    aliases: {},
    bag: [],
    ground: [],
    rounds: [],
    ultimates: {
      沈青: { line: "我有一剑，可斩天下人。", art: "穿云掌", drafted: true },
    },
  };
  if (!opts?.strike) return base;
  return {
    ...base,
    fighters: base.fighters.map((f) => (f.id === "p0" ? { ...f, momentum: 0 } : f)),
    rounds: [
      {
        index: 1,
        moves: [
          {
            actor: "沈青",
            target: "陆云",
            side: "left",
            move: "穿云掌",
            damage: 38,
            effect: "受击 · 破防",
            phase: "break",
            stance: "heavy",
            ultimate: true,
            declaration: "我有一剑，可斩天下人。",
            text: "沈青厉声道：「我有一剑，可斩天下人！」借势出掌，陆云倒退三尺。",
          },
        ],
        narration:
          "沈青厉声道：「我有一剑，可斩天下人！」一步踏出，掌风如潮，陆云横刀去架，刀身却被震得脱手半寸，踉跄退开。",
      },
      {
        index: 2,
        moves: [
          {
            actor: "沈青",
            target: "陆云",
            side: "left",
            move: "穿云掌",
            damage: 0,
            effect: "闪避",
            effects: { byFootwork: true },
            phase: "strike",
            text: "陆云侧身一闪，掌风擦着肩头掠过。",
          },
        ],
        narration: "陆云不敢再硬接，吸一口气侧身闪开，掌风擦着肩头掠过，衣袖被割开一线。",
      },
    ],
  };
}

async function demoRequest(_url: RequestInfo | URL, init?: RequestInit) {
  const cmd = JSON.parse(String(init?.body || "{}"));
  return Response.json({ ok: true, field: cmd.kind === "read" ? makeField(4) : makeField(5, { strike: true }) });
}

export default function BattleDemoPage() {
  const field = useMemo(() => makeField(4), []);
  const [key, setKey] = useState(0);
  const [style,setStyle] = useState(()=>{
    const kind = typeof location === "undefined" ? "" : new URLSearchParams(location.search).get("style");
    return kind === "patient" || kind === "formal" ? kind : "bold";
  });
  const trial = useMemo(() => {
    let id: string | undefined;
    const request = async (url: RequestInfo | URL, init?: RequestInit) => {
      const q = new URLSearchParams(location.search);
      if (process.env.NODE_ENV !== "development" || q.get("mode") === "showcase") return demoRequest(url, init);
      if (String(url).includes("/ultimate")) return Response.json({ok:false,error:"练习场不修改人物卡"});
      const cmd = JSON.parse(String(init?.body || "{}"));
      id ??= crypto.randomUUID();
      return fetch("/dev/battle-demo/spar", {
        method:"POST",headers:{"Content-Type":"application/json","x-spar-instance":id},
        body:JSON.stringify({...cmd,temperament:style}),
      });
    };
    const close = () => {
      if (!id) return;
      void fetch("/dev/battle-demo/spar",{method:"POST",keepalive:true,
        headers:{"Content-Type":"application/json","x-spar-instance":id},body:JSON.stringify({kind:"close"})}).catch(()=>{});
      id = undefined;
    };
    return { request, close };
  },[key,style]);
  useEffect(()=>{
    const leave = (e:PageTransitionEvent)=>{ if (!e.persisted) trial.close(); };
    window.addEventListener("pagehide",leave);
    return ()=>window.removeEventListener("pagehide",leave);
  },[trial]);
  return (
    <FormationStage
      key={style+key}
      training={{style,change:s=>{trial.close();setStyle(s);}}}
      initial={field}
      sagaId="demo-saga"
      request={trial.request}
      onClose={() => {trial.close();setKey((k) => k + 1);}}
    />
  );
}
