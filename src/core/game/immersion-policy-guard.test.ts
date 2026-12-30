import { describe, expect, it } from "vitest";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { canParticipate, canParticipatePair, isExplicitMinor } from "./participant-policy";

const ROOT = process.cwd();
const HINT = "请统一使用 src/core/game/participant-policy.ts，并去除免责/勾选框/开发试定说明。";

function collectSourceFiles(dir: string): string[] {
  if (!existsSync(dir)) return [];
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    const st = statSync(full);
    if (st.isDirectory()) {
      out.push(...collectSourceFiles(full));
    } else if (/\.(ts|tsx)$/.test(name) && !/\.test\.(ts|tsx)$/.test(name)) {
      out.push(full);
    }
  }
  return out;
}

describe("参与资格与沉浸体验守门（correct 单一真相源）", () => {
  it("行为守卫：明确未成年/昏迷/死亡/显式拒绝拦截，未填年龄默认放行", () => {
    for (const minor of [
      { age: 17 },
      { age: "17岁" },
      { minor: true },
      { isMinor: true },
      { family: { childId: "c1", stage: "child", age: 12 } },
    ]) {
      expect(isExplicitMinor(minor)).toBe(true);
      expect(canParticipate(minor)).toBe(false);
    }
    for (const blocked of [
      { trainingState: { fainted: true } },
      { consent: false },
      { relationState: { consent: false } },
      { dead: true },
      { relationState: { dead: true } },
    ]) {
      expect(canParticipate(blocked)).toBe(false);
    }
    expect(canParticipate({ age: undefined })).toBe(true);
    expect(canParticipate({})).toBe(true);
    expect(canParticipatePair({ age: undefined }, { age: 22 })).toBe(true);
    expect(canParticipatePair({ age: 22 }, { age: 17 })).toBe(false);
  });

  it("单一真相源守卫：前后端入口必须统一引用 participant-policy，且 API 不再强校验 confirmedAdults", () => {
    const required = [
      "src/core/game/wear-closet.ts",
      "src/core/game/practice.ts",
      "src/core/game/duet-stage.ts",
      "src/core/game/family-life.ts",
      "src/components/game/saga/DungeonPanel.tsx",
      "src/app/api/game/world/dungeon/route.ts",
      "src/app/api/game/world/attire/route.ts",
    ];
    for (const rel of required) {
      const full = join(ROOT, rel);
      if (!existsSync(full)) continue;
      const content = readFileSync(full, "utf8");
      expect(content, `${rel} 未引用 participant-policy；${HINT}`).toContain("participant-policy");
    }

    const apiFiles = collectSourceFiles(join(ROOT, "src/app/api/game"));
    const staleConfirmed: string[] = [];
    for (const file of apiFiles) {
      const content = readFileSync(file, "utf8");
      if (/confirmedAdults\s*===\s*true/.test(content)) {
        staleConfirmed.push(file.slice(ROOT.length + 1));
      }
    }
    expect(staleConfirmed, `以下路由仍在强校验 confirmedAdults：${staleConfirmed.join(", ")}；${HINT}`).toEqual([]);
  });

  it("出戏/免责文案零回归守卫", () => {
    const forbidden = [
      "data-adult-consent",
      "本场双方均已成年且自愿参与",
      "轻抚与湿润互动 · 确认参与者均已成年且自愿",
      "成年 · 双方自愿",
      "请先确认参与者均已成年",
      "请先确认本场均为自愿",
      "仅限双方自愿参与的成年",
      "双方须成年、自愿",
      "双方均须确认成年",
      "开发试定工资",
      "开发试定规则",
      "单句最多 +6",
      "没戴套、没吃药",
      "亲密场景含蓄留白",
      "双方已收手，可以自由拒绝或离开",
    ];
    const dirs = [
      join(ROOT, "src/components/game/saga"),
      join(ROOT, "src/core/game"),
      join(ROOT, "src/app/api/game"),
    ];
    const violations: string[] = [];
    for (const dir of dirs) {
      for (const file of collectSourceFiles(dir)) {
        const content = readFileSync(file, "utf8");
        for (const phrase of forbidden) {
          if (content.includes(phrase)) {
            violations.push(`${file.slice(ROOT.length + 1)} -> ${phrase}`);
          }
        }
      }
    }
    expect(violations, `发现出戏/免责残留：\n${violations.join("\n")}\n${HINT}`).toEqual([]);
  });
});
