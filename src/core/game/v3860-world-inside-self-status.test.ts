import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { attireStatusChips } from "./attire-status";
import { buildAttireContext } from "./attire";

describe("v3.86.0 世界动静收进传音 · 外侧此身状态", () => {
  it("外侧此身可选显示衣着：实穿衣裳合成一条「衣」，全裸写未着寸缕；旧调用不受影响", () => {
    const raw = {
      worn: {
        outer: { slot: "outer", name: "玄青长袍", state: "worn" },
        top: { slot: "top", name: "月白束袖上衣", state: "half" },
      },
      off: {},
      insertables: [{ name: "玉塞", where: "rear", at: 1 }],
      pose: "spread",
      restraints: ["spreader", "rope"],
    };
    const withCloth = attireStatusChips(raw, { clothing: true });
    expect(withCloth[0].kind).toBe("clothing");
    expect(withCloth[0].tag).toBe("衣");
    expect(withCloth[0].label).toContain("外袍·玄青长袍");
    expect(withCloth[0].label).toContain("上衫·月白束袖上衣（半褪）");
    expect(withCloth.map((c) => c.kind)).toEqual(["clothing", "pose", "restraint", "restraint", "insertable"]);
    const plain = attireStatusChips(raw);
    expect(plain.some((c) => c.kind === "clothing")).toBe(false);
    const naked = attireStatusChips({ worn: {}, off: {}, insertables: [] }, { clothing: true });
    expect(naked[0]).toMatchObject({ kind: "clothing", tag: "衣", label: "未着寸缕" });
  });

  it("正文与推演必然读同一份状态：衣着、姿态、束缚、体内物、痕迹、伤 + 遮挡规则；体内物只涉事者知道", () => {
    const prompt = buildAttireContext({
      present: [{
        name: "阮白",
        attire: {
          worn: { outer: { slot: "outer", name: "月白罗衫", state: "worn" } },
          off: {},
          insertables: [{ name: "玉塞", where: "rear", at: 1 }],
          pose: "spread",
          restraints: ["spreader", "rope"],
          marks: [{ label: "鞭痕", at: 1 }],
          wounds: [{ id: "w1", part: "rightHand", partLabel: "右手", method: "砍下", kind: "sever", at: 2 }],
        },
      }],
    });
    expect(prompt).toContain("【此刻身上的衣着】");
    expect(prompt).toContain("外袍「月白罗衫」：穿着");
    expect(prompt).toContain("姿态：双腿大张");
    expect(prompt).toContain("束缚：架着分腿器、龟甲缚");
    expect(prompt).toContain("体内：后穴塞着「玉塞」。");
    // 2026-12-26：v3.110.0 痕迹分级后，上下文抬头改成分级长句，逐条由 marksContextLines 给出（带等级/可见性/消退）
    expect(prompt).toContain("身上痕迹（分级 · 本人清清楚楚 · 旁人只看得见露出来的部位");
    expect(prompt).toMatch(/鞭痕（轻）/);
    expect(prompt).toContain("伤：砍下右手（写实带着，别当没发生）");
    expect(prompt).toContain("被衣物挡着的部位与体内物，只有当事人知道");
  });

  it("传音内部页签：外显 WorldFeed 已从页面移除，传音默认会话、可切世界动静且内嵌占满", () => {
    const root = process.cwd();
    const page = readFileSync(join(root, "src/app/gamesaga/[sagaId]/page.tsx"), "utf8");
    const chat = readFileSync(join(root, "src/components/game/saga/ChatCenter.tsx"), "utf8");
    const wf = readFileSync(join(root, "src/components/game/saga/WorldFeed.tsx"), "utf8");
    const css = readFileSync(join(root, "src/app/globals.css"), "utf8");
    expect(page).not.toMatch(/<WorldFeed\b/);
    expect(chat).toContain('useState<"chat" | "feed">("chat")');
    expect(chat).toContain('role="tablist" aria-label="传音视图"');
    expect(chat).toContain("世界动静");
    expect(chat).toContain('setView("feed")');
    expect(chat).toContain("<WorldFeed");
    expect(chat).toContain("embedded");
    expect(wf).toContain("data-embedded");
    expect(wf).toContain(".wf-rail.wf-embedded{position:relative");
    expect(css).toContain(".zc-mode.on");
    expect(css).toContain(".zc-feedwrap");
  });

  it("外侧此身：挂 AttireStatusBar(showClothing)，听账本广播并重读人物卡（非本地假状态）", () => {
    const root = process.cwd();
    const page = readFileSync(join(root, "src/app/gamesaga/[sagaId]/page.tsx"), "utf8");
    const bar = readFileSync(join(root, "src/components/game/saga/AttireStatusBar.tsx"), "utf8");
    const css = readFileSync(join(root, "src/app/globals.css"), "utf8");
    expect(page).toContain('import { AttireStatusBar } from "@/components/game/saga/AttireStatusBar"');
    expect(page).toContain("<AttireStatusBar");
    expect(page).toContain("showClothing");
    expect(page).toContain("attire={selfAttire}");
    expect(page).toContain("onLedgerChanged");
    expect(page).toContain("setSelfAttireRev");
    expect(page).toContain("/api/game/saga/${encodeURIComponent(sagaId)}/characters");
    expect(bar).toContain("attireStatusChips(attire, { clothing: showClothing })");
    expect(css).toContain(".asb-clothing");
    expect(css).toContain(".zm-self-status");
  });
});
