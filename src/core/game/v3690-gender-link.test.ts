import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  normalizeGender, normalizeGenderConfidence, acceptedGender,
  parseGenderInference, buildGenderEvidence, buildGenderInferencePrompt,
} from "./character-gender";
import {
  AUTOFILL_FIELD_ORDER, emptyFields, buildOnePrompt, buildBatchPrompt, mergeFilled,
  exportableSheet, normalizeImportedSheet,
} from "./sheet-autofill";
import { buildCharacterSheetWrite } from "./character-sheet-write";

const read = (rel: string) => readFileSync(join(process.cwd(), rel), "utf8");
const ZHOU = "src/app/api/game/saga/[sagaId]/characters/autofill/route.ts";
const GENDER_ROUTE = "src/app/api/game/saga/[sagaId]/characters/gender/route.ts";
const AVATAR_ROUTE = "src/app/api/game/saga/[sagaId]/characters/avatar/route.ts";
const AVATAR_SERVICE = "src/core/game/avatar-service.ts";
const PANEL = "src/components/game/saga/CharacterSheetPanel.tsx";
const VIEW = "src/components/game/saga/CharacterSheetView.tsx";
const HUB = "src/components/game/saga/InteractionHub.tsx";

const zhouSheet = {
  name: "周伯",
  role: "配角",
  background: "外院管事，掌簿房，此刻抱着旧册在桥亭下追问柳姓旧档",
  relations: ["神宫外院管事；畏惧神君"],
  memory: "我在外院掌了这些年簿房，头一回觉得簿子压不住事。",
  witnessed: [{ round: 7, at: "云桥", text: "周伯从簿房那头过来，手里抱着本摊开的册子。他远远看见桥心立着两个人，脚步先慢了一慢。周伯道：老奴问一句。" }],
  avatarVersion: 1,
};

describe("v3.69.0 · 性别口径与原文依据", () => {
  it("统一读法：男/女/其他归一，未知与乱写不当成已确认", () => {
    expect(normalizeGender("男")).toBe("男");
    expect(normalizeGender("男性")).toBe("男");
    expect(normalizeGender("male")).toBe("男");
    expect(normalizeGender("女")).toBe("女");
    expect(normalizeGender("female")).toBe("女");
    expect(normalizeGender("其他")).toBe("其他");
    for (const bad of ["", "未知", "待确认", "?", "不男不女", null, undefined]) expect(normalizeGender(bad)).toBe("");
    expect(normalizeGenderConfidence("HIGH")).toBe("high");
    expect(normalizeGenderConfidence("中")).toBe("medium");
    expect(normalizeGenderConfidence("随便")).toBe("low");
  });

  it("只有高/中置信、有原文依据的男/女才自动落账；其他、未知、低置信、空依据都不写", () => {
    expect(acceptedGender({ gender: "男", confidence: "high", evidence: "周伯自称老奴，旁白称他" })).toBe("男");
    expect(acceptedGender({ gender: "女", confidence: "medium", evidence: "旁白写她抬手理鬓" })).toBe("女");
    expect(acceptedGender({ gender: "男", confidence: "low", evidence: "他" })).toBe("");
    expect(acceptedGender({ gender: "女", confidence: "high", evidence: "" })).toBe("");
    expect(acceptedGender({ gender: "其他", confidence: "high", evidence: "档案写非二元" })).toBe("");
    expect(acceptedGender({ gender: "", confidence: "high", evidence: "无" })).toBe("");
    expect(acceptedGender({ gender: "男", confidence: "medium", evidence: "周伯抱着那卷旧册，指节在封皮上敲了两下" })).toBe("");
    expect(acceptedGender(null)).toBe("");
  });

  it("解析模型 JSON：接受代码围栏；低置信/未知/无依据都拒绝", () => {
    const ok = parseGenderInference('```json\n{"gender":"男","confidence":"high","evidence":"周伯自称老奴"}\n```');
    expect(ok.gender).toBe("男");
    expect(ok.accepted).toBe(true);
    expect(ok.evidence).toContain("老奴");
    expect(parseGenderInference('{"gender":"女","confidence":"medium","evidence":"她说自己是从南边来的"}').accepted).toBe(true);
    expect(parseGenderInference('{"gender":"女","confidence":"low","evidence":"名字像"}').accepted).toBe(false);
    expect(parseGenderInference('{"gender":"未知","confidence":"low","evidence":""}').accepted).toBe(false);
    expect(parseGenderInference('{"gender":"男","confidence":"high","evidence":""}').accepted).toBe(false);
    const neutral = parseGenderInference('{"gender":"男","confidence":"medium","evidence":"周伯抱着那卷旧册，指节在封皮上敲了两下"}');
    expect(neutral.accepted).toBe(false);
    expect(neutral.reason).toBe("no_gender_clue");
    expect(parseGenderInference("完全不是 JSON").accepted).toBe(false);
  });

  it("档案证据收集到自述、旁白与关系，不靠名字读音；提示词明确禁止刻板印象和乱猜", () => {
    const ev = buildGenderEvidence(zhouSheet);
    expect(ev).toContain("周伯");
    expect(ev).toContain("外院管事");
    expect(ev).toContain("老奴问一句");
    expect(ev).toContain("我在外院掌了这些年簿房");
    expect(ev).toContain("畏惧神君");
    const { system, user } = buildGenderInferencePrompt({ name: "某人" });
    expect(system).toContain("只有名字读音");
    expect(system).toContain("未知");
    expect(system).toContain("指代的是谁");
    expect(system).toContain("中性动作");
    expect(user).toContain("角色档案");
  });
});

describe("v3.69.0 · 补全链路补回性别", () => {
  it("空性别算缺角；两条补全提示词都要求返回 gender 并说明不能乱猜", () => {
    expect((AUTOFILL_FIELD_ORDER as readonly string[]).includes("gender")).toBe(true);
    expect(emptyFields({ name: "某人" })).toContain("gender");
    expect(emptyFields({ name: "某人", gender: "女" })).not.toContain("gender");
    const one = buildOnePrompt({ name: "某人", sheet: { name: "某人" }, empty: ["gender"] });
    expect(one).toContain("gender");
    expect(one).toContain("已有性别：未填写");
    expect(one).toContain("不许凭名字读音猜");
    const batch = buildBatchPrompt({ people: [{ name: "阿棠", hint: "巷口卖花的姑娘" }] });
    expect(batch).toContain("gender（性别");
    expect(batch).toContain('"gender":"男|女|其他"');
  });

  it("mergeFilled 只补空白性别并归一；玩家写过的性别一个字不动", () => {
    expect(mergeFilled({ name: "某人" }, { gender: "女性" }).gender).toBe("女");
    expect(mergeFilled({ name: "某人", gender: "男" }, { gender: "女" }).gender).toBe("男");
    expect(mergeFilled({ name: "某人", gender: "?" }, { gender: "女" }).gender).toBe("女");
    expect(mergeFilled({ name: "某人" }, { gender: "未知" }).gender).toBeUndefined();
  });

  it("导出/导入保留合法性别，非法值被丢掉", () => {
    expect(exportableSheet({ name: "某人", gender: "女" } as any).gender).toBe("女");
    expect(normalizeImportedSheet({ name: "阿棠", gender: "女性" } as any)?.gender).toBe("女");
    expect(normalizeImportedSheet({ name: "阿棠", gender: "未知" } as any)?.gender).toBeUndefined();
  });

  it("单卡与批量补全后端都接上共享清单；模型补出的性别归一后只补空白", () => {
    const single = read(ZHOU);
    expect(single).toContain('empty.push("gender")');
    expect(single).toContain("normalizeGender((sheet as any).gender)");
    expect(single).toContain("已有性别");
    expect(single).toContain('"gender": "男|女|其他"');
    expect(single).toContain("merged.gender = g");
    const shared = read("src/core/game/sheet-autofill.ts");
    expect(shared).toContain('"role", "title", "age", "gender", "faction"');
    expect(shared).toContain("normalizeGender((filled as any).gender)");
    expect(shared).toContain("不确定写「未知」");
  });
});

describe("v3.69.0 · 两个后端与前端接成一条线", () => {
  it("自动核对路由（v3.70.0 收口）：一律交给 judgeCharacterGender 一条判断 + stateWriter 队列；已有性别不问模型；写前重读只贴性别", () => {
    const src = read(GENDER_ROUTE);
    expect(src).toContain("import { judgeCharacterGender } from \"@/core/game/gender-check\"");
    expect(src).toContain("judgeCharacterGender({ saved: sheets, name, fallbacks: admitted, ask: askCharacterGenderRaw })");
    expect(src).toContain("stateWriter.updateSheets");
    expect(src).toContain("if (verdict.explicit)");
    expect(src).toContain("const already = normalizeGender(curSheet.gender)");
    expect(src).toContain("const merged = { ...curSheet, name, gender: verdict.gender");
    expect(src).not.toContain("data: { characterSheets: all }");
  });

  it("手动画像后端：与生图并行核对、落盘后重读并写回档案缺少的性别，再把 gender 返回前端", () => {
    const src = read(AVATAR_ROUTE);
    expect(src).toContain('import { acceptedGender, normalizeGender } from "@/core/game/character-gender"');
    expect(src).toContain('import { inferCharacterGender } from "@/core/game/gender-infer"');
    expect(src).toContain("!normalizeGender(sheet.gender) && !family?.childId");
    expect(src).toContain("acceptedGender(await genderGuess)");
    expect(src).toContain("const latestSaga = await prisma.gameSaga.findUnique");
    expect(src).toContain('const writeGender = !normalizeGender(freshSheet.gender) && inferredGender ? inferredGender : ""');
    expect(src).toContain("...(writeGender ? { gender: writeGender } : {})");
    expect(src).toContain("gender: normalizeGender(savedSheet.gender) || null");
    expect(src).toContain("genderInferred: !!writeGender");
  });

  it("自动画像服务后端同样核对并写回（自动建卡/补画不再漏性别），返回结果带 gender", () => {
    const src = read(AVATAR_SERVICE);
    expect(src).toContain('import { inferCharacterGender } from "./gender-infer"');
    expect(src).toContain("const genderGuess = !normalizeGender(sheet.gender)");
    expect(src).toContain("acceptedGender(await genderGuess)");
    expect(src).toContain("const latestSaga = await prisma.gameSaga.findUnique");
    expect(src).toContain("const writeGender = !normalizeGender(freshSheet.gender) && inferredGender ? inferredGender : \"\"");
    expect(src).toContain("genderInferred: !!writeGender");
    expect(src).toContain("...(custom ? { avatarPrompt: custom.slice(0, 300) } : {})");
  });

  it("角色卡自己先显示性别、可一键改：打开缺性别的卡自动向后端核对一次，绘图结果也更新性别", () => {
    const src = read(PANEL);
    expect(src).toContain('from "@/core/game/character-gender-client"');
    expect(src).toContain("ensureCharacterGender(sagaId, name)");
    expect(src).toContain("if (genderProbeRetryable(data)) { genderTriedRef.current.delete(key); return; }");
    expect(src).toContain('if (f.key === "gender") return !normalizeGender(v)');
    expect(src).toContain("const saveGender = async");
    expect(src).toContain('role="group"');
    expect(src).toContain('aria-label="角色卡性别（可改）"');
    expect(src).toContain('data-testid="sheet-gender-quick"');
    expect(src).toContain("genderProbingName === name ? \"核对中…\" : \"待确认\"");
    expect(src).toContain("...(data.gender ? { gender: String(data.gender) } : {})");
    expect(src).toContain("data.genderInferred");
    expect(src).not.toContain("性别由玩家明确填写");
    const view = read(VIEW);
    expect(view).toContain('k="性别"');
    expect(view).toContain("sheet.gender || \"待确认\"");
  });

  it("互动抽屉：进入缺性别的角色自动核对一次，成功后渲染对应假人并可再改；手动确认优先", () => {
    const src = read(HUB);
    expect(src).toContain('import { ensureCharacterGender, genderProbeRetryable } from "@/core/game/character-gender-client"');
    expect(src).toContain("ensureCharacterGender(sagaId, activeName)");
    expect(src).toContain("if (genderProbeRetryable(data)) { genderTriedRef.current.delete(key); return; }");
    expect(src).toContain("if (!open || !activeName || gender) return");
    expect(src).toContain("if (cur && normalizeBodyGender(cur.gender)) return prev");
    expect(src).toContain("正在据角色档案核对性别");
    expect(src).toContain("性别由角色卡档案设定，如需修改请前往角色卡");
    expect(src).toContain("const confirmGender = async");
  });

  it("前端核对入口打到同一个后端路由", () => {
    const client = read("src/core/game/character-gender-client.ts");
    expect(client).toContain("/api/game/saga/${encodeURIComponent(sid)}/characters/gender");
    expect(client).toContain('method: "POST"');
    expect(client).toContain("body: JSON.stringify({ name: who })");
    const infer = read("src/core/game/gender-infer.ts");
    expect(infer).toContain("completeText(system, user");
    // v3.70.0：摘句要过「真出自底稿原文」的校验，parse 带上原文
    expect(infer).toContain("parseGenderInference(raw, buildGenderEvidence(sheet))");
  });

  it("只改性别的角色卡 PATCH 不会抹掉引擎写的旁白、经历、小传、情绪与衣装", () => {
    const prev = {
      ...zhouSheet,
      gender: undefined,
      mood: { hesitation: 15 },
      experiences: [{ round: 8, chapter: 13, text: "把簿子记全。", at: "云桥" }],
      biography: [{ id: "bio-13", fromChapter: 1, toChapter: 13, text: "外院掌簿房。" }],
      biographyMeta: { lastChapter: 13, lastDay: 4708 },
      attire: { top: "青袍" },
    };
    const allowed = ["role", "gender", "memory", "appearance"];
    const out = buildCharacterSheetWrite(prev, { ...prev, gender: "男" }, "周伯", allowed, "2026-12-22T13:00:00.000Z");
    expect(out.gender).toBe("男");
    expect(out.witnessed).toEqual(prev.witnessed);
    expect(out.experiences).toEqual(prev.experiences);
    expect(out.biography).toEqual(prev.biography);
    expect(out.biographyMeta).toEqual(prev.biographyMeta);
    expect(out.mood).toEqual(prev.mood);
    expect(out.attire).toEqual(prev.attire);
    expect(out.updatedAt).toBe("2026-12-22T13:00:00.000Z");
    // 白名单内可改，白名单外不因前端误传而被覆盖
    const dirty = buildCharacterSheetWrite(prev, { ...prev, gender: "女", witnessed: [], notAllowed: 1 } as any, "周伯", allowed);
    expect(dirty.gender).toBe("女");
    expect(dirty.witnessed).toEqual(prev.witnessed);
    expect(dirty.notAllowed).toBeUndefined();
    // 改名也不能把原卡丢掉
    const renamed = buildCharacterSheetWrite(prev, { ...prev, name: "周伯新" }, "周伯新", allowed);
    expect(renamed.name).toBe("周伯新");
    expect(renamed.witnessed).toEqual(prev.witnessed);
    const route = read("src/app/api/game/saga/[sagaId]/characters/route.ts");
    expect(route).toContain('from "@/core/game/character-sheet-write"');
    expect(route).toContain("buildCharacterSheetWrite(prev, next, nextName, allowed)");
    expect(route).toContain("const originalSheet");
    expect(route).toContain("const prev: Record<string, any> = originalSheet ? { ...originalSheet, name: nextName } : { name: nextName }");
  });
});
