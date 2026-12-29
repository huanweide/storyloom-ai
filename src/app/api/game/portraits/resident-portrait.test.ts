import { describe, expect, it, vi } from "vitest";
import { residentPortraitUrl } from "@/core/game/portrait-library";
import { drawResidentPortrait } from "@/core/game/resident-portrait";
import { GET } from "@/app/api/game/portraits/[key]/route";
import { GET as avatarGET } from "@/app/api/game/saga/[sagaId]/characters/avatar/route";

const mock = vi.hoisted(() => ({
  read: vi.fn(),
  lookup: vi.fn(),
}));
vi.mock("fs/promises", async importOriginal => ({
  ...await importOriginal<typeof import("fs/promises")>(),
  readFile: mock.read,
}));
vi.mock("@/lib/prisma", () => ({ prisma: { gameSaga: { findUnique: mock.lookup } } }));

const key = (url: string) => url.split("/").at(-1)!;
const render = (url: string) => drawResidentPortrait(key(url));
const portrait = (url: string) => GET(new Request("http://localhost/test"), { params: Promise.resolve({ key: key(url) }) });
const avatar = (name: string, sagaId = "test-saga") => avatarGET(
  new Request("http://localhost/test?name=" + encodeURIComponent(name)),
  { params: Promise.resolve({ sagaId }) },
);

describe("未定妆人物的本地画像", () => {
  it("尊重原有固定、夜话、市民和已登记的站内肖像", () => {
    expect(residentPortraitUrl("陆青砚", {})).toBe("/portraits/ancient/spare-blacksmith.webp");
    expect(residentPortraitUrl("锦娘", { isTownNpc: true })).toBe("/weaver/ward/city/female-4.webp");
    expect(residentPortraitUrl("时雨", { origin: "town-night", portrait: "/weaver/ward/night/portrait-zhi.webp" })).toBe("/weaver/ward/night/portrait-zhi.webp");
    expect(residentPortraitUrl("桑秀", { origin: "town-resident", portrait: "/weaver/ward/city/female-2.webp" })).toBe("/weaver/ward/city/female-2.webp");
    expect(residentPortraitUrl("江绍", { portrait: "/portraits/ancient/spare-emperor.webp" })).toBe("/portraits/ancient/spare-emperor.webp");
    expect(residentPortraitUrl("", {})).toBe("");
    expect(residentPortraitUrl(undefined, null)).toBe("");
  });

  it("地点、顺序、姓名变动不改身份，年龄和行当能改变画像", () => {
    const a = { streetId: "旅981", gender: "female", age: "24岁", role: "绣娘", townVenue: "cloth" };
    const url = residentPortraitUrl("沈湘", a);
    const b = { ...a, gender: "女", age: 24, townVenue: "inn" };
    expect(residentPortraitUrl("沈湘儿", b)).toBe(url);
    expect(render(url)).toContain("<svg");
    for (const diff of [{ age: 8 }, { age: 64 }, { gender: "男" }, { streetId: "旅983" }, { role: "铁匠" }]) {
      expect(render(residentPortraitUrl("沈湘", { ...a, ...diff }))).not.toBe(render(url));
    }
  });

  it("连续 256 个同业人物形象各自独立，存档往返后保持一致", () => {
    const pictures = new Set<string>();
    for (let i = 0; i < 256; i++) {
      const name = "青衣客" + i;
      const sheet = { gender: "男", age: 29, role: "剑客" };
      const src = residentPortraitUrl(name, sheet);
      expect(src).toBe(residentPortraitUrl(name, JSON.parse(JSON.stringify(sheet))));
      const svg = render(src);
      expect(svg).toBeTruthy();
      expect(svg).not.toMatch(/undefined|NaN|Infinity|javascript:|<script|foreignObject/i);
      pictures.add(svg!);
    }
    expect(pictures.size).toBe(256);
  });

  it("各年龄和服饰的图形路径都能完整解析，连续坐标不会挤成一个数字", () => {
    const arity: Record<string, number> = { M: 2, L: 2, H: 1, V: 1, Q: 4, C: 6 };
    for (let age = 0; age <= 4; age++) for (let job = 0; job <= 5; job++) {
      const svg = drawResidentPortrait(`v1-2${age}${job}-0000000${job}`)!;
      for (const [, path] of svg.matchAll(/ d="([^"]+)"/g)) {
        for (const [, op, args] of path.matchAll(/([MLHVQC])([^A-Za-z]*)/gi)) {
          const numbers = args.match(/-?\d+(?:\.\d+)?/g) || [];
          if (!numbers.length || numbers.length % arity[op.toUpperCase()] !== 0) throw Error(path);
        }
      }
    }
  });

  it("图址不带姓名、远端文件或任意文本，不接收非法绘图参数", async () => {
    const bad = '沈昭<text onclick="bad">';
    const url = residentPortraitUrl(bad, { portrait: "https://example.invalid/a.png" });
    expect(url).toMatch(/^\/api\/game\/portraits\/[a-z0-9-]+$/);
    expect(render(url)).not.toMatch(/沈昭|<text|onclick|example\.invalid/);
    for (const badKey of ["__proto__", "v1-zzz-xxxx", "v1-123-0000000<", "v1-111-00000000.svg"]) {
      expect(drawResidentPortrait(badKey)).toBeNull();
      expect((await portrait(badKey)).status).toBe(404);
    }
    const res = await portrait(url);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("image/svg+xml");
    expect(res.headers.get("content-security-policy")).toContain("sandbox");
    expect(res.headers.get("cache-control")).toContain("immutable");
    expect(await res.text()).toBe(render(url));
  });

  it("人物头像接口先找玩家图，再查专属图，最后按档案生成，空档案仍 404", async () => {
    const tailor = { gender: "女", age: 40, role: "裁缝" };
    mock.lookup.mockResolvedValue({ characterSheets: { 陆青砚: { avatarVersion: 3 }, 江棠: tailor } });
    mock.read.mockRejectedValue(new Error("不存在")).mockResolvedValueOnce(Buffer.from("玩家图"));
    const custom = await avatar("陆青砚");
    expect(custom.headers.get("Content-Type")).toBe("image/png");
    expect(await custom.text()).toBe("玩家图");
    mock.read.mockImplementation(async (path: string) => {
      if (path.endsWith("spare-blacksmith.webp")) return Buffer.from("专属图");
      throw Error("不存在");
    });
    const fixed = await avatar("陆青砚");
    expect(fixed.headers.get("X-Avatar-Source")).toBe("portrait-library");
    expect(await fixed.text()).toBe("专属图");
    const drawn = await avatar("江棠");
    expect(drawn.headers.get("X-Avatar-Source")).toBe("resident-portrait");
    expect(drawn.headers.get("cache-control")).toContain("no-cache");
    expect(await drawn.text()).toBe(render(residentPortraitUrl("江棠", tailor)));
    expect((await avatar("未入档")).status).toBe(404);
    expect((await avatar("toString")).status).toBe(404);
    expect((await avatar("江棠", "..")).status).toBe(400);
  });
});
