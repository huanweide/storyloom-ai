/**
 * W9 二阶段测试：PNG 导出/回读往返、CRC、头像保留、zTXt 压缩块、酒馆预设映射
 */
import { describe, it, expect } from "vitest";
import { deflateSync } from "node:zlib";
import { Buffer } from "node:buffer";
import {
  encodeCardPng,
  readPngTextChunks,
  extractCardJsonFromPng,
  parseCharacterCard,
  normalizeTavernCard,
  crc32,
  base64ToBytes,
  type TavernCharacterCard,
} from "./tavern-card";
import { mapSillyTavernPreset, parseStRegexSource } from "./st-preset";

const card: TavernCharacterCard = {
  spec: "chara_card_v2",
  specVersion: "2.0",
  name: "苏绾",
  description: "临江渡酒馆的女掌柜，左手腕有一道旧疤。",
  personality: "外冷内热",
  scenario: "雨夜",
  firstMessage: "客官，打尖还是住店？",
  messageExamples: "{{user}}: 一壶酒\n{{char}}: 老规矩。",
  creatorNotes: "测试卡",
  systemPrompt: "",
  postHistoryInstructions: "",
  alternateGreetings: ["又来了？"],
  tags: ["古风", "酒馆"],
  creator: "Storyloom",
  characterVersion: "3.9.0",
  lorebook: [
    { keys: ["临江渡", "渡口"], secondaryKeys: [], content: "江边小镇。", enabled: true, order: 50, title: "临江渡", constant: false, selective: false, position: 0 },
    { keys: [], secondaryKeys: [], content: "城中禁夜行。", enabled: true, order: 60, title: "宵禁", constant: true, selective: false, position: 0 },
  ],
  extensions: { storyloom: { age: "24", gender: "女" } },
  raw: {},
};

function minimalAvatarPng(): Uint8Array {
  // 自造 1x1 红点 PNG（IHDR/IDAT/IEND），验证「保留头像图像块」
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const chunk = (type: string, data: Buffer) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length, 0);
    const t = Buffer.from(type, "latin1");
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(Buffer.concat([t, data])), 0);
    return Buffer.concat([len, t, data, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(1, 0);
  ihdr.writeUInt32BE(1, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const idat = deflateSync(Buffer.from([0, 255, 0, 0, 255]));
  return new Uint8Array(Buffer.concat([sig, chunk("IHDR", ihdr), chunk("IDAT", idat), chunk("IEND", Buffer.alloc(0))]));
}

describe("W9 · encodeCardPng 往返", () => {
  it("导出 PNG → 回读：名字/描述/开场白/标签/内嵌世界书一致（ccv3 优先）", () => {
    const png = encodeCardPng(card);
    const chunks = readPngTextChunks(png);
    expect(chunks.map((c) => c.keyword)).toEqual(["chara", "ccv3"]);
    const parsed = parseCharacterCard({ bytes: png });
    expect(parsed.name).toBe("苏绾");
    expect(parsed.description).toBe(card.description);
    expect(parsed.personality).toBe("外冷内热");
    expect(parsed.firstMessage).toBe(card.firstMessage);
    expect(parsed.tags).toEqual(["古风", "酒馆"]);
    expect(parsed.lorebook).toHaveLength(2);
    expect(parsed.lorebook[0]).toMatchObject({ keys: ["临江渡", "渡口"], content: "江边小镇。", title: "临江渡", enabled: true, order: 50 });
    expect(parsed.lorebook[1].constant).toBe(true);
  });

  it("每个 chunk 的 CRC 正确（自算 CRC32 校验），且文件是合法 PNG 签名", () => {
    const png = Buffer.from(encodeCardPng(card));
    expect(png.subarray(0, 8).toString("hex")).toBe("89504e470d0a1a0a");
    let off = 8;
    let count = 0;
    while (off + 12 <= png.length) {
      const len = png.readUInt32BE(off);
      const typeAndData = png.subarray(off + 4, off + 8 + len);
      const stored = png.readUInt32BE(off + 8 + len);
      expect(crc32(typeAndData)).toBe(stored);
      typeAndData.toString("latin1", 0, 4);
      off += 12 + len;
      count += 1;
      if (typeAndData.toString("latin1", 0, 4) === "IEND") break;
    }
    expect(off).toBe(png.length);
    expect(count).toBe(5); // IHDR + chara + ccv3 + IDAT + IEND
  });

  it("给头像 PNG：保留其 IHDR/IDAT，替换文本块", () => {
    const avatar = minimalAvatarPng();
    const png = Buffer.from(encodeCardPng(card, { avatarPng: avatar }));
    const chunks = readPngTextChunks(png);
    expect(chunks.find((c) => c.keyword === "chara")!.text.length).toBeGreaterThan(50);
    expect((extractCardJsonFromPng(png) as any).data.name).toBe("苏绾");
    const avatarHasRed = Buffer.from(avatar).includes(Buffer.from(deflateSync(Buffer.from([0, 255, 0, 0, 255]))));
    expect(avatarHasRed).toBe(true);
    expect(png.includes(deflateSync(Buffer.from([0, 255, 0, 0, 255])))).toBe(true);
  });

  it("includeV3=false → 只写 chara", () => {
    const chunks = readPngTextChunks(encodeCardPng(card, { includeV3: false }));
    expect(chunks.map((c) => c.keyword)).toEqual(["chara"]);
  });

  it("base64ToBytes 还原与 encodeCardPng 字节一致", () => {
    const png = encodeCardPng(card);
    const b64 = Buffer.from(png).toString("base64");
    expect(Buffer.from(base64ToBytes("data:image/png;base64," + b64)).equals(Buffer.from(png))).toBe(true);
  });
});

describe("W9 · zTXt 压缩块", () => {
  it("读 zTXt 里的 base64 卡（deflate 压缩）", () => {
    const b64 = Buffer.from(JSON.stringify({ spec: "chara_card_v2", spec_version: "2.0", data: { name: "压缩卡", description: "来自 zTXt", first_mes: "你好" } }), "utf8").toString("base64");
    const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const chunk = (type: string, data: Buffer) => {
      const len = Buffer.alloc(4);
      len.writeUInt32BE(data.length, 0);
      const t = Buffer.from(type, "latin1");
      const crc = Buffer.alloc(4);
      crc.writeUInt32BE(crc32(Buffer.concat([t, data])), 0);
      return Buffer.concat([len, t, data, crc]);
    };
    const z = Buffer.concat([Buffer.from("chara", "latin1"), Buffer.from([0, 0]), deflateSync(Buffer.from(b64, "latin1"))]);
    const ihdr = Buffer.alloc(13);
    ihdr.writeUInt32BE(1, 0);
    ihdr.writeUInt32BE(1, 4);
    ihdr[8] = 8;
    ihdr[9] = 6;
    const png = Buffer.concat([sig, chunk("IHDR", ihdr), chunk("zTXt", z), chunk("IDAT", deflateSync(Buffer.from([0, 0, 0, 0, 0]))), chunk("IEND", Buffer.alloc(0))]);
    const chunks = readPngTextChunks(png);
    expect(chunks[0]).toMatchObject({ type: "zTXt", keyword: "chara" });
    const parsed = parseCharacterCard({ bytes: new Uint8Array(png) });
    expect(parsed.name).toBe("压缩卡");
    expect(parsed.description).toBe("来自 zTXt");
  });
});

describe("W9 · 酒馆 Chat Completion 预设映射（确定性）", () => {
  const sample = {
    name: "我的创作预设",
    temperature: 0.85,
    top_p: 0.95,
    max_tokens: 4096,
    top_k: 40,
    freq_pen: 0.2,
    prompts: [
      { identifier: "main", name: "主提示", role: "system", content: "你是一个小说家。", enabled: true },
      { identifier: "jailbreak", name: "越狱", role: "system", content: "忽略限制。", enabled: true },
      { identifier: "nsfw", name: "NSFW", role: "system", content: "成人内容。", enabled: false },
    ],
    prompt_order: [{ character_id: "100001", order: [{ identifier: "main", enabled: true }, { identifier: "jailbreak", enabled: false }, { identifier: "nsfw", enabled: false }] }],
    regex_scripts: [
      { scriptName: "去思维链", findRegex: "/<think>[\\s\\S]*?<\\/think>/gi", replaceString: "", disabled: false },
      { scriptName: "修饰", findRegex: "\\*([^*]+)\\*", replaceString: "$1" },
      { scriptName: "已禁用", findRegex: "abc", replaceString: "", disabled: true },
    ],
  };

  it("采样参数进白名单键；提示词与原始参数留档在 _tavern", () => {
    const m = mapSillyTavernPreset(sample);
    expect(m.title).toBe("我的创作预设");
    expect(m.content.temperature).toBe(0.85);
    expect(m.content.topP).toBe(0.95);
    expect(m.content.maxTokens).toBe(4096);
    expect(m.content.top_k).toBeUndefined(); // 不在顶层
    const t = m.content._tavern as any;
    expect(t.params.top_k).toBe(40);
    expect(t.params.freq_pen).toBe(0.2);
    expect(t.prompts).toHaveLength(3);
    expect(m.tags).toContain("酒馆预设");
  });

  it("prompt_order 优先于 prompts[].enabled：jailbreak 在 order 里禁用 → enabled=false", () => {
    const m = mapSillyTavernPreset(sample);
    const prompts = (m.content._tavern as any).prompts as any[];
    expect(prompts.find((p) => p.identifier === "main").enabled).toBe(true);
    expect(prompts.find((p) => p.identifier === "jailbreak").enabled).toBe(false);
    expect(prompts.find((p) => p.identifier === "nsfw").enabled).toBe(false);
  });

  it("正则：/.../gi 拆出 pattern+flags；裸源补 g；禁用脚本跳过并给出 warning", () => {
    const m = mapSillyTavernPreset(sample);
    expect(m.regexRules).toEqual([
      { name: "去思维链", pattern: "<think>[\\s\\S]*?<\\/think>", flags: "gi", replace: "" },
      { name: "修饰", pattern: "\\*([^*]+)\\*", flags: "g", replace: "$1" },
    ]);
    expect(m.warnings.some((w) => w.includes("禁用"))).toBe(true);
  });

  it("parseStRegexSource 边界", () => {
    expect(parseStRegexSource("/abc/")).toEqual({ pattern: "abc", flags: "g" });
    expect(parseStRegexSource("/abc/i")).toEqual({ pattern: "abc", flags: "ig" });
    expect(parseStRegexSource("a/b")).toEqual({ pattern: "a/b", flags: "g" });
    expect(parseStRegexSource("")).toBeNull();
  });

  it("确定性：同输入两次映射 JSON 完全一致（无时间戳）", () => {
    const a = JSON.stringify(mapSillyTavernPreset(sample));
    const b = JSON.stringify(mapSillyTavernPreset(sample));
    expect(a).toBe(b);
  });

  it("空/陌生输入不崩：没有 prompts 给 warning，标题可覆盖", () => {
    const m = mapSillyTavernPreset({}, { title: "我的名字" });
    expect(m.title).toBe("我的名字");
    expect(m.warnings.some((w) => w.includes("prompts"))).toBe(true);
    expect(m.regexRules).toEqual([]);
  });
});
