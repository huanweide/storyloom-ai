/**
 * 衣装视觉层（v3.48.1）—— 纯函数，无 IO：由衣装状态算出叠在纸娃娃上的「衣裳图层」。
 *
 * 盲测反馈：「小人几乎始终是同一块深红扁平肌肉轮廓……换了什么材质、露了哪块都看不出」。
 * 做法：仍用原来的肌肉分区 SVG 作底（可点选槽位），在其上按槽位叠一层可辨的衣裳剪影：
 *   甲胄=钢色胸甲；外袍/大氅=长袍或披风；上衫；下裳=裙或裤；里衣/亵裤=胸衣/腰片；
 *   腿袜=两筒袜；鞋=两足；配饰/手持各有其形；松了用虚线且变淡，半褪更淡且下移，已脱不画。
 * 坐标一律用归一化 (fx,fy)∈[0,1]×[0,1]，再映射进各自人体模特的 viewBox——男女正背四套底图通用。
 */
import { ATTIRE_SLOT_IDS, ATTIRE_STATE_LABEL, normalizeAttire, type AttireSlot, type AttireState } from "./attire";

export interface GarmentPath {
  /** 来自哪个槽位（armor/outer/…；束缚图层为 bind） */
  slot: string;
  name: string;
  d: string;
  fill: string;
  stroke: string;
  opacity: number;
  /** 虚线：松了/半褪 */
  dash?: string;
  /** 描边宽度（viewBox 单位）；缺省 1.1 */
  width?: number;
  /** 文字标记（供面板做 aria/title）：如「龟甲缚」 */
  label: string;
}

interface VB { x: number; y: number; w: number; h: number }
export function parseViewBox(viewBox: string): VB {
  const n = String(viewBox || "").trim().split(/[\s,]+/).map(Number);
  if (n.length === 4 && n.every((v) => Number.isFinite(v)) && n[2] > 0 && n[3] > 0) return { x: n[0], y: n[1], w: n[2], h: n[3] };
  return { x: 0, y: 0, w: 724, h: 1448 };
}

function paletteOf(name: string, kind: string): { fill: string; stroke: string } {
  if (/玄铁/.test(name)) return { fill: "#6b7785", stroke: "#2e3742" };
  if (/银丝|银纹/.test(name)) return { fill: "#c9cfd6", stroke: "#6b7683" };
  if (/赤焰|烈焰|绯|赤红/.test(name)) return { fill: "#b8402f", stroke: "#6b1f17" };
  if (/青藤/.test(name)) return { fill: "#5d8a5a", stroke: "#2f4d2d" };
  if (/龙鳞/.test(name)) return { fill: "#b8912f", stroke: "#6b5214" };
  if (/白骨/.test(name)) return { fill: "#e6e1d3", stroke: "#8a8574" };
  if (/素纱/.test(name)) return { fill: "#e8e2d4", stroke: "#a89a80" };
  if (/薄纱|轻容|纱/.test(name)) return { fill: "#f3e6f7", stroke: "#b79ac4" };
  if (/夜行/.test(name)) return { fill: "#2f3340", stroke: "#161821" };
  if (/白狐/.test(name)) return { fill: "#f6f3ec", stroke: "#a79f8f" };
  if (/金丝|云锦/.test(name)) return { fill: "#d2a73c", stroke: "#7d5d14" };
  if (/破旧|麻衣/.test(name)) return { fill: "#a08f78", stroke: "#5e5344" };
  if (/黑/.test(name)) return { fill: "#33363d", stroke: "#15161a" };
  if (/水色/.test(name)) return { fill: "#8fb6c9", stroke: "#4a7285" };
  if (/月白/.test(name)) return { fill: "#dfe7ee", stroke: "#8ba0b3" };
  if (/玄青|玄色/.test(name)) return { fill: "#3d4a5c", stroke: "#1e2733" };
  if (/劲装|短打/.test(name)) return { fill: "#7d6a55", stroke: "#463a2c" };
  if (/玉/.test(name)) return { fill: "#9fc7b6", stroke: "#4d7d68" };
  if (/金|步摇|金铃/.test(name)) return { fill: "#e0b440", stroke: "#8a6a16" };
  if (/拂尘/.test(name)) return { fill: "#f3efe4", stroke: "#9b927d" };
  if (/铁剑|长枪|匕首|刀/.test(name)) return { fill: "#a9b0b6", stroke: "#4f565c" };
  if (/折扇|灯笼/.test(name)) return { fill: "#d9c39a", stroke: "#7a6440" };
  if (/红/.test(name)) return { fill: "#b8402f", stroke: "#6b1f17" };
  if (/素|白/.test(name)) return { fill: "#f1ebdd", stroke: "#9a8c74" };
  if (kind === "armor") return { fill: "#6b7785", stroke: "#2e3742" };
  if (kind === "formal") return { fill: "#c9a23a", stroke: "#7d5d14" };
  if (kind === "martial") return { fill: "#7d6a55", stroke: "#463a2c" };
  if (kind === "nightwear") return { fill: "#f3e6f7", stroke: "#b79ac4" };
  if (kind === "weapon") return { fill: "#a9b0b6", stroke: "#4f565c" };
  if (kind === "shoes") return { fill: "#5a4a3c", stroke: "#2b2118" };
  if (kind === "accessory") return { fill: "#e0b440", stroke: "#8a6a16" };
  return { fill: "#9B3A2C", stroke: "#7a3020" };
}

function isSheer(name: string): boolean {
  return /薄纱|轻容|纱|蝉翼|透明/.test(name);
}

type ShapeId = "plate" | "cloak" | "robe" | "top" | "skirt" | "pants" | "chest" | "hips" | "hose" | "shoe" | "head" | "neck" | "veil" | "ribbon" | "wrist" | "charm" | "blade" | "fan" | "lantern" | "staff";

function shapeOf(slot: AttireSlot, name: string, kind: string): ShapeId {
  switch (slot) {
    case "armor": return "plate";
    case "outer": return /氅|裘/.test(name) ? "cloak" : "robe";
    case "top": return "top";
    case "bottom": return /裤/.test(name) ? "pants" : "skirt";
    case "intimate": return "chest";
    case "underwear": return "hips";
    case "hosiery": return "hose";
    case "shoes": return "shoe";
    case "accessory": {
      if (/步摇|簪/.test(name)) return "head";
      if (/面纱/.test(name)) return "veil";
      if (/披帛/.test(name)) return "ribbon";
      if (/腕|镯/.test(name)) return "wrist";
      if (/颈圈|金铃/.test(name)) return "neck";
      return "charm";
    }
    case "held": {
      if (/剑|枪|匕首|刀/.test(name)) return "blade";
      if (/扇/.test(name)) return "fan";
      if (/灯笼/.test(name)) return "lantern";
      return "staff";
    }
    default: return kind === "weapon" ? "blade" : "charm";
  }
}

/** 按形状生成归一化多边形/折线的点位（[fx,fy] 列表，多个子路径用数组分隔） */
function pointsOf(shape: ShapeId): Array<Array<[number, number]>> {
  switch (shape) {
    case "plate": return [[[0.345, 0.225], [0.655, 0.225], [0.70, 0.31], [0.63, 0.44], [0.37, 0.44], [0.30, 0.31]]];
    // 外袍/大氅一律做成「对襟敞开」：两片衣襟分挂两侧，中间露出里面的甲胄/上衫/下裳——不然外袍一罩什么也看不见
    case "cloak": return [
      [[0.335, 0.225], [0.46, 0.225], [0.36, 0.86], [0.23, 0.86]],
      [[0.54, 0.225], [0.665, 0.225], [0.77, 0.86], [0.64, 0.86]],
    ];
    case "robe": return [
      [[0.35, 0.23], [0.445, 0.23], [0.37, 0.82], [0.285, 0.82]],
      [[0.555, 0.23], [0.65, 0.23], [0.715, 0.82], [0.63, 0.82]],
    ];
    case "top": return [[[0.365, 0.235], [0.635, 0.235], [0.60, 0.45], [0.40, 0.45]]];
    case "skirt": return [[[0.40, 0.45], [0.60, 0.45], [0.70, 0.82], [0.30, 0.82]]];
    case "pants": return [
      [[0.395, 0.45], [0.495, 0.45], [0.485, 0.79], [0.405, 0.79]],
      [[0.505, 0.45], [0.605, 0.45], [0.595, 0.79], [0.515, 0.79]],
    ];
    case "chest": return [[[0.405, 0.275], [0.50, 0.265], [0.595, 0.275], [0.585, 0.36], [0.50, 0.38], [0.415, 0.36]]];
    case "hips": return [[[0.395, 0.47], [0.605, 0.47], [0.625, 0.535], [0.50, 0.555], [0.375, 0.535]]];
    case "hose": return [
      [[0.405, 0.78], [0.485, 0.78], [0.475, 0.94], [0.415, 0.94]],
      [[0.515, 0.78], [0.595, 0.78], [0.585, 0.94], [0.525, 0.94]],
    ];
    case "shoe": return [
      [[0.405, 0.935], [0.48, 0.935], [0.49, 0.975], [0.395, 0.975]],
      [[0.52, 0.935], [0.595, 0.935], [0.605, 0.975], [0.51, 0.975]],
    ];
    case "head": return [[[0.57, 0.065], [0.625, 0.085], [0.575, 0.12], [0.555, 0.085]]];
    case "neck": return [[[0.43, 0.198], [0.57, 0.198], [0.562, 0.228], [0.438, 0.228]]];
    case "veil": return [[[0.42, 0.105], [0.58, 0.105], [0.58, 0.165], [0.42, 0.165]]];
    case "ribbon": return [[[0.35, 0.24], [0.27, 0.30], [0.22, 0.6], [0.27, 0.80], [0.25, 0.58], [0.31, 0.30]]];
    case "wrist": return [
      [[0.315, 0.43], [0.365, 0.43], [0.36, 0.47], [0.325, 0.47]],
      [[0.635, 0.43], [0.685, 0.43], [0.675, 0.47], [0.64, 0.47]],
    ];
    case "fan": return [[[0.66, 0.50], [0.76, 0.44], [0.80, 0.50], [0.74, 0.56]]];
    case "lantern": return [[[0.20, 0.52], [0.27, 0.52], [0.28, 0.60], [0.19, 0.60]]];
    default: return [[[0.67, 0.50], [0.72, 0.50], [0.72, 0.56], [0.67, 0.56]]];
  }
}

function polyD(polys: Array<Array<[number, number]>>, vb: VB, dx = 0, dy = 0): string {
  return polys.map((pts) => pts.map(([fx, fy], i) => `${i === 0 ? "M" : "L"}${(vb.x + (fx + dx) * vb.w).toFixed(1)},${(vb.y + (fy + dy) * vb.h).toFixed(1)}`).join(" ") + " Z").join(" ");
}

/** 线形物（剑/枪/拂尘/牵绳等）：描边不填充 */
function lineD(a: [number, number], b: [number, number], vb: VB, mid?: [number, number]): string {
  const p = (q: [number, number]) => `${(vb.x + q[0] * vb.w).toFixed(1)},${(vb.y + q[1] * vb.h).toFixed(1)}`;
  if (mid) return `M${p(a)} Q${p(mid)} ${p(b)}`;
  return `M${p(a)} L${p(b)}`;
}

const RESTRAINT_LABEL: Record<string, string> = {
  rope: "龟甲缚", bound: "五花大绑", wrist: "缚住手腕", ankle: "缚住脚踝", blindfold: "蒙着眼", collar: "戴着项圈",
  leash: "拴着牵绳", suspension: "悬吊起来", spreader: "架着分腿器", gag: "口里含着口球",
};

/**
 * 生成纸娃娃的衣裳/束缚图层（按叠放顺序：袜→鞋→里衣→亵裤→下裳→上衫→甲胄→外袍→配饰→手持→束缚）。
 * 状态：穿着=实色（薄纱另降透明度）；松了=0.62 + 虚线；半褪=0.34 + 虚线 + 略下移；已脱=不画。
 */
export function garmentPaths(attire: AttireState, viewBox: string): GarmentPath[] {
  const a = normalizeAttire(attire);
  const vb = parseViewBox(viewBox);
  const out: GarmentPath[] = [];
  const order: AttireSlot[] = ["hosiery", "shoes", "underwear", "intimate", "bottom", "top", "armor", "outer", "accessory", "held"];
  const libraryKind: Partial<Record<AttireSlot, string>> = { armor: "armor", outer: "formal", top: "cloth", bottom: "cloth", intimate: "underwear", underwear: "underwear", hosiery: "hosiery", shoes: "shoes", accessory: "accessory", held: "weapon" };
  for (const slot of order) {
    const w = a.worn[slot];
    if (!w || w.state === "off") continue;
    const pal = paletteOf(w.name, libraryKind[slot] || "cloth");
    const shape = shapeOf(slot, w.name, libraryKind[slot] || "cloth");
    let opacity = isSheer(w.name) ? 0.55 : 0.92;
    let dash: string | undefined;
    let dy = 0;
    if (w.state === "loose") { opacity *= 0.72; dash = "5 4"; dy = 0.006; }
    else if (w.state === "half") { opacity *= 0.42; dash = "4 4"; dy = 0.03; }
    if (shape === "blade" || shape === "staff") {
      const d = shape === "blade" ? lineD([0.68, 0.56], [0.88, 0.05], vb) : lineD([0.70, 0.56], [0.86, 0.03], vb);
      out.push({ slot, name: w.name, d, fill: "none", stroke: pal.stroke, opacity: Math.min(1, opacity + 0.06), width: 3.2, label: `${w.name}${w.state === "worn" ? "" : "·" + ATTIRE_STATE_LABEL[w.state]}` });
      continue;
    }
    if (shape === "ribbon") {
      out.push({ slot, name: w.name, d: lineD([0.35, 0.26], [0.24, 0.8], vb, [0.18, 0.5]), fill: "none", stroke: pal.stroke, opacity, width: 2, label: `${w.name}${w.state === "worn" ? "" : "·" + ATTIRE_STATE_LABEL[w.state]}` });
      out.push({ slot, name: w.name, d: lineD([0.65, 0.26], [0.76, 0.8], vb, [0.82, 0.5]), fill: "none", stroke: pal.stroke, opacity, width: 2, label: `${w.name}${w.state === "worn" ? "" : "·" + ATTIRE_STATE_LABEL[w.state]}` });
      continue;
    }
    const d = polyD(pointsOf(shape), vb, 0, dy);
    out.push({ slot, name: w.name, d, fill: pal.fill, stroke: pal.stroke, opacity, ...(dash ? { dash } : {}), width: shape === "plate" ? 1.4 : 1.0, label: `${w.name}${w.state === "worn" ? "" : "·" + ATTIRE_STATE_LABEL[w.state]}` });
  }
  // 束缚图层
  for (const r of a.restraints || []) {
    const stroke = "#8a5a2b";
    const label = RESTRAINT_LABEL[r] || r;
    const push = (d: string, o = 0.95, w = 1.8, c = stroke, fill = "none") => out.push({ slot: "bind", name: r, d, fill, stroke: c, opacity: o, width: w, label });
    switch (r) {
      case "rope":
        push(lineD([0.37, 0.25], [0.63, 0.46], vb));
        push(lineD([0.63, 0.25], [0.37, 0.46], vb));
        push(lineD([0.37, 0.355], [0.63, 0.355], vb));
        push(lineD([0.385, 0.42], [0.615, 0.42], vb));
        break;
      case "bound":
        push(lineD([0.32, 0.27], [0.68, 0.47], vb));
        push(lineD([0.68, 0.27], [0.32, 0.47], vb));
        push(lineD([0.34, 0.36], [0.66, 0.36], vb));
        break;
      case "wrist":
        push(polyD([[[0.31, 0.50], [0.37, 0.50], [0.365, 0.53], [0.32, 0.53]], [[0.63, 0.50], [0.69, 0.50], [0.68, 0.53], [0.64, 0.53]]], vb), 0.95, 1.4, stroke, "#8a5a2b");
        break;
      case "ankle":
        push(polyD([[[0.41, 0.875], [0.48, 0.875], [0.478, 0.91], [0.412, 0.91]], [[0.52, 0.875], [0.59, 0.875], [0.588, 0.91], [0.522, 0.91]]], vb), 0.95, 1.4, stroke, "#8a5a2b");
        break;
      case "blindfold":
        push(polyD([[[0.415, 0.085], [0.585, 0.085], [0.585, 0.12], [0.415, 0.12]]], vb), 0.92, 1.2, "#2a1d14", "#2a1d14");
        break;
      case "collar":
        push(polyD([[[0.425, 0.185], [0.575, 0.185], [0.57, 0.205], [0.43, 0.205]]], vb), 0.95, 1.2, "#8a6a16", "#e0b440");
        break;
      case "leash":
        push(lineD([0.57, 0.20], [0.92, 0.42], vb, [0.8, 0.24]), 0.95, 1.6);
        break;
      case "suspension":
        push(lineD([0.5, 0.0], [0.5, 0.225], vb), 0.9, 1.8);
        push(lineD([0.34, 0.26], [0.26, 0.02], vb), 0.8, 1.2);
        push(lineD([0.66, 0.26], [0.74, 0.02], vb), 0.8, 1.2);
        break;
      case "spreader":
        push(lineD([0.42, 0.93], [0.58, 0.93], vb), 0.95, 3.0, "#6b4a2b");
        break;
      case "gag": {
        const cx = vb.x + 0.5 * vb.w;
        const cy = vb.y + 0.165 * vb.h;
        const rr = Math.min(vb.w, vb.h) * 0.022;
        push(`M${(cx - rr).toFixed(1)},${cy.toFixed(1)} a${rr.toFixed(1)},${rr.toFixed(1)} 0 1,0 ${(rr * 2).toFixed(1)},0 a${rr.toFixed(1)},${rr.toFixed(1)} 0 1,0 ${(-rr * 2).toFixed(1)},0 Z`, 0.95, 1.2, "#7a2a2a", "#b8402f");
        break;
      }
      default:
        break;
    }
  }
  return out;
}

/** 姿态的简短视觉提示（给面板在图下显示）：非站姿时返回标签 */
export function poseCaption(attire: AttireState): string {
  const a = normalizeAttire(attire);
  return a.pose && a.pose !== "stand" ? a.pose : "stand";
}

/** 画布上有没有任何衣裳/束缚图层（测试用） */
export function hasGarmentLayers(attire: AttireState): boolean {
  const a = normalizeAttire(attire);
  return ATTIRE_SLOT_IDS.some((s) => { const w = a.worn[s]; return !!w && w.state !== "off"; }) || (a.restraints?.length || 0) > 0;
}
