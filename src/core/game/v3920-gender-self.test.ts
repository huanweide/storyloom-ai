/**
 * v3.92.0 · 调教系统的男性 / 自调适配回归
 *  - 自己绝不能内射自己、绝不能受孕（直接绕过按钮只调 applyPhysiology 也拦住）
 *  - 女施主调教女目标：只有高潮与体力结算，没有精液进入 / 受孕
 *  - 男体锁掉阴部/前穴/受孕线，通用与后穴项目可用，文案代词用「他」
 *  - 自调只开放独处能完成的项目；固定文案把目标名字换「你」
 *  - 路由真实传 actorGender/targetGender/isSelf，并把性别带到名册给 Doll3D 与前端锁定用
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { applyPhysiology } from "./training-physiology";
import { applyTrainingButton, normalizeTrainingState, type TrainingState } from "./training-buttons";
import { applyExtraTrainingButton } from "./training-fixed-extra";
import { buildDungeonChatPrompt, applyFreeChat } from "./dungeon-chat";
import {
  adaptTrainingText, canInseminate, normalizeTrainingGender, trainingButtonLock, trainingPronoun,
} from "./training-gender";

const fresh = (): TrainingState => normalizeTrainingState({
  resistance: 55, pride: 58, fear: 25, taming: 30, dependency: 30, mood: 55, stamina: 90, hygiene: 70,
});

describe("v3.92 training gender & self adaptation", () => {
  it("normalizes genders and pronouns", () => {
    expect(normalizeTrainingGender("male")).toBe("male");
    expect(normalizeTrainingGender("男")).toBe("male");
    expect(normalizeTrainingGender("female")).toBe("female");
    expect(normalizeTrainingGender(undefined, "male")).toBe("male");
    expect(trainingPronoun("male")).toBe("他");
    expect(trainingPronoun("female")).toBe("她");
    expect(adaptTrainingText("她攥紧了衣襟", { targetGender: "male" })).toBe("他攥紧了衣襟");
    expect(adaptTrainingText("阮白咬住下唇", { target: "阮白", isSelf: true, targetGender: "female" })).toBe("你咬住下唇");
  });

  it("self can never inseminate or conceive even if physiology is called directly with male actor", () => {
    let m = fresh();
    // 直接用最强条件：男施主 + 女目标 + 插入式高潮，但 isSelf=true —— 仍必须一次都不中
    for (let round = 1; round <= 60; round += 1) {
      const r = applyPhysiology({ ...m, stamina: 80, fainted: false }, {
        round, actionId: "vaginal", climax: true, target: "阮白",
        actorGender: "male", targetGender: "female", isSelf: true,
      });
      expect(r.creampie).toBe(false);
      expect(r.state.creampieCount || 0).toBe(0);
      expect(r.state.pregnancy).toBeUndefined();
      m = r.state;
    }
    expect(canInseminate({ isSelf: true, actorGender: "male", targetGender: "female" })).toBe(false);
    expect(canInseminate({ isSelf: false, actorGender: "female", targetGender: "female" })).toBe(false);
    expect(canInseminate({ isSelf: false, actorGender: "male", targetGender: "male" })).toBe(false);
    expect(canInseminate({ isSelf: false, actorGender: "male", targetGender: "female" })).toBe(true);
  });

  it("self locks two-person / objectifying buttons and allows solo ones", () => {
    const s = fresh();
    for (const id of ["vaginal", "anal", "rape", "voluntary_sex", "rape_anal", "anal_fisting", "footjob", "handjob", "oral", "deepthroat", "cunnilingus", "titjob", "rimming", "date_out", "forced_witness", "brand"]) {
      const r = applyTrainingButton({ state: s, buttonId: id, actor: "阮白", target: "阮白", round: 2, targetGender: "female", actorGender: "female" });
      expect(r.ok, id).toBe(false);
      expect(r.error || "").toContain("自调");
      expect(trainingButtonLock({ buttonId: id, isSelf: true, targetGender: "female" })).not.toBeNull();
    }
    const bath = applyTrainingButton({ state: s, buttonId: "bath", actor: "阮白", target: "阮白", round: 2, targetGender: "female", actorGender: "female" });
    expect(bath.ok).toBe(true);
    expect(bath.fixedReply).toContain("你恢复了清爽");
    expect(bath.capsuleLine).toContain("对自己");
    const flog = applyTrainingButton({ state: s, buttonId: "flog", actor: "阮白", target: "阮白", round: 2, targetGender: "female", actorGender: "female" });
    expect(flog.ok).toBe(true);
    expect(flog.creampie).toBe(false);
    // 女体自调允许用玩具：前穴假阳具 / 后穴玉塞，且不会带来内射
    const toyF = applyTrainingButton({ state: s, buttonId: "insert_dildo", actor: "阮白", target: "阮白", round: 3, targetGender: "female", actorGender: "female" });
    expect(toyF.ok).toBe(true);
    expect(toyF.insertablePatch?.[0]).toEqual({ name: "假阳具", where: "front" });
    expect(toyF.creampie).toBe(false);
    const toyR = applyTrainingButton({ state: s, buttonId: "insert_plug", actor: "阮白", target: "阮白", round: 3, targetGender: "female", actorGender: "female" });
    expect(toyR.ok).toBe(true);
    expect(toyR.creampie).toBe(false);
    // 自调聊天不产生孕事，文案用「你 / 对自己」
    const chat = applyFreeChat({ state: s, text: "听话，看着我", actor: "阮白", target: "阮白", round: 4, targetGender: "female", actorGender: "female", replyOverride: "……我会听你的。" });
    expect(chat.ok).toBe(true);
    expect(chat.state.pregnancy).toBeUndefined();
    expect(chat.capsuleLine).toContain("对自己");
    const prompt = buildDungeonChatPrompt({ actor: "阮白", target: "阮白", text: "看着镜子里的自己", state: s, round: 4, targetGender: "female", isSelf: true });
    expect(prompt.system).toContain("自我调教");
    expect(prompt.system).toContain("不要写成第二人");
    expect(prompt.system).toContain("第一人称「我」");
    expect(prompt.user).toContain("对自己说：");
  });

  it("female actor training a female target never produces semen or pregnancy", () => {
    let m = fresh();
    for (let round = 1; round <= 40; round += 1) {
      const r = applyTrainingButton({
        state: { ...m, stamina: 80, fainted: false }, buttonId: "vaginal", actor: "阮白", target: "青鸾", round,
        actorGender: "female", targetGender: "female",
      });
      expect(r.ok).toBe(true);
      expect(r.creampie).toBe(false);
      expect((r.state.creampieCount || 0)).toBe(0);
      expect(r.state.pregnancy).toBeUndefined();
      expect(r.deltas.join("|")).not.toContain("被内射");
      m = r.state;
    }
  });

  it("male actor + female target still supports the legacy insemination / pregnancy path", () => {
    let m = fresh();
    let seenCreampie = false;
    let seenPreg = false;
    for (let round = 1; round <= 60 && !(seenCreampie && seenPreg); round += 1) {
      const r = applyTrainingButton({
        state: { ...m, stamina: 80, fainted: false }, buttonId: "vaginal", actor: "顾行舟", target: "青鸾", round,
        actorGender: "male", targetGender: "female",
      });
      if (!r.ok) throw new Error(r.error);
      if (r.creampie) seenCreampie = true;
      if (r.state.pregnancy) seenPreg = true;
      m = r.state;
    }
    expect(seenCreampie).toBe(true);
    expect(seenPreg).toBe(true);
  });

  it("male target locks female-only anatomy / pregnancy buttons, keeps general and rear-entry buttons", () => {
    const s = fresh();
    for (const id of ["cunnilingus", "vaginal", "rape", "voluntary_sex", "titjob", "insert_dildo"]) {
      const r = applyTrainingButton({ state: s, buttonId: id, actor: "阮白", target: "沈砚", round: 2, actorGender: "female", targetGender: "male" });
      expect(r.ok, id).toBe(false);
      expect(r.error || "").toContain("男体");
      expect(r.fixedReply).toBe("");
    }
    for (const id of ["handjob", "anal", "insert_plug", "self_masturbation", "flog", "naked_walk"]) {
      const r = applyTrainingButton({ state: s, buttonId: id, actor: "阮白", target: "沈砚", round: 2, actorGender: "female", targetGender: "male" });
      expect(r.ok, id).toBe(true);
      expect(r.creampie).toBe(false);
      expect(r.fixedReply).not.toMatch(/她/);
      expect(r.fixedReply).not.toMatch(/姑娘|衣襟.{0,2}她/);
    }
    // 直接调补充按钮也拦得住（不只靠外面套一层）
    const direct = applyExtraTrainingButton({ state: s, buttonId: "titjob", actor: "阮白", target: "沈砚", round: 2, targetGender: "male" });
    expect(direct.ok).toBe(false);
    expect(direct.error || "").toContain("男体");
    // 男性自调：仍可用后穴玉塞与自慰，前穴假阳具锁掉
    expect(trainingButtonLock({ buttonId: "insert_plug", isSelf: true, targetGender: "male" })).toBeNull();
    expect(trainingButtonLock({ buttonId: "insert_dildo", isSelf: true, targetGender: "male" })).not.toBeNull();
    const rear = applyTrainingButton({ state: s, buttonId: "insert_plug", actor: "沈砚", target: "沈砚", round: 3, actorGender: "male", targetGender: "male" });
    expect(rear.ok).toBe(true);
    expect(rear.fixedReply).not.toContain("她");
    const dildo = applyTrainingButton({ state: s, buttonId: "insert_dildo", actor: "沈砚", target: "沈砚", round: 3, actorGender: "male", targetGender: "male" });
    expect(dildo.ok).toBe(false);
  });

  it("male target chat prompt & fallback use 他; physiology ignores male target for conception", () => {
    const s = fresh();
    const prompt = buildDungeonChatPrompt({ actor: "阮白", target: "沈砚", text: "看着我", state: s, round: 3, targetGender: "male" });
    expect(prompt.system).toContain("他");
    expect(prompt.system).not.toMatch(/她/);
    expect(prompt.user).toContain("他身上");
    const chat = applyFreeChat({ state: s, text: "乖，听话", actor: "阮白", target: "沈砚", round: 3, targetGender: "male", actorGender: "female" });
    expect(chat.ok).toBe(true);
    expect(chat.fixedReply).not.toContain("她");
    let m = s;
    for (let round = 1; round <= 40; round += 1) {
      const r = applyPhysiology({ ...m, stamina: 80, fainted: false }, {
        round, actionId: "vaginal", climax: true, target: "沈砚", actorGender: "male", targetGender: "male", isSelf: false,
      });
      expect(r.creampie).toBe(false);
      expect(r.state.pregnancy).toBeUndefined();
      m = r.state;
    }
  });

  it("route sends real actor/target gender and isSelf; roster attaches gender; UI renders locks", () => {
    const route = readFileSync("src/app/api/game/world/dungeon/route.ts", "utf8");
    expect(route).toContain("normalizeTrainingGender(actorSheet?.gender");
    expect(route).toContain("normalizeTrainingGender(curSheet?.gender");
    expect(route).toContain("actorGender,\n            targetGender,\n            isSelf,");
    expect(route).toContain("targetGender: targetGender0, isSelf");
    expect(route).toContain("actorGender: actorGender0, targetGender: targetGender0, isSelf");
    expect(route).toContain("gender: normalizeTrainingGender(s?.gender");
    expect(route).toContain("fainted: Boolean(res.fainted)");
    expect(route).toContain("creampie: Boolean(res.creampie)");
    expect(route).toContain("res.pregnancyNotice ? { pregnancyNotice: res.pregnancyNotice }");
    const panel = readFileSync("src/components/game/saga/DungeonPanel.tsx", "utf8");
  expect(panel).toContain("trainingButtonLock({ buttonId, isSelf, targetGender: curGender, actorGender })");
    expect(panel).toContain("data-training-locknote");
    expect(panel).toContain("不会内射自己，也不会受孕");
    expect(panel).toContain("curPronoun");
    expect(panel).toContain("adaptTrainingText(b.label, adaptOpts)");
    expect(panel).toContain("自慰（自己来）");
    expect(panel).toContain("此情境不可用");
  });
});
