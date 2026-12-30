/**
 * export-tavern.ts —— 把我们的 CharacterCard + 世界书条目还原成酒馆角色卡（双向兼容，W9）
 */
import type { TavernCharacterCard, TavernLoreEntry } from "./tavern-card";

export interface StoryloomCharacterRowLike {
  name: string;
  background?: string | null;
  quickImportContent?: string | null;
  personality?: unknown;
  dialogueStyle?: unknown;
  tags?: unknown;
  age?: string | null;
  gender?: string | null;
  appearance?: unknown;
  currentStatus?: string | null;
}

export interface StoryloomLoreEntryRowLike {
  title: string;
  keys: unknown;
  content: string;
  enabled?: boolean | null;
  insertionOrder?: number | null;
  depth?: number | null;
}

function obj(v: unknown): Record<string, unknown> {
  return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
}

function strings(v: unknown): string[] {
  if (Array.isArray(v)) return v.map((x) => (typeof x === "string" ? x : String(x ?? ""))).filter(Boolean);
  if (typeof v === "string" && v.trim()) return [v.trim()];
  return [];
}

/** 把我们的角色写入形状还原为 TavernCharacterCard（供 encodeCardPng / 导出 JSON 用） */
export function storyloomToTavernCard(
  char: StoryloomCharacterRowLike,
  lorebookEntries: StoryloomLoreEntryRowLike[] = [],
  opts?: { creator?: string; characterVersion?: string },
): TavernCharacterCard {
  const dialogueStyle = obj(char.dialogueStyle);
  const firstMessage = typeof dialogueStyle.firstMessage === "string" ? dialogueStyle.firstMessage : "";
  const personalityArr = strings(char.personality);
  // personality 也可能是结构化对象（dominant/drive/...）：序列化留档
  let personality = personalityArr.join("\n");
  if (!personality && char.personality && typeof char.personality === "object" && !Array.isArray(char.personality)) {
    personality = JSON.stringify(char.personality);
  }

  const lorebook: TavernLoreEntry[] = lorebookEntries.map((e) => {
    const depth = typeof e.depth === "number" ? e.depth : 3;
    return {
      keys: strings(e.keys),
      secondaryKeys: [],
      content: e.content || "",
      enabled: e.enabled !== false,
      order: Math.max(0, Math.min(200, typeof e.insertionOrder === "number" ? e.insertionOrder : 50)),
      title: e.title || "",
      constant: depth <= 2,
      selective: false,
      position: depth <= 2 ? 0 : depth === 4 ? 4 : 0,
      ...(depth === 4 ? { depth: 4 } : {}),
    };
  });

  const description = [char.background || "", char.quickImportContent || ""].filter(Boolean).join("\n\n");

  return {
    spec: "chara_card_v2",
    specVersion: "2.0",
    name: char.name || "未命名角色",
    description,
    personality,
    scenario: "",
    firstMessage,
    messageExamples: "",
    creatorNotes: char.currentStatus === "dead" ? "（角色已死亡）" : "",
    systemPrompt: "",
    postHistoryInstructions: "",
    alternateGreetings: [],
    tags: strings(char.tags),
    creator: opts?.creator || "Storyloom",
    characterVersion: opts?.characterVersion || "3.9.0",
    lorebook,
    extensions: { storyloom: { age: char.age ?? "", gender: char.gender ?? "", appearance: obj(char.appearance) } },
    raw: {},
  };
}
