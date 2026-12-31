import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  isNearBottom,
  pickLatestResumableChapter,
  resolveScrollTargetOnChapterOpen,
} from "./scroll-latch";

const read = (rel: string) => readFileSync(resolve(process.cwd(), rel), "utf8");

describe("scroll-latch 纯函数", () => {
  it("距底部 ≤ 80px 视为贴底，超过则解锁", () => {
    expect(isNearBottom({ scrollTop: 920, clientHeight: 800, scrollHeight: 1800 })).toBe(true);
    expect(isNearBottom({ scrollTop: 950, clientHeight: 800, scrollHeight: 1800 })).toBe(true);
    expect(isNearBottom({ scrollTop: 919, clientHeight: 800, scrollHeight: 1800 })).toBe(false);
    expect(isNearBottom({ scrollTop: 0, clientHeight: 800, scrollHeight: 1800 })).toBe(false);
  });

  it("归档历史节从开头读，活跃节落到最新末尾", () => {
    expect(resolveScrollTargetOnChapterOpen("archived")).toBe("top");
    expect(resolveScrollTargetOnChapterOpen("active")).toBe("bottom");
    expect(resolveScrollTargetOnChapterOpen(null)).toBe("bottom");
  });

  it("自动分节到第 5 节且 sessionRound=0 时仍优先进入第 5 节", () => {
    const picked = pickLatestResumableChapter([
      { id: "c1", index: 1, status: "archived", sessionId: "s1", sessionUpdatedAt: "2026-12-30T01:00:00Z" },
      { id: "c4", index: 4, status: "active", sessionId: "s4", sessionUpdatedAt: "2026-12-31T10:00:00Z" },
      { id: "c5", index: 5, status: "active", sessionId: "s5", sessionUpdatedAt: "2026-12-31T09:00:00Z" },
      { id: "c6", index: 6, status: "active", sessionId: null, sessionUpdatedAt: null },
    ]);
    expect(picked?.id).toBe("c5");
  });
});

describe("连续长河与界面精简接线", () => {
  const page = read("src/app/gamesaga/[sagaId]/page.tsx");
  const voice = read("src/components/game/saga/VoicePromptPanel.tsx");

  it("主阅读区接入智能粘底锁，且不渲染突兀的「回到最新」底部浮标", () => {
    expect(page).toContain("onScroll={handleMainScroll}");
    expect(page).toContain("onWheel={handleMainWheel}");
    expect(page).not.toContain('data-back-to-bottom="1"');
    expect(page).not.toContain("zm-back-bottom");
    expect(page).toContain("pickLatestResumableChapter(saga.chapters)");
    expect(page).toContain('data-testid="auto-scroll-toggle"');
  });

  it("左书脊保留目/我/线/世，去掉事与伏，并移除情节进度条", () => {
    const spineStart = page.indexOf('className="zm-spine-tools"');
    const spineSlice = page.slice(spineStart, page.indexOf("</aside>", spineStart));
    expect(spineSlice).toContain("目");
    expect(spineSlice).toContain("我");
    expect(spineSlice).toContain("线");
    expect(spineSlice).toContain("世");
    expect(spineSlice).not.toContain('selectLeftTab("plot")');
    expect(spineSlice).not.toContain('selectLeftTab("causality")');
    expect(page).not.toContain('className="zm-side-bar"');
    expect(page).not.toContain('className="zm-edge-track"');
    expect(page).not.toContain("plotProgress >= 100");
  });

  it("语气收纳进「行装」页签，右书口不再单设语气按钮", () => {
    expect(page).toContain('{ key: "voice", label: "语气", icon: "sliders" }');
    expect(page).not.toContain("zm-edge-btn-voice");
    expect(page).toContain("embedded");
    expect(voice).toContain("embedded?: boolean");
  });

  it("右栏「此身」主角头像/卡片支持点击打开自己的角色卡", () => {
    expect(page).toContain('className="zm-side-me zm-side-me-btn"');
    expect(page).toContain("onClick={() => { setSheetName(saga.playAsName || null); setSheetOpen(true); }}");
  });
});
