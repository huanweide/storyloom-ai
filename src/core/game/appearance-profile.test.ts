import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import {
  ageBracketOf,
  extractLookFromSheet,
  formatLookForImagePrompt,
  formatLookForSelfPrompt,
  isSilhouettePortrait,
  silhouetteForCharacter,
} from "./appearance-profile";
import {
  FIXED_NPC_APPEARANCES,
  applyFixedAppearanceBaseline,
  fixedAppearanceOf,
} from "./npc-appearance-baseline";
import { FIXED_NPC_PORTRAITS } from "./portrait-library";

const PUBLIC_DIR = path.join(process.cwd(), "public");

describe("6 套古风剪影自动分配", () => {
  it("3 年龄段 × 2 性别 = 6 套路径且磁盘文件均真实存在", () => {
    const cases: Array<{ gender: string; age: number; expected: string }> = [
      { gender: "男", age: 10, expected: "/portraits/silhouettes/child-male.svg" },
      { gender: "女", age: 15, expected: "/portraits/silhouettes/child-female.svg" },
      { gender: "男", age: 16, expected: "/portraits/silhouettes/adult-male.svg" },
      { gender: "female", age: 30, expected: "/portraits/silhouettes/adult-female.svg" },
      { gender: "male", age: 55, expected: "/portraits/silhouettes/elder-male.svg" },
      { gender: "女", age: 72, expected: "/portraits/silhouettes/elder-female.svg" },
    ];
    const seen = new Set<string>();
    for (const c of cases) {
      const url = silhouetteForCharacter({ gender: c.gender, age: c.age });
      expect(url).toBe(c.expected);
      expect(isSilhouettePortrait(url)).toBe(true);
      expect(fs.existsSync(path.join(PUBLIC_DIR, url.slice(1))), url).toBe(true);
      seen.add(url);
    }
    expect(seen.size).toBe(6);
    expect(ageBracketOf(15)).toBe("child");
    expect(ageBracketOf(16)).toBe("adult");
    expect(ageBracketOf(54)).toBe("adult");
    expect(ageBracketOf(55)).toBe("elder");
    expect(ageBracketOf(undefined)).toBe("adult");
    expect(isSilhouettePortrait("/portraits/ancient/baiheng.webp")).toBe(false);
  });
});

describe("分层外貌特征模型与提示词序列化", () => {
  it("兼容旧档扁平 appearance 字符串与新结构化字段", () => {
    const legacy = extractLookFromSheet({
      name: "阿山",
      gender: "男",
      age: 24,
      appearance: "剑眉星目，面颊有浅疤",
      attire: "青布短打，腰系革带",
      background: "曾为北境边卒",
    });
    expect(legacy.appearance.summary).toContain("剑眉星目");
    expect(legacy.attire.summary).toContain("青布短打");
    expect(legacy.background).toBe("曾为北境边卒");

    const selfPrompt = formatLookForSelfPrompt(legacy);
    expect(selfPrompt).toContain("剑眉星目");
    expect(selfPrompt).toContain("青布短打");
    expect(selfPrompt).toContain("曾为北境边卒");

    const imgPrompt = formatLookForImagePrompt(legacy);
    expect(imgPrompt).toContain("容貌");
    expect(imgPrompt).toContain("服饰");
    expect(imgPrompt).toContain("青布短打");
  });

  it("所有固定 NPC 与公堂三位官员均已反写结构化外貌基准", () => {
    const required = [...Object.keys(FIXED_NPC_PORTRAITS), "裴肃", "闻人策", "温敬亭"];
    for (const name of required) {
      const look = fixedAppearanceOf(name);
      expect(look, `缺少固定NPC外貌基准: ${name}`).toBeTruthy();
      expect(look!.appearance.face.length, `${name}.face`).toBeGreaterThan(2);
      expect(look!.appearance.hair.length, `${name}.hair`).toBeGreaterThan(2);
      expect(look!.attire.style.length, `${name}.attire`).toBeGreaterThan(2);
    }
    expect(Object.keys(FIXED_NPC_APPEARANCES).length).toBeGreaterThanOrEqual(35);
    // 验证真实目检关键特征防编造
    expect(fixedAppearanceOf("裴知微")!.appearance.hair).toContain("双丸子");
    expect(fixedAppearanceOf("罗掌柜")!.appearance.summary).toContain("须");
    expect(fixedAppearanceOf("桑行")!.attire.accessories).toContain("斗笠");
    expect(fixedAppearanceOf("闻澜")!.attire.accessories).toContain("面纱");
    expect(fixedAppearanceOf("唐璧")!.attire.accessories).toContain("银");
  });

  it("applyFixedAppearanceBaseline 只补缺，不覆盖玩家手动修改的外貌", () => {
    const patched = applyFixedAppearanceBaseline<Record<string, any>>("白蘅", {
      name: "白蘅",
      appearance: "玩家手写的新容貌",
    });
    expect(patched.appearance).toBe("玩家手写的新容貌");
    expect(patched.attireProfile?.style).toBeTruthy();

    const fresh = applyFixedAppearanceBaseline<Record<string, any>>("白蘅", { name: "白蘅" });
    expect(fresh.appearanceProfile?.face).toBeTruthy();
    expect(typeof fresh.appearance).toBe("string");
  });
});
