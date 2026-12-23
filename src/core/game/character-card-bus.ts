/**
 * 角色卡总线（v3.68.0）
 *
 * 全系统只有一张角色卡：saga 页面上的外部 CharacterSheetPanel。
 * 任何互动界面（任务区、内嵌动词面板、当面互动……）都不再自造一张卡；
 * 只发一个「请看这个人的角色卡」事件，由页面统一收起挡路的弹层并打开既有角色卡。
 *
 * 这样名字/头像索引与角色卡本体解耦：索引只负责找人，角色卡只负责展示与编辑。
 */
export const OPEN_CHARACTER_CARD_EVENT = "storyloom:open-character-card";

export interface CharacterCardRequestDetail {
  name: string;
  /** 可选：数据库里暂时没有这个人的卡时，用这份档案先展示（绝不回退到别人的卡）。 */
  sheet?: Record<string, unknown> | null;
}

export function requestCharacterCard(name: string, sheet?: Record<string, unknown> | null): void {
  const nm = String(name || "").trim();
  if (!nm || typeof window === "undefined") return;
  window.dispatchEvent(
    new CustomEvent<CharacterCardRequestDetail>(OPEN_CHARACTER_CARD_EVENT, {
      detail: { name: nm, sheet: sheet && typeof sheet === "object" ? sheet : null },
    }),
  );
}
