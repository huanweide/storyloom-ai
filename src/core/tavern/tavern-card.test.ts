/**
 * 酒馆角色卡 / 世界书兼容解析测试（2026-12-19）
 * 参考 ReNovel-AI 的 tavern_parser：PNG tEXt 里 chara/ccv3 → base64 → JSON；
 * JSON 则 V1 顶层 / V2V3 的 data 拆层。
 */
import { describe, it, expect } from "vitest";
import { Buffer } from "node:buffer";
import {
  readPngTextChunks,
  extractCardJsonFromPng,
  normalizeTavernCard,
  parseLorebookEntries,
  parseWorldInfoJson,
  parseCharacterCard,
  base64ToBytes,
  toCharacterDraft,
  toLorebookDrafts,
  mapPositionToDepth,
} from "./tavern-card";

function pngChunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const crc = Buffer.alloc(4); // 解析器不校验 CRC
  return Buffer.concat([len, Buffer.from(type, "latin1"), data, crc]);
}

function buildPng(texts: Array<{ keyword: string; text: string; itxt?: boolean }>): Uint8Array {
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const chunks = texts.map(({ keyword, text, itxt }) => {
    if (itxt) {
      // keyword\0 flag(0) method(0) lang\0 translated\0 text(utf8)
      const data = Buffer.concat([
        Buffer.from(keyword, "latin1"), Buffer.from([0, 0, 0, 0, 0]), Buffer.from(text, "utf8"),
      ]);
      return pngChunk("iTXt", data);
    }
    return pngChunk("tEXt", Buffer.from(`${keyword}\0${text}`, "latin1"));
  });
  return new Uint8Array(Buffer.concat([sig, ...chunks, pngChunk("IEND", Buffer.alloc(0))]));
}

const CARD_V2 = {
  spec: "chara_card_v2",
  spec_version: "2.0",
  data: {
    name: "赛博侦探",
    description: "生活在 2077 年的疲惫私家侦探。",
    personality: "冷漠，句子很短，烟不离手",
    scenario: "雨夜的霓虹街道",
    first_mes: "又是雨夜。",
    mes_example: "<START> {{char}}: 别说话。",
    creator_notes: "作者注",
    system_prompt: "保持冷硬派语气",
    post_history_instructions: "不要替用户说话",
    alternate_greetings: ["开场白二", "开场白三"],
    tags: ["赛博朋克", "侦探"],
    creator: "tester",
    character_version: "1.2",
    extensions: { talkativeness: 0.5 },
    character_book: {
      entries: [
        {
          keys: ["雨夜", "霓虹"],
          secondary_keys: ["2077"],
          content: "霓虹街永远在下雨。",
          enabled: true,
          insertion_order: 80,
          comment: "霓虹街设定",
          constant: false,
          selective: true,
          extensions: { position: 4, depth: 2, case_sensitive: true },
        },
        {
          keys: [],
          content: "这个世界没有晴天。",
          constant: true,
          enabled: true,
          insertion_order: 300,
          name: "世界基调",
          extensions: { position: 2 },
        },
        {
          keys: ["废弃"],
          content: "一条被禁用的设定",
          enabled: false,
        },
      ],
    },
  },
};

describe("PNG 元数据读取", () => {
  it("读 tEXt 的 chara 块并解出 V2 卡", () => {
    const png = buildPng([{ keyword: "chara", text: Buffer.from(JSON.stringify(CARD_V2), "utf8").toString("base64") }]);
    const chunks = readPngTextChunks(png);
    expect(chunks.map((c) => c.keyword)).toEqual(["chara"]);
    const json = extractCardJsonFromPng(png);
    expect((json as any).data.name).toBe("赛博侦探");
  });

  it("同时有 chara 与 ccv3 时优先 ccv3（V3）", () => {
    const v3 = { spec: "chara_card_v3", spec_version: "3.0", data: { name: "V3 角色", description: "来自V3" } };
    const png = buildPng([
      { keyword: "chara", text: Buffer.from(JSON.stringify(CARD_V2), "utf8").toString("base64") },
      { keyword: "ccv3", text: Buffer.from(JSON.stringify(v3), "utf8").toString("base64") },
    ]);
    const card = parseCharacterCard({ bytes: png });
    expect(card.name).toBe("V3 角色");
    expect(card.spec).toBe("chara_card_v3");
  });

  it("支持 iTXt（未压缩 utf8）", () => {
    const png = buildPng([{ keyword: "chara", text: JSON.stringify({ name: "iTXt 角色" }), itxt: true }]);
    const card = parseCharacterCard({ bytes: png });
    expect(card.name).toBe("iTXt 角色");
  });

  it("没有元数据的 PNG 抛出可读错误", () => {
    const png = buildPng([]);
    expect(() => extractCardJsonFromPng(png)).toThrow(/没有酒馆角色卡元数据/);
  });

  it("非 PNG 字节按 JSON 解；data URL 前缀的 base64 能还原字节", () => {
    const b64 = Buffer.from(JSON.stringify({ name: "纯JSON角色" }), "utf8").toString("base64");
    const bytes = base64ToBytes(`data:image/png;base64,${b64}`);
    const card = parseCharacterCard({ bytes });
    expect(card.name).toBe("纯JSON角色");
  });
});

describe("JSON 卡（V1 / V2 / V3）", () => {
  it("V2 字段完整归一", () => {
    const card = normalizeTavernCard(CARD_V2);
    expect(card.name).toBe("赛博侦探");
    expect(card.description).toBe("生活在 2077 年的疲惫私家侦探。");
    expect(card.firstMessage).toBe("又是雨夜。");
    expect(card.alternateGreetings).toHaveLength(2);
    expect(card.tags).toEqual(["赛博朋克", "侦探"]);
    expect(card.extensions.talkativeness).toBe(0.5);
    expect(card.lorebook).toHaveLength(3);
  });

  it("V1 顶层字段直接认", () => {
    const card = normalizeTavernCard({ name: "老派角色", description: "顶层 V1", first_mes: "你好", tags: "a, b，c" });
    expect(card.spec).toBe("v1");
    expect(card.name).toBe("老派角色");
    expect(card.firstMessage).toBe("你好");
    expect(card.tags).toEqual(["a", "b", "c"]);
  });

  it("personality 是数组时拼接", () => {
    const card = normalizeTavernCard({ name: "X", personality: ["冷", "傲"] });
    expect(card.personality).toBe("冷\n傲");
  });
});

describe("世界书解析", () => {
  it("character_book.entries 数组：keys/secondary/enabled/order/constant/extensions", () => {
    const card = normalizeTavernCard(CARD_V2);
    const e0 = card.lorebook[0];
    expect(e0.keys).toEqual(["雨夜", "霓虹"]);
    expect(e0.secondaryKeys).toEqual(["2077"]);
    expect(e0.order).toBe(80);
    expect(e0.position).toBe(4);
    expect(e0.depth).toBe(2);
    expect(e0.caseSensitive).toBe(true);
    expect(e0.selective).toBe(true);
    expect(card.lorebook[1].constant).toBe(true);
    expect(card.lorebook[2].enabled).toBe(false);
  });

  it("独立 World Info JSON（entries 是对象映射，key/keysecondary/disable）", () => {
    const wi = {
      entries: {
        "0": { uid: 0, key: ["王城", "帝都"], keysecondary: ["皇族"], content: "王城设定", order: 120, disable: true, position: 1, comment: "王城" },
        "1": { key: ["魔法"], content: "魔法体系说明", order: 30, disable: false, constant: true },
      },
    };
    const list = parseWorldInfoJson(wi);
    expect(list).toHaveLength(2);
    expect(list[0].keys).toEqual(["王城", "帝都"]);
    expect(list[0].secondaryKeys).toEqual(["皇族"]);
    expect(list[0].order).toBe(120);
    expect(list[0].enabled).toBe(false);
    expect(list[0].title).toBe("王城");
    expect(list[1].constant).toBe(true);
  });

  it("position → 我们的 depth 映射", () => {
    const mk = (o: Record<string, unknown>) => parseLorebookEntries([{ keys: ["k"], content: "c", ...o }])[0];
    expect(mapPositionToDepth(mk({ constant: true }))).toBe(2);
    expect(mapPositionToDepth(mk({ position: 2 }))).toBe(2);
    expect(mapPositionToDepth(mk({ position: 4, depth: 1, extensions: { position: 4, depth: 1 } }))).toBe(1);
    expect(mapPositionToDepth(mk({ position: 0 }))).toBe(3);
    expect(mapPositionToDepth(mk({}))).toBe(3);
  });
});

describe("落成我们项目的角色卡与世界书草稿", () => {
  it("toCharacterDraft：背景包含描述/场景/作者注/示例，tags 带「酒馆卡」", () => {
    const draft = toCharacterDraft(normalizeTavernCard(CARD_V2));
    expect(draft.name).toBe("赛博侦探");
    expect(draft.background).toContain("疲惫私家侦探");
    expect(draft.background).toContain("【场景】雨夜的霓虹街道");
    expect(draft.background).toContain("【作者注】作者注");
    expect(draft.background).toContain("【对话示例】");
    expect(draft.personality).toEqual(["冷漠，句子很短，烟不离手"]);
    expect(draft.tags).toContain("酒馆卡");
    expect(draft.tags).toContain("赛博朋克");
    expect(draft.dialogueStyle.firstMessage).toBe("又是雨夜。");
  });

  it("toLorebookDrafts：顺序钳到 0..100，深度映射，保留 enabled", () => {
    const drafts = toLorebookDrafts(normalizeTavernCard(CARD_V2));
    expect(drafts).toHaveLength(3);
    expect(drafts[0].title).toBe("霓虹街设定");
    expect(drafts[0].insertionOrder).toBe(80);
    expect(drafts[0].depth).toBe(2); // position 4 + depth 2
    expect(drafts[1].insertionOrder).toBe(100); // 300 钳到 100
    expect(drafts[1].depth).toBe(2); // constant
    expect(drafts[1].title).toBe("世界基调");
    expect(drafts[2].enabled).toBe(false);
  });
});