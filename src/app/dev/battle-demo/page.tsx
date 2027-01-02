"use client";
/**
 * 阵前舞台效果演示（开发用）：/dev/battle-demo
 *
 * 用**真组件**「FormationStage」跑一段写死的交手：势满 → 重击（大招）→ 切屏 Cut-in → 命中击退 → 对手闪身。
 * 网络请求全部由本页拦截成假数据，不连数据库、不烧模型额度。录屏就用这个页。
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
      陆云: { line: "这一刀，只问生死。", drafted: true },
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
            phase: "strike",
            text: "陆云侧身一闪，掌风擦着肩头掠过。",
          },
        ],
        narration: "陆云不敢再硬接，吸一口气侧身闪开，掌风擦着肩头掠过，衣袖被割开一线。",
      },
    ],
  };
}

export default function BattleDemoPage() {
  const [phase, setPhase] = useState(0);
  const field = useMemo(() => makeField(4), []);
  const [key, setKey] = useState(0);

  useEffect(() => {
    const realFetch = window.fetch.bind(window);
    window.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.includes("/api/game/battle") || url.includes("/api/game/ultimate")) {
        let cmd: Record<string, unknown> = {};
        try {
          cmd = JSON.parse(String(init?.body || "{}"));
        } catch {
          /* ignore */
        }
        if (cmd.kind === "read") return Response.json({ ok: true, field: makeField(4) });
        setPhase(1);
        return Response.json({ ok: true, field: makeField(5, { strike: true }) });
      }
      return realFetch(input, init);
    }) as typeof window.fetch;
    return () => {
      window.fetch = realFetch;
    };
  }, [key]);

  return (
    <div style={{ minHeight: "100vh", background: "#0b0d10", color: "#e9d9b8", padding: 16 }}>
      <div style={{ display: "flex", gap: 10, alignItems: "center", marginBottom: 8 }}>
        <b style={{ letterSpacing: ".1em" }}>阵前舞台 · 效果演示</b>
        <span style={{ fontSize: 12, opacity: 0.7 }}>{phase ? "已交手：势满重击 → 大招" : "点「穿云掌」再点对手（势已满）"}</span>
        <button
          onClick={() => {
            setPhase(0);
            setKey((k) => k + 1);
          }}
          style={{ marginLeft: "auto", padding: "4px 12px", border: "1px solid #c39751", background: "#241a12", color: "#f0d7a8" }}
        >
          重播
        </button>
      </div>
      <FormationStage key={key} initial={field} sagaId="demo-saga" onClose={() => {}} />
    </div>
  );
}
