import { syncArtsToCharacterSheet } from "./seclusion-cultivation";
import { describe, expect, it } from "vitest";
import { support } from "./adventure";
import { patchPower } from "./power-panel";
import { buildFighterProfile, choicesForFighter } from "./arena";
import { settleStudy, planStudy, type StudyContext } from "./study";

function context(): StudyContext {
  return {
    me: "陆云", session: "甲", round: 1, place: "前院",
    sheets: {
      陆云: { name: "陆云", abilities: ["听风", "识药", "掌法"], status: { stamina: 60, spirit: 50 } },
      青竹: { name: "青竹", abilities: ["回浪剑（近战 +12）"], status: { location: "前院" } },
    },
    items: [{ name: "飞花剑谱", owner: "主角", quantity: 1 }],
  };
}
const action = "向青竹请教「回浪剑」并跟练";
const lesson = "青竹亲自示范回浪剑，你跟着练了一遍。";
function turn(c: StudyContext, text = action, prose = lesson, outcome = "gained") {
  const plan = planStudy(c, text);
  expect(plan).toBeTruthy();
  return settleStudy(c, plan!, prose, outcome);
}

describe("修习本领", () => {
  it("师承跨轮读档，先练后用，重复结算不扣两次，已会的可精进", () => {
    let c = context();
    expect(turn(c)?.line).toContain("回浪剑");
    expect(c.sheets.陆云.abilities).not.toContain("回浪剑");
    expect(c.sheets.陆云.status.stamina).toBeLessThan(60);
    const predicted = patchPower(c.sheets.陆云, { arts:[{name:"回浪剑",mastery:"精通"}] }, {event:"练习",practice:true});
    expect(support({...c.sheets.陆云, powerPanel:predicted}, "护送")).toBe("");
    const saved = JSON.stringify(c);
    expect(turn(c)).toBeNull();
    expect(JSON.stringify(c)).toBe(saved);
    c = JSON.parse(saved);
    c.round++;
    turn(c, "跟青竹学回浪剑");
    expect(c.sheets.陆云.abilities).not.toContain("回浪剑");
    c.round++;
    turn(c);
    const me = c.sheets.陆云;
    expect(choicesForFighter(buildFighterProfile(c.me, me), "spar").some(m => m.source === "回浪剑")).toBe(true);
    expect(me.abilities).toContain("掌法");
    expect(support(me, "护送")).toBe("回浪剑");
    expect(patchPower(me, {arts:[{name:"回浪剑",mastery:"精通"}]}, {event:"练习",practice:true})
      .arts.find((a)=>a.name==="回浪剑")?.mastery).toBe("登堂");
    expect(me.study.lessons[0].teacher).toBe("青竹");
    c.round++;
    turn(c, "练习回浪剑", "你反复练习回浪剑。");
    expect(me.abilities.filter((x:string) => x === "回浪剑")).toHaveLength(1);
    expect(me.study.lessons[0].xp).toBeGreaterThan(3);
  });
  it.each([
    ["向青竹请教斩龙", lesson], ["练习回浪剑", lesson], ["我已学会回浪剑", lesson],
    [action, "青竹拒绝传授，你跟着练了一遍。"], [action, "青竹答应明天示范。"],
    [action, "你宣布已经学会回浪剑。"], [action, "青竹示范回浪剑，你没有跟练。"],
    [action, "青竹示范回浪剑，你只看着他练习。"],
    [action, "青竹答应下次教你回浪剑，你跟着练了一遍。"],
    [action, "青竹站在一旁，你向别人示范回浪剑，又练了一遍。"],
    ["向无名请教回浪剑", lesson], ["我不练习听风", "你练习听风。"],
  ])("无事实不计入 %s %s", (text, prose) => {
    const c = context();
    const plan = planStudy(c, text);
    if (plan) settleStudy(c, plan, prose, "gained");
    expect(c).toEqual(context());
  });
  it("异地、死亡、体力不足、被阻拦、结算前离场都不进账", () => {
    for (const flag of ["absent", "dead", "tired", "blocked", "unknown"]) {
      const c = context();
      const plan = planStudy(c, action)!;
      if (flag === "absent") c.sheets.青竹.status.location = "后山";
      if (flag === "dead") c.sheets.青竹.dead = true;
      if (flag === "tired") c.sheets.陆云.status.stamina = 0;
      const before = structuredClone(c);
      settleStudy(c, plan, lesson, ["unknown", "blocked"].includes(flag) ? flag : "gained");
      expect(c).toEqual(before);
    }
  });
  it("实有秘籍才能研习，失书停练，资质好也至少两轮", () => {
    const c = context();
    c.sheets.陆云.aptitude = "悟性极佳";
    const read = () => turn(c, "参悟《飞花剑谱》", "你照着飞花剑谱反复演练。", "costly");
    read();
    expect(c.sheets.陆云.abilities).not.toContain("飞花剑谱");
    expect(c.sheets.陆云.status.spirit).toBeLessThan(50);
    c.round++;
    for (const item of [{owner:"旁人",quantity:1}, {owner:"主角",quantity:0}]) {
      Object.assign(c.items[0], item);
      const before = structuredClone(c);
      read();
      expect(c).toEqual(before);
    }
    Object.assign(c.items[0], {quantity:1});
    read();
    expect(c.sheets.陆云.abilities).toContain("飞花剑谱");
    expect(c.sheets.陆云.realm).toBeUndefined();
  });
  it("旧卡已有本事可以练，保留已有描述，模型单独取名不算", () => {
    const c = context();
    c.sheets.陆云 = { abilities: ["听风（侦察 +8）"], powerPanel: { arts: [{name:"穿墙"}] } };
    turn(c, "练习穿墙", "你反复练习穿墙。");
    expect(c.sheets.陆云.study).toBeUndefined();
    turn(c, "修炼听风", "你反复练习听风。");
    expect(c.sheets.陆云.study.lessons[0].name).toBe("听风");
    expect(c.sheets.陆云.abilities).toEqual(["听风（侦察 +8）"]);
  });

  it("洞府初悟只算修习基础，正式掌握前不能护送", () => {
    const c = context();
    const art = { name:"飞花剑谱", source:"飞花剑谱", mastery:"初学" as const, learnedMonth:1, combatsUsed:0 };
    c.arts = [art];
    c.sheets.陆云 = syncArtsToCharacterSheet(c.sheets.陆云, [art]);
    expect(support(c.sheets.陆云,"护送")).toBe("");
    c.items = [];
    for (let i=1; i<=3; i++) {
      c.round = i;
      turn(c, "练习飞花剑谱", "你反复练习飞花剑谱。");
    }
    expect(support(c.sheets.陆云,"护送")).toBe("飞花剑谱");
    expect(c.sheets.陆云.abilities).toContain("飞花剑谱");
  });
  it("续练需要上一课的凭据，不能凭句子捏造掌握", () => {
    const c = context();
    turn(c);
    c.round++;
    turn(c, "继续向青竹请教回浪剑", "青竹指点回浪剑，你跟着练了几招。");
    expect(c.sheets.陆云.study.lessons[0].xp).toBe(2);
    c.round++;
    c.sheets.青竹.abilities = [];
    turn(c);
    expect(c.sheets.陆云.study.lessons[0].xp).toBe(2);
  });
  it("按旧存档保留同名招式以外的档案原文", () => {
    const c = context();
    const me = c.sheets.陆云;
    me.powerPanel = { name:"陆云", arts:[{name:"断潮", desc:"记下第三式3处要诀"}] };
    for (let i=1;i<=3;i++) {
      c.round=i;
      turn(c);
    }
    expect(me.powerPanel.arts.find((a:{name:string})=>a.name==="断潮").desc).toBe("记下第三式3处要诀");
  });

  it("明确拒教、精神不足和失去实体书的半途结算均无收益", () => {
    for (const flag of ["refused","spirit","missing","remote"]) {
      const c = context();
      const text = flag === "missing" ? "研读《飞花剑谱》" : action;
      const plan = planStudy(c,text)!;
      if (flag === "refused") c.sheets.青竹.refuseTeaching = true;
      if (flag === "spirit") c.sheets.陆云.status.spirit = 0;
      if (flag === "missing") c.items = [];
      if (flag === "remote") delete c.sheets.青竹.status.location;
      const before = structuredClone(c);
      settleStudy(c,plan,flag === "missing" ? "你照着飞花剑谱演练。" : lesson,"gained");
      expect(c).toEqual(before);
    }
  });
  it("跨章换会话，低资质需四练，重复一轮不升阶", () => {
    const c = context();
    c.sheets.陆云.aptitude = "资质平庸";
    turn(c);
    c.round = 2;
    turn(c);
    c.session = "乙";
    c.round = 1;
    turn(c);
    turn(c);
    expect(c.sheets.陆云.abilities).not.toContain("回浪剑");
    c.round++;
    turn(c);
    expect(c.sheets.陆云.abilities).toContain("回浪剑");
  });
  it("只描述玩家练了其他招，不给目标招式计进度", () => {
    const c = context();
    turn(c, action, "青竹示范回浪剑。你专心练习听风。");
    expect(c.sheets.陆云.study).toBeUndefined();
  });
});
