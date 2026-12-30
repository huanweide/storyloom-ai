/**
 * F · 现场能否继续与旧操作失效 —— 判别测试
 *
 * 判据：
 *   ① 无关者/重复/已关闭不加版本号，按 change.id 幂等
 *   ② 普通人离场后仍有 >=2 人且关键人物在 → 继续；失去核心/冲突 → paused；
 *      少于两人或散场 → closed
 *   ③ checkAction 先查版本（旧模型回包 → refresh），再查关闭/暂停/目标离场
 */
import { describe, it, expect } from "vitest";
import { checkAction, interruptScene, type Change, type SceneState } from "./interrupt";

const scene = (over: Partial<SceneState> = {}): SceneState => ({
  id: "sc1",
  revision: 3,
  room: "花厅",
  status: "active",
  members: ["白蘅", "琴童", "掌柜"],
  keyPeople: ["白蘅", "琴童"],
  applied: [],
  ...over,
});

const change = (over: Partial<Change> = {}): Change => ({
  id: "c1",
  kind: "left",
  actor: "掌柜",
  ...over,
});

describe("interruptScene · 有效改变与幂等", () => {
  it("三人一人普通离场：仍有两人且核心都在，可继续，revision +1", () => {
    const s = interruptScene(scene(), change());
    expect(s.members).toEqual(["白蘅", "琴童"]);
    expect(s.status).toBe("active");
    expect(s.revision).toBe(4);
    expect(checkAction(s, 4)).toBe("ok");
  });

  it("关键人物死亡 → interrupted，退出参与名单", () => {
    const s = interruptScene(scene(), change({ id: "c2", kind: "died", actor: "白蘅" }));
    expect(s.members).toEqual(["琴童", "掌柜"]);
    expect(s.status).toBe("interrupted");
    expect(s.revision).toBe(4);
    expect(checkAction(s, 4)).toBe("paused");
  });

  it("无关者离开、重复通知、已关闭事件都不加版本号", () => {
    const base = scene();
    const irrelevant = interruptScene(base, change({ id: "c-x", actor: "路人" }));
    expect(irrelevant.revision).toBe(base.revision);
    expect(irrelevant.members).toEqual(base.members);

    const once = interruptScene(base, change());
    const twice = interruptScene(once, change()); // 相同 change.id
    expect(twice).toEqual(once);

    const closed = interruptScene(base, change({ id: "c-d", kind: "dispersed" }));
    expect(closed.status).toBe("closed");
    expect(interruptScene(closed, change({ id: "c-new", kind: "conflict" }))).toEqual(closed);
  });

  it("只剩一人或明确散场 → closed", () => {
    let s = interruptScene(scene(), change({ id: "c1", kind: "left", actor: "掌柜" }));
    s = interruptScene(s, change({ id: "c2", kind: "left", actor: "琴童" }));
    expect(s.members).toEqual(["白蘅"]);
    expect(s.status).toBe("closed");
    expect(checkAction(s, s.revision)).toBe("closed");

    expect(interruptScene(scene(), change({ id: "c-d", kind: "dispersed" })).status).toBe("closed");
  });

  it("冲突只认现场参与者或全场冲突；非参与者不触发", () => {
    const outsider = interruptScene(scene(), change({ id: "c1", kind: "conflict", actor: "路人" }));
    expect(outsider.status).toBe("active");
    expect(outsider.revision).toBe(3);

    const participant = interruptScene(scene(), change({ id: "c2", kind: "conflict", actor: "琴童" }));
    expect(participant.status).toBe("interrupted");
    expect(participant.revision).toBe(4);

    const fullScene = interruptScene(scene(), change({ id: "c3", kind: "conflict" }));
    expect(fullScene.status).toBe("interrupted");
  });

  it("失去行动能力与死亡同样退出名单；旧中断不自动复活", () => {
    const four = scene({ members: ["白蘅", "琴童", "掌柜", "小二"] });
    let s = interruptScene(four, change({ id: "c1", kind: "incapacitated", actor: "白蘅" }));
    expect(s.status).toBe("interrupted");
    s = interruptScene(s, change({ id: "c2", kind: "left", actor: "掌柜" }));
    expect(s.status).toBe("interrupted");
    expect(s.revision).toBe(5);
  });
});

describe("checkAction · 提交前与模型回包复用", () => {
  it("旧模型回包版本不一致 → refresh", () => {
    const s = interruptScene(scene(), change());
    expect(checkAction(s, 3)).toBe("refresh");
    expect(checkAction(s, 99)).toBe("refresh");
  });

  it("同版本对已离场人说话 → gone；无目标自由输入 → ok", () => {
    const s = interruptScene(scene(), change());
    expect(checkAction(s, 4, "掌柜")).toBe("gone");
    expect(checkAction(s, 4, "白蘅")).toBe("ok");
    expect(checkAction(s, 4)).toBe("ok");
  });

  it("不抛异常，输入只读", () => {
    const base = scene();
    const s = interruptScene(base, change());
    expect(base.members).toHaveLength(3);
    expect(base.applied).toEqual([]);
    expect(checkAction(null as unknown as SceneState, 3)).toBe("refresh");
  });
});
