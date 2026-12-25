/**
 * v3.106.0 · 情趣内衣（抹胸 / 肚兜 / 束胸 / 蕾丝胸罩 / 渔网连体 + 丁字裤 / 系带 / 薄纱 / 蕾丝丁字裤）3D 计划（core 纯逻辑，不依赖 three/UI）。
 * 不改动既有 pink-layers 的 5 层覆盖契约；只根据 attire.worn 的里衣(intimate)/内裤(underwear)
 * 与外层 上衫(top)/下裳(bottom) 的状态，推导出：
 *   1) 款式 kind（拿来做 3D 造型）与色值 tint（按名字颜色词）；
 *   2) 何时能看见（外层穿好/松了松仍遮住，外层半褪/脱掉/根本没穿才露出）；
 *   3) 自身半脱（half）时罩杯掉落 / 前片拨到一边（只留肩带、侧带、后绳），露点露私处。
 * 参考款：黑色渔网连体（挂脖、胸前三处镂空系带、高开叉露髋连腿网）+ 黑色蕾丝胸罩（细肩带蝴蝶结）+ 蕾丝宽腰丁字裤。
 */

export type BraKind = "band" | "dudou" | "wrap" | "lace" | "net";
export type PantyKind = "brief" | "thong" | "gauze" | "string" | "lace";
export type LingerieSlotState = "worn" | "loose" | "half" | "off";

export interface LingerieWornPiece {
  name?: string;
  state?: string;
}

export interface LingerieAttireInput {
  worn?: Partial<Record<string, LingerieWornPiece | undefined>>;
}

export interface LingeriePiecePlan {
  name: string;
  kind: BraKind | PantyKind;
  tint: string;
  state: LingerieSlotState;
  /** 外层已褪开 / 根本没有外层遮盖 → 3D 里显示这件内衣 */
  visible: boolean;
  /** 自身半褪：罩杯滑落到胸下 / 丁字裤前片拨到一边（露出来） */
  slip: boolean;
  /** 自身只松了松：肩带滑一侧 / 侧带松一截 */
  loose: boolean;
}

export interface DollLingeriePlan {
  bra: LingeriePiecePlan | null;
  panty: LingeriePiecePlan | null;
}

/** 3D 里可直接拼出的情趣款色板（名字里没写颜色时的默认色；蕾丝/渔网默认墨黑） */
export const LINGERIE_DEFAULT_TINT: Record<BraKind | PantyKind, string> = {
  band: "#f1e4dc",
  dudou: "#c0394b",
  wrap: "#efe9de",
  lace: "#1f1e24",
  net: "#1c1b21",
  brief: "#efe8de",
  thong: "#c93a4c",
  gauze: "#f0dbe1",
  string: "#d6a15d",
};

const LINGERIE_COLOR_WORDS: Array<[RegExp, string]> = [
  [/玄青|墨黑|墨色|乌|黑/, "#1f1e24"],
  [/绯红|赤红|朱红|大红|红绫|红绸|红/, "#b93a4a"],
  [/紫/, "#8a67a8"],
  [/粉|桃|樱/, "#e79cb0"],
  [/蓝|靛/, "#6f8fb8"],
  [/金|黄/, "#d2a45c"],
  [/翠|绿|碧/, "#6f9d7e"],
  [/银/, "#c6cbd2"],
  [/月白|素白|雪白|白绫|素绢|素布|白/, "#f3ece2"],
  [/青/, "#5c8b8a"],
];

/** 名字颜色词 → 色值；没有就按款式给默认色（蕾丝/渔网没写色统一墨黑） */
export function lingerieTintFor(name: string | undefined, kind: BraKind | PantyKind): string {
  const s = String(name || "");
  for (const [re, hex] of LINGERIE_COLOR_WORDS) {
    if (re.test(s)) return hex;
  }
  return LINGERIE_DEFAULT_TINT[kind];
}

/** 里衣（胸罩类）款式：渔网连体 / 肚兜 / 束胸绷带 / 蕾丝薄纱 / 抹胸胸罩 */
export function braKindFromName(name: string | undefined): BraKind {
  const s = String(name || "");
  if (/渔网|网衣|网纱|网眼|连体/.test(s)) return "net";
  if (/肚兜/.test(s)) return "dudou";
  if (/绷带|束胸|缠/.test(s)) return "wrap";
  if (/蕾丝/.test(s)) return "lace";
  if (/薄纱|纱|透/.test(s)) return "lace";
  return "band";
}

/** 内裤款式：丁字裤（含蕾丝丁字裤）/ 系带蝴蝶结 / 薄纱 / 普通三角亵裤 */
export function pantyKindFromName(name: string | undefined): PantyKind {
  const s = String(name || "");
  if (/系带|活结|蝴蝶结|亵衣/.test(s)) return "string";
  if (/丁字/.test(s)) return /蕾丝|镂空/.test(s) ? "lace" : "thong";
  if (/细带|t.?back|t.?string/i.test(s)) return "thong";
  if (/蕾丝/.test(s)) return "lace";
  if (/薄纱|纱|透/.test(s)) return "gauze";
  return "brief";
}

const normState = (s?: string): LingerieSlotState =>
  s === "loose" || s === "half" || s === "off" ? s : "worn";

/**
 * 内衣计划：外层(top/bottom) 穿好时内衣被遮住不可见（visible=false，3D 不画免得穿模）；
 * 外层松了松仍遮（visible=false）；外层半褪/脱掉/根本没穿 → 露出内衣（visible=true）。
 * 自身 state=half → slip（罩杯掉落 / 前片拨开），state=loose → loose（只松一边）。
 */
export function lingeriePlanFromAttire(attire?: LingerieAttireInput | null): DollLingeriePlan {
  const worn = attire?.worn || {};
  const piece = (slot: string): { name: string; state: LingerieSlotState } | null => {
    const w = worn[slot];
    if (!w || !w.name) return null;
    const st = normState(w.state);
    if (st === "off") return null;
    return { name: String(w.name), state: st };
  };
  const braPiece = piece("intimate");
  const pantyPiece = piece("underwear");
  const top = piece("top");
  const bottom = piece("bottom");
  // 外层状态：没穿 → 露；穿好/松了松 → 仍遮住；半褪 → 露出（外层自己裁到胸下/髋上）
  const revealedBy = (outer: { state: LingerieSlotState } | null): boolean => !outer || outer.state === "half";
  const toPlan = (p: { name: string; state: LingerieSlotState } | null, kind: BraKind | PantyKind, visible: boolean): LingeriePiecePlan | null => {
    if (!p) return null;
    return {
      name: p.name,
      kind,
      tint: lingerieTintFor(p.name, kind),
      state: p.state,
      visible,
      slip: p.state === "half",
      loose: p.state === "loose",
    };
  };
  return {
    bra: toPlan(braPiece, braPiece ? braKindFromName(braPiece.name) : "band", revealedBy(top)),
    panty: toPlan(pantyPiece, pantyPiece ? pantyKindFromName(pantyPiece.name) : "brief", revealedBy(bottom)),
  };
}

/** 供 UI/单测展示的款式中文名 */
export const LINGERIE_KIND_LABEL: Record<BraKind | PantyKind, string> = {
  band: "抹胸胸罩",
  dudou: "肚兜",
  wrap: "束胸绷带",
  lace: "蕾丝胸罩",
  net: "渔网连体衣",
  brief: "三角亵裤",
  thong: "丁字裤",
  gauze: "薄纱三角裤",
  string: "系带亵裤",
};

/** 计划摘要（拼进 layersKey，保证款式/颜色/状态一变就重刷 3D） */
export function lingeriePlanKey(plan: DollLingeriePlan): string {
  const one = (p: LingeriePiecePlan | null) =>
    p ? `${p.kind}:${p.tint}:${p.visible ? 1 : 0}${p.slip ? "s" : ""}${p.loose ? "l" : ""}` : "-";
  return `${one(plan.bra)}|${one(plan.panty)}`;
}
