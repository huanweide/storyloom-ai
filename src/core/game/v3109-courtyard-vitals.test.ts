import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import {
  acceptHandover,
  applyCourtyardRestToSheets,
  buildCourtyardBoard,
  courtyardRestPlan,
  emptyCourtyardState,
  moveResidentIn,
  previewCourtyardRest,
  readSheetVitals,
  restInCourtyard,
} from "./courtyard";

function settledWith(residents: Array<{ name: string; roomId: string }> = []) {
  let s = acceptHandover(emptyCourtyardState({ name: "周伯", role: "受托转交钥匙的人" }), 2, "阮白", "s");
  for (const r of residents) s = moveResidentIn(s, r.name, r.roomId, 2).state;
  return s;
}

/** 试玩本阮白的真实形状：没有 status，只有 trainingState（刚被调教过，体力只剩 23）。 */
const ruanbai = () => ({
  name: "阮白",
  trainingState: { health: 100, stamina: 23, mood: 50, fainted: false },
});

describe("v3.109.0 庭院气血联动 · 读同一份数值", () => {
  it("没有 status 时对外气血/心境回退到训练状态（试玩本阮白显示 100 / 50 / 体力 23，不再是 —）", () => {
    const v = readSheetVitals(ruanbai());
    expect(v.hp).toBe(100);
    expect(v.health).toBe(100);
    expect(v.stamina).toBe(23);
    expect(v.spirit).toBe(50);
    expect(v.moodNum).toBe(50);
    expect(v.mood).toBe("");
    expect(v.fainted).toBe(false);
  });

  it("有 status 时以角色卡对外数值为准（外界角色卡、主推演读的就是这一份）", () => {
    const v = readSheetVitals({
      status: { hp: 40, spirit: 35, mood: "微倦" },
      trainingState: { health: 70, stamina: 60, mood: 55, fainted: true },
    });
    expect(v.hp).toBe(40);
    expect(v.spirit).toBe(35);
    expect(v.health).toBe(70);
    expect(v.stamina).toBe(60);
    expect(v.mood).toBe("微倦");
    expect(v.fainted).toBe(true);
  });
});

describe("v3.109.0 庭院歇一轮 · 主角角色卡两边一起恢复", () => {
  it("试玩本阮白：对外 status.hp/spirit 与地牢 trainingState.health/stamina/mood 同步写回，且不虚报满值增益", () => {
    const state = settledWith();
    const sheets = { 阮白: ruanbai() };
    const done = applyCourtyardRestToSheets(sheets, state, { me: "阮白", round: 7 });
    // 主角气血已经 100：真实增量是 0；心境 50→66；体力 23→51
    expect(done.me.hpGain).toBe(0);
    expect(done.me.spiritGain).toBe(16);
    expect(done.me.staminaGain).toBe(28);
    expect(done.me.hpBefore).toBe(100);
    expect(done.me.hpAfter).toBe(100);
    expect(done.me.spiritBefore).toBe(50);
    expect(done.me.spiritAfter).toBe(66);
    expect(done.me.staminaBefore).toBe(23);
    expect(done.me.staminaAfter).toBe(51);

    const next = done.sheets["阮白"];
    expect(next.status).toMatchObject({ hp: 100, spirit: 66, mood: "松快", restedAtRound: 7 });
    expect(next.trainingState).toMatchObject({ health: 100, stamina: 51, mood: 66, fainted: false });
    // 纯函数：原卡不被改
    expect((sheets["阮白"] as any).status).toBeUndefined();
    expect((sheets["阮白"] as any).trainingState.stamina).toBe(23);
  });

  it("气血/心境有缺口时 status 与 trainingState 同时上涨（双修、角色卡、主推演、地牢都看到同一轮恢复）", () => {
    const state = settledWith();
    const sheets = {
      阮白: {
        name: "阮白",
        status: { hp: 40, spirit: 35, desire: 30, injury: "手臂擦伤" },
        trainingState: { health: 70, stamina: 60, mood: 55, fainted: false },
      },
    };
    const done = applyCourtyardRestToSheets(sheets, state, { me: "阮白", round: 3 });
    expect(done.me.hpGain).toBe(22);
    expect(done.me.spiritGain).toBe(16);
    expect(done.me.staminaGain).toBe(28);
    const next = done.sheets["阮白"];
    expect(next.status).toMatchObject({ hp: 62, spirit: 51, desire: 30, injury: "手臂擦伤", mood: "松快" });
    expect(next.trainingState).toMatchObject({ health: 92, stamina: 88, mood: 71 });
  });

  it("全都满时真实增量为 0（界面不会假装回血）", () => {
    const state = settledWith();
    const sheets = {
      阮白: {
        name: "阮白",
        status: { hp: 100, spirit: 100 },
        trainingState: { health: 100, stamina: 100, mood: 100, fainted: false },
      },
    };
    const done = applyCourtyardRestToSheets(sheets, state, { me: "阮白", round: 4 });
    expect(done.me.hpGain).toBe(0);
    expect(done.me.spiritGain).toBe(0);
    expect(done.me.staminaGain).toBe(0);
  });

  it("昏倒的人歇一整觉自然醒转：体力至少回到 26 并解除昏迷", () => {
    const state = settledWith();
    const sheets = {
      阮白: {
        name: "阮白",
        status: { hp: 32, spirit: 20 },
        trainingState: { health: 35, stamina: 4, mood: 30, fainted: true },
      },
    };
    const done = applyCourtyardRestToSheets(sheets, state, { me: "阮白", round: 9 });
    expect(done.me.faintedCleared).toBe(true);
    expect(done.me.staminaAfter).toBeGreaterThanOrEqual(26);
    expect(done.sheets["阮白"].trainingState.fainted).toBe(false);
    expect(done.sheets["阮白"].trainingState.stamina).toBe(32);
    expect(done.me.hpGain).toBe(22);
    expect(done.sheets["阮白"].status.hp).toBe(54);
  });

  it("有人同住时主角回得更多（气血 30 / 心境 24 / 体力 36），预览与实际一致", () => {
    const alone = settledWith();
    const company = settledWith([{ name: "柳姨", roomId: "main" }]);
    expect(courtyardRestPlan(alone)).toMatchObject({ hasCompany: false, hp: 22, spirit: 16, stamina: 28 });
    expect(courtyardRestPlan(company)).toMatchObject({ hasCompany: true, hp: 30, spirit: 24, stamina: 36 });

    const ruan = {
      name: "阮白",
      status: { hp: 40, spirit: 35 },
      trainingState: { health: 70, stamina: 40, mood: 55, fainted: false },
    };
    const preview = previewCourtyardRest(ruan, company);
    expect(preview).toEqual({ hp: 30, spirit: 24, stamina: 36 });
    const done = applyCourtyardRestToSheets({ 阮白: ruan }, company, { me: "阮白", round: 5 });
    expect({ hp: done.me.hpGain, spirit: done.me.spiritGain, stamina: done.me.staminaGain }).toEqual(preview);
    const restPlan = restInCourtyard(company, { round: 5 });
    expect(restPlan.hpGain).toBe(30);
    expect(restPlan.spiritGain).toBe(24);
    expect(restPlan.staminaGain).toBe(36);
  });
});

describe("v3.109.0 同住的外界角色也一起恢复（按房间得不同照拂）", () => {
  const guest = (name: string, patch: Record<string, any> = {}) => ({
    name,
    status: { hp: 40, spirit: 20, mood: "倦" },
    trainingState: { health: 50, stamina: 40, mood: 30, fainted: false },
    relationState: { imprisoned: true },
    ...patch,
  });

  it("正屋回气更多、西厢心境更稳：同住者写回同一份角色卡", () => {
    const state = settledWith([
      { name: "柳姨", roomId: "main" },
      { name: "沈老三", roomId: "west" },
      { name: "无面郎", roomId: "east" },
    ]);
    const sheets = {
      阮白: ruanbai(),
      柳姨: guest("柳姨"),
      沈老三: guest("沈老三"),
      无面郎: guest("无面郎"),
    };
    const done = applyCourtyardRestToSheets(sheets, state, { me: "阮白", round: 11 });
    expect(done.residents.map((r) => r.name)).toEqual(["柳姨", "无面郎", "沈老三"]);
    const liu = done.residents.find((r) => r.name === "柳姨")!;
    const shen = done.residents.find((r) => r.name === "沈老三")!;
    expect(liu.roomId).toBe("main");
    expect(liu.hpGain).toBe(26);
    expect(liu.staminaGain).toBe(30);
    expect(liu.spiritGain).toBe(14);
    expect(shen.roomId).toBe("west");
    expect(shen.hpGain).toBe(16);
    expect(shen.spiritGain).toBe(22);
    expect(shen.spiritGain).toBeGreaterThan(liu.spiritGain);
    expect(liu.hpGain).toBeGreaterThan(shen.hpGain);

    // 柳姨：status 与 trainingState 都写回，地牢/主推演/角色卡都能看到
    expect(done.sheets["柳姨"].status).toMatchObject({ hp: 66, spirit: 34, mood: "松快", restedAtRound: 11 });
    expect(done.sheets["柳姨"].trainingState).toMatchObject({ health: 76, stamina: 70, mood: 44 });
    expect(done.sheets["沈老三"].status).toMatchObject({ hp: 56, spirit: 42 });
    // 主角自己也在结果里
    expect(done.me.spiritGain).toBe(24);
    // 原卡未被改动
    expect((sheets["柳姨"] as any).status.hp).toBe(40);
  });

  it("从没训练状态/status 的住客：按地牢默认基线建立并恢复，之后在地牢里就是这组数", () => {
    const state = settledWith([{ name: "柳姨", roomId: "main" }]);
    const sheets = { 阮白: ruanbai(), 柳姨: { name: "柳姨", relationState: { imprisoned: true } } };
    const done = applyCourtyardRestToSheets(sheets, state, { me: "阮白", round: 6 });
    const liu = done.residents[0];
    expect(liu.skipped).toBeFalsy();
    expect(liu.staminaGain).toBe(20); // 80 → 100 封顶，真实增量 20
    expect(done.sheets["柳姨"].trainingState).toMatchObject({ health: 100, stamina: 100, mood: 64, fainted: false });
    expect(done.sheets["柳姨"].status).toMatchObject({ hp: 100, spirit: 64, mood: "松快", restedAtRound: 6 });
  });

  it("没有角色卡/已死的住客跳过，不凭空造卡；住客昏倒同样醒转", () => {
    const state = settledWith([
      { name: "阿翠", roomId: "east" },
      { name: "亡者", roomId: "main" },
    ]);
    const sheets = {
      阮白: ruanbai(),
      阿翠: { name: "阿翠", trainingState: { health: 30, stamina: 3, mood: 20, fainted: true }, status: { hp: 20, spirit: 15 } },
      亡者: { name: "亡者", dead: true, relationState: { dead: true } },
    };
    const done = applyCourtyardRestToSheets(sheets, state, { me: "阮白", round: 8 });
    const a = done.residents.find((r) => r.name === "阿翠")!;
    expect(a.faintedCleared).toBe(true);
    expect(a.skipped).toBeFalsy();
    expect(done.sheets["阿翠"].trainingState.fainted).toBe(false);
    expect(done.sheets["阿翠"].trainingState.stamina).toBeGreaterThanOrEqual(26);
    const dead = done.residents.find((r) => r.name === "亡者")!;
    expect(dead.skipped).toBe(true);
    expect(dead.hpGain).toBe(0);
    expect((done.sheets["亡者"] as any).status).toBeUndefined();

    const missing = applyCourtyardRestToSheets({ 阮白: ruanbai() }, settledWith([{ name: "无名", roomId: "west" }]), { me: "阮白", round: 2 });
    expect(missing.residents[0].skipped).toBe(true);
    expect(missing.sheets["无名"]).toBeUndefined();
  });
});

describe("v3.109.0 主推演庭院近况板", () => {
  it("未接房契时返回空串，不污染提示词", () => {
    expect(buildCourtyardBoard(emptyCourtyardState(), {})).toBe("");
  });

  it("已立足：写出院名、主事、同住者与房间、主角此刻真实气力、歇息次数与待办支线", () => {
    const state = restInCourtyard(settledWith([{ name: "柳姨", roomId: "main" }]), { round: 4 }).state;
    const board = buildCourtyardBoard(
      state,
      {
        阮白: { status: { hp: 84, spirit: 70 }, trainingState: { health: 84, stamina: 51, mood: 70, fainted: false } },
        柳姨: {},
      },
      "阮白",
    );
    expect(board).toContain("## 庭院近况");
    expect(board).toContain("竹影小院");
    expect(board).toContain("周伯");
    expect(board).toContain("柳姨住正屋");
    expect(board).toContain("主角阮白此刻：气血 84/100，心境/灵力 70/100，体力 51/100");
    expect(board).toContain("已在院里歇过 1 轮");
    expect(board).toContain("待办支线");
    expect(board).not.toContain("undefined");
    expect(board).not.toContain("院里还空着");
  });

  it("没人同住时如实写空着；主角昏睡会写明", () => {
    const board = buildCourtyardBoard(settledWith(), { 阮白: { status: { hp: 30, spirit: 40 }, trainingState: { health: 30, stamina: 5, mood: 40, fainted: true } } }, "阮白");
    expect(board).toContain("院里还空着");
    expect(board).toContain("此刻昏睡着");
  });
});

describe("v3.109.0 接线守卫（路由 / 主推演 / 面板）", () => {
  const read = (p: string) => fs.readFileSync(path.join(process.cwd(), p), "utf8");

  it("庭院路由：一次写回主角与同住者，用落库后的 sheets 构建视图，返回真实增量", () => {
    const src = read("src/app/api/game/world/courtyard/route.ts");
    expect(src).toContain("applyCourtyardRestToSheets(");
    expect(src).toContain("const updatedSheets = written.sheets as Record<string, Rec>;");
    expect(src).toContain("hpGain: meReport.hpGain,");
    expect(src).toContain("residentReports: applied.residents,");
    expect(src).toContain("restPreview:");
    expect(src).toContain("residentDetails,");
    expect(src).toContain("previewCourtyardRest(meSheet, state)");
    expect(src).not.toContain("...(newHp != null ? { hp: newHp } : {})");
  });

  it("主推演：上下文类型、引擎赋值与提示词注入三处都接上 courtyardBoard", () => {
    expect(read("src/core/game/types.ts")).toContain("courtyardBoard?: string;");
    const engine = read("src/core/game/game-engine.ts");
    expect(engine).toContain('import { buildCourtyardBoard, normalizeCourtyardState } from "./courtyard";');
    expect(engine).toContain("ctx.courtyardBoard = buildCourtyardBoard(");
    expect(read("src/core/game/game-prompts.ts")).toContain("+ (ctx.courtyardBoard ? `\\n\\n${ctx.courtyardBoard}` : \"\")");
  });

  it("庭院面板与样式：月夜竹影新皮、三条气力条与收成条都在，旧羊皮纸顶栏覆盖不残留", () => {
    const panel = read("src/components/game/saga/CourtyardPanel.tsx");
    expect(panel).toContain('className="cy-scene" aria-hidden="true"');
    expect(panel).toContain("<BambooGrove />");
    expect(panel).toContain("<VitalBar label=\"气血\"");
    expect(panel).toContain("<VitalBar label=\"心境\"");
    expect(panel).toContain("<VitalBar label=\"体力\"");
    expect(panel).toContain("className=\"cy-rest-report\"");
    expect(panel).toContain("restPreview?: { hp: number; spirit: number; stamina: number }");
    expect(panel).toContain("residentDetails?: CyResidentDetail[]");
    expect(panel).toContain("const parts: string[] = [];");
    // 旧版「hpGain 是计划值」的提示拼接已删
    expect(panel).not.toContain("hpGain != null ? `，气血 +${j.hpGain} 心境 +${j.spiritGain}` : \"\"");
    expect(panel).not.toContain("style={{ background: \"rgba(243,232,207,.97)\"");

    const css = read("src/styles/courtyard.css");
    expect(css).toContain(".cy-moon {");
    expect(css).toContain(".cy-bamboo-l {");
    expect(css).toContain(".cy-lantern-l {");
    expect(css).toContain("url(\"/game/ward/town-street.jpg\")");
    expect(css).toContain("html.theme-yunbi .cy-shell .cy-top");
    expect(css).toContain("@media (prefers-reduced-motion: reduce)");
    expect(css).toContain(".cy-rest-report {");
    // 旧主题覆盖把顶栏钉成羊皮纸：新皮必须是夜色玻璃
    expect(css).not.toContain("rgba(243,232,207,.97)");
    // 纸本主题会把所有圆角归零（globals.css [data-game-theme="paper"] *）：面板自带豁免，月轮/灯笼/卡片恢复圆角
    expect(css).toContain('[data-game-theme="paper"] .cy-shell .cy-moon');
    expect(css).toContain('[data-game-theme="paper"] .cy-shell .cy-lantern { border-radius: 48% 48% 44% 44% / 40% 40% 60% 60% !important; }');
    // 歇过后的禁用按钮不能靠叠透明度压到看不见字
    expect(css).toContain(".cy-rest-btn:disabled {");
    expect(css).toContain("color: #d9c8a8;");
  });
});
