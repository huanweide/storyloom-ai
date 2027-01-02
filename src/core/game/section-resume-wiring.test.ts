import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = join(__dirname, "..", "..", "..");
const read = (p: string) => readFileSync(join(ROOT, p), "utf8");

describe("v3.107 无感续节接线守卫：自动分节后的新节不能退回「开场」", () => {
  const page = read("src/app/gamesaga/[sagaId]/page.tsx");
  const route = read("src/app/api/game/state/route.ts");
  const ctx = read("src/core/game/section-context.ts");

  it("开局判定以 sessionId 为准：r0 的续节会话也算已开局（目录 / 恢复 / 防抢 / 开场屏）", () => {
    expect(page).not.toContain("c.sessionId && c.sessionRound > 0 && c.status !== \"archived\"");
    expect(page).toContain("pickLatestResumableChapter(saga.chapters)");
    expect(read("src/core/game/scroll-latch.ts")).toContain('!!c.sessionId && c.status !== "archived"');
    expect(page).not.toContain("if (live.some((c) => c.sessionId && c.sessionRound > 0)) return;");
    expect(page).toContain("if (live.some((c) => !!c.sessionId)) return;");
    expect(page).toContain("const started = !!c.sessionId;");
    expect(page).toContain("activeChapter.sessionRound === 0 && !activeChapter.sessionId && activeChapter.status !== \"archived\"");
  });

  it("阅读区连续：状态接口回传 contextTurns，正文页把上文 + 当前正轮次合并，且旧轮次转为只读上文", () => {
    expect(route).toContain("loadPreviousSectionsContext(sessionId, contextSections)");
    expect(route).toContain("contextTurns,");
    expect(page).toContain("contextTurns");
    expect(page).toContain("contextOnly: true as const");
    expect(page).toContain("toContextOnlyTurns([...prev, appendedTurn], {");
    expect(page).toContain("status === \"playing\" && !t.contextOnly && (");
    expect(ctx).toContain("export const RECENT_SECTION_CONTEXT_LIMIT = 5;");
    expect(ctx).toContain("buildContextWindow(groups, prevCap)");
  });
});
