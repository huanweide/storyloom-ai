/**
 * 必杀技 · 角色设定层（2027-01-02 · 主线）
 *
 * 三条规矩（斯瑞令）：
 *   1) 宣言由大模型**以角色本人身份**写——第一人称、口语、带火气，不必是招式名；
 *   2) 开局就为够格的角色定好（初始设定），不必等打起来；
 *   3) 换到更好的必杀技 → 必杀跟着换，宣言重拟一句；
 *   4) **不是每个 NPC 都有必杀**：只有 红标 / 分水岭 / 登堂 三者占一，才配拥有大招。
 *
 * 本文件只做：资格判定、提示词、输出清洗、换招判定。纯函数，零 IO。
 */
import { lessonsOf } from "./study-catalog";
import { isHighRealmNpc } from "./npc-profile-seed";
import { effectOf } from "./study-loadout";

export interface UltimateEligibility {
  eligible: boolean;
  /** 命中的理由：红标 / 分水岭 / 登堂 */
  reasons: string[];
}

export interface UltimateProfile {
  /** 必杀技挂在哪一门招上 */
  art?: string;
  /** 喊出来的那句（角色自己写的） */
  line?: string;
  /** 这一手的劲道（换招比较用） */
  force?: number;
  /** 定下这句的场合 */
  occasion?: string;
  /** llm = 角色自己写的；pool = 兜底池 */
  source?: "llm" | "pool";
  signature?: import("./battle-signature").Signature;
}

/**
 * 资格三条，占一即可：
 *  - 红标：角色卡打了 red 标 / 对玩家敌意（好感 ≤ -20 或档位「敌意」）
 *  - 分水岭：剧情转折位（watershed）/ 高境界强者
 *  - 登堂：任一门武学练到「登堂」及以上（lessonsOf xp≥need，或 powerPanel.arts 的 mastery 到档）
 */
export function ultimateEligibility(
  sheet: Record<string, any> | null | undefined,
  relation?: { affection?: number; level?: string },
): UltimateEligibility {
  const s = sheet || {};
  const reasons: string[] = [];
  const red =
    s.mark === "red" ||
    s.redMark === true ||
    s.hostile === true ||
    (Array.isArray(s.tags) && s.tags.some((t: unknown) => /红|red|敌/.test(String(t)))) ||
    !!relation && (relation.level === "敌意" || (relation.affection ?? 0) <= -20);
  if (red) reasons.push("红标");
  const watershed =
    s.watershed === true || /分水岭/.test(String(s.mark || "")) || isHighRealmNpc(s as never);
  if (watershed) reasons.push("分水岭");
  const arts: any[] = Array.isArray(s.powerPanel?.arts) ? s.powerPanel.arts : [];
  const dengtang =
    lessonsOf(s).some((l) => l.xp >= l.need) ||
    arts.some((a) => /登堂|炉火纯青|大成|化境/.test(String(a?.mastery || a?.stage || "")));
  if (dengtang) reasons.push("登堂");
  return { eligible: reasons.length > 0, reasons };
}

export type UltimateOccasion = "初始" | "初遇" | "换招" | "重写";

/** 角色自己写宣言的提示词：以本人身份开口，只回一句 */
export function buildUltimateDraftPrompt(input: {
  name: string;
  sheet?: Record<string, any>;
  occasion?: UltimateOccasion;
  previous?: string;
  newArt?: string;
}): { system: string; prompt: string } {
  const { name, sheet = {}, occasion = "初始", previous, newArt } = input;
  const arts = Array.isArray(sheet.powerPanel?.arts)
    ? sheet.powerPanel.arts.map((a: any) => String(a?.name || "")).filter(Boolean).slice(0, 6)
    : [];
  const moves = Array.isArray(sheet.abilities) ? sheet.abilities.slice(0, 6) : [];
  const persona = {
    名号: name,
    身份: String(sheet.role || sheet.title || "").slice(0, 40),
    性情: String(sheet.personality || "").slice(0, 160),
    执念: String(sheet.desire || sheet.goal || sheet.wish || "").slice(0, 80),
    境界: String(sheet.realm || "").slice(0, 30),
    擅长: [...arts, ...moves].slice(0, 8),
    兵刃: Array.isArray(sheet.weapons) ? sheet.weapons.slice(0, 3) : [],
    来处: String(sheet.background || sheet.bio || "").slice(0, 120),
  };
  const system = [
    `你就是${name}，此刻正在刀口上讨生活。现在要由**你自己**开口，写一句你的必杀技宣言。`,
    "规矩：第一人称，口语，有火气、有不甘或执念；12 到 26 个字；可以带上招式名，也可以完全不带——重要的是像你会说的话。",
    "不写解释、不写数字、不写「系统/玩家/回合/数值/好感」这类词；不要引号；只回这一句。",
  ].join("\n");
  const lines = [
    `【你是谁】${JSON.stringify(persona, null, 0)}`,
    occasion === "换招"
      ? `【此刻·换招】你新得了更厉害的「${newArt || "新招"}」，旧必杀要换了。上一句是「${previous || ""}」——重拟一句更像你、也更配得上新招的。`
      : occasion === "重写"
        ? `【此刻】上一句写着「${previous || ""}」，你嫌它不像你。重写一句。`
        : "【此刻】这是你第一次亮出真本事，把压箱底的那一句喊出来。",
    "只回那一句宣言。",
  ];
  return { system, prompt: lines.join("\n") };
}

/** 模型输出清洗：取第一句、去引号/前缀/换行，压到 30 字以内 */
export function parseUltimateDraft(raw: string | null | undefined): string {
  if (!raw) return "";
  let s = String(raw).trim();
  const first = s.split(/\r?\n/).map((x) => x.trim()).find(Boolean) || "";
  s = first;
  for (let i = 0; i < 2; i += 1) {
    s = s.replace(/^[^：:]{1,12}[：:]\s*/, "");
    s = s.replace(/^[「『“"'《]+/, "").replace(/[」』”"'》。]+$/, "");
  }
  s = s.replace(/^[-*·\d.\s]+/, "").trim();
  if (s.length > 30) s = s.slice(0, 30);
  return s;
}

/**
 * 换招判定：角色得了更好的必杀 → 要不要换、重拟宣言。
 *  - 手上还没有必杀：换（初始）
 *  - 同一个招：不换
 *  - 新招到了「登堂」及以上，且劲道不低于旧必杀：换
 */
export function shouldSwapUltimate(
  prev: UltimateProfile | undefined,
  next: { name: string; force?: number; mastery?: string },
): boolean {
  if (!next?.name) return false;
  if (!prev?.art) return true;
  if (prev.art === next.name) return false;
  const mastered = /登堂|炉火纯青|大成|化境/.test(String(next.mastery || ""));
  const stronger = (next.force ?? 0) >= (prev.force ?? 0);
  return mastered && stronger;
}

export interface UltimateArtCandidate {
  name: string;
  /** 这一招的实际劲道（走 effectOf 的品级/熟练度/境界折扣） */
  force: number;
  mastery: string;
}

const MASTERED_RE = /登堂|炉火纯青|大成|化境/;

/**
 * 角色本事里「最值得拿来当必杀」的那一门：
 * 只认已到登堂及以上的招（未登堂的不算），劲道最高者胜；平手按先来。
 * 来源两处：powerPanel.arts 的 mastery 文案、study.lessons 的 xp≥need。
 */
export function bestUltimateArt(sheet: Record<string, any> | null | undefined): UltimateArtCandidate | null {
  const s = sheet || {};
  const rows = new Map<string, UltimateArtCandidate>();
  const consider = (rawName: unknown, mastery: string) => {
    const name = String(rawName || "").trim();
    if (!name) return;
    let force = 0;
    try {
      const fx = effectOf(name, s as never);
      // 心法/内功是被动，不拿来当必杀
      if (!fx || fx.passive) return;
      force = Number(fx.force ?? 0) || 0;
    } catch {
      return;
    }
    const prev = rows.get(name);
    if (!prev || force > prev.force) rows.set(name, { name, force, mastery });
  };
  const arts: any[] = Array.isArray(s.powerPanel?.arts) ? s.powerPanel.arts : [];
  for (const a of arts) {
    const mastery = String(a?.mastery || a?.stage || "");
    if (!MASTERED_RE.test(mastery)) continue;
    consider(a?.name, mastery);
  }
  for (const l of lessonsOf(s)) {
    if (!l?.name || l.xp < l.need) continue;
    consider(l.name, String(l.stage || "登堂"));
  }
  let best: UltimateArtCandidate | null = null;
  for (const c of rows.values()) if (!best || c.force > best.force) best = c;
  return best;
}

/**
 * 自动换招：读完角色卡就能判断「现在的必杀该不该换、换成哪一门」。
 *   - 没定过必杀但有登堂的招 → 给出该选的那门（prevArt 为空）
 *   - 已定的那门不比最好的差 / 不是同一门 → null（不动）
 *   - 新招登堂且劲道不低于旧必杀 → { art: 新招, prevArt: 旧必杀 }
 * 纯函数：只读角色卡，不写回；写回与重拟由 /api/game/ultimate 负责。
 */
export function nextUltimateSwap(
  sheet: Record<string, any> | null | undefined,
): { art: string; force: number; prevArt?: string } | null {
  const s = sheet || {};
  const best = bestUltimateArt(s);
  if (!best) return null;
  const prof = (s.ultimate && typeof s.ultimate === "object" ? s.ultimate : {}) as UltimateProfile;
  if (prof.signature && prof.art && prof.art===prof.signature.art) return null;
  const prevArt = typeof prof.art === "string" && prof.art.trim() ? prof.art.trim() : undefined;
  if (!prevArt) return { art: best.name, force: best.force };
  if (prevArt === best.name) return null;
  let prevForce = typeof prof.force === "number" && Number.isFinite(prof.force) ? prof.force : undefined;
  if (prevForce === undefined) {
    try {
      prevForce = Number(effectOf(prevArt, s as never)?.force ?? 0) || 0;
    } catch {
      prevForce = 0;
    }
  }
  const should = shouldSwapUltimate({ art: prevArt, force: prevForce }, { name: best.name, force: best.force, mastery: best.mastery });
  return should ? { art: best.name, force: best.force, prevArt } : null;
}
