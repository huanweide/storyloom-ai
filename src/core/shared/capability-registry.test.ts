/**
 * W8 能力注册表 + 确认闸门测试
 */
import { describe, it, expect, vi } from "vitest";
import {
  assertActionAllowed,
  requiresConfirmation,
  riskOf,
  listCapabilities,
  runGated,
  UnknownCapabilityError,
  ActionConfirmationRequiredError,
  ACTION_CONFIRMATION_REQUIRED,
} from "./capability-registry";

describe("W8 · 三类风险动作的闸门", () => {
  it("read：无需确认直接放行", () => {
    const def = assertActionAllowed("project.read");
    expect(def.risk).toBe("read");
    expect(requiresConfirmation("project.read")).toBe(false);
  });

  it("recoverable-write：无需确认但写明回退方式", () => {
    const def = assertActionAllowed("game.item_edit");
    expect(def.risk).toBe("recoverable-write");
    expect(def.undo).toBeTruthy();
    expect(requiresConfirmation("game.item_edit")).toBe(false);
  });

  it("destructive-write：未确认 → ActionConfirmationRequiredError（code 固定）", () => {
    for (const id of ["project.delete_book", "chapter.overwrite", "chapter.batch_rewrite", "world.clear"]) {
      try {
        assertActionAllowed(id);
        throw new Error("应该抛错：" + id);
      } catch (e: any) {
        expect(e).toBeInstanceOf(ActionConfirmationRequiredError);
        expect(e.code).toBe(ACTION_CONFIRMATION_REQUIRED);
        expect(e.capabilityId).toBe(id);
      }
      expect(requiresConfirmation(id)).toBe(true);
    }
  });

  it("destructive-write：confirmed=false 也拦，confirmed=true 放行", () => {
    expect(() => assertActionAllowed("world.clear", { confirmed: false })).toThrow(ActionConfirmationRequiredError);
    const def = assertActionAllowed("world.clear", { confirmed: true });
    expect(def.risk).toBe("destructive-write");
  });

  it("未注册能力 → UnknownCapabilityError", () => {
    expect(() => riskOf("nope.nothing")).toThrow(UnknownCapabilityError);
    expect(() => assertActionAllowed("nope.nothing", { confirmed: true })).toThrow(UnknownCapabilityError);
  });

  it("listCapabilities 按风险筛选", () => {
    expect(listCapabilities("destructive-write").map((c) => c.id)).toEqual([
      "project.delete_book",
      "chapter.overwrite",
      "chapter.batch_rewrite",
      "world.clear",
    ]);
    expect(listCapabilities("read").every((c) => c.risk === "read")).toBe(true);
    expect(listCapabilities().length).toBeGreaterThanOrEqual(13);
  });
});

describe("W8 · runGated 包装", () => {
  it("未确认的破坏性动作不执行 fn；确认后才执行", async () => {
    const fn = vi.fn(async () => "done");
    await expect(runGated("chapter.overwrite", {}, fn)).rejects.toBeInstanceOf(ActionConfirmationRequiredError);
    expect(fn).not.toHaveBeenCalled();
    await expect(runGated("chapter.overwrite", { confirmed: true }, fn)).resolves.toBe("done");
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it("read 动作直接执行 fn 并传入能力定义", async () => {
    const out = await runGated("chapter.read", undefined, (def) => def.title);
    expect(out).toBe("读取章节");
  });
});