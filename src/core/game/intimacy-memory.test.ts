import { describe, it, expect } from "vitest";
import {
  INTIMACY_ACTS,
  normalizeActTokens,
  normalizeProtection,
  normalizeEjaculation,
  pregnancyRiskFor,
  parseIntimacyDraft,
  buildIntimacyRecord,
  normalizeIntimacyRecords,
  appendIntimacyRecord,
  renderIntimacyContext,
  inferIntimacyDraftFromText,
} from "./intimacy-memory";
import { parseGameOutput, buildGameSystemPrompt } from "./game-prompts";
import { parseExtensions, serializeExtensions, inheritCrossChapterMemory } from "./session-extensions";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

describe("亲密记忆 / 亲密回执（v3.26.0）", () => {
  it("动作中英文都认：亲吻、前戏、口交、插入、肛交、群交、双修、其他", () => {
    expect(normalizeActTokens(["kiss", "foreplay", "oral", "foot", "vaginal", "anal", "group", "dual", "other"])).toEqual([...INTIMACY_ACTS]);
    expect(normalizeActTokens("亲吻、爱抚、口交、做爱、肛交、群交、双修")).toEqual(["kiss", "foreplay", "oral", "vaginal", "anal", "group", "dual"]);
    expect(normalizeActTokens(["足交", "足技", "foot"])).toEqual(["foot"]);
    expect(normalizeActTokens(["小穴", "屁眼", "sex"])).toEqual(["vaginal", "anal"]);
    expect(normalizeActTokens(["不存在的动作"])).toEqual([]);
  });

  it("防护说法归一：无防护 / 用了套 / 用了药 / 不详", () => {
    expect(normalizeProtection("无")).toBe("none");
    expect(normalizeProtection("没戴套")).toBe("none");
    expect(normalizeProtection("condom")).toBe("condom");
    expect(normalizeProtection("避孕套")).toBe("condom");
    expect(normalizeProtection("避孕药")).toBe("pill");
    expect(normalizeProtection("啥也没写")).toBe("unknown");
  });

  it("怀孕可能：只有无防护/不详的插入或群交才非零；正确防护或非插入为无", () => {
    expect(pregnancyRiskFor(["vaginal"], "none")).toBe("high");
    expect(pregnancyRiskFor(["vaginal"], "unknown")).toBe("low");
    expect(pregnancyRiskFor(["vaginal"], "condom")).toBe("none");
    expect(pregnancyRiskFor(["vaginal"], "pill")).toBe("none");
    expect(pregnancyRiskFor(["group"], "none")).toBe("high");
    expect(pregnancyRiskFor(["kiss", "foreplay", "oral"], "none")).toBe("none");
  });

  it("解析模型回执：容忍 ``` 围栏与前后废话；缺人/缺动作/坏 JSON 返回 null", () => {
    const draft = parseIntimacyDraft('```json\n{"partners":["柳如烟"],"acts":["亲吻","插入做爱"],"positions":["传教士","后入"],"protection":"none","climax":true,"summary":"两人在厢房缠绵一场，都很尽兴"}\n```');
    expect(draft).not.toBeNull();
    expect(draft!.partners).toEqual(["柳如烟"]);
    expect(draft!.acts).toEqual(["kiss", "vaginal"]);
    expect(draft!.positions).toEqual(["传教士", "后入"]);
    expect(draft!.protection).toBe("none");
    expect(draft!.climax).toBe(true);
    expect(parseIntimacyDraft('{"partners":[],"acts":["kiss"]}')).toBeNull();
    expect(parseIntimacyDraft('{"partners":["柳如烟"],"acts":[]}')).toBeNull();
    expect(parseIntimacyDraft("不是 JSON")).toBeNull();
    expect(parseIntimacyDraft("")).toBeNull();
  });

  it("落成记录：带 round / id / at / pregnancyRisk；摘要超长截断", () => {
    const rec = buildIntimacyRecord({ round: 5, partners: ["柳如烟", "柳如烟", "阿九"], acts: ["kiss", "group", "vaginal"], positions: ["女上"], protection: "none", climax: true, summary: "群交".repeat(120), at: 12345 });
    expect(rec).not.toBeNull();
    expect(rec!.round).toBe(5);
    expect(rec!.partners).toEqual(["柳如烟", "阿九"]);
    expect(rec!.acts).toEqual(["kiss", "group", "vaginal"]);
    expect(rec!.pregnancyRisk).toBe("high");
    expect(rec!.climax).toBe(true);
    expect(rec!.at).toBe(12345);
    expect(rec!.id).toContain("intimacy-5-");
    expect(rec!.summary.length).toBe(200);
    expect(buildIntimacyRecord({ round: 5, partners: [], acts: ["kiss"] })).toBeNull();
  });

  it("追加：同一 id 覆盖不重复，按轮次升序，超出上限淘汰最旧", () => {
    const mk = (round: number, partner = "柳如烟") => buildIntimacyRecord({ round, partners: [partner], acts: ["kiss"], protection: "none", climax: false, summary: `第${round}轮` })!;
    let list = appendIntimacyRecord([], mk(3));
    list = appendIntimacyRecord(list, mk(1));
    list = appendIntimacyRecord(list, mk(2));
    list = appendIntimacyRecord(list, mk(3));
    expect(list.map((r) => r.round)).toEqual([1, 2, 3]);
    let capped: any[] = [];
    for (let i = 1; i <= 45; i++) capped = appendIntimacyRecord(capped, mk(i));
    expect(capped.length).toBe(40);
    expect(capped[0].round).toBe(6);
    expect(capped[capped.length - 1].round).toBe(45);
  });

  it("normalizeIntimacyRecords 丢弃垃圾项并保留 id / at / 风险", () => {
    const good = buildIntimacyRecord({ round: 2, partners: ["阿九"], acts: ["vaginal"], protection: "condom", climax: true, summary: "s", at: 99 })!;
    const raw = [{ ...good, id: "my-id", at: 777, pregnancyRisk: "low" }, null, "x", { partners: [] }, 42];
    const out = normalizeIntimacyRecords(raw);
    expect(out.length).toBe(1);
    expect(out[0].id).toBe("my-id");
    expect(out[0].at).toBe(777);
    expect(out[0].pregnancyRisk).toBe("low");
    expect(normalizeIntimacyRecords("nope")).toEqual([]);
  });

  it("注入提示的词条含参与者/动作/体位/防护/尽兴/怀孕可能与「要有回应」的指令", () => {
    const rec = buildIntimacyRecord({ round: 4, partners: ["柳如烟"], acts: ["kiss", "foreplay", "vaginal"], positions: ["传教士"], protection: "none", climax: true, summary: "酣畅的一场" })!;
    const ctx = renderIntimacyContext([rec]);
    expect(ctx).toContain("亲密记忆");
    expect(ctx).toContain("第4轮");
    expect(ctx).toContain("与柳如烟");
    expect(ctx).toContain("亲吻");
    expect(ctx).toContain("爱抚前戏");
    expect(ctx).toContain("插入做爱");
    expect(ctx).toContain("体位：传教士");
    expect(ctx).toContain("无防护");
    expect(ctx).toContain("尽兴");
    expect(ctx).toContain("可能较高");
    expect(ctx).toContain("不要装作没发生");
    expect(ctx).toContain("别自行宣布已怀孕");
    expect(renderIntimacyContext([])).toBe("");
    expect(renderIntimacyContext(undefined)).toBe("");
  });

  it("parseGameOutput 抽出 ===亲密回执=== 段并从正文剥离；没有就是 null", () => {
    const raw = "她喘着气靠在你肩上。\n【情节进度：30%】\nRESULT|得手\nBEAT|两人缠了一场\n1. 继续\n2. 歇息\n===亲密回执===\nINTIMACY|{\"partners\":[\"柳如烟\"],\"acts\":[\"kiss\",\"vaginal\"],\"positions\":[\"传教士\"],\"protection\":\"none\",\"climax\":true,\"summary\":\"酣畅\"}\n";
    const out = parseGameOutput(raw);
    expect(out.intimacyRaw).toContain("\"partners\":[\"柳如烟\"]");
    expect(out.narrative).not.toContain("亲密回执");
    expect(out.narrative).not.toContain("INTIMACY|");
    expect(out.narrative).toContain("她喘着气靠在你肩上");
    const draft = parseIntimacyDraft(out.intimacyRaw!);
    expect(draft?.partners).toEqual(["柳如烟"]);

    const plain = parseGameOutput("普通的一轮。\nRESULT|未定\nBEAT|什么都没发生\n1. 走\n");
    expect(plain.intimacyRaw).toBeNull();
  });

  it("系统提示：含第 21 条亲密回执规则与注入的亲密记忆段，占位符被替换", () => {
    const ctx: any = {
      bookName: "测试书", chapterTitle: "第一章", outline: null, existingContent: null,
      characters: [], worldLore: [], previousTurns: [], entities: [], items: [],
      currentRound: 4, totalWords: 0, maxWords: 3000, plotProgress: 0,
      intimacySection: renderIntimacyContext([buildIntimacyRecord({ round: 3, partners: ["柳如烟"], acts: ["kiss", "vaginal"], positions: ["后入"], protection: "none", climax: true, summary: "昨夜的事" })!]),
    };
    const prompt = buildGameSystemPrompt(ctx);
    expect(prompt).toContain("亲密回执");
    expect(prompt).toContain("INTIMACY|");
    expect(prompt).toContain("positions");
    expect(prompt).toContain("climax");
    expect(prompt).toContain("亲密记忆");
    expect(prompt).toContain("与柳如烟");
    expect(prompt).toContain("体位：后入");
    expect(prompt).not.toContain("{intimacySection}");
    expect(prompt).not.toContain("{playerFreedomGuide}");
    // 注入的记忆是「之前发生过的」，不是本轮新回执
    expect(prompt).toContain("不要装作没发生");
  });

  it("会话扩展：intimacy 能落库往返，换章继承时带着走", () => {
    const rec = buildIntimacyRecord({ round: 2, partners: ["柳如烟"], acts: ["kiss", "anal"], positions: ["后入"], protection: "none", climax: true, summary: "后庭" })!;
    const ext = parseExtensions({ causality: [], declaredFacts: [], goals: [], intimacy: [rec] });
    expect(ext.intimacy?.length).toBe(1);
    expect(ext.intimacy![0].acts).toEqual(["kiss", "anal"]);
    const ser = serializeExtensions(ext);
    expect((ser.intimacy || []).length).toBe(1);
    const carried = inheritCrossChapterMemory(ext);
    expect(carried.intimacy?.length).toBe(1);
    expect(parseExtensions({ intimacy: "garbage" }).intimacy).toBeUndefined();
  });

  it("正文推断兜底：模型漏交回执时，从行动+正文认出亲吻/前戏/插入/体位/尽兴与防护", () => {
    const draft = inferIntimacyDraftFromText({
      actionText: "我们宽衣解带，拥吻着倒在床上，从亲吻、爱抚到交欢，酣畅淋漓地要了彼此一次又一次，直到两人都尽兴睡去。",
      narrative: "柳如烟红着脸，衣裳一件件落在床下。她把你按倒，骑在腰间……那夜两人都尽兴睡去。",
      partnerNames: ["柳如烟", "路人甲"],
    });
    expect(draft).not.toBeNull();
    expect(draft!.partners).toEqual(["柳如烟"]);
    expect(draft!.acts).toEqual(expect.arrayContaining(["kiss", "foreplay", "vaginal"]));
    expect(draft!.positions).toContain("女上");
    expect(draft!.climax).toBe(true);
    expect(draft!.protection).toBe("unknown");
    const rec = buildIntimacyRecord({ round: 3, ...draft!, inferred: true })!;
    expect(rec.pregnancyRisk).toBe("low");
    expect(rec.inferred).toBe(true);
    expect(renderIntimacyContext([rec])).toContain("来源：正文推断");
    // inferred 标记在序列化往返后仍在
    expect(normalizeIntimacyRecords([rec])[0].inferred).toBe(true);
  });

  it("正文推断兜底：只有亲吻也算一段记忆；没有出现任何在场角色名字或毫无亲密动作就不记", () => {
    const kiss = inferIntimacyDraftFromText({ actionText: "我低头吻上阿九的唇。", narrative: "阿九愣了一下，没有躲。", partnerNames: ["阿九"] });
    expect(kiss?.acts).toContain("kiss");
    expect(kiss?.acts).not.toContain("vaginal");
    expect(inferIntimacyDraftFromText({ actionText: "我低头吻了她。", narrative: "", partnerNames: ["阿九"] })).toBeNull();
    expect(inferIntimacyDraftFromText({ actionText: "我推门走进酒馆，向掌柜打听消息。", narrative: "掌柜摇头。", partnerNames: ["掌柜"] })).toBeNull();
    expect(inferIntimacyDraftFromText({ actionText: "", narrative: "", partnerNames: ["阿九"] })).toBeNull();
  });

  it("正文推断兜底：认得出群交、肛交、口交与无防护内射", () => {
    const d = inferIntimacyDraftFromText({
      actionText: "那一夜三人行，群交到天亮。",
      narrative: "阿九和小满一左一右缠着你，口交、肛交、内射，样样都来，最后三人都瘫软在床上。",
      partnerNames: ["阿九", "小满"],
    });
    expect(d).not.toBeNull();
    expect(d!.partners).toEqual(["阿九", "小满"]);
    expect(d!.acts).toEqual(expect.arrayContaining(["group", "oral", "anal"]));
    expect(d!.protection).toBe("none");
    const rec = buildIntimacyRecord({ round: 7, ...d! })!;
    expect(rec.pregnancyRisk).toBe("high");
  });

  it("正文推断兜底·防误报：翻书脊、递茶、搀扶之类普通触碰不算亲密（2026-12-19 真机踩过）", () => {
    const book = inferIntimacyDraftFromText({
      actionText: "夜深，我偷偷翻开了藏经阁第九层的《太阴真经》第一页，照着运功。",
      narrative: "你踩着那几片雪上去，指尖推门，门轴响了一声。你摸到最里那一架，指尖顺着一格格书脊滑下去，忽然停住。青鸾站在门外，探进半个身子来看。你手一抖，玉简差点滑脱，慌忙抱住。",
      partnerNames: ["阮白", "青鸾"],
    });
    expect(book).toBeNull();
    // 只有含糊的「前戏」词、没有任何脱衣/赤裸/亲吻/实质动作 → 也不记
    expect(inferIntimacyDraftFromText({ actionText: "我揉了揉太阳穴，叹了口气。", narrative: "青鸾探进半个身子，把茶放在桌上。", partnerNames: ["青鸾"] })).toBeNull();
    // 有明确宽衣又有前戏 → 该记
    const d = inferIntimacyDraftFromText({ actionText: "", narrative: "柳如烟与他宽衣解带，她轻轻爱抚着他的肩背，衣衫一件件落下。", partnerNames: ["柳如烟"] });
    expect(d?.acts).toContain("foreplay");
  });
});

describe("亲密记忆接线回归（防静默失效）", () => {
  const engineSrc = readFileSync(fileURLToPath(new URL("./game-engine.ts", import.meta.url)), "utf8");

  it("引擎：回合开始注入 ctx.intimacySection，回合结束写回 extForWrite，且进 mergeExtensions 合并白名单", () => {
    expect(engineSrc).toContain("ctx.intimacySection = renderIntimacyContext(parseExtensions(session.extensions).intimacy);");
    expect(engineSrc).toContain("intimacy: intimacyRecord ? appendIntimacyRecord(rawExt.intimacy ?? [], intimacyRecord) : rawExt.intimacy,");
    // 只写进 extForWrite 不够：落库走的是 mergeExtensions(freshExt, {…白名单…})，白名单漏了就会被静默丢掉（真机踩过）
    expect(engineSrc).toContain("intimacy: extForWrite.intimacy,");
  });
});

describe("v3.37.0：射精位置 ejaculation 与怀孕风险", () => {
  it("normalizeEjaculation：中英文别名归一，认不出当 unknown", () => {
    expect(normalizeEjaculation("inside")).toBe("inside");
    expect(normalizeEjaculation("内射")).toBe("inside");
    expect(normalizeEjaculation("射在体内")).toBe("inside");
    expect(normalizeEjaculation("outside")).toBe("outside");
    expect(normalizeEjaculation("体外")).toBe("outside");
    expect(normalizeEjaculation("none")).toBe("none");
    expect(normalizeEjaculation("啥也没写")).toBe("unknown");
    expect(normalizeEjaculation(undefined)).toBe("unknown");
  });

  it("pregnancyRiskFor：体外/没到那一步 → none；无防护 + 体内/不详 → high", () => {
    expect(pregnancyRiskFor(["vaginal"], "none", "inside")).toBe("high");
    expect(pregnancyRiskFor(["vaginal"], "none", "unknown")).toBe("high");
    expect(pregnancyRiskFor(["vaginal"], "none", "outside")).toBe("none");
    expect(pregnancyRiskFor(["vaginal"], "none", "none")).toBe("none");
    expect(pregnancyRiskFor(["vaginal"], "condom", "inside")).toBe("none");
    expect(pregnancyRiskFor(["vaginal"], "unknown", "inside")).toBe("low");
    expect(pregnancyRiskFor(["kiss"], "none", "inside")).toBe("none");
  });

  it("parseIntimacyDraft / buildIntimacyRecord 带上 ejaculation 并影响 pregnancyRisk", () => {
    const d = parseIntimacyDraft('{"partners":["柳如烟"],"acts":["vaginal"],"protection":"none","ejaculation":"outside","climax":true,"summary":"体外"}');
    expect(d!.ejaculation).toBe("outside");
    const rec = buildIntimacyRecord({ round: 3, ...d });
    expect(rec!.ejaculation).toBe("outside");
    expect(rec!.pregnancyRisk).toBe("none");
    const inside = buildIntimacyRecord({ round: 4, partners: ["柳如烟"], acts: ["vaginal"], protection: "none", ejaculation: "inside", climax: true });
    expect(inside!.pregnancyRisk).toBe("high");
  });

  it("正文推断：写到内射/灌满 → ejaculation=inside；只写体外 → outside", () => {
    const a = inferIntimacyDraftFromText({ narrative: "柳如烟搂着他，做爱到高潮，内射，灌满。", partnerNames: ["柳如烟"] });
    expect(a!.ejaculation).toBe("inside");
    const recA = buildIntimacyRecord({ round: 1, ...a, inferred: true })!;
    expect(recA.pregnancyRisk).toBe("high");
    const b = inferIntimacyDraftFromText({ narrative: "柳如烟与他翻云覆雨，射在外面。", partnerNames: ["柳如烟"] });
    expect(b!.ejaculation).toBe("outside");
    expect(buildIntimacyRecord({ round: 2, ...b, inferred: true })!.pregnancyRisk).toBe("none");
  });

  it("注入的亲密记忆里带射精位置；旧的没有该字段的记录照常渲染", () => {
    const rec = buildIntimacyRecord({ round: 5, partners: ["柳如烟"], acts: ["vaginal"], protection: "none", ejaculation: "inside", climax: true, summary: "厢房" })!;
    const ctx = renderIntimacyContext([rec]);
    expect(ctx).toContain("射在体内");
    expect(renderIntimacyContext([rec])).toContain("怀孕可能");
  });

  it("系统提示：第 21 条回执格式已含 ejaculation；怀孕规则写明概率可调与血脉存疑", () => {
    const prompt = buildGameSystemPrompt({ bookName: "测试书", chapterTitle: "第一章", characters: [], worldLore: [], previousTurns: [], entities: [], items: [], currentRound: 1, totalWords: 0, maxWords: 3000, plotProgress: 0 } as any);
    expect(prompt).toContain('"ejaculation":"inside"');
    expect(prompt).toContain("ejaculation：inside 射在体内");
    expect(prompt).toContain("「？？」");
    expect(prompt).toContain("家庭面板里可调的怀孕概率");
    expect(prompt).not.toContain("无防护的插入/群交只会记为「有怀孕可能」");
  });
});