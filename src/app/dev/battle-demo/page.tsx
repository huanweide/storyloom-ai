"use client";
/**
 * 阵前舞台效果演示（开发用）：/dev/battle-demo
 *
 * 用**真组件**「FormationStage」跑一段写死的交手：势满 → 重击（大招）→ 切屏 Cut-in → 命中击退 → 对手闪身。
 * 默认用独立试招场，?mode=showcase 保留固定演示。只在独立试招时调用已配置的游戏模型。
 */
import { useEffect, useMemo, useState } from "react";
import { FormationStage } from "@/components/game/saga/FormationStage";
import { UltimateCutin } from "@/components/game/saga/UltimateCutin";
import type { FieldView } from "@/core/game/battle-formation";
import { planUltimate } from "@/core/game/battle-ultimate";
import { FOUR_ULTIMATES, makeFxField, type FxScene } from "./fx-fixture";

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
  const [mounted, setMounted] = useState(false);
  const [fxMode, setFxMode] = useState<FxScene | null>(null);
  const [previewGrid, setPreviewGrid] = useState(false);
  const [style, setStyle] = useState("bold");
  useEffect(() => {
    const q = new URLSearchParams(location.search);
    if (q.get("fixture") === "fx") setFxMode((q.get("scene") || "main") as FxScene);
    setPreviewGrid(q.get("preview") === "grid");
    const kind = q.get("style");
    if (kind === "patient" || kind === "formal") setStyle(kind);
    setMounted(true);
  }, []);
  const field = useMemo(() => (fxMode ? makeFxField(fxMode, 10) : makeField(4)), [fxMode]);
  const [key, setKey] = useState(0);
  const trial = useMemo(() => {
    let id: string | undefined;
    const request = async (url: RequestInfo | URL, init?: RequestInit) => {
      const q = new URLSearchParams(location.search);
      if (q.get("fixture") === "fx") {
        return Response.json({ ok: true, field: makeFxField((q.get("scene") || "main") as FxScene, 10) });
      }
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
  const [gridKey, setGridKey] = useState(0);
  const [gridStill, setGridStill] = useState(false);

  if (!mounted) return null;

  if (previewGrid) {
    return (
      <div
        className="bf-ult-gallery"
        style={{
          minHeight: "100vh",
          background: "#070b0f",
          color: "#f5ead4",
          padding: "16px 20px 24px",
          boxSizing: "border-box",
          display: "flex",
          flexDirection: "column",
          gap: 12,
        }}
      >
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
          <div>
            <strong style={{ fontSize: 18, letterSpacing: "0.08em" }}>四人必杀奥义 · 同屏对比（火影式构图 × 仙气底座）</strong>
            <span style={{ marginLeft: 12, fontSize: 13, color: "#9eb8b6" }}>
              左到右 / 上到下：沈青（掌）· 陆云（剑）· 顾舟（刀）· 墨影（指）
            </span>
          </div>
          <div style={{ display: "flex", gap: 8 }}>
            <button
              type="button"
              onClick={() => { setGridStill(false); setGridKey((k) => k + 1); }}
              style={{ padding: "5px 12px", background: "#233638", border: "1px solid #69b8b0", color: "#e8fffb", cursor: "pointer", borderRadius: 4 }}
            >
              全部重播
            </button>
            <button
              type="button"
              onClick={() => setGridStill((v) => !v)}
              style={{ padding: "5px 12px", background: "#261f16", border: "1px solid #c99e5b", color: "#ffecc8", cursor: "pointer", borderRadius: 4 }}
            >
              {gridStill ? "切为动态" : "定格精华帧"}
            </button>
            <a
              href="/dev/battle-demo?mode=showcase&fixture=fx&scene=ultimates"
              style={{ padding: "5px 12px", background: "#3a2117", border: "1px solid #e09a5c", color: "#fff0d6", textDecoration: "none", borderRadius: 4, fontSize: 13 }}
            >
              进战场连播
            </a>
          </div>
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 14 }}>
          {FOUR_ULTIMATES.map((u) => {
            const plan = planUltimate({
              move: {
                actor: u.actor,
                target: u.target,
                move: u.art,
                ultimate: true,
                declaration: u.declaration,
                signature: {
                  title: u.title,
                  line: u.declaration,
                  scene: u.scene,
                  form: u.form,
                  tone: u.tone,
                  art: u.art,
                },
              },
              tone: u.tone,
            })!;
            return (
              <div key={u.actor} style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                <UltimateCutin
                  key={`${u.actor}-${gridKey}-${gridStill}`}
                  plan={plan}
                  portrait={u.portrait}
                  opponent={u.opponent}
                  reaction={u.reaction}
                  fx={!gridStill}
                  keep
                  sound={false}
                />
                <span style={{ fontSize: 12, color: "#b6c7c4" }}>
                  {u.actor} · {u.art} → 「{u.title}」 · {u.tone} · {u.form}
                </span>
              </div>
            );
          })}
        </div>
      </div>
    );
  }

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
