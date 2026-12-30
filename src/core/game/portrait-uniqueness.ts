/**
 * portrait-uniqueness.ts —— 全局立绘唯一占用防撞锁（包 1 · 全局底座）
 *
 * 规则：
 *   - 除角色卡明确标记 twinOf（双胞胎）外，严禁两名不同 NPC 复用同一张非剪影人脸立绘；
 *   - 剪影（/portraits/silhouettes/*.svg）属于通用兜底，不触发防撞冲突；
 *   - 分配发生冲突时，自动改用未占用的同分类同性别候补图，或对应年龄×性别古风剪影。
 */

import { normalizeGender } from "./character-gender";
import { isSilhouettePortrait, silhouetteForCharacter } from "./appearance-profile";
import { PORTRAIT_LIBRARY, fixedPortraitOf, type PortraitCategory } from "./portrait-library";

export interface PortraitLockSheet {
  name?: string;
  gender?: unknown;
  age?: unknown;
  portrait?: unknown;
  twinOf?: unknown;
  category?: PortraitCategory;
}

export interface PortraitConflict {
  name: string;
  requested: string;
  takenBy: string;
  assigned: string;
}

export interface UniquePortraitResult {
  portrait: string;
  reassigned: boolean;
  takenBy?: string;
}

function isTwinLink(name: string, owner: string, sheet: PortraitLockSheet | null | undefined, ownerSheet?: PortraitLockSheet | null): boolean {
  const aTwin = typeof sheet?.twinOf === "string" ? sheet.twinOf.trim() : "";
  const bTwin = typeof ownerSheet?.twinOf === "string" ? ownerSheet.twinOf.trim() : "";
  return (!!aTwin && aTwin === owner) || (!!bTwin && bTwin === name);
}

/** 挑选一张尚未被占用的候补立绘（优先同分类、同性别） */
export function pickUnusedSparePortrait(
  sheet: PortraitLockSheet | null | undefined,
  usedBy: ReadonlyMap<string, string>,
  category: PortraitCategory = "ancient",
): string {
  const g = normalizeGender(sheet?.gender);
  const wantGender: "男" | "女" = g === "女" ? "女" : "男";
  const spares = PORTRAIT_LIBRARY.filter(
    (entry) => entry.npc === null && entry.category === category && entry.gender === wantGender && !usedBy.has(entry.src),
  );
  if (spares.length > 0) return spares[0].src;
  const anyGender = PORTRAIT_LIBRARY.filter(
    (entry) => entry.npc === null && entry.category === category && !usedBy.has(entry.src),
  );
  return anyGender[0]?.src || "";
}

/** 为单个 NPC 解析唯一可用的立绘，同时写入 usedBy 占用表 */
export function resolveUniquePortrait(
  name: string,
  sheet: PortraitLockSheet | null | undefined,
  usedBy: Map<string, string>,
  options?: { allowSpares?: boolean; category?: PortraitCategory; allSheets?: Record<string, PortraitLockSheet> },
): UniquePortraitResult {
  const allowSpares = options?.allowSpares !== false;
  const category = sheet?.category || options?.category || "ancient";
  const fixed = fixedPortraitOf(name);
  const raw = fixed || (typeof sheet?.portrait === "string" ? sheet.portrait.trim() : "");
  const fallbackSilhouette = silhouetteForCharacter({ gender: sheet?.gender, age: sheet?.age });

  // 没有专属非剪影立绘：直接分配对应年龄×性别剪影（不占位，不撞脸）
  if (!raw || isSilhouettePortrait(raw)) {
    return { portrait: raw || fallbackSilhouette, reassigned: false };
  }

  const owner = usedBy.get(raw);
  if (!owner || owner === name) {
    usedBy.set(raw, name);
    return { portrait: raw, reassigned: false };
  }

  // 双胞胎允许共用同一张脸
  const ownerSheet = options?.allSheets?.[owner];
  if (isTwinLink(name, owner, sheet, ownerSheet)) {
    return { portrait: raw, reassigned: false };
  }

  // 冲突：优先候补未占用图，否则退回年龄×性别古风剪影
  if (allowSpares) {
    const spare = pickUnusedSparePortrait(sheet, usedBy, category);
    if (spare) {
      usedBy.set(spare, name);
      return { portrait: spare, reassigned: true, takenBy: owner };
    }
  }
  return { portrait: fallbackSilhouette, reassigned: true, takenBy: owner };
}

/** 对整份角色名册执行一次全局唯一防撞分配 */
export function assignUniquePortraits(
  sheets: Record<string, PortraitLockSheet>,
  options?: { allowSpares?: boolean; category?: PortraitCategory },
): { portraits: Record<string, string>; conflicts: PortraitConflict[] } {
  const usedBy = new Map<string, string>();
  const portraits: Record<string, string> = {};
  const conflicts: PortraitConflict[] = [];

  for (const [name, sheet] of Object.entries(sheets)) {
    const res = resolveUniquePortrait(name, sheet, usedBy, {
      ...options,
      allSheets: sheets,
    });
    portraits[name] = res.portrait;
    if (res.reassigned && res.takenBy) {
      const requested = fixedPortraitOf(name) || String(sheet?.portrait || "");
      conflicts.push({ name, requested, takenBy: res.takenBy, assigned: res.portrait });
    }
  }
  return { portraits, conflicts };
}
