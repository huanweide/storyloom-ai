import { describe, expect, it } from "vitest";
import { POST } from "./route";

describe("POST /api/parsing/files", () => {
  it("没有文件时返回 400", async () => {
    const form = new FormData();
    form.append("mode", "read");
    const req = new Request("http://localhost/api/parsing/files", {
      method: "POST",
      body: form,
    });
    const res = await POST(req);
    expect(res.status).toBe(400);
    const data = await res.json();
    expect(data.ok).toBe(false);
  });

  it("多文件 mode=parse 返回合并文本与 ParsedBundle", async () => {
    const form = new FormData();
    form.append("mode", "parse");
    form.append(
      "files",
      new File(
        ["沈砚蹲在灰江渡口修船。阿箬跑来告诉他，镇水司的官船三日后靠岸。"],
        "01_开篇.txt",
        { type: "text/plain" },
      ),
    );
    form.append("paths", "同人目录/01_开篇.txt");
    form.append(
      "files",
      new File(
        ["镇水司掌管灰江渡口与水路税银。铁砧巷在渡口以东。"],
        "02_势力.md",
        { type: "text/markdown" },
      ),
    );
    form.append("paths", "同人目录/02_势力.md");

    const req = new Request("http://localhost/api/parsing/files", {
      method: "POST",
      body: form,
    });
    const res = await POST(req);
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.ok).toBe(true);
    expect(data.mode).toBe("parse");
    expect(data.files).toHaveLength(2);
    expect(data.combinedText).toContain("01_开篇.txt");
    expect(data.combinedText).toContain("02_势力.md");
    expect(data.bundle).toBeTruthy();
    expect(Array.isArray(data.bundle.characters)).toBe(true);
    expect(Array.isArray(data.bundle.loreEntries)).toBe(true);
  });
});
