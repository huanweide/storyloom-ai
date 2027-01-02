import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8");

/**
 * 叙事模式契约（2027-01-02 斯瑞令）：
 *   自由叙事 = 没有骰子；跑团检定 = 对抗行动先掷骰。
 * 三处守卫都在才算数：前端不进掷骰分支、接口直接 skipped、引擎不掷骰。
 * 另钉两条本轮改动：顶栏「+ 新章」已删；投掷滚动期音效实时逐 tick 发声。
 */
describe("叙事模式 · 自由叙事无骰子（2027-01-02 确认）", () => {
  const page = read("src/app/gamesaga/[sagaId]/page.tsx");
  const rollRoute = read("src/app/api/game/roll/route.ts");
  const engine = read("src/core/game/game-engine.ts");
  const audio = read("src/components/game/saga/game-audio.ts");

  it("① 前端：只有跑团(tabletop)才进掷骰；自由叙事直接走正文", () => {
    expect(page).toContain('if (saga?.rollMode === "tabletop" && !routine) {');
    expect(page).toContain('<option value="free">自由叙事（无骰子）</option>');
  });

  it("② 接口：自由叙事调用 /api/game/roll 直接 skipped，不掷骰", () => {
    expect(rollRoute).toContain('if (saga.rollMode !== "tabletop") {');
    expect(rollRoute).toContain("自由叙事模式不掷骰");
  });

  it("③ 引擎：非 tabletop 不进入掷骰判定（上帝镜头同理）", () => {
    expect(engine).toContain('if (sagaRoll?.rollMode === "tabletop" && !input.skipRoll');
  });

  it("④ 投掷实时音效：滚动期逐 tick 发声，不被循环录音挡掉", () => {
    // 旧实现：rollLoopEl 一旦挂上，rollTick 永远早退 → 滚动期只剩循环录音的滴答
    expect(audio).not.toContain("if (this.rollLoopEl || this.sfxMuted) return;");
    expect(audio).toContain("rollStartedAt");
    // 落定盖印有声
    expect(audio).toContain('this.playSfx("seal")');
  });

  it("⑤ 顶栏「+ 新章」按钮已删（2027-01-02：目前没用）", () => {
    expect(page).not.toContain('className="zm-topctl saga-new"');
  });
});
