import { describe, it, expect } from "vitest";
import {
  addAttireMark,
  mergeAttireMarks,
  tickAttireMarksBySection,
  healAttireMarksFromNarrative,
  treatAttireMarks,
  markDetails,
  markCoverInfo,
  marksContextLines,
  marksStatusLine,
  parseMarkLabel,
  resolveMark,
} from "./mark-heal";
import { attireStatusChips, attireStatusSummary } from "./attire-status";
import { normalizeAttire, type AttireState } from "./attire";

const base = (patch: Partial<AttireState> = {}): AttireState => ({ worn: {}, off: {}, insertables: [], ...patch });

describe("v3.110.0 痕迹：解析 / 分级 / 合并", () => {
  it("从 label 解析种类与部位（兼容老数据「掌印」）", () => {
    expect(parseMarkLabel("掌印·左臀")).toMatchObject({ kind: "掌印", part: "左臀" });
    expect(parseMarkLabel("鞭痕·右臀")).toMatchObject({ kind: "鞭痕", part: "右臀" });
    expect(parseMarkLabel("掌印")).toMatchObject({ kind: "掌印", part: "臀" });
    expect(parseMarkLabel("墨字「乖」")).toMatchObject({ kind: "墨字", part: "" });
    expect(parseMarkLabel("左臀掌印")).toMatchObject({ kind: "掌印", part: "左臀" });
    expect(resolveMark({ label: "掌印", at: 1 }).text).toBe("屁股掌印（轻）");
  });

  it("同一处每多落一次升一级（轻→中→重封顶），不同部位各自独立", () => {
    let a = base();
    let r = addAttireMark(a, "掌印·左臀", 1000);
    expect(r.merged).toBe(false);
    a = r.attire;
    expect(a.marks?.[0]).toMatchObject({ kind: "掌印", part: "左臀", grade: "light", count: 1, age: 0 });
    expect(r.text).toBe("左臀掌印（轻）");
    a = addAttireMark(a, "掌印·左臀", 2000).attire;
    expect(a.marks?.[0]).toMatchObject({ grade: "mid", count: 2 });
    a = addAttireMark(a, "掌印·左臀", 3000).attire;
    expect(a.marks?.[0]).toMatchObject({ grade: "heavy", count: 3 });
    a = addAttireMark(a, "掌印·左臀", 4000).attire;
    expect(a.marks?.[0]).toMatchObject({ grade: "heavy", count: 4 });
    expect(a.marks).toHaveLength(1);
    a = addAttireMark(a, "掌印·右臀", 5000).attire;
    expect(a.marks).toHaveLength(2);
    expect(mergeAttireMarks(a.marks).map((m) => m.text)).toEqual(["左臀掌印（重）", "右臀掌印（轻）"]);
  });

  it("合并：同部位同种类只占一条（取最高等级、次数相加），不再一条一掌印地堆满状态栏", () => {
    const a = base({
      marks: [
        { label: "掌印·左臀", at: 1, kind: "掌印", part: "左臀", grade: "mid", age: 1, count: 2 },
        { label: "掌印·左臀", at: 2, kind: "掌印", part: "左臀", grade: "heavy", age: 0, count: 2 },
        { label: "鞭痕·背", at: 3, kind: "鞭痕", part: "背", grade: "light", age: 0, count: 1 },
        { label: "蜡痕·胸", at: 4, kind: "蜡痕", part: "胸", grade: "mid", age: 1, count: 1 },
      ],
    });
    const merged = mergeAttireMarks(a.marks);
    expect(merged.map((m) => m.text)).toEqual(["左臀掌印（重）", "后背鞭痕（轻）", "胸部蜡痕（中）"]);
    expect(merged[0].count).toBe(4);
    const chips = attireStatusChips(a).filter((c) => c.kind === "mark");
    expect(chips.map((c) => c.label)).toEqual(["左臀掌印（重）", "后背鞭痕（轻）", "胸部蜡痕（中）"]);
    expect(chips[0].grade).toBe("heavy");
    expect(chips[0].detail).toContain("本人清楚");
    expect(chips[0].detail).toContain("还剩 3 节");
    expect(marksStatusLine(a)).toBe("痕迹：1. 左臀掌印（重） 2. 后背鞭痕（轻） 3. 胸部蜡痕（中）");
  });

  it("normalize 不剥掉等级 / 部位 / 已过节数", () => {
    const a = normalizeAttire({
      worn: {}, off: {}, insertables: [],
      marks: [{ label: "掌印·左臀", at: 5, kind: "掌印", part: "左臀", grade: "heavy", age: 1, count: 3, sec: 2 }],
      marksStoryRound: 7,
    });
    expect(a.marks?.[0]).toMatchObject({ kind: "掌印", part: "左臀", grade: "heavy", age: 1, count: 3, sec: 2 });
    expect(a.marksStoryRound).toBe(7);
  });
});

describe("v3.110.0 痕迹：按节自然恢复（最长三节必消）", () => {
  it("重：第 1 节后 → 中，第 2 节后 → 轻，第 3 节后消失", () => {
    let a = base({ marks: [{ label: "掌印·左臀", at: 1, kind: "掌印", part: "左臀", grade: "heavy", age: 0, count: 3, sec: 0 }] });
    let t = tickAttireMarksBySection(a, 1);
    expect(t.changed).toBe(true);
    expect(t.attire.marks?.[0]).toMatchObject({ grade: "mid" });
    expect(resolveMark(t.attire.marks![0]).text).toBe("左臀掌印（中）");
    t = tickAttireMarksBySection(t.attire, 2);
    expect(t.attire.marks?.[0]).toMatchObject({ grade: "light" });
    t = tickAttireMarksBySection(t.attire, 3);
    expect(t.attire.marks).toBeUndefined();
    expect(t.healed).toEqual(["左臀掌印（轻）"]);
  });

  it("中：两节内消失；轻：一节就消失；同一节反复读不再降级", () => {
    let a = base({
      marks: [
        { label: "鞭痕·背", at: 1, kind: "鞭痕", part: "背", grade: "mid", age: 0, count: 2, sec: 0 },
        { label: "蜡痕·胸", at: 1, kind: "蜡痕", part: "胸", grade: "light", age: 0, count: 1, sec: 0 },
      ],
    });
    let t = tickAttireMarksBySection(a, 1);
    expect(t.attire.marks?.map((m) => m.kind)).toEqual(["鞭痕"]); // 蜡痕（轻）1 节已消
    expect(t.attire.marks?.[0].grade).toBe("light");
    // 同一节里再读 3 次都不变
    for (let i = 0; i < 3; i++) { const again = tickAttireMarksBySection(t.attire, 1); t = again; expect(again.changed).toBe(false); }
    t = tickAttireMarksBySection(t.attire, 2);
    expect(t.attire.marks).toBeUndefined();
  });

  it("跨多节一次读：重痕过 2 节直接到轻，过 3 节直接消；老痕（无 sec）首次只记起点不降级", () => {
    const heavy = base({ marks: [{ label: "掌印·左臀", at: 1, kind: "掌印", part: "左臀", grade: "heavy", age: 0, count: 3, sec: 0 }] });
    const two = tickAttireMarksBySection(heavy, 2);
    expect(two.attire.marks?.[0].grade).toBe("light");
    const three = tickAttireMarksBySection(heavy, 3);
    expect(three.attire.marks).toBeUndefined();
    // 老档：只有 label + at，没有 sec
    const legacy = base({ marks: [{ label: "掌印", at: 1 }] });
    const first = tickAttireMarksBySection(legacy, 5);
    expect(first.attire.marks).toHaveLength(1);
    expect(first.attire.marks?.[0]).toMatchObject({ grade: "light", age: 0, sec: 5, kind: "掌印", part: "臀" });
    const next = tickAttireMarksBySection(first.attire, 6);
    expect(next.attire.marks).toBeUndefined();
  });
});

describe("v3.110.0 痕迹：语义完成治疗", () => {
  const hurt = () =>
    base({
      marks: [
        { label: "掌印·左臀", at: 1, kind: "掌印", part: "左臀", grade: "heavy", age: 0, count: 3, sec: 0 },
        { label: "蜡痕·胸", at: 1, kind: "蜡痕", part: "胸", grade: "light", age: 0, count: 1, sec: 0 },
      ],
    });

  it("「上了药 / 揉散 / 包扎」→ 对应部位降一级；「治好 / 痊愈 / 无痕」→ 清掉", () => {
    let r = healAttireMarksFromNarrative(hurt(), "她给红肿的左臀上了药，又用掌心揉了揉，把那片掌印揉散。", 0);
    expect(r.changed).toBe(true);
    expect(r.mode).toBe("lighten");
    expect(r.attire.marks?.find((m) => m.kind === "掌印")?.grade).toBe("mid");
    expect(r.attire.marks?.find((m) => m.kind === "蜡痕")?.grade).toBe("light"); // 没提到的部位不动
    r = healAttireMarksFromNarrative(r.attire, "上了药又歇了一觉，她左臀上的掌印竟已痊愈，一点痕迹也没留下。", 0);
    expect(r.mode).toBe("clean");
    expect(r.attire.marks?.map((m) => m.kind)).toEqual(["蜡痕"]);
  });

  it("只治点名的部位：说胸口上药，不动左臀", () => {
    const r = healAttireMarksFromNarrative(hurt(), "她给胸口烫红的地方涂了药膏。", 0);
    expect(r.changed).toBe(true);
    expect(r.attire.marks?.map((m) => m.kind)).toEqual(["掌印"]);
    expect(r.attire.marks?.[0].grade).toBe("heavy");
  });

  it("没提疼 / 痕 / 伤的普通叙述不触发；开药但没说给痕迹治也不误伤", () => {
    const a = hurt();
    expect(healAttireMarksFromNarrative(a, "他洗了洗手，把药膏放回柜子里。", 0).changed).toBe(false);
    expect(healAttireMarksFromNarrative(a, "她乖乖坐好了。", 0).mode).toBeNull();
  });

  it("treatAttireMarks 的 clean 清掉匹配部位，lighten 把轻痕直接清掉", () => {
    const r = treatAttireMarks(hurt(), { part: "臀", mode: "clean" });
    expect(r.treated).toEqual(["左臀掌印（重）"]);
    expect(r.attire.marks?.map((m) => m.kind)).toEqual(["蜡痕"]);
    const r2 = treatAttireMarks(hurt(), { part: "胸", mode: "lighten" });
    expect(r2.attire.marks?.map((m) => m.kind)).toEqual(["掌印"]);
  });
});

describe("v3.110.0 痕迹：本人有意识 · 裸露才被旁人看见", () => {
  it("裸着：旁人一眼看见；严实穿着：被衣物遮着只有本人知道", () => {
    const mark = [{ label: "掌印·左臀", at: 1, kind: "掌印", part: "左臀", grade: "heavy" as const, count: 3 }];
    expect(markCoverInfo(base({ marks: mark }), "左臀")).toMatchObject({ visible: true });
    const dressed = base({
      worn: {
        bottom: { slot: "bottom", name: "长裙", state: "worn" },
        intimate: { slot: "intimate", name: "肚兜", state: "worn" },
      },
      marks: mark,
    });
    expect(markCoverInfo(dressed, "左臀")).toMatchObject({ visible: false, coveredBy: "下裳" });
    expect(markCoverInfo(dressed, "臀")).toMatchObject({ visible: false, coveredBy: "下裳" });
    expect(markCoverInfo(dressed, "胸")).toMatchObject({ visible: false, coveredBy: "里衣" });
    expect(markCoverInfo(dressed, "胸")).toMatchObject({ visible: false });
    // 半褪不算遮住：露出来了
    const half = { ...dressed, worn: { ...dressed.worn, bottom: { slot: "bottom" as const, name: "长裙", state: "half" as const } } };
    expect(markCoverInfo(half, "左臀")).toMatchObject({ visible: true });
    // 没穿上衣也没里衣 → 胸露着
    expect(markCoverInfo(base({ marks: mark }), "胸")).toMatchObject({ visible: true });
    // 丝袜 / 鞋遮住脚
    expect(markCoverInfo(base({ worn: { hosiery: { slot: "hosiery", name: "白丝", state: "worn" } } }), "足")).toMatchObject({ visible: false });
  });

  it("prompt 痕迹段：本人清楚疼在哪；旁人只看得见露出的；被遮住的看不见也不知道疼", () => {
    const dressed = base({
      worn: { bottom: { slot: "bottom", name: "长裙", state: "worn" } },
      marks: [{ label: "掌印·左臀", at: 1, kind: "掌印", part: "左臀", grade: "heavy", count: 3, age: 0, sec: 0 }],
    });
    const hidden = marksContextLines("阮白", dressed).join("\n");
    expect(hidden).toContain("左臀掌印（重）");
    expect(hidden).toContain("阮白本人清楚");
    expect(hidden).toContain("被下裳严实遮着，旁人看不见");
    expect(hidden).toContain("自然消退还需 3 节");
    const naked = marksContextLines("阮白", base({ marks: dressed.marks })).join("\n");
    expect(naked).toContain("裸露在外，在场的人看得见");
    expect(naked).toContain("也会从阮白的神态动作里看出很痛");
    expect(naked).not.toContain("${who}");
  });

  it("悬浮详细：等级、已过/还剩几节、次数、本人感受、旁人可见性都在", () => {
    const a = base({
      worn: { bottom: { slot: "bottom", name: "长裙", state: "half" } },
      marks: [{ label: "掌印·左臀", at: 1, kind: "掌印", part: "左臀", grade: "mid", count: 2, age: 1, sec: 0 }],
    });
    const d = markDetails(a)[0];
    expect(d.text).toBe("左臀掌印（中）");
    expect(d.detail).toContain("还剩 1 节");
    expect(d.detail).toContain("叠加：2 次");
    expect(d.detail).toContain("本人清楚打在哪儿");
    expect(d.visible).toBe(true);
    expect(attireStatusSummary(a)).toBe("痕迹：1. 左臀掌印（中）");
  });
});
