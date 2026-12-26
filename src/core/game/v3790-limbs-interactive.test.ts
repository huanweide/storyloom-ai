import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

/**
 * v3.79.0 → 3D 玩偶版：妆阁『肢体』区可互动。
 * 点手脚 / 臂 / 腿（纯悬浮、无红点）→ 直接选攻击部位并开手法坞（废掉 / 砍下 / 折断 / 贯穿）→ 下手；
 * 伤口写回后端后，3D 玩偶跟着变：整条胳膊/腿骨骼缩到 0 消失、手/脚只消失远端、废掉缩一截、折断/贯穿挂断/废/折/穿小标。
 */
const ROOT = path.resolve(__dirname, "../../..");
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), "utf8").replace(/\r\n/g, "\n");

describe("妆阁肢体 3D 玩偶可互动 + 砍肢可见", () => {
  const src = read("src/components/game/saga/LimbFigure.tsx");
  const ui = read("src/components/game/saga/AttirePanel.tsx");
  const css = read("src/app/globals.css");

  it("八个部位：左右臂/手/腿/脚映射到男女各自骨骼，悬浮就近拾取、无红点按钮", () => {
    expect(src).toContain('const PARTS: PartId[] = ["leftArm", "leftHand", "rightArm", "rightHand", "leftLeg", "leftFoot", "rightLeg", "rightFoot"]');
    expect(src).toContain("J_Bip_${prefix}_${arm ? \"UpperArm\" : \"UpperLeg\"}");
    expect(src).toContain("upperarm_${s}");
    expect(src).toContain("hand_${s}");
    expect(src).toContain("thigh_${s}");
    expect(src).toContain("foot_${s}");
    expect(src).toContain("const zoneAt = (clientX: number, clientY: number): PartId | null");
    expect(src).toContain("const hit = zoneAt(e.clientX, e.clientY);");
    expect(src).toContain("if (hit) pickRef.current?.(hit);");
    expect(src).toContain('dom.style.cursor = hit ? "pointer" : "grab"');
    expect(src).toContain('mount.dataset.hoverPart = hit || ""');
    expect(src).not.toContain("atl-hot-dot");
    expect(src).not.toContain("data-hot-part");
    expect(src).not.toContain("HOT_POS");
  });

  it("点玩偶即选部位：调 onPickPart，妆阁同时开攻击模式并写 atkPart，与右侧按钮状态一致", () => {
    expect(src).toContain("onPickPart?: (id: string) => void");
    expect(src).toContain("pickRef.current = onPickPart");
    expect(ui).toContain("onPickPart={(id) => { if (!attackBlocked) { setAtkWay(true); setAtkPart(id); } }}");
    expect(ui).toContain("attackMode={atkWay}");
    expect(ui).toContain("attackPart={atkPart}");
    expect(ui).toContain("wounds={attire.wounds || []}");
  });

  it("手法坞：图上直接列手法 + 下手按钮，与右侧共用同一套 ATTACK_METHODS/customMethods 和 atkMethod", () => {
    expect(ui).toContain("methods={[...ATTACK_METHODS, ...customMethods]}");
    expect(ui).toContain("onPickMethod={(id) => setAtkMethod(id)}");
    expect(ui).toContain("onAttack={() => void runAttack()}");
    expect(src).toContain('className={`atl-atk-method atl-atk-${m.kind}${methodId === m.id ? " is-on" : ""}`}');
    expect(src).toContain('className="atl-atk-go"');
    expect(src).toContain("onClick={() => onAttack?.()}");
    expect(src).toContain('{busy ? "下手…" : activeLabel ?');
    expect(ui).toContain("busy={atkBusy || busy}");
  });

  it("伤口上屏：整肢 sever → 上段骨骼缩到 .001；手/脚 sever → 只缩远端；废掉 → 缩到 .74；折断/贯穿/所有伤口挂断/废/折/穿小标；伤口来自 attire.wounds", () => {
    expect(src).toContain('import type { AttireWound } from "@/core/game/attire"');
    expect(src).toContain('if (main?.kind === "sever") {');
    expect(src).toContain('scaleBone(upper, 0.001);');
    expect(src).toContain('else if (distal?.kind === "sever") {');
    expect(src).toContain('scaleBone(handOrFoot, 0.001);');
    expect(src).toContain('else if (main?.kind === "cripple" || distal?.kind === "cripple") {');
    expect(src).toContain("scaleBone(lower, 0.74);");
    expect(src).toContain('const KIND_MARK: Record<string, string> = { sever: "断", cripple: "废", break: "折", pierce: "穿" };');
    expect(src).toContain('data-injured={hurt ? "1" : "0"}');
    expect(src).toContain('className="atl-wound-badge"');
    expect(src).not.toContain("/api/");
  });

  it("无红点、无覆盖：正常的裸体上不渲染任何按钮/圆点；只有已存在的伤口才渲染断/废/折/穿小标", () => {
    expect(src).not.toContain("atl-hot");
    expect(src).not.toContain("atl-hot-dot");
    expect(src).not.toContain("bm3-pin");
    expect(src).toContain("{status !== \"fallback\" && Object.entries(badges).map(([part, b]) => (");
    expect(src).toContain("aria-hidden=\"true\"");
    expect(src).toContain("const ws = woundsRef.current;\n          if (!ws.length) {");
  });

  it("样式：3D 画框圆角暖底、canvas 铺满、伤口小标红底圆角、手法坞在下方", () => {
    expect(css).toContain(".atl-frame3d");
    expect(css).toContain(".atl3d-canvas { display: block; width: 100%; height: 100%; cursor: grab; touch-action: pan-y; }");
    expect(css).toContain(".atl-wound-badge");
    expect(css).toContain("border-radius: 999px;");
    expect(css).toContain(".at-limbs .atl-atk{flex:none;align-self:stretch;");
    expect(css).toContain(".at-limbs .atl-atk-go{");
  });
});
