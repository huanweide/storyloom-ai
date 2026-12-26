"use client";

/**
 * v3.98.0 · 互动抽屉的 3D 裸体假人 —— 直接挂载妆阁/暗牢同一尊 Doll3D
 *
 * 不再维护第二套 Three.js 场景（旧那套女偶没有后来的程序化站姿，男偶没有
 * maleOrganGroup 挺起/射精与暗棕肤色，导致互动抽屉与内部界面裸模不同步）。
 * 现在这里只负责：
 *   · 以「全裸素体」的衣装层挂载 <Doll3D>（女=粉偶裸体贴图，男=带阳物男偶）；
 *   · 保住身体部位拾取（点模特就近取部位）、自定义部位落点与失败回退。
 * 正面/背面继续由父组件 side 控制；WebGL 不可用或布偶加载失败时回调 onFail 回退平面图。
 */

import { useEffect, useMemo, useRef } from "react";
import type { MouseEvent as ReactMouseEvent } from "react";
import type { BodyGender, BodySide } from "./body-model-data";
import type { BodyPinDef } from "@/core/game/body-zones";
import { Doll3D } from "./Doll3D";

export interface MannequinCustomMarker {
  id: string;
  name: string;
  x: number;
  y: number;
}

export interface MannequinDraftPoint {
  x: number;
  y: number;
  gender: BodyGender;
  side: BodySide;
}

interface Props {
  gender: BodyGender;
  side: BodySide;
  pins: BodyPinDef[];
  viewBox: string;
  selectedKey: string | null;
  customMarkers: MannequinCustomMarker[];
  customId: string | null;
  draftPos: MannequinDraftPoint | null;
  onPickKey: (key: string) => void;
  onPickCustom: (id: string) => void;
  onFail?: () => void;
}

type Spot = { key: string; xPct: number; yPct: number };

/** 空 worn + 配饰也记成脱过 = pinkLayersFromAttire 推成全裸（外披/上衣/下裳/鞋袜/配饰全空）。 */
const NUDE_ATTIRE = { worn: {}, off: { accessory: "无" } };

/** 快捷部位在全身立像上的近似落点（百分比，与 viewBox 映射来的关键点混合取最近）。 */
const FRONT_EXTRA: Record<BodyGender, Array<{ key: string; x: number; y: number }>> = {
  female: [
    { key: "neck", x: 50, y: 25 }, { key: "chest", x: 50, y: 32 }, { key: "chest", x: 44, y: 33 }, { key: "chest", x: 56, y: 33 },
    { key: "waist", x: 50, y: 40 }, { key: "belly", x: 50, y: 45 }, { key: "butt", x: 50, y: 52 }, { key: "butt", x: 40, y: 51 }, { key: "butt", x: 60, y: 51 },
    { key: "thigh", x: 58, y: 68 }, { key: "thigh", x: 42, y: 68 }, { key: "foot", x: 58, y: 94 }, { key: "foot", x: 42, y: 94 },
  ],
  male: [
    { key: "neck", x: 50, y: 26 }, { key: "chest", x: 50, y: 35 }, { key: "chest", x: 42, y: 36 }, { key: "chest", x: 58, y: 36 },
    { key: "waist", x: 50, y: 43 }, { key: "belly", x: 50, y: 48 }, { key: "butt", x: 50, y: 53 }, { key: "butt", x: 40, y: 52 }, { key: "butt", x: 60, y: 52 },
    { key: "thigh", x: 59, y: 69 }, { key: "thigh", x: 41, y: 69 }, { key: "foot", x: 59, y: 94 }, { key: "foot", x: 41, y: 94 },
  ],
};

const BACK_EXTRA: Array<{ key: string; x: number; y: number }> = [
  { key: "back", x: 50, y: 37 }, { key: "lowerback", x: 50, y: 44 }, { key: "waist", x: 50, y: 46 },
  { key: "butt", x: 50, y: 55 }, { key: "butt", x: 41, y: 53 }, { key: "butt", x: 59, y: 53 },
  { key: "thigh", x: 59, y: 69 }, { key: "thigh", x: 41, y: 69 }, { key: "shin", x: 59, y: 81 }, { key: "shin", x: 41, y: 81 },
  { key: "foot", x: 58, y: 94 }, { key: "foot", x: 42, y: 94 },
];

function parseViewBox(vb: string): { x: number; y: number; w: number; h: number } {
  const p = vb.trim().split(/\s+/).map(Number);
  if (p.length === 4 && p.every((n) => Number.isFinite(n)) && p[2] > 0 && p[3] > 0) return { x: p[0], y: p[1], w: p[2], h: p[3] };
  return { x: -50, y: -40, w: 734, h: 1538 };
}

export function BodyMannequin3D(props: Props) {
  const { gender, side, pins, viewBox, onPickKey, onFail } = props;
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const failRef = useRef(onFail);
  failRef.current = onFail;

  // WebGL 不可用或 Doll3D 载入失败（出现重试按钮）→ 回调父组件退回平面肌肉图。
  useEffect(() => {
    const hasWebGL = typeof window !== "undefined" && typeof (window as unknown as { WebGLRenderingContext?: unknown }).WebGLRenderingContext !== "undefined";
    if (!hasWebGL) { failRef.current?.(); return; }
    const el = wrapRef.current;
    if (!el) return;
    let fired = false;
    const mo = new MutationObserver(() => {
      if (fired) return;
      if (el.querySelector(".at-d3-retry")) { fired = true; failRef.current?.(); }
    });
    mo.observe(el, { childList: true, subtree: true });
    return () => mo.disconnect();
  }, [gender]);

  const vb = useMemo(() => parseViewBox(viewBox), [viewBox]);

  const spots = useMemo<Spot[]>(() => {
    const out: Spot[] = pins.map((p) => ({
      key: p.key,
      xPct: ((p.x - vb.x) / vb.w) * 100,
      yPct: ((p.y - vb.y) / vb.h) * 100,
    }));
    const extras = side === "back" ? BACK_EXTRA : FRONT_EXTRA[gender];
    const has = new Set(out.map((s) => s.key));
    for (const e of extras) if (!has.has(e.key)) out.push({ key: e.key, xPct: e.x, yPct: e.y });
    return out;
  }, [pins, gender, side, vb]);

  const handleClick = (e: ReactMouseEvent<HTMLDivElement>) => {
    const wrap = wrapRef.current;
    if (!wrap) return;
    const r = wrap.getBoundingClientRect();
    if (!r.width || !r.height) return;
    const x = ((e.clientX - r.left) / r.width) * 100;
    const y = ((e.clientY - r.top) / r.height) * 100;
    // 点空白处不误触；点到人物附近就取最近部位。
    if (x < 4 || x > 96 || y < 2 || y > 98) return;
    let best: Spot | null = null;
    let bestD = Infinity;
    for (const s of spots) {
      const d = Math.hypot(s.xPct - x, s.yPct - y);
      if (d < bestD) { bestD = d; best = s; }
    }
    if (best && bestD <= 26) onPickKey(best.key);
  };

  return (
    <div
      ref={wrapRef}
      className="bm3 bm3-doll"
      onClick={handleClick}
      role="group"
      aria-label={`${gender === "female" ? "女性" : "男性"}裸体假人（${side === "front" ? "正面" : "背面"}）`}
      data-bm3-status="ready"
      data-bm3-engine="doll3d"
      data-gender={gender}
      data-side={side}
    >
      <Doll3D gender={gender} pose="stand" side={side} attire={NUDE_ATTIRE} showcase={false} hideControls />
    </div>
  );
}
