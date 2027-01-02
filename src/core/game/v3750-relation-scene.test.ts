import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { buildSceneBlock, buildExportBlock, sceneKindLabel } from "./relation-scene";

const read = (p: string) => fs.readFileSync(path.resolve(process.cwd(), p), "utf8").replace(/\r\n/g, "\n");

describe("v3.75.0 推演：前因、经过、结果，可重看也可进正文", () => {
  it("每段推演按顺序写出前因、经过、结果，不再只是一句回应", () => {
    const text = buildSceneBlock({
      kind: "now", title: "轻抚 · 她的肩",
      targetName: "顾砚", prompt: "你伸手，指尖落在她肩上。",
      reaction: { scene: "灯影里，她的肩头轻轻一颤。", mood: "强撑", npcSay: "……别这样。", npcBody: "她偏过脸，却没躲开。" },
      outcome: "信任 +1 · 她记住了这一下。",
    });
    expect(text).toContain("【推演 · 轻抚 · 她的肩】");
    expect(text.indexOf("前因：")).toBeLessThan(text.indexOf("经过："));
    expect(text.indexOf("经过：")).toBeLessThan(text.indexOf("结果："));
    expect(text).toContain("你伸手，指尖落在她肩上。");
    expect(text).toContain("顾砚（强撑）：……别这样。");
    expect(text).toContain("她的神态：她偏过脸，却没躲开。");
    expect(text).toContain("结果：信任 +1 · 她记住了这一下。");
  });

  it("聊天 · 提示词 也按同一套推演格式；导出版本多一个落笔时间", () => {
    expect(sceneKindLabel("chat")).toBe("聊天 · 提示词");
    expect(sceneKindLabel("now")).toBe("推演");
    const chat = buildSceneBlock({
      kind: "chat", title: "聊天 · 提示词", targetName: "顾砚", prompt: "你：我今天不碰你，只陪你说说话。",
      reaction: { npcSay: "……那你坐吧。", mood: "松动" }, outcome: "信任 +2 · 她肯听你把话说完。",
    });
    expect(chat).toContain("前因：你：我今天不碰你，只陪你说说话。");
    expect(chat).toContain("经过：顾砚（松动）：……那你坐吧。");
    expect(chat).toContain("结果：信任 +2 · 她肯听你把话说完。");
    expect(buildExportBlock({ kind: "chat", targetName: "顾砚", prompt: "你：只陪你说说话。", reaction: { npcSay: "……那你坐吧。" }, at: Date.now() })).toContain("落笔：");
  });

  it("妆阁回放改成推演回放：显示前因/结果；v3.82 起由世界事件层自动进正文，不再手点「记忆」；姿态参考挪进顶栏工具行", () => {
    const panel = read("src/components/game/saga/AttirePanel.tsx");
    expect(panel).toContain('{ id: "log", label: "推演" }');
    expect(panel).toContain('aria-label="推演"');
    expect(panel).toContain("共 {history.length} 条 · 聊天也在这里");
    expect(panel).not.toContain("exportToStory");
    expect(panel).not.toContain("sessionStorage");
    expect(panel).toContain("panelEvents");
    expect(panel).toContain("前因</span>");
    expect(panel).toContain("结果</span>");
    expect(panel).toContain("已自然进正文");
    expect(panel).toContain("待下一回合入正文");
    expect(panel).not.toContain("记忆</button>");
    expect(panel).not.toContain("— 当场 —");
    expect(panel).not.toContain('aria-label="当场回放"');
    expect(panel).not.toContain('>当场回放 <');
    const doll = read("src/components/game/saga/Doll3D.tsx");
    expect(doll).toContain('const wear = dollWearFromLayers(layers)');
    expect(doll).not.toContain('wearRef.current = "undressed"');
    expect(doll).not.toContain("WEAR_OPTIONS.map");
    expect(panel).toContain("onScene={(s) => { pushHistory(\"chat\"");
    const tools = panel.indexOf("at-stage-tools");
    const figure = panel.indexOf("at-figure");
    expect(tools).toBeGreaterThan(-1);
    expect(figure).toBeGreaterThan(tools);
    const oldPose = panel.slice(panel.indexOf("<p className=\"at-doll-cap\">{dollMode"));
    expect(oldPose.slice(0, 600)).not.toContain("at-poseref-box");
  });

  it("右下角成为聊天 · 提示词：说一句就是一段推演，她的回复与结果一起进回放", () => {
    const desk = read("src/components/game/saga/RelationDesk.tsx");
    expect(desk).toContain("聊天 · 提示词");
    expect(desk).toContain("说一句，或写你想怎么推演…");
    expect(desk).toContain("推演中…");
    expect(desk).toContain("onScene");
    expect(desk).toContain("res.scene?.reply");
    expect(desk).toContain("res.scene?.outcome");
    const route = read("src/app/api/game/world/relation/route.ts");
    expect(route).toContain('scene: { title: "聊天 · 提示词", prompt: text, reply, outcome: sceneOutcome }');
    expect(route).toContain("deltaWords(applied.changed).join(\" \")");
  });

  it("「记忆」写进最新一轮正文与人物来往事件，权重同正文，不设字数上限；退出收尾也会带上", () => {
    const route = read("src/app/api/game/world/relation/export/route.ts");
    expect(route).toContain("prisma.gameState.update");
    expect(route).toContain("narrative: nextNarrative");
    expect(route).toContain("totalWords: { increment: block.length }");
    expect(route).toContain("appendEvent(ext.npcEvents");
    expect(route).toContain('weight: "notable"');
    expect(route).not.toContain("maxWords");
    expect(route).toContain("already: true");
    const engine = read("src/core/game/game-engine.ts");
    expect(engine).toContain("...session.states.map((s) => s.narrative)");
    expect(engine).toContain("existingNarrative.slice(-800)");
  });

  it("调教/衣装把结果带回回放；样式里姿势参考浮层不再压着人偶", () => {
    const route = read("src/app/api/game/world/fullbody/route.ts");
    expect(route).toContain("relationNote: relationEcho.note");
    expect(route).toContain("relationChanged: relationEcho.changed");
    const panel = read("src/components/game/saga/AttirePanel.tsx");
    expect(panel).toContain("res.relationNote || res.change || def.label");
    expect(panel).not.toContain("void syncAttireRelation(payload)");
    expect(read("src/app/api/game/world/attire/route.ts")).toContain('tickPressure(st.next,"attire")');
    expect(panel).not.toContain("patchHistory");
    const css = read("src/app/globals.css");
    expect(css).toContain(".at-panel.at-wide .at-stage-tools .at-poseref{position:relative!important");
    expect(css).toContain(".at-hist-mem{");
    expect(css).toContain(".at-hist-cause,.at-hist-outcome{");
    expect(css).toContain(".rd-sec{");
  });
});
