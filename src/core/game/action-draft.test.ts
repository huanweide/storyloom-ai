import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  ACTION_DRAFT_PREFIX,
  actionDraftKey,
  appendActionDraft,
  browserDraftStorage,
  clearActionDraft,
  loadActionDraft,
  saveActionDraft,
  type DraftStorageLike,
} from "./action-draft";

function memoryStorage(opts?: { throwOn?: "get" | "set" | "remove" }): DraftStorageLike & { map: Map<string, string> } {
  const map = new Map<string, string>();
  return {
    map,
    getItem(k) {
      if (opts?.throwOn === "get") throw new Error("denied");
      return map.has(k) ? map.get(k)! : null;
    },
    setItem(k, v) {
      if (opts?.throwOn === "set") throw new Error("quota");
      map.set(k, v);
    },
    removeItem(k) {
      if (opts?.throwOn === "remove") throw new Error("denied");
      map.delete(k);
    },
  };
}

describe("行动草稿自动保存", () => {
  it("键按会话分开；没有会话不做任何事", () => {
    expect(actionDraftKey("sess-1")).toBe(ACTION_DRAFT_PREFIX + "sess-1");
    expect(actionDraftKey("  sess-2 ")).toBe(ACTION_DRAFT_PREFIX + "sess-2");
    expect(actionDraftKey(null)).toBeNull();
    expect(actionDraftKey("")).toBeNull();
    const st = memoryStorage();
    saveActionDraft(st, null, "不存");
    expect(st.map.size).toBe(0);
    expect(loadActionDraft(st, undefined)).toBe("");
  });

  it("存了能读回来；两个会话互不串", () => {
    const st = memoryStorage();
    saveActionDraft(st, "s1", "把半块玉佩推过柜台");
    saveActionDraft(st, "s2", "转身出门");
    expect(loadActionDraft(st, "s1")).toBe("把半块玉佩推过柜台");
    expect(loadActionDraft(st, "s2")).toBe("转身出门");
    expect(loadActionDraft(st, "s3")).toBe("");
  });

  it("空白/全空格等于清掉草稿；null 也不留空壳", () => {
    const st = memoryStorage();
    saveActionDraft(st, "s1", "草稿");
    saveActionDraft(st, "s1", "   \n ");
    expect(st.map.has(ACTION_DRAFT_PREFIX + "s1")).toBe(false);
    saveActionDraft(st, "s1", "再写");
    clearActionDraft(st, "s1");
    expect(loadActionDraft(st, "s1")).toBe("");
  });

  it("超长截断到 4000 字以内", () => {
    const st = memoryStorage();
    saveActionDraft(st, "s1", "x".repeat(9999));
    expect(loadActionDraft(st, "s1").length).toBe(4000);
  });

  it("存储抛错（隐私模式/配额满）时静默降级，不抛", () => {
    expect(loadActionDraft(memoryStorage({ throwOn: "get" }), "s1")).toBe("");
    expect(() => saveActionDraft(memoryStorage({ throwOn: "set" }), "s1", "x")).not.toThrow();
    expect(() => clearActionDraft(memoryStorage({ throwOn: "remove" }), "s1")).not.toThrow();
  });

  it("无 window 的环境返回 null", () => {
    expect(browserDraftStorage()).toBeNull();
  });

  it("appendActionDraft：把身体模特给的一句追加进已有草稿，不吞掉已经写好的话", () => {
    expect(appendActionDraft("", "手掌贴着墨渊的腿线慢慢往上抚")).toBe("手掌贴着墨渊的腿线慢慢往上抚");
    expect(appendActionDraft(null, "低头吻上墨渊的唇")).toBe("低头吻上墨渊的唇");
    expect(appendActionDraft("我先问她累不累", "手臂环过墨渊的腰，把人带进怀里")).toBe(
      "我先问她累不累，手臂环过墨渊的腰，把人带进怀里",
    );
    // 已有结尾标点就不再补逗号
    expect(appendActionDraft("我先问她累不累。", "低头吻上墨渊的唇")).toBe("我先问她累不累。低头吻上墨渊的唇");
    expect(appendActionDraft("看她一眼，", "牵住墨渊的手")).toBe("看她一眼，牵住墨渊的手");
    // 空追加不改变原样；纯空白也当空
    expect(appendActionDraft("原样", "   ")).toBe("原样");
    expect(appendActionDraft("   ", "牵住墨渊的手")).toBe("牵住墨渊的手");
  });
});

describe("行动草稿：页面接线", () => {
  const src = readFileSync(join(process.cwd(), "src/app/gamesaga/[sagaId]/page.tsx"), "utf8");

  it("页面在会话切换时恢复草稿、草稿变化时保存（发出去清空）", () => {
    expect(src).toContain('import { appendActionDraft, browserDraftStorage, loadActionDraft, saveActionDraft } from "@/core/game/action-draft"');
    expect(src).toContain("loadActionDraft(storage, sessionId)");
    expect(src).toContain("saveActionDraft(storage, sessionId, customInput)");
    expect(src).toContain("draftSessionRef");
  });

  it("v3.31.0：身体互动不再挂在输入区，改由右侧互动抽屉把合成好的「推演意图」直接交给行动", () => {
    expect(src).not.toContain("<BodyMannequin");
    expect(src).toContain("<InteractionHub");
    expect(src).toContain('onAct={(t) => { void act("custom", t); }}');
  });
});
