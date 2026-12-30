import { describe, expect, it } from "vitest";
import {
  INN_ROOM_LINES,
  INN_STAGE_ROOMS,
  innGuestActs,
  innGuestQuote,
  innLastMemory,
  innRoomMeta,
  stageRoomId,
  wineLabel,
  type InnGuestCard,
} from "./inn-scene";

const base = (o: Partial<InnGuestCard> = {}): InnGuestCard => ({
  name: "闻澜",
  role: "商号东家",
  trust: 0,
  served: 0,
  date: 0,
  favor: 0,
  sleeping: false,
  offer: false,
  ...o,
});

const hall = { hall: true, infiltrated: false, day: 3, canAct: true };
const ops = (a: InnGuestCard, ctx = hall) => innGuestActs(a, ctx).map((x) => x.op);

describe("inn-scene 基础", () => {
  it("房间编号归一到五间房，空串落回大堂", () => {
    expect(stageRoomId("")).toBe("lobby");
    expect(stageRoomId("plum")).toBe("plum");
    expect(stageRoomId("coffer")).toBe("coffer");
    expect(stageRoomId("nope")).toBe("lobby");
    expect(INN_STAGE_ROOMS.map((r) => r.id)).toEqual([
      "lobby",
      "plum",
      "bamboo",
      "rain",
      "coffer",
    ]);
    expect(innRoomMeta("rain").name).toBe("听雨间");
    expect(innRoomMeta("").line).toBe(INN_ROOM_LINES.lobby);
  });

  it("酒意标签越界夹紧", () => {
    expect(wineLabel(0)).toBe("清醒");
    expect(wineLabel(2)).toBe("酒意渐浓");
    expect(wineLabel(5)).toBe("已停酒");
    expect(wineLabel(99)).toBe("已停酒");
    expect(wineLabel(-3)).toBe("清醒");
  });

  it("对白与旧事：招手优先，旧事取最后一条", () => {
    expect(innGuestQuote(base({ offer: true, speech: "别急着信我" }))).toBe(
      "这边还有个位子，要不要坐一会儿？",
    );
    expect(innGuestQuote(base({ speech: "别急着信我" }))).toBe("别急着信我");
    expect(innGuestQuote(base({}))).toBe("");
    expect(innLastMemory(base({ memory: ["第一天", "第二天"] }))).toBe("第二天");
    expect(innLastMemory(base({}))).toBe("");
  });
});

describe("innGuestActs 门槛与旧 InnMenu 对齐", () => {
  it("不在 guests 里（如罗掌柜）只可交谈，不发其他动作", () => {
    expect(innGuestActs(base(), { ...hall, canAct: false })).toEqual([]);
  });

  it("大堂初见：敬酒/请茶/请一桌菜 + 约明日；不出现房间动作", () => {
    const a = ops(base());
    expect(a).toEqual(["toast", "hostTea", "feast", "meet"]);
  });

  it("今日已同席就不再请席，但仍可约明日", () => {
    const a = ops(base({ served: 3 }));
    expect(a).not.toContain("toast");
    expect(a).not.toContain("hostTea");
    expect(a).not.toContain("feast");
    expect(a).toContain("meet");
  });

  it("招手可以婉拒；当日有约改赴约；接受回请", () => {
    expect(ops(base({ offer: true }))).toContain("decline");
    const dated = ops(base({ date: 3, offer: true }));
    expect(dated).toContain("keepDate");
    expect(dated).toContain("decline");
    expect(dated).not.toContain("meet");
    expect(ops(base({ favor: 1, served: 3 }))).toContain("repay");
  });

  it("欠着交情只给赔礼，不推别的动作", () => {
    const a = ops(base({ trust: -1, goal: "辨认货印" }));
    expect(a).toEqual(["apologize"]);
  });

  it("陪办只在有差事且未接时出现；接活后给查验/代办/退出", () => {
    expect(ops(base({ goal: "辨认收条上的货印" }))).toContain("assist");
    const helping = innGuestActs(base({ goal: "辨认货印", work: "help" }), hall);
    expect(helping.map((x) => x.op)).toEqual(
      expect.arrayContaining(["inspectSeal", "delegateInn", "quitHelp"]),
    );
    expect(helping.find((x) => x.op === "inspectSeal")?.label).toBe("亲手查验");
    const sample = innGuestActs(base({ goal: "辨认货印", work: "sample" }), hall);
    expect(sample.map((x) => x.op)).toEqual(
      expect.arrayContaining(["inspectSeal", "quitHelp"]),
    );
    expect(sample.find((x) => x.op === "inspectSeal")?.label).toBe("核对样本");
    expect(sample.map((x) => x.op)).not.toContain("delegateInn");
  });

  it("客房里：察看随身物常驻；睡着可轻唤；潜入可现身", () => {
    const room = { hall: false, infiltrated: false, day: 3, canAct: true };
    const awake = ops(base({ served: 3, goal: "", date: 0 }), room);
    expect(awake).toEqual(["studyRoom"]);
    const asleep = ops(base({ sleeping: true }), room);
    expect(asleep).toEqual(["rouse", "studyRoom"]);
    const sneak = ops(base({ sleeping: false }), { ...room, infiltrated: true });
    expect(sneak).toEqual(["reveal", "studyRoom"]);
  });

  it("睡着时不推请席/约见，欠交情也不出赔礼", () => {
    const a = ops(base({ sleeping: true, trust: -2, offer: true }), {
      ...hall,
      hall: false,
    });
    expect(a).toEqual(["rouse", "studyRoom"]);
  });

  it("大堂的隐藏动作不出现在客房（敬酒等只在大堂）", () => {
    const a = ops(base({ goal: "", favor: 1 }), { hall: false, infiltrated: false, day: 3, canAct: true });
    expect(a).not.toContain("toast");
    expect(a).not.toContain("repay");
    expect(a).not.toContain("meet");
  });
});
