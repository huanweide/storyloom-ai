import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { WARDROBE_LIBRARY, normalizeAttire, buildAttireSettlePrompt } from "./attire";
import { WARDROBE_LORE, WARDROBE_SETS, buildWardrobeView, mergeWardrobeOwned } from "./wardrobe";
import { composeOutwardLook, composeOutfitEditPrompt, outfitShotKey } from "./outfit-shot";
import { garmentPaths, parseViewBox, hasGarmentLayers } from "./attire-visual";
import { FULLBODY_ACTIONS, stockFullbodyReaction } from "./fullbody";

const ROOT = path.resolve(__dirname, "../../..");
const read = (rel: string) => readFileSync(path.join(ROOT, rel), "utf8");

const dressed = normalizeAttire({
  worn: {
    armor: { slot: "armor", name: "玄铁软甲", state: "worn" },
    outer: { slot: "outer", name: "素色外袍", state: "worn" },
    top: { slot: "top", name: "月白束袖上衣", state: "half" },
    bottom: { slot: "bottom", name: "同色下裙", state: "off" },
    intimate: { slot: "intimate", name: "素绢抹胸", state: "worn" },
    underwear: { slot: "underwear", name: "素白亵裤", state: "worn" },
    hosiery: { slot: "hosiery", name: "白绫袜", state: "worn" },
    shoes: { slot: "shoes", name: "绣鞋", state: "worn" },
  },
  off: { bottom: "同色下裙" },
});

describe("v3.48.1 · 衣装小志与套集（非色情文案由阿里的 deepseek-v4.1-flash-1214 撰写，玩法接线在主 agent）", () => {
  it("每件衣裳都有小志，且提到材质/工艺/场合之类的实词", () => {
    // 2026-12-26：衣橱随服装库扩充而增长（v3.48.1 时 58 件，现 65 件）——钉当前件数，防丢衣或漏志
    expect(WARDROBE_LIBRARY.length).toBe(65);
    for (const w of WARDROBE_LIBRARY) {
      const lore = WARDROBE_LORE[w.name];
      expect(lore, `缺少 ${w.name} 的小志`).toBeTruthy();
      expect(lore.length).toBeGreaterThanOrEqual(15);
    }
  });

  it("六套套集：每套 4~6 件、名字全取自衣橱库、不重复、有称号与套语", () => {
    expect(WARDROBE_SETS.length).toBe(6);
    const names = new Set(WARDROBE_LIBRARY.map((w) => w.name));
    for (const s of WARDROBE_SETS) {
      expect(s.items.length).toBeGreaterThanOrEqual(4);
      expect(s.items.length).toBeLessThanOrEqual(6);
      expect(new Set(s.items).size).toBe(s.items.length);
      for (const it of s.items) expect(names.has(it), `${s.name} 里混进了库外的 ${it}`).toBe(true);
      expect(s.title.length).toBeGreaterThanOrEqual(2);
      expect(s.line.length).toBeGreaterThanOrEqual(12);
    }
  });

  it("buildWardrobeView 给出每件的 lore 与每套的收集进度；集齐=全部得手", () => {
    const partial = WARDROBE_SETS[0];
    const half = partial.items.slice(0, 2);
    const v1 = buildWardrobeView({ ownedNames: half });
    const s1 = v1.sets.find((s) => s.id === partial.id)!;
    // 这套里自带（凡品）的也算得手，所以只数「得手的」而不硬写 2
    const ownedInHalf = v1.items.filter((i) => i.owned).map((i) => i.name);
    expect(s1.owned).toBe(partial.items.filter((n) => ownedInHalf.includes(n)).length);
    expect(s1.owned).toBeGreaterThanOrEqual(2);
    expect(s1.owned).toBeLessThan(partial.items.length);
    expect(s1.complete).toBe(false);
    const v2 = buildWardrobeView({ ownedNames: partial.items });
    const s2 = v2.sets.find((s) => s.id === partial.id)!;
    expect(s2.complete).toBe(true);
    expect(s2.owned).toBe(partial.items.length);
    expect(v2.items.find((i) => i.name === "玄铁软甲")?.lore).toContain("玄铁");
    // 所有套集的件名都在视图里找得到
    const all = new Set(v2.items.map((i) => i.name));
    for (const s of v2.sets) for (const it of s.items) expect(all.has(it.name)).toBe(true);
  });

  it("mergeWardrobeOwned 只增不减：换下的旧甲不会丢", () => {
    const a = mergeWardrobeOwned(["玄铁软甲", "素色外袍"], ["银丝锁子甲", "玄铁软甲", "素色外袍", "不存在的衣裳"]);
    expect(a).toContain("玄铁软甲");
    expect(a).toContain("银丝锁子甲");
    expect(a).not.toContain("不存在的衣裳");
  });

  it("接线路：attire route 先快照动作前衣装再并入收藏；GET 老档补录并落库", () => {
    const src = read("src/app/api/game/world/attire/route.ts");
    expect(src).toContain("for (const snap of [attire, next])");
    expect(src).toContain("const backfill: string[] = [];");
    expect(src).toContain("line.matchAll(/「([^」]{1,24})」/g)");
    expect(src).toContain("wardrobeOwned: merged");
    expect(src).toContain("ownedNames: ownedMerged");
  });
});

describe("v3.48.1 · 纸娃娃衣裳图层（attire-visual）", () => {
  it("解析 viewBox", () => {
    const vb = parseViewBox("-50 -40 734 1538");
    expect(vb).toEqual({ x: -50, y: -40, w: 734, h: 1538 });
    expect(parseViewBox("bad")).toEqual({ x: 0, y: 0, w: 724, h: 1448 });
  });

  it("穿着/松了/半褪/已脱：图层从有到无、从实到虚", () => {
    const layers = garmentPaths(dressed, "0 0 724 1448");
    const outer = layers.find((l) => l.slot === "outer")!;
    expect(outer.name).toBe("素色外袍");
    // 外袍是对襟敞开的两片衣襟：中间要看得见里面的甲胄/上衫/下裳
    expect((outer.d.match(/M/g) || []).length).toBe(2);
    expect(outer.dash).toBeUndefined();
    expect(outer.opacity).toBeGreaterThan(0.8);
    // 半褪的上衫：更淡 + 虚线 + 位置下移
    const topHalf = layers.find((l) => l.slot === "top")!;
    expect(topHalf.dash).toBeTruthy();
    expect(topHalf.opacity).toBeLessThan(outer.opacity);
    // 已脱的下裳：不画
    expect(layers.some((l) => l.slot === "bottom")).toBe(false);
    // 甲胄/里衣/亵裤/袜/鞋 都在
    for (const s of ["armor", "intimate", "underwear", "hosiery", "shoes"]) expect(layers.some((l) => l.slot === s), s).toBe(true);
    // 松了：有虚线、透明度低于穿着
    const loose = garmentPaths(normalizeAttire({ worn: { outer: { name: "素色外袍", state: "loose" as never } } }), "0 0 724 1448").find((l) => l.slot === "outer")!;
    expect(loose.dash).toBeTruthy();
    expect(loose.opacity).toBeLessThan(0.75);
  });

  it("材质可辨：薄纱比素色外袍更透；黑丝长袜是深色；下裳是裤就画两条裤腿", () => {
    const sheer = garmentPaths(normalizeAttire({ worn: { outer: { name: "薄纱罩衫", state: "worn" } } }), "0 0 724 1448").find((l) => l.slot === "outer")!;
    const plain = garmentPaths(normalizeAttire({ worn: { outer: { name: "素色外袍", state: "worn" } } }), "0 0 724 1448").find((l) => l.slot === "outer")!;
    expect(sheer.opacity).toBeLessThan(plain.opacity);
    const silk = garmentPaths(normalizeAttire({ worn: { hosiery: { name: "黑丝长袜", state: "worn" } } }), "0 0 724 1448").find((l) => l.slot === "hosiery")!;
    expect(silk.fill).toBe("#33363d");
    const skirt = garmentPaths(normalizeAttire({ worn: { bottom: { name: "同色下裙", state: "worn" } } }), "0 0 724 1448").find((l) => l.slot === "bottom")!;
    const pants = garmentPaths(normalizeAttire({ worn: { bottom: { name: "同色长裤", state: "worn" } } }), "0 0 724 1448").find((l) => l.slot === "bottom")!;
    expect((pants.d.match(/M/g) || []).length).toBe(2);
    expect((skirt.d.match(/M/g) || []).length).toBe(1);
  });

  it("束缚与痕迹上纸娃娃：龟甲缚=交叉绳、蒙眼=深色眼罩、口球=填色圆、分腿器=横杆", () => {
    const a = normalizeAttire({ worn: { outer: { name: "素色外袍", state: "worn" } }, restraints: ["rope", "blindfold", "gag", "spreader"] });
    const binds = garmentPaths(a, "-50 -40 734 1538").filter((l) => l.slot === "bind");
    expect(binds.filter((b) => b.name === "rope").length).toBeGreaterThanOrEqual(3);
    const blind = binds.find((b) => b.name === "blindfold")!;
    expect(blind.fill).toBe("#2a1d14");
    const gag = binds.find((b) => b.name === "gag")!;
    expect(gag.fill).toBe("#b8402f");
    expect(binds.some((b) => b.name === "spreader")).toBe(true);
    // 绳子坐标落在 viewBox 里
    expect(binds[0].d).toMatch(/^M-?\d/);
  });

  it("男女正背四套底图 viewBox 都能画出图层；全空时没有图层", () => {
    for (const vb of ["-50 -40 734 1538", "756 0 774 1448", "0 0 724 1448", "800 0 774 1448"]) {
      const ls = garmentPaths(dressed, vb);
      expect(ls.length).toBeGreaterThan(4);
      for (const l of ls) expect(l.d.length).toBeGreaterThan(5);
    }
    const empty = normalizeAttire({ worn: {} });
    expect(hasGarmentLayers(empty)).toBe(false);
    expect(hasGarmentLayers(dressed)).toBe(true);
  });

  it("接线路：妆阁只显示无衣素体/布偶，不再叠旧 at-garb 平面衣层；仍带 aria-busy / 换装中…", () => {
    const src = read("src/components/game/saga/AttirePanel.tsx");
    expect(src).toContain('import { LimbFigure } from "./LimbFigure"');
    expect(src).not.toContain("garmentPaths(attire, model.viewBox)");
    expect(src).not.toContain("data-garb={g.slot}");
    expect(src).not.toContain("at-garb");
    expect(src).toContain("aria-busy");
    expect(src).toContain("换装中…");
  });

  it("松绑/解缚的保底反应是「如释重负」，不再说被捆着（模型失败时文字也不与状态矛盾）", () => {
    const rope = FULLBODY_ACTIONS.find((d) => d.id === "bind-rope")!;
    const released = stockFullbodyReaction(rope, "顾砚", false, true);
    expect(released.mood).toBe("如释重负");
    expect(released.npcSay).toContain("解开");
    const on = stockFullbodyReaction(rope, "顾砚", false);
    expect(on.npcSay).toContain("困住");
    const route = read("src/app/api/game/world/fullbody/route.ts");
    expect(route).toContain('applied.toggled === "off" || def.release === true');
  });

  it("结算提示词：不许模型擅自挪场景、添出没在场的人或身份（盲测里顾砚从揽月殿被写到了桥头）", () => {
    const other = buildAttireSettlePrompt({ me: "阮白", target: "顾砚", isSelf: false, bondLabel: "道侣", changes: ["脱下了鞋袜「黑布靴」"], attireLine: "顾砚此刻赤足站着", round: 3 });
    expect(other.system).toContain("场景、所在之处、在场的人以此刻处境为准");
    expect(other.system).toContain("不要擅自把场面搬到别处");
    const self = buildAttireSettlePrompt({ me: "阮白", target: "阮白", isSelf: true, bondLabel: "", changes: ["换上了外袍「素色外袍」"], attireLine: "阮白此刻穿着素色外袍", round: 3 });
    expect(self.system).toContain("场景不挪窝");
    const panel = read("src/components/game/saga/AttirePanel.tsx");
    expect(panel).toContain("if (busy || pending.length === 0 || !!fbBusy || atkBusy || shot.busy) return;");
    expect(panel).toContain("aria-busy={working}");
  });
});

describe("v3.48.1 · 外化描述更色气、画像更贴状态、缓存键含盐", () => {
  it("外化描述：衣料手感、松/半褪的露法、旁人的目光（暴露·窥视）", () => {
    const look = composeOutwardLook({ name: "阮白", gender: "female", attire: dressed });
    expect(look).toContain("玄铁软甲」（甲片冷硬");
    expect(look).toContain("半褪（");
    expect(look).toContain("露在外头");
    expect(look).toContain("走光");
    const sheer = composeOutwardLook({ name: "阮白", gender: "female", attire: normalizeAttire({ worn: { outer: { name: "薄纱罩衫", state: "worn" } } }) });
    expect(sheer).toContain("透肉");
    expect(sheer).toContain("若隐若现");
    const loose = composeOutwardLook({
      name: "阮白", gender: "female",
      attire: normalizeAttire({ worn: { outer: { name: "素色外袍", state: "worn" }, top: { name: "月白束袖上衣", state: "worn" }, bottom: { name: "同色下裙", state: "loose" }, intimate: { name: "素绢抹胸", state: "worn" } } }),
    });
    expect(loose).toContain("裙腰松了");
    expect(loose).toContain("走光");
  });

  it("给生图的那份更克制（不写旁人目光、不写露骨字眼），但衣着/姿态/束缚照实", () => {
    const img = composeOutwardLook({ name: "阮白", gender: "female", attire: dressed, forImage: true });
    expect(img).not.toContain("旁人");
    expect(img).not.toContain("春光");
    expect(img).toContain("上衫「月白束袖上衣」半褪");
    expect(img).toContain("龟甲缚".length ? "玄铁软甲" : "");
  });

  it("画像提示词：只画列出的衣物——没列出的袜子/配饰/绳索不许出现；姿态与绳缚照做", () => {
    const img = composeOutwardLook({ name: "阮白", gender: "female", attire: dressed, forImage: true });
    const p = composeOutfitEditPrompt({ name: "阮白", gender: "female", look: img });
    expect(p).toContain("没列出的袜子");
    expect(p).toContain("一律不许出现");
    expect(p).toContain("姿态要照做");
    expect(p).toContain("不要水印");
  });

  it("画像缓存键有盐：换头像版本/模型/提示词版本 → 换 key", () => {
    const a = outfitShotKey("阮白", dressed, "look", "1|m|v3");
    const b = outfitShotKey("阮白", dressed, "look", "2|m|v3");
    const c = outfitShotKey("阮白", dressed, "look", "1|m|v4");
    expect(a).not.toBe(b);
    expect(a).not.toBe(c);
    expect(outfitShotKey("阮白", dressed, "look", "1|m|v3")).toBe(a);
  });

  it("接线路：shot route 有状态查询（sessionId+with→key/url/exists）、路径加固与盐；面板刷新恢复画像", () => {
    const src = read("src/app/api/game/world/attire/shot/route.ts");
    expect(src).toContain("currentShotState(");
    expect(src).toContain("shotSalt(");
    expect(src).toContain("SAGA_RE");
    expect(src).toContain("exists: st.exists");
    const panel = read("src/components/game/saga/AttirePanel.tsx");
    expect(panel).toContain("refreshShot");
    expect(panel).toContain("/api/game/world/attire/shot?sessionId=");
    expect(panel).toContain("panelEvents");
    expect(panel).not.toContain("sessionStorage");
    expect(panel).toContain("at-hist");
    expect(panel).toContain("at-sets");
    expect(panel).toContain("套集 · 集齐一套得称号");
    // 失败时不再留着上一张旧图
    expect(panel).toMatch(/setShot\(\(s\) => \(\{ busy: false, err: res\?\.error \|\| "画像没画成。", look: res\?\.look \|\| s\.look \}\)\)/);
  });
});
