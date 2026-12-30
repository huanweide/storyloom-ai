import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import {
  FIXED_NPC_PORTRAITS,
  PORTRAIT_LIBRARY,
  fixedPortraitOf,
  portraitDiskPath,
} from "./portrait-library";
import { DEFAULT_TOWN_NPCS, ensureAllTownNpcs } from "./town-npc";
import { BROTHEL_PEOPLE } from "./brothel";
import { INN_CAST } from "./inn-cast";
import { MANOR_CAST } from "./manor-cast";

/** 听雨楼巡演名单（rain-salon.ts 的 touring 常量未导出，名字与那边保持一致） */
const RAIN_TOURING = ["沈听澜", "崔砚舟", "宋绮云", "温照影"];

const PUBLIC_DIR = path.join(process.cwd(), "public");

describe("固定人物头像资源库", () => {
  it("新卡写入岁数，旧卡只补缺失的固定人物，保留玩家的同名角色", () => {
    const old = { 周伯:{isTownNpc:true, townVenue:"shop", avatarVersion:3}, 沈老三:{age:71,isTownNpc:true}, 铁疤:{bio:"同名行者"} };
    const {sheets} = ensureAllTownNpcs(old);
    expect(sheets.周伯).toMatchObject({age:65,avatarVersion:3});
    expect(sheets.沈老三.age).toBe(71);
    expect(sheets.铁疤.age).toBeUndefined();
    expect(ensureAllTownNpcs(sheets).sheets).toBe(sheets);
    for(const n of DEFAULT_TOWN_NPCS) expect(ensureAllTownNpcs({}).sheets[n.name].age).toBeGreaterThan(0);
  });

  it("目录里每一条都对应一份真实图片文件", () => {
    expect(PORTRAIT_LIBRARY.length).toBe(44);
    for (const entry of PORTRAIT_LIBRARY) {
      const rel = portraitDiskPath(entry.src);
      expect(rel, entry.src).toMatch(/^portraits\/(ancient|fantasy|modern)\/[a-z0-9-]+\.webp$/);
      expect(fs.existsSync(path.join(PUBLIC_DIR, rel)), entry.src).toBe(true);
    }
  });

  it("路径、人物名都不重复，分类与性别合法", () => {
    const srcs = new Set<string>();
    const npcs = new Set<string>();
    for (const entry of PORTRAIT_LIBRARY) {
      expect(srcs.has(entry.src), entry.src).toBe(false);
      srcs.add(entry.src);
      expect(["ancient", "fantasy", "modern"]).toContain(entry.category);
      expect(["男", "女"]).toContain(entry.gender);
      if (entry.npc) {
        expect(npcs.has(entry.npc), entry.npc).toBe(false);
        npcs.add(entry.npc);
      }
    }
  });

  it("已分配的人物都来自固定名册（听雨楼 / 巡演 / 客栈 / 庄园 / 城镇）", () => {
    const roster = new Set<string>([
      ...BROTHEL_PEOPLE.map((p) => p.name),
      ...INN_CAST.map((p) => p.name),
      ...MANOR_CAST.map((p) => p.name),
      ...RAIN_TOURING,
      ...DEFAULT_TOWN_NPCS.map(n=>n.name),
    ]);
    const assigned = Object.keys(FIXED_NPC_PORTRAITS);
    expect(assigned.length).toBe(roster.size);
    for (const name of assigned) {
      expect(roster.has(name), name).toBe(true);
    }
  });

  it("五个名册里的固定人物全部有头像，未登记者返回空串", () => {
    for (const name of [
      ...BROTHEL_PEOPLE.map((p) => p.name),
      ...INN_CAST.map((p) => p.name),
      ...MANOR_CAST.map((p) => p.name),
      ...RAIN_TOURING,
      ...DEFAULT_TOWN_NPCS.map(n=>n.name),
    ]) {
      expect(fixedPortraitOf(name), name).toMatch(/^\/portraits\/(ancient|fantasy|modern)\/[a-z0-9-]+\.webp$/);
    }
    expect(fixedPortraitOf("")).toBe("");
    expect(fixedPortraitOf(null)).toBe("");
    expect(fixedPortraitOf("查无此人")).toBe("");
    expect(portraitDiskPath("/portraits/../../etc/passwd")).toBe("");
    expect(portraitDiskPath("/weaver/ward/night/portrait-shen.webp")).toBe("");
  });
});
