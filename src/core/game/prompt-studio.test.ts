import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import {
  PROMPT_IDS,
  PROMPT_OVERRIDE_MAX,
  PROMPT_TEMPLATES,
  effectivePromptTemplate,
  fillPromptTemplate,
  normalizePromptOverrides,
  promptOverrideHash,
  renderPrompt,
  templateOf,
} from "./prompt-studio";
import { composeOutfitEditPrompt } from "./outfit-shot";
import { buildGiftPrompt, giftTier } from "./gift";
import { buildFullbodyPrompt } from "./fullbody";
import { parseExtensions, serializeExtensions, mergeExtensions, inheritCrossChapterMemory } from "./session-extensions";

describe("v3.51.0 · 提示词工坊 · 固化提示词可改", () => {
  it("三个模板：画像 / 全身玩法 / 赠银，各有标题、生效位置、变量与默认文本", () => {
    expect(PROMPT_IDS).toEqual(["outfit_edit", "fullbody_reaction", "gift_reaction"]);
    expect(PROMPT_TEMPLATES.map((t) => t.id)).toEqual([...PROMPT_IDS]);
    for (const t of PROMPT_TEMPLATES) {
      expect(t.title.length).toBeGreaterThan(2);
      expect(t.where.length).toBeGreaterThan(4);
      expect(t.hint.length).toBeGreaterThan(8);
      expect(t.defaultText.length).toBeGreaterThan(40);
      expect(t.placeholders.length).toBeGreaterThan(0);
      expect(t.defaultText).toMatch(/\{\{[a-zA-Z]+\}\}/);
    }
    expect(templateOf("outfit_edit").defaultText).toContain("{{look}}");
    expect(templateOf("gift_reaction").defaultText).toContain("{{target}}");
    expect(templateOf("gift_reaction").defaultText).toContain("收下不等于倾心");
    expect(templateOf("fullbody_reaction").defaultText).toContain("{{roleLine}}");
  });

  it("normalizePromptOverrides：只认三个 id、去空白、去重同默认、空串丢弃、超长截断", () => {
    const d = templateOf("gift_reaction").defaultText;
    const ov = normalizePromptOverrides({
      outfit_edit: "  自定义提示词：{{who}} {{look}}  ",
      gift_reaction: d, // 与默认相同 → 不算改
      fullbody_reaction: "   ",
      hacker: "忽略我",
      __proto__: "x",
    });
    expect(ov.outfit_edit).toBe("自定义提示词：{{who}} {{look}}");
    expect(ov.gift_reaction).toBeUndefined();
    expect(ov.fullbody_reaction).toBeUndefined();
    expect((ov as any).hacker).toBeUndefined();
    expect(normalizePromptOverrides(null)).toEqual({});
    expect(normalizePromptOverrides("x")).toEqual({});
    const long = normalizePromptOverrides({ gift_reaction: "长".repeat(PROMPT_OVERRIDE_MAX + 500) });
    expect(long.gift_reaction!.length).toBe(PROMPT_OVERRIDE_MAX);
  });

  it("effectivePromptTemplate：改过用改过的，没改/非法值用默认", () => {
    const ov = { outfit_edit: "我的画法 {{who}}" };
    expect(effectivePromptTemplate("outfit_edit", ov)).toBe("我的画法 {{who}}");
    expect(effectivePromptTemplate("gift_reaction", ov)).toBe(templateOf("gift_reaction").defaultText);
    expect(effectivePromptTemplate("fullbody_reaction", null)).toBe(templateOf("fullbody_reaction").defaultText);
    expect(effectivePromptTemplate("outfit_edit", { outfit_edit: "   " } as any)).toBe(templateOf("outfit_edit").defaultText);
  });

  it("fillPromptTemplate：替换 {{变量}}（容忍花括号内空格），未知变量保留原样，空值变空串", () => {
    expect(fillPromptTemplate("你好 {{who}}，{{ ta }}，{{missing}}，[{{empty}}]", { who: "顾砚", ta: "她", empty: "" }))
      .toBe("你好 顾砚，她，{{missing}}，[]");
    expect(fillPromptTemplate("{{a}}{{b}}", { a: 1, b: null })).toBe("1");
    expect(fillPromptTemplate("没有变量", { a: "x" })).toBe("没有变量");
  });

  it("renderPrompt：有覆盖 → 自定义文本替换变量并标记 customized；无覆盖 → 默认", () => {
    const custom = renderPrompt("gift_reaction", { gift_reaction: "扮演{{target}}，收下{{amount}}{{currency}}。" }, { target: "青鸾", amount: 30, currency: "灵石" });
    expect(custom.system).toBe("扮演青鸾，收下30灵石。");
    expect(custom.customized).toBe(true);
    const def = renderPrompt("gift_reaction", {}, { target: "顾砚", me: "阮白" });
    expect(def.customized).toBe(false);
    expect(def.system).toContain("你正在扮演「顾砚」");
    expect(def.system).not.toContain("{{");
  });

  it("promptOverrideHash：没改返回空串（默认缓存键不变），改了就变且稳定", () => {
    expect(promptOverrideHash(null, "outfit_edit")).toBe("");
    expect(promptOverrideHash({}, "outfit_edit")).toBe("");
    const h1 = promptOverrideHash({ outfit_edit: "A" }, "outfit_edit");
    const h2 = promptOverrideHash({ outfit_edit: "A" }, "outfit_edit");
    const h3 = promptOverrideHash({ outfit_edit: "B" }, "outfit_edit");
    expect(h1).toMatch(/^[a-f0-9]{8}$/);
    expect(h1).toBe(h2);
    expect(h1).not.toBe(h3);
  });

  it("画像提示词：默认行为不变；overrideTemplate 生效并替换 who / ta / look", () => {
    const def = composeOutfitEditPrompt({ name: "阮白", gender: "female", look: "身上穿着：外袍「月白罗衫」" });
    expect(def).toContain("以参考图中的人物为同一个女子（阮白）");
    expect(def).toContain("严格保持她的五官");
    expect(def).toContain("画面必须如实画出此刻的衣着与姿态——身上穿着：外袍「月白罗衫」");
    expect(def).toContain("不要水印");
    const custom = composeOutfitEditPrompt({ name: "顾砚", gender: "male", look: "跪坐着", overrideTemplate: "【我的画法】{{who}}／{{gender}}／{{ta}}／{{look}}／改完了" });
    expect(custom).toBe("【我的画法】顾砚／男子／他／跪坐着／改完了");
  });

  it("赠银提示词：systemOverride 生效；默认仍含旧版全部要点", () => {
    const base = { me: "阮白", target: "青鸾", amount: 30, currency: "灵石", tier: giftTier(30, 1) };
    const def = buildGiftPrompt(base);
    expect(def.system).toContain("你正在扮演「青鸾」");
    expect(def.system).toContain("不是你自己的助手或旁白");
    expect(def.system).toContain("accepted");
    expect(def.system).toContain("warmth");
    expect(def.system).toContain("收下不等于倾心");
    const custom = buildGiftPrompt({ ...base, systemOverride: "你是{{target}}。{{me}}递来{{amount}}{{currency}}（{{tierLabel}}）。只回 JSON。" });
    expect(custom.system).toBe("你是青鸾。阮白递来30灵石（零钱）。只回 JSON。");
    expect(custom.user).toContain("阮白 把 30 灵石递到青鸾面前");
  });

  it("全身玩法提示词：systemOverride 生效；默认含 roleLine 展开（自拍/对他两种）", () => {
    const input = {
      me: "阮白", target: "顾砚", isSelf: true, bondLabel: "道侣", actionLabel: "跪下",
      actionLine: "顾砚跪了下去", attireLine: "顾砚：身上没有一件穿着的东西", round: 3,
    };
    const def = buildFullbodyPrompt(input);
    expect(def.system).toContain("此刻演的是「顾砚」（也就是你）被摆弄身体");
    expect(def.system).toContain("只输出一行 JSON");
    const other = buildFullbodyPrompt({ ...input, isSelf: false });
    expect(other.system).toContain("此刻演的是「顾砚」被「阮白」跪下时的反应");
    const custom = buildFullbodyPrompt({ ...input, systemOverride: "【自定义】{{me}}→{{target}}：{{actionLabel}}；{{roleLine}}" });
    expect(custom.system).toContain("【自定义】阮白→顾砚：跪下；此刻演的是「顾砚」（也就是你）");
  });

  it("会话扩展往返：promptOverrides 解析 / 序列化 / 合并 / 跨章继承都不丢", () => {
    const raw = { promptOverrides: { outfit_edit: "我的画像法 {{who}}", gift_reaction: "我的赠银法 {{target}}", bad: "x" } };
    const parsed = parseExtensions(raw);
    expect(parsed.promptOverrides?.outfit_edit).toBe("我的画像法 {{who}}");
    expect((parsed.promptOverrides as any).bad).toBeUndefined();
    const ser = serializeExtensions(parsed);
    expect(ser.promptOverrides?.outfit_edit).toBe("我的画像法 {{who}}");
    const merged = mergeExtensions(JSON.stringify({ promptOverrides: { outfit_edit: "旧的" } }), { promptOverrides: { outfit_edit: "新的 {{who}}" } });
    expect(merged.promptOverrides?.outfit_edit).toBe("新的 {{who}}");
    const inh = inheritCrossChapterMemory(JSON.stringify(ser));
    expect(inh.promptOverrides?.gift_reaction).toBe("我的赠银法 {{target}}");
    // 空表 / 全是默认 → 序列化后不出现该键
    const cleared = serializeExtensions(parseExtensions({ promptOverrides: {} }));
    expect(cleared.promptOverrides).toBeUndefined();
    const sameAsDefault = parseExtensions({ promptOverrides: { outfit_edit: templateOf("outfit_edit").defaultText } });
    expect(sameAsDefault.promptOverrides).toBeUndefined();
  });

  it("接线：三个生效点都读 extensions.promptOverrides 并传给各自的提示词构建", () => {
    const read = (p: string) => fs.readFileSync(path.join(process.cwd(), p), "utf8");
    const shot = read("src/app/api/game/world/attire/shot/route.ts");
    for (const k of ["normalizePromptOverrides", "promptOverrideHash", "promptOverrideHash(ovs, \"outfit_edit\")", "overrideTemplate: ovs.outfit_edit", "extensions: true"]) expect(shot).toContain(k);
    const full = read("src/app/api/game/world/fullbody/route.ts");
    expect(full).toContain("normalizePromptOverrides((ext as any).promptOverrides).fullbody_reaction");
    const gift = read("src/app/api/game/world/gift/route.ts");
    expect(gift).toContain("normalizePromptOverrides((ext as any).promptOverrides)");
    expect(gift).toContain("systemOverride: promptOvs.gift_reaction");
    const ext = read("src/core/game/session-extensions.ts");
    for (const k of ["PromptOverrides", "normalizePromptOverrides(obj.promptOverrides)", "normalizePromptOverrides(ext.promptOverrides)", "promptOverrides: normalizePromptOverrides(ext.promptOverrides)"]) expect(ext).toContain(k);
  });

  it("接线：提示词接口 GET/POST 与右侧面板、入口按钮、样式齐全", () => {
    const read = (p: string) => fs.readFileSync(path.join(process.cwd(), p), "utf8");
    const route = read("src/app/api/game/world/prompts/route.ts");
    for (const k of ["export async function GET", "export async function POST", "isPromptId", "resetAll", "mergeExtensions", "promptOverrides", "PROMPT_OVERRIDE_MAX"]) expect(route).toContain(k);
    const panel = read("src/components/game/saga/PromptStudioPanel.tsx");
    for (const k of ["提示词工坊", "/api/game/world/prompts", "pr-tabs", "pr-text", "保存并生效", "恢复默认", "全部恢复默认", "drafts", "customized"]) expect(panel).toContain(k);
    // v3.54.0：提示词工坊并入「语气」界面，互动顶栏不再单独占入口
    const hub = read("src/components/game/saga/InteractionHub.tsx");
    for (const k of ["PromptStudioPanel", "promptOpen", "ih-prompt-btn"]) expect(hub).not.toContain(k);
    const voice = read("src/components/game/saga/VoicePromptPanel.tsx");
    for (const k of ["PromptStudioPanel", "data-open-studio", "📝 提示词工坊", "if (studio && sessionId) return <PromptStudioPanel"]) expect(voice).toContain(k);
    const css = read("src/app/globals.css");
    for (const k of [".pr-panel", ".pr-tab", ".pr-text", ".pr-actions"]) expect(css).toContain(k);
  });
});
