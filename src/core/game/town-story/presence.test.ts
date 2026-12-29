/**
 * E · 现场人物与问号、叹号 —— 判别测试
 *
 * 判据：
 *   ① 白名单重建输出，身份字段投毒不泄露；匿名仅公开外观或「陌生人」
 *   ② 同一人只出现一次；高优先群体先占用成员，散场或单人回普通列表
 *   ③ 纯声音成员为空、不泄露人数姓名；轻声/争执用 ?，呼救/冲突用 !
 */
import { describe, it, expect } from "vitest";
import { projectPresence, type FaceView, type GroupView } from "./presence";

const face = (over: Partial<FaceView> = {}): FaceView => ({
  token: over.token ?? "p1",
  label: over.label ?? "白蘅",
  known: over.known ?? true,
  ...(over.publicRole === undefined ? {} : { publicRole: over.publicRole }),
});

const group = (over: Partial<GroupView> = {}): GroupView => ({
  token: over.token ?? "g1",
  members: over.members ?? ["p1", "p2"],
  cue: over.cue ?? "murmur",
  audible: over.audible ?? true,
  visible: over.visible ?? true,
  priority: over.priority ?? 0,
});

describe("空场与右栏名册", () => {
  it("0 人 / 单人：无群体，名册原样", () => {
    expect(projectPresence([], [])).toEqual({ roster: [], groups: [] });
    const one = projectPresence([face()], [group({ members: ["p1"] })]);
    expect(one.roster).toHaveLength(1);
    expect(one.groups).toEqual([]);
  });

  it("混合认识程度：公开身份可见，匿名兜底陌生人", () => {
    const out = projectPresence([
      face({ token: "p1", label: "白蘅", known: true }),
      face({ token: "p2", label: "蒙面客", known: false, publicRole: "蒙面客" }),
      face({ token: "p3", label: "某隐秘姓名", known: false }),
      face({ token: "p4", label: "乞丐", known: false, publicRole: "乞丐" }),
    ], []);
    expect(out.roster.map((f) => f.label)).toEqual(["白蘅", "蒙面客", "陌生人", "乞丐"]);
    expect(out.roster[2].publicRole).toBeUndefined();
  });

  it("成员重复与同人两次出现：每人只出现一次", () => {
    const out = projectPresence([
      face({ token: "p1" }),
      face({ token: "p1", label: "另一个称呼" }),
      face({ token: "p2" }),
    ], []);
    expect(out.roster).toHaveLength(2);
    expect(out.roster[0].label).toBe("白蘅");
  });
});

describe("群体优先、占用与解散", () => {
  it("高优先群体占用成员，右栏移除；低优先群体成员被剔后不足两人不输出", () => {
    const people = [
      face({ token: "p1", label: "白蘅" }),
      face({ token: "p2", label: "琴童" }),
      face({ token: "p3", label: "掌柜" }),
    ];
    const out = projectPresence(people, [
      group({ token: "g-low", members: ["p1", "p2"], priority: 1 }),
      group({ token: "g-high", members: ["p1", "p3"], cue: "clash", priority: 9 }),
    ]);
    expect(out.groups).toHaveLength(1);
    expect(out.groups[0].token).toBe("g-high");
    expect(out.groups[0].mark).toBe("!");
    expect(out.groups[0].members.map((m) => m.token)).toEqual(["p1", "p3"]);
    expect(out.roster.map((m) => m.token)).toEqual(["p2"]);
  });

  it("同人两组：已被占用者不重复入组，只剩一人回普通列表", () => {
    const people = [face({ token: "p1" }), face({ token: "p2" }), face({ token: "p3" })];
    const out = projectPresence(people, [
      group({ token: "g1", members: ["p1", "p2"], priority: 5 }),
      group({ token: "g2", members: ["p2", "p3"], priority: 1 }),
    ]);
    expect(out.groups).toHaveLength(1);
    expect(out.roster.map((f) => f.token)).toEqual(["p3"]);
  });

  it("群体解散或只剩一人：成员回到右栏", () => {
    const people = [face({ token: "p1" }), face({ token: "p2" })];
    const out = projectPresence(people, [
      group({ token: "g1", visible: false, audible: false }),
      group({ token: "g2", members: ["p1"], cue: "quiet" }),
    ]);
    expect(out.groups).toEqual([]);
    expect(out.roster).toHaveLength(2);
  });
});

describe("问号、叹号与声音边界", () => {
  it("轻声交谈与争执用 ?，呼救与冲突用 !", () => {
    const people = [face({ token: "p1" }), face({ token: "p2" })];
    const marks = (["murmur", "argument", "cry", "clash"] as const).map(
      (cue) => projectPresence(people, [group({ cue })]).groups[0].mark,
    );
    expect(marks).toEqual(["?", "?", "!", "!"]);
  });

  it("看得见但听不清：不凭声音推断争执，标注中性", () => {
    const out = projectPresence(
      [face({ token: "p1", label: "白蘅" }), face({ token: "p2" })],
      [group({ audible: false, cue: "argument" })],
    );
    expect(out.groups[0].mark).toBe("?");
    expect(out.groups[0].label).toContain("白蘅");
    expect(out.groups[0].label).not.toContain("争执");
  });

  it("只听见响动：成员为空、固定文案，不泄露人数姓名", () => {
    const people = [face({ token: "p1", label: "白蘅" }), face({ token: "p2" })];
    const out = projectPresence(people, [
      group({ token: "g-cry", visible: false, audible: true, cue: "cry", members: ["p1", "p2"], priority: 5 }),
      group({ token: "g-clash", visible: false, audible: true, cue: "clash", members: ["p1"], priority: 1 }),
    ]);
    expect(out.groups.map((g) => g.label)).toEqual(["有人呼救", "传来打斗声"]);
    expect(out.groups.every((g) => g.members.length === 0)).toBe(true);
    expect(JSON.stringify(out.groups)).not.toContain("白蘅");
    expect(out.roster).toHaveLength(2); // 纯声音不占用成员
  });

  it("全不认识写「几个人正低声交谈」，认识一人可写公开称呼", () => {
    const anon = [face({ token: "p1", label: "无名", known: false }), face({ token: "p2", label: "无名2", known: false })];
    expect(projectPresence(anon, [group()]).groups[0].label).toBe("几个人正低声交谈");
    const known = [face({ token: "p1", label: "白蘅", known: true }), face({ token: "p2", label: "无名2", known: false })];
    expect(projectPresence(known, [group()]).groups[0].label).toContain("白蘅");
  });
});

describe("白名单防泄露", () => {
  it("身份字段投毒：隐藏字段、真实动机、未确认凶手不出现在输出 JSON", () => {
    const poisoned = {
      ...face({ token: "p1", label: "白蘅", known: true, publicRole: "刺杀花魁的凶手" }),
      realName: "白蘅本名",
      motive: "为父报仇",
      secretId: "npc_007",
    } as FaceView;
    const out = projectPresence([poisoned], [group({ members: ["p1", "ghost"] })]);
    const json = JSON.stringify(out);
    for (const forbidden of ["真实", "本名", "为父报仇", "npc_007", "刺杀花魁", "motive", "secretId", "realName"]) {
      expect(json).not.toContain(forbidden);
    }
    expect(Object.keys(out.roster[0]).sort()).toEqual(["known", "label", "token"]);
  });

  it("未见过的伪造成员 token 不被放进群体", () => {
    const out = projectPresence([face({ token: "p1" })], [group({ members: ["p1", "unknown-token"] })]);
    expect(out.groups).toEqual([]);
    expect(out.roster).toHaveLength(1);
  });
});
