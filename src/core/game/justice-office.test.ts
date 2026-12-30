import { describe, expect, it } from "vitest";
import {
  reconcileCareer,
  buildOfficeView,
  normalizeCareer,
  OFFICE_POSTS,
  HIGH_POST_IDS,
  PERSONA_TEMPLATES,
  LEANING_LABEL,
} from "./justice-office";
import { openCase, judgeCase, buildDefensePrompt, emptyJusticeState } from "./justice";

function citySheets() {
  return {
    九娘: { name: "九娘", role: "楼主", title: "听雨楼 · 楼主", age: 36, origin: "brothel-seed", live: true },
    铁牛: { name: "铁牛", role: "护院", title: "听雨楼 · 护院", age: 32, origin: "brothel-seed", live: true },
  } as Record<string, any>;
}

function seqRand(values: number[]) {
  let i = 0;
  return () => values[i++ % values.length] ?? 0.5;
}

describe("justice-office 职位与升迁表（非玩家进行）", () => {
  it("初始落成 18 个在任官位 + 求职簿，全部为真角色卡，堂上六席齐整，且不抓城里路人当官", () => {
    const r = reconcileCareer({ career: undefined, sheets: citySheets(), me: "沈孤舟", round: 1, rand: seqRand([0.9, 0.9, 0.9]) });
    // 18 个职位都有在世真人担任
    for (const p of OFFICE_POSTS) {
      const name = r.career.seats[p.id];
      expect(name, `post ${p.id}`).toBeTruthy();
      expect(r.sheets[name]).toBeTruthy();
      expect(r.sheets[name].dead).not.toBe(true);
    }
    // 堂上六席各就各位，裴肃是真人主审推官
    expect(HIGH_POST_IDS).toHaveLength(6);
    expect(r.career.seats.judge).toBe("裴肃");
    expect(r.sheets.裴肃.title).toContain("主审推官");
    expect(r.sheets.裴肃.background.length).toBeGreaterThan(60);
    // R3/R2 履历里带有「从小做起」的旧职记录
    expect(r.sheets.裴肃.careerHistory.length).toBeGreaterThanOrEqual(3);
    expect(r.sheets.裴肃.careerHistory[0].title).toBe("刑房贴书");
    // 城里原本的路人（九娘、铁牛）绝不会被拉去当推官或塞进修仕途链
    const seatNames = Object.values(r.career.seats);
    expect(seatNames).not.toContain("九娘");
    expect(seatNames).not.toContain("铁牛");
    expect(seatNames).not.toContain("沈孤舟"); // 非玩家进行，玩家不自动任官
    // 求职簿有求职者
    expect(r.career.applicants.length).toBeGreaterThanOrEqual(5);

    const view = buildOfficeView(r.career, r.sheets, (n) => `/img/${n}`, 1);
    expect(view.highSeats).toHaveLength(6);
    expect(view.chains).toHaveLength(6);
    expect(view.judge?.name).toBe("裴肃");
  });

  it("主审法官死亡：经历主簿升任推官、下级贴书接主簿、对应线求职者在求职簿入职最底层（从小做起连锁）", () => {
    const first = reconcileCareer({ career: undefined, sheets: citySheets(), me: "主角", round: 1, rand: seqRand([0.99, 0.99]) });
    const sheets = JSON.parse(JSON.stringify(first.sheets));
    sheets.裴肃.dead = true; // 裴肃在角色簿里被写死

    const second = reconcileCareer({ career: first.career, sheets, me: "主角", round: 8, rand: seqRand([0.99, 0.99]) });
    expect(second.career.seats.judge).toBe("谢玄度"); // 原经历主簿升任
    expect(second.career.seats.penal_registrar).toBe("杜兰舟"); // 原刑房贴书升主簿
    expect(second.career.seats.penal_clerk).toBe("沈墨白"); // 刑名线求职者在求职簿入职最底层
    expect(second.career.applicants).not.toContain("沈墨白");
    // 死者不在任何职位、不在求职簿
    expect(Object.values(second.career.seats)).not.toContain("裴肃");
    expect(second.career.fallen.some((f) => f.name === "裴肃")).toBe(true);
    // 谢玄度角色卡本身已被写回新官职与新履历
    expect(sheetsEqualPost(second.sheets.谢玄度, "judge")).toBe(true);
    expect(second.sheets.谢玄度.careerHistory.at(-1).title).toBe("主审推官");
    expect(second.career.logs.some((l) => l.kind === "promote" && l.name === "谢玄度")).toBe(true);
    expect(second.career.logs.some((l) => l.kind === "hire" && l.name === "沈墨白")).toBe(true);
  });

  it("上下无人可升、求职簿亦空时才按需生成：生成一个背景性情倾向类似前任的新真人卡顶替上任", () => {
    const first = reconcileCareer({ career: undefined, sheets: citySheets(), me: "主角", round: 1, rand: seqRand([0.99]) });
    const sheets = JSON.parse(JSON.stringify(first.sheets));
    const career = normalizeCareer(first.career);
    // 把刑名链下面的人都杀掉、清空求职簿，只留下要身故的裴肃
    sheets.谢玄度.dead = true;
    sheets.杜兰舟.dead = true;
    sheets.裴肃.dead = true;
    career.applicants = [];
    // 杀掉其他人会让其它链也空，用固定 rand 让它确定走「direct_replace」分支
    const second = reconcileCareer({ career, sheets, me: "主角", round: 10, rand: seqRand([0.2, 0.3, 0.7, 0.1, 0.8]) });
    const newJudge = second.career.seats.judge;
    expect(newJudge).toBeTruthy();
    expect(newJudge).not.toBe("裴肃");
    expect(second.sheets[newJudge]).toBeTruthy();
    expect(second.sheets[newJudge].origin).toBe("ward-career");
    expect(second.sheets[newJudge].role).toBe("主审推官");
    expect(second.sheets[newJudge].background).toContain("裴肃");
    expect(second.career.logs.some((l) => l.kind === "generate" && l.postTitle === "主审推官")).toBe(true);
    // 平时不乱造人：再次调用同一份存档应幂等收敛，不再生成新名字
    const third = reconcileCareer({ career: second.career, sheets: second.sheets, me: "主角", round: 10, rand: seqRand([0.99]) });
    expect(Object.keys(third.sheets).length).toBe(Object.keys(second.sheets).length);
    expect(third.career.seats.judge).toBe(newJudge);
  });

  it("拟辩词带刑名幕友本人风格，主审官性格影响判案宽严", () => {
    const r = reconcileCareer({ career: undefined, sheets: citySheets(), me: "主角", round: 1, rand: seqRand([0.99]) });
    const view = buildOfficeView(r.career, r.sheets, () => "", 1);
    expect(view.advisor?.name).toBe("闻人策");
    const opened = openCase(emptyJusticeState(), { crime: "burglary", round: 2, evidence: [{ kind: "physical", text: "柜房门锁撬痕", weight: 3 }] });
    const c = opened.case;
    const pr = buildDefensePrompt(c, "钱囊 500", view.advisor || undefined);
    expect(pr.system).toContain("闻人策");

    // 同一份辩词：宽仁官更容易从轻，铁面官更难从轻且罪成罚金更高
    const base = openCase(emptyJusticeState(), { crime: "burglary", round: 2, evidence: [{ kind: "physical", text: "柜房门锁撬痕与票根", weight: 3 }] });
    const lenient = judgeCase(base.state, base.case.id, { defenseScore: 0, counterEvidence: 1, roll: 60, round: 3 }, { judgeName: "宽官", leaning: "lenient" });
    const strict = judgeCase(base.state, base.case.id, { defenseScore: 0, counterEvidence: 1, roll: 60, round: 3 }, { judgeName: "铁官", leaning: "strict" });
    expect(lenient.verdict).toBe("reduced");
    expect(strict.verdict).toBe("guilty");
    expect(strict.note).toContain("罚");
    expect(strict.note).toContain("铁官·铁面重典");
    void LEANING_LABEL;
    expect(PERSONA_TEMPLATES.length).toBe(24);
  });
});

function sheetsEqualPost(card: any, postId: string) {
  return card && card.careerPost === postId;
}
