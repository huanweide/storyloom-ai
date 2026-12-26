import { describe, expect, it } from "vitest";
import { ingestFiles, MAX_SINGLE_FILE_BYTES, sortIncomingFiles } from "./file-ingest";

const utf8 = (s: string) => new TextEncoder().encode(s);

describe("file-ingest 统一文件与文件夹导入层", () => {
  it("按相对路径自然排序（2 排在 10 前）", () => {
    const out = sortIncomingFiles([
      { name: "10_尾.md", relativePath: "设定集/10_尾.md" },
      { name: "2_人物.md", relativePath: "设定集/2_人物.md" },
      { name: "1_世界.md", relativePath: "设定集/1_世界.md" },
    ]);
    expect(out.map((f) => f.name)).toEqual(["1_世界.md", "2_人物.md", "10_尾.md"]);
  });

  it("多文件合并保留文件来源标题，并跳过忽略目录/不支持格式/空文件", async () => {
    const res = await ingestFiles([
      {
        name: "2_人物.md",
        relativePath: "世界/2_人物.md",
        bytes: utf8("林舟在雨夜城送餐。"),
        size: 32,
      },
      {
        name: "1_世界.txt",
        relativePath: "世界/1_世界.txt",
        bytes: utf8("雨夜城是永夜之地。"),
        size: 32,
      },
      {
        name: "cover.png",
        relativePath: "世界/cover.png",
        bytes: new Uint8Array([1, 2, 3]),
        size: 3,
      },
      {
        name: "ignore.txt",
        relativePath: "世界/node_modules/ignore.txt",
        bytes: utf8("不应该读入"),
        size: 16,
      },
      {
        name: "empty.md",
        relativePath: "世界/empty.md",
        bytes: utf8("   \n  "),
        size: 5,
      },
      {
        name: "huge.txt",
        relativePath: "世界/huge.txt",
        bytes: new Uint8Array([65]),
        size: MAX_SINGLE_FILE_BYTES + 1,
      },
    ]);

    expect(res.files.map((f) => f.relativePath)).toEqual([
      "世界/1_世界.txt",
      "世界/2_人物.md",
    ]);
    expect(res.combinedText).toContain("【文件：世界/1_世界.txt】");
    expect(res.combinedText).toContain("【文件：世界/2_人物.md】");
    expect(res.combinedText.indexOf("1_世界.txt")).toBeLessThan(
      res.combinedText.indexOf("2_人物.md"),
    );
    expect(res.singleJsonText).toBeNull();
    expect(res.skipped).toHaveLength(4);
  });

  it("单个 JSON 文件时透出 singleJsonText 供探讨快照识别", async () => {
    const json = JSON.stringify({ kind: "novel-smith-explore", version: 1 });
    const res = await ingestFiles([
      { name: "snap.json", bytes: utf8(json), size: json.length },
    ]);
    expect(res.files).toHaveLength(1);
    expect(res.files[0]?.format).toBe("json");
    expect(res.singleJsonText).toBe(json);
  });

  it("带 UTF-8 BOM 的文本正常解码无残留 FEFF", async () => {
    const body = utf8("雨夜城铁律：不得夜行。");
    const withBom = new Uint8Array([0xef, 0xbb, 0xbf, ...body]);
    const res = await ingestFiles([
      { name: "rules.txt", bytes: withBom, size: withBom.byteLength },
    ]);
    expect(res.combinedText).toBe("雨夜城铁律：不得夜行。");
    expect(res.combinedText.charCodeAt(0)).not.toBe(0xfeff);
  });
});
